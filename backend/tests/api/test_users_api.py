"""API tests for /users (admin Settings screen) via the httpx ASGITransport harness."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.identity.service import create_user, get_user_by_phone
from app.modules.properties.models import Property
from tests.api.conftest import PASSWORD, auth_headers


async def test_users_requires_auth(client: httpx.AsyncClient) -> None:
    r = await client.get("/api/v1/users")
    assert r.status_code == 401
    assert r.json()["code"] == "auth.missing_token"


async def test_agent_is_forbidden(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    r = await client.get("/api/v1/users", headers=auth_headers(settings, agent))
    assert r.status_code == 403
    assert r.json()["code"] == "auth.forbidden"


async def test_admin_lists_users_without_leaking_hashes(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, db: AsyncSession
) -> None:
    # a third, inactive user to confirm inactive users are still listed with active=False
    extra = await create_user(
        db, phone_e164="+998900000009", name="Dilshod", password="secret1", role="agent"
    )
    extra.active = False
    await db.flush()

    r = await client.get("/api/v1/users", headers=auth_headers(settings, admin))
    assert r.status_code == 200, r.text
    rows = r.json()

    by_id = {row["id"]: row for row in rows}
    assert {str(admin.id), str(agent.id), str(extra.id)} <= set(by_id)
    # exact field set — snake_case, no password hash
    assert set(rows[0]) == {"id", "name", "phone", "role", "active", "telegram", "created_at"}
    assert by_id[str(admin.id)]["role"] == "admin"
    assert by_id[str(agent.id)]["role"] == "agent"
    assert by_id[str(admin.id)]["phone"] == admin.phone_e164
    assert by_id[str(extra.id)]["active"] is False

    # the password hash must never appear, in any field
    blob = json.dumps(rows)
    assert "password" not in blob
    assert admin.password_hash not in blob


async def test_admin_creates_a_user(
    client: httpx.AsyncClient, settings: Settings, admin: User, db: AsyncSession
) -> None:
    r = await client.post(
        "/api/v1/users",
        headers=auth_headers(settings, admin),
        json={
            "name": "Nodira",
            "phone": "+998900000010",
            "password": "supersecret",
            "role": "agent",
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    # returned shape is exactly AdminUserOut — snake_case, and never the hash
    assert set(body) == {"id", "name", "phone", "role", "active", "telegram", "created_at"}
    assert body["name"] == "Nodira" and body["phone"] == "+998900000010"
    assert body["role"] == "agent" and body["active"] is True
    assert "password" not in json.dumps(body)

    # persisted, with the password hashed (never stored in plaintext)
    created = await get_user_by_phone(db, "+998900000010")
    assert created is not None and created.name == "Nodira" and created.role == "agent"
    assert created.password_hash and created.password_hash != "supersecret"


async def test_create_user_rejects_a_duplicate_phone(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User
) -> None:
    r = await client.post(
        "/api/v1/users",
        headers=auth_headers(settings, admin),
        json={
            "name": "Clash",
            "phone": agent.phone_e164,
            "password": "supersecret",
            "role": "agent",
        },
    )
    assert r.status_code == 409 and r.json()["code"] == "user.exists"


async def test_create_user_is_admin_only(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    r = await client.post(
        "/api/v1/users",
        headers=auth_headers(settings, agent),
        json={
            "name": "Nope",
            "phone": "+998900000011",
            "password": "supersecret",
            "role": "agent",
        },
    )
    assert r.status_code == 403 and r.json()["code"] == "auth.forbidden"


async def test_create_user_validates_password_length_and_role(
    client: httpx.AsyncClient, settings: Settings, admin: User
) -> None:
    h = auth_headers(settings, admin)
    r = await client.post(
        "/api/v1/users",
        headers=h,
        json={"name": "Short", "phone": "+998900000012", "password": "short", "role": "agent"},
    )
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
    r = await client.post(
        "/api/v1/users",
        headers=h,
        json={
            "name": "BadRole",
            "phone": "+998900000013",
            "password": "supersecret",
            "role": "superadmin",
        },
    )
    assert r.status_code == 422 and r.json()["code"] == "validation_error"


# --- admin actions on a user: edit, new password, block, delete ---------------------------


async def _login(client: httpx.AsyncClient, phone: str, password: str) -> int:
    r = await client.post("/api/v1/auth/login", json={"phone": phone, "password": password})
    return r.status_code


async def test_admin_edits_a_users_details(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, db: AsyncSession
) -> None:
    r = await client.patch(
        f"/api/v1/users/{agent.id}",
        headers=auth_headers(settings, admin),
        json={
            "name": "  Aziz Karimov ",
            "phone": "90 123 45 67",
            "role": "admin",
            "telegram": "@aziz_rieltor",
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    # the phone is stored the way login reads it, so the realtor can sign in with it
    assert body["name"] == "Aziz Karimov" and body["phone"] == "+998901234567"
    assert body["role"] == "admin" and body["telegram"] == "aziz_rieltor" and body["active"] is True
    assert await _login(client, "+998 90 123 45 67", PASSWORD) == 200
    # only what is sent changes
    r = await client.patch(
        f"/api/v1/users/{agent.id}", headers=auth_headers(settings, admin), json={"name": "Aziz"}
    )
    assert r.json()["phone"] == "+998901234567" and r.json()["telegram"] == "aziz_rieltor"


async def test_edit_refuses_a_taken_or_bad_phone(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User
) -> None:
    h = auth_headers(settings, admin)
    r = await client.patch(f"/api/v1/users/{agent.id}", headers=h, json={"phone": admin.phone_e164})
    assert r.status_code == 409 and r.json()["code"] == "user.exists"
    r = await client.patch(f"/api/v1/users/{agent.id}", headers=h, json={"phone": "12345"})
    assert r.status_code == 422 and r.json()["code"] == "user.invalid_phone"
    r = await client.patch(f"/api/v1/users/{agent.id}", headers=h, json={"name": " x "})
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
    r = await client.patch(f"/api/v1/users/{uuid.uuid4()}", headers=h, json={"name": "Nobody"})
    assert r.status_code == 404


async def test_create_user_normalises_the_phone(
    client: httpx.AsyncClient, settings: Settings, admin: User
) -> None:
    h = auth_headers(settings, admin)
    body = {"name": "Nodira", "phone": "90 000 00 14", "password": "supersecret", "role": "agent"}
    r = await client.post("/api/v1/users", headers=h, json=body)
    assert r.status_code == 201, r.text
    assert r.json()["phone"] == "+998900000014"
    assert await _login(client, "+998900000014", "supersecret") == 200
    r = await client.post("/api/v1/users", headers=h, json={**body, "phone": "1234"})
    assert r.status_code == 422 and r.json()["code"] == "user.invalid_phone"


async def test_admin_sets_a_new_password(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User
) -> None:
    h = auth_headers(settings, admin)
    r = await client.post(
        f"/api/v1/users/{agent.id}/password", headers=h, json={"password": "fresh-pass-1"}
    )
    assert r.status_code == 204, r.text
    assert await _login(client, agent.phone_e164, "fresh-pass-1") == 200
    assert await _login(client, agent.phone_e164, PASSWORD) == 401
    r = await client.post(
        f"/api/v1/users/{agent.id}/password", headers=h, json={"password": "short"}
    )
    assert r.status_code == 422


async def test_blocking_locks_the_user_out_and_releases_their_claims(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, db: AsyncSession
) -> None:
    now = datetime.now(UTC)
    claimed = Property(
        status="new",
        first_seen_at=now,
        last_seen_at=now,
        queued_at=now,
        assigned_agent_id=agent.id,
        assignment_expires_at=now + timedelta(hours=2),
    )
    db.add(claimed)
    await db.flush()
    h = auth_headers(settings, admin)
    r = await client.patch(f"/api/v1/users/{agent.id}", headers=h, json={"active": False})
    assert r.status_code == 200 and r.json()["active"] is False
    # their open session stops at the next request, and they can't sign in again
    r = await client.get("/api/v1/queue", headers=auth_headers(settings, agent))
    assert r.status_code == 401 and r.json()["code"] == "auth.user_inactive"
    assert await _login(client, agent.phone_e164, PASSWORD) == 401
    # the card they were working on is back with the team
    await db.refresh(claimed)
    assert claimed.assigned_agent_id is None and claimed.assignment_expires_at is None

    r = await client.patch(f"/api/v1/users/{agent.id}", headers=h, json={"active": True})
    assert r.json()["active"] is True
    assert await _login(client, agent.phone_e164, PASSWORD) == 200


async def test_admin_cannot_block_demote_or_delete_themselves(
    client: httpx.AsyncClient, settings: Settings, admin: User
) -> None:
    h = auth_headers(settings, admin)
    for change in ({"active": False}, {"role": "agent"}):
        r = await client.patch(f"/api/v1/users/{admin.id}", headers=h, json=change)
        assert r.status_code == 409 and r.json()["code"] == "user.self"
    r = await client.delete(f"/api/v1/users/{admin.id}", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "user.self"
    # their own name, phone and password are theirs to change
    r = await client.patch(
        f"/api/v1/users/{admin.id}", headers=h, json={"name": "Bosh", "role": "admin"}
    )
    assert r.status_code == 200 and r.json()["name"] == "Bosh"


async def test_delete_removes_the_user_and_keeps_history(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User, db: AsyncSession
) -> None:
    now = datetime.now(UTC)
    worked = Property(
        status="new",
        first_seen_at=now,
        last_seen_at=now,
        queued_at=now,
        queued_by=agent.id,
        assigned_agent_id=agent.id,
        assignment_expires_at=now + timedelta(hours=2),
    )
    db.add(worked)
    await db.flush()
    h = auth_headers(settings, admin)
    r = await client.delete(f"/api/v1/users/{agent.id}", headers=h)
    assert r.status_code == 204, r.text
    r = await client.get("/api/v1/users", headers=h)
    assert all(u["id"] != str(agent.id) for u in r.json())
    # the property stays; it just no longer points at the user
    await db.refresh(worked)
    assert worked.queued_by is None and worked.assigned_agent_id is None
    r = await client.delete(f"/api/v1/users/{agent.id}", headers=h)
    assert r.status_code == 404


async def test_user_actions_are_admin_only(
    client: httpx.AsyncClient, settings: Settings, admin: User, agent: User
) -> None:
    h = auth_headers(settings, agent)
    r = await client.patch(f"/api/v1/users/{admin.id}", headers=h, json={"name": "Me"})
    assert r.status_code == 403
    r = await client.post(
        f"/api/v1/users/{admin.id}/password", headers=h, json={"password": "whatever-1"}
    )
    assert r.status_code == 403
    r = await client.delete(f"/api/v1/users/{admin.id}", headers=h)
    assert r.status_code == 403
