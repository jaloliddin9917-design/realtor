"""The public site's API (spec 2026-11-27-public-site): no login, only published listings whose
property is still available, filters and type counts, and nothing private on a listing page."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import ListingPhoto, Source
from app.modules.properties.models import Property
from app.modules.site.models import SiteSettings
from app.modules.site.schemas import PublicationIn
from app.modules.site.service import publish, save_publication
from tests.api.test_properties_list import listing_of, seed

NOW = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
OWNER_PHONE = "+998901110001"


async def make(
    db: AsyncSession, settings: Settings, src: Source, ext: str, structured: dict[str, Any]
) -> Property:
    prop = await seed(db, settings, src, ext, f"Сдаётся, хозяин {OWNER_PHONE}", structured)
    listing = await listing_of(db, prop)
    for i in range(2):
        db.add(
            ListingPhoto(
                listing_id=listing.id, position=i, source_url=f"https://cdn.example/{ext}{i}.jpg"
            )
        )
    await db.flush()
    return prop


def pub_body(prop_ext: str, contact: User, **over: Any) -> PublicationIn:
    fields: dict[str, Any] = {
        "title": f"E'lon {prop_ext}",
        "description": "Yorug' va shinam",
        "photo_urls": [f"https://cdn.example/{prop_ext}{i}.jpg" for i in range(2)],
        "contact_user_id": contact.id,
        "location_mode": "area",
    }
    return PublicationIn(**(fields | over))


@pytest.fixture
async def site(db: AsyncSession, settings: Settings, agent: User) -> dict[str, Property]:
    agent.telegram = "agent_rieltor"
    src = Source(kind="olx", name="olx-public", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    flat = await make(
        db,
        settings,
        src,
        "flat",
        {
            "rooms": 2,
            "district": "yakkasaroy",
            "price_amount_minor": 50000,
            "price_currency": "USD",
            "latitude": 41.29,
            "longitude": 69.26,
        },
    )
    house = await make(
        db,
        settings,
        src,
        "house",
        {
            "property_type": "house",
            "deal_type": "sale",
            "rooms": 6,
            "land_area_sotix": 6.0,
            "district": "chilonzor",
            "price_amount_minor": 9500000,
            "price_currency": "USD",
        },
    )
    office = await make(
        db,
        settings,
        src,
        "office",
        {
            "property_type": "commercial",
            "area_sqm": 47.0,
            "district": "yunusobod",
            "price_amount_minor": 90000,
            "price_currency": "USD",
        },
    )
    draft = await make(
        db,
        settings,
        src,
        "draft",
        {"rooms": 1, "district": "sergeli", "price_amount_minor": 30000, "price_currency": "USD"},
    )
    await publish(db, flat, pub_body("flat", agent), agent, NOW)
    await publish(
        db,
        house,
        pub_body("house", agent, show_price=False, location_mode="district"),
        agent,
        NOW + timedelta(hours=1),
    )
    await publish(db, office, pub_body("office", agent), agent, NOW + timedelta(hours=2))
    await save_publication(db, draft, pub_body("draft", agent), agent)
    return {"flat": flat, "house": house, "office": office, "draft": draft}


async def test_only_published_listings_of_available_properties_show(
    client: httpx.AsyncClient, db: AsyncSession, site: dict[str, Property]
) -> None:
    r = await client.get("/api/v1/public/listings")
    assert r.status_code == 200
    data = r.json()
    assert [i["title"] for i in data["items"]] == ["E'lon office", "E'lon house", "E'lon flat"]
    assert data["total"] == 3 and data["page"] == 1 and data["page_size"] == 12
    site["office"].status = "inactive"  # marked taken: off the site at once
    await db.flush()
    titles = [i["title"] for i in (await client.get("/api/v1/public/listings")).json()["items"]]
    assert titles == ["E'lon house", "E'lon flat"]


async def test_filters_and_the_type_counts(
    client: httpx.AsyncClient, site: dict[str, Property]
) -> None:
    rent = (await client.get("/api/v1/public/listings", params={"deal": "rent"})).json()
    assert {i["title"] for i in rent["items"]} == {"E'lon flat", "E'lon office"}
    assert {c["property_type"]: c["count"] for c in rent["counts"]} == {
        "apartment": 1,
        "commercial": 1,
    }
    offices = (
        await client.get(
            "/api/v1/public/listings", params={"deal": "rent", "property_type": "commercial"}
        )
    ).json()
    assert [i["title"] for i in offices["items"]] == ["E'lon office"]
    assert {c["property_type"]: c["count"] for c in offices["counts"]} == {
        "apartment": 1,
        "commercial": 1,
    }
    cheap = (await client.get("/api/v1/public/listings", params={"price_max": 600})).json()
    assert [i["title"] for i in cheap["items"]] == ["E'lon flat"]
    chilonzor = (
        await client.get("/api/v1/public/listings", params={"district": "chilonzor"})
    ).json()
    assert [i["title"] for i in chilonzor["items"]] == ["E'lon house"]


async def test_a_listing_page_shows_the_realtor_and_nothing_private(
    client: httpx.AsyncClient, site: dict[str, Property], agent: User
) -> None:
    cards = (await client.get("/api/v1/public/listings")).json()["items"]
    slugs = {c["title"]: c["slug"] for c in cards}
    r = await client.get(f"/api/v1/public/listings/{slugs["E'lon flat"]}")
    assert r.status_code == 200
    flat = r.json()
    assert flat["contact"] == {
        "name": agent.name,
        "phone": agent.phone_e164,
        "telegram": "agent_rieltor",
    }
    assert flat["price_usd_minor"] == 50000 and flat["cover_url"] == "https://cdn.example/flat0.jpg"
    assert flat["location"]["latitude"] == pytest.approx(41.29)
    assert OWNER_PHONE not in r.text and "t.me" not in r.text and "olx.uz" not in r.text
    house = (await client.get(f"/api/v1/public/listings/{slugs["E'lon house"]}")).json()
    assert house["price_usd_minor"] is None  # "Narxi kelishiladi"
    assert house["location"] is None  # the realtor chose "district only"
    assert house["land_area_sotix"] == 6.0 and house["deal_type"] == "sale"


async def test_a_hidden_or_unknown_listing_is_not_found(
    client: httpx.AsyncClient, db: AsyncSession, site: dict[str, Property]
) -> None:
    cards = (await client.get("/api/v1/public/listings")).json()["items"]
    slug = next(c["slug"] for c in cards if c["title"] == "E'lon flat")
    site["flat"].source_removed = True
    await db.flush()
    assert (await client.get(f"/api/v1/public/listings/{slug}")).status_code == 404
    assert (await client.get("/api/v1/public/listings/nowhere-abc123")).status_code == 404


async def test_the_agency_settings_are_public(client: httpx.AsyncClient, db: AsyncSession) -> None:
    empty = (await client.get("/api/v1/public/site")).json()
    assert empty == {"agency_name": "", "phone": "", "telegram": "", "address": "", "usd_uzs": None}
    db.add(SiteSettings(agency_name="Uy agentligi", phone="+998712000000", telegram="uyagent"))
    await db.flush()
    data = (await client.get("/api/v1/public/site")).json()
    assert data["agency_name"] == "Uy agentligi" and data["telegram"] == "uyagent"


async def test_a_listing_carries_how_its_photos_are_framed(
    client: httpx.AsyncClient,
    db: AsyncSession,
    settings: Settings,
    site: dict[str, Property],
    agent: User,
) -> None:
    cover = "https://cdn.example/flat0.jpg"
    framed = pub_body(
        "flat",
        agent,
        photo_layout={cover: {"fit": "cover", "zoom": 1.5, "x": 40, "y": 60}},
        gallery_frame="1:1",
    )
    await save_publication(db, site["flat"], framed, agent)
    cards = {c["title"]: c for c in (await client.get("/api/v1/public/listings")).json()["items"]}
    assert cards["E'lon flat"]["cover_layout"] == {
        "fit": "cover",
        "zoom": 1.5,
        "x": 40.0,
        "y": 60.0,
    }
    # a listing nobody framed shows its cover whole
    assert cards["E'lon office"]["cover_layout"] == {
        "fit": "contain",
        "zoom": 1.0,
        "x": 50.0,
        "y": 50.0,
    }
    flat = (await client.get(f"/api/v1/public/listings/{cards["E'lon flat"]['slug']}")).json()
    assert flat["gallery_frame"] == "1:1"
    assert flat["photo_layout"] == {cover: {"fit": "cover", "zoom": 1.5, "x": 40.0, "y": 60.0}}
