"""Publishing a property to the public site, and the rule for when it shows there."""

import re
import secrets
import string
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.problems import ApiError
from app.core.settings import photo_display_url
from app.modules.identity.models import User
from app.modules.listings.models import Listing, ListingPhoto
from app.modules.properties.models import Property
from app.modules.site.contacts import normalize_telegram
from app.modules.site.models import Publication, SiteRequest, SiteSettings
from app.modules.site.query import site_settings
from app.modules.site.requests import normalize_uz_phone
from app.modules.site.schemas import (
    HiddenReason,
    PhotoLayout,
    PublicationIn,
    PublicationOut,
    SiteSettingsIn,
)

SLUG_CHARS = string.ascii_lowercase + string.digits
# An Uzbek phone number in any common spelling (+998 90 123 45 67, 90-123-45-67, 901234567).
# OLX descriptions often carry the owner's number, and a public page must never show it.
PHONE_RE = re.compile(r"(?:\+?998[\s\-.()]*)?\(?\d{2}\)?[\s\-.]*\d{3}[\s\-.]*\d{2}[\s\-.]*\d{2}")


def strip_phones(text: str) -> str:
    """The text without phone numbers, for a draft prefilled from an OLX description."""
    return re.sub(r"[ \t]{2,}", " ", PHONE_RE.sub("", text)).strip()


def hidden_reason(prop: Property) -> HiddenReason | None:
    """Why a published listing is off the site: the property is marked taken/sold, or its
    ads are gone from the source."""
    if prop.status == "inactive":
        return "inactive"
    if prop.source_removed:
        return "removed"
    return None


def is_visible(pub: Publication, prop: Property) -> bool:
    return pub.status == "published" and hidden_reason(prop) is None


async def available_photos(session: AsyncSession, prop: Property) -> list[str]:
    """Every photo of the property's listings, oldest listing first, without repeats."""
    rows = await session.execute(
        select(ListingPhoto.source_url, ListingPhoto.storage_key)
        .join(Listing, Listing.id == ListingPhoto.listing_id)
        .where(Listing.property_id == prop.id)
        .order_by(Listing.first_seen_at, Listing.id, ListingPhoto.position)
    )
    urls: list[str] = []
    for source_url, storage_key in rows:
        url = photo_display_url(source_url, storage_key)
        if url and url not in urls:
            urls.append(url)
    return urls


async def _newest_description(session: AsyncSession, prop: Property) -> str:
    text = await session.scalar(
        select(Listing.description)
        .where(Listing.property_id == prop.id, Listing.description != "")
        .order_by(Listing.first_seen_at.desc())
        .limit(1)
    )
    return strip_phones(text or "")


async def publication_of(session: AsyncSession, prop: Property) -> Publication | None:
    pub: Publication | None = await session.scalar(
        select(Publication).where(Publication.property_id == prop.id)
    )
    return pub


async def publication_view(session: AsyncSession, prop: Property, user: User) -> PublicationOut:
    pub = await publication_of(session, prop)
    photos = await available_photos(session, prop)
    if pub is None:
        return PublicationOut(
            property_id=prop.id,
            saved=False,
            status="draft",
            slug=None,
            title="",
            description=await _newest_description(session, prop),
            photo_urls=photos,
            available_photos=photos,
            show_price=True,
            price_usd_minor=None,
            property_price_usd_minor=prop.price_usd_min_minor,
            contact_user_id=user.id,
            location_mode="area" if prop.latitude is not None else "district",
            photo_layout={},
            gallery_frame="3:2",
            published_at=None,
            visible=False,
            hidden_reason=None,
            request_count=0,
        )
    requests = await session.scalar(
        select(func.count()).select_from(SiteRequest).where(SiteRequest.publication_id == pub.id)
    )
    return PublicationOut(
        property_id=prop.id,
        saved=True,
        status=pub.status,  # type: ignore[arg-type]  # str column, checked by a constraint
        slug=pub.slug,
        title=pub.title,
        description=pub.description,
        photo_urls=list(pub.photo_urls),
        available_photos=photos,
        show_price=pub.show_price,
        price_usd_minor=pub.price_usd_minor,
        property_price_usd_minor=prop.price_usd_min_minor,
        contact_user_id=pub.contact_user_id,
        location_mode=pub.location_mode,  # type: ignore[arg-type]
        photo_layout={url: PhotoLayout(**layout) for url, layout in pub.photo_layout.items()},
        gallery_frame=pub.gallery_frame,  # type: ignore[arg-type]  # checked by a constraint
        published_at=pub.published_at,
        visible=is_visible(pub, prop),
        hidden_reason=hidden_reason(prop) if pub.status == "published" else None,
        request_count=requests or 0,
    )


