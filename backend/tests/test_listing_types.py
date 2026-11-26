"""Listing types (spec 2026-10-18-listing-types): every listing and property carries its
segment — apartment/house/commercial × rent/sale — and the type-specific attributes."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.adapters.olx.state import ad_to_payload
from app.ingestion.manual import ingest_url, pick_source
from app.ingestion.parse import ParsedListing, parse_text
from app.ingestion.pipeline import ingest_payload
from app.ingestion.registry import AdapterRegistry
from app.modules.dedupe.blocking import find_candidates
from app.modules.dedupe.config import load_config
from app.modules.listings.models import Listing, RawListing, Source
from app.modules.listings.service import persist_parsed, upsert_raw
from app.modules.properties.models import Property
from app.modules.properties.service import create_from_listing, recompute
from tests.fakes import FakeAdapter, UrlFake, payload

NOW = datetime(2026, 10, 18, 12, 0, tzinfo=UTC)
CFG = load_config(Path(__file__).resolve().parents[1] / "config" / "dedupe.yaml")


async def _source(
    db: AsyncSession, name: str = "olx-types", created: datetime = NOW, **config: Any
) -> Source:
    source = Source(kind="olx", name=name, config=dict(config), state={}, created_at=created)
    db.add(source)
    await db.flush()
    return source


async def _raw(db: AsyncSession, source: Source, ext: str) -> RawListing:
    raw = RawListing(
        source_id=source.id, external_id=ext, url=None, payload={}, content_hash=ext, fetched_at=NOW
    )
    db.add(raw)
    await db.flush()
    return raw


async def test_a_property_defaults_to_a_rent_apartment(db: AsyncSession) -> None:
    prop = Property(status="new", first_seen_at=NOW, last_seen_at=NOW)
    db.add(prop)
    await db.flush()
    await db.refresh(prop)
    assert (prop.property_type, prop.deal_type, prop.subtypes) == ("apartment", "rent", [])
    assert prop.land_area_sotix is None and prop.market is None


def test_parse_text_threads_the_segment_from_structured_fields() -> None:
    parsed = parse_text(
        "T",
        structured={
            "title": "T",
            "property_type": "house",
            "deal_type": "sale",
            "land_area_sotix": 6.0,
            "subtypes": ["cottage"],
        },
    )
    assert (parsed.property_type, parsed.deal_type) == ("house", "sale")
    assert parsed.land_area_sotix == 6.0 and parsed.subtypes == ["cottage"]
    assert parsed.market is None
    # not said -> None, so the pipeline can still take the source's segment
    assert parse_text("T").property_type is None and parse_text("T").deal_type is None


async def test_persist_writes_the_segment_and_falls_back_to_a_rent_apartment(
    db: AsyncSession,
) -> None:
    source = await _source(db)
    house = await persist_parsed(
        db,
        await _raw(db, source, "h"),
        ParsedListing(
            title="T",
            description="",
            property_type="house",
            deal_type="sale",
            land_area_sotix=6.0,
            subtypes=["house"],
        ),
        posted_at=None,
        now=NOW,
        usd_rate=None,
    )
    plain = await persist_parsed(
        db,
        await _raw(db, source, "p"),
        ParsedListing(title="T", description=""),
        posted_at=None,
        now=NOW,
        usd_rate=None,
    )
    await db.refresh(house)
    await db.refresh(plain)
    assert (house.property_type, house.deal_type, house.subtypes) == ("house", "sale", ["house"])
    assert house.land_area_sotix == pytest.approx(6.0)
    assert (plain.property_type, plain.deal_type, plain.subtypes) == ("apartment", "rent", [])


async def test_recompute_rolls_the_segment_up_to_the_property(db: AsyncSession) -> None:
    source = await _source(db)
    listing = await persist_parsed(
        db,
        await _raw(db, source, "c"),
        ParsedListing(
            title="T",
            description="",
            property_type="commercial",
            deal_type="rent",
            subtypes=["office", "shop"],
        ),
        posted_at=None,
        now=NOW,
        usd_rate=None,
    )
    prop = Property(status="new", first_seen_at=NOW, last_seen_at=NOW)
    db.add(prop)
    await db.flush()
    listing.property_id = prop.id
    await db.flush()
    await recompute(db, prop)
    await db.refresh(prop)
    assert (prop.property_type, prop.deal_type) == ("commercial", "rent")
    assert prop.subtypes == ["office", "shop"]


async def test_a_payload_without_a_segment_takes_its_sources(
    db: AsyncSession, tmp_path: Path
) -> None:
    houses = await _source(db, "tg-houses", property_type="house", deal_type="sale")
    result = await ingest_payload(
        db,
        houses,
        payload("1", "Hovli sotiladi"),
        adapter=FakeAdapter([], None),
        cfg=CFG,
        photo_dir=tmp_path,
        now=NOW,
    )
    assert (result.listing.property_type, result.listing.deal_type) == ("house", "sale")
    assert (result.property.property_type, result.property.deal_type) == ("house", "sale")
    plain = await ingest_payload(
        db,
        await _source(db, "olx-plain", created=NOW - timedelta(hours=1)),
        payload("2", "Kvartira"),
        adapter=FakeAdapter([], None),
        cfg=CFG,
        photo_dir=tmp_path,
        now=NOW,
    )
    assert (plain.property.property_type, plain.property.deal_type) == ("apartment", "rent")


# --- OLX parser ---------------------------------------------------------------------------


def _ad(category: int | None, *params: tuple[str, str]) -> dict[str, Any]:
    ad: dict[str, Any] = {
        "id": 7,
        "title": "T",
        "url": "https://www.olx.uz/d/obyavlenie/t-ID7.html",
        "photos": [],
        "createdTime": "2026-10-18T10:00:00+05:00",
        "params": [{"key": k, "value": v} for k, v in params],
    }
    if category is not None:
        ad["category"] = {"id": category, "type": "real_estate"}
    return ad


def _structured(ad: dict[str, Any]) -> dict[str, Any]:
    return ad_to_payload(ad, []).structured


@pytest.mark.parametrize(
    ("category", "segment"),
    [
        (1147, ("apartment", "rent")),
        (13, ("apartment", "sale")),
        (330, ("house", "rent")),
        (18, ("house", "sale")),
        (11, ("commercial", "rent")),
        (14, ("commercial", "sale")),
    ],
)
def test_the_olx_category_gives_the_segment(category: int, segment: tuple[str, str]) -> None:
    s = _structured(_ad(category))
    assert (s["property_type"], s["deal_type"]) == segment


def test_an_untracked_or_missing_category_leaves_the_segment_unset() -> None:
    for ad in (_ad(1566), _ad(None)):  # 1566: daily rent, not tracked
        s = _structured(ad)
        assert "property_type" not in s and "deal_type" not in s


def test_house_facts() -> None:
    s = _structured(
        _ad(
            18,
            ("number_of_rooms", "6"),
            ("total_area", "180 м²"),
            ("plot", "6"),
            ("total_floors", "2"),
            ("private_house_type", "Коттедж"),
            ("house_type", "Кирпичный"),
            ("house_repairs", "Средний ремонт"),
            ("furnished_house", "Да"),
        )
    )
    assert s["subtypes"] == ["cottage"] and s["land_area_sotix"] == 6.0
    assert (s["rooms"], s["area_sqm"], s["total_floors"]) == (6, 180.0, 2)
    assert (s["building_type"], s["renovation"], s["is_furnished"]) == ("brick", "average", True)


@pytest.mark.parametrize(
    ("plot", "sotix"),
    [("6", 6.0), ("12.57", 12.57), ("450", 4.5), ("628", 6.28), ("0", None), ("", None)],
)
def test_a_plot_above_100_is_square_metres(plot: str, sotix: float | None) -> None:
    assert _structured(_ad(18, ("plot", plot))).get("land_area_sotix") == sotix


@pytest.mark.parametrize(
    ("area", "sqm"), [("1 000 м²", 1000.0), ("1\xa0500 м²", 1500.0), ("12.5 м²", 12.5)]
)
def test_thousands_in_an_area_are_not_cut_off(area: str, sqm: float) -> None:
    assert _structured(_ad(18, ("total_area", area)))["area_sqm"] == sqm


def test_a_grouped_plot_is_still_square_metres() -> None:
    assert _structured(_ad(18, ("plot", "1 200")))["land_area_sotix"] == 12.0


def test_part_of_a_house_is_not_read_as_a_house() -> None:
    assert _structured(_ad(330, ("private_house_type", "Часть дома")))["subtypes"] == ["part"]


def test_commercial_premise_kinds_keep_every_ticked_kind_in_order() -> None:
    s = _structured(
        _ad(
            11,
            ("premise_type", "Магазины/бутики, Салоны, Рестораны/кафе/бары, Офисы, Склады"),
            ("total_area", "47 м²"),
            ("floor", "1"),
        )
    )
    assert s["subtypes"] == ["shop", "salon", "restaurant", "office", "warehouse"]
    assert (s["area_sqm"], s["floor"]) == (47.0, 1)


@pytest.mark.parametrize(
    ("value", "code"),
    [
        ("Отдельно стоящие здания", "building"),
        ("Часть здания", "building_part"),
        ("Помещения свободного назначения", "free_purpose"),
        ("Помещения промышленного назначения", "industrial"),
        ("МАФ (малая архитектурная форма)", "maf"),
        ("Базы отдыха", "recreation"),
        ("Другое", "other"),
    ],
)
def test_premise_vocabulary(value: str, code: str) -> None:
    assert _structured(_ad(14, ("premise_type", value)))["subtypes"] == [code]


def test_apartment_sale_market() -> None:
    new = _structured(_ad(13, ("type_of_market", "Новостройки")))
    resale = _structured(_ad(13, ("type_of_market", "Вторичный рынок")))
    assert (new["market"], resale["market"]) == ("new_building", "secondary")


def test_avtorskiy_proekt_is_a_designer_renovation() -> None:
    assert _structured(_ad(1147, ("repairs", "Авторский проект")))["renovation"] == "designer"


# --- dedupe and pasted links --------------------------------------------------------------

SAME_FLAT = "Chilonzor, Qatortol, 2-xonali, 3/9 qavat, 54 m², 450$. Tel 90 811 24 37"


async def _segment_listing(
    db: AsyncSession, source: Source, ext: str, property_type: str, deal_type: str
) -> Listing:
    raw, _ = await upsert_raw(db, source.id, ext, None, {"text": ext}, NOW)
    parsed = parse_text(SAME_FLAT)
    parsed.property_type, parsed.deal_type = property_type, deal_type
    return await persist_parsed(db, raw, parsed, posted_at=NOW, now=NOW, usd_rate=None)


async def test_dedupe_never_proposes_a_property_of_another_segment(db: AsyncSession) -> None:
    source = await _source(db)
    rent = await create_from_listing(
        db, await _segment_listing(db, source, "a", "apartment", "rent"), NOW
    )
    same = await _segment_listing(db, source, "b", "apartment", "rent")
    assert [p.id for p in await find_candidates(db, same)] == [rent.id]
    for ext, property_type, deal_type in (("c", "apartment", "sale"), ("d", "house", "rent")):
        other = await _segment_listing(db, source, ext, property_type, deal_type)
        assert await find_candidates(db, other) == []


async def test_a_pasted_ad_goes_to_the_source_that_crawls_its_segment(
    db: AsyncSession, tmp_path: Path
) -> None:
    rent = await _source(db, "olx-rent-t", created=NOW - timedelta(hours=2))
    houses = await _source(db, "olx-house-sale-t", property_type="house", deal_type="sale")
    assert await pick_source(db, "olx") == rent  # no segment said -> the rent-apartment source
    assert await pick_source(db, "olx", "house", "sale") == houses
    assert await pick_source(db, "olx", "commercial", "rent") == rent  # nobody crawls it -> oldest
    ad = payload(
        "65000002",
        "Hovli sotiladi",
        structured={"title": "Hovli", "property_type": "house", "deal_type": "sale"},
    )
    registry = AdapterRegistry({"olx": UrlFake("olx", ad)})  # type: ignore[dict-item]
    result = await ingest_url(
        db,
        "https://www.olx.uz/d/obyavlenie/hovli-ID2.html",
        registry,
        cfg=CFG,
        photo_dir=tmp_path,
        now=NOW,
    )
    assert result.listing.raw.source_id == houses.id
    assert result.property.property_type == "house"
