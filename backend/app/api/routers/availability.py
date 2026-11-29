"""Agent queue + call-log endpoints (the Queue and Call screens).

`now` is the wall clock at request time; the service layer takes it as a parameter so tests
can freeze it. Mutations commit in the router, matching `properties.set_property_status`.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import CurrentUser, SessionDep
from app.api.problems import PROBLEM_422, problem_response
from app.modules.availability.query import QUEUE_PAGE_SIZE, queue_counts
from app.modules.availability.schemas import (
    CallLogIn,
    CheckOut,
    QueueAddIn,
    QueueAddOut,
    QueueItemOut,
    QueuePageOut,
    QueueScope,
)
from app.modules.availability.service import (
    build_queue,
    dequeue,
    enqueue,
    log_check,
    release,
    take,
)
from app.modules.listings.schemas import DealType, PropertyType

router = APIRouter(tags=["queue"])

_LOCKED = problem_response("another agent holds this property")
_UNKNOWN_PROPERTY = problem_response("unknown property")


@router.get("/queue", response_model=QueuePageOut, responses=PROBLEM_422)
async def get_queue(
    session: SessionDep,
    user: CurrentUser,
    scope: QueueScope = "all",
    deal: Annotated[DealType | None, Query()] = None,
    property_type: Annotated[PropertyType | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = QUEUE_PAGE_SIZE,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> QueuePageOut:
    now = datetime.now(UTC)
    items = await build_queue(
        session,
        user,
        scope,
        now,
        deal=deal,
        property_type=property_type,
        limit=limit,
        offset=offset,
    )
    counts = await queue_counts(session, now, deal=deal, property_type=property_type)
    return QueuePageOut(items=items, counts=counts)


@router.post("/queue/items", response_model=QueueAddOut, responses=PROBLEM_422)
async def add_to_queue(body: QueueAddIn, session: SessionDep, user: CurrentUser) -> QueueAddOut:
    """Put properties in the team's call queue (by hand: nothing enters it on its own). Ones
    already queued keep their place; unknown ids and properties gone from their source are
    skipped."""
    added = await enqueue(session, body.property_ids, user, datetime.now(UTC))
    await session.commit()
    return QueueAddOut(added=added)


@router.delete(
    "/queue/items/{property_id}",
    status_code=204,
    response_class=Response,
    responses={404: _UNKNOWN_PROPERTY, **PROBLEM_422},
)
async def remove_from_queue(
    property_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> Response:
    """Take a property out of the queue, dropping whatever claim was on it."""
    await dequeue(session, property_id)
    await session.commit()
    return Response(status_code=204)


@router.post(
    "/queue/{property_id}/take",
    response_model=QueueItemOut,
    responses={404: _UNKNOWN_PROPERTY, 409: _LOCKED, **PROBLEM_422},
)
async def take_queue_item(
    property_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> QueueItemOut:
    item = await take(session, property_id, user, datetime.now(UTC))
    await session.commit()
    return item


@router.post(
    "/queue/{property_id}/release",
    status_code=204,
    responses={404: _UNKNOWN_PROPERTY, **PROBLEM_422},
)
async def release_queue_item(
    property_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> Response:
    await release(session, property_id, user)
    await session.commit()
    return Response(status_code=204)


@router.post(
    "/properties/{property_id}/call-log",
    response_model=CheckOut,
    responses={404: _UNKNOWN_PROPERTY, **PROBLEM_422},
)
async def create_call_log(
    property_id: uuid.UUID, body: CallLogIn, session: SessionDep, user: CurrentUser
) -> CheckOut:
    out = await log_check(session, property_id, user, body, datetime.now(UTC))
    await session.commit()
    return out
