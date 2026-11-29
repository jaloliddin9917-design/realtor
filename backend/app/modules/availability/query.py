"""Read side of the agent queue: which properties are in it, and how each renders.

The queue holds exactly the properties realtors put there by hand (`queued_at`), minus the ones
gone from their source; a clear call result takes a property out (see `service.log_check`).
They come in order of their call-back time, else of when they were queued, the user's own
claims first — computed in SQL so membership and ordering happen in one indexed pass.
Everything a `QueueItemOut` needs beyond the property row (latest check, listings, owner
contact, agent names) is gathered in a handful of `IN (...)` queries and assembled in Python,
mirroring `properties.query`.
"""

import uuid
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import ColumnElement, Select, Subquery, and_, case, false, func, not_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, selectinload

from app.modules.availability.models import PropertyCheck
from app.modules.availability.schemas import (
    AvailabilityOut,
    AvailabilityStatus,
    LastActivityOut,
    OwnerClassification,
    QueueCountsOut,
    QueueItemOut,
    QueueOwnerOut,
    QueueScope,
    QueueSource,
    QueueStateOut,
)
from app.modules.contacts.models import Contact
from app.modules.identity.models import User
from app.modules.listings.models import Listing, ListingContact, RawListing
from app.modules.listings.schemas import DealType, PropertyType
from app.modules.properties.models import Property
from app.modules.properties.query import first_photo

NEW_LISTING_CHECK_DAYS = 2
RECHECK_DAYS = 3
LOCK_HOURS = 4
RETRY_HOURS = 20  # "next day" without landing on the same clock time as a fresh recheck
TAKEN_RECHECK_DAYS = 30
QUEUE_PAGE_SIZE = 50

RETRY_OUTCOMES = ("no_answer", "call_back")

# Short Uzbek labels for the composed `last_activity.text`. Server-composed uz copy is a
# deliberate, pragmatic choice for now (the web owns richer i18n phrasing later); noted in
# the module report.
OUTCOME_LABEL_UZ: dict[str, str] = {
    "still_available": "bo'sh ekan",
    "taken": "topshirilgan",
    "no_answer": "javob yo'q",
    "call_back": "keyinroq qo'ng'iroq qilishni so'radi",
    "realtor_not_owner": "rieltor, uy egasi emas",
    "do_not_contact": "qo'ng'iroq qilmaslikni so'radi",
    "wrong_number": "noto'g'ri raqam",
}
# a sale is "still on sale" / "sold", not "vacant" / "rented out"
OUTCOME_LABEL_UZ_SALE: dict[str, str] = {"still_available": "sotuvda ekan", "taken": "sotilgan"}

_AVAILABILITY: dict[str, AvailabilityStatus] = {
    "active": "vacant",
    "inactive": "taken",
    "new": "unknown",
}


def due_at_expr() -> ColumnElement[datetime]:
    """`next_check_at`, else recheck-after-last-check, else new-listing grace period.

    `coalesce` picks the first non-null: when `last_checked_at` is null the recheck term is
    null too, so a never-checked property falls through to `first_seen_at + NEW_LISTING`.
    """
    return func.coalesce(
        Property.next_check_at,
        Property.last_checked_at + timedelta(days=RECHECK_DAYS),
        Property.first_seen_at + timedelta(days=NEW_LISTING_CHECK_DAYS),
    )


def _is_assigned(now: datetime) -> ColumnElement[bool]:
    return and_(
        Property.assigned_agent_id.is_not(None),
        Property.assignment_expires_at > now,
    )


def _latest_per_property(stmt: Select[Any]) -> Select[Any]:
    """Keep each property's latest check only. One definition, so the Qayta tab (SQL) and the
    card's kind (Python) can never disagree about which check is the latest."""
    return stmt.order_by(
        PropertyCheck.property_id,
        PropertyCheck.created_at.desc(),
        PropertyCheck.id.desc(),
    ).distinct(PropertyCheck.property_id)