async def save_publication(
    session: AsyncSession, prop: Property, body: PublicationIn, user: User
) -> Publication:
    """Create or update the property's public version. Photos must be the property's own (a
    public page never shows an arbitrary URL); the contact must be an active user."""
    if PHONE_RE.search(body.title) or PHONE_RE.search(body.description):
        raise ApiError(
            422,
            "publication.phone_in_text",
            "remove phone numbers from the text: visitors call the contact realtor",
        )
    photos = await available_photos(session, prop)
    unknown = [url for url in body.photo_urls if url not in photos]
    if unknown:
        raise ApiError(422, "publication.unknown_photo", "photos must be the property's own")
    await check_contact(session, body.contact_user_id)
    pub = await publication_of(session, prop)
    if pub is None:
        pub = Publication(property_id=prop.id, created_by=user.id, title=body.title)
        session.add(pub)
    pub.title = body.title.strip()
    pub.description = body.description.strip()
    chosen = list(dict.fromkeys(body.photo_urls))
    pub.photo_urls = chosen
    pub.photo_layout = kept_layouts(chosen, body.photo_layout)
    pub.gallery_frame = body.gallery_frame
    pub.show_price = body.show_price
    pub.price_usd_minor = body.price_usd_minor
    pub.contact_user_id = body.contact_user_id
    pub.location_mode = body.location_mode
    await session.flush()
    return pub


def kept_layouts(chosen: list[str], layouts: dict[str, PhotoLayout]) -> dict[str, Any]:
    """The layouts worth storing: only the chosen photos keep one, and a layout left as the
    default (shown whole) is not stored at all."""
    return {
        url: layout.model_dump()
        for url, layout in layouts.items()
        if url in chosen and layout != PhotoLayout()
    }


async def check_contact(session: AsyncSession, contact_user_id: uuid.UUID | None) -> None:
    """422 unless the listing's contact (when given) is an active user."""
    if contact_user_id is not None:
        contact = await session.get(User, contact_user_id)
        if contact is None or not contact.active:
            raise ApiError(422, "publication.unknown_contact", "the contact must be an active user")


async def unique_slug(session: AsyncSession, district: str | None) -> str:
    base = (district or "toshkent").replace("_", "-")
    while True:
        slug = f"{base}-{''.join(secrets.choice(SLUG_CHARS) for _ in range(6))}"
        taken = await session.scalar(select(Publication.id).where(Publication.slug == slug))
        if taken is None:
            return slug


async def publish(
    session: AsyncSession, prop: Property, body: PublicationIn, user: User, now: datetime
) -> Publication:
    """Save and publish in one step. A listing needs a photo and a contact to go public; its
    slug is made once, so links shared before an edit or an unpublish keep working."""
    if not body.photo_urls:
        raise ApiError(422, "publication.photos_required", "pick at least one photo")
    if body.contact_user_id is None:
        raise ApiError(422, "publication.contact_required", "pick the realtor visitors call")
    pub = await save_publication(session, prop, body, user)
    if pub.slug is None:
        pub.slug = await unique_slug(session, prop.district)
    if pub.status != "published":
        pub.status = "published"
        pub.published_at = now
    await session.flush()
    return pub


async def unpublish(session: AsyncSession, prop: Property) -> Publication:
    pub = await publication_of(session, prop)
    if pub is None:
        raise ApiError(404, "not_found", "the property has no publication")
    pub.status = "unpublished"
    await session.flush()
    return pub


async def property_or_404(session: AsyncSession, property_id: uuid.UUID) -> Property:
    prop = await session.get(Property, property_id)
    if prop is None:
        raise ApiError(404, "not_found", "property not found")
    return prop


async def save_site_settings(session: AsyncSession, body: SiteSettingsIn) -> SiteSettings:
    """Store the agency's name and contacts; 422 for a phone that isn't Uzbek or a Telegram
    value that can't be a username."""
    phone = normalize_uz_phone(body.phone) if body.phone.strip() else ""
    if phone is None:
        raise ApiError(422, "site.invalid_phone", "enter an Uzbek phone number")
    telegram = normalize_telegram(body.telegram)
    if telegram is None:
        raise ApiError(422, "site.invalid_telegram", "enter a Telegram username")
    row = await site_settings(session)
    row.agency_name = body.agency_name.strip()
    row.phone = phone
    row.telegram = telegram
    row.address = body.address.strip()
    await session.flush()
    await session.refresh(row)
    return row
