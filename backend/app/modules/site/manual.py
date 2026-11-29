"""Listings a realtor finds on another site and puts on the public site by hand. No CRM property
stands behind them, so the publication itself keeps their facts, their uploaded photos and two
CRM-only notes (where it was found, whom to call); it stays on the site until a realtor takes it
off. Also the CRM's list of everything on the site, both kinds."""

import io
import shutil
import uuid
from datetime import datetime
from pathlib import Path

import anyio.to_thread
from PIL import Image, ImageOps
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.problems import ApiError
from app.core.settings import photo_display_url
from app.ingestion.parse.districts import DISTRICTS
from app.modules.identity.models import User
from app.modules.properties.models import Property
from app.modules.site.models import Publication, PublicationPhoto, SiteRequest
from app.modules.site.schemas import (
    ManualPublicationIn,
    ManualPublicationOut,
    PhotoLayout,
    SitePublicationRow,
)
from app.modules.site.service import (
    PHONE_RE,
    check_contact,
    hidden_reason,
    kept_layouts,
    unique_slug,
)

MAX_PHOTOS = 30
MAX_PHOTO_BYTES = 15 * 1024 * 1024
# the gallery is about 800 px wide on a computer: 1600 keeps it sharp on a retina screen
PHOTO_MAX_SIDE = 1600
# the kinds a type can carry, the same keys the OLX parser writes
SUBTYPES: dict[str, frozenset[str]] = {
    "apartment": frozenset(),
    "house": frozenset({"house", "cottage", "part", "dacha", "townhouse"}),
    "commercial": frozenset(
        {
            "office",
            "shop",
            "salon",
            "restaurant",
            "warehouse",
            "building",
            "building_part",
            "free_purpose",
            "industrial",
            "maf",
            "recreation",
            "other",
        }
    ),
}


async def manual_or_404(session: AsyncSession, publication_id: uuid.UUID) -> Publication:
    pub = await session.get(Publication, publication_id)
    if pub is None or pub.kind != "manual":
        raise ApiError(404, "not_found", "manual listing not found")
    return pub


async def create_manual(session: AsyncSession, user: User) -> Publication:
    """An empty draft: the realtor uploads photos to it, then fills it in."""
    pub = Publication(
        kind="manual",
        property_id=None,
        title="",
        deal_type="rent",
        property_type="apartment",
        location_mode="district",
        contact_user_id=user.id,
        created_by=user.id,
    )
    session.add(pub)
    await session.flush()
    return pub


async def _photos(session: AsyncSession, pub: Publication) -> list[PublicationPhoto]:
    rows = await session.scalars(
        select(PublicationPhoto)
        .where(PublicationPhoto.publication_id == pub.id)
        .order_by(PublicationPhoto.created_at, PublicationPhoto.id)
    )
    return list(rows)


def _url(photo: PublicationPhoto) -> str:
    return photo_display_url(None, photo.storage_key) or ""


async def manual_view(session: AsyncSession, pub: Publication) -> ManualPublicationOut:
    photos = [_url(p) for p in await _photos(session, pub)]
    requests = await session.scalar(
        select(func.count()).select_from(SiteRequest).where(SiteRequest.publication_id == pub.id)
    )
    creator = await session.get(User, pub.created_by) if pub.created_by else None
    return ManualPublicationOut(
        id=pub.id,
        status=pub.status,  # type: ignore[arg-type]  # str columns, checked by constraints
        slug=pub.slug,
        title=pub.title,
        description=pub.description,
        deal_type=pub.deal_type,  # type: ignore[arg-type]
        property_type=pub.property_type,  # type: ignore[arg-type]
        subtypes=list(pub.subtypes),
        district=pub.district,
        rooms=pub.rooms,
        area_sqm=pub.area_sqm,
        floor=pub.floor,
        total_floors=pub.total_floors,
        land_area_sotix=pub.land_area_sotix,
        photo_urls=list(pub.photo_urls),
        available_photos=photos,
        photo_layout={url: PhotoLayout(**layout) for url, layout in pub.photo_layout.items()},
        gallery_frame=pub.gallery_frame,  # type: ignore[arg-type]
        show_price=pub.show_price,
        price_usd_minor=pub.price_usd_minor,
        contact_user_id=pub.contact_user_id,
        source_note=pub.source_note,
        owner_contact=pub.owner_contact,
        published_at=pub.published_at,
        visible=pub.status == "published",
        request_count=requests or 0,
        created_at=pub.created_at,
        created_by_name=creator.name if creator else None,
    )