def _latest_outcome() -> Subquery:
    """Each property's latest check outcome — what decides a retry."""
    return _latest_per_property(select(PropertyCheck.property_id, PropertyCheck.outcome)).subquery(
        "latest_check"
    )


def _is_retry_card(now: datetime, latest: Subquery) -> ColumnElement[bool]:
    """A Qayta card: the latest call needs repeating and nobody holds the property (a held one
    is somebody's current work) — `_state_out`'s "retry" kind in SQL. Never NULL, so it can be
    negated: a property with no check yet has a NULL outcome."""
    return func.coalesce(
        and_(latest.c.outcome.in_(RETRY_OUTCOMES), not_(func.coalesce(_is_assigned(now), false()))),
        false(),
    )


def in_queue() -> ColumnElement[bool]:
    """A queue member: put there by a realtor and still on its source."""
    return and_(Property.queued_at.is_not(None), Property.source_removed.is_(False))


def _members(
    stmt: Select[Any],
    now: datetime,
    deal: DealType | None,
    property_type: PropertyType | None,
) -> Select[Any]:
    """Every queue member of the requested segment."""
    stmt = stmt.where(in_queue())
    if deal is not None:
        stmt = stmt.where(Property.deal_type == deal)
    if property_type is not None:
        stmt = stmt.where(Property.property_type == property_type)
    return stmt


def select_queue(
    now: datetime,
    *,
    mine: uuid.UUID | None = None,
    scope: QueueScope = "all",
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
) -> Select[Any]:
    """The members of one tab and segment: `mine`'s own claims first, then by call-back time,
    else by when they were queued."""
    latest = _latest_outcome()
    retry = _is_retry_card(now, latest)
    stmt = (
        select(Property)
        .options(defer(Property.search_vector))
        .outerjoin(latest, latest.c.property_id == Property.id)
    )
    if scope == "retry":
        stmt = stmt.where(retry)
    elif scope == "today":
        stmt = stmt.where(not_(retry))
    my_claim = and_(_is_assigned(now), Property.assigned_agent_id == mine)
    turn = func.coalesce(Property.next_check_at, Property.queued_at)
    return _members(stmt, now, deal, property_type).order_by(
        case((my_claim, 0), else_=1), turn.asc(), Property.id
    )


async def queue_counts(
    session: AsyncSession,
    now: datetime,
    *,
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
) -> QueueCountsOut:
    """How many items each tab holds in this segment — the tab labels, whatever page is shown."""
    latest = _latest_outcome()
    stmt = (
        select(func.count(), func.count().filter(_is_retry_card(now, latest)))
        .select_from(Property)
        .outerjoin(latest, latest.c.property_id == Property.id)
    )
    total, retry = (await session.execute(_members(stmt, now, deal, property_type))).one()
    return QueueCountsOut(today=total - retry, retry=retry, all=total)


async def latest_checks(
    session: AsyncSession, property_ids: list[uuid.UUID]
) -> dict[uuid.UUID, PropertyCheck]:
    """The most recent `PropertyCheck` per property (DISTINCT ON), keyed by property id."""
    if not property_ids:
        return {}
    stmt = _latest_per_property(
        select(PropertyCheck).where(PropertyCheck.property_id.in_(property_ids))
    )
    rows = (await session.execute(stmt)).scalars().all()
    return {c.property_id: c for c in rows}


def is_retry(check: PropertyCheck | None) -> bool:
    return check is not None and check.outcome in RETRY_OUTCOMES


async def _listings_by_property(
    session: AsyncSession, property_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[Listing]]:
    if not property_ids:
        return {}
    stmt = (
        select(Listing)
        .options(selectinload(Listing.raw).selectinload(RawListing.source))
        .where(Listing.property_id.in_(property_ids))
    )
    out: dict[uuid.UUID, list[Listing]] = defaultdict(list)
    for listing in (await session.execute(stmt)).scalars().all():
        if listing.property_id is not None:
            out[listing.property_id].append(listing)
    return out


