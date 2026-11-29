"""Owners only: delete realtor objects.

A realtor object is a property whose probable owner is a realtor — the contact's hand decision,
else its computed classification, is "agent" (`contacts.scoring`). It is deleted whole: its
listings with their photos, contact links and raw payloads, its status history, dedupe reviews
and outreach rows. The contact itself is kept, so the crawl keeps leaving that realtor's next ads
out (`app.ingestion.owners`).

Never touched: an object the team has worked on — in the call queue, claimed, called, published
on the site, or with a status a person set. Those stay whatever their owner turns out to be.

Runs once over the backlog (`app.cli purge-realtors`) and after every crawl run (the worker), in
batches. The append-only guard on `property_status_events` lets these deletes through only
because the transaction sets `realtor.purge = on` (migration 0015).
"""

import uuid
from dataclasses import dataclass
from typing import Any, cast

from sqlalchemy import CursorResult, Select, delete, exists, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.availability.models import PropertyCheck
from app.modules.contacts.models import Contact
from app.modules.listings.models import Listing, RawListing
from app.modules.properties.models import Property, PropertyStatusEvent
from app.modules.site.models import Publication

BATCH = 500


@dataclass
class PurgeResult:
    properties: int = 0
    listings: int = 0


def realtor_objects() -> Select[tuple[uuid.UUID]]:
    """Ids of the realtor objects nobody on the team has worked on."""
    return (
        select(Property.id)
        .join(Contact, Contact.id == Property.probable_owner_contact_id)
        .where(
            func.coalesce(Contact.human_decision, Contact.classification) == "agent",
            Property.queued_at.is_(None),
            Property.assigned_agent_id.is_(None),
            ~exists().where(PropertyCheck.property_id == Property.id),
            ~exists().where(Publication.property_id == Property.id),
            ~exists().where(
                PropertyStatusEvent.property_id == Property.id,
                PropertyStatusEvent.actor_type != "crawler",
            ),
        )
    )


async def count_realtor_objects(session: AsyncSession) -> int:
    return int(
        await session.scalar(select(func.count()).select_from(realtor_objects().subquery())) or 0
    )


def _rows(result: Any) -> int:
    return int(cast(CursorResult[Any], result).rowcount or 0)


async def purge_realtor_objects(session: AsyncSession, *, limit: int = BATCH) -> PurgeResult:
    """Delete up to `limit` realtor objects, whole; the caller commits."""
    ids = list(await session.scalars(realtor_objects().order_by(Property.id).limit(limit)))
    if not ids:
        return PurgeResult()
    # lets this transaction's deletes past the append-only guard on status events (0015)
    await session.execute(text("SELECT set_config('realtor.purge', 'on', true)"))
    raw_ids = list(
        await session.scalars(
            select(Listing.raw_listing_id).where(
                Listing.property_id.in_(ids), Listing.raw_listing_id.is_not(None)
            )
        )
    )
    # listings first (their photos, contact links and dedupe reviews cascade), then the raw
    # payloads they were parsed from, then the objects (status history, reviews, outreach)
    listings = _rows(
        await session.execute(
            delete(Listing)
            .where(Listing.property_id.in_(ids))
            .execution_options(synchronize_session=False)
        )
    )
    if raw_ids:
        await session.execute(
            delete(RawListing)
            .where(RawListing.id.in_(raw_ids))
            .execution_options(synchronize_session=False)
        )
    properties = _rows(
        await session.execute(
            delete(Property)
            .where(Property.id.in_(ids))
            .execution_options(synchronize_session=False)
        )
    )
    return PurgeResult(properties=properties, listings=listings)
