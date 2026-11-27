"""The agency's settings and each realtor's Telegram (spec 2026-11-27-public-site): admin-only,
normalized phone and Telegram, and the public site reads them."""

import uuid

import httpx
import pytest

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.site.contacts import normalize_telegram
from tests.api.conftest import auth_headers

SETTINGS = "/api/v1/site/settings"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("uyagent", "uyagent"),
        ("@uyagent", "uyagent"),
        ("https://t.me/uyagent", "uyagent"),
        ("t.me/uyagent/", "uyagent"),
        ("", ""),
        ("ab", None),
        ("has space", None),
        ("1starts_with_digit", None),
    ],
)
def test_telegram_spellings(raw: str, expected: str | None) -> None:
    assert normalize_telegram(raw) == expected


async def test_an_admin_sets_the_agency_contacts_and_the_site_shows_them(
    client: httpx.AsyncClient, settings: Settings, admin: User
) -> None:
    h = auth_headers(settings, admin)
    empty = (await client.get(SETTINGS, headers=h)).json()
    assert (empty["agency_name"], empty["phone"], empty["telegram"]) == ("", "", "")
    saved = await client.put(
        SETTINGS,
        json={
            "agency_name": "Uy agentligi",
            "phone": "71 200 00 00",
            "telegram": "https://t.me/uyagent",
            "address": "Toshkent, Yakkasaroy",
        },
        headers=h,
    )
    assert saved.status_code == 200
    assert saved.json()["phone"] == "+998712000000" and saved.json()["telegram"] == "uyagent"
    public = (await client.get("/api/v1/public/site")).json()
    assert public["agency_name"] == "Uy agentligi" and public["address"] == "Toshkent, Yakkasaroy"


async def test_bad_contacts_are_refused(
    client: httpx.AsyncClient, settings: Settings, admin: User
) -> None:
    h = auth_headers(settings, admin)
    r = await client.put(SETTINGS, json={"phone": "12345"}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "site.invalid_phone"
    r = await client.put(SETTINGS, json={"telegram": "a b"}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "site.invalid_telegram"


async def test_only_an_admin_manages_the_settings_and_users(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    assert (await client.get(SETTINGS, headers=h)).status_code == 403
    assert (await client.put(SETTINGS, json={}, headers=h)).status_code == 403
    r = await client.patch(f"/api/v1/users/{agent.id}", json={"telegram": "agent_x"}, headers=h)
    assert r.status_code == 403


async def test_an_admin_sets_and_clears_a_realtors_telegram(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User
) -> None:
    h = auth_headers(settings, admin)
    r = await client.patch(
        f"/api/v1/users/{agent.id}", json={"telegram": "@aziz_rieltor"}, headers=h
    )
    assert r.status_code == 200 and r.json()["telegram"] == "aziz_rieltor"
    listed = (await client.get("/api/v1/users", headers=h)).json()
    assert {u["name"]: u["telegram"] for u in listed}["Agent"] == "aziz_rieltor"
    cleared = await client.patch(f"/api/v1/users/{agent.id}", json={"telegram": ""}, headers=h)
    assert cleared.json()["telegram"] is None
    bad = await client.patch(f"/api/v1/users/{agent.id}", json={"telegram": "x"}, headers=h)
    assert bad.status_code == 422 and bad.json()["code"] == "user.invalid_telegram"
    missing = await client.patch(f"/api/v1/users/{uuid.uuid4()}", json={"telegram": ""}, headers=h)
    assert missing.status_code == 404