async def _listing_phones(
    session: AsyncSession, listing_ids: list[uuid.UUID]
) -> dict[uuid.UUID, str]:
    """Each listing's first phone contact — the number to call when a property's probable
    owner is not itself a phone (an OLX account or a Telegram username can't be dialled)."""
    if not listing_ids:
        return {}
    stmt = (
        select(ListingContact.listing_id, Contact.identifier)
        .join(Contact, Contact.id == ListingContact.contact_id)
        .where(ListingContact.listing_id.in_(listing_ids), Contact.kind == "phone")
        .order_by(ListingContact.listing_id, Contact.created_at, Contact.id)
    )
    out: dict[uuid.UUID, str] = {}
    for listing_id, identifier in (await session.execute(stmt)).all():
        out.setdefault(listing_id, identifier)
    return out


def _best_listing(listings: list[Listing]) -> Listing | None:
    """Same ranking as `properties.service.recompute`: highest-confidence, then newest."""
    if not listings:
        return None
    return max(
        listings,
        key=lambda x: (x.parse_confidence, x.posted_at or x.created_at, x.created_at, x.id),
    )


def _primary_source(listings: list[Listing]) -> QueueSource:
    if not listings:
        return "manual"
    recent = max(listings, key=lambda x: (x.last_seen_at, x.id))
    return cast(QueueSource, recent.raw.source.kind)


def _ad_url(listings: list[Listing], best: Listing | None) -> str | None:
    """The ad at its source — a live one first, the best listing first among equals — where an
    agent sees the owner's number when we have none (OLX hides most from the crawler)."""
    with_url = sorted(
        (listing for listing in listings if listing.raw.url),
        key=lambda listing: (listing.source_removed, listing is not best),
    )
    return with_url[0].raw.url if with_url else None