async def save_manual(
    session: AsyncSession, pub: Publication, body: ManualPublicationIn
) -> Publication:
    """Store the realtor's text and facts. 422 for a phone number in the public text, an
    unknown district or kind, a photo not uploaded for this listing, or an inactive contact."""
    if PHONE_RE.search(body.title) or PHONE_RE.search(body.description):
        raise ApiError(
            422,
            "publication.phone_in_text",
            "remove phone numbers from the text: visitors call the contact realtor",
        )
    if body.district is not None and body.district not in DISTRICTS:
        raise ApiError(422, "publication.invalid_facts", f"unknown district {body.district!r}")
    allowed = SUBTYPES[body.property_type]
    if any(kind not in allowed for kind in body.subtypes):
        raise ApiError(
            422, "publication.invalid_facts", f"unknown kind for a {body.property_type} listing"
        )
    uploaded = {_url(p) for p in await _photos(session, pub)}
    if any(url not in uploaded for url in body.photo_urls):
        raise ApiError(
            422, "publication.unknown_photo", "photos must be the ones uploaded for this listing"
        )
    await check_contact(session, body.contact_user_id)
    chosen = list(dict.fromkeys(body.photo_urls))
    pub.title = body.title.strip()
    pub.description = body.description.strip()
    pub.deal_type = body.deal_type
    pub.property_type = body.property_type
    pub.subtypes = list(dict.fromkeys(body.subtypes))
    pub.district = body.district
    pub.rooms = body.rooms
    pub.area_sqm = body.area_sqm
    pub.floor = body.floor
    pub.total_floors = body.total_floors
    pub.land_area_sotix = body.land_area_sotix
    pub.photo_urls = chosen
    pub.photo_layout = kept_layouts(chosen, body.photo_layout)
    pub.gallery_frame = body.gallery_frame
    pub.show_price = body.show_price
    pub.price_usd_minor = body.price_usd_minor
    pub.contact_user_id = body.contact_user_id
    pub.source_note = body.source_note.strip()
    pub.owner_contact = body.owner_contact.strip()
    await session.flush()
    return pub


async def publish_manual(
    session: AsyncSession, pub: Publication, body: ManualPublicationIn, now: datetime
) -> Publication:
    """Save and publish: a public listing needs a title, a photo and a realtor to call. The
    slug is made once, so a link shared earlier keeps working."""
    if not body.title.strip():
        raise ApiError(422, "publication.title_required", "write a title")
    if not body.photo_urls:
        raise ApiError(422, "publication.photos_required", "pick at least one photo")
    if body.contact_user_id is None:
        raise ApiError(422, "publication.contact_required", "pick the realtor visitors call")
    await save_manual(session, pub, body)
    if pub.slug is None:
        pub.slug = await unique_slug(session, pub.district)
    if pub.status != "published":
        pub.status = "published"
        pub.published_at = now
    await session.flush()
    return pub


async def unpublish_manual(session: AsyncSession, pub: Publication) -> Publication:
    pub.status = "unpublished"
    await session.flush()
    return pub


async def delete_manual(session: AsyncSession, pub: Publication) -> None:
    """Delete the listing and its photo rows; its requests stay, without the listing. The
    caller removes the files (`remove_photo_dir`) once the deletion is committed."""
    await session.delete(pub)
    await session.flush()


def photo_dir_of(photo_dir: Path, publication_id: uuid.UUID) -> Path:
    return photo_dir / "site" / str(publication_id)


async def remove_photo_dir(photo_dir: Path, publication_id: uuid.UUID) -> None:
    await anyio.to_thread.run_sync(
        lambda: shutil.rmtree(photo_dir_of(photo_dir, publication_id), ignore_errors=True)
    )


def _check_image(data: bytes) -> None:
    with Image.open(io.BytesIO(data)) as img:
        img.verify()


def store_site_photo(
    photo_dir: Path, publication_id: uuid.UUID, data: bytes
) -> tuple[str, int, int]:
    """Save an uploaded photo as a JPEG (EXIF rotation applied, longest side PHOTO_MAX_SIDE)
    under an unguessable key; return the key and the stored size."""
    with Image.open(io.BytesIO(data)) as opened:
        transposed = ImageOps.exif_transpose(opened) or opened
        try:
            img = transposed.convert("RGB")
        finally:
            if transposed is not opened:
                transposed.close()
        with img:
            img.thumbnail((PHOTO_MAX_SIDE, PHOTO_MAX_SIDE), Image.Resampling.LANCZOS)
            key = f"site/{publication_id}/{uuid.uuid4().hex}.jpg"
            target = photo_dir / key
            target.parent.mkdir(parents=True, exist_ok=True)
            img.save(target, format="JPEG", quality=85, optimize=True)
            return key, img.width, img.height


