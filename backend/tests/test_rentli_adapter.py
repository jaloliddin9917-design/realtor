"""Rentli (rentli.uz): owner rentals in Tashkent, read from its sitemap and property pages.

The pages here are synthetic — shaped like Rentli's (a schema.org block plus the app data pushed
in `self.__next_f` chunks), with made-up people in them."""

import json
from datetime import UTC, datetime
from typing import Any

import pytest

from app.ingestion.adapters.base import AdapterBackoff, InvalidListingUrl, ListingGone
from app.ingestion.adapters.rentli import RentliAdapter, property_id_from_url
from app.ingestion.adapters.rentli.page import extract_property, parse_sitemap, property_to_payload
from app.ingestion.http import HttpResponse, RateLimiter
from app.modules.listings.models import Source

BASE = "https://rentli.uz"
T1 = "2026-11-28T10:00:00.000Z"
T2 = "2026-11-29T08:30:00.000Z"


def _prop(**over: Any) -> dict[str, Any]:
    prop: dict[str, Any] = {
        "id": 5001,
        "owner_id": 77,
        "address": "Ташкент, улица Примерная, 1",
        "landmark": "метро Примерная",
        "city": "Ташкент",
        "district": "Чиланзар",
        "street": None,
        "house": None,
        "price": 450,
        "currency": "USD",
        "area": 54,
        "area_is_approximate": True,
        "status": "active",
        "description": "Сдаю 2-комнатную квартиру. Без маклеров.",
        "lead_source": "OLX",
        "source_label": "OLX",
        "latitude": 41.28,
        "longitude": 69.2,
        "created_at": "2026-11-28T09:00:00.000000Z",
        "updated_at": "2026-11-28T10:00:00Z",
        "owner": {"id": 77, "name": "Aziza", "phone": None},
        "category": {"id": 2, "slug": "rent"},
        "subcategory": {"id": 7, "slug": "apartment"},
        "media": [
            {"media_type": "photo", "order": 1, "url": "https://cdn.example/rentli/b.jpg"},
            {"media_type": "photo", "order": 0, "url": "https://cdn.example/rentli/a.jpg"},
            {"media_type": "video", "order": 2, "url": "https://cdn.example/rentli/c.mp4"},
        ],
        "field_values": [
            {"field_name": "seller_type", "value": "Собственник"},
            {"field_name": "rooms", "value": "2"},
            {"field_name": "floor", "value": "3"},
            {"field_name": "total_floors", "value": "9"},
            {"field_name": "amenities", "value": "Мебель,Техника"},
            {"field_name": "building_type", "value": "Вторичка"},
            {"field_name": "deposit", "value": "Нет"},
        ],
        "price_period": "monthly",
    }
    prop.update(over)
    return prop


def _page(prop: dict[str, Any]) -> str:
    ld = {
        "@context": "https://schema.org",
        "@type": "RealEstateListing",
        "name": f"Kvartira — {prop['district']}",
        "url": f"{BASE}/uz/property/{prop['id']}",
    }
    flight = (
        '7:["$","div",null,{"children":["$","$L8",null,{"property":'
        + json.dumps(prop, ensure_ascii=False)
        + "}]}]\n"
    )
    half = len(flight) // 2  # Next.js splits its data across several pushes
    pushes = "".join(
        f"<script>self.__next_f.push([1,{json.dumps(part, ensure_ascii=False)}])</script>"
        for part in (flight[:half], flight[half:])
    )
    return (
        f'<html><head><script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}'
        f"</script></head><body>{pushes}</body></html>"
    )


def _sitemap(entries: dict[str, str]) -> str:
    urls = "".join(
        f"<url><loc>{BASE}/{lang}/property/{pid}</loc><lastmod>{lastmod}</lastmod></url>"
        for pid, lastmod in entries.items()
        for lang in ("ru", "uz", "en")
    )
    return f'<?xml version="1.0"?><urlset><url><loc>{BASE}/uz</loc></url>{urls}</urlset>'


class FakeHttp:
    def __init__(self, routes: dict[str, tuple[int, str]]) -> None:
        self.routes, self.calls = routes, []

    async def get(self, url: str, *, headers: dict[str, str] | None = None) -> HttpResponse:
        self.calls.append(url)
        status, body = self.routes.get(url, (404, "not found"))
        return HttpResponse(status=status, url=url, content=body.encode())

    async def aclose(self) -> None:
        return None


async def _no_sleep(_: float) -> None:
    return None


