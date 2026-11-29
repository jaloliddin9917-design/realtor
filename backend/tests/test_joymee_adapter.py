"""Joymee (joymee.uz): owner rentals in Tashkent, read from Joymee's own app API.

The responses here are synthetic — shaped like Joymee's, with made-up people in them."""

import json
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest

from app.ingestion.adapters.base import AdapterBackoff, InvalidListingUrl, ListingGone
from app.ingestion.adapters.joymee import JoymeeAdapter, announcement_id_from_url
from app.ingestion.adapters.joymee.api import API, ad_to_payload, list_url
from app.ingestion.http import HttpResponse, RateLimiter
from app.modules.listings.models import Source


def _ad(**over: Any) -> dict[str, Any]:
    ad: dict[str, Any] = {
        "id": 700001,
        "title": "2 xonali kvartira ijaraga",
        "deal_type": 2,
        "property_type": 1,
        "category": 4,
        "advertiser_type": 1,
        "description": "Oilaga beriladi, mebel bor.",
        "address_line": "город Ташкент, Учтепинский район",
        "phone_number": "+998 90 000 00 01",
        "location": {"latitude": 41.27, "longitude": 69.18},
        "status": 1,
        "district": {"id": 198, "name": "Uchtepa tumani"},
        "region": {"id": 59, "name": "Toshkent shahri"},
        "mortgage_available": False,
        "media": [
            {"file": {"id": 2, "url": "https://cdn.example/joymee/b.jpg"}, "order": 1},
            {"file": {"id": 1, "url": "https://cdn.example/joymee/a.jpg"}, "order": 0},
        ],
        "pricing": {"currency": 2, "price": "600.00", "currency_display": "y.e"},
        "seller": {"id": 9, "first_name": "Test", "last_name": "Owner"},
        "detail": {
            "area_m2": "65.00",
            "repair": 4,
            "room_quantity": 2,
            "apartment_type": 1,
            "floor_number": 5,
            "floors_count": 9,
        },
        "ads_at": "2026-11-29T12:13:14.406125+05:00",
    }
    ad.update(over)
    return ad


def _item(aid: int, ads_at: str, price: str = "600.00") -> dict[str, Any]:
    return {
        "id": aid,
        "title": f"kvartira {aid}",
        "ads_at": ads_at,
        "status": 1,
        "pricing": {"currency": 2, "price": price},
        "address_line": "город Ташкент",
    }


def _page(items: list[dict[str, Any]], page: int, total_pages: int) -> str:
    return json.dumps(
        {
            "page": page,
            "total_pages": total_pages,
            "total_count": 999,
            "filtered_count": 12 * total_pages,
            "results": items,
        }
    )


class FakeHttp:
    def __init__(self, routes: dict[str, tuple[int, str]]) -> None:
        self.routes, self.calls, self.accepts = routes, [], []

    async def get(self, url: str, *, headers: dict[str, str] | None = None) -> HttpResponse:
        self.calls.append(url)
        self.accepts.append((headers or {}).get("Accept"))
        status, body = self.routes.get(url, (404, '{"detail": "Not found."}'))
        return HttpResponse(status=status, url=url, content=body.encode())

    async def aclose(self) -> None:
        return None


async def _no_sleep(_: float) -> None:
    return None


def _adapter(routes: dict[str, tuple[int, str]]) -> tuple[JoymeeAdapter, FakeHttp]:
    http = FakeHttp(routes)
    return JoymeeAdapter(http, RateLimiter(0, jitter=0, sleep=_no_sleep)), http  # type: ignore[arg-type]


def _source(state: dict[str, Any]) -> Source:
    return Source(
        kind="joymee",
        name="joymee-rent",
        config={"url": "https://joymee.uz", "property_type": "apartment", "deal_type": "rent"},
        state=state,
    )


T1, T2, T3 = "2026-11-29T12:00:00+05:00", "2026-11-29T10:00:00+05:00", "2026-11-28T09:00:00+05:00"


def test_list_pages_ask_for_owner_long_term_rentals_in_tashkent() -> None:
    query = parse_qs(urlsplit(list_url("house", "rent", 2)).query)
    assert {k: v[0] for k, v in query.items()} == {
        "deal_type": "2",
        "property_type": "2",
        "region": "59",
        "advertiser_type": "1",
        "ordering": "newest",
        "page": "2",
    }
    assert list_url("apartment", "rent", 1).startswith(f"{API}/announcement/?")


