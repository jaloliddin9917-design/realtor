"""The public site's tables (migration 0011): the settings row, publications, requests."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import User
from app.modules.identity.service import create_user
from app.modules.properties.models import Property
from app.modules.site.models import Publication, SiteRequest, SiteSettings

NOW = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)


async def _property(db: AsyncSession) -> Property:
    prop = Property(first_seen_at=NOW, last_seen_at=NOW)
    db.add(prop)
    await db.flush()
    return prop


async def test_one_settings_row_and_a_realtor_telegram(db: AsyncSession) -> None:
    db.add(SiteSettings(agency_name="Uy agentligi", phone="+998901234567", telegram="uyagent"))
    user = await create_user(db, phone_e164="+998900000077", name="Aziz", password="secret1")
    user.telegram = "aziz_rieltor"
    await db.flush()
    settings = await db.get(SiteSettings, 1)
    assert (
        settings is not None and settings.agency_name == "Uy agentligi" and settings.address == ""
    )
    assert (await db.get(User, user.id)).telegram == "aziz_rieltor"  # type: ignore[union-attr]
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            db.add(SiteSettings(id=2, agency_name="second row"))


async def test_a_property_has_one_publication_and_slugs_are_unique(db: AsyncSession) -> None:
    a, b = await _property(db), await _property(db)
    db.add(Publication(property_id=a.id, title="A", slug="chilonzor-a1b2c3"))
    await db.flush()
    pub = (
        await db.execute(select(Publication).where(Publication.property_id == a.id))
    ).scalar_one()
    assert (pub.status, pub.photo_urls, pub.show_price, pub.location_mode) == (
        "draft",
        [],
        True,
        "area",
    )
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            db.add(Publication(property_id=a.id, title="A again"))
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            db.add(Publication(property_id=b.id, title="B", slug="chilonzor-a1b2c3"))
    with pytest.raises(IntegrityError):
        async with db.begin_nested():
            db.add(Publication(property_id=b.id, title="B", status="live"))


async def test_a_request_starts_new_and_unassigned(db: AsyncSession) -> None:
    db.add(SiteRequest(name="Dilnoza", phone="+998900001241", wish="2 xonali, Chilonzor"))
    await db.flush()
    req = (await db.execute(select(SiteRequest))).scalar_one()
    assert (req.status, req.assigned_user_id, req.message, req.ip_hash) == ("new", None, "", "")
    assert req.created_at is not None
