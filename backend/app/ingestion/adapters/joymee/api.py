"""Joymee's app API (`https://api.joymee.uz/api/v1`), as its own website uses it — no login.

The list endpoint filters by deal (long-term rent), type, region (Toshkent shahri) and advertiser
(owners — Joymee's own "Egasi" filter); the detail endpoint carries everything else, the owner's
phone number included. The codes below are Joymee's own enums, read from its web app.
"""

from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

from app.ingestion.adapters.base import RawPayload
from app.ingestion.parse import normalize_phone
from app.ingestion.parse.districts import match_district

API = "https://api.joymee.uz/api/v1"
SITE = "https://joymee.uz"
TASHKENT_CITY = 59  # region "Toshkent shahri"
OWNER = 1  # advertiser_type: 1 OWNER, 2 AGENCY

# our segment → Joymee's codes (and back)
LIST_PROPERTY_TYPES = {"apartment": 1, "house": 2, "commercial": 4}
LIST_DEAL_TYPES = {"rent": 2, "sale": 3}
PROPERTY_TYPES = {code: name for name, code in LIST_PROPERTY_TYPES.items()}
DEAL_TYPES = {code: name for name, code in LIST_DEAL_TYPES.items()}
CURRENCIES = {1: "UZS", 2: "USD"}
# repair: 1 REQUIRED, 2 GOOD, 3 COSMETIC, 4 EURO, 5 DESIGN, 6 CAPITAL (no match of ours)
RENOVATIONS = {1: "needs_repair", 2: "average", 3: "cosmetic", 4: "euro", 5: "designer"}
MARKETS = {1: "secondary", 2: "new_building"}  # apartment_type: 1 SECONDARY, 2 NEW


def list_url(property_type: str, deal_type: str, page: int) -> str:
    """Page `page` of the owner ads of one segment in Toshkent shahri, newest first."""
    params = {
        "deal_type": LIST_DEAL_TYPES[deal_type],
        "property_type": LIST_PROPERTY_TYPES[property_type],
        "region": TASHKENT_CITY,
        "advertiser_type": OWNER,
        "ordering": "newest",
        "page": page,
    }
    return f"{API}/announcement/?{urlencode(params)}"


def detail_url(announcement_id: str) -> str:
    return f"{API}/announcement/{announcement_id}/"


def item_signature(item: dict[str, Any]) -> str:
    """What makes a listed ad worth fetching again: a bump, a new price or a new title."""
    pricing = item.get("pricing") or {}
    return "|".join(
        str(x)
        for x in (
            item.get("ads_at"),
            pricing.get("price"),
            pricing.get("currency"),
            item.get("title"),
        )
    )


def iso_time(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _int(value: Any) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def _float(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def ad_to_payload(ad: dict[str, Any]) -> RawPayload:
    aid = str(ad["id"])
    detail = ad.get("detail") or {}
    pricing = ad.get("pricing") or {}
    title = str(ad.get("title") or "")
    structured: dict[str, Any] = {"title": title}

    price, currency = (
        _float(pricing.get("price")),
        CURRENCIES.get(_int(pricing.get("currency")) or 0),
    )
    if price is not None and currency:
        structured["price_amount_minor"] = int(round(price * 100))
        structured["price_currency"] = currency
    for source_key, key in (
        ("room_quantity", "rooms"),
        ("floor_number", "floor"),
        ("floors_count", "total_floors"),
    ):
        number = _int(detail.get(source_key))
        if number is not None:
            structured[key] = number
    area = _float(detail.get("area_m2"))
    if area:
        structured["area_sqm"] = area
    renovation = RENOVATIONS.get(_int(detail.get("repair")) or 0)
    if renovation:
        structured["renovation"] = renovation
    market = MARKETS.get(_int(detail.get("apartment_type")) or 0)
    if market:
        structured["market"] = market

    address = str(ad.get("address_line") or "")
    district = match_district(str((ad.get("district") or {}).get("name") or "")) or match_district(
        address
    )
    if district:
        structured["district"] = district
    location = ad.get("location") or {}
    lat, lon = _float(location.get("latitude")), _float(location.get("longitude"))
    if lat is not None and lon is not None:
        # the owner puts the pin on Joymee's map themselves
        structured.update(
            latitude=lat, longitude=lon, location_radius_m=None, location_precise=True
        )
    if address:
        structured["location_label"] = address

    deal = DEAL_TYPES.get(_int(ad.get("deal_type")) or 0)
    if deal:
        structured["deal_type"] = deal
    property_type = PROPERTY_TYPES.get(_int(ad.get("property_type")) or 0)
    if property_type:
        structured["property_type"] = property_type
    advertiser = _int(ad.get("advertiser_type"))
    if advertiser is not None:
        # Joymee's own owner/agency mark — the owners-only gate reads it like OLX's business flag
        structured["business_account"] = advertiser != OWNER
    if ad.get("mortgage_available") is not None:
        structured["attributes"] = {"mortgage_available": bool(ad["mortgage_available"])}

    phone = normalize_phone(str(ad["phone_number"])) if ad.get("phone_number") else None
    hints: list[tuple[str, str]] = [("phone", phone)] if phone else []
    media = [m for m in ad.get("media") or [] if isinstance(m, dict)]
    photos = [
        str((m.get("file") or {}).get("url") or m.get("url"))
        for m in sorted(media, key=lambda m: _int(m.get("order")) or 0)
        if (m.get("file") or {}).get("url") or m.get("url")
    ]
    return RawPayload(
        external_id=aid,
        url=f"{SITE}/announcements/{aid}",
        posted_at=iso_time(ad.get("ads_at")),
        text=f"{title}\n{ad.get('description') or ''}".strip(),
        structured=structured,
        sender_username=None,
        contact_hints=hints,
        photo_refs=photos,
        # verbatim, so `reparse` can redo today's normalisation with tomorrow's rules
        payload={"ad": ad},
    )
