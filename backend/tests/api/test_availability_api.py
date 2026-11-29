"""API tests for the queue + call-log endpoints via the httpx ASGITransport harness."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.properties.models import Property, PropertyStatusEvent
from tests.api.conftest import auth_headers


def _now() -> datetime:
    return datetime.now(UTC)


async def seed_due_property(
    db: AsyncSession, *, status: str = "new", queued: bool = True
) -> Property:
    """A property in the call queue (realtors put it there by hand), first seen days ago."""
    seen = _now() - timedelta(days=5)
    prop = Property(
        queued_at=_now() - timedelta(hours=1) if queued else None,
        status=status,
        first_seen_at=seen,
        last_seen_at=seen,
        rooms=2,
        district="chilonzor",
        price_usd_min_minor=45000,
    )
    db.add(prop)
    await db.flush()
    db.add(
        PropertyStatusEvent(
            property_id=prop.id, from_status=None, to_status=status, actor_type="crawler"
        )
    )
    await db.flush()
    return prop


# --- auth --------------------------------------------------------------------------------


async def test_endpoints_require_auth(client: httpx.AsyncClient) -> None:
    pid = uuid.uuid4()
    for method, path in [
        ("GET", "/api/v1/queue"),
        ("POST", f"/api/v1/queue/{pid}/take"),
        ("POST", f"/api/v1/queue/{pid}/release"),
        ("POST", f"/api/v1/properties/{pid}/call-log"),
    ]:
        r = await client.request(method, path, json={} if method == "POST" else None)
        assert r.status_code == 401, (method, path, r.text)
        assert r.json()["code"] == "auth.missing_token"


# --- GET /queue --------------------------------------------------------------------------


async def test_queue_lists_due_items(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    prop = await seed_due_property(db)
    r = await client.get("/api/v1/queue", headers=auth_headers(settings, agent))
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    row = next(i for i in items if i["property_id"] == str(prop.id))
    assert row["id"] == str(prop.id)
    assert row["district"] == "chilonzor" and row["price_usd"] == 450
    assert row["state"]["kind"] == "new"
    assert row["availability"]["status"] == "unknown"
    assert row["owner"]["classification"] == "unknown" and row["owner"]["phone"] == ""
    assert row["source"] == "manual"


async def test_queue_scope_is_validated(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    r = await client.get(
        "/api/v1/queue", params={"scope": "banana"}, headers=auth_headers(settings, agent)
    )
    assert r.status_code == 422 and r.json()["code"] == "validation_error"


# --- take / release ----------------------------------------------------------------------


async def test_take_then_conflict_then_release(
    client: httpx.AsyncClient, settings: Settings, agent: User, admin: User, db: AsyncSession
) -> None:
    prop = await seed_due_property(db)

    r = await client.post(f"/api/v1/queue/{prop.id}/take", headers=auth_headers(settings, agent))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["state"]["kind"] == "mine" and body["state"]["until"] is not None

    # a different agent cannot claim the live lock
    r = await client.post(f"/api/v1/queue/{prop.id}/take", headers=auth_headers(settings, admin))
    assert r.status_code == 409 and r.json()["code"] == "queue.locked"

    # the holder releases it
    r = await client.post(f"/api/v1/queue/{prop.id}/release", headers=auth_headers(settings, agent))
    assert r.status_code == 204

    # now it is free to take again
    r = await client.post(f"/api/v1/queue/{prop.id}/take", headers=auth_headers(settings, admin))
    assert r.status_code == 200 and r.json()["state"]["kind"] == "mine"


async def test_take_unknown_property_404(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    r = await client.post(
        f"/api/v1/queue/{uuid.uuid4()}/take", headers=auth_headers(settings, agent)
    )
    assert r.status_code == 404 and r.json()["code"] == "not_found"


# --- call-log ----------------------------------------------------------------------------


async def test_call_log_round_trip_marks_taken(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    prop = await seed_due_property(db, status="active")
    payload = {
        "outcome": "taken",
        "conditions": {"foreigners": False, "deposit_months": 1, "family_only": True},
        "note": "topshirildi",
        "next_check": {"choice": "in_3_days"},
    }
    r = await client.post(
        f"/api/v1/properties/{prop.id}/call-log",
        json=payload,
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["property_id"] == str(prop.id)
    assert body["outcome"] == "taken" and body["resulting_status"] == "taken"
    assert "logged_at" in body and uuid.UUID(body["id"])

    await db.refresh(prop)
    assert prop.status == "inactive"


async def test_call_log_still_available_returns_vacant(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    prop = await seed_due_property(db)
    r = await client.post(
        f"/api/v1/properties/{prop.id}/call-log",
        json={"outcome": "still_available"},
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 200, r.text
    assert r.json()["resulting_status"] == "vacant"


async def test_call_log_unknown_property_404(
    client: httpx.AsyncClient, settings: Settings, agent: User
) -> None:
    r = await client.post(
        f"/api/v1/properties/{uuid.uuid4()}/call-log",
        json={"outcome": "no_answer"},
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 404 and r.json()["code"] == "not_found"


async def test_call_log_bad_outcome_422(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    prop = await seed_due_property(db)
    r = await client.post(
        f"/api/v1/properties/{prop.id}/call-log",
        json={"outcome": "banana"},
        headers=auth_headers(settings, agent),
    )
    assert r.status_code == 422 and r.json()["code"] == "validation_error"


async def test_queue_is_paged_and_counted(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    await seed_due_property(db)
    await seed_due_property(db)
    h = auth_headers(settings, agent)
    r = await client.get("/api/v1/queue", params={"limit": 1}, headers=h)
    assert r.status_code == 200, r.text
    assert len(r.json()["items"]) == 1
    assert r.json()["counts"] == {"today": 2, "retry": 0, "all": 2}
    sale = await client.get("/api/v1/queue", params={"deal": "sale"}, headers=h)
    assert sale.json() == {"items": [], "counts": {"today": 0, "retry": 0, "all": 0}}
    retry = await client.get("/api/v1/queue", params={"scope": "retry"}, headers=h)
    assert retry.json()["items"] == []
    houses = await client.get("/api/v1/queue", params={"property_type": "house"}, headers=h)
    assert houses.json()["items"] == []
    first = (await client.get("/api/v1/queue", params={"limit": 1, "offset": 0}, headers=h)).json()[
        "items"
    ]
    second = (
        await client.get("/api/v1/queue", params={"limit": 1, "offset": 1}, headers=h)
    ).json()["items"]
    assert len(first) == len(second) == 1
    assert first[0]["property_id"] != second[0]["property_id"]
    too_many = await client.get("/api/v1/queue", params={"limit": 1000}, headers=h)
    assert too_many.status_code == 422


async def test_realtors_fill_the_queue_by_hand(
    client: httpx.AsyncClient, db: AsyncSession, settings: Settings, agent: User
) -> None:
    h = auth_headers(settings, agent)
    waiting = await seed_due_property(db, queued=False)  # an old listing nobody queued
    r = await client.get("/api/v1/queue", params={"scope": "all"}, headers=h)
    assert all(i["property_id"] != str(waiting.id) for i in r.json()["items"])
    before = r.json()["counts"]["all"]

    r = await client.post(
        "/api/v1/queue/items", json={"property_ids": [str(waiting.id), str(waiting.id)]}, headers=h
    )
    assert r.status_code == 200 and r.json() == {"added": [str(waiting.id)]}
    r = await client.post(
        "/api/v1/queue/items", json={"property_ids": [str(waiting.id)]}, headers=h
    )
    assert r.json() == {"added": []}  # already queued: keeps its place
    r = await client.get("/api/v1/queue", params={"scope": "all"}, headers=h)
    assert r.json()["counts"]["all"] == before + 1
    assert any(i["property_id"] == str(waiting.id) for i in r.json()["items"])
    await db.refresh(waiting)
    assert waiting.queued_at is not None and waiting.queued_by == agent.id

    r = await client.delete(f"/api/v1/queue/items/{waiting.id}", headers=h)
    assert r.status_code == 204
    r = await client.get("/api/v1/queue", params={"scope": "all"}, headers=h)
    assert r.json()["counts"]["all"] == before
    r = await client.delete(f"/api/v1/queue/items/{uuid.uuid4()}", headers=h)
    assert r.status_code == 404
    r = await client.post("/api/v1/queue/items", json={"property_ids": []}, headers=h)
    assert r.status_code == 422
