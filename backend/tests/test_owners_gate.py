"""Owners only: a crawled ad from a realtor is left out before it is stored."""

from datetime import timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.owners import realtor_reason
from app.ingestion.pipeline import run_source
from app.modules.contacts.models import Contact
from app.modules.dedupe.config import load_config
from app.modules.listings.models import RawListing, Source
from app.modules.listings.service import SeenWindow
from tests.fakes import NOW, FakeAdapter
from tests.fakes import payload as _payload

CFG = load_config(Path(__file__).resolve().parents[1] / "config" / "dedupe.yaml")
OWNER_TEXT = "Chilonzor 2-xonali 3/9 450$ tel 90 811 24 37"


async def _realtor(db: AsyncSession, kind: str, identifier: str, human: str | None = None) -> None:
    db.add(
        Contact(
            kind=kind,
            identifier=identifier,
            classification="agent",
            agency_score=0.9,
            human_decision=human,
        )
    )
    await db.flush()


async def test_business_accounts_and_commissions_are_realtors(db: AsyncSession) -> None:
    business = _payload("1", OWNER_TEXT, structured={"business_account": True})
    commission = _payload("2", OWNER_TEXT, structured={"attributes": {"commission": True}})
    private = _payload(
        "3", OWNER_TEXT, structured={"business_account": False, "attributes": {"commission": False}}
    )
    assert await realtor_reason(db, business) == "business_account"
    assert await realtor_reason(db, commission) == "commission"
    assert await realtor_reason(db, private) is None


async def test_a_poster_already_known_as_a_realtor_is_one(db: AsyncSession) -> None:
    await _realtor(db, "phone", "+998908112437")
    assert await realtor_reason(db, _payload("1", OWNER_TEXT)) == "known_realtor"  # phone in text
    hinted = _payload("2", "Yunusobod 3-xonali 600$")
    hinted.contact_hints = [("olx_user", "540098704")]
    assert await realtor_reason(db, hinted) is None
    await _realtor(db, "olx_user", "540098704")  # the OLX account turned out to be an agency
    assert await realtor_reason(db, hinted) == "known_realtor"


async def test_someone_marked_an_owner_by_hand_stays_an_owner(db: AsyncSession) -> None:
    await _realtor(db, "phone", "+998908112437", human="owner")
    assert await realtor_reason(db, _payload("1", OWNER_TEXT)) is None


async def test_a_crawl_stores_owner_ads_and_counts_the_realtor_ads_it_skips(
    db: AsyncSession, tmp_path: Path
) -> None:
    source = Source(kind="telegram", name="@t", config={})
    db.add(source)
    await db.flush()
    adapter = FakeAdapter(
        [
            _payload("biz", "Yunusobod 3-xonali 600$", structured={"business_account": True}),
            _payload(
                "fee", "Sergeli 1-xonali 250$", structured={"attributes": {"commission": True}}
            ),
            _payload("own", OWNER_TEXT),
        ],
        SeenWindow(ids={"biz", "fee", "own"}, oldest_posted_at=NOW - timedelta(days=1)),
    )
    run = await run_source(db, adapter, source, cfg=CFG, photo_dir=tmp_path, now=NOW)
    assert (run.found, run.new, run.skipped, run.failed) == (3, 1, 2, 0)
    stored = (
        (await db.execute(select(RawListing.external_id).where(RawListing.source_id == source.id)))
        .scalars()
        .all()
    )
    assert stored == ["own"]
