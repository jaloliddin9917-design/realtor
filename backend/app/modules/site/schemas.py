"""Request and response bodies for the public site: the CRM's publication editor, the public
listing pages, call-back requests and the agency's settings."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.modules.listings.schemas import DealType, PropertyType

PublicationStatus = Literal["draft", "published", "unpublished"]
LocationMode = Literal["area", "district"]
HiddenReason = Literal["inactive", "removed"]
PhotoFit = Literal["contain", "cover"]
PublicationKind = Literal["property", "manual"]
GalleryFrame = Literal["4:3", "3:2", "16:9", "1:1"]


class PhotoLayout(BaseModel):
    """How one photo sits in its frame on the site. `contain` (the default) shows the whole
    photo and ignores the rest; `cover` fills the frame, scaled by `zoom` around the point
    (`x`, `y`), in percent of the photo's width and height."""

    fit: PhotoFit = "contain"
    zoom: float = Field(default=1.0, ge=1.0, le=3.0)
    x: float = Field(default=50.0, ge=0.0, le=100.0)
    y: float = Field(default=50.0, ge=0.0, le=100.0)


class PublicationIn(BaseModel):
    """What the realtor edits. `photo_urls` must be the property's own photos, in the order
    they should appear (the first is the cover); `price_usd_minor` None = the property's price."""

    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=5000)
    photo_urls: list[str] = Field(default_factory=list, max_length=40)
    show_price: bool = True
    price_usd_minor: int | None = Field(default=None, ge=0)
    contact_user_id: uuid.UUID | None = None
    location_mode: LocationMode = "area"
    # keyed by photo URL; only the chosen photos count, and a photo without one is shown whole
    photo_layout: dict[str, PhotoLayout] = Field(default_factory=dict)
    gallery_frame: GalleryFrame = "3:2"


class RealtorOut(BaseModel):
    """A realtor the editor can name as a listing's contact."""

    id: uuid.UUID
    name: str


class PublicationOut(BaseModel):
    """The editor's state: the saved publication, or (`saved` false) a draft prefilled from
    the property. `title` is empty in an unsaved draft: the app writes the default from the
    property's facts in the realtor's language."""

    property_id: uuid.UUID
    saved: bool
    status: PublicationStatus
    slug: str | None
    title: str
    description: str
    photo_urls: list[str]
    available_photos: list[str]
    show_price: bool
    price_usd_minor: int | None
    property_price_usd_minor: int | None
    contact_user_id: uuid.UUID | None
    location_mode: LocationMode
    photo_layout: dict[str, PhotoLayout]
    gallery_frame: GalleryFrame
    published_at: datetime | None
    # published AND the property is neither marked taken/sold nor removed from its source
    visible: bool
    hidden_reason: HiddenReason | None
    request_count: int


class ManualPublicationIn(BaseModel):
    """A listing a realtor found on another site and puts on ours by hand: everything the
    public page shows is typed here. `title` may stay empty in a draft (publishing needs it);
    `source_note` (where it was found) and `owner_contact` (whom to call) stay in the CRM."""

    title: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=5000)
    deal_type: DealType = "rent"
    property_type: PropertyType = "apartment"
    subtypes: list[str] = Field(default_factory=list, max_length=4)
    district: str | None = Field(default=None, max_length=32)
    rooms: int | None = Field(default=None, ge=0, le=50)
    area_sqm: float | None = Field(default=None, gt=0, le=100000)
    floor: int | None = Field(default=None, ge=-3, le=150)
    total_floors: int | None = Field(default=None, ge=1, le=150)
    land_area_sotix: float | None = Field(default=None, gt=0, le=100000)
    photo_urls: list[str] = Field(default_factory=list, max_length=40)
    photo_layout: dict[str, PhotoLayout] = Field(default_factory=dict)
    gallery_frame: GalleryFrame = "3:2"
    show_price: bool = True
    price_usd_minor: int | None = Field(default=None, ge=0)
    contact_user_id: uuid.UUID | None = None
    source_note: str = Field(default="", max_length=500)
    owner_contact: str = Field(default="", max_length=64)


class ManualPublicationOut(BaseModel):
    """The manual listing's editor state. `available_photos` are the photos uploaded for it."""

    id: uuid.UUID
    status: PublicationStatus
    slug: str | None
    title: str
    description: str
    deal_type: DealType
    property_type: PropertyType
    subtypes: list[str]
    district: str | None
    rooms: int | None
    area_sqm: float | None
    floor: int | None
    total_floors: int | None
    land_area_sotix: float | None
    photo_urls: list[str]
    available_photos: list[str]
    photo_layout: dict[str, PhotoLayout]
    gallery_frame: GalleryFrame
    show_price: bool
    price_usd_minor: int | None
    contact_user_id: uuid.UUID | None
    source_note: str
    owner_contact: str
    published_at: datetime | None
    # a manual listing is on the site exactly while it is published
    visible: bool
    request_count: int
    created_at: datetime
    created_by_name: str | None


