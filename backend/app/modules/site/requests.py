"""Call-back requests from the public site: taking them in (with the abuse guards) and the
CRM inbox — a listing request belongs to its contact realtor, a general one to whoever takes it."""

import hashlib
import hmac
import re
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.problems import ApiError
from app.modules.identity.models import User
from app.modules.properties.models import Property
from app.modules.site.models import Publication, SiteRequest
from app.modules.site.schemas import (
    PublicRequestIn,
    RequestListingOut,
    RequestStatus,
    SiteRequestOut,
)

RATE_WINDOW = timedelta(minutes=10)
RATE_LIMIT = 5
INBOX_LIMIT = 200


def normalize_uz_phone(raw: str) -> str | None:
    """`+998XXXXXXXXX` from any common spelling of an Uzbek number, else None."""
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 9:
        digits = "998" + digits
    if len(digits) == 12 and digits.startswith("998"):
        return "+" + digits
    return None


def hash_ip(ip: str, secret: str) -> str:
    """A salted hash of the visitor's IP: enough to rate-limit, useless to identify anyone."""
    return hmac.new(secret.encode(), ip.encode(), hashlib.sha256).hexdigest()


async def create_request(
    session: AsyncSession, body: PublicRequestIn, ip_hash: str, now: datetime
) -> SiteRequest | None:
    """Store a visitor's request; None for a bot caught by the honeypot. 422
    `request.invalid_phone` for a number that isn't Uzbek, 429 `request.too_many` after
    RATE_LIMIT requests from one IP hash within RATE_WINDOW."""
    if body.website:
        return None
    phone = normalize_uz_phone(body.phone)
    if phone is None:
        raise ApiError(422, "request.invalid_phone", "enter an Uzbek phone number")
    recent = await session.scalar(
        select(func.count())
        .select_from(SiteRequest)
        .where(SiteRequest.ip_hash == ip_hash, SiteRequest.created_at >= now - RATE_WINDOW)
    )
    if (recent or 0) >= RATE_LIMIT:
        raise ApiError(429, "request.too_many", "too many requests, please try again later")
    pub = None
    if body.slug:
        # any publication with this slug, even one hidden a moment ago: keep the context
        pub = await session.scalar(select(Publication).where(Publication.slug == body.slug))
    req = SiteRequest(
        created_at=now,
        name=body.name.strip(),
        phone=phone,
        message=body.message.strip(),
        wish=body.wish.strip(),
        publication_id=pub.id if pub else None,
        assigned_user_id=pub.contact_user_id if pub else None,
        ip_hash=ip_hash,
    )
    session.add(req)
    await session.flush()
    return req


def _visible_to(user: User) -> Any:
    if user.role == "admin":
        return true()
    return or_(SiteRequest.assigned_user_id == user.id, SiteRequest.assigned_user_id.is_(None))


async def _out(session: AsyncSession, reqs: list[SiteRequest]) -> list[SiteRequestOut]:
    pub_ids = {r.publication_id for r in reqs if r.publication_id}
    user_ids = {u for r in reqs for u in (r.assigned_user_id, r.called_by_id) if u}
    pubs: dict[uuid.UUID, tuple[Publication, Property | None]] = {}
    if pub_ids:
        # a manual listing has no property: its own columns carry the price and the deal
        rows = await session.execute(
            select(Publication, Property)
            .outerjoin(Property, Property.id == Publication.property_id)
            .where(Publication.id.in_(pub_ids))
        )
        pubs = {pub.id: (pub, prop) for pub, prop in rows}
    names: dict[uuid.UUID, str] = {}
    if user_ids:
        rows_named = await session.execute(select(User.id, User.name).where(User.id.in_(user_ids)))
        names = {uid: name for uid, name in rows_named}
    out = []
    for r in reqs:
        listing = None
        if r.publication_id in pubs:
            pub, prop = pubs[r.publication_id]
            listing = RequestListingOut(
                publication_id=pub.id,
                kind=pub.kind,  # type: ignore[arg-type]  # str column, checked by a constraint
                property_id=prop.id if prop is not None else None,
                slug=pub.slug,
                title=pub.title,
                cover_url=pub.photo_urls[0] if pub.photo_urls else None,
                price_usd_minor=(
                    pub.price_usd_minor
                    if pub.price_usd_minor is not None or prop is None
                    else prop.price_usd_min_minor
                ),
                deal_type=(prop.deal_type if prop is not None else pub.deal_type),  # type: ignore[arg-type]
            )
        out.append(
            SiteRequestOut(
                id=r.id,
                created_at=r.created_at,
                name=r.name,
                phone=r.phone,
                message=r.message,
                wish=r.wish,
                status=r.status,  # type: ignore[arg-type]
                listing=listing,
                assigned_user_id=r.assigned_user_id,
                assigned_name=names.get(r.assigned_user_id) if r.assigned_user_id else None,
                called_at=r.called_at,
                called_by_name=names.get(r.called_by_id) if r.called_by_id else None,
            )
        )
    return out


async def list_requests(
    session: AsyncSession, user: User, status: RequestStatus | None
) -> list[SiteRequestOut]:
    stmt = select(SiteRequest).where(_visible_to(user))
    if status is not None:
        stmt = stmt.where(SiteRequest.status == status)
    rows = (
        await session.execute(stmt.order_by(SiteRequest.created_at.desc()).limit(INBOX_LIMIT))
    ).scalars()
    return await _out(session, list(rows))


async def request_out(session: AsyncSession, req: SiteRequest) -> SiteRequestOut:
    return (await _out(session, [req]))[0]


async def _mine_or_open(session: AsyncSession, request_id: uuid.UUID, user: User) -> SiteRequest:
    req = await session.get(SiteRequest, request_id)
    if req is None:
        raise ApiError(404, "not_found", "request not found")
    if user.role != "admin" and req.assigned_user_id not in (None, user.id):
        raise ApiError(409, "request.taken", "another realtor has this request")
    return req


async def take(session: AsyncSession, request_id: uuid.UUID, user: User) -> SiteRequest:
    """Assign an open request to the user; 409 `request.taken` if another realtor has it."""
    req = await _mine_or_open(session, request_id, user)
    if req.assigned_user_id is None:
        req.assigned_user_id = user.id
    await session.flush()
    return req


async def mark_called(
    session: AsyncSession, request_id: uuid.UUID, user: User, now: datetime
) -> SiteRequest:
    """Close a request; calling an open one takes it too."""
    req = await _mine_or_open(session, request_id, user)
    if req.assigned_user_id is None:
        req.assigned_user_id = user.id
    req.status = "called"
    req.called_at = now
    req.called_by_id = user.id
    await session.flush()
    return req


async def count_new(session: AsyncSession, user: User) -> int:
    n = await session.scalar(
        select(func.count())
        .select_from(SiteRequest)
        .where(SiteRequest.status == "new", _visible_to(user))
    )
    return n or 0
