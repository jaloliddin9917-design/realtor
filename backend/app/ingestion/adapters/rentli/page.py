"""Reading rentli.uz: its sitemap and its property pages.

A property page carries the listing twice: a schema.org `RealEstateListing` block, and — in the
React Server Components data Next.js pushes into `self.__next_f` — the whole property object the
page renders from. `extract_property` finds both; `property_to_payload` turns them into a
`RawPayload` shaped like the OLX adapter's, so the rest of the pipeline treats both sources alike.
"""

import json
import re
from datetime import UTC, datetime
from typing import Any

from app.ingestion.adapters.base import RawPayload
from app.ingestion.parse import normalize_phone
from app.ingestion.parse.districts import match_district

BASE = "https://rentli.uz"
# Rentli places a listing by its address, not by an exact pin: show the area, not a dot
APPROX_RADIUS_M = 300
OWNER_SELLER = "Собственник"

_PUSH = re.compile(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)', re.S)
_LD = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
_URL_ENTRY = re.compile(r"<url>(.*?)</url>", re.S)
_UZ_PROPERTY = re.compile(r"<loc>\s*https?://[^<]*/uz/property/(\d+)\s*</loc>")
_LASTMOD = re.compile(r"<lastmod>\s*([^<]+?)\s*</lastmod>")
_ANCHOR = '"area_is_approximate"'
_MAX_WALK_BACK = 50_000

DEALS = {"rent": "rent", "sale": "sale"}
TYPES = {
    "apartment": "apartment",
    "room": "apartment",
    "house": "house",
    "commercial": "commercial",
    "office": "commercial",
}
MARKETS = {"Вторичка": "secondary", "Новостройка": "new_building"}
# the characteristics worth keeping with the listing (display-only, like OLX's `attributes`)
BAG_FIELDS = ("deposit", "condition", "amenities", "location_type", "seller_type")


def iso_time(value: Any) -> datetime | None:
    """A Rentli timestamp ("2026-11-29T13:07:21.98Z"), timezone-aware; None if unreadable."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def parse_sitemap(xml: str) -> dict[str, str]:
    """Property id → its `lastmod` as written, once per property (the Uzbek URL)."""
    found: dict[str, str] = {}
    for entry in _URL_ENTRY.findall(xml):
        loc = _UZ_PROPERTY.search(entry)
        if loc is None:
            continue
        lastmod = _LASTMOD.search(entry)
        found[loc.group(1)] = lastmod.group(1) if lastmod else ""
    return found


def _flight(html: str) -> str:
    return "".join(json.loads('"' + chunk + '"') for chunk in _PUSH.findall(html))


def _schema_listing(html: str) -> dict[str, Any] | None:
    for block in _LD.findall(html):
        try:
            data = json.loads(block)
        except ValueError:
            continue
        if isinstance(data, dict) and data.get("@type") == "RealEstateListing":
            return data
    return None


def extract_property(
    html: str, property_id: str | None = None
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The property object a page renders from, and its schema.org block (None if absent).

    Raises ValueError when the page holds no property object."""
    flight = _flight(html)
    decoder = json.JSONDecoder()
    pos = flight.find(_ANCHOR)
    while pos >= 0:
        start, floor = pos, max(0, pos - _MAX_WALK_BACK)
        # the object opens at the nearest "{" before the anchor that decodes to it
        while (start := flight.rfind("{", floor, start)) >= 0:
            try:
                obj, _ = decoder.raw_decode(flight, start)
            except ValueError:
                continue
            if (
                isinstance(obj, dict)
                and "area_is_approximate" in obj
                and "id" in obj
                and (property_id is None or str(obj["id"]) == property_id)
            ):
                return obj, _schema_listing(html)
        pos = flight.find(_ANCHOR, pos + 1)
    raise ValueError("no property object in the page")


def _fields(prop: dict[str, Any]) -> dict[str, str]:
    return {
        str(f["field_name"]): str(f["value"])
        for f in prop.get("field_values") or []
        if isinstance(f, dict) and f.get("field_name") and f.get("value") not in (None, "")
    }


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


def property_to_payload(prop: dict[str, Any], ld: dict[str, Any] | None = None) -> RawPayload:
    pid = str(prop["id"])
    fields = _fields(prop)
    sub = str((prop.get("subcategory") or {}).get("slug") or "")
    district_name = str(prop.get("district") or "")
    title = str((ld or {}).get("name") or f"{sub or 'property'} — {district_name}".strip(" —"))
    structured: dict[str, Any] = {"title": title}

    price, currency = _float(prop.get("price")), str(prop.get("currency") or "").upper()
    if price is not None and currency in ("USD", "UZS"):
        structured["price_amount_minor"] = int(round(price * 100))
        structured["price_currency"] = currency
    for key in ("rooms", "floor", "total_floors"):
        number = _int(fields.get(key))
        if number is not None:
            structured[key] = number
    area = _float(prop.get("area"))
    if area:
        structured["area_sqm"] = area
    district = match_district(district_name)
    if district:
        structured["district"] = district
    lat, lon = _float(prop.get("latitude")), _float(prop.get("longitude"))
    if lat is not None and lon is not None:
        structured.update(
            latitude=lat, longitude=lon, location_radius_m=APPROX_RADIUS_M, location_precise=False
        )
    label = ", ".join(str(x) for x in (prop.get("address"), prop.get("landmark")) if x)
    if label:
        structured["location_label"] = label

    deal = DEALS.get(str((prop.get("category") or {}).get("slug") or ""))
    if deal:
        structured["deal_type"] = deal
    property_type = TYPES.get(sub)
    if property_type:
        structured["property_type"] = property_type
    if sub == "room":
        structured["subtypes"] = ["room"]
    market = MARKETS.get(fields.get("building_type", ""))
    if market:
        structured["market"] = market
    if "Мебель" in fields.get("amenities", ""):
        structured["is_furnished"] = True
    seller = fields.get("seller_type")
    if seller:
        # Rentli's own owner/agent mark — the owners-only gate reads it like OLX's business flag
        structured["business_account"] = seller != OWNER_SELLER
    bag = {key: fields[key] for key in BAG_FIELDS if key in fields}
    if prop.get("source_label"):
        bag["source_label"] = str(prop["source_label"])
    if bag:
        structured["attributes"] = bag

    hints: list[tuple[str, str]] = []
    owner = prop.get("owner") or {}
    for raw in (owner.get("phone"), owner.get("name")):  # the name is sometimes the number
        phone = normalize_phone(str(raw)) if raw else None
        if phone and ("phone", phone) not in hints:
            hints.append(("phone", phone))

    media = [
        m
        for m in prop.get("media") or []
        if isinstance(m, dict) and m.get("media_type") == "photo" and m.get("url")
    ]
    photos = [str(m["url"]) for m in sorted(media, key=lambda m: _int(m.get("order")) or 0)]
    text = f"{title}\n{prop.get('description') or ''}".strip()
    return RawPayload(
        external_id=pid,
        url=f"{BASE}/uz/property/{pid}",
        posted_at=iso_time(prop.get("created_at")),
        text=text,
        structured=structured,
        sender_username=None,
        contact_hints=hints,
        photo_refs=photos,
        # verbatim, so `reparse` can redo today's normalisation with tomorrow's rules
        payload={"property": prop, "ld": ld},
    )
