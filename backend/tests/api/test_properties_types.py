"""GET /properties by segment (spec 2026-10-18-listing-types): deal/type/land/kind filters, the
per-type counts, and the segment fields on rows and pins."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import Source
from app.modules.properties.models import Property
from tests.api.conftest import auth_headers
from tests.api.test_properties_list import seed

ROWS: dict[str, tuple[str, dict[str, Any]]] = {
    "flat": (
        "Kvartira ijaraga +998901112001",
        {"rooms": 2, "district": "chilonzor", "price_amount_minor": 45000},
    ),
    "house": (
        "Hovli sotiladi +998901112002",
        {
            "property_type": "house",
            "deal_type": "sale",
            "rooms": 6,
            "land_area_sotix": 6.0,
            "subtypes": ["house"],
            "district": "bektemir",
            "price_amount_minor": 10014300,
            "latitude": 41.2,
            "longitude": 69.3,
        },
    ),
    "cottage": (
        "Kottej sotiladi +998901112003",
        {
            "property_type": "house",
            "deal_type": "sale",
            "rooms": 5,
            "land_area_sotix": 3.5,
            "subtypes": ["cottage"],
            "district": "mirobod",
            "price_amount_minor": 33047400,
        },
    ),
    "office": (
        "Ofis ijaraga +998901112004",
        {
            "property_type": "commercial",
            "deal_type": "rent",
            "area_sqm": 74.0,
            "subtypes": ["office", "shop"],
            "district": "mirzo_ulugbek",
            "price_amount_minor": 130200,
        },
    ),
}


@pytest.fixture
async def segments(db: AsyncSession, settings: Settings) -> dict[str, Property]:
    olx = Source(kind="olx", name="olx-segments", config={"url": "https://www.olx.uz/x/"})
    db.add(olx)
    await db.flush()
    return {
        ext: await seed(
            db, settings, olx, ext, text, {"title": text, "price_currency": "USD", **structured}
        )
        for ext, (text, structured) in ROWS.items()
    }


async def _ids(client: httpx.AsyncClient, h: dict[str, str], **params: Any) -> list[str]:
    r = await client.get("/api/v1/properties", params=params, headers=h)
    assert r.status_code == 200, r.text
    return sorted(row["id"] for row in r.json()["items"])


async def test_filters_by_deal_type_land_and_kind(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    flat, house, cottage, office = (str(segments[k].id) for k in ROWS)
    assert await _ids(client, h, deal="sale") == sorted([house, cottage])
    assert await _ids(client, h, deal="rent") == sorted([flat, office])
    assert await _ids(client, h, deal="rent", property_type="commercial") == [office]
    assert await _ids(client, h, property_type="house", land_min=5) == [house]
    assert await _ids(client, h, property_type="house", land_max=4) == [cottage]
    assert await _ids(client, h, subtype=["shop"]) == [office]
    assert await _ids(client, h, subtype=["cottage", "office"]) == sorted([cottage, office])
    r = await client.get("/api/v1/properties", params={"property_type": "villa"}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "validation_error"


async def test_rows_carry_the_segment(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    r = await client.get(
        "/api/v1/properties",
        params={"property_type": "house", "land_min": 5},
        headers=auth_headers(settings, agent),
    )
    [row] = r.json()["items"]
    assert row["property_type"] == "house" and row["deal_type"] == "sale"
    assert row["land_area_sotix"] == 6.0 and row["subtypes"] == ["house"]
    assert row["market"] is None


async def test_segment_counts_follow_every_filter_but_the_type(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    sale = await client.get(
        "/api/v1/properties", params={"deal": "sale", "property_type": "house"}, headers=h
    )
    assert sale.json()["segments"] == [{"property_type": "house", "count": 2}]
    rent = await client.get(
        "/api/v1/properties", params={"deal": "rent", "property_type": "house"}, headers=h
    )
    assert rent.json()["total"] == 0
    assert rent.json()["segments"] == [
        {"property_type": "apartment", "count": 1},
        {"property_type": "commercial", "count": 1},
    ]
    one_district = await client.get(
        "/api/v1/properties", params={"district": "bektemir"}, headers=h
    )
    assert one_district.json()["segments"] == [{"property_type": "house", "count": 1}]


async def test_pins_filter_by_segment_and_carry_it(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    r = await client.get("/api/v1/properties/pins", params={"deal": "sale"}, headers=h)
    assert r.status_code == 200, r.text
    [pin] = r.json()
    assert pin["id"] == str(segments["house"].id)
    assert (pin["property_type"], pin["deal_type"], pin["land_area_sotix"]) == (
        "house",
        "sale",
        6.0,
    )
    rent = await client.get("/api/v1/properties/pins", params={"deal": "rent"}, headers=h)
    assert rent.json() == []
