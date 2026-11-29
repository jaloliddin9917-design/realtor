"""What the public site reads: published listings — a property that is still available, or a
listing a realtor added by hand — as cards and as listing pages, and the agency's settings. Only
these fields ever leave for the public."""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import User
from app.modules.listings.fx import latest_rate
from app.modules.listings.schemas import DealType, PropertyType
from app.modules.properties.models import Property
from app.modules.site.models import Publication, SiteSettings
from app.modules.site.schemas import (
    PhotoLayout,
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
    """Published, and either added by hand (no property: it stays until a realtor takes it off)
    or a property that is neither marked taken/sold nor gone from its source. The property
    side of a row is None for a manual listing."""
    return (
        select(Publication, Property)
        .outerjoin(Property, Property.id == Publication.property_id)
        .where(
            Publication.status == "published",
            Publication.slug.is_not(None),
            or_(
                Publication.property_id.is_(None),
                and_(Property.status != "inactive", Property.source_removed.is_(False)),
            ),
        )
    )


# a property's listing reads its facts from the property, a manual one from itself
def _deal() -> Any:
    return func.coalesce(Property.deal_type, Publication.deal_type)


def _property_type() -> Any:
    return func.coalesce(Property.property_type, Publication.property_type)


def _district() -> Any:
    return func.coalesce(Property.district, Publication.district)


def _effective_price() -> Any:
    return func.coalesce(Publication.price_usd_minor, Property.price_usd_min_minor)


def _filtered(stmt: Select[Any], f: PublicFilters, *, with_type: bool = True) -> Select[Any]:
    if f.deal is not None:
        stmt = stmt.where(_deal() == f.deal)
    if with_type and f.property_type is not None:
        stmt = stmt.where(_property_type() == f.property_type)
    if f.district:
        stmt = stmt.where(_district() == f.district)
    if f.price_min is not None:
        stmt = stmt.where(_effective_price() >= f.price_min * 100)
    if f.price_max is not None:
        stmt = stmt.where(_effective_price() <= f.price_max * 100)
    return stmt


def _layout(pub: Publication, url: str) -> PhotoLayout:
    """How a photo sits in its frame; one the realtor never framed is shown whole."""
    return PhotoLayout(**pub.photo_layout.get(url, {}))


def _card_fields(pub: Publication, prop: Property | None) -> dict[str, Any]:
    # a manual listing (no property) carries the same fact columns itself
    src: Any = prop if prop is not None else pub
    price = (
        pub.price_usd_minor
        if pub.price_usd_minor is not None or prop is None
        else prop.price_usd_min_minor
    )
    return {
        "slug": pub.slug,
        "title": pub.title,
        "cover_url": pub.photo_urls[0] if pub.photo_urls else None,
        "cover_layout": _layout(pub, pub.photo_urls[0]) if pub.photo_urls else PhotoLayout(),
        "photo_count": len(pub.photo_urls),
        "deal_type": src.deal_type,
        "property_type": src.property_type,
        "district": src.district,
        "rooms": src.rooms,
        "area_sqm": src.area_sqm,
        "floor": src.floor,
        "total_floors": src.total_floors,
        "land_area_sotix": src.land_area_sotix,
        "subtypes": list(src.subtypes),
        "price_usd_minor": price if pub.show_price else None,
        # only a confirmed-available property carries a "checked" time
        "checked_at": (
            prop.last_checked_at if prop is not None and prop.status == "active" else None
        ),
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
    by_type = (
        _filtered(visible(), f, with_type=False)
        .with_only_columns(_property_type().label("ptype"))
        .subquery()
    )
    counts = (
        await session.execute(select(by_type.c.ptype, func.count()).group_by(by_type.c.ptype))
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
    if (
        prop is not None
        and pub.location_mode == "area"
        and prop.latitude is not None
        and prop.longitude is not None
    ):
        location = PublicLocation(
            latitude=prop.latitude, longitude=prop.longitude, radius_m=prop.location_radius_m
        )
    return PublicListing(
        **_card_fields(pub, prop),
        description=pub.description,
        photo_urls=list(pub.photo_urls),
        photo_layout={url: _layout(pub, url) for url in pub.photo_urls if url in pub.photo_layout},
        gallery_frame=pub.gallery_frame,
        building_type=prop.building_type if prop else None,
        renovation=prop.renovation if prop else None,
        is_furnished=prop.is_furnished if prop else None,
        year_built=prop.year_built if prop else None,
        market=prop.market if prop else None,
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