def _adapter(routes: dict[str, tuple[int, str]]) -> tuple[RentliAdapter, FakeHttp]:
    http = FakeHttp(routes)
    return RentliAdapter(http, RateLimiter(0, jitter=0, sleep=_no_sleep)), http  # type: ignore[arg-type]


def test_a_property_page_reads_like_an_olx_ad() -> None:
    prop, ld = extract_property(_page(_prop()))
    p = property_to_payload(prop, ld)
    s = p.structured or {}
    assert (p.external_id, p.url) == ("5001", f"{BASE}/uz/property/5001")
    assert p.posted_at == datetime(2026, 11, 28, 9, 0, tzinfo=UTC)
    assert (s["price_amount_minor"], s["price_currency"]) == (45000, "USD")
    assert (s["rooms"], s["floor"], s["total_floors"], s["area_sqm"]) == (2, 3, 9, 54.0)
    assert s["district"] == "chilonzor" and (s["latitude"], s["longitude"]) == (41.28, 69.2)
    assert "улица Примерная" in s["location_label"]
    assert (s["property_type"], s["deal_type"], s.get("subtypes")) == ("apartment", "rent", None)
    assert s["market"] == "secondary" and s["is_furnished"] is True
    assert s["business_account"] is False and s["attributes"]["deposit"] == "Нет"
    assert p.photo_refs == ["https://cdn.example/rentli/a.jpg", "https://cdn.example/rentli/b.jpg"]
    assert "Без маклеров" in p.text and p.contact_hints == []


def test_soum_prices_rooms_agents_and_a_phone_for_a_name() -> None:
    room = _prop(
        currency="UZS",
        price=4_500_000,
        subcategory={"id": 9, "slug": "room"},
        owner={"id": 78, "name": "+998 90 123 45 67", "phone": None},
        field_values=[{"field_name": "seller_type", "value": "Агент"}],
    )
    s = property_to_payload(*extract_property(_page(room))).structured or {}
    assert (s["price_amount_minor"], s["price_currency"]) == (450_000_000, "UZS")
    assert (s["property_type"], s["subtypes"]) == ("apartment", ["room"])
    assert s["business_account"] is True  # an agent on Rentli is still an agent
    p = property_to_payload(*extract_property(_page(room)))
    assert p.contact_hints == [("phone", "+998901234567")]


def test_the_sitemap_gives_each_property_once_with_its_last_change() -> None:
    # kept exactly as written: the crawler remembers it to skip what did not change
    assert parse_sitemap(_sitemap({"5001": T1, "5002": T2})) == {"5001": T1, "5002": T2}


async def test_discover_yields_only_new_or_changed_properties() -> None:
    adapter, http = _adapter(
        {
            f"{BASE}/sitemap.xml": (200, _sitemap({"5001": T1, "5002": T2})),
            f"{BASE}/uz/property/5002": (200, _page(_prop(id=5002))),
        }
    )
    source = Source(
        kind="rentli", name="rentli", config={"url": BASE}, state={"known": {"5001": T1}}
    )
    refs = [r async for r in adapter.discover(source)]
    assert [r.external_id for r in refs] == ["5002"]
    payload = await adapter.fetch(refs[0])
    assert payload.external_id == "5002"
    window = await adapter.seen_window(source)
    assert window is not None and window.ids == {"5001", "5002"}
    assert window.oldest_posted_at == datetime(2026, 11, 28, 10, 0, tzinfo=UTC)
    assert source.state["known"] == {"5001": T1, "5002": T2}
    assert http.calls == [f"{BASE}/sitemap.xml", f"{BASE}/uz/property/5002"]


async def test_a_missing_or_inactive_property_is_gone() -> None:
    adapter, _ = _adapter(
        {f"{BASE}/uz/property/5003": (200, _page(_prop(id=5003, status="archived")))}
    )
    for pid in ("5003", "5004"):  # archived, then a 404
        with pytest.raises(ListingGone):
            await adapter.fetch_by_url(f"{BASE}/ru/property/{pid}")


async def test_rentli_asking_us_to_slow_down_is_a_backoff() -> None:
    adapter, _ = _adapter({f"{BASE}/sitemap.xml": (429, "slow down")})
    source = Source(kind="rentli", name="rentli", config={"url": BASE}, state={})
    with pytest.raises(AdapterBackoff):
        _ = [r async for r in adapter.discover(source)]


def test_a_pasted_link_names_the_property() -> None:
    assert property_id_from_url(f"{BASE}/ru/property/9233?utm=x") == "9233"
    assert property_id_from_url(f"{BASE}/property/12") == "12"
    with pytest.raises(InvalidListingUrl):
        property_id_from_url(f"{BASE}/uz/listings")