async def add_photos(
    session: AsyncSession, pub: Publication, uploads: list[tuple[str, bytes]], photo_dir: Path
) -> None:
    """Store uploaded photos for the listing. Every file is checked before any is stored, so a
    bad one (422 `photo.invalid` / `photo.too_large`) leaves nothing half-done."""
    existing = len(await _photos(session, pub))
    if existing + len(uploads) > MAX_PHOTOS:
        raise ApiError(422, "photo.too_many", f"a listing holds at most {MAX_PHOTOS} photos")
    for name, data in uploads:
        if len(data) > MAX_PHOTO_BYTES:
            raise ApiError(422, "photo.too_large", f"{name}: larger than 15 MB")
        try:
            await anyio.to_thread.run_sync(_check_image, data)
        except Exception as exc:  # PIL raises many types for a file that isn't a picture
            raise ApiError(422, "photo.invalid", f"{name}: not a photo") from exc
    for _name, data in uploads:
        key, width, height = await anyio.to_thread.run_sync(
            store_site_photo, photo_dir, pub.id, data
        )
        session.add(
            PublicationPhoto(publication_id=pub.id, storage_key=key, width=width, height=height)
        )
    await session.flush()


async def remove_photo(session: AsyncSession, pub: Publication, url: str) -> str:
    """Drop an uploaded photo from the listing (and from its chosen photos); return its storage
    key so the caller removes the file once committed."""
    for photo in await _photos(session, pub):
        if _url(photo) == url:
            await session.delete(photo)
            pub.photo_urls = [u for u in pub.photo_urls if u != url]
            pub.photo_layout = {u: lay for u, lay in pub.photo_layout.items() if u != url}
            await session.flush()
            return photo.storage_key
    raise ApiError(404, "not_found", "no such photo on this listing")


async def site_publications(
    session: AsyncSession, status: str | None = None
) -> list[SitePublicationRow]:
    """Everything on (or meant for) the site, newest change first: listings published from a
    property and the ones added by hand."""
    stmt = select(Publication, Property).outerjoin(Property, Property.id == Publication.property_id)
    if status:
        stmt = stmt.where(Publication.status == status)
    rows = (await session.execute(stmt.order_by(Publication.updated_at.desc()).limit(500))).all()
    ids = [pub.id for pub, _ in rows]
    counts: dict[uuid.UUID, int] = {}
    if ids:
        counted = await session.execute(
            select(SiteRequest.publication_id, func.count())
            .where(SiteRequest.publication_id.in_(ids))
            .group_by(SiteRequest.publication_id)
        )
        counts = {pid: n for pid, n in counted if pid is not None}
    contacts = {pub.contact_user_id for pub, _ in rows if pub.contact_user_id}
    names: dict[uuid.UUID, str] = {}
    if contacts:
        named = await session.execute(select(User.id, User.name).where(User.id.in_(contacts)))
        names = {uid: name for uid, name in named}
    out = []
    for pub, prop in rows:
        src = prop if prop is not None else pub
        cover = pub.photo_urls[0] if pub.photo_urls else None
        on_site = pub.status == "published" and (
            prop is None or (prop.status != "inactive" and not prop.source_removed)
        )
        out.append(
            SitePublicationRow(
                id=pub.id,
                kind=pub.kind,
                property_id=pub.property_id,
                status=pub.status,
                slug=pub.slug,
                title=pub.title,
                cover_url=cover,
                cover_layout=(
                    PhotoLayout(**pub.photo_layout.get(cover, {})) if cover else PhotoLayout()
                ),
                deal_type=src.deal_type,
                property_type=src.property_type,
                district=src.district,
                price_usd_minor=(
                    pub.price_usd_minor
                    if pub.price_usd_minor is not None or prop is None
                    else prop.price_usd_min_minor
                ),
                show_price=pub.show_price,
                visible=on_site,
                hidden_reason=(
                    hidden_reason(prop) if prop is not None and pub.status == "published" else None
                ),
                request_count=counts.get(pub.id, 0),
                contact_name=names.get(pub.contact_user_id) if pub.contact_user_id else None,
                updated_at=pub.updated_at,
                published_at=pub.published_at,
            )
        )
    return out
