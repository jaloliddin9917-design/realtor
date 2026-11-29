"""A property's publication (spec 2026-11-27-public-site): the prefilled draft, save, publish,
unpublish, the slug that never changes, and when a published listing is hidden."""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import ListingPhoto, Source
from app.modules.properties.models import Property
from tests.api.conftest import auth_headers
from tests.api.test_properties_list import listing_of, seed

PHOTOS = [f"https://cdn.example/p{i}.jpg" for i in range(3)]


@pytest.fixture
async def prop(db: AsyncSession, settings: Settings) -> Property:
    src = Source(kind="olx", name="olx-site", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    p = await seed(
        db,
        settings,
        src,
        "pub1",
        "Сдаётся 2-комн. квартира, евроремонт +998901110001",
        {
            "rooms": 2,
            "district": "yakkasaroy",
            "price_amount_minor": 50000,
            "price_currency": "USD",
        },
    )
    listing = await listing_of(db, p)
    for i, url in enumerate(PHOTOS):
        db.add(ListingPhoto(listing_id=listing.id, position=i, source_url=url))
    await db.flush()
    return p


def body(contact: User | None, **over: Any) -> dict[str, Any]:
    return {
        "title": "Yakkasaroyda 2 xonali kvartira",
        "description": "Yorug' va shinam",
        "photo_urls": PHOTOS[:2],
        "show_price": True,
        "price_usd_minor": None,
        "contact_user_id": str(contact.id) if contact else None,
        "location_mode": "district",
        **over,
    }


def url(p: Property, action: str = "") -> str:
    return f"/api/v1/properties/{p.id}/publication{action}"


async def test_an_unsaved_draft_is_prefilled_from_the_property(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    r = await client.get(url(prop), headers=auth_headers(settings, agent))
    assert r.status_code == 200
    data = r.json()
    assert data["saved"] is False and data["status"] == "draft" and data["slug"] is None
    assert data["title"] == ""  # the app writes the default title in the realtor's language
    assert data["description"] != ""
    assert "+998901110001" not in data["description"]  # the owner's number never reaches it
    assert data["photo_urls"] == PHOTOS and data["available_photos"] == PHOTOS
    assert data["contact_user_id"] == str(agent.id)
    assert data["property_price_usd_minor"] == 50000
    assert data["visible"] is False and data["request_count"] == 0


async def test_save_publish_unpublish_and_the_slug_never_changes(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    h = auth_headers(settings, agent)
    saved = (await client.put(url(prop), json=body(agent), headers=h)).json()
    assert saved["saved"] is True and saved["status"] == "draft"
    assert saved["photo_urls"] == PHOTOS[:2] and saved["location_mode"] == "district"

    published = (await client.post(url(prop, "/publish"), json=body(agent), headers=h)).json()
    slug = published["slug"]
    assert published["status"] == "published" and published["visible"] is True
    assert slug.startswith("yakkasaroy-") and len(slug) == len("yakkasaroy-") + 6
    assert published["published_at"] is not None

    hidden = (await client.post(url(prop, "/unpublish"), headers=h)).json()
    assert hidden["status"] == "unpublished" and hidden["visible"] is False
    assert hidden["slug"] == slug

    again = (
        await client.post(
            url(prop, "/publish"), json=body(agent, title="Yangi sarlavha"), headers=h
        )
    ).json()
    assert again["slug"] == slug and again["title"] == "Yangi sarlavha"


async def test_publishing_needs_a_photo_a_contact_and_the_propertys_own_photos(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    h = auth_headers(settings, agent)
    r = await client.post(url(prop, "/publish"), json=body(agent, photo_urls=[]), headers=h)
    assert r.status_code == 422 and r.json()["code"] == "publication.photos_required"
    r = await client.post(url(prop, "/publish"), json=body(None), headers=h)
    assert r.status_code == 422 and r.json()["code"] == "publication.contact_required"
    r = await client.put(
        url(prop), json=body(agent, photo_urls=["https://elsewhere.example/x.jpg"]), headers=h
    )
    assert r.status_code == 422 and r.json()["code"] == "publication.unknown_photo"
    r = await client.put(url(prop), json=body(agent, contact_user_id=str(uuid.uuid4())), headers=h)
    assert r.status_code == 422 and r.json()["code"] == "publication.unknown_contact"
    for text in ("Qo'ng'iroq: +998 90 111 22 33", "tel 90-111-22-33", "901112233"):
        r = await client.put(url(prop), json=body(agent, description=text), headers=h)
        assert r.status_code == 422 and r.json()["code"] == "publication.phone_in_text"
    ok = await client.put(
        url(prop), json=body(agent, description="60 m², 5/6 qavat, $500"), headers=h
    )
    assert ok.status_code == 200


async def test_a_published_listing_hides_while_the_property_is_taken_or_removed(
    client: httpx.AsyncClient, db: AsyncSession, settings: Settings, agent: User, prop: Property
) -> None:
    h = auth_headers(settings, agent)
    await client.post(url(prop, "/publish"), json=body(agent), headers=h)
    prop.status = "inactive"
    await db.flush()
    data = (await client.get(url(prop), headers=h)).json()
    assert data["visible"] is False and data["hidden_reason"] == "inactive"
    prop.status = "active"
    prop.source_removed = True
    await db.flush()
    data = (await client.get(url(prop), headers=h)).json()
    assert data["visible"] is False and data["hidden_reason"] == "removed"
    prop.source_removed = False
    await db.flush()
    assert (await client.get(url(prop), headers=h)).json()["visible"] is True


async def test_login_and_a_real_property_are_required(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    assert (await client.get(url(prop))).status_code == 401
    missing = f"/api/v1/properties/{uuid.uuid4()}/publication"
    assert (await client.get(missing, headers=auth_headers(settings, agent))).status_code == 404
    r = await client.post(url(prop, "/unpublish"), headers=auth_headers(settings, agent))
    assert r.status_code == 404


async def test_the_editor_lists_active_realtors_and_the_property_shows_its_site_status(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, prop: Property
) -> None:
    h = auth_headers(settings, agent)
    realtors = (await client.get("/api/v1/site/realtors", headers=h)).json()
    assert [r["name"] for r in realtors] == ["Admin", "Agent"]
    detail = (await client.get(f"/api/v1/properties/{prop.id}", headers=h)).json()
    assert detail["publication"] is None
    await client.post(url(prop, "/publish"), json=body(agent), headers=h)
    detail = (await client.get(f"/api/v1/properties/{prop.id}", headers=h)).json()
    assert (
        detail["publication"]["status"] == "published" and detail["publication"]["visible"] is True
    )
    assert detail["publication"]["slug"].startswith("yakkasaroy-")


async def test_a_draft_shows_photos_whole_in_the_default_frame(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    data = (await client.get(url(prop), headers=auth_headers(settings, agent))).json()
    assert data["photo_layout"] == {} and data["gallery_frame"] == "3:2"


async def test_photo_layout_and_gallery_frame_round_trip(
    client: httpx.AsyncClient, settings: Settings, agent: User, prop: Property
) -> None:
    layout = {
        PHOTOS[0]: {"fit": "cover", "zoom": 1.6, "x": 30, "y": 70},
        PHOTOS[1]: {"fit": "contain", "zoom": 1, "x": 50, "y": 50},  # the default: not stored
        PHOTOS[2]: {"fit": "cover", "zoom": 2, "x": 50, "y": 50},  # a photo not chosen: dropped
    }
    r = await client.put(
        url(prop),
        json=body(agent, photo_layout=layout, gallery_frame="4:3"),
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["gallery_frame"] == "4:3"
    assert data["photo_layout"] == {PHOTOS[0]: {"fit": "cover", "zoom": 1.6, "x": 30.0, "y": 70.0}}
    again = (await client.get(url(prop), headers=auth_headers(settings, agent))).json()
    assert again["photo_layout"] == data["photo_layout"] and again["gallery_frame"] == "4:3"


@pytest.mark.parametrize(
    "over",
    [
        {"photo_layout": {PHOTOS[0]: {"fit": "cover", "zoom": 4}}},
        {"photo_layout": {PHOTOS[0]: {"fit": "stretch"}}},
        {"photo_layout": {PHOTOS[0]: {"fit": "cover", "x": 120}}},
        {"gallery_frame": "21:9"},
    ],
)
async def test_an_impossible_layout_or_frame_is_refused(
    client: httpx.AsyncClient,
    settings: Settings,
    agent: User,
    prop: Property,
    over: dict[str, Any],
) -> None:
    r = await client.put(url(prop), json=body(agent, **over), headers=auth_headers(settings, agent))
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