async def _first_photos(session: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Each property's first photo URL (the list's own pick), for those that have one."""
    rows = await session.execute(select(Property.id, first_photo()).where(Property.id.in_(ids)))
    return {pid: url for pid, url in rows.all() if url is not None}


def _sub_area(address_text: str | None, district: str | None) -> str:
    """Best-effort micro-district: the piece of the address after the district name."""
    if not address_text:
        return ""
    text = address_text.strip()
    d = (district or "").strip()
    if d:
        idx = text.lower().find(d.lower())
        if idx != -1:
            after = text[idx + len(d) :].lstrip(" ,;:-–—").strip()
            first = after.split(",")[0].strip()
            if first:
                return first
    for part in (p.strip() for p in text.split(",")):
        if part and (not d or part.lower() != d.lower()):
            return part
    return ""


def _owner_out(contact: Contact | None, fallback_phone: str | None = None) -> QueueOwnerOut:
    """The card's owner: the probable owner's classification and a number to call — the
    owner's own when it is a phone, else the property's listing phone (`fallback_phone`)."""
    if contact is None:
        return QueueOwnerOut(phone=fallback_phone or "", classification="unknown", home_count=None)
    classification = cast(OwnerClassification, contact.classification)
    return QueueOwnerOut(
        phone=contact.identifier if contact.kind == "phone" else (fallback_phone or ""),
        classification=classification,
        home_count=contact.distinct_property_count_90d if classification == "agent" else None,
    )


def _state_out(
    prop: Property, user: User, check: PropertyCheck | None, now: datetime, assignee_name: str
) -> QueueStateOut:
    if (
        prop.assigned_agent_id is not None
        and prop.assignment_expires_at is not None
        and prop.assignment_expires_at > now
    ):
        if prop.assigned_agent_id == user.id:
            return QueueStateOut(kind="mine", until=prop.assignment_expires_at)
        return QueueStateOut(
            kind="locked", until=prop.assignment_expires_at, agent_name=assignee_name
        )
    return QueueStateOut(kind="retry" if is_retry(check) else "new")


def _last_activity(
    prop: Property, check: PropertyCheck | None, names: dict[uuid.UUID, str]
) -> LastActivityOut:
    if check is None:
        return LastActivityOut(text="Hech kim hali aloqa qilmagan", at=prop.last_seen_at)
    name = names.get(check.agent_id, "") if check.agent_id is not None else ""
    labels = (
        {**OUTCOME_LABEL_UZ, **OUTCOME_LABEL_UZ_SALE}
        if prop.deal_type == "sale"
        else OUTCOME_LABEL_UZ
    )
    label = labels.get(check.outcome, check.outcome)
    text = f"{name} — {label}" if name else label
    return LastActivityOut(text=text, at=check.created_at)


async def assemble_items(
    session: AsyncSession,
    props: list[Property],
    user: User,
    now: datetime,
) -> list[QueueItemOut]:
    """Turn queue-member properties into `QueueItemOut`s, batching every follow-up read."""
    if not props:
        return []
    ids = [p.id for p in props]
    checks = await latest_checks(session, ids)
    listings_map = await _listings_by_property(session, ids)
    listing_phones = await _listing_phones(
        session, [listing.id for listings in listings_map.values() for listing in listings]
    )
    photos = await _first_photos(session, ids)

    owner_ids = {p.probable_owner_contact_id for p in props if p.probable_owner_contact_id}
    owners: dict[uuid.UUID, Contact] = {}
    if owner_ids:
        owners = {
            c.id: c
            for c in (
                await session.execute(select(Contact).where(Contact.id.in_(owner_ids)))
            ).scalars()
        }

    user_ids: set[uuid.UUID] = set()
    for prop in props:
        if (
            prop.assigned_agent_id is not None
            and prop.assignment_expires_at is not None
            and prop.assignment_expires_at > now
        ):
            user_ids.add(prop.assigned_agent_id)
    for chk in checks.values():
        if chk.agent_id is not None:
            user_ids.add(chk.agent_id)
    names: dict[uuid.UUID, str] = {}
    if user_ids:
        names = {
            u.id: u.name
            for u in (await session.execute(select(User).where(User.id.in_(user_ids)))).scalars()
        }

    items: list[QueueItemOut] = []
    for prop in props:
        check = checks.get(prop.id)
        listings = listings_map.get(prop.id, [])
        best = _best_listing(listings)
        assignee_name = (
            names.get(prop.assigned_agent_id, "") if prop.assigned_agent_id is not None else ""
        )
        owner = (
            owners.get(prop.probable_owner_contact_id) if prop.probable_owner_contact_id else None
        )
        # the best listing's phone first, then any other listing's
        fallback_phone = next(
            (
                listing_phones[listing.id]
                for listing in sorted(listings, key=lambda listing: listing is not best)
                if listing.id in listing_phones
            ),
            None,
        )
        items.append(
            QueueItemOut(
                id=str(prop.id),
                property_id=prop.id,
                district=prop.district,
                sub_area=_sub_area(best.address_text if best else None, prop.district),
                rooms=prop.rooms,
                floor=prop.floor,
                total_floors=prop.total_floors,
                area_sqm=prop.area_sqm,
                price_usd=(prop.price_usd_min_minor // 100) if prop.price_usd_min_minor else 0,
                availability=AvailabilityOut(
                    status=_AVAILABILITY.get(prop.status, "unknown"),
                    at=prop.last_checked_at or prop.last_seen_at,
                ),
                owner=_owner_out(owner, fallback_phone),
                last_activity=_last_activity(prop, check, names),
                state=_state_out(prop, user, check, now, assignee_name),
                source=_primary_source(listings),
                property_type=cast(PropertyType, prop.property_type),
                deal_type=cast(DealType, prop.deal_type),
                land_area_sotix=prop.land_area_sotix,
                subtypes=list(prop.subtypes),
                market=prop.market,
                photo_url=photos.get(prop.id),
                source_url=_ad_url(listings, best),
            )
        )
    return items
