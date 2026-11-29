"""Owners only: realtor objects are deleted whole, unless the team has worked on them."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.parse import parse_text
from app.modules.availability.models import PropertyCheck
from app.modules.contacts.models import Contact
from app.modules.contacts.service import contacts_for_listing
from app.modules.identity.service import create_user
from app.modules.listings.models import Listing, ListingContact, ListingPhoto, RawListing, Source
from app.modules.listings.service import persist_parsed, upsert_raw
from app.modules.properties.models import Property, PropertyStatusEvent
from app.modules.properties.purge import count_realtor_objects, purge_realtor_objects
from app.modules.properties.service import create_from_listing
from app.modules.site.models import Publication

NOW = datetime(2026, 11, 29, 12, 0, tzinfo=UTC)


async def _object(db: AsyncSession, source: Source, ext: str, poster: str) -> Property:
    """A crawled object with one ad, one photo and its poster (an OLX account) as probable owner,
    classified `poster` ("agent" or "owner")."""
    raw, _ = await upsert_raw(db, source.id, ext, None, {"text": ext}, NOW)
    listing = await persist_parsed(
        db,
        raw,
        parse_text("Chilonzor 2-xonali 3/9 450$"),
        posted_at=NOW,
        now=NOW,
        usd_rate=None,
        contacts=[("olx_user", f"u-{ext}")],
    )
    prop = await create_from_listing(db, listing, NOW)
    contact = (await contacts_for_listing(db, listing.id))[0]
    contact.classification = poster
    prop.probable_owner_contact_id = contact.id
    db.add(ListingPhoto(listing_id=listing.id, position=0, storage_key=f"{ext}/0.jpg"))
    await db.flush()
    return prop


async def _source(db: AsyncSession) -> Source:
    source = Source(kind="olx", name="olx-test", config={"url": "https://www.olx.uz/x/"})
    db.add(source)
    await db.flush()
    return source


async def _count(db: AsyncSession, model: type, *where: object) -> int:
    return int(await db.scalar(select(func.count()).select_from(model).where(*where)) or 0)


async def test_a_realtor_object_goes_whole_and_an_owner_object_stays(db: AsyncSession) -> None:
    source = await _source(db)
    realtor = await _object(db, source, "r1", "agent")
    owner = await _object(db, source, "o1", "owner")
    realtor_id, owner_id = realtor.id, owner.id
    realtor_contact = realtor.probable_owner_contact_id
    assert await count_realtor_objects(db) == 1

    result = await purge_realtor_objects(db)
    assert (result.properties, result.listings) == (1, 1)
    db.expire_all()
    assert await db.get(Property, realtor_id) is None
    assert await _count(db, Listing, Listing.property_id == realtor_id) == 0
    assert await _count(db, RawListing, RawListing.external_id == "r1") == 0
    assert await _count(db, ListingPhoto, ListingPhoto.storage_key == "r1/0.jpg") == 0
    assert await _count(db, PropertyStatusEvent, PropertyStatusEvent.property_id == realtor_id) == 0
    # the realtor stays known, so their next ads are left out of the crawl
    assert (await db.get(Contact, realtor_contact)).classification == "agent"  # type: ignore[union-attr]
    assert await _count(db, ListingContact) == 1  # only the owner's link is left
    # the owner object is untouched
    assert await db.get(Property, owner_id) is not None
    assert await _count(db, Listing, Listing.property_id == owner_id) == 1
    assert await count_realtor_objects(db) == 0


async def test_objects_the_team_worked_on_are_kept(db: AsyncSession) -> None:
    source = await _source(db)
    agent = await create_user(db, phone_e164="+998900000031", name="Aziz", password="secret1")
    queued = await _object(db, source, "q", "agent")
    queued.queued_at = NOW
    claimed = await _object(db, source, "c", "agent")
    claimed.assigned_agent_id, claimed.assignment_expires_at = agent.id, NOW + timedelta(hours=2)
    called = await _object(db, source, "k", "agent")
    db.add(PropertyCheck(property_id=called.id, agent_id=agent.id, outcome="no_answer"))
    published = await _object(db, source, "p", "agent")
    db.add(Publication(property_id=published.id, title="2-xonali, Chilonzor"))
    hand_status = await _object(db, source, "s", "agent")
    db.add(
        PropertyStatusEvent(
            property_id=hand_status.id,
            from_status="new",
            to_status="active",
            actor_type="agent",
            actor_id=agent.id,
        )
    )
    loose = await _object(db, source, "l", "agent")
    await db.flush()
    loose_id = loose.id
    kept_ids = [p.id for p in (queued, claimed, called, published, hand_status)]

    assert await count_realtor_objects(db) == 1
    result = await purge_realtor_objects(db)
    assert result.properties == 1
    db.expire_all()
    assert await db.get(Property, loose_id) is None
    for kept_id in kept_ids:
        assert await db.get(Property, kept_id) is not None


async def test_a_purge_works_in_batches(db: AsyncSession) -> None:
    source = await _source(db)
    for n in range(3):
        await _object(db, source, f"b{n}", "agent")
    assert (await purge_realtor_objects(db, limit=2)).properties == 2
    assert (await purge_realtor_objects(db, limit=2)).properties == 1
    assert (await purge_realtor_objects(db, limit=2)).properties == 0


async def test_status_history_stays_append_only_outside_the_purge(db: AsyncSession) -> None:
    source = await _source(db)
    prop = await _object(db, source, "h", "owner")
    for statement in (
        "UPDATE property_status_events SET note = 'x' WHERE property_id = :id",
        "DELETE FROM property_status_events WHERE property_id = :id",
    ):
        with pytest.raises(DBAPIError, match="append-only"):
            async with db.begin_nested():
                await db.execute(text(statement), {"id": prop.id})
