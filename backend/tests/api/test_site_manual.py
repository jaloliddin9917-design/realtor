"""Listings realtors find on other sites and put on the public site by hand (plan
2026-11-28-manual-listings): a draft, uploaded photos, typed facts, publish, the public pages,
CRM-only notes that never leave the CRM, the list of everything on the site, and deletion."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import Source
from app.modules.site.service import publish
from tests.api.conftest import auth_headers
from tests.api.test_site_public import NOW, make, pub_body
from tests.helpers import make_jpeg

SOURCE = "https://uybor.uz/listings/12345"
OWNER = "+998 90 765 43 21"
PREFIX = "/api/v1/photos/"


def jpegs(n: int, size: tuple[int, int] = (640, 480)) -> list[tuple[str, tuple[str, bytes, str]]]:
    return [("photos", (f"p{i}.jpg", make_jpeg(*size, i), "image/jpeg")) for i in range(n)]


async def new_draft(client: httpx.AsyncClient, settings: Settings, user: User) -> dict[str, Any]:
    r = await client.post("/api/v1/site/manual", headers=auth_headers(settings, user))
    assert r.status_code == 201, r.text
    return r.json()


async def upload(
    client: httpx.AsyncClient, settings: Settings, user: User, pub_id: str, n: int = 2
) -> list[str]:
    r = await client.post(
        f"/api/v1/site/manual/{pub_id}/photos", files=jpegs(n), headers=auth_headers(settings, user)
    )
    assert r.status_code == 200, r.text
    photos: list[str] = r.json()["available_photos"]
    return photos


def body(agent: User | None, photos: list[str], **over: Any) -> dict[str, Any]:
    return {
        "title": "Mirobodda 3 xonali kvartira",
        "description": "Yangi ta'mir, mebel va texnika bor.",
        "deal_type": "rent",
        "property_type": "apartment",
        "district": "mirobod",
        "rooms": 3,
        "area_sqm": 85,
        "floor": 4,
        "total_floors": 9,
        "photo_urls": photos,
        "show_price": True,
        "price_usd_minor": 70000,
        "contact_user_id": str(agent.id) if agent else None,
        "source_note": SOURCE,
        "owner_contact": OWNER,
        **over,
    }


async def test_a_hand_made_listing_goes_from_draft_to_the_public_site(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    draft = await new_draft(client, settings, agent)
    assert draft["status"] == "draft" and draft["slug"] is None and draft["available_photos"] == []
    assert draft["contact_user_id"] == str(agent.id) and draft["created_by_name"] == agent.name
    pub_id = draft["id"]
    photos = await upload(client, settings, agent, pub_id)
    assert len(photos) == 2 and all(u.startswith(f"{PREFIX}site/{pub_id}/") for u in photos)
    for url in photos:  # stored on this server, not hotlinked from the other site
        assert (settings.photo_dir / url.removeprefix(PREFIX)).is_file()

    r = await client.post(
        f"/api/v1/site/manual/{pub_id}/publish", json=body(agent, photos[::-1]), headers=h
    )
    assert r.status_code == 200, r.text
    pub = r.json()
    assert pub["status"] == "published" and pub["visible"] is True
    assert pub["slug"].startswith("mirobod-")
    assert pub["photo_urls"] == photos[::-1]  # the realtor's order: the second upload is the cover
    assert pub["source_note"] == SOURCE and pub["owner_contact"] == OWNER  # kept in the CRM

    page = (
        await client.get(
            "/api/v1/public/listings",
            params={"deal": "rent", "property_type": "apartment", "district": "mirobod"},
        )
    ).json()
    card = next(c for c in page["items"] if c["slug"] == pub["slug"])
    assert card["rooms"] == 3 and card["area_sqm"] == 85 and card["price_usd_minor"] == 70000
    assert card["cover_url"] == photos[1] and card["checked_at"] is None
    assert {"property_type": "apartment", "count": 1} in page["counts"]
    cheaper = (await client.get("/api/v1/public/listings", params={"price_max": 600})).json()
    assert all(c["slug"] != pub["slug"] for c in cheaper["items"])

    r = await client.get(f"/api/v1/public/listings/{pub['slug']}")
    assert r.status_code == 200
    listing = r.json()
    assert listing["floor"] == 4 and listing["total_floors"] == 9 and listing["location"] is None
    assert listing["contact"]["name"] == agent.name
    assert SOURCE not in r.text and "765 43 21" not in r.text  # the CRM-only notes never leak
    assert f"/elon/{pub['slug']}" in (await client.get("/sitemap.xml")).text


async def test_a_house_keeps_its_kind_land_and_deal(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id, 1)
    house = body(
        agent,
        photos,
        deal_type="sale",
        property_type="house",
        subtypes=["cottage"],
        land_area_sotix=6,
        rooms=5,
        floor=None,
        total_floors=2,
        price_usd_minor=12000000,
    )
    slug = (
        await client.post(f"/api/v1/site/manual/{pub_id}/publish", json=house, headers=h)
    ).json()["slug"]
    listing = (await client.get(f"/api/v1/public/listings/{slug}")).json()
    assert listing["deal_type"] == "sale" and listing["property_type"] == "house"
    assert listing["subtypes"] == ["cottage"] and listing["land_area_sotix"] == 6


async def test_publishing_needs_a_title_a_photo_and_a_contact(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id, 1)
    url = f"/api/v1/site/manual/{pub_id}/publish"
    for over, code in (
        ({"title": "  "}, "publication.title_required"),
        ({"photo_urls": []}, "publication.photos_required"),
        ({"contact_user_id": None}, "publication.contact_required"),
    ):
        r = await client.post(url, json=body(agent, photos) | over, headers=h)
        assert r.status_code == 422 and r.json()["code"] == code
    # a draft saves without any of them
    r = await client.put(
        f"/api/v1/site/manual/{pub_id}",
        json=body(None, [], title="", contact_user_id=None),
        headers=h,
    )
    assert r.status_code == 200 and r.json()["status"] == "draft"


@pytest.mark.parametrize(
    ("over", "code"),
    [
        ({"title": "Qo'ng'iroq qiling: +998 90 111 22 33"}, "publication.phone_in_text"),
        ({"photo_urls": ["https://cdn.example/elsewhere.jpg"]}, "publication.unknown_photo"),
        ({"district": "moskva"}, "publication.invalid_facts"),
        ({"subtypes": ["office"]}, "publication.invalid_facts"),  # an apartment has no kinds
    ],
)
async def test_wrong_text_photos_or_facts_are_refused(
    client: httpx.AsyncClient,
    settings: Settings,
    agent: User,
    over: dict[str, Any],
    code: str,
) -> None:
    pub_id = (await new_draft(client, settings, agent))["id"]
    r = await client.put(
        f"/api/v1/site/manual/{pub_id}",
        json=body(agent, []) | over,
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 422 and r.json()["code"] == code


async def test_only_photos_are_stored_and_at_most_thirty(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    url = f"/api/v1/site/manual/{pub_id}/photos"
    files = [*jpegs(1), ("photos", ("x.jpg", b"not a photo", "image/jpeg"))]
    r = await client.post(url, files=files, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "photo.invalid"
    # nothing half-done: the good photo of that upload was not kept either
    assert (await client.get(f"/api/v1/site/manual/{pub_id}", headers=h)).json()[
        "available_photos"
    ] == []
    r = await client.post(url, files=jpegs(31, (60, 40)), headers=h)
    assert r.status_code == 422 and r.json()["code"] == "photo.too_many"


async def test_removing_a_photo_drops_it_from_the_listing_and_the_disk(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id)
    framed = {photos[0]: {"fit": "cover", "zoom": 1.5, "x": 50, "y": 50}}
    await client.put(
        f"/api/v1/site/manual/{pub_id}",
        json=body(agent, photos, photo_layout=framed),
        headers=h,
    )
    r = await client.delete(
        f"/api/v1/site/manual/{pub_id}/photos", params={"url": photos[0]}, headers=h
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["available_photos"] == [photos[1]] and data["photo_urls"] == [photos[1]]
    assert data["photo_layout"] == {}
    assert not (settings.photo_dir / photos[0].removeprefix(PREFIX)).exists()


async def test_unpublish_then_delete(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id, 1)
    slug = (
        await client.post(
            f"/api/v1/site/manual/{pub_id}/publish", json=body(agent, photos), headers=h
        )
    ).json()["slug"]
    r = await client.post(f"/api/v1/site/manual/{pub_id}/unpublish", headers=h)
    assert r.json()["status"] == "unpublished" and r.json()["visible"] is False
    assert (await client.get(f"/api/v1/public/listings/{slug}")).status_code == 404
    r = await client.delete(f"/api/v1/site/manual/{pub_id}", headers=h)
    assert r.status_code == 204
    assert (await client.get(f"/api/v1/site/manual/{pub_id}", headers=h)).status_code == 404
    assert not (settings.photo_dir / "site" / pub_id).exists()


async def test_the_site_list_shows_both_kinds(
    client: httpx.AsyncClient, db: AsyncSession, settings: Settings, agent: User
) -> None:
    src = Source(kind="olx", name="olx-both", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    flat = await make(db, settings, src, "both", {"rooms": 2, "district": "yakkasaroy"})
    await publish(db, flat, pub_body("both", agent), agent, NOW)
    await db.flush()
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id, 1)
    await client.post(f"/api/v1/site/manual/{pub_id}/publish", json=body(agent, photos), headers=h)
    draft_id = (await new_draft(client, settings, agent))["id"]

    rows = (await client.get("/api/v1/site/publications", headers=h)).json()
    by_kind = {(r["kind"], r["status"]): r for r in rows}
    prop_row = by_kind[("property", "published")]
    assert prop_row["property_id"] == str(flat.id) and prop_row["visible"] is True
    hand = by_kind[("manual", "published")]
    assert hand["id"] == pub_id and hand["property_id"] is None and hand["district"] == "mirobod"
    assert hand["cover_url"] == photos[0] and hand["contact_name"] == agent.name
    assert ("manual", "draft") in by_kind and by_kind[("manual", "draft")]["id"] == draft_id
    published = (
        await client.get("/api/v1/site/publications", params={"status": "published"}, headers=h)
    ).json()
    assert {r["status"] for r in published} == {"published"}


async def test_a_request_about_a_hand_made_listing_reaches_its_realtor(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    pub_id = (await new_draft(client, settings, agent))["id"]
    photos = await upload(client, settings, agent, pub_id, 1)
    slug = (
        await client.post(
            f"/api/v1/site/manual/{pub_id}/publish", json=body(agent, photos), headers=h
        )
    ).json()["slug"]
    r = await client.post(
        "/api/v1/public/requests", json={"name": "Dilnoza", "phone": "901112233", "slug": slug}
    )
    assert r.status_code == 201, r.text
    requests = (await client.get("/api/v1/site/requests", headers=h)).json()
    mine = next(q for q in requests if q["listing"] and q["listing"]["slug"] == slug)
    assert mine["assigned_user_id"] == str(agent.id)
    assert mine["listing"]["kind"] == "manual" and mine["listing"]["publication_id"] == pub_id
    assert mine["listing"]["property_id"] is None and mine["listing"]["price_usd_minor"] == 70000
    detail = (await client.get(f"/api/v1/site/manual/{pub_id}", headers=h)).json()
    assert detail["request_count"] == 1


async def test_a_property_publication_is_not_opened_as_a_manual_one(
    client: httpx.AsyncClient, db: AsyncSession, settings: Settings, agent: User
) -> None:
    src = Source(kind="olx", name="olx-not-manual", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    flat = await make(db, settings, src, "notmanual", {"rooms": 1, "district": "sergeli"})
    pub = await publish(db, flat, pub_body("notmanual", agent), agent, NOW)
    await db.flush()
    r = await client.get(f"/api/v1/site/manual/{pub.id}", headers=auth_headers(settings, agent))
    assert r.status_code == 404
