"""What the public site reads: published listings whose property is still available, as cards
and as listing pages, and the agency's settings. Only these fields ever leave for the public."""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import User
from app.modules.listings.fx import latest_rate
from app.modules.listings.schemas import DealType, PropertyType
from app.modules.properties.models import Property
from app.modules.site.models import Publication, SiteSettings
from app.modules.site.schemas import (
    PublicCard,
    PublicContact,
    PublicListing,
    PublicListingsPage,
    PublicLocation,
    PublicSite,
    PublicTypeCount,
)

PUBLIC_PAGE_SIZE = 12


@dataclass(frozen=True)
class PublicFilters:
    deal: DealType | None = None
    property_type: PropertyType | None = None
    district: str | None = None
    # whole dollars, like the CRM filters
    price_min: int | None = None
    price_max: int | None = None


def visible() -> Select[tuple[Publication, Property]]:
    """Published, and the property is neither marked taken/sold nor gone from its source."""
    return (
        select(Publication, Property)
        .join(Property, Property.id == Publication.property_id)
        .where(
            Publication.status == "published",
            Publication.slug.is_not(None),
            Property.status != "inactive",
            Property.source_removed.is_(False),
        )
    )


def _effective_price() -> Any:
    return func.coalesce(Publication.price_usd_minor, Property.price_usd_min_minor)


def _filtered(stmt: Select[Any], f: PublicFilters, *, with_type: bool = True) -> Select[Any]:
    if f.deal is not None:
        stmt = stmt.where(Property.deal_type == f.deal)
    if with_type and f.property_type is not None:
        stmt = stmt.where(Property.property_type == f.property_type)
    if f.district:
        stmt = stmt.where(Property.district == f.district)
    if f.price_min is not None:
        stmt = stmt.where(_effective_price() >= f.price_min * 100)
    if f.price_max is not None:
        stmt = stmt.where(_effective_price() <= f.price_max * 100)
    return stmt


def _card_fields(pub: Publication, prop: Property) -> dict[str, Any]:
    price = pub.price_usd_minor if pub.price_usd_minor is not None else prop.price_usd_min_minor
    return {
        "slug": pub.slug,
        "title": pub.title,
        "cover_url": pub.photo_urls[0] if pub.photo_urls else None,
        "photo_count": len(pub.photo_urls),
        "deal_type": prop.deal_type,
        "property_type": prop.property_type,
        "district": prop.district,
        "rooms": prop.rooms,
        "area_sqm": prop.area_sqm,
        "floor": prop.floor,
        "total_floors": prop.total_floors,
        "land_area_sotix": prop.land_area_sotix,
        "subtypes": list(prop.subtypes),
        "price_usd_minor": price if pub.show_price else None,
        # only a confirmed-available property carries a "checked" time
        "checked_at": prop.last_checked_at if prop.status == "active" else None,
        "published_at": pub.published_at,
    }


async def public_cards(
    session: AsyncSession, f: PublicFilters, page: int = 1, page_size: int = PUBLIC_PAGE_SIZE
) -> PublicListingsPage:
    stmt = _filtered(visible(), f)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (
        await session.execute(
            stmt.order_by(Publication.published_at.desc(), Publication.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    by_type = _filtered(visible(), f, with_type=False).subquery()
    counts = (
        await session.execute(
            select(by_type.c.property_type, func.count()).group_by(by_type.c.property_type)
        )
    ).all()
    return PublicListingsPage(
        items=[PublicCard(**_card_fields(pub, prop)) for pub, prop in rows],
        total=total,
        page=page,
        page_size=page_size,
        counts=[PublicTypeCount(property_type=t, count=n) for t, n in counts],
    )


async def public_listing(session: AsyncSession, slug: str) -> PublicListing | None:
    row = (await session.execute(visible().where(Publication.slug == slug))).first()
    if row is None:
        return None
    pub, prop = row
    contact = await session.get(User, pub.contact_user_id) if pub.contact_user_id else None
    location = None
    if pub.location_mode == "area" and prop.latitude is not None and prop.longitude is not None:
        location = PublicLocation(
            latitude=prop.latitude, longitude=prop.longitude, radius_m=prop.location_radius_m
        )
    return PublicListing(
        **_card_fields(pub, prop),
        description=pub.description,
        photo_urls=list(pub.photo_urls),
        building_type=prop.building_type,
        renovation=prop.renovation,
        is_furnished=prop.is_furnished,
        year_built=prop.year_built,
        market=prop.market,
        location=location,
        contact=(
            PublicContact(name=contact.name, phone=contact.phone_e164, telegram=contact.telegram)
            if contact is not None and contact.active
            else None
        ),
    )


async def site_settings(session: AsyncSession) -> SiteSettings:
    """The settings row, created empty on first use."""
    row = await session.get(SiteSettings, 1)
    if row is None:
        row = SiteSettings(id=1)
        session.add(row)
        await session.flush()
    return row


async def public_site(session: AsyncSession) -> PublicSite:
    row = await session.get(SiteSettings, 1)
    rate = await latest_rate(session)
    return PublicSite(
        agency_name=row.agency_name if row else "",
        phone=row.phone if row else "",
        telegram=row.telegram if row else "",
        address=row.address if row else "",
        usd_uzs=rate.usd_uzs if rate else None,
    )