class SitePublicationRow(BaseModel):
    """One listing in the CRM's list of everything on the site: published from a property or
    added by hand. `price_usd_minor` is the real price even when the site hides it."""

    id: uuid.UUID
    kind: PublicationKind
    property_id: uuid.UUID | None
    status: PublicationStatus
    slug: str | None
    title: str
    cover_url: str | None
    cover_layout: PhotoLayout
    deal_type: DealType
    property_type: PropertyType
    district: str | None
    price_usd_minor: int | None
    show_price: bool
    visible: bool
    hidden_reason: HiddenReason | None
    request_count: int
    contact_name: str | None
    updated_at: datetime
    published_at: datetime | None


# --- the public site (no login) -------------------------------------------------------------


class PublicSite(BaseModel):
    """The agency's name and contacts (empty strings until an admin fills them in) and the
    dollar rate for the "≈ … so'm" line."""

    agency_name: str
    phone: str
    telegram: str
    address: str
    usd_uzs: Decimal | None


class PublicContact(BaseModel):
    """The realtor visitors reach about a listing."""

    name: str
    phone: str
    telegram: str | None


class PublicCard(BaseModel):
    """One published listing in the public list. `price_usd_minor` is None when the realtor
    hid the price ("Narxi kelishiladi"); `checked_at` is when a realtor last confirmed it is
    still available (None before the first check)."""

    slug: str
    title: str
    cover_url: str | None
    # how the cover sits in the card's 4:3 frame (whole, unless the realtor framed it)
    cover_layout: PhotoLayout
    photo_count: int
    deal_type: DealType
    property_type: PropertyType
    district: str | None
    rooms: int | None
    area_sqm: float | None
    floor: int | None
    total_floors: int | None
    land_area_sotix: float | None
    subtypes: list[str]
    price_usd_minor: int | None
    checked_at: datetime | None
    published_at: datetime


class PublicTypeCount(BaseModel):
    property_type: PropertyType
    count: int


class PublicListingsPage(BaseModel):
    """A page of public cards, newest first, plus each type's count under the other filters."""

    items: list[PublicCard]
    total: int
    page: int
    page_size: int
    counts: list[PublicTypeCount]


class PublicLocation(BaseModel):
    """The approximate area (OLX gives a ~2 km area, never the building); only when the
    realtor chose to show it on the map."""

    latitude: float
    longitude: float
    radius_m: int | None


class PublicListing(PublicCard):
    """The public listing page. Never the owner's name or phone, the source link or an exact
    address."""

    description: str
    photo_urls: list[str]
    photo_layout: dict[str, PhotoLayout]
    gallery_frame: GalleryFrame
    building_type: str | None
    renovation: str | None
    is_furnished: bool | None
    year_built: int | None
    market: str | None
    location: PublicLocation | None
    contact: PublicContact | None


# --- call-back requests ---------------------------------------------------------------------

RequestStatus = Literal["new", "called"]


class PublicRequestIn(BaseModel):
    """A visitor's call-back request: about a listing (`slug`) or a general wish. `website` is
    a honeypot the form hides from people; a bot that fills it is answered but not stored."""

    name: str = Field(min_length=1, max_length=80)
    # checked by `normalize_uz_phone`, so a short number gets `request.invalid_phone`
    phone: str = Field(min_length=1, max_length=24)
    message: str = Field(default="", max_length=1000)
    wish: str = Field(default="", max_length=500)
    slug: str | None = Field(default=None, max_length=64)
    website: str = Field(default="", max_length=200)


class RequestAccepted(BaseModel):
    ok: bool = True


class RequestListingOut(BaseModel):
    """The listing a request is about, as the CRM shows it (the real price, even if hidden on
    the site). A manual listing has no property: the CRM opens it by `publication_id`."""

    publication_id: uuid.UUID
    kind: PublicationKind
    property_id: uuid.UUID | None
    slug: str | None
    title: str
    cover_url: str | None
    price_usd_minor: int | None
    deal_type: DealType


class SiteRequestOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    name: str
    phone: str
    message: str
    wish: str
    status: RequestStatus
    listing: RequestListingOut | None
    assigned_user_id: uuid.UUID | None
    assigned_name: str | None
    called_at: datetime | None
    called_by_name: str | None


class RequestCountOut(BaseModel):
    """New requests this user can act on: theirs and the unassigned ones (an admin: all)."""

    new: int


# --- the agency's settings (admin) ----------------------------------------------------------


class SiteSettingsIn(BaseModel):
    """Empty strings clear a field. The phone must be Uzbek (normalized to +998…); Telegram is
    a username, `@username` or a t.me link (stored as the bare username)."""

    agency_name: str = Field(default="", max_length=80)
    phone: str = Field(default="", max_length=24)
    telegram: str = Field(default="", max_length=64)
    address: str = Field(default="", max_length=200)


class SiteSettingsOut(BaseModel):
    agency_name: str
    phone: str
    telegram: str
    address: str
    updated_at: datetime
