import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, cast

from sqlalchemy import CursorResult, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.parse import ParsedListing
from app.modules.contacts import service as contacts_service
from app.modules.listings.fx import to_usd_minor
from app.modules.listings.models import Listing, RawListing


@dataclass
class SeenWindow:
    ids: set[str]
    oldest_posted_at: datetime | None
    # the walk listed private persons only (OLX "Частное лицо"), so business-account ads were
    # never on it and must not count as missed
    private_only: bool = False


def content_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(
        payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


async def upsert_raw(
    session: AsyncSession,
    source_id: uuid.UUID,
    external_id: str,
    url: str | None,
    payload: dict[str, Any],
    fetched_at: datetime,
    ingested_via: str = "crawl",
) -> tuple[RawListing, bool]:
    digest = content_hash(payload)
    stmt = select(RawListing).where(
        RawListing.source_id == source_id, RawListing.external_id == external_id
    )
    raw = (await session.execute(stmt)).scalar_one_or_none()
    if raw is None:
        raw = RawListing(
            source_id=source_id,
            external_id=external_id,
            url=url,
            payload=payload,
            content_hash=digest,
            fetched_at=fetched_at,
            ingested_via=ingested_via,
        )
        session.add(raw)
        await session.flush()
        return raw, True
    changed = raw.content_hash != digest
    raw.fetched_at = fetched_at
    # on update too: once a crawl reaches an ad that was added by hand, the row is a
    # crawled one from then on and `apply_misses` may sweep it like any other.
    raw.ingested_via = ingested_via
    if changed:
        raw.payload, raw.content_hash, raw.url = payload, digest, url or raw.url
    await session.flush()
    return raw, changed


async def persist_parsed(
    session: AsyncSession,
    raw: RawListing,
    parsed: ParsedListing,
    *,
    posted_at: datetime | None,
    now: datetime,
    usd_rate: Decimal | None,
    contacts: list[tuple[str, str]] | None = None,
    seen: bool = True,
) -> Listing:
    """Parse-and-store one listing; `seen` says whether this call *observed* the ad.

    `seen=True` (a crawl fetched the ad, or a human pasted its link) applies spec §3.5
    resurrection: refresh `last_seen_at`, clear `miss_count`/`source_removed`/
    `removed_at`. `seen=False` (a reparse of stored raw rows — no network, nothing
    observed) rewrites only the parsed fields and leaves those four alone, so a reparse
    can never un-remove a delisted ad or reset its 30-day age-out clock.
    """
    extra = contacts or []
    listing = (
        await session.execute(select(Listing).where(Listing.raw_listing_id == raw.id))
    ).scalar_one_or_none()
    if listing is None:
        listing = Listing(raw_listing_id=raw.id, first_seen_at=now, last_seen_at=now)
        session.add(listing)
    listing.title = parsed.title
    listing.description = parsed.description
    listing.price_amount_minor = parsed.price_amount_minor
    listing.price_currency = parsed.price_currency
    listing.price_usd_minor = to_usd_minor(
        parsed.price_amount_minor, parsed.price_currency, usd_rate
    )
    listing.rooms, listing.floor, listing.total_floors = (
        parsed.rooms,
        parsed.floor,
        parsed.total_floors,
    )
    listing.area_sqm, listing.district = parsed.area_sqm, parsed.district
    listing.latitude, listing.longitude = parsed.latitude, parsed.longitude
    listing.location_radius_m = parsed.location_radius_m
    listing.location_precise = parsed.location_precise
    listing.location_label = parsed.location_label
    listing.building_type = parsed.building_type
    listing.is_furnished = parsed.is_furnished
    listing.renovation = parsed.renovation
    listing.year_built = parsed.year_built
    listing.attributes = parsed.attributes
    listing.property_type = parsed.property_type or "apartment"
    listing.deal_type = parsed.deal_type or "rent"
    listing.land_area_sotix = parsed.land_area_sotix
    listing.subtypes = list(parsed.subtypes)
    listing.market = parsed.market
    listing.posted_at = posted_at
    if seen:
        listing.last_seen_at = now
        listing.miss_count = 0
        listing.source_removed = False
        listing.removed_at = None
    listing.owner_marker, listing.agent_marker = parsed.owner_marker, parsed.agent_marker
    listing.business_account = parsed.business_account
    listing.parse_confidence = parsed.parse_confidence
    raw.parse_error = None
    await session.flush()
    identities: list[tuple[str, str]] = [("phone", p) for p in parsed.phones]
    if parsed.telegram_username:
        identities.append(("telegram", parsed.telegram_username))
    identities.extend(extra)
    for kind, identifier in identities:
        contact = await contacts_service.get_or_create(session, kind, identifier)
        await contacts_service.link(session, listing.id, contact.id)
    await session.flush()
    return listing


async def mark_seen(
    session: AsyncSession, source_id: uuid.UUID, window: SeenWindow, now: datetime
) -> int:
    stmt = (
        update(Listing)
        .where(
            Listing.raw_listing_id == RawListing.id,
            RawListing.source_id == source_id,
            RawListing.external_id.in_(window.ids),
        )
        .values(last_seen_at=now, miss_count=0, source_removed=False, removed_at=None)
    )
    result = cast(CursorResult[Any], await session.execute(stmt))
    return int(result.rowcount or 0)


async def apply_misses(
    session: AsyncSession,
    source_id: uuid.UUID,
    window: SeenWindow,
    now: datetime,
    max_misses: int = 3,
) -> int:
    if window.oldest_posted_at is None:
        return 0
    stmt = (
        select(Listing)
        .join(RawListing, RawListing.id == Listing.raw_listing_id)
        .where(
            RawListing.source_id == source_id,
            # Crawled rows only: a hand-added listing (a pasted link) is attributed to
            # the crawled source, but the crawler may never walk it — another category,
            # or past the page budget — so it would otherwise be flagged removed after
            # three runs while being perfectly live.
            RawListing.ingested_via == "crawl",
            Listing.source_removed.is_(False),
            Listing.posted_at >= window.oldest_posted_at,
            RawListing.external_id.not_in(window.ids),
        )
    )
    if window.private_only:
        stmt = stmt.where(Listing.business_account.is_not(True))
    removed = 0
    for listing in (await session.execute(stmt)).scalars().all():
        listing.miss_count += 1
        if listing.miss_count >= max_misses:
            listing.source_removed, listing.removed_at = True, now
            removed += 1
    await session.flush()
    return removed


async def age_out(session: AsyncSession, now: datetime, days: int = 30) -> list[uuid.UUID]:
    """Mark listings unseen for `days` as source_removed; return the ids of properties affected.

    Unlike `mark_seen`/`apply_misses` (bulk UPDATEs), this loads the rows because the
    caller needs each aged-out listing's `property_id` to know which properties to
    recompute afterwards (`properties.service.recompute_many`).
    """
    cutoff = now - timedelta(days=days)
    stmt = select(Listing).where(Listing.source_removed.is_(False), Listing.last_seen_at < cutoff)
    aged = list((await session.execute(stmt)).scalars().all())
    for listing in aged:
        listing.source_removed, listing.removed_at = True, now
    await session.flush()
    return sorted({l_.property_id for l_ in aged if l_.property_id is not None})