def test_an_owner_apartment_reads_like_an_olx_ad() -> None:
    p = ad_to_payload(_ad())
    s = p.structured or {}
    assert (p.external_id, p.url) == ("700001", "https://joymee.uz/announcements/700001")
    assert p.posted_at == datetime(2026, 11, 29, 7, 13, 14, 406125, tzinfo=UTC)
    assert (s["price_amount_minor"], s["price_currency"]) == (60000, "USD")
    assert (s["rooms"], s["floor"], s["total_floors"], s["area_sqm"]) == (2, 5, 9, 65.0)
    assert (s["renovation"], s["market"]) == ("euro", "secondary")
    assert s["district"] == "uchtepa" and (s["latitude"], s["longitude"]) == (41.27, 69.18)
    assert s["location_precise"] is True and "Учтепинский" in s["location_label"]
    assert (s["property_type"], s["deal_type"]) == ("apartment", "rent")
    assert s["business_account"] is False
    assert p.photo_refs == ["https://cdn.example/joymee/a.jpg", "https://cdn.example/joymee/b.jpg"]
    assert p.contact_hints == [("phone", "+998900000001")]  # the owner's own number
    assert "mebel bor" in p.text


def test_soum_houses_commercial_and_agencies() -> None:
    house = ad_to_payload(
        _ad(
            property_type=2,
            pricing={"currency": 1, "price": "7500000.00"},
            detail={"room_quantity": 5, "repair": 6, "apartment_type": 2},
        )
    )
    s = house.structured or {}
    assert (s["property_type"], s["price_amount_minor"], s["price_currency"]) == (
        "house",
        750_000_000,
        "UZS",
    )
    assert "renovation" not in s and s["market"] == "new_building"  # "capital" has no match of ours
    shop = ad_to_payload(_ad(property_type=4, advertiser_type=2, phone_number=None))
    t = shop.structured or {}
    assert t["property_type"] == "commercial" and t["business_account"] is True
    assert shop.contact_hints == []


async def test_a_walk_stops_at_the_first_page_with_nothing_new() -> None:
    routes = {
        list_url("apartment", "rent", 1): (200, _page([_item(1, T1), _item(2, T2)], 1, 3)),
        list_url("apartment", "rent", 2): (200, _page([_item(3, T3)], 2, 3)),
    }
    adapter, http = _adapter(routes)
    known = {"2": f"{T2}|600.00|2|kvartira 2", "3": f"{T3}|600.00|2|kvartira 3"}
    source = _source({"run_counter": 1, "known": known})  # run 2: a partial walk
    refs = [r async for r in adapter.discover(source)]
    assert [r.external_id for r in refs] == ["1"]
    assert http.calls == [list_url("apartment", "rent", 1), list_url("apartment", "rent", 2)]
    # Joymee's API answers a browser-like request with an HTML page: every call asks for JSON
    assert set(http.accepts) == {"application/json"}


async def test_a_full_walk_reads_every_page_and_settles_what_it_saw() -> None:
    routes = {
        list_url("apartment", "rent", 1): (200, _page([_item(1, T1)], 1, 2)),
        list_url("apartment", "rent", 2): (200, _page([_item(3, T3)], 2, 2)),
        f"{API}/announcement/1/": (200, json.dumps(_ad(id=1))),
    }
    adapter, http = _adapter(routes)
    source = _source({"run_counter": 3, "known": {"3": f"{T3}|600.00|2|kvartira 3", "9": "gone"}})
    refs = [r async for r in adapter.discover(source)]  # run 4: a full walk
    assert [r.external_id for r in refs] == ["1"]
    payload = await adapter.fetch(refs[0])
    assert payload.external_id == "1"
    window = await adapter.seen_window(source)
    assert window is not None and window.ids == {"1", "3"}
    assert window.oldest_posted_at == datetime(2026, 11, 28, 4, 0, tzinfo=UTC)
    assert set(source.state["known"]) == {"1", "3"}  # "9" left the list
    assert source.state["run_counter"] == 4


async def test_a_missing_or_inactive_ad_is_gone() -> None:
    adapter, _ = _adapter({f"{API}/announcement/5/": (200, json.dumps(_ad(id=5, status=2)))})
    for aid in ("5", "6"):  # no longer active, then a 404
        with pytest.raises(ListingGone):
            await adapter.fetch_by_url(f"https://joymee.uz/announcements/{aid}")


async def test_joymee_asking_us_to_slow_down_is_a_backoff() -> None:
    adapter, _ = _adapter({list_url("apartment", "rent", 1): (429, "slow down")})
    with pytest.raises(AdapterBackoff):
        _ = [r async for r in adapter.discover(_source({}))]


def test_a_pasted_link_names_the_ad() -> None:
    assert announcement_id_from_url("https://joymee.uz/announcements/621763") == "621763"
    assert (
        announcement_id_from_url("https://www.joymee.uz/announcements/kvartira-621763?x=1")
        == "621763"
    )
    with pytest.raises(InvalidListingUrl):
        announcement_id_from_url("https://joymee.uz/seller/113556")
