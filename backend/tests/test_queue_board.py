"""The Qayta/Bugun board over every combination of latest check, hold and queue state.

Pins that each member is in exactly one tab, that the Qayta tab holds exactly the cards whose
kind is "retry", and that pages concatenate to the whole board. Expected membership, tab and
order are computed here in plain Python, independently of the SQL, then compared with
`build_queue` / `queue_counts`.
"""

import uuid
from datetime import timedelta
from itertools import cycle, product

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.availability.query import queue_counts
from app.modules.availability.schemas import QueueCountsOut
from app.modules.availability.service import build_queue
from tests.test_availability_service import NOW, add_check, make_agent, make_property

EVERYTHING = 10_000  # more than the matrix holds, so one call returns the whole tab
RETRY = {"no_answer", "call_back"}

# outcomes oldest -> newest; `tie` gives them all the same created_at
CHECKS: dict[str, tuple[list[str], bool]] = {
    "none": ([], False),
    "no_answer": (["no_answer"], False),
    "call_back": (["call_back"], False),
    "free": (["still_available"], False),
    "taken": (["taken"], False),
    "wrong": (["wrong_number"], False),
    "retry_then_free": (["no_answer", "still_available"], False),
    "free_then_retry": (["still_available", "call_back"], False),
    "tie_retry_free": (["no_answer", "still_available"], True),
    "tie_free_retry": (["still_available", "no_answer"], True),
}

# realtors fill the queue by hand: a property is a member exactly when it was queued
QUEUE = {
    "queued_long_ago": {"queued_at": NOW - timedelta(days=3)},
    "queued_now": {"queued_at": NOW},
    "call_back_later": {
        "queued_at": NOW - timedelta(days=1),
        "next_check_at": NOW + timedelta(hours=5),
    },
    # an old listing that the automatic queue would have held: not a member any more
    "never_queued": {"queued_at": None, "first_seen": NOW - timedelta(days=5)},
}

SEGMENTS = cycle(
    [("apartment", "rent"), ("house", "sale"), ("commercial", "rent"), ("apartment", "sale")]
)


async def test_every_member_is_in_exactly_one_tab(db: AsyncSession) -> None:
    me = await make_agent(db, "Me")
    other = await make_agent(db, "Other")
    holds = {
        "free": (None, None),
        "mine": (me.id, NOW + timedelta(hours=2)),
        "theirs": (other.id, NOW + timedelta(hours=2)),
        "mine_expired": (me.id, NOW - timedelta(minutes=1)),
        "theirs_expired": (other.id, NOW - timedelta(minutes=1)),
        "expires_exactly_now": (other.id, NOW),
        "agent_null_expiry": (other.id, None),
        "no_agent_future_expiry": (None, NOW + timedelta(hours=2)),
    }

    members: set[uuid.UUID] = set()
    retry_expected: set[uuid.UUID] = set()
    sort_key: dict[uuid.UUID, tuple] = {}
    segment_of: dict[uuid.UUID, tuple[str, str]] = {}

    for (outcomes, tie), (agent, exp), queue_kw, removed in product(
        CHECKS.values(), holds.values(), QUEUE.values(), (False, True)
    ):
        p = await make_property(
            db,
            assigned_agent_id=agent,
            assignment_expires_at=exp,
            source_removed=removed,
            **queue_kw,
        )
        p.property_type, p.deal_type = next(SEGMENTS)
        await db.flush()
        rows = []
        for n, outcome in enumerate(outcomes):
            at = NOW - timedelta(hours=3) if tie else NOW - timedelta(hours=3 - n)
            rows.append(await add_check(db, p, me, outcome, created_at=at))

        latest = max(rows, key=lambda c: (c.created_at, c.id)).outcome if rows else None
        held = agent is not None and exp is not None and exp > NOW
        if not removed and queue_kw["queued_at"] is not None:
            members.add(p.id)
            mine = held and agent == me.id
            turn = queue_kw.get("next_check_at") or queue_kw["queued_at"]
            sort_key[p.id] = (0 if mine else 1, turn, p.id)
            segment_of[p.id] = (p.property_type, p.deal_type)
            if latest in RETRY and not held:
                retry_expected.add(p.id)

    every = await build_queue(db, me, "all", NOW, limit=EVERYTHING)
    today = await build_queue(db, me, "today", NOW, limit=EVERYTHING)
    retry = await build_queue(db, me, "retry", NOW, limit=EVERYTHING)
    all_ids = [i.property_id for i in every]
    today_ids = {i.property_id for i in today}
    retry_ids = {i.property_id for i in retry}

    # the join multiplies nothing, membership is right
    assert len(all_ids) == len(set(all_ids)), "a row was multiplied by the latest-check join"
    assert set(all_ids) == members
    # exactly one tab each
    assert today_ids.isdisjoint(retry_ids)
    assert today_ids | retry_ids == members
    # the tab is the one the card claims
    assert retry_ids == retry_expected
    for item in every:
        assert (item.state.kind == "retry") == (item.property_id in retry_ids), item
    # full order: own claims, turn (call-back time, else when queued), id
    assert all_ids == sorted(all_ids, key=lambda pid: sort_key[pid])
    # counts agree with what the tabs really hold
    assert await queue_counts(db, NOW) == QueueCountsOut(
        today=len(today_ids), retry=len(retry_ids), all=len(all_ids)
    )

    # paging: pages concatenate to the whole tab, in every segment; counts follow the segment
    combos = [(None, None), ("sale", None), (None, "house"), ("sale", "house"), ("rent", "house")]
    for scope, (deal, ptype) in product(("all", "today", "retry"), combos):
        whole = [
            i.property_id
            for i in await build_queue(
                db, me, scope, NOW, deal=deal, property_type=ptype, limit=EVERYTHING
            )
        ]
        for pid in whole:
            pt, dl = segment_of[pid]
            assert (ptype is None or pt == ptype) and (deal is None or dl == deal)
        paged: list[uuid.UUID] = []
        offset = 0
        while page := await build_queue(
            db, me, scope, NOW, deal=deal, property_type=ptype, limit=7, offset=offset
        ):
            assert len(page) <= 7
            paged += [i.property_id for i in page]
            offset += 7
        assert paged == whole, (scope, deal, ptype)
        counts = await queue_counts(db, NOW, deal=deal, property_type=ptype)
        assert getattr(counts, scope) == len(whole), (scope, deal, ptype)
        assert counts.all == counts.today + counts.retry
