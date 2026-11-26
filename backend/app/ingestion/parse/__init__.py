from typing import Any

from pydantic import BaseModel

from app.ingestion.parse.districts import match_district
from app.ingestion.parse.fields import (
    extract_area,
    extract_markers,
    extract_phones,
    extract_price,
    extract_rooms_floors,
    extract_username,
    normalize_phone,
)
from app.ingestion.parse.normalize import normalize


class ParsedListing(BaseModel):
    title: str
    description: str
    price_amount_minor: int | None = None
    price_currency: str | None = None
    rooms: int | None = None
    floor: int | None = None
    total_floors: int | None = None
    area_sqm: float | None = None
    district: str | None = None
    phones: list[str] = []
    telegram_username: str | None = None
    owner_marker: bool = False
    agent_marker: bool = False
    # the source's own business-account flag (OLX "Бизнес"); None when the source has none
    business_account: bool | None = None
    parse_confidence: float = 0.0
    latitude: float | None = None
    longitude: float | None = None
    location_radius_m: int | None = None
    location_precise: bool | None = None
    location_label: str | None = None
    building_type: str | None = None
    is_furnished: bool | None = None
    renovation: str | None = None
    year_built: int | None = None
    attributes: dict[str, Any] = {}
    # None = the payload did not say; the pipeline then takes the source's (process_raw) and
    # persist_parsed falls back to a rent apartment
    property_type: str | None = None
    deal_type: str | None = None
    land_area_sotix: float | None = None
    subtypes: list[str] = []
    market: str | None = None


def _confidence(p: "ParsedListing") -> float:
    score = 0.0
    if p.price_amount_minor is not None and p.price_currency:
        score += 0.3
    if p.rooms is not None:
        score += 0.2
    if p.district:
        score += 0.15
    if p.phones or p.telegram_username:
        score += 0.15
    if p.floor is not None:
        score += 0.1
    if p.area_sqm is not None:
        score += 0.1
    return round(score, 2)


def _override[T](s: dict[str, Any], key: str, extracted: T) -> T:
    """A structured value wins only when the key is present and not None."""
    value = s.get(key)
    return extracted if value is None else value


def parse_text(
    text: str, *, sender_username: str | None = None, structured: dict[str, Any] | None = None
) -> ParsedListing:
    s = structured or {}
    clean = normalize(text)
    first_line = text.strip().splitlines()[0].strip() if text.strip() else ""
    price = extract_price(clean)
    rooms, floor, total = extract_rooms_floors(clean)

    # Price overrides atomically: only use the structured pair when both fields are
    # present and not None, so an amount is never paired with the wrong currency.
    amount, currency = (price[0], price[1]) if price is not None else (None, None)
    if s.get("price_amount_minor") is not None and s.get("price_currency") is not None:
        amount, currency = s["price_amount_minor"], s["price_currency"]

    p = ParsedListing(
        title=str(_override(s, "title", normalize(first_line)))[:200],
        description=clean,
        price_amount_minor=amount,
        price_currency=currency,
        rooms=_override(s, "rooms", rooms),
        floor=_override(s, "floor", floor),
        total_floors=_override(s, "total_floors", total),
        area_sqm=_override(s, "area_sqm", extract_area(clean)),
        district=_override(s, "district", match_district(clean)),
        phones=extract_phones(clean),
        telegram_username=extract_username(clean) or sender_username,
        latitude=s.get("latitude"),
        longitude=s.get("longitude"),
        location_radius_m=s.get("location_radius_m"),
        location_precise=s.get("location_precise"),
        location_label=s.get("location_label"),
        building_type=s.get("building_type"),
        is_furnished=s.get("is_furnished"),
        renovation=s.get("renovation"),
        year_built=s.get("year_built"),
        business_account=s.get("business_account"),
        attributes=s.get("attributes") or {},
        property_type=s.get("property_type"),
        deal_type=s.get("deal_type"),
        land_area_sotix=s.get("land_area_sotix"),
        subtypes=s.get("subtypes") or [],
        market=s.get("market"),
    )
    p.owner_marker, p.agent_marker = extract_markers(clean)
    p.parse_confidence = _confidence(p)
    return p


__all__ = [
    "ParsedListing",
    "parse_text",
    "extract_area",
    "extract_markers",
    "extract_phones",
    "extract_price",
    "extract_rooms_floors",
    "extract_username",
    "normalize_phone",
]
