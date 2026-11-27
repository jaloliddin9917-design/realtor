"""Call-back requests (spec 2026-11-27-public-site): the public form's guards, and the CRM inbox
where a listing request belongs to its realtor and a general one to whoever takes it."""

from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.identity.service import create_user
from app.modules.listings.models import ListingPhoto, Source
from app.modules.site.models import SiteRequest
from app.modules.site.requests import normalize_uz_phone
from app.modules.site.schemas import PublicationIn
from app.modules.site.service import publish
from tests.api.conftest import PASSWORD, auth_headers
from tests.api.test_properties_list import listing_of, seed

NOW = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
FORM = "/api/v1/public/requests"
INBOX = "/api/v1/site/requests"


@pytest.fixture
async def other(db: AsyncSession) -> User:
    return await create_user(db, phone_e164="+998900000003", name="Malika", password=PASSWORD)


@pytest.fixture
async def slug(db: AsyncSession, settings: Settings, agent: User) -> str:
    src = Source(kind="olx", name="olx-req", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    prop = await seed(
        db,
        settings,
        src,
        "req1",
        "Сдаётся квартира +998901110001",
        {
            "rooms": 2,
            "district": "yakkasaroy",
            "price_amount_minor": 50000,
            "price_currency": "USD",
        },
    )
    listing = await listing_of(db, prop)
    db.add(ListingPhoto(listing_id=listing.id, position=0, source_url="https://cdn.example/r0.jpg"))
    await db.flush()
    body = PublicationIn(
        title="2 xonali kvartira, Yakkasaroy",
        photo_urls=["https://cdn.example/r0.jpg"],
        contact_user_id=agent.id,
    )
    pub = await publish(db, prop, body, agent, NOW)
    assert pub.slug is not None
    return pub.slug


def form(**over: Any) -> dict[str, Any]:
    return {"name": "Dilnoza", "phone": "90 111 22 33", "message": "", "wish": "", **over}


def test_uzbek_phones_in_any_spelling() -> None:
    assert normalize_uz_phone("+998 (90) 111-22-33") == "+998901112233"
    assert normalize_uz_phone("901112233") == "+998901112233"
    assert normalize_uz_phone("12345") is None
    assert normalize_uz_phone("+7 999 123 45 67") is None


async def test_a_listing_request_goes_to_its_realtor(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, other: User, slug: str
) -> None:
    r = await client.post(FORM, json=form(slug=slug, message="Ertaga ko'rsa bo'ladimi?"))
    assert r.status_code == 201 and r.json() == {"ok": True}
    mine = (await client.get(INBOX, headers=auth_headers(settings, agent))).json()
    assert len(mine) == 1
    req = mine[0]
    assert req["phone"] == "+998901112233" and req["message"] == "Ertaga ko'rsa bo'ladimi?"
    assert req["assigned_name"] == "Agent" and req["listing"]["slug"] == slug
    assert req["listing"]["title"] == "2 xonali kvartira, Yakkasaroy"
    assert req["listing"]["price_usd_minor"] == 50000
    assert (await client.get(INBOX, headers=auth_headers(settings, other))).json() == []
    assert len((await client.get(INBOX, headers=auth_headers(settings, admin))).json()) == 1


async def test_a_general_request_waits_until_a_realtor_takes_it(
    client: httpx.AsyncClient, settings: Settings, agent: User, other: User
) -> None:
    await client.post(FORM, json=form(wish="3 xonali, Chilonzor, $700 gacha"))
    seen_by_other = (await client.get(INBOX, headers=auth_headers(settings, other))).json()
    assert len(seen_by_other) == 1 and seen_by_other[0]["assigned_user_id"] is None
    req_id = seen_by_other[0]["id"]
    taken = await client.post(f"{INBOX}/{req_id}/take", headers=auth_headers(settings, agent))
    assert taken.status_code == 200 and taken.json()["assigned_name"] == "Agent"
    late = await client.post(f"{INBOX}/{req_id}/take", headers=auth_headers(settings, other))
    assert late.status_code == 409 and late.json()["code"] == "request.taken"
    assert (await client.get(INBOX, headers=auth_headers(settings, other))).json() == []


async def test_called_closes_a_request_and_the_count_follows(
    client: httpx.AsyncClient, settings: Settings, agent: User, slug: str
) -> None:
    h = auth_headers(settings, agent)
    await client.post(FORM, json=form(slug=slug))
    await client.post(FORM, json=form(name="Bekzod", phone="93 000 45 17", wish="Ofis"))
    assert (await client.get(f"{INBOX}/count", headers=h)).json() == {"new": 2}
    req_id = (await client.get(INBOX, headers=h)).json()[0]["id"]
    done = (await client.post(f"{INBOX}/{req_id}/called", headers=h)).json()
    assert done["status"] == "called" and done["called_by_name"] == "Agent"
    assert done["called_at"] is not None
    assert (await client.get(f"{INBOX}/count", headers=h)).json() == {"new": 1}
    called = (await client.get(INBOX, params={"status": "called"}, headers=h)).json()
    assert [c["id"] for c in called] == [req_id]
    assert len((await client.get(INBOX, params={"status": "all"}, headers=h)).json()) == 2


async def test_the_form_guards_against_bad_numbers_bots_and_floods(
    client: httpx.AsyncClient, db: AsyncSession
) -> None:
    bad = await client.post(FORM, json=form(phone="12345"))
    assert bad.status_code == 422 and bad.json()["code"] == "request.invalid_phone"
    bot = await client.post(FORM, json=form(website="http://spam.example"))
    assert bot.status_code == 201  # answered like a person, never stored
    assert await db.scalar(select(func.count()).select_from(SiteRequest)) == 0
    for _ in range(5):
        assert (await client.post(FORM, json=form())).status_code == 201
    flood = await client.post(FORM, json=form())
    assert flood.status_code == 429 and flood.json()["code"] == "request.too_many"
    elsewhere = await client.post(FORM, json=form(), headers={"X-Forwarded-For": "203.0.113.9"})
    assert elsewhere.status_code == 201  # the limit is per visitor


async def test_the_inbox_needs_a_login(client: httpx.AsyncClient) -> None:
    assert (await client.get(INBOX)).status_code == 401
    assert (await client.get(f"{INBOX}/count")).status_code == 401
