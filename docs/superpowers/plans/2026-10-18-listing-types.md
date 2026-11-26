# Listing Types (rent/sale × apartment/house/commercial) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track six segments — apartment/house/commercial × rent/sale from OLX Tashkent — through crawl, dedupe, API, list/map, property page, queue, call log and duplicates, with type-specific facts and filters.

**Architecture:** Every listing and property gets five columns (`property_type`, `deal_type`, `land_area_sotix`, `subtypes`, `market`). The OLX parser fills them from the ad's category and params; a payload that does not say its segment takes its source's config, else apartment/rent (which is also what every existing row is). Dedupe never crosses segments. The API filters by them and returns per-type counts inside the list response; the web keeps the segment in the URL like every filter and renders one shared facts formatter everywhere.

**Tech Stack:** Backend FastAPI + SQLAlchemy 2 (async) + Alembic + PostgreSQL 16, pytest; web React 19 + TS, FSD, Effector + atomic-router, shadcn/radix, Tailwind v4, i18next (uz/ru), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-10-18-listing-types-design.md` · **Mockup:** https://claude.ai/artifact/2Mig3Q6rsUTwvLFkb5p7RE

## Global Constraints

- Codes: `property_type` ∈ `apartment` · `house` · `commercial`; `deal_type` ∈ `rent` · `sale`. A missing value means apartment / rent.
- OLX category ids: 1147 apartment/rent · 13 apartment/sale · 330 house/rent · 18 house/sale · 11 commercial/rent · 14 commercial/sale. Any other category leaves the segment unset.
- House `subtypes`: `house` · `cottage` · `part` · `dacha` · `townhouse`. Commercial `subtypes`: `office` · `shop` · `salon` · `restaurant` · `warehouse` · `building` · `building_part` · `free_purpose` · `industrial` · `maf` · `recreation` · `other`. `market`: `new_building` · `secondary` (unmatched → `other`).
- Land is stored in sotix; an OLX `plot` value above 100 is m² and is divided by 100.
- Status labels depend on the deal — rent: Yangi/Faol/Nofaol (ru Новый/Свободен/Сдан); sale: Yangi/Sotuvda/Sotilgan (ru Новый/В продаже/Продан).
- Dedupe candidates must share `property_type` and `deal_type`.
- The queue is filtered and paged by the server (`limit` 1–100, default 50): never load every member at once.
- "/ oy" only for rent; sale shows `$…/m²` for apartments and commercial when area is known.
- Every user-visible string goes through i18next with **both** `web/src/shared/i18n/uz.json` and `ru.json` (`pnpm i18n:check` enforces parity). FSD layering (`pnpm lint:fsd` keeps its current warnings, no new errors). No workarounds.
- Backend gates (`make` is not installed here, and the test Postgres already listens on 5433 — do not run `make up` or `docker compose up`), from `backend/`: `.venv/bin/ruff check .`, `.venv/bin/ruff format --check <the files you touched>` (three older files are unformatted; leave them), `.venv/bin/mypy app`, `.venv/bin/pytest -q`. After any API schema change: `cd backend && .venv/bin/python -m app.api openapi > openapi.json`, then `cd web && pnpm api:generate`.
- Web gate: `cd web && pnpm check`.
- Outreach stays gated off; do not touch `app/modules/outreach`.
- Work on branch `listing-types`. **No commits:** the user has not asked for any, so skip every task's Commit step and do not run `git add`, `git commit` or `git stash` — the controller stages each reviewed task as its checkpoint. Nothing is committed, pushed or merged without the user's explicit OK (Task 12).

---

### Task 1: Segment columns, parser pass-through and the source fallback

**Files:**
- Create: `backend/alembic/versions/0010_listing_types.py`
- Modify: `backend/app/modules/listings/schemas.py` (after `SourceKind`)
- Modify: `backend/app/modules/listings/models.py` (`Listing`, after `attributes`)
- Modify: `backend/app/modules/properties/models.py` (`Property` columns + index)
- Modify: `backend/app/ingestion/parse/__init__.py` (`ParsedListing`, `parse_text`)
- Modify: `backend/app/modules/listings/service.py` (`persist_parsed`)
- Modify: `backend/app/modules/properties/service.py` (`recompute`)
- Modify: `backend/app/ingestion/pipeline.py` (`process_raw`)
- Test: `backend/tests/test_listing_types.py` (create)

**Interfaces:**
- Produces: `PropertyType = Literal["apartment", "house", "commercial"]`, `DealType = Literal["rent", "sale"]`, `PROPERTY_TYPES`, `DEAL_TYPES` in `app.modules.listings.schemas`; columns `property_type: str` (default `"apartment"`), `deal_type: str` (default `"rent"`), `land_area_sotix: float | None`, `subtypes: list[str]` (default `[]`), `market: str | None` on both `Listing` and `Property`; `ParsedListing` fields of the same names (`property_type`/`deal_type` default `None` = "not said"); structured payload keys of the same names are threaded by `parse_text`.

- [ ] **Step 1: Write the failing tests** — create `backend/tests/test_listing_types.py`

```python
"""Listing types (spec 2026-10-18-listing-types): every listing and property carries its
segment — apartment/house/commercial × rent/sale — and the type-specific attributes."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.parse import ParsedListing, parse_text
from app.ingestion.pipeline import ingest_payload
from app.modules.dedupe.config import load_config
from app.modules.listings.models import RawListing, Source
from app.modules.listings.service import persist_parsed
from app.modules.properties.models import Property
from app.modules.properties.service import recompute
from tests.fakes import FakeAdapter, payload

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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py -q`
Expected: FAIL — `AttributeError: ... has no attribute 'property_type'` / `TypeError: 'property_type' is an invalid keyword argument`.

- [ ] **Step 3: Add the vocabulary** — in `backend/app/modules/listings/schemas.py`, directly under the `SourceStatus = ...` line:

```python
# The six segments the app tracks (spec 2026-10-18-listing-types): what kind of property, and
# whether it is offered for rent or for sale.
PropertyType = Literal["apartment", "house", "commercial"]
DealType = Literal["rent", "sale"]
PROPERTY_TYPES: tuple[PropertyType, ...] = ("apartment", "house", "commercial")
DEAL_TYPES: tuple[DealType, ...] = ("rent", "sale")
```

- [ ] **Step 4: Write the migration** — create `backend/alembic/versions/0010_listing_types.py`

```python
"""listings + properties: property_type, deal_type, land_area_sotix, subtypes, market

The app now tracks six segments — apartment/house/commercial × rent/sale (OLX categories
1147/13/330/18/11/14) — instead of long-term apartment rentals only. Every row that exists
today is a rent apartment, so the server defaults are also the correct backfill.

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-18
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

TABLES = ("listings", "properties")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(
            table,
            sa.Column(
                "property_type", sa.String(16), nullable=False, server_default="apartment"
            ),
        )
        op.add_column(
            table, sa.Column("deal_type", sa.String(8), nullable=False, server_default="rent")
        )
        op.add_column(table, sa.Column("land_area_sotix", sa.Float(), nullable=True))
        op.add_column(
            table,
            sa.Column(
                "subtypes",
                postgresql.ARRAY(sa.String(24)),
                nullable=False,
                server_default=sa.text("'{}'"),
            ),
        )
        op.add_column(table, sa.Column("market", sa.String(16), nullable=True))
    op.create_index(
        "ix_properties_deal_type_property_type", "properties", ["deal_type", "property_type"]
    )


def downgrade() -> None:
    op.drop_index("ix_properties_deal_type_property_type", table_name="properties")
    for table in TABLES:
        for column in ("market", "subtypes", "land_area_sotix", "deal_type", "property_type"):
            op.drop_column(table, column)
```

- [ ] **Step 5: Add the model columns**

In `backend/app/modules/listings/models.py`, change the dialect import to `from sqlalchemy.dialects.postgresql import ARRAY, JSONB` and add to `Listing`, right after the `attributes` column:

```python
    # The segment (spec 2026-10-18-listing-types) and its type-specific facts.
    property_type: Mapped[str] = mapped_column(
        String(16), nullable=False, default="apartment", server_default="apartment"
    )  # apartment | house | commercial
    deal_type: Mapped[str] = mapped_column(
        String(8), nullable=False, default="rent", server_default="rent"
    )  # rent | sale
    land_area_sotix: Mapped[float | None] = mapped_column(Float)  # a house's plot, in sotix
    # a house's kind (house | cottage | part | dacha | townhouse) or a commercial ad's premise
    # kinds (OLX lets sellers tick several)
    subtypes: Mapped[list[str]] = mapped_column(
        ARRAY(String(24)), nullable=False, default=list, server_default=text("'{}'")
    )
    market: Mapped[str | None] = mapped_column(String(16))  # apartment sale: new_building | secondary
```

In `backend/app/modules/properties/models.py`, change the dialect import to `from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR, UUID`, replace `__table_args__` with

```python
    __table_args__ = (
        Index("ix_properties_search", "search_vector", postgresql_using="gin"),
        Index("ix_properties_deal_type_property_type", "deal_type", "property_type"),
    )
```

and add to `Property`, right after `year_built`:

```python
    # The segment, rolled up from the listings (which always share it — dedupe never crosses
    # segments), and its type-specific facts.
    property_type: Mapped[str] = mapped_column(
        String(16), nullable=False, default="apartment", server_default="apartment"
    )
    deal_type: Mapped[str] = mapped_column(
        String(8), nullable=False, default="rent", server_default="rent"
    )
    land_area_sotix: Mapped[float | None] = mapped_column(Float)
    subtypes: Mapped[list[str]] = mapped_column(
        ARRAY(String(24)), nullable=False, default=list, server_default=text("'{}'")
    )
    market: Mapped[str | None] = mapped_column(String(16))
```

- [ ] **Step 6: Thread the fields through parsing, persisting and recompute**

In `backend/app/ingestion/parse/__init__.py`, add to `ParsedListing` after `attributes`:

```python
    # None = the payload did not say; the pipeline then takes the source's (process_raw) and
    # persist_parsed falls back to a rent apartment
    property_type: str | None = None
    deal_type: str | None = None
    land_area_sotix: float | None = None
    subtypes: list[str] = []
    market: str | None = None
```

and in `parse_text`, add to the `ParsedListing(...)` call after `attributes=s.get("attributes") or {},`:

```python
        property_type=s.get("property_type"),
        deal_type=s.get("deal_type"),
        land_area_sotix=s.get("land_area_sotix"),
        subtypes=s.get("subtypes") or [],
        market=s.get("market"),
```

In `backend/app/modules/listings/service.py` `persist_parsed`, after `listing.attributes = parsed.attributes`:

```python
    listing.property_type = parsed.property_type or "apartment"
    listing.deal_type = parsed.deal_type or "rent"
    listing.land_area_sotix = parsed.land_area_sotix
    listing.subtypes = list(parsed.subtypes)
    listing.market = parsed.market
```

In `backend/app/modules/properties/service.py` `recompute`, after `prop.year_built = best.year_built`:

```python
    # a property's listings always share one segment (dedupe never crosses it)
    prop.property_type, prop.deal_type = best.property_type, best.deal_type
    prop.land_area_sotix = best.land_area_sotix
    prop.subtypes = list(best.subtypes)
    prop.market = best.market
```

In `backend/app/ingestion/pipeline.py` `process_raw`, right after the `parsed = parse_text(...)` statement:

```python
    # A payload that does not say its segment (Telegram, a pasted ad outside the six OLX
    # categories) takes its source's; persist_parsed falls back to a rent apartment after that.
    parsed.property_type = parsed.property_type or source.config.get("property_type")
    parsed.deal_type = parsed.deal_type or source.config.get("deal_type")
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py -q`
Expected: 5 passed.

- [ ] **Step 8: Run the backend gates**

Run the backend gates (Global Constraints).
Expected: all green (the suite was 475 passed before this plan). If `ruff format --check` complains about a file you touched, run `.venv/bin/ruff format <that file>` and re-run.

- [ ] **Step 9: Commit**

```bash
git add backend/alembic/versions/0010_listing_types.py backend/app/modules/listings/schemas.py backend/app/modules/listings/models.py backend/app/modules/properties/models.py backend/app/ingestion/parse/__init__.py backend/app/modules/listings/service.py backend/app/modules/properties/service.py backend/app/ingestion/pipeline.py backend/tests/test_listing_types.py
git commit -m "feat(listings): give every listing and property a segment (type × deal)"
```

---

### Task 2: OLX parser — category, house and commercial facts, land, market

**Files:**
- Modify: `backend/app/ingestion/adapters/olx/state.py`
- Test: `backend/tests/test_listing_types.py` (append)

**Interfaces:**
- Consumes: Task 1's structured keys (`property_type`, `deal_type`, `land_area_sotix`, `subtypes`, `market`) — `ad_to_payload(ad, phones).structured` now carries them for OLX ads.
- Produces: `CATEGORY_SEGMENTS: dict[int, tuple[str, str]]`, `HOUSE_KINDS`, `PREMISE_KINDS`, `MARKETS` vocabularies in `app.ingestion.adapters.olx.state`.

- [ ] **Step 1: Write the failing tests** — append to `backend/tests/test_listing_types.py` (add `from app.ingestion.adapters.olx.state import ad_to_payload` to the imports)

```python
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py -q -k "olx or house or plot or premise or market or avtorskiy or category"`
Expected: FAIL — `KeyError: 'property_type'` / `KeyError: 'subtypes'`.

- [ ] **Step 3: Implement the parser additions** — in `backend/app/ingestion/adapters/olx/state.py`:

Add `"avtorsk"` to the designer aliases: `"designer": ["dizayn", "avtorsk"],` (OLX's "Авторский проект", the most common renovation value).

Below `BATHROOM_TYPES`, add:

```python
# OLX's own category tree (ids from olx.uz/nedvizhimost/) → the app's segment
CATEGORY_SEGMENTS: dict[int, tuple[str, str]] = {
    1147: ("apartment", "rent"),  # kvartiry/arenda-dolgosrochnaya
    13: ("apartment", "sale"),  # kvartiry/prodazha
    330: ("house", "rent"),  # doma/arenda-dolgosrochnaya
    18: ("house", "sale"),  # doma/prodazha
    11: ("commercial", "rent"),  # kommercheskie-pomeshcheniya/arenda
    14: ("commercial", "sale"),  # kommercheskie-pomeshcheniya/prodazha
}
# private_house_type; "Часть дома" comes first or it would match "dom"
HOUSE_KINDS = {
    "part": ["chast"],
    "cottage": ["kottedj", "kottej"],
    "dacha": ["dacha"],
    "townhouse": ["taunxaus"],
    "house": ["dom", "hovli"],
}
# premise_type, matched one comma-separated item at a time
PREMISE_KINDS = {
    "office": ["ofis"],
    "shop": ["magazin", "butik"],
    "salon": ["salon"],
    "restaurant": ["restoran", "kafe", "bar"],
    "warehouse": ["sklad"],
    "building": ["otdelno"],
    "building_part": ["chast"],
    "free_purpose": ["svobodnogo"],
    "industrial": ["promishlen"],
    "maf": ["maf"],
    "recreation": ["otdix"],
}
MARKETS = {"new_building": ["novostro"], "secondary": ["vtorich"]}
# 1 sotix = 100 m². OLX asks for sotix but sellers also type square metres, and no Tashkent
# house plot is over a hectare, so anything above 100 is read as m².
SOTIX_MAX = 100
```

Directly below the `_NUMBER = ...` line, add:

```python
_THOUSANDS_GAP = re.compile(r"(?<=\d)\s(?=\d{3}(?!\d))")  # OLX groups them: "1 000 м²"
```

Below `_year`, add:

```python
def _number_in(value: Any) -> str | None:
    """The first number in an OLX value, its thousands gap closed ("1 000 м²" → "1000")."""
    m = _NUMBER.search(_THOUSANDS_GAP.sub("", str(value or "")))
    return None if m is None else m.group(0).replace(",", ".")


def _land_sotix(value: Any) -> float | None:
    text = _number_in(value)
    if text is None or float(text) <= 0:
        return None
    n = float(text)
    return round(n / 100 if n > SOTIX_MAX else n, 2)


def _premise_kinds(value: Any) -> list[str]:
    """Every kind a commercial ad ticks ("Офисы, Склады, ..."), deduplicated, in order."""
    parts = value if isinstance(value, list) else str(value or "").split(",")
    kinds: list[str] = []
    for part in parts:
        code = _match_code(PREMISE_KINDS, part)
        if code is not None and code not in kinds:
            kinds.append(code)
    return kinds


def _segment(ad: dict[str, Any]) -> tuple[str, str] | None:
    category = (ad.get("category") or {}).get("id")
    try:
        return CATEGORY_SEGMENTS.get(int(category)) if category is not None else None
    except (TypeError, ValueError):
        return None
```

In `_attributes`, replace the `top = {...}` dict and add the subtypes right after it:

```python
    top: dict[str, Any] = {
        "building_type": _match_code(BUILDING_TYPES, p.get("house_type")),
        # houses carry the same facts under keys of their own
        "is_furnished": _yesno(p.get("furnished") or p.get("furnished_house")),
        "renovation": _match_code(RENOVATIONS, p.get("repairs") or p.get("house_repairs")),
        "year_built": _year(p.get("year_of_construction_rent")),
        "land_area_sotix": _land_sotix(p.get("plot")),
        "market": _match_code(MARKETS, p.get("type_of_market")),
    }
    house_kind = _match_code(HOUSE_KINDS, p.get("private_house_type"))
    subtypes = [house_kind] if house_kind else _premise_kinds(p.get("premise_type"))
    if subtypes:
        top["subtypes"] = subtypes
```

(the function's final `return {k: v for k, v in top.items() if v is not None}, bag` stays as is).

In `_params`, read the number through the same helper (a big house's area is written "1 000 м²"; `_NUMBER` alone stops at the "1"):

```python
def _params(ad: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for param in ad.get("params") or []:
        target = PARAM_KEYS.get(str(param.get("key")))
        if target is None:
            continue
        text = _number_in(param.get("value"))
        if text is None:
            continue
        out[target] = float(text) if target == "area_sqm" else int(float(text))
    return out
```

In `ad_to_payload`, after `structured.update(top_attrs)`:

```python
    segment = _segment(ad)
    if segment is not None:
        structured["property_type"], structured["deal_type"] = segment
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py tests/test_rich_attributes.py tests/test_olx_adapter.py -q`
Expected: all pass. If an existing test expected `"renovation": "other"` for "Авторский проект" (`grep -rn "Авторский" backend/tests`), update it to `"designer"` — that is the intended fix.

- [ ] **Step 5: Gates and commit**

Run the backend gates (Global Constraints) — expected green.

```bash
git add backend/app/ingestion/adapters/olx/state.py backend/tests/test_listing_types.py
git commit -m "feat(olx): parse the segment, house and commercial facts, land and market"
```

---

### Task 3: Dedupe within a segment, pasted links to the right source, CLI segment options

**Files:**
- Modify: `backend/app/modules/dedupe/blocking.py` (`find_candidates`)
- Modify: `backend/app/ingestion/manual.py` (`pick_source`, `ingest_url`, `ManualListingForm`)
- Modify: `backend/app/cli.py` (`add-source`)
- Test: `backend/tests/test_listing_types.py` (append), `backend/tests/test_cli.py` (append)

**Interfaces:**
- Consumes: Task 1 columns; Task 2 structured keys on OLX payloads.
- Produces: `pick_source(session, kind, property_type=None, deal_type=None) -> Source | None`; CLI `add-source ... --property-type {apartment|house|commercial} --deal-type {rent|sale}` storing `config["property_type"]`/`config["deal_type"]`.

- [ ] **Step 1: Write the failing tests** — append to `backend/tests/test_listing_types.py` (add imports `from app.ingestion.manual import ingest_url, pick_source`, `from app.ingestion.registry import AdapterRegistry`, `from app.modules.dedupe.blocking import find_candidates`, `from app.modules.listings.models import Listing`, `from app.modules.listings.service import upsert_raw`, `from app.modules.properties.service import create_from_listing`, and extend `from tests.fakes import FakeAdapter, UrlFake, payload`)

```python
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
```

Append to `backend/tests/test_cli.py`: add `CLI_TEST_OLX_SEGMENT_SOURCE = "olx-cli-house-sale"` next to the other constants, add it to `CLI_TEST_SOURCE_NAMES`, add `from typing import Any` and `from sqlalchemy import select` to the imports, then:

```python
def test_add_source_records_the_segment_it_crawls(cli_env: None) -> None:
    from app.cli import app
    from app.core.db import make_engine

    url = "https://www.olx.uz/nedvizhimost/doma/prodazha/tashkent/"
    result = runner.invoke(
        app,
        [
            "add-source",
            "olx",
            url,
            "--name",
            CLI_TEST_OLX_SEGMENT_SOURCE,
            "--property-type",
            "house",
            "--deal-type",
            "sale",
        ],
    )
    assert result.exit_code == 0, result.output

    async def stored_config() -> dict[str, Any]:
        engine = make_engine(get_settings().database_url)
        try:
            async with AsyncSession(engine) as session:
                stmt = select(Source.config).where(Source.name == CLI_TEST_OLX_SEGMENT_SOURCE)
                return dict((await session.execute(stmt)).scalar_one())
        finally:
            await engine.dispose()

    assert asyncio.run(stored_config()) == {
        "url": url,
        "property_type": "house",
        "deal_type": "sale",
    }
    bad = runner.invoke(
        app, ["add-source", "olx", url, "--name", "olx-cli-bad", "--property-type", "villa"]
    )
    assert bad.exit_code != 0
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py tests/test_cli.py -q -k "segment or pasted"`
Expected: FAIL — the cross-segment listing is still a candidate; `pick_source()` takes 2 positional arguments; `No such option: --property-type`.

- [ ] **Step 3: Restrict dedupe candidates** — in `backend/app/modules/dedupe/blocking.py`, replace the `.where(...)` of the final `stmt`:

```python
        .where(
            or_(*conditions),
            Listing.id != listing.id,
            Listing.property_id.is_not(None),
            # never across segments: the same flat for rent and for sale stays two properties,
            # and an agency's shared phone must not pull its offices into an apartment's review
            Property.property_type == listing.property_type,
            Property.deal_type == listing.deal_type,
        )
```

- [ ] **Step 4: Pick the source by segment** — in `backend/app/ingestion/manual.py`:

Add `from app.modules.listings.schemas import DealType, PropertyType` to the imports. Add to `ManualListingForm` after `phone`:

```python
    property_type: PropertyType = "apartment"
    deal_type: DealType = "rent"
```

Replace `pick_source`:

```python
async def pick_source(
    session: AsyncSession,
    kind: str,
    property_type: str | None = None,
    deal_type: str | None = None,
) -> Source | None:
    """The enabled source of `kind` that crawls this segment — so its crawl later updates the
    same raw row instead of storing a duplicate — else the oldest enabled one. A source whose
    config names no segment crawls rent apartments (`olx-rent`, the original source)."""
    stmt = (
        select(Source)
        .where(Source.kind == kind, Source.enabled.is_(True))
        .order_by(Source.created_at)
    )
    sources = list((await session.execute(stmt)).scalars().all())
    wanted = (property_type or "apartment", deal_type or "rent")
    for source in sources:
        crawls = (
            source.config.get("property_type", "apartment"),
            source.config.get("deal_type", "rent"),
        )
        if crawls == wanted:
            return source
    return sources[0] if sources else None
```

In `ingest_url`, replace the `source = await pick_source(session, kind) or await ensure_manual_source(session)` line:

```python
    structured = payload.structured or {}
    source = await pick_source(
        session, kind, structured.get("property_type"), structured.get("deal_type")
    ) or await ensure_manual_source(session)
```

- [ ] **Step 5: CLI options** — in `backend/app/cli.py`, add `from app.modules.listings.schemas import DEAL_TYPES, PROPERTY_TYPES` to the imports and replace the head of `add_source` (signature through the `config = ...` line):

```python
@app.command("add-source")
def add_source(
    kind: str = typer.Argument(..., help="telegram | olx"),
    target: str = typer.Argument(..., help="@peer or category url"),
    name: str | None = typer.Option(None),
    interval: int = typer.Option(900),
    property_type: str | None = typer.Option(
        None, help="apartment | house | commercial (unset = apartment)"
    ),
    deal_type: str | None = typer.Option(None, help="rent | sale (unset = rent)"),
) -> None:
    if kind not in ("telegram", "olx"):
        raise typer.BadParameter("kind must be telegram or olx")
    if property_type is not None and property_type not in PROPERTY_TYPES:
        raise typer.BadParameter("property type must be apartment, house or commercial")
    if deal_type is not None and deal_type not in DEAL_TYPES:
        raise typer.BadParameter("deal type must be rent or sale")
    config: dict[str, str] = {"peer": target} if kind == "telegram" else {"url": target}
    # the segment this source crawls: the pipeline's fallback for a payload that does not say
    # its own, and how a pasted ad finds the source that crawls its category
    if property_type is not None:
        config["property_type"] = property_type
    if deal_type is not None:
        config["deal_type"] = deal_type
```

(keep the rest of the command unchanged).

- [ ] **Step 6: Run the tests to verify they pass**

Run: `cd backend && .venv/bin/pytest tests/test_listing_types.py tests/test_cli.py tests/test_manual.py tests/test_dedupe_service.py -q`
Expected: all pass.

- [ ] **Step 7: Gates and commit**

Run the backend gates (Global Constraints) — expected green.

```bash
git add backend/app/modules/dedupe/blocking.py backend/app/ingestion/manual.py backend/app/cli.py backend/tests/test_listing_types.py backend/tests/test_cli.py
git commit -m "feat(dedupe): match only within a segment; route pasted ads and new sources by segment"
```

---

### Task 4: Properties API — segment filters, per-type counts, segment fields

**Files:**
- Modify: `backend/app/modules/properties/schemas.py`
- Modify: `backend/app/modules/properties/query.py`
- Modify: `backend/app/api/routers/properties.py`
- Modify: `backend/openapi.json` (regenerated)
- Test: `backend/tests/api/test_properties_types.py` (create)

**Interfaces:**
- Consumes: Task 1 columns and `PropertyType`/`DealType`.
- Produces (API contract the web generates against):
  - `PropertyRow` and `PinOut` gain `property_type: PropertyType`, `deal_type: DealType`, `land_area_sotix: float | None`, `subtypes: list[str]`, `market: str | None`.
  - `SegmentCount {property_type: PropertyType, count: int}`; `PropertyPage.segments: list[SegmentCount]` — counts per type under every filter except `property_type`, ordered apartment, house, commercial, types with zero omitted.
  - `GET /api/v1/properties` and `/api/v1/properties/pins` accept `deal`, `property_type`, `land_min`, `land_max` (sotix), `subtype` (repeatable, any-of).
  - `list_properties(session, f) -> tuple[list[PropertyRow], int, list[SegmentCount]]`.

- [ ] **Step 1: Write the failing tests** — create `backend/tests/api/test_properties_types.py`

```python
"""GET /properties by segment (spec 2026-10-18-listing-types): deal/type/land/kind filters, the
per-type counts, and the segment fields on rows and pins."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import Source
from app.modules.properties.models import Property
from tests.api.conftest import auth_headers
from tests.api.test_properties_list import seed

ROWS: dict[str, tuple[str, dict[str, Any]]] = {
    "flat": (
        "Kvartira ijaraga +998901112001",
        {"rooms": 2, "district": "chilonzor", "price_amount_minor": 45000},
    ),
    "house": (
        "Hovli sotiladi +998901112002",
        {
            "property_type": "house",
            "deal_type": "sale",
            "rooms": 6,
            "land_area_sotix": 6.0,
            "subtypes": ["house"],
            "district": "bektemir",
            "price_amount_minor": 10014300,
            "latitude": 41.2,
            "longitude": 69.3,
        },
    ),
    "cottage": (
        "Kottej sotiladi +998901112003",
        {
            "property_type": "house",
            "deal_type": "sale",
            "rooms": 5,
            "land_area_sotix": 3.5,
            "subtypes": ["cottage"],
            "district": "mirobod",
            "price_amount_minor": 33047400,
        },
    ),
    "office": (
        "Ofis ijaraga +998901112004",
        {
            "property_type": "commercial",
            "deal_type": "rent",
            "area_sqm": 74.0,
            "subtypes": ["office", "shop"],
            "district": "mirzo_ulugbek",
            "price_amount_minor": 130200,
        },
    ),
}


@pytest.fixture
async def segments(db: AsyncSession, settings: Settings) -> dict[str, Property]:
    olx = Source(kind="olx", name="olx-segments", config={"url": "https://www.olx.uz/x/"})
    db.add(olx)
    await db.flush()
    return {
        ext: await seed(
            db, settings, olx, ext, text, {"title": text, "price_currency": "USD", **structured}
        )
        for ext, (text, structured) in ROWS.items()
    }


async def _ids(client: httpx.AsyncClient, h: dict[str, str], **params: Any) -> list[str]:
    r = await client.get("/api/v1/properties", params=params, headers=h)
    assert r.status_code == 200, r.text
    return sorted(row["id"] for row in r.json()["items"])


async def test_filters_by_deal_type_land_and_kind(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    flat, house, cottage, office = (str(segments[k].id) for k in ROWS)
    assert await _ids(client, h, deal="sale") == sorted([house, cottage])
    assert await _ids(client, h, deal="rent") == sorted([flat, office])
    assert await _ids(client, h, deal="rent", property_type="commercial") == [office]
    assert await _ids(client, h, property_type="house", land_min=5) == [house]
    assert await _ids(client, h, property_type="house", land_max=4) == [cottage]
    assert await _ids(client, h, subtype=["shop"]) == [office]
    assert await _ids(client, h, subtype=["cottage", "office"]) == sorted([cottage, office])
    r = await client.get("/api/v1/properties", params={"property_type": "villa"}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "validation_error"


async def test_rows_carry_the_segment(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    r = await client.get(
        "/api/v1/properties",
        params={"property_type": "house", "land_min": 5},
        headers=auth_headers(settings, agent),
    )
    [row] = r.json()["items"]
    assert row["property_type"] == "house" and row["deal_type"] == "sale"
    assert row["land_area_sotix"] == 6.0 and row["subtypes"] == ["house"]
    assert row["market"] is None


async def test_segment_counts_follow_every_filter_but_the_type(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    sale = await client.get(
        "/api/v1/properties", params={"deal": "sale", "property_type": "house"}, headers=h
    )
    assert sale.json()["segments"] == [{"property_type": "house", "count": 2}]
    rent = await client.get(
        "/api/v1/properties", params={"deal": "rent", "property_type": "house"}, headers=h
    )
    assert rent.json()["total"] == 0
    assert rent.json()["segments"] == [
        {"property_type": "apartment", "count": 1},
        {"property_type": "commercial", "count": 1},
    ]
    one_district = await client.get(
        "/api/v1/properties", params={"district": "bektemir"}, headers=h
    )
    assert one_district.json()["segments"] == [{"property_type": "house", "count": 1}]


async def test_pins_filter_by_segment_and_carry_it(
    client: httpx.AsyncClient, settings: Settings, agent: User, segments: dict[str, Property]
) -> None:
    h = auth_headers(settings, agent)
    r = await client.get("/api/v1/properties/pins", params={"deal": "sale"}, headers=h)
    assert r.status_code == 200, r.text
    [pin] = r.json()
    assert pin["id"] == str(segments["house"].id)
    assert (pin["property_type"], pin["deal_type"], pin["land_area_sotix"]) == (
        "house",
        "sale",
        6.0,
    )
    rent = await client.get("/api/v1/properties/pins", params={"deal": "rent"}, headers=h)
    assert rent.json() == []
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && .venv/bin/pytest tests/api/test_properties_types.py -q`
Expected: FAIL — `KeyError: 'segments'` / filters ignored (wrong ids).

- [ ] **Step 3: Schemas** — in `backend/app/modules/properties/schemas.py`:

Change the import to `from app.modules.listings.schemas import DealType, PropertyType, SourceKind`. Add to `PropertyRow` after `last_status_event` and to `PinOut` after `location_label`:

```python
    property_type: PropertyType
    deal_type: DealType
    land_area_sotix: float | None
    subtypes: list[str]
    market: str | None
```

Add above `PropertyPage` and extend `PropertyPage`:

```python
class SegmentCount(BaseModel):
    property_type: PropertyType
    count: int


class PropertyPage(BaseModel):
    items: list[PropertyRow]
    total: int
    page: int
    page_size: int
    # properties per type under the same filters minus the type itself — the type chips' counts
    segments: list[SegmentCount]
```

- [ ] **Step 4: Query** — in `backend/app/modules/properties/query.py`:

1. Imports: `from dataclasses import dataclass, field, replace`; add `String` and `literal` to the `sqlalchemy` import; add `from sqlalchemy.dialects.postgresql import ARRAY`; change to `from app.modules.listings.schemas import PROPERTY_TYPES, DealType, PropertyType, SourceKind`; add `SegmentCount` to the `app.modules.properties.schemas` import.
2. `PropertyFilters` — add after `q`:

```python
    deal: DealType | None = None
    property_type: PropertyType | None = None
    land_min: float | None = None  # sotix
    land_max: float | None = None
    subtype: list[str] = field(default_factory=list)  # any of these kinds
```

3. Move every `if f.<filter>: stmt = stmt.where(...)` block out of `select_rows` (from `if f.district:` through the `bbox` block) into a new function placed right above `select_rows`, adding the five new filters at its top and bottom:

```python
def _filtered(stmt: Select[Any], f: PropertyFilters) -> Select[Any]:
    """`stmt` narrowed by every filter in `f` — shared by the rows, their count and the
    per-type counts. `owner_only` filters on `Owner`, so the caller must have joined it."""
    if f.deal is not None:
        stmt = stmt.where(Property.deal_type == f.deal)
    if f.property_type is not None:
        stmt = stmt.where(Property.property_type == f.property_type)
    # ... every existing block from `if f.district:` to the bbox block, unchanged ...
    if f.land_min is not None:
        stmt = stmt.where(Property.land_area_sotix >= f.land_min)
    if f.land_max is not None:
        stmt = stmt.where(Property.land_area_sotix <= f.land_max)
    if f.subtype:
        # `&&` (overlap) against a varchar[] literal: a text[] would not match the column type
        stmt = stmt.where(
            Property.subtypes.op("&&")(literal(f.subtype, type_=ARRAY(String(24))))
        )
    return stmt
```

and end `select_rows` with `return _filtered(stmt, f)` instead of the moved blocks.

4. Add after `select_rows`:

```python
def select_segments(f: PropertyFilters) -> Select[Any]:
    """How many properties each type has under `f`'s other filters — so switching type never
    lands on a surprise empty list."""
    stmt = select(Property.property_type, func.count(Property.id)).select_from(Property)
    if f.owner_only:
        stmt = stmt.outerjoin(Owner, Owner.id == Property.probable_owner_contact_id)
    return _filtered(stmt, replace(f, property_type=None)).group_by(Property.property_type)
```

5. `row_from` — add to the `PropertyRow(...)` call after `last_status_event=event_out(event),`:

```python
        property_type=cast(PropertyType, prop.property_type),
        deal_type=cast(DealType, prop.deal_type),
        land_area_sotix=prop.land_area_sotix,
        subtypes=list(prop.subtypes),
        market=prop.market,
```

and the same five lines to the `PinOut(...)` call in `list_pins` after `location_label=prop.location_label,`.

6. `list_properties`:

```python
async def list_properties(
    session: AsyncSession, f: PropertyFilters
) -> tuple[list[PropertyRow], int, list[SegmentCount]]:
    total = (await session.execute(select_rows(f, count=True))).scalar_one()
    stmt = (
        select_rows(f, count=False)
        .order_by(*_SORTS[f.sort], Property.id)
        .offset((f.page - 1) * f.page_size)
        .limit(f.page_size)
    )
    rows = (await session.execute(stmt)).all()
    segments = sorted(
        (
            SegmentCount(property_type=cast(PropertyType, ptype), count=int(n))
            for ptype, n in (await session.execute(select_segments(f))).all()
        ),
        key=lambda s: PROPERTY_TYPES.index(s.property_type),
    )
    return [row_from(*row) for row in rows], int(total), segments
```

- [ ] **Step 5: Router with one shared filter dependency** — in `backend/app/api/routers/properties.py`:

Imports: `from dataclasses import replace`; `from fastapi import APIRouter, Depends, Query`; `from app.modules.listings.schemas import DealType, PropertyType`. Add above the first route:

```python
def property_filters(
    district: Annotated[list[str] | None, Query()] = None,
    rooms: Annotated[list[int] | None, Query()] = None,
    price_min: Annotated[int | None, Query(ge=0, description="whole USD")] = None,
    price_max: Annotated[int | None, Query(ge=0, description="whole USD")] = None,
    status: Annotated[list[PropertyStatus] | None, Query()] = None,
    source: Annotated[Literal["olx", "telegram", "manual"] | None, Query()] = None,
    owner_only: bool = False,
    removed: Annotated[bool, Query(description="include properties removed at the source")] = False,
    area_min: Annotated[float | None, Query(ge=0)] = None,
    area_max: Annotated[float | None, Query(ge=0)] = None,
    floor_min: Annotated[int | None, Query(ge=0)] = None,
    floor_max: Annotated[int | None, Query(ge=0)] = None,
    not_first_floor: bool = False,
    not_top_floor: bool = False,
    building_type: Annotated[list[str] | None, Query()] = None,
    furnished: Annotated[bool | None, Query()] = None,
    renovation: Annotated[list[str] | None, Query()] = None,
    posted_within: Annotated[Literal["24h", "3d", "7d"] | None, Query()] = None,
    has_photos: bool = False,
    min_lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    min_lon: Annotated[float | None, Query(ge=-180, le=180)] = None,
    max_lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    max_lon: Annotated[float | None, Query(ge=-180, le=180)] = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    deal: Annotated[DealType | None, Query()] = None,
    property_type: Annotated[PropertyType | None, Query()] = None,
    land_min: Annotated[float | None, Query(ge=0, description="sotix")] = None,
    land_max: Annotated[float | None, Query(ge=0, description="sotix")] = None,
    subtype: Annotated[list[str] | None, Query(description="any of these kinds")] = None,
) -> PropertyFilters:
    """The filter set `/properties` and `/properties/pins` share."""
    return PropertyFilters(
        district=district or [],
        rooms=rooms or [],
        price_min=price_min,
        price_max=price_max,
        status=status or [],
        source=source,
        owner_only=owner_only,
        removed=removed,
        area_min=area_min,
        area_max=area_max,
        floor_min=floor_min,
        floor_max=floor_max,
        not_first_floor=not_first_floor,
        not_top_floor=not_top_floor,
        building_type=building_type or [],
        furnished=furnished,
        renovation=renovation or [],
        posted_within=posted_within,
        has_photos=has_photos,
        bbox=(
            (min_lat, min_lon, max_lat, max_lon)
            if min_lat is not None
            and min_lon is not None
            and max_lat is not None
            and max_lon is not None
            else None
        ),
        q=q,
        deal=deal,
        property_type=property_type,
        land_min=land_min,
        land_max=land_max,
        subtype=subtype or [],
    )


Filters = Annotated[PropertyFilters, Depends(property_filters)]
```

Replace the two list endpoints:

```python
@router.get("/properties", response_model=PropertyPage, responses=PROBLEM_422)
async def list_properties_endpoint(
    session: SessionDep,
    _: CurrentUser,
    filters: Filters,
    sort: SortKey = "last_seen",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PropertyPage:
    f = replace(filters, sort=sort, page=page, page_size=page_size)
    items, total, segments = await list_properties(session, f)
    return PropertyPage(
        items=items, total=total, page=page, page_size=page_size, segments=segments
    )


@router.get("/properties/pins", response_model=list[PinOut], responses=PROBLEM_422)
async def property_pins(session: SessionDep, _: CurrentUser, filters: Filters) -> list[PinOut]:
    return await list_pins(session, filters)
```

(`/properties/pins` stays declared before `/properties/{property_id}`.)

- [ ] **Step 6: Run the tests to verify they pass, then regenerate the contract**

Run: `cd backend && .venv/bin/pytest tests/api -q`
Expected: all pass (including the existing `test_properties_list.py`).
Run: `cd backend && .venv/bin/python -m app.api openapi > openapi.json`, then `git diff --stat backend/openapi.json` — expected: changed (new params, `SegmentCount`, new fields).

- [ ] **Step 7: Gates and commit**

Run the backend gates (Global Constraints) — expected green.

```bash
git add backend/app/modules/properties/schemas.py backend/app/modules/properties/query.py backend/app/api/routers/properties.py backend/openapi.json backend/tests/api/test_properties_types.py
git commit -m "feat(api): filter properties by segment and return per-type counts"
```

---

### Task 5: The queue is filtered and paged by the server; queue and duplicates carry the segment

Why the paging: `GET /queue` builds every member at once. On production that is 13 028 items — 34 s, 7 MB of JSON, 735 MB of memory per request — and the new categories multiply it. So the server applies the tab and the segment and returns one page plus the tab counts.

**Files:**
- Modify: `backend/app/modules/availability/schemas.py`
- Modify: `backend/app/modules/availability/query.py` (`select_queue`, new `queue_counts`, `assemble_items`, `_last_activity`)
- Modify: `backend/app/modules/availability/service.py` (`build_queue`)
- Modify: `backend/app/api/routers/availability.py` (`GET /queue`)
- Modify: `backend/app/modules/dedupe/schemas.py` (`DuplicateSideOut`)
- Modify: `backend/app/modules/dedupe/review.py` (`_side_out`)
- Modify: `backend/openapi.json` (regenerated)
- Test: `backend/tests/test_availability_service.py` (append), `backend/tests/api/test_availability_api.py` (update + append), `backend/tests/api/test_duplicates_api.py` (append)

**Interfaces:**
- Consumes: Task 1 columns and `PropertyType`/`DealType`.
- Produces (API contract the web generates against):
  - `QueueItemOut` and `DuplicateSideOut` gain `property_type`, `deal_type`, `land_area_sotix`, `subtypes`, `market` (same types as `PropertyRow`); a sale property's `last_activity.text` says "sotuvda ekan" / "sotilgan" for `still_available` / `taken`.
  - `GET /api/v1/queue?scope=&deal=&property_type=&limit=&offset=` → `QueuePageOut { items: QueueItemOut[], counts: QueueCountsOut { today, retry, all } }`. `limit` 1–100, default 50; `offset` ≥ 0; `counts` follow `deal`/`property_type`, not `scope`.
  - Scopes mean the screen's tabs: `retry` = the latest check needs repeating and nobody holds the property (a card of kind "retry"); `today` = every other member; `all` = both. Order: the caller's own claims first, then `due_at` ascending, then id.
  - `build_queue(session, user, scope, now, *, deal=None, property_type=None, limit=None, offset=0) -> list[QueueItemOut]`; `queue_counts(session, now, *, deal=None, property_type=None) -> QueueCountsOut`.

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/test_availability_service.py` (add `QueueCountsOut` to the `app.modules.availability.schemas` import and `from app.modules.availability.query import ... queue_counts` to the existing query import):

```python
# --- build_queue: segment, paging, counts ---------------------------------------------------


async def test_queue_items_carry_the_segment_and_speak_of_a_sale(db: AsyncSession) -> None:
    a = await make_agent(db, "Aziz")
    p = await make_property(db, status="active", first_seen=NOW - timedelta(days=5))
    p.property_type, p.deal_type, p.land_area_sotix, p.subtypes = "house", "sale", 6.0, ["house"]
    await db.flush()
    await log_check(
        db,
        p.id,
        a,
        _body("still_available", next_check=NextCheckIn(choice="date", date=NOW)),
        NOW,
    )
    item = by_id(await build_queue(db, a, "all", NOW), p.id)
    assert item is not None
    assert (item.property_type, item.deal_type, item.subtypes) == ("house", "sale", ["house"])
    assert item.land_area_sotix == 6.0 and item.market is None
    assert item.last_activity.text == "Aziz — sotuvda ekan"


async def test_my_claims_come_first_then_the_longest_due(db: AsyncSession) -> None:
    a = await make_agent(db, "Aziz")
    old = await make_property(db, first_seen=NOW - timedelta(days=9))
    mine = await make_property(
        db,
        first_seen=NOW - timedelta(days=3),
        assigned_agent_id=a.id,
        assignment_expires_at=NOW + timedelta(hours=2),
    )
    ids = [i.property_id for i in await build_queue(db, a, "all", NOW)]
    assert ids.index(mine.id) < ids.index(old.id)


async def test_a_page_is_limited_and_the_counts_follow_the_segment(db: AsyncSession) -> None:
    a = await make_agent(db, "Aziz")
    flats = [await make_property(db, first_seen=NOW - timedelta(days=5 + n)) for n in range(3)]
    house = await make_property(db, first_seen=NOW - timedelta(days=5))
    house.property_type, house.deal_type = "house", "sale"
    retry_p = await make_property(
        db, last_checked_at=NOW - timedelta(hours=2), next_check_at=NOW - timedelta(hours=1)
    )
    await add_check(db, retry_p, a, "call_back", created_at=NOW - timedelta(hours=2))
    await db.flush()

    first = await build_queue(db, a, "today", NOW, limit=2)
    second = await build_queue(db, a, "today", NOW, limit=2, offset=2)
    assert [i.property_id for i in first] == [flats[2].id, flats[1].id]  # longest due first
    assert {i.property_id for i in second} == {flats[0].id, house.id}

    assert await queue_counts(db, NOW) == QueueCountsOut(today=4, retry=1, all=5)
    assert await queue_counts(db, NOW, deal="sale") == QueueCountsOut(today=1, retry=0, all=1)
    assert await queue_counts(db, NOW, property_type="apartment") == QueueCountsOut(
        today=3, retry=1, all=4
    )
    houses = await build_queue(db, a, "all", NOW, deal="sale", property_type="house")
    assert [i.property_id for i in houses] == [house.id]


async def test_a_retry_someone_holds_is_todays_work_not_a_retry(db: AsyncSession) -> None:
    a = await make_agent(db, "Aziz")
    held = await make_property(
        db,
        last_checked_at=NOW - timedelta(hours=2),
        next_check_at=NOW - timedelta(hours=1),
        assigned_agent_id=a.id,
        assignment_expires_at=NOW + timedelta(hours=2),
    )
    await add_check(db, held, a, "no_answer", created_at=NOW - timedelta(hours=2))
    assert by_id(await build_queue(db, a, "today", NOW), held.id) is not None
    assert by_id(await build_queue(db, a, "retry", NOW), held.id) is None
    assert await queue_counts(db, NOW) == QueueCountsOut(today=1, retry=0, all=1)
```

In `backend/tests/api/test_availability_api.py`, `test_queue_lists_due_items`: change `items = r.json()` to `items = r.json()["items"]`, and append:

```python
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
    too_many = await client.get("/api/v1/queue", params={"limit": 1000}, headers=h)
    assert too_many.status_code == 422
```

Append to `backend/tests/api/test_duplicates_api.py`:

```python
async def test_pair_sides_carry_their_segment(
    client: httpx.AsyncClient, settings: Settings, agent: User, db: AsyncSession
) -> None:
    await seed_pending_review(db, settings)
    r = await client.get("/api/v1/duplicates", headers=auth_headers(settings, agent))
    (pair,) = r.json()["items"]
    for side in (pair["a"], pair["b"]):
        assert (side["property_type"], side["deal_type"], side["subtypes"]) == (
            "apartment",
            "rent",
            [],
        )
        assert side["land_area_sotix"] is None and side["market"] is None
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd backend && .venv/bin/pytest tests/test_availability_service.py tests/api/test_availability_api.py tests/api/test_duplicates_api.py -q`
Expected: FAIL — `ImportError: cannot import name 'queue_counts'` (the whole service module), and `items` / `property_type` missing in the API tests.

- [ ] **Step 3: Schemas**

`backend/app/modules/availability/schemas.py`: add `from app.modules.listings.schemas import DealType, PropertyType`; in `QueueItemOut` after `source: QueueSource`:

```python
    property_type: PropertyType
    deal_type: DealType
    land_area_sotix: float | None
    subtypes: list[str]
    market: str | None
```

and right below `QueueItemOut`:

```python
class QueueCountsOut(BaseModel):
    """How many items each tab holds under the requested segment."""

    today: int
    retry: int
    all: int


class QueuePageOut(BaseModel):
    items: list[QueueItemOut]
    counts: QueueCountsOut
```

`backend/app/modules/dedupe/schemas.py`: add `DealType, PropertyType` to the `app.modules.listings.schemas` import (add one if there is none) and, in `DuplicateSideOut` after `photos: list[str]`, the same five fields as `QueueItemOut`.

`backend/app/modules/dedupe/review.py`: add the same import and, in `_side_out`'s `DuplicateSideOut(...)` call, after the `photos=` argument:

```python
        property_type=cast(PropertyType, listing.property_type),
        deal_type=cast(DealType, listing.deal_type),
        land_area_sotix=listing.land_area_sotix,
        subtypes=list(listing.subtypes),
        market=listing.market,
```

- [ ] **Step 4: Query** — in `backend/app/modules/availability/query.py`:

1. Imports: `from sqlalchemy import ColumnElement, Select, Subquery, and_, case, false, func, not_, or_, select`; `from sqlalchemy.orm import defer, selectinload`; `from app.modules.listings.schemas import DealType, PropertyType`; add `QueueCountsOut`, `QueueScope` to the `app.modules.availability.schemas` import.

2. Below `OUTCOME_LABEL_UZ` add:

```python
# a sale is "still on sale" / "sold", not "vacant" / "rented out"
OUTCOME_LABEL_UZ_SALE: dict[str, str] = {"still_available": "sotuvda ekan", "taken": "sotilgan"}
```

3. Replace `select_queue` with:

```python
def _latest_outcome() -> Subquery:
    """Each property's latest check outcome — what decides a retry."""
    return (
        select(PropertyCheck.property_id, PropertyCheck.outcome)
        .order_by(
            PropertyCheck.property_id,
            PropertyCheck.created_at.desc(),
            PropertyCheck.id.desc(),
        )
        .distinct(PropertyCheck.property_id)
        .subquery("latest_check")
    )


def _is_retry_card(now: datetime, latest: Subquery) -> ColumnElement[bool]:
    """A Qayta card: the latest call needs repeating and nobody holds the property (a held one
    is somebody's current work) — `_state_out`'s "retry" kind in SQL. Never NULL, so it can be
    negated: a property with no check yet has a NULL outcome."""
    return func.coalesce(
        and_(latest.c.outcome.in_(RETRY_OUTCOMES), not_(func.coalesce(_is_assigned(now), false()))),
        false(),
    )


def _members(
    stmt: Select[Any],
    now: datetime,
    deal: DealType | None,
    property_type: PropertyType | None,
) -> Select[Any]:
    """Every queue member — not source-removed, and either actively assigned or due — of the
    requested segment."""
    stmt = stmt.where(
        Property.source_removed.is_(False),
        or_(_is_assigned(now), due_at_expr() <= now),
    )
    if deal is not None:
        stmt = stmt.where(Property.deal_type == deal)
    if property_type is not None:
        stmt = stmt.where(Property.property_type == property_type)
    return stmt


def select_queue(
    now: datetime,
    *,
    mine: uuid.UUID | None = None,
    scope: QueueScope = "all",
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
) -> Select[Any]:
    """The members of one tab and segment: `mine`'s own claims first, then by `due_at`."""
    due = due_at_expr()
    latest = _latest_outcome()
    retry = _is_retry_card(now, latest)
    stmt = (
        select(Property, due.label("due_at"))
        .options(defer(Property.search_vector))
        .outerjoin(latest, latest.c.property_id == Property.id)
    )
    if scope == "retry":
        stmt = stmt.where(retry)
    elif scope == "today":
        stmt = stmt.where(not_(retry))
    my_claim = and_(_is_assigned(now), Property.assigned_agent_id == mine)
    return _members(stmt, now, deal, property_type).order_by(
        case((my_claim, 0), else_=1), due.asc(), Property.id
    )


async def queue_counts(
    session: AsyncSession,
    now: datetime,
    *,
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
) -> QueueCountsOut:
    """How many items each tab holds in this segment — the tab labels, whatever page is shown."""
    latest = _latest_outcome()
    stmt = (
        select(func.count(), func.count().filter(_is_retry_card(now, latest)))
        .select_from(Property)
        .outerjoin(latest, latest.c.property_id == Property.id)
    )
    total, retry = (await session.execute(_members(stmt, now, deal, property_type))).one()
    return QueueCountsOut(today=total - retry, retry=retry, all=total)
```

(add `Any` to the `typing` import.)

4. In `_last_activity`, replace `label = OUTCOME_LABEL_UZ.get(check.outcome, check.outcome)` with

```python
    labels = (
        {**OUTCOME_LABEL_UZ, **OUTCOME_LABEL_UZ_SALE}
        if prop.deal_type == "sale"
        else OUTCOME_LABEL_UZ
    )
    label = labels.get(check.outcome, check.outcome)
```

5. In `assemble_items`, add to the `QueueItemOut(...)` call after `source=_primary_source(listings),`:

```python
                property_type=cast(PropertyType, prop.property_type),
                deal_type=cast(DealType, prop.deal_type),
                land_area_sotix=prop.land_area_sotix,
                subtypes=list(prop.subtypes),
                market=prop.market,
```

- [ ] **Step 5: Service and router**

`backend/app/modules/availability/service.py`: drop `is_retry` and `latest_checks` from the query import if nothing else in the file uses them; add `from app.modules.listings.schemas import DealType, PropertyType`; replace `build_queue`:

```python
async def build_queue(
    session: AsyncSession,
    user: User,
    scope: QueueScope,
    now: datetime,
    *,
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
    limit: int | None = None,
    offset: int = 0,
) -> list[QueueItemOut]:
    """One page of a tab: `retry` (the latest call needs repeating and nobody holds it), `today`
    (every other member) or `all`. The filtering and paging happen in SQL: the queue holds tens
    of thousands of properties, and assembling an item is the expensive part."""
    stmt = select_queue(
        now, mine=user.id, scope=scope, deal=deal, property_type=property_type
    ).offset(offset)
    if limit is not None:
        stmt = stmt.limit(limit)
    rows = (await session.execute(stmt)).all()
    return await assemble_items(session, [(r[0], r[1]) for r in rows], user, now)
```

`backend/app/api/routers/availability.py`: imports `from typing import Annotated`; `from fastapi import APIRouter, Query, Response`; `from app.modules.availability.query import queue_counts`; add `QueuePageOut` to the schemas import; `from app.modules.listings.schemas import DealType, PropertyType`. Replace `get_queue`:

```python
@router.get("/queue", response_model=QueuePageOut, responses=PROBLEM_422)
async def get_queue(
    session: SessionDep,
    user: CurrentUser,
    scope: QueueScope = "all",
    deal: Annotated[DealType | None, Query()] = None,
    property_type: Annotated[PropertyType | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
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
```

- [ ] **Step 6: Run the tests, regenerate the contract**

Run: `cd backend && .venv/bin/pytest tests/test_availability_service.py tests/api/test_duplicates_api.py tests/api/test_availability_api.py -q` — expected: all pass (the existing `test_scope_today_and_retry` and ordering tests unchanged).
Run: `cd backend && .venv/bin/python -m app.api openapi > openapi.json`.

- [ ] **Step 7: Gates and commit**

Run the backend gates (Global Constraints) — expected green.

```bash
git add backend/app/modules/availability backend/app/api/routers/availability.py backend/app/modules/dedupe/schemas.py backend/app/modules/dedupe/review.py backend/openapi.json backend/tests/test_availability_service.py backend/tests/api/test_availability_api.py backend/tests/api/test_duplicates_api.py
git commit -m "feat(api): page and filter the queue on the server; queue items and duplicate sides carry the segment"
```

---

### Task 6: Web foundation — contract, vocabulary, facts formatter, status words by deal, copy

**Files:**
- Modify: `web/src/shared/api/schema.d.ts` (regenerated)
- Modify: `web/src/shared/i18n/keys.ts`, `web/src/shared/i18n/uz.json`, `web/src/shared/i18n/ru.json`
- Modify: `web/src/entities/property/api.ts`, `model.ts`, `index.ts`, `ui/StatusPill.tsx`, `ui/PropertyTitle.tsx`
- Create: `web/src/entities/property/lib/facts.ts`, `web/src/entities/property/lib/facts.test.ts`, `web/src/entities/property/ui/StatusPill.test.tsx`
- Modify: `web/src/features/property/set-status/ui.tsx`, `web/src/entities/queue/api.ts` (one line, see Step 7)
- Modify (fixtures and renamed copy): `web/src/app/router.test.ts`, `web/src/features/property/set-status/model.test.ts`, `web/src/features/property/set-status/ui.test.tsx`, `web/src/pages/properties/ui.test.tsx`, `web/src/pages/property/index.test.tsx`, `web/src/widgets/contacts-list/ui/ContactsList.test.tsx`, `web/src/widgets/listings-list/ui/ListingsList.test.tsx`, `web/src/widgets/property-card-list/ui/PropertyCardList.test.tsx`, `web/src/widgets/property-header/ui/CallBar.test.tsx`, `web/src/widgets/property-header/ui/PropertyHeader.test.tsx`, `web/src/widgets/property-header/ui/PropertySidebar.test.tsx`, `web/src/widgets/property-map/ui/PropertyMap.test.tsx`, `web/src/features/i18n/switch-language/model.test.ts`, `web/src/widgets/app-layout/ui/AppLayout.test.tsx`, `web/src/features/property/filters/ui.test.tsx`, `web/src/pages/duplicates/index.test.tsx`, `web/src/pages/call/index.test.tsx`

**Interfaces:**
- Consumes: Tasks 4–5's API contract (`backend/openapi.json`).
- Produces:
  - `@/shared/i18n`: `statusKey(status, deal = "rent")` (sale → `statusSale.*`), `dealKey(d)`, `propertyTypeKey(p)`, `subtypeKey(s)`, `marketKey(m)`, `countKey(type)` (`""`/`"all"` → `properties.count`, else `properties.countBy.<type>`).
  - `@/entities/property`: types `PropertyType`, `DealType`, `SegmentCount`; `PropertyQuery` gains `deal?`, `property_type?`, `land_min?`, `land_max?`, `subtype?: string[]`; store `$segments: SegmentCount[]`; `interface PropertyFacts { property_type; deal_type; rooms; floor; total_floors; area_sqm; land_area_sotix; subtypes; market }` (snake_case, the API's shape); `propertyFacts(p: PropertyFacts, t: TFunction, lang: string): string[]`; `pricePerSqm(p, priceUsdMinor, t): string | null`; `formatLand(sotix, lang): string`; `StatusPill` takes `deal?: DealType`.
  - i18n keys listed in Step 5.

- [ ] **Step 1: Regenerate the client** — `cd web && pnpm api:generate`. Expected: `src/shared/api/schema.d.ts` now has `SegmentCount`, `property_type`/`deal_type`/`land_area_sotix`/`subtypes`/`market` on `PropertyRow`, `PinOut`, `QueueItemOut`, `DuplicateSideOut`, `segments` on `PropertyPage`, and the new query params.

- [ ] **Step 2: Write the failing tests**

Create `web/src/entities/property/lib/facts.test.ts`:

```ts
import { i18n, i18nReady } from "@/shared/i18n";
import { formatLand, pricePerSqm, propertyFacts, type PropertyFacts } from "./facts";

const apartment: PropertyFacts = {
  property_type: "apartment", deal_type: "rent", rooms: 2, floor: 4, total_floors: 9, area_sqm: 60.4,
  land_area_sotix: null, subtypes: [], market: null,
};

describe("propertyFacts", () => {
  beforeAll(() => i18nReady);
  const t = () => i18n.getFixedT("uz");

  it("apartment: rooms · floor · area, plus the market on a sale", () => {
    expect(propertyFacts(apartment, t(), "uz")).toEqual(["2-xonali", "4/9 qavat", "60 m²"]);
    expect(propertyFacts({ ...apartment, deal_type: "sale", market: "new_building" }, t(), "uz"))
      .toEqual(["2-xonali", "4/9 qavat", "60 m²", "yangi bino"]);
  });

  it("house: rooms and kind together, then area, land in sotix and storeys", () => {
    const house: PropertyFacts = { ...apartment, property_type: "house", rooms: 6, floor: null, total_floors: 2, area_sqm: 180, land_area_sotix: 4.5, subtypes: ["cottage"] };
    expect(propertyFacts(house, t(), "uz")).toEqual(["6-xonali kottej", "180 m²", "4,5 sotix", "2 qavatli"]);
    const dacha: PropertyFacts = { ...house, rooms: null, total_floors: null, area_sqm: null, land_area_sotix: 6.28, subtypes: ["dacha"] };
    expect(propertyFacts(dacha, t(), "uz")).toEqual(["Dala hovli", "6,28 sotix"]);
  });

  it("commercial: the first named kind, area and floor", () => {
    const shop: PropertyFacts = { ...apartment, property_type: "commercial", rooms: null, floor: 1, total_floors: null, area_sqm: 47, subtypes: ["other", "shop", "office"] };
    expect(propertyFacts(shop, t(), "uz")).toEqual(["Do'kon", "47 m²", "1-qavat"]);
  });

  it("formats land with the locale's decimal mark", () => {
    expect(formatLand(12.57, "uz")).toBe("12,57");
    expect(formatLand(6, "ru")).toBe("6");
  });

  it("prices a sale per square metre, never a rental or a house", () => {
    expect(pricePerSqm({ ...apartment, deal_type: "sale", area_sqm: 30 }, 6609500, t())).toBe("$2 203/m²");
    expect(pricePerSqm(apartment, 60100, t())).toBeNull();
    expect(pricePerSqm({ ...apartment, deal_type: "sale", property_type: "house" }, 10014300, t())).toBeNull();
    expect(pricePerSqm({ ...apartment, deal_type: "sale", area_sqm: null }, 6609500, t())).toBeNull();
  });
});
```

Create `web/src/entities/property/ui/StatusPill.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { i18nReady } from "@/shared/i18n";
import { StatusPill } from "./StatusPill";

describe("StatusPill", () => {
  beforeAll(() => i18nReady);

  it("speaks of a rental by default and of a sale when the deal says so", () => {
    const { rerender } = render(<StatusPill status="active" />);
    expect(screen.getByText("Faol")).toBeInTheDocument();
    rerender(<StatusPill status="active" deal="sale" />);
    expect(screen.getByText("Sotuvda")).toBeInTheDocument();
    rerender(<StatusPill status="inactive" deal="sale" />);
    expect(screen.getByText("Sotilgan")).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run them to verify they fail**

Run: `cd web && pnpm vitest run src/entities/property`
Expected: FAIL — `Cannot find module './facts'`; "Sotuvda" not found.

- [ ] **Step 4: i18n keys** — in `web/src/shared/i18n/keys.ts`, replace the `statusKey` line and append the new helpers after `sourceStatusKey`:

```ts
/** A property status in the words of its deal: a rental is Faol/Nofaol, a sale Sotuvda/Sotilgan. */
export const statusKey = (s: string, deal: string = "rent") => (deal === "sale" ? `statusSale.${s}` : `status.${s}`);
```

```ts
export const dealKey = (d: string) => `deal.${d}`;
export const propertyTypeKey = (p: string) => `propertyType.${p}`;
export const subtypeKey = (s: string) => `subtype.${s}`;
export const marketKey = (m: string) => `market.${m}`;
/** The results count in the words of the selected type ("12 ta uy"); "" or "all" is every type. */
export const countKey = (type: string) => (type && type !== "all" ? `properties.countBy.${type}` : "properties.count");
```

- [ ] **Step 5: The copy** — the catalogues are hand-formatted, so patch them with exact replacements. Save this script **outside the repo** (e.g. `/tmp/listing_types_copy.py`) and run it from `web/`: `python3 /tmp/listing_types_copy.py`. It fails loudly if any snippet is not found the expected number of times.

```python
"""One-off: the listing-types copy for uz.json / ru.json (plan Task 6). Exact replacements only,
each `old` found exactly `count` times, so the hand formatting stays as it is."""
from pathlib import Path

NEW_GROUPS = {
    "uz": (
        '  "statusSale": { "new": "Yangi", "active": "Sotuvda", "inactive": "Sotilgan" },\n'
        '  "deal": { "all": "Hammasi", "rent": "Ijara", "sale": "Sotuv" },\n'
        '  "propertyType": { "all": "Hammasi", "apartment": "Kvartira", "house": "Uy", "commercial": "Tijorat" },\n'
        '  "subtype": { "house": "Hovli", "cottage": "Kottej", "part": "Uy qismi", "dacha": "Dala hovli", "townhouse": "Taunxaus", '
        '"office": "Ofis", "shop": "Do\'kon", "salon": "Salon", "restaurant": "Kafe/restoran", "warehouse": "Ombor", '
        '"building": "Alohida bino", "building_part": "Bino qismi", "free_purpose": "Erkin maqsadli", "industrial": "Ishlab chiqarish", '
        '"maf": "Kichik bino (MAF)", "recreation": "Dam olish bazasi", "other": "Boshqa" },\n'
        '  "market": { "new_building": "Yangi bino", "secondary": "Ikkilamchi", "other": "Boshqa" },\n'
    ),
    "ru": (
        '  "statusSale": { "new": "Новый", "active": "В продаже", "inactive": "Продан" },\n'
        '  "deal": { "all": "Все", "rent": "Аренда", "sale": "Продажа" },\n'
        '  "propertyType": { "all": "Все", "apartment": "Квартира", "house": "Дом", "commercial": "Коммерция" },\n'
        '  "subtype": { "house": "Дом", "cottage": "Коттедж", "part": "Часть дома", "dacha": "Дача", "townhouse": "Таунхаус", '
        '"office": "Офис", "shop": "Магазин", "salon": "Салон", "restaurant": "Кафе/ресторан", "warehouse": "Склад", '
        '"building": "Отдельное здание", "building_part": "Часть здания", "free_purpose": "Свободного назначения", '
        '"industrial": "Производственное", "maf": "МАФ", "recreation": "База отдыха", "other": "Другое" },\n'
        '  "market": { "new_building": "Новостройка", "secondary": "Вторичка", "other": "Другое" },\n'
    ),
}

EDITS = {
    "uz": [
        ('"properties": "Uylar"', '"properties": "Obyektlar"', 1),
        ('"title": "Uylar", "count": "{{count}} ta uy"', '"title": "Obyektlar", "count": "{{count}} ta obyekt"', 1),
        ('"back": "Uylar"', '"back": "Obyektlar"', 1),
        ('"photoAlt": "Uy rasmi"', '"photoAlt": "Obyekt rasmi"', 1),
        ('"duplicateOf": "Bu uy boshqa uyga o\'xshaydi (o\'xshashlik {{score}})"', '"duplicateOf": "Bu obyekt boshqasiga o\'xshaydi (o\'xshashlik {{score}})"', 1),
        ('"notFound": "Uy topilmadi"', '"notFound": "Obyekt topilmadi"', 2),
        ('"property": "Uy"', '"property": "Obyekt"', 2),
        ('"locked": "Bu uyni boshqa agent band qilgan"', '"locked": "Bu obyektni boshqa agent band qilgan"', 1),
        ('"heading": "Bu ikki e\'lon bitta uymi?"', '"heading": "Bu ikki e\'lon bitta obyektmi?"', 1),
        ('"different": "Boshqa uy"', '"different": "Boshqa obyekt"', 1),
        ('"differentToast": "Boshqa uy sifatida belgilandi"', '"differentToast": "Boshqa obyekt sifatida belgilandi"', 1),
        ('"vacant": "Bo\'sh uylar"', '"vacant": "Faol obyektlar"', 1),
        ('"unassigned": "Taqsimlanmagan uylar:', '"unassigned": "Taqsimlanmagan obyektlar:', 1),
        ('"openProperty": "Uyni ochish"', '"openProperty": "Obyektni ochish"', 1),
        ("barcha uylarni ko'radi", "barcha obyektlarni ko'radi", 1),
        ("ishlatilgani uyda saqlanadi", "ishlatilgani obyektda saqlanadi", 1),
        ('"lockHours": "Qulf muddati (olingan uy)"', '"lockHours": "Qulf muddati (olingan obyekt)"', 1),
        ('"ownerAgent": "Rieltor · {{count}} ta uy"', '"ownerAgent": "Rieltor · {{count}} ta obyekt"', 1),
        # the status buttons now use the status words of the deal (statusKey)
        ('"setActive": "Faol", "setInactive": "Nofaol", ', "", 1),
        ('"availabilityVacant": "Bo\'sh · {{time}}"', '"availabilityVacant": "Bo\'sh · {{time}}", "availabilityOnSale": "Sotuvda · {{time}}"', 1),
        ('"statusVacant": "Bo\'sh" }', '"statusVacant": "Bo\'sh", "statusOnSale": "Sotuvda", "outcomeSale": { "still_available": "Sotuvda — hali bor", "taken": "Sotilgan" } }', 1),
        ('"loadMore": "Yana ko\'rsatish",\n', '"loadMore": "Yana ko\'rsatish",\n    "countBy": { "apartment": "{{count}} ta kvartira", "house": "{{count}} ta uy", "commercial": "{{count}} ta tijorat obyekti" }, "land": "{{value}} sotix", "floorOnly": "{{floor}}-qavat", "floors": "{{count}} qavatli", "perSqm": "{{price}}/m²",\n', 1),
        ('"hasPhotos": "Faqat rasmli"', '"hasPhotos": "Faqat rasmli", "deal": "Bitim turi", "type": "Toifa", "land": "Uchastka, sotix", "landMin": "Uchastka, dan", "landMax": "Uchastka, gacha", "houseKind": "Uy turi", "premiseKind": "Obyekt turi"', 1),
        ('"spec": { "buildingType"', '"spec": { "deal": "Bitim", "type": "Toifa", "floors": "Qavatlar", "land": "Uchastka", "market": "Bozor", "buildingType"', 1),
        ('"status": { "new": "Yangi", "active": "Faol", "inactive": "Nofaol" },\n', '"status": { "new": "Yangi", "active": "Faol", "inactive": "Nofaol" },\n' + NEW_GROUPS["uz"], 1),
    ],
    "ru": [
        ('"properties": "Квартиры"', '"properties": "Объекты"', 1),
        ('"title": "Квартиры", "count": "{{count}} квартир"', '"title": "Объекты", "count": "{{count}} объектов"', 1),
        ('"back": "Квартиры"', '"back": "Объекты"', 1),
        ('"photoAlt": "Фото квартиры"', '"photoAlt": "Фото объекта"', 1),
        ('"duplicateOf": "Эта квартира похожа на другую (сходство {{score}})"', '"duplicateOf": "Этот объект похож на другой (сходство {{score}})"', 1),
        ('"notFound": "Квартира не найдена"', '"notFound": "Объект не найден"', 2),
        ('"property": "Квартира"', '"property": "Объект"', 2),
        ('"locked": "Эту квартиру уже взял другой агент"', '"locked": "Этот объект уже взял другой агент"', 1),
        ('"heading": "Это одна и та же квартира?"', '"heading": "Это один и тот же объект?"', 1),
        ('"different": "Другая квартира"', '"different": "Другой объект"', 1),
        ('"differentToast": "Отмечено как другая квартира"', '"differentToast": "Отмечено как другой объект"', 1),
        ('"vacant": "Свободные квартиры"', '"vacant": "Активные объекты"', 1),
        ('"unassigned": "Нераспределённых квартир:', '"unassigned": "Нераспределённых объектов:', 1),
        ('"openProperty": "Открыть квартиру"', '"openProperty": "Открыть объект"', 1),
        ("видят все квартиры", "видят все объекты", 1),
        ("в карточке квартиры", "в карточке объекта", 1),
        ('"lockHours": "Срок блокировки (занятая квартира)"', '"lockHours": "Срок блокировки (занятый объект)"', 1),
        ('"ownerAgent": "Риелтор · {{count}} квартир"', '"ownerAgent": "Риелтор · {{count}} объектов"', 1),
        ('"setActive": "Свободна", "setInactive": "Сдана", ', "", 1),
        # rent words agree with "объект" now that a property is not always a flat
        ('"availabilityVacant": "Свободна · {{time}}"', '"availabilityVacant": "Свободен · {{time}}", "availabilityOnSale": "В продаже · {{time}}"', 1),
        ('"still_available": "Свободна — ещё есть"', '"still_available": "Свободен — ещё есть"', 1),
        ('"taken": "Сдана"', '"taken": "Сдан"', 2),
        ('"vacant": "Свободна"', '"vacant": "Свободен"', 1),
        ('"statusVacant": "Свободна" }', '"statusVacant": "Свободен", "statusOnSale": "В продаже", "outcomeSale": { "still_available": "В продаже — ещё есть", "taken": "Продан" } }', 1),
        ('"loadMore": "Показать ещё",\n', '"loadMore": "Показать ещё",\n    "countBy": { "apartment": "{{count}} квартир", "house": "{{count}} домов", "commercial": "{{count}} коммерческих объектов" }, "land": "{{value}} сот.", "floorOnly": "{{floor}} этаж", "floors": "{{count}}-этажный", "perSqm": "{{price}}/м²",\n', 1),
        ('"hasPhotos": "Только с фото"', '"hasPhotos": "Только с фото", "deal": "Тип сделки", "type": "Категория", "land": "Участок, сот.", "landMin": "Участок, от", "landMax": "Участок, до", "houseKind": "Тип дома", "premiseKind": "Тип помещения"', 1),
        ('"spec": { "buildingType"', '"spec": { "deal": "Сделка", "type": "Категория", "floors": "Этажность", "land": "Участок", "market": "Рынок", "buildingType"', 1),
        ('"status": { "new": "Новая", "active": "Свободна", "inactive": "Сдана" },\n', '"status": { "new": "Новый", "active": "Свободен", "inactive": "Сдан" },\n' + NEW_GROUPS["ru"], 1),
    ],
}

for lang, edits in EDITS.items():
    path = Path(f"src/shared/i18n/{lang}.json")
    text = path.read_text(encoding="utf-8")
    for old, new, count in edits:
        found = text.count(old)
        assert found == count, f"{lang}: expected {count}x {old!r}, found {found}"
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")
    print(f"{lang}.json: {len(edits)} edits applied")
```

Then `python3 -c "import json; [json.load(open(f'src/shared/i18n/{l}.json')) for l in ('uz','ru')]"` — expected: no error (both still valid JSON).

- [ ] **Step 6: Facts formatter** — create `web/src/entities/property/lib/facts.ts`:

```ts
import type { TFunction } from "i18next";
import { marketKey, subtypeKey } from "@/shared/i18n";
import { formatUsdFromMinor } from "@/shared/lib";
import type { DealType, PropertyType } from "../api";

/**
 * A property's segment and type-specific facts in the API's own (snake_case) shape — what a
 * `PropertyRow`, a `Pin`, a queue item or a duplicates side is mapped into before display.
 */
export interface PropertyFacts {
  property_type: PropertyType;
  deal_type: DealType;
  rooms: number | null;
  floor: number | null;
  total_floors: number | null;
  area_sqm: number | null;
  land_area_sotix: number | null;
  subtypes: string[];
  market: string | null;
}

const LOCALES: Record<string, string> = { uz: "uz-Latn-UZ", ru: "ru-RU" };

/** A plot in sotix — at most two decimals, with the locale's decimal mark ("4,5"). */
export function formatLand(sotix: number, lang: string): string {
  return new Intl.NumberFormat(LOCALES[lang] ?? "uz-Latn-UZ", { maximumFractionDigits: 2 }).format(sotix);
}

/**
 * The facts line under the district, per type (spec 2026-10-18-listing-types): apartment
 * `2-xonali · 4/9 qavat · 60 m²` (+ `yangi bino`/`ikkilamchi` on a sale), house
 * `6-xonali hovli · 180 m² · 2 sotix · 2 qavatli`, commercial `Ofis · 74 m² · 8/10 qavat`.
 * Missing values drop out; callers join the parts with " · ".
 */
export function propertyFacts(p: PropertyFacts, t: TFunction, lang: string): string[] {
  const rooms = p.rooms != null ? t("properties.rooms", { count: p.rooms }) : null;
  const area = p.area_sqm != null ? t("properties.area", { area: Math.round(p.area_sqm) }) : null;
  const floor = p.floor != null && p.total_floors != null
    ? t("properties.floor", { floor: p.floor, total: p.total_floors })
    : p.floor != null ? t("properties.floorOnly", { floor: p.floor }) : null;
  let parts: (string | null)[];
  if (p.property_type === "house") {
    const kind = p.subtypes[0] ? t(subtypeKey(p.subtypes[0])) : null;
    parts = [
      rooms && kind ? `${rooms} ${kind.toLocaleLowerCase()}` : rooms ?? kind,
      area,
      p.land_area_sotix != null ? t("properties.land", { value: formatLand(p.land_area_sotix, lang) }) : null,
      p.total_floors != null ? t("properties.floors", { count: p.total_floors }) : null,
    ];
  } else if (p.property_type === "commercial") {
    const kind = p.subtypes.find((s) => s !== "other");
    parts = [kind ? t(subtypeKey(kind)) : null, area, floor];
  } else {
    const market = p.deal_type === "sale" && p.market && p.market !== "other" ? t(marketKey(p.market)).toLocaleLowerCase() : null;
    parts = [rooms, floor, area, market];
  }
  return parts.filter((x): x is string => x != null);
}

/**
 * "$2 203/m²" — a sale's price per square metre (apartments and commercial; a house's price is
 * mostly its land), or null when it is not a sale or a number is missing.
 */
export function pricePerSqm(
  p: Pick<PropertyFacts, "property_type" | "deal_type" | "area_sqm">,
  priceUsdMinor: number | null,
  t: TFunction,
): string | null {
  if (p.deal_type !== "sale" || p.property_type === "house" || !p.area_sqm || priceUsdMinor == null) return null;
  return t("properties.perSqm", { price: formatUsdFromMinor(Math.round(priceUsdMinor / p.area_sqm)) });
}
```

- [ ] **Step 7: Entity wiring**

`web/src/entities/property/api.ts` — after `export type SortKey = ...` add:

```ts
export type PropertyType = PropertyRow["property_type"];
export type DealType = PropertyRow["deal_type"];
export type SegmentCount = Schemas["SegmentCount"];
```

add to `PropertyQuery` (after `has_photos?: boolean;`):

```ts
  deal?: DealType;
  property_type?: PropertyType;
  land_min?: number;
  land_max?: number;
  subtype?: string[];
```

in `fetchProperties`'s query object add `subtype: query.subtype?.length ? query.subtype : undefined,` after the `renovation:` line; in `fetchPins`'s query object add after `has_photos: query.has_photos,`:

```ts
        deal: query.deal, property_type: query.property_type, land_min: query.land_min, land_max: query.land_max,
        subtype: query.subtype?.length ? query.subtype : undefined,
```

`web/src/entities/property/model.ts` — after `export const $total = ...`:

```ts
/** Properties per type under the current filters minus the type — the counts on the type chips. */
export const $segments = $page.map((p) => p?.segments ?? []);
```

`web/src/entities/property/ui/StatusPill.tsx`:

```tsx
import { useTranslation } from "react-i18next";
import { statusKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import type { DealType, PropertyStatus } from "../api";

const STYLES: Record<PropertyStatus, string> = {
  new: "bg-status-new-bg text-status-new",
  active: "bg-status-active-bg text-status-active",
  inactive: "bg-status-inactive-bg text-status-inactive",
};

/** The status in the words of the deal — "Faol" for a rental is "Sotuvda" for a sale. */
export function StatusPill({ status, deal = "rent", className }: { status: PropertyStatus; deal?: DealType; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold leading-none", STYLES[status], className)}>
      {t(statusKey(status, deal))}
    </span>
  );
}
```

`web/src/entities/property/ui/PropertyTitle.tsx`:

```tsx
import { useTranslation } from "react-i18next";
import { districtKey } from "@/shared/i18n";
import type { PropertyRow } from "../api";
import { propertyFacts } from "../lib/facts";

type TitleRow = Pick<PropertyRow, "district" | "rooms" | "floor" | "total_floors" | "area_sqm" | "property_type" | "deal_type" | "land_area_sotix" | "subtypes" | "market">;

export function PropertyTitle({ row }: { row: TitleRow }) {
  const { t, i18n } = useTranslation();
  return (
    <div>
      <div className="font-semibold">{row.district ? t(districtKey(row.district)) : "—"}</div>
      <div className="text-xs text-muted-foreground">{propertyFacts(row, t, i18n.language).join(" · ")}</div>
    </div>
  );
}
```

`web/src/entities/property/index.ts` — add `$segments` to the model export list, add `DealType, PropertyType, SegmentCount` to the type export list, and add:

```ts
export { formatLand, pricePerSqm, propertyFacts, type PropertyFacts } from "./lib/facts";
```

`web/src/entities/queue/api.ts` — `GET /queue` now answers a page (Task 5), so `fetchQueue`'s last line becomes `.then((page) => page.items.map(mapItem));` (Task 10 builds the paged board on it).

`web/src/features/property/set-status/ui.tsx` — the buttons use the status words of the deal (the `property.setActive`/`setInactive` keys are gone):

```tsx
import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import type { PropertyDetail } from "@/entities/property";
import { statusKey } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { $note, noteChanged, setStatusFx, statusRequested } from "./model";

export function StatusButtons({ property }: { property: Pick<PropertyDetail, "id" | "status" | "deal_type"> }) {
  const { t } = useTranslation();
  const [note, changeNote, request, pending] = useUnit([$note, noteChanged, statusRequested, setStatusFx.pending]);
  const send = (status: "active" | "inactive") => {
    request({ id: property.id, status, note: note.trim() || undefined });
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" disabled={pending || property.status === "active"} onClick={() => send("active")}>{t(statusKey("active", property.deal_type))}</Button>
        <Button size="lg" variant="secondary" disabled={pending || property.status === "inactive"} onClick={() => send("inactive")}>{t(statusKey("inactive", property.deal_type))}</Button>
      </div>
      <Input placeholder={t("property.notePlaceholder")} aria-label={t("property.note")} value={note} onChange={(e) => changeNote(e.target.value)} maxLength={500} />
    </div>
  );
}
```

- [ ] **Step 8: Fixtures and renamed copy in existing tests**

1. Run `cd web && pnpm typecheck`. Every error `Property 'property_type' is missing ...` (or `deal_type`, `segments`) points at a fixture: add `property_type: "apartment", deal_type: "rent", land_area_sotix: null, subtypes: [], market: null` to each `PropertyRow`/`PropertyDetail`/`Pin` literal (the top-level object — not its `listings[]` items, a `ListingOut` has no such fields), and `segments: []` to each `PropertyPage` literal (`{ items: …, total: …, page: …, page_size: … }`). Add `deal_type: "rent"` to the property passed to `StatusButtons` in `features/property/set-status/ui.test.tsx`.
2. `as`-cast fixtures bypass that check but render the new code (`detail.subtypes.filter(…)` would throw on `undefined`): find them with `grep -rln "as PropertyDetail\|as PropertyRow" src --include=*.test.ts --include=*.test.tsx` (`CallBar.test.tsx`'s `base`, `PropertySidebar.test.tsx`'s `base`, `PropertyHeader.test.tsx`'s `richDetail`, `pages/property/index.test.tsx`'s `detail`, …) and add the five fields to each; also to `detailFor` and the inline `/api/v1/properties/p1` JSON in `app/router.test.ts`.
3. Renamed copy: `features/i18n/switch-language/model.test.ts` expects `"Объекты"` / `"Obyektlar"`; in `widgets/app-layout/ui/AppLayout.test.tsx` the sidebar and tab-bar link names become `"Obyektlar"` (the test's own `title="Uylar"` prop and heading may stay); `features/property/filters/ui.test.tsx` `/ta uy/` → `/ta obyekt/`; `pages/properties/ui.test.tsx` `"42 ta uy"` → `"42 ta obyekt"`; `pages/duplicates/index.test.tsx` `"Bu ikki e'lon bitta uymi?"` (both) → `"Bu ikki e'lon bitta obyektmi?"`; `pages/property/index.test.tsx` and `pages/call/index.test.tsx` `"Uy topilmadi"` → `"Obyekt topilmadi"`.

- [ ] **Step 9: Run everything**

Run: `cd web && pnpm typecheck && pnpm test && pnpm i18n:check && pnpm api:check`
Expected: 0 type errors; all tests pass (the new facts/StatusPill tests included); `i18n ok: …`; `api client is current`. Any remaining test failure caused by renamed copy is fixed by expecting the new string.

- [ ] **Step 10: Commit**

```bash
git add web/src/shared web/src/entities/property web/src/features/property/set-status web/src/app/router.test.ts web/src/pages web/src/widgets web/src/features/i18n web/src/features/property/filters/ui.test.tsx
git commit -m "feat(web): segment vocabulary, facts formatter and deal-aware status words"
```

---

### Task 7: Filters — deal/type/land/kind in the URL, the deal-type bar, filters by type

**Files:**
- Modify: `web/src/features/property/filters/model.ts`, `ui.tsx`, `ui/MoreFilters.tsx`, `index.ts`
- Create: `web/src/features/property/filters/ui/DealTypeBar.tsx`, `ui/DealTypeBar.test.tsx`
- Modify: `web/src/pages/properties/ui.tsx`
- Test: `web/src/features/property/filters/model.test.ts` (append + one expectation update), `ui.test.tsx` (append)

**Interfaces:**
- Consumes: Task 6 (`PropertyType`, `DealType`, `$segments`, key helpers, `PropertyQuery` fields).
- Produces (from `@/features/property/filters`): stores `$deal` (`""` = rent, `"sale"`), `$type` (`""` = all, or a type), `$landMin`, `$landMax`, `$subtype` (csv); events `dealChanged: DealType`, `typeChanged: PropertyType | "all"`, `landChanged: {min, max}`, `subtypeToggled: string`; `filtersFor(type: string) → { rooms, buildingType, furnished, floors, land: boolean; kinds: readonly string[] }`; `HOUSE_KINDS`, `PREMISE_KINDS`; component `DealTypeBar`. URL keys `deal`, `type`, `land_min`, `land_max`, `subtype`.

- [ ] **Step 1: Write the failing tests**

In `web/src/features/property/filters/model.test.ts`, add `deal: "rent"` to the expected object in the test `"reads filters from the query string"` (the `$query` now always carries the deal), add `$activeFilterCount` is already imported — extend the import from `./model` with `dealChanged, typeChanged`, and append:

```ts
describe("deal and type", () => {
  beforeAll(() => i18nReady);
  const ok = () => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 20, segments: [] }), { status: 200, headers: { "content-type": "application/json" } })));
  const scopeWithToken = () => fork({ values: [[$tokens, { access: "a", refresh: "r" }]] });

  it("defaults to rent with every type and keeps the URL bare", async () => {
    const scope = scopeWithToken();
    ok();
    const history = await openList(scope);
    expect(scope.getState($query)).toMatchObject({ deal: "rent", property_type: undefined });
    expect(history.location.search).toBe("");
  });

  it("reads deal, type, land and kinds from the URL", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?deal=sale&type=house&land_min=4,5&land_max=8&subtype=cottage,dacha");
    expect(scope.getState($query)).toMatchObject({ deal: "sale", property_type: "house", land_min: 4.5, land_max: 8, subtype: ["cottage", "dacha"] });
  });

  it("writes the segment to the URL and goes back to page 1", async () => {
    const scope = scopeWithToken();
    ok();
    const history = await openList(scope, "/properties?page=3");
    await allSettled(dealChanged, { scope, params: "sale" });
    await allSettled(typeChanged, { scope, params: "commercial" });
    expect(history.location.search).toContain("deal=sale");
    expect(history.location.search).toContain("type=commercial");
    expect(history.location.search).not.toContain("page=3");
  });

  it("switching type clears the filters the new type does not have", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?type=house&land_min=4&subtype=cottage&rooms=3");
    await allSettled(typeChanged, { scope, params: "commercial" });
    expect(scope.getState($query)).toMatchObject({ property_type: "commercial", land_min: undefined, subtype: undefined, rooms: [] });
    await allSettled(notFirstFloorToggled, { scope });
    await allSettled(typeChanged, { scope, params: "house" });
    expect(scope.getState($query).not_first_floor).toBeUndefined();
  });

  it("switching deal clears only the price range", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?price_min=300&price_max=900&district=chilonzor");
    await allSettled(dealChanged, { scope, params: "sale" });
    expect(scope.getState($query)).toMatchObject({ deal: "sale", price_min: undefined, price_max: undefined, district: ["chilonzor"] });
  });

  it("counts a land range as one active filter and the kinds as one", async () => {
    const scope = scopeWithToken();
    ok();
    await openList(scope, "/properties?type=house&land_min=4&land_max=8&subtype=cottage,dacha");
    expect(scope.getState($activeFilterCount)).toBe(2);
  });
});
```

Create `web/src/features/property/filters/ui/DealTypeBar.test.tsx`:

```tsx
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { $page } from "@/entities/property";
import { i18nReady } from "@/shared/i18n";
import { $deal, $type } from "../model";
import { DealTypeBar } from "./DealTypeBar";

const PAGE = {
  items: [], total: 0, page: 1, page_size: 20,
  segments: [{ property_type: "apartment" as const, count: 12 }, { property_type: "house" as const, count: 3 }],
};

describe("DealTypeBar", () => {
  beforeAll(() => i18nReady);

  it("switches deal and type, and counts each type under the other filters", async () => {
    const scope = fork({ values: [[$page, PAGE]] });
    render(<Provider value={scope}><DealTypeBar /></Provider>);
    const deal = screen.getByRole("group", { name: "Bitim turi" });
    expect(within(deal).getByRole("button", { name: "Ijara" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(deal).getByRole("button", { name: "Sotuv" }));
    expect(scope.getState($deal)).toBe("sale");
    const types = screen.getByRole("group", { name: "Toifa" });
    expect(within(types).getByRole("button", { name: /^Hammasi/ })).toHaveTextContent("15");
    expect(within(types).getByRole("button", { name: /^Tijorat/ })).toHaveTextContent("0");
    await userEvent.click(within(types).getByRole("button", { name: /^Uy/ }));
    expect(scope.getState($type)).toBe("house");
    expect(within(types).getByRole("button", { name: /^Uy/ })).toHaveAttribute("aria-pressed", "true");
  });
});
```

Append to `web/src/features/property/filters/ui.test.tsx` (extend imports: `$deal, $type` from `./model`, `FilterBar` from `./ui`):

```tsx
describe("filter rail by type", () => {
  beforeAll(() => i18nReady);

  it("shows land and house kinds for houses, without the floor switches", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$type, "house"]] })}><FilterBar /></Provider>);
    expect(screen.getByRole("textbox", { name: "Uchastka, dan" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Uy turi" })).getByRole("button", { name: "Kottej" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Xonalar" })).toBeInTheDocument();
    expect(screen.queryByText("Birinchi qavat emas")).not.toBeInTheDocument();
  });

  it("shows premise kinds for commercial, without rooms or building type", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$type, "commercial"]] })}><FilterBar /></Provider>);
    expect(within(screen.getByRole("group", { name: "Obyekt turi" })).getByRole("button", { name: "Ofis" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Xonalar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Bino turi" })).not.toBeInTheDocument();
    expect(screen.getByText("Birinchi qavat emas")).toBeInTheDocument();
  });

  it("labels the statuses in the words of a sale", () => {
    render(<Provider value={fork({ values: [[$meta, META], [$deal, "sale"]] })}><FilterBar /></Provider>);
    expect(within(screen.getByRole("group", { name: "Holat" })).getByRole("button", { name: "Sotuvda" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && pnpm vitest run src/features/property/filters`
Expected: FAIL — `dealChanged` is not exported, `./DealTypeBar` missing, "Uchastka, dan" not found.

- [ ] **Step 3: Model** — in `web/src/features/property/filters/model.ts`:

1. Import line: `import { $total, fetchPinsFx, fetchPropertiesFx, type DealType, type PropertyQuery, type PropertyStatus, type PropertyType, type SortKey } from "@/entities/property";`
2. After `const POSTED_WITHIN = ...`:

```ts
const PROPERTY_TYPES: PropertyType[] = ["apartment", "house", "commercial"];
/** Each type's own kinds — the "Uy turi" / "Obyekt turi" chips. */
export const HOUSE_KINDS = ["house", "cottage", "part", "dacha", "townhouse"] as const;
export const PREMISE_KINDS = ["office", "shop", "salon", "restaurant", "warehouse", "building", "building_part", "free_purpose", "industrial", "maf", "recreation", "other"] as const;
```

3. After `export const filtersCleared = createEvent();`:

```ts
/** The segment (spec 2026-10-18-listing-types): Ijara | Sotuv and the type chips. */
export const dealChanged = createEvent<DealType>();
export const typeChanged = createEvent<PropertyType | "all">();
export const landChanged = createEvent<{ min: string; max: string }>();
export const subtypeToggled = createEvent<string>();
```

4. After the `$page` store line:

```ts
// The segment is stored the way the URL holds it — "" is rent / every type, so a plain visit
// writes nothing. Clearing the filters keeps it: it is where the user is, not a filter on it.
export const $deal = createStore("").on(dealChanged, (_, d) => (d === "sale" ? "sale" : "")).reset(routes.properties.closed);
export const $type = createStore("").on(typeChanged, (_, t) => (t === "all" ? "" : t)).reset(routes.properties.closed);
export const $landMin = createStore("").on(landChanged, (_, p) => p.min).reset([filtersCleared, routes.properties.closed]);
export const $landMax = createStore("").on(landChanged, (_, p) => p.max).reset([filtersCleared, routes.properties.closed]);
// each type has kinds of its own, so a type change always clears them
export const $subtype = createStore("").on(subtypeToggled, toggle).reset([filtersCleared, routes.properties.closed, typeChanged]);
```

5. After the `$hasPhotos` store line:

```ts
interface TypeFilters { rooms: boolean; buildingType: boolean; furnished: boolean; floors: boolean; land: boolean; kinds: readonly string[] }

/** Which filter groups a type has ("" = every type) — the rail, the sheet and the dialog show only these. */
export function filtersFor(type: string): TypeFilters {
  return {
    rooms: type !== "commercial",
    buildingType: type !== "commercial",
    furnished: type !== "commercial",
    floors: type !== "house",
    land: type === "house",
    kinds: type === "house" ? HOUSE_KINDS : type === "commercial" ? PREMISE_KINDS : [],
  };
}

// A filter the new type does not have would keep narrowing the list invisibly (a land range on
// apartments returns nothing), so switching type clears what no longer applies. Switching deal
// clears the price: rent and sale prices differ about a hundredfold.
const typeDrops = (group: "rooms" | "buildingType" | "furnished" | "floors" | "land") =>
  sample({ clock: typeChanged, filter: (t) => !filtersFor(t === "all" ? "" : t)[group] });
$rooms.reset(typeDrops("rooms"));
$buildingType.reset(typeDrops("buildingType"));
$furnished.reset(typeDrops("furnished"));
const floorsDropped = typeDrops("floors");
$floorMin.reset(floorsDropped);
$floorMax.reset(floorsDropped);
$notFirstFloor.reset(floorsDropped);
$notTopFloor.reset(floorsDropped);
const landDropped = typeDrops("land");
$landMin.reset(landDropped);
$landMax.reset(landDropped);
$priceMin.reset(dealChanged);
$priceMax.reset(dealChanged);
```

6. Replace `$activeFilterCount`:

```ts
/** The phone "Filtrlar" button's badge: every filter that is set — each rail filter (a price or a
 * land range counts once) plus the "More filters" dialog's own (`$advancedCount`). The segment
 * (deal, type) is not a filter: it sits in its own bar. */
export const $activeFilterCount = combine(
  {
    district: $district, rooms: $rooms, status: $status, source: $source, ownerOnly: $ownerOnly, removed: $removed, q: $q,
    buildingType: $buildingType, notFirstFloor: $notFirstFloor, notTopFloor: $notTopFloor, hasPhotos: $hasPhotos, subtype: $subtype,
    priceMin: $priceMin, priceMax: $priceMax, landMin: $landMin, landMax: $landMax, advanced: $advancedCount,
  },
  ({ priceMin, priceMax, landMin, landMax, advanced, ...rest }) =>
    Object.values(rest).filter((v) => v !== "").length
    + (priceMin !== "" || priceMax !== "" ? 1 : 0)
    + (landMin !== "" || landMax !== "" ? 1 : 0)
    + advanced,
);
```

7. Add `dealChanged, typeChanged, landChanged, subtypeToggled` to the `clock` array of the page-reset `sample`.
8. After `const int = ...`:

```ts
/** A non-negative decimal for a land bound — "4,5" and "4.5" sotix alike; anything else is no bound. */
const ufloat = (s: string): number | undefined => {
  const n = Number(s.replace(",", "."));
  return s !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};
```

9. In `$query`'s source object add `deal: $deal, type: $type, landMin: $landMin, landMax: $landMax, subtype: $subtype,`; in its result object add after `has_photos: …,`:

```ts
    deal: f.deal === "sale" ? "sale" : "rent",
    property_type: (PROPERTY_TYPES as string[]).includes(f.type) ? (f.type as PropertyType) : undefined,
    land_min: ufloat(f.landMin),
    land_max: ufloat(f.landMax),
    subtype: f.subtype ? f.subtype.split(",") : undefined,
```

10. In `querySync`'s `source` add `deal: $deal, type: $type, land_min: $landMin, land_max: $landMax, subtype: $subtype,`.

- [ ] **Step 4: The deal-type bar** — create `web/src/features/property/filters/ui/DealTypeBar.tsx`:

```tsx
import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { $segments, type PropertyType } from "@/entities/property";
import { dealKey, propertyTypeKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { $deal, $type, dealChanged, typeChanged } from "../model";

const TYPES: (PropertyType | "all")[] = ["all", "apartment", "house", "commercial"];

/**
 * The segment switch above the results (mockup "Obyektlar"): Ijara | Sotuv, then the type chips
 * with how many properties each type has under the other filters — counts from `lg` up only,
 * so the four chips fit one row on a phone.
 */
export function DealTypeBar() {
  const { t } = useTranslation();
  const [deal, type, segments, onDeal, onType] = useUnit([$deal, $type, $segments, dealChanged, typeChanged]);
  const count = (key: PropertyType | "all") =>
    key === "all" ? segments.reduce((n, s) => n + s.count, 0) : segments.find((s) => s.property_type === key)?.count ?? 0;
  const currentDeal = deal === "sale" ? "sale" : "rent";
  const currentType = type || "all";
  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
      <div role="group" aria-label={t("properties.filters.deal")} className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1 lg:w-60">
        {(["rent", "sale"] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={currentDeal === d}
            onClick={() => onDeal(d)}
            className={cn("h-10 rounded-lg text-[15px] lg:h-9", currentDeal === d ? "bg-primary font-bold text-white" : "font-semibold text-muted-foreground hover:bg-accent/50")}
          >
            {t(dealKey(d))}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("properties.filters.type")} className="flex gap-2 overflow-x-auto">
        {TYPES.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={currentType === key}
            onClick={() => onType(key)}
            className={cn("inline-flex h-10 flex-none items-center gap-2 rounded-full border px-3.5 text-sm", currentType === key ? "border-primary bg-accent font-bold text-accent-foreground" : "border-line bg-surface font-medium")}
          >
            {t(propertyTypeKey(key))}
            <span className="num hidden text-xs text-muted-foreground lg:inline">{count(key).toLocaleString("en-US").replace(/,/g, " ")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 5: The rail by type** — in `web/src/features/property/filters/ui.tsx`:

1. Imports: add `countKey, subtypeKey` to the `@/shared/i18n` import; add `$deal, $landMax, $landMin, $subtype, $type, filtersFor, landChanged, subtypeToggled` to the `./model` import.
2. In `FilterBar`, extend the first `useUnit` with `$deal, $type, $landMin, $landMax, $subtype` (destructured as `deal, type, landMin, landMax, subtype`) and the second with `landChanged, subtypeToggled` (as `onLand, onSubtype`); below them add:

```tsx
  const applies = filtersFor(type);
  const kindsLabel = t(type === "house" ? "properties.filters.houseKind" : "properties.filters.premiseKind");
```

3. Wrap the rooms section in `{applies.rooms && (…)}` and the building-type section in `{applies.buildingType && (…)}`; wrap the two floor switches (`notFirstFloor`, `notTopFloor` labels) in `{applies.floors && (<>…</>)}`.
4. Right after the rooms section, add:

```tsx
      {applies.land && (
        <FilterSection label={t("properties.filters.land")}>
          <div className="flex items-center gap-2">
            <Input inputMode="decimal" placeholder={t("properties.filters.priceMin")} value={landMin} onChange={(e) => onLand({ min: e.target.value, max: landMax })} aria-label={t("properties.filters.landMin")} />
            <Input inputMode="decimal" placeholder={t("properties.filters.priceMax")} value={landMax} onChange={(e) => onLand({ min: landMin, max: e.target.value })} aria-label={t("properties.filters.landMax")} />
          </div>
        </FilterSection>
      )}

      {applies.kinds.length > 0 && (
        <FilterSection label={kindsLabel}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={kindsLabel}>
            {applies.kinds.map((k) => (
              <button key={k} type="button" className={chip(has(subtype, k))} aria-pressed={has(subtype, k)} onClick={() => onSubtype(k)}>{t(subtypeKey(k))}</button>
            ))}
          </div>
        </FilterSection>
      )}
```

5. Status chips: `{t(statusKey(s, deal === "sale" ? "sale" : "rent"))}`.
6. The rail's results button and `ResultsBar`'s count: `t(countKey(type), { count: total })` (in `ResultsBar` read `$type` too: `const [total, sort, view, type] = useUnit([$total, $sort, $view, $type]);`).

In `web/src/features/property/filters/ui/MoreFilters.tsx`: import `$type, filtersFor` from `../model`, read `const applies = filtersFor(useUnit($type));`, wrap the floor-range block in `{applies.floors && (…)}` and the furnished block in `{applies.furnished && (…)}`.

In `web/src/features/property/filters/index.ts` add:

```ts
export { DealTypeBar } from "./ui/DealTypeBar";
export { $deal, $type, $landMin, $landMax, $subtype, dealChanged, typeChanged, landChanged, subtypeToggled, filtersFor, HOUSE_KINDS, PREMISE_KINDS } from "./model";
```

In `web/src/pages/properties/ui.tsx`: import `DealTypeBar` with the other filters exports and render `<DealTypeBar />` as the first child of `AppLayout`, above the `grid` div.

- [ ] **Step 6: Run the tests**

Run: `cd web && pnpm vitest run src/features/property src/pages/properties`
Expected: all pass.

- [ ] **Step 7: Gates and commit**

Run: `cd web && pnpm check` — expected exit 0.

```bash
git add web/src/features/property/filters web/src/pages/properties/ui.tsx
git commit -m "feat(web): rent/sale and type switch with per-type filters"
```

---

### Task 8: Cards and map popups per type

**Files:**
- Modify: `web/src/widgets/property-card-list/ui/PropertyCardList.tsx`, `web/src/widgets/property-map/ui/PropertyMap.tsx`, `web/src/pages/properties/ui.tsx`
- Test: `web/src/widgets/property-card-list/ui/PropertyCardList.test.tsx`, `web/src/widgets/property-map/ui/PropertyMap.test.tsx` (append)

**Interfaces:**
- Consumes: Task 6 (`propertyFacts`, `pricePerSqm`, `StatusPill deal`, `propertyTypeKey`), Task 7 (`$type`).
- Produces: `PropertyCardList({ rows, className?, showType? })` — `showType` puts the type on each photo (the page passes it in "Hammasi").

- [ ] **Step 1: Write the failing tests** — append to `PropertyCardList.test.tsx` inside its `describe`:

```tsx
  it("shows a sale's total with its price per m², not a monthly rent", () => {
    const sale = { ...row, deal_type: "sale" as const, status: "active" as const, price_usd_min_minor: 6609500, area_sqm: 30 };
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[sale]} /></RouterProvider></Provider>);
    expect(screen.getByText("$66 095")).toBeInTheDocument();
    expect(screen.getByText("$2 203/m²")).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
    expect(screen.getByText("Sotuvda")).toBeInTheDocument();
  });

  it("names each card's type when every type is listed", () => {
    const house = { ...row, property_type: "house" as const, rooms: 6, floor: null, total_floors: 2, area_sqm: 180, land_area_sotix: 6, subtypes: ["house"] };
    render(<Provider value={fork()}><RouterProvider router={router}><PropertyCardList rows={[house]} showType /></RouterProvider></Provider>);
    expect(screen.getByText("Uy")).toBeInTheDocument();
    expect(screen.getByText("6-xonali hovli · 180 m² · 6 sotix · 2 qavatli")).toBeInTheDocument();
  });
```

Append to `PropertyMap.test.tsx`:

```tsx
test("a sale pin's popup shows its total and price per m², not a monthly rent", async () => {
  await mount([{ ...PIN_A, deal_type: "sale", price_usd_min_minor: 6609500, area_sqm: 30 }]);
  await waitForMap();
  const innerFeature = { getId: () => "p1" };
  const clusterFeature = {
    get: (key: string) => (key === "features" ? [innerFeature] : undefined),
    getGeometry: () => ({ getCoordinates: () => [0, 0] }),
  };
  forEachFeatureAtPixel.mockImplementation((_pixel: unknown, cb: (f: unknown) => unknown) => cb(clusterFeature));
  act(() => { getHandler("click")({ pixel: [10, 10] }); });
  expect(screen.getByText("$66 095")).toBeInTheDocument();
  expect(screen.getByText("$2 203/m²")).toBeInTheDocument();
  expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && pnpm vitest run src/widgets/property-card-list src/widgets/property-map`
Expected: FAIL — "/ oy" still shown, no "$2 203/m²", no type label.

- [ ] **Step 3: Cards** — in `PropertyCardList.tsx`:

1. Imports: `import { OwnerBadge, pricePerSqm, PropertyTitle, StatusPill, type PropertyRow } from "@/entities/property";` and `import { kindKey, propertyTypeKey } from "@/shared/i18n";`.
2. Signature: `export function PropertyCardList({ rows, className, showType = false }: { rows: PropertyRow[]; className?: string; showType?: boolean })`; doc comment: add "`showType` names each card's type on its photo — for the mixed "Hammasi" list."
3. Inside the `rows.map`, after `approxUzs`: `const perSqm = pricePerSqm(row, row.price_usd_min_minor, t);`
4. In the photo block, after the gradient `div`:

```tsx
              {showType && <span className="absolute left-2 top-2 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-ink">{t(propertyTypeKey(row.property_type))}</span>}
```

5. Replace the `/ oy` span with

```tsx
                {row.deal_type === "sale"
                  ? perSqm && <span className="num text-xs font-semibold text-muted-foreground">{perSqm}</span>
                  : <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
```

6. `<StatusPill status={row.status} deal={row.deal_type} />`.

In `pages/properties/ui.tsx`: read `$type` (import from `@/features/property/filters`) — `const [rows, pending, view, type] = useUnit([$rows, $listPending, $view, $type]);` — and render `<PropertyCardList rows={rows} showType={type === ""} />`.

- [ ] **Step 4: Map popups** — in `PropertyMap.tsx`:

1. Import `pricePerSqm, propertyFacts` from `@/entities/property` (with `$pins, $pinsPending, StatusPill, type Pin`).
2. Replace the `pinAttrs` helper:

```tsx
  /** The pin's facts line — the same per-type wording as the cards. */
  const pinAttrs = (pin: Pin) => propertyFacts(pin, t, i18n.language).join(" · ");
```

3. In `renderPopup`, after the `approxUzs` constant add `const perSqm = pricePerSqm(pin, pin.price_usd_min_minor, t);`, and replace the `/ oy` span with

```tsx
                      {pin.deal_type === "sale"
                        ? perSqm && <span className="num text-xs font-semibold text-muted-foreground">{perSqm}</span>
                        : <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
```

4. Both `<StatusPill status={pin.status} />` become `<StatusPill status={pin.status} deal={pin.deal_type} />`.

- [ ] **Step 5: Run the tests, gates, commit**

Run: `cd web && pnpm vitest run src/widgets src/pages/properties` — expected: all pass. Then `pnpm check` — exit 0.

```bash
git add web/src/widgets/property-card-list web/src/widgets/property-map web/src/pages/properties/ui.tsx
git commit -m "feat(web): per-type facts and sale prices on cards and map popups"
```

---

### Task 9: Property page per type

**Files:**
- Modify: `web/src/widgets/property-header/ui/PropertyHeader.tsx`, `SpecGrid.tsx`, `PropertySidebar.tsx`, `CallBar.tsx`
- Modify: `web/src/widgets/status-timeline/ui/StatusTimeline.tsx`
- Modify: `web/src/pages/property/ui.tsx`
- Test: `web/src/widgets/property-header/ui/PropertyHeader.test.tsx`, `PropertySidebar.test.tsx`, `CallBar.test.tsx`, `web/src/pages/property/index.test.tsx` (append/update)

**Interfaces:**
- Consumes: Task 6 (`propertyFacts`, `pricePerSqm`, `formatLand`, key helpers, `StatusPill deal`, `StatusButtons` deal words).
- Produces: `StatusTimeline({ events, deal? })`; the page's back link carries `?deal=sale&type=<type>` (`deal` only for a sale).

- [ ] **Step 1: Write the failing tests**

`PropertyHeader.test.tsx` — replace the test `"hides the spec grid and location card when every new field is empty"` with

```tsx
  it("shows only the segment in the spec grid, and no location card, when every other field is empty", () => {
    render(<PropertyHeader detail={bareDetail} />);
    expect(screen.getByText("Xususiyatlar")).toBeInTheDocument(); // property.specs header
    expect(screen.getByText("Bitim")).toBeInTheDocument();
    expect(screen.getByText("Ijara")).toBeInTheDocument();
    expect(screen.queryByText("G'ishtli")).not.toBeInTheDocument();
    expect(screen.queryByText(/Joylashuv/)).not.toBeInTheDocument(); // property.location header
    expect(screen.queryByText("Mock Map")).not.toBeInTheDocument();
  });
```

and append:

```tsx
  it("titles and describes a house for sale by its own facts", () => {
    const house = { ...richDetail, property_type: "house", deal_type: "sale", rooms: 6, floor: null, total_floors: 2, area_sqm: 180, land_area_sotix: 6, subtypes: ["cottage"], renovation: null, district: "mirobod" } as PropertyDetail;
    render(<PropertyHeader detail={house} />);
    expect(screen.getByRole("heading", { name: "6-xonali kottej, 180 m², 6 sotix, 2 qavatli — Mirobod" })).toBeInTheDocument();
    expect(screen.getByText("Uy · Kottej")).toBeInTheDocument();
    expect(screen.getByText("Qavatlar")).toBeInTheDocument();
    expect(screen.getByText("Uchastka")).toBeInTheDocument();
    expect(screen.getByText("Sotuv")).toBeInTheDocument();
  });
```

`PropertySidebar.test.tsx` — append:

```tsx
  it("prices a sale in total and per m², and offers the sale statuses", () => {
    mount({ ...base, deal_type: "sale", area_sqm: 30, price_usd_min_minor: 6609500 } as PropertyDetail);
    expect(screen.getByText("$66 095")).toBeInTheDocument();
    expect(screen.getByText("$2 203/m²")).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sotuvda" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sotilgan" })).toBeInTheDocument();
  });
```

`CallBar.test.tsx` — append:

```tsx
  it("shows a sale's price without a monthly unit", () => {
    render(<CallBar detail={{ ...base, deal_type: "sale" }} />);
    expect(screen.getByText("$450")).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
  });
```

`pages/property/index.test.tsx` — append:

```tsx
  it("leads back to the list of the property's own segment", () => {
    mount({ ...detail, property_type: "house", deal_type: "sale" } as PropertyDetail);
    // the sidebar's nav link is called "Obyektlar" too — the back link is the one with a query
    const hrefs = screen.getAllByRole("link", { name: "Obyektlar" }).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/properties?deal=sale&type=house");
  });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && pnpm vitest run src/widgets/property-header src/pages/property`
Expected: FAIL — no "Bitim" cell, "/ oy" shown for a sale, back link without a query.

- [ ] **Step 3: Implement**

`PropertyHeader.tsx`: change the entity import to `import { propertyFacts, type PropertyDetail } from "@/entities/property";` and replace the `titleParts` computation:

```tsx
  // "3-xonali, 54 m², Evroremont — Chilonzor" for a flat; a house or a commercial premise reads
  // best as its own facts ("6-xonali hovli, 180 m², 6 sotix — Mirobod").
  const titleParts = detail.property_type === "apartment"
    ? [
        detail.rooms != null ? t("properties.rooms", { count: detail.rooms }) : null,
        detail.area_sqm != null ? t("properties.area", { area: Math.round(detail.area_sqm) }) : null,
        detail.renovation != null ? t(renovationKey(detail.renovation)) : null,
      ].filter((p): p is string => p != null)
    : propertyFacts(detail, t, i18n.language);
```

`SpecGrid.tsx` — full new version:

```tsx
import { useTranslation } from "react-i18next";
import { formatLand, type PropertyDetail } from "@/entities/property";
import { bathroomTypeKey, buildingTypeKey, dealKey, marketKey, propertyTypeKey, renovationKey, subtypeKey } from "@/shared/i18n";

/** `attributes` is a loose `{[key: string]: unknown}` bag — narrow the one field we read. */
function bathroomTypeOf(listing: PropertyDetail["listings"][number] | undefined): string | null {
  const value = listing?.attributes?.["bathroom_type"];
  return typeof value === "string" ? value : null;
}

/**
 * The OLX-style characteristics grid. The segment (Bitim, Toifa with the kinds) is always known;
 * every other cell is omitted when its value is null, and a house shows its storeys instead of a
 * floor.
 */
export function SpecGrid({ detail }: { detail: PropertyDetail }) {
  const { t, i18n } = useTranslation();
  const bathroomType = bathroomTypeOf(detail.listings[0]);
  const kinds = detail.subtypes.filter((s) => s !== "other").map((s) => t(subtypeKey(s)));

  const cells: { key: string; label: string; value: string }[] = [
    { key: "deal", label: t("property.spec.deal"), value: t(dealKey(detail.deal_type)) },
    { key: "type", label: t("property.spec.type"), value: [t(propertyTypeKey(detail.property_type)), ...kinds].join(" · ") },
  ];
  if (detail.rooms != null) cells.push({ key: "rooms", label: t("property.attrs.rooms"), value: t("properties.rooms", { count: detail.rooms }) });
  if (detail.property_type === "house") {
    if (detail.total_floors != null) cells.push({ key: "floors", label: t("property.spec.floors"), value: String(detail.total_floors) });
  } else if (detail.floor != null && detail.total_floors != null) {
    cells.push({ key: "floor", label: t("property.attrs.floor"), value: `${detail.floor}/${detail.total_floors}` });
  }
  if (detail.area_sqm != null) cells.push({ key: "area", label: t("property.attrs.area"), value: t("properties.area", { area: Math.round(detail.area_sqm) }) });
  if (detail.land_area_sotix != null) cells.push({ key: "land", label: t("property.spec.land"), value: t("properties.land", { value: formatLand(detail.land_area_sotix, i18n.language) }) });
  if (detail.market != null && detail.market !== "other") cells.push({ key: "market", label: t("property.spec.market"), value: t(marketKey(detail.market)) });
  if (detail.building_type != null) cells.push({ key: "buildingType", label: t("property.spec.buildingType"), value: t(buildingTypeKey(detail.building_type)) });
  if (detail.renovation != null) cells.push({ key: "renovation", label: t("property.spec.renovation"), value: t(renovationKey(detail.renovation)) });
  if (detail.year_built != null) cells.push({ key: "yearBuilt", label: t("property.spec.yearBuilt"), value: String(detail.year_built) });
  if (detail.is_furnished != null) cells.push({ key: "furnished", label: t("property.spec.furnished"), value: t(detail.is_furnished ? "property.yes" : "property.no") });
  if (bathroomType != null) cells.push({ key: "bathroom", label: t("property.spec.bathroom"), value: t(bathroomTypeKey(bathroomType)) });

  return (
    <div className="flex flex-col gap-2.5 rounded-card border border-line bg-surface p-3.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("property.specs")}</span>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line-soft bg-line-soft">
        {cells.map((c) => (
          <div key={c.key} className="flex flex-col gap-0.5 bg-surface p-3">
            <span className="text-[11px] text-muted-foreground">{c.label}</span>
            <span className="num text-sm font-semibold">{c.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
```

`PropertySidebar.tsx`: import `pricePerSqm` (with `OwnerBadge, StatusPill, type PropertyDetail`); add `const perSqm = pricePerSqm(detail, detail.price_usd_min_minor, t);` with the other locals; replace the `/ oy` span with

```tsx
            {detail.deal_type === "sale"
              ? perSqm && <span className="num text-sm font-semibold text-muted-foreground">{perSqm}</span>
              : <span className="text-sm font-semibold text-muted-foreground">{t("property.perMonth")}</span>}
```

and use `<StatusPill status={detail.status} deal={detail.deal_type} />`.

`CallBar.tsx`: `{detail.deal_type !== "sale" && <span className="text-xs font-semibold text-muted-foreground">{t("property.perMonth")}</span>}`.

`StatusTimeline.tsx`: signature `export function StatusTimeline({ events, deal = "rent" }: { events: StatusEvent[]; deal?: DealType })` (import `type DealType` from `@/entities/property`), and `t(statusKey(e.to_status, deal))`.

`pages/property/ui.tsx`: before `return`, add

```tsx
  // back to the list of this property's own segment ("Sotuv · Uy"), not to the default one
  const backQuery: Record<string, string> = detail ? { ...(detail.deal_type === "sale" ? { deal: "sale" } : {}), type: detail.property_type } : {};
```

give the back `Link` `query={backQuery}`, and render `<StatusTimeline events={detail.status_events} deal={detail.deal_type} />`.

- [ ] **Step 4: Run the tests, gates, commit**

Run: `cd web && pnpm vitest run src/widgets src/pages/property src/features/property` — expected: all pass. Then `pnpm check` — exit 0.

```bash
git add web/src/widgets/property-header web/src/widgets/status-timeline web/src/pages/property
git commit -m "feat(web): property page per type — title, specs, sale price and statuses"
```

---

### Task 10: Queue and call screens per type, on the server-paged board

**Files:**
- Modify: `web/src/entities/queue/api.ts`, `model.ts`, `lib.ts`, `index.ts`
- Modify: `web/src/entities/call/api.ts` (`outcomeKey`)
- Modify: `web/src/app/router.ts`
- Modify: `web/src/pages/queue/ui.tsx`, `web/src/pages/queue/ui/QueueCard.tsx`
- Modify: `web/src/pages/call/ui.tsx`, `web/src/pages/call/ui/CallHeader.tsx`, `web/src/features/call/log-result/ui.tsx`
- Modify: `web/src/shared/i18n/uz.json`, `ru.json` (drop the now-unused `call.rooms`, `call.attrs`, `queue.attrs`)
- Test: `web/src/entities/queue/model.test.ts`, `web/src/pages/queue/ui.test.tsx`, `web/src/pages/call/index.test.tsx`, `web/src/features/call/log-result/model.test.ts`

**Interfaces:**
- Consumes: Task 5's `GET /queue` page and fields; Task 6 helpers (`propertyFacts`, `dealKey`, `propertyTypeKey`).
- Produces:
  - `QueueItem` gains `propertyType`, `dealType`, `subtypes: string[]`, `landAreaSotix: number | null`, `market: string | null`; `rooms`/`floor`/`totalFloors`/`areaSqm` become `number | null`.
  - `@/entities/queue`: `QueueQuery { scope; deal: "all"|"rent"|"sale"; type: "all"|"apartment"|"house"|"commercial"; offset }`, `QueueCounts`, `QueuePage { items, counts }`, `QUEUE_PAGE_SIZE = 50`, `MY_WORK: QueueQuery`; `fetchQueue(query)`; stores `$scope`, `$dealFilter`, `$typeFilter`, `$counts`, `$items`; events `scopeChanged`, `dealFilterChanged`, `typeFilterChanged`, `queueRequested`, `moreRequested`; effects `fetchQueueFx(query)`, `fetchMoreFx(query)`; `factsOf(item)` in the `PropertyFacts` shape.
  - `outcomeKey(o, deal = "rent")`; `LogResultForm({ queueItemId, deal? })`.

- [ ] **Step 1: Write the failing tests**

`web/src/entities/queue/model.test.ts` — replace the file's head and its first and last tests so it reads:

```ts
import { allSettled, fork } from "effector";
import { $counts, $items, dealFilterChanged, fetchMoreFx, fetchQueueFx, moreRequested, released, releaseFx, scopeChanged, take, takeFx, typeFilterChanged } from "./model";
import type { QueueItem, QueuePage, QueueQuery } from "./api";

const base: QueueItem = {
  id: "x", propertyId: "x", district: "chilonzor", subArea: "Qatortol", rooms: 2, floor: 3, totalFloors: 9,
  areaSqm: 54, priceUsd: 450, availability: { status: "unknown", at: new Date().toISOString() },
  owner: { phone: "", classification: "unknown" }, lastActivity: { text: "", at: new Date().toISOString() },
  state: { kind: "new" }, source: "olx",
  propertyType: "apartment", dealType: "rent", subtypes: [], landAreaSotix: null, market: null,
};
const item = (over: Partial<QueueItem>): QueueItem => ({ ...base, ...over });
const page = (items: QueueItem[]): QueuePage => ({ items, counts: { today: items.length, retry: 0, all: items.length } });
const BOARD: QueueQuery = { scope: "today", deal: "all", type: "all", offset: 0 };

describe("queue model", () => {
  it("fetchQueueFx replaces $items and $counts from the API", async () => {
    const scope = fork({ handlers: [[fetchQueueFx, async () => page([item({ id: "a" }), item({ id: "b" })])]] });
    await allSettled(fetchQueueFx, { scope, params: BOARD });
    expect(scope.getState($items).map((i) => i.id)).toEqual(["a", "b"]);
    expect(scope.getState($counts)).toEqual({ today: 2, retry: 0, all: 2 });
  });

  it("a tab or segment change reloads the first page of that board", async () => {
    const asked: QueueQuery[] = [];
    const scope = fork({ handlers: [[fetchQueueFx, async (q: QueueQuery) => { asked.push(q); return page([]); }]] });
    await allSettled(scopeChanged, { scope, params: "retry" });
    await allSettled(dealFilterChanged, { scope, params: "sale" });
    await allSettled(typeFilterChanged, { scope, params: "house" });
    expect(asked.at(-1)).toEqual({ scope: "retry", deal: "sale", type: "house", offset: 0 });
  });

  it("moreRequested appends the next page without repeating an item", async () => {
    const asked: QueueQuery[] = [];
    const scope = fork({
      values: [[$items, [item({ id: "a" }), item({ id: "b" })]]],
      handlers: [[fetchMoreFx, async (q: QueueQuery) => { asked.push(q); return page([item({ id: "b" }), item({ id: "c" })]); }]],
    });
    await allSettled(moreRequested, { scope });
    expect(asked).toEqual([{ ...BOARD, offset: 2 }]);
    expect(scope.getState($items).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
```

keep the existing `take` test unchanged, and in the `released` test make the handler `[fetchQueueFx, async () => page([])]`.

`web/src/pages/queue/ui.test.tsx` — replace the head of the file through `mount`, keep the first test, and change the second:

```tsx
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "atomic-router-react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { createMemoryHistory } from "history";
import { sessionRestored, type User } from "@/entities/session";
import { i18nReady } from "@/shared/i18n";
import { router } from "@/shared/router";
import { $counts, $items, fetchMoreFx, fetchQueueFx, MOCK_QUEUE, QUEUE_PAGE_SIZE, type QueueItem, type QueuePage, type QueueQuery } from "@/entities/queue";
import { QueuePage as QueueScreen } from "./ui";

const agent: User = { id: "u1", phone: "+998900000001", name: "Aziz", role: "agent", locale: "uz" };

/** Stands in for GET /queue: the server filters, counts and pages; the page shows what it is sent. */
function serveQueue(all: QueueItem[], { scope, deal, type, offset }: QueueQuery): QueuePage {
  const segment = all.filter((i) => (deal === "all" || i.dealType === deal) && (type === "all" || i.propertyType === type));
  const retry = segment.filter((i) => i.state.kind === "retry");
  const today = segment.filter((i) => i.state.kind !== "retry");
  const board = scope === "retry" ? retry : scope === "today" ? today : segment;
  return { items: board.slice(offset, offset + QUEUE_PAGE_SIZE), counts: { today: today.length, retry: retry.length, all: segment.length } };
}

async function mount(all: QueueItem[] = MOCK_QUEUE) {
  const first = serveQueue(all, { scope: "today", deal: "all", type: "all", offset: 0 });
  const serve = async (query: QueueQuery) => serveQueue(all, query);
  const scope = fork({ values: [[$items, first.items], [$counts, first.counts]], handlers: [[fetchQueueFx, serve], [fetchMoreFx, serve]] });
  await allSettled(sessionRestored, { scope, params: agent });
  await allSettled(router.setHistory, { scope, params: createMemoryHistory({ initialEntries: ["/queue"] }) });
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <QueueScreen />
      </RouterProvider>
    </Provider>,
  );
  return scope;
}
```

In the existing test `"the Qayta tab filters the list down to the retry example only"`, the list now comes from the server, so wait for it: `expect(await screen.findAllByRole("button", { name: /Qayta urinish/ })).toHaveLength(3);`.

Append inside the `describe`:

```tsx
  it("asks the server for the chosen segment and labels each card with it", async () => {
    const houseForSale: QueueItem = {
      ...MOCK_QUEUE[1]!, id: "2001", propertyId: "pr-2001", district: "bektemir", subArea: "Markaz",
      rooms: 6, floor: null, totalFloors: 1, areaSqm: null, priceUsd: 100143,
      propertyType: "house", dealType: "sale", subtypes: ["house"], landAreaSotix: 6, market: null,
    };
    await mount([...MOCK_QUEUE, houseForSale]);
    await userEvent.click(within(screen.getByRole("group", { name: "Bitim turi" })).getByRole("button", { name: "Sotuv" }));
    expect(await screen.findByText("Uy · Sotuv")).toBeInTheDocument();
    expect(screen.getByText("6-xonali hovli · 6 sotix · 1 qavatli")).toBeInTheDocument();
    expect(screen.getByText("$100 143")).toBeInTheDocument();
    expect(screen.queryByText("$450")).not.toBeInTheDocument(); // the rentals are gone
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bugun · 1" })).toBeInTheDocument();
  });

  it("brings the next page on demand — the board is far bigger than one page", async () => {
    const many = Array.from({ length: QUEUE_PAGE_SIZE + 5 }, (_, n) => ({ ...MOCK_QUEUE[1]!, id: `n${n}`, propertyId: `n${n}` }));
    await mount(many);
    const takeButtons = () => screen.getAllByRole("button", { name: /Olish va qo'ng'iroq qilish/ });
    expect(takeButtons()).toHaveLength(QUEUE_PAGE_SIZE);
    await userEvent.click(screen.getByRole("button", { name: "Yana ko'rsatish" }));
    await waitFor(() => expect(takeButtons()).toHaveLength(QUEUE_PAGE_SIZE + 5));
    expect(screen.queryByRole("button", { name: "Yana ko'rsatish" })).not.toBeInTheDocument();
  });

  it("says a claimed sale is on sale, not vacant", async () => {
    await mount([{ ...MOCK_QUEUE[0]!, dealType: "sale" }]);
    expect(screen.getByText(/^Sotuvda · /)).toBeInTheDocument();
  });
```

`web/src/pages/call/index.test.tsx` — give `mount` an `items` parameter (`async function mount(path: string, meta: Meta | null = META_WITH_FX, items = MOCK_QUEUE)`), use it for `$items`, make the handler `[fetchQueueFx, async () => ({ items, counts: { today: 0, retry: 0, all: 0 } })]`, and append:

```tsx
  it("speaks of a sale in the outcomes and the price", async () => {
    await mount("/queue/1042", META_WITH_FX, MOCK_QUEUE.map((i) => (i.id === "1042" ? { ...i, dealType: "sale" as const } : i)));
    expect(screen.getByRole("button", { name: "Sotuvda — hali bor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sotilgan" })).toBeInTheDocument();
    expect(screen.queryByText("/ oy")).not.toBeInTheDocument();
  });
```

`web/src/features/call/log-result/model.test.ts` — the handler becomes `[fetchQueueFx, async () => ({ items: MOCK_QUEUE, counts: { today: 0, retry: 0, all: 0 } })]`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd web && pnpm vitest run src/entities/queue src/pages/queue src/pages/call src/features/call`
Expected: FAIL — `$counts`/`fetchMoreFx`/`moreRequested` are not exported; no "Bitim turi" group; rent outcome labels.

- [ ] **Step 3: Queue entity**

`web/src/entities/queue/api.ts`:

1. In `QueueItem`, change `rooms`, `floor`, `totalFloors`, `areaSqm` to `number | null` and add after `source: QueueSource;`:

```ts
  propertyType: Schemas["QueueItemOut"]["property_type"];
  dealType: Schemas["QueueItemOut"]["deal_type"];
  subtypes: string[];
  landAreaSotix: number | null;
  market: string | null;
```

2. Above `buildMockQueue`:

```ts
/** Every mock item is a rent apartment — the segment all of these fixtures were written for. */
const RENT_APARTMENT: Pick<QueueItem, "propertyType" | "dealType" | "subtypes" | "landAreaSotix" | "market"> = {
  propertyType: "apartment", dealType: "rent", subtypes: [], landAreaSotix: null, market: null,
};
```

and add `...RENT_APARTMENT,` to every item object in `buildMockQueue`.

3. In `mapItem`: `rooms: o.rooms, floor: o.floor, totalFloors: o.total_floors, areaSqm: o.area_sqm,` and after `source: o.source,`:

```ts
    propertyType: o.property_type,
    dealType: o.deal_type,
    subtypes: o.subtypes,
    landAreaSotix: o.land_area_sotix,
    market: o.market,
```

and drop "rooms/floor/area" from its doc comment (only `district` still collapses, to "").

4. Replace `export type QueueScope = ...` and `fetchQueue`:

```ts
export type QueueScope = "all" | "today" | "retry";
export type QueueDealFilter = "all" | QueueItem["dealType"];
export type QueueTypeFilter = "all" | QueueItem["propertyType"];

/** One board: a tab and a segment, from `offset` on. */
export interface QueueQuery {
  scope: QueueScope;
  deal: QueueDealFilter;
  type: QueueTypeFilter;
  offset: number;
}

export type QueueCounts = Schemas["QueueCountsOut"];

export interface QueuePage {
  items: QueueItem[];
  counts: QueueCounts;
}

/** How many cards one request brings: the board holds tens of thousands of items. */
export const QUEUE_PAGE_SIZE = 50;

/** The unfiltered Bugun board, which starts with the agent's own claims. */
export const MY_WORK: QueueQuery = { scope: "today", deal: "all", type: "all", offset: 0 };

export function fetchQueue({ scope, deal, type, offset }: QueueQuery): Promise<QueuePage> {
  return unwrap(api.GET("/api/v1/queue", {
    params: {
      query: {
        scope,
        deal: deal === "all" ? undefined : deal,
        property_type: type === "all" ? undefined : type,
        limit: QUEUE_PAGE_SIZE,
        offset,
      },
    },
  })).then((page) => ({ items: page.items.map(mapItem), counts: page.counts }));
}
```

`web/src/entities/queue/model.ts` — replace everything above `toastErrorFx` with:

```ts
import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { toast } from "sonner";
import { fetchQueue, releaseItem, takeItem, type QueueCounts, type QueueDealFilter, type QueueItem, type QueueScope, type QueueTypeFilter } from "./api";
import { isApiProblem } from "@/shared/api";
import { i18n, problemKey } from "@/shared/i18n";

/** Load one page of a board. */
export const fetchQueueFx = createEffect(fetchQueue);
export const fetchMoreFx = createEffect(fetchQueue);
export const $queuePending = fetchQueueFx.pending;
/** Claim an item (POST take); the effect rejects with a 409 `queue.locked` problem if another
 * agent already holds it. */
export const takeFx = createEffect(takeItem);
/** Release my claim (POST release); also invoked after a call is logged. */
export const releaseFx = createEffect(releaseItem);

/** "Olish va qo'ng'iroq" / "Qayta urinish" — claim the item (features/queue/take then navigates). */
export const take = createEvent<string>();
/** A call was logged for an item (features/call/log-result) — release its lock. */
export const released = createEvent<string>();

/** The board the agent is looking at. The server filters and pages it, so these stores are
 * requests, not view state: any change reloads the first page. */
export const scopeChanged = createEvent<QueueScope>();
export const dealFilterChanged = createEvent<QueueDealFilter>();
export const typeFilterChanged = createEvent<QueueTypeFilter>();
/** Reload the current board — wired to /queue opening in app/router.ts. */
export const queueRequested = createEvent();
/** "Yana ko'rsatish": the next page of the current board. */
export const moreRequested = createEvent();

export const $scope = createStore<QueueScope>("today").on(scopeChanged, (_, s) => s);
export const $dealFilter = createStore<QueueDealFilter>("all").on(dealFilterChanged, (_, d) => d);
export const $typeFilter = createStore<QueueTypeFilter>("all").on(typeFilterChanged, (_, t) => t);
const $board = combine({ scope: $scope, deal: $dealFilter, type: $typeFilter });

export const $counts = createStore<QueueCounts>({ today: 0, retry: 0, all: 0 })
  .on([fetchQueueFx.doneData, fetchMoreFx.doneData], (_, page) => page.counts);

export const $items = createStore<QueueItem[]>([])
  .on(fetchQueueFx.doneData, (_, page) => page.items)
  // the queue moves while the agent reads, so a next page can repeat an item already shown
  .on(fetchMoreFx.doneData, (items, page) => [...items, ...page.items.filter((i) => !items.some((x) => x.id === i.id))])
  .on(takeFx.doneData, (items, taken) => items.map((i) => (i.id === taken.id ? taken : i)));

sample({ clock: take, target: takeFx });
sample({ clock: released, target: releaseFx });
// re-sync from the server after a release, or after a take that lost the race (409)
sample({
  clock: [queueRequested, scopeChanged, dealFilterChanged, typeFilterChanged, releaseFx.done, takeFx.fail],
  source: $board,
  fn: (board) => ({ ...board, offset: 0 }),
  target: fetchQueueFx,
});
sample({
  clock: moreRequested,
  source: { board: $board, items: $items },
  fn: ({ board, items }) => ({ ...board, offset: items.length }),
  target: fetchMoreFx,
});
```

and add `fetchMoreFx.failData` to the `clock` of the toast `sample`.

`web/src/entities/queue/lib.ts` — import `type QueueItem` from `./api` and add:

```ts
/** The item's facts in the shape `propertyFacts` (entities/property) reads. */
export function factsOf(item: QueueItem) {
  return {
    property_type: item.propertyType,
    deal_type: item.dealType,
    rooms: item.rooms,
    floor: item.floor,
    total_floors: item.totalFloors,
    area_sqm: item.areaSqm,
    land_area_sotix: item.landAreaSotix,
    subtypes: item.subtypes,
    market: item.market,
  };
}
```

`web/src/entities/queue/index.ts`:

```ts
export { fetchQueueFx, fetchMoreFx, takeFx, releaseFx, released, take, scopeChanged, dealFilterChanged, typeFilterChanged, queueRequested, moreRequested, $items, $counts, $scope, $dealFilter, $typeFilter, $queuePending } from "./model";
export { fetchQueue, takeItem, releaseItem, MOCK_QUEUE, MY_WORK, QUEUE_PAGE_SIZE, type QueueCounts, type QueueDealFilter, type QueuePage, type QueueQuery, type QueueScope, type QueueTypeFilter } from "./api";
export type { AvailabilityStatus, OwnerClassification, QueueActivity, QueueAvailability, QueueItem, QueueOwner, QueueSource, QueueState, QueueStateKind } from "./api";
export { factsOf, formatTime, ownerLine, relativeLabel } from "./lib";
```

`web/src/app/router.ts` — import `fetchQueueFx, MY_WORK, queueRequested` from `@/entities/queue` and replace the queue `sample`:

```ts
// load the agent's board whenever /queue opens; the call screen looks its item up among the
// agent's own claims, which lead the unfiltered Bugun board whatever tab is selected
sample({ clock: authorized.queue.opened, target: queueRequested });
sample({ clock: authorized.call.opened, fn: () => MY_WORK, target: fetchQueueFx });
```

`web/src/entities/call/api.ts` — replace `outcomeKey`:

```ts
/** The outcome in the words of the deal: "still available" is "Sotuvda" for a sale, "taken" "Sotilgan". */
export const outcomeKey = (o: CallOutcome, deal: string = "rent"): string =>
  deal === "sale" && (o === "still_available" || o === "taken") ? `call.outcomeSale.${o}` : `call.outcome.${o}`;
```

- [ ] **Step 4: Queue screen** — `web/src/pages/queue/ui/QueueCard.tsx`:

1. Imports: add `import { propertyFacts } from "@/entities/property";`, add `factsOf` to the `@/entities/queue` import, add `dealKey, propertyTypeKey` to the `@/shared/i18n` import.
2. Replace the district/attrs block:

```tsx
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t(propertyTypeKey(item.propertyType))} · {t(dealKey(item.dealType))}</div>
        <div className="font-semibold tracking-tight">{t(districtKey(item.district))}, {item.subArea}</div>
        <div className="text-xs text-muted-foreground">{propertyFacts(factsOf(item), t, lang).join(" · ")}</div>
      </div>
```

3. The price unit: `{item.dealType !== "sale" && <span className="text-xs text-muted-foreground">{t("queue.perMonth")}</span>}`.
4. The vacancy chip text: `{t(item.dealType === "sale" ? "queue.availabilityOnSale" : "queue.availabilityVacant", { time: relativeLabel(item.availability.at, lang, t) })}`.

`web/src/pages/queue/ui.tsx` — replace the imports, drop `Tab` and `visibleFor`, and replace the body:

```tsx
import { useUnit } from "effector-react";
import { useTranslation } from "react-i18next";
import { $counts, $dealFilter, $items, $queuePending, $scope, $typeFilter, dealFilterChanged, fetchMoreFx, moreRequested, scopeChanged, typeFilterChanged, type QueueDealFilter, type QueueScope, type QueueTypeFilter } from "@/entities/queue";
import { $user } from "@/entities/session";
import { dealKey, propertyTypeKey } from "@/shared/i18n";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";
import { AppLayout } from "@/widgets/app-layout";
import { QueueCard } from "./ui/QueueCard";

const TAB_KEYS: Record<QueueScope, string> = { today: "queue.tabs.today", retry: "queue.tabs.retry", all: "queue.tabs.all" };
const DEALS: QueueDealFilter[] = ["all", "rent", "sale"];
const TYPES: QueueTypeFilter[] = ["all", "apartment", "house", "commercial"];
const DATE_LOCALES: Record<string, string> = { uz: "uz-Latn-UZ", ru: "ru-RU" };
```

(`headerDate` stays as it is.)

```tsx
export function QueuePage() {
  const { t, i18n } = useTranslation();
  const [items, counts, scope, deal, type, user, pending, morePending] = useUnit([$items, $counts, $scope, $dealFilter, $typeFilter, $user, $queuePending, fetchMoreFx.pending]);
  const [onScope, onDeal, onType, onMore] = useUnit([scopeChanged, dealFilterChanged, typeFilterChanged, moreRequested]);

  return (
    <AppLayout title={t("nav.queue")}>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-xl font-extrabold tracking-tight">{t("queue.heading")}</h2>
        <p className="text-sm text-muted-foreground">{t("queue.dateAgent", { date: headerDate(i18n.language), agent: user?.name ?? "" })}</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {(Object.keys(TAB_KEYS) as QueueScope[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={scope === key}
            aria-label={`${t(TAB_KEYS[key])} · ${counts[key]}`}
            onClick={() => onScope(key)}
            className={cn(
              "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors",
              scope === key ? "border-primary bg-primary text-primary-foreground" : "border-line bg-surface text-muted-foreground hover:bg-surface-soft",
            )}
          >
            {t(TAB_KEYS[key])}
            <span className={cn("num rounded-full px-2 py-0.5 text-[11px]", scope === key ? "bg-primary-foreground/20 text-primary-foreground" : "bg-surface-soft text-muted-foreground")}>{counts[key]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label={t("properties.filters.deal")} className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-1 sm:w-80">
          {DEALS.map((d) => (
            <button key={d} type="button" aria-pressed={deal === d} onClick={() => onDeal(d)} className={cn("h-9 rounded-lg text-sm", deal === d ? "bg-accent font-bold text-accent-foreground" : "font-semibold text-muted-foreground")}>
              {t(dealKey(d))}
            </button>
          ))}
        </div>
        <div role="group" aria-label={t("properties.filters.type")} className="flex flex-wrap gap-2">
          {TYPES.map((k) => (
            <button key={k} type="button" aria-pressed={type === k} onClick={() => onType(k)} className={cn("inline-flex h-9 items-center rounded-full border px-3.5 text-sm", type === k ? "border-primary bg-accent font-bold text-accent-foreground" : "border-line bg-surface font-medium")}>
              {t(propertyTypeKey(k))}
            </button>
          ))}
        </div>
      </div>

      {pending && items.length === 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-card" />)}
        </div>
      ) : items.length === 0 ? (
        <p className="p-6 text-center text-muted-foreground">{t("app.empty")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => <QueueCard key={item.id} item={item} />)}
        </div>
      )}

      {items.length > 0 && items.length < counts[scope] && (
        <Button type="button" variant="outline" className="self-center" disabled={morePending} onClick={() => onMore()}>{t("properties.loadMore")}</Button>
      )}
    </AppLayout>
  );
}
```

- [ ] **Step 5: Call screen** — `web/src/pages/call/ui/CallHeader.tsx`:

1. Imports: `import { propertyFacts } from "@/entities/property";`, `factsOf` from `@/entities/queue` (next to `type QueueItem`).
2. Inside the component: `const facts = propertyFacts(factsOf(item), t, lang);`
3. Title line: `{t(districtKey(item.district))}, {item.subArea}{facts[0] && ` · ${facts[0]}`} · #{item.id}`.
4. The `call.perMonth` span only when `item.dealType !== "sale"`.
5. Replace the `call.attrs` line with `{facts.length > 0 && <div className="text-sm text-muted-foreground">{facts.join(" · ")}</div>}`.

`web/src/features/call/log-result/ui.tsx`: signature `export function LogResultForm({ queueItemId, deal = "rent" }: { queueItemId: string; deal?: "rent" | "sale" })`; `statusLabel` becomes

```tsx
  const statusLabel = t(resultingStatus === "vacant" ? (deal === "sale" ? "call.statusOnSale" : "call.statusVacant") : outcomeKey(outcome!, deal));
```

and the outcome buttons render `{t(outcomeKey(o, deal))}`.

`web/src/pages/call/ui.tsx`: `<LogResultForm queueItemId={item.id} deal={item.dealType} />`.

- [ ] **Step 6: Drop the unused keys** — run once from `web/` (a script outside the repo, like Task 6):

```python
from pathlib import Path
EDITS = {
    "uz": [
        (', "rooms": "{{count}}-xonali", "attrs": "{{rooms}}-xonali · {{floor}}/{{total}} qavat · {{area}} m²", "perMonth"', ', "perMonth"', 1),
        ('"perMonth": "/ oy", "attrs": "{{rooms}}-xonali · {{floor}}/{{total}} qavat · {{area}} m²" }', '"perMonth": "/ oy" }', 1),
    ],
    "ru": [
        (', "rooms": "{{count}}-комн.", "attrs": "{{rooms}}-комн. · {{floor}}/{{total}} этаж · {{area}} м²", "perMonth"', ', "perMonth"', 1),
        ('"perMonth": "/ мес", "attrs": "{{rooms}}-комн. · {{floor}}/{{total}} этаж · {{area}} м²" }', '"perMonth": "/ мес" }', 1),
    ],
}
for lang, edits in EDITS.items():
    path = Path(f"src/shared/i18n/{lang}.json")
    text = path.read_text(encoding="utf-8")
    for old, new, count in edits:
        assert text.count(old) == count, (lang, old)
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")
```

Then `grep -rn '"call.rooms"\|"call.attrs"\|"queue.attrs"\|call\.rooms\|call\.attrs\|queue\.attrs' src` — expected: no matches.

- [ ] **Step 7: Run the tests, gates, commit**

Run: `cd web && pnpm vitest run src/pages/queue src/pages/call src/entities src/features/call src/features/queue src/app` — expected: all pass. Then `pnpm check` — exit 0.

```bash
git add web/src/entities/queue web/src/entities/call web/src/app/router.ts web/src/pages/queue web/src/pages/call web/src/features/call web/src/shared/i18n
git commit -m "feat(web): queue and call screens per type, on the server-paged board"
```

---

### Task 11: Duplicates per type and the final gates

**Files:**
- Modify: `web/src/entities/duplicate/api.ts`, `web/src/entities/duplicate/index.ts`, `web/src/entities/duplicate/model.test.ts`
- Modify: `web/src/pages/duplicates/ui/ListingCard.tsx`, `web/src/pages/duplicates/ui/QueuePanel.tsx`
- Modify: `web/src/pages/dashboard/ui/RecheckCard.tsx`
- Test: `web/src/pages/duplicates/index.test.tsx` (append)

**Interfaces:**
- Consumes: Task 5 fields on `DuplicateSideOut`; Task 6 `propertyFacts`.
- Produces: `DuplicateListingSide` gains `propertyType`, `dealType`, `subtypes`, `landAreaSotix`, `market`; `rooms`/`floor`/`totalFloors`/`areaSqm` become `number | null`; `factsOf(side)` (entities/duplicate) returns the `PropertyFacts` shape.

- [ ] **Step 1: Write the failing test** — append to `pages/duplicates/index.test.tsx`, inside its `describe`:

```tsx
  it("describes commercial premises by their own facts", () => {
    const office = { propertyType: "commercial" as const, dealType: "rent" as const, rooms: null, floor: 1, totalFloors: 4, areaSqm: 47, subtypes: ["shop"], landAreaSotix: null, market: null };
    const first = MOCK_PAIRS[0]!;
    mount([{ ...first, a: { ...first.a, ...office }, b: { ...first.b, ...office } }, ...MOCK_PAIRS.slice(1)]);
    // both sides of the featured pair
    expect(screen.getAllByText(/Do'kon · 47 m² · 1\/4 qavat/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/0-xonali/)).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd web && pnpm vitest run src/pages/duplicates`
Expected: FAIL (TS: unknown properties on the side; or the facts line is missing).

- [ ] **Step 3: Implement**

`entities/duplicate/api.ts`:

1. In `DuplicateListingSide`, change `rooms`, `floor`, `totalFloors`, `areaSqm` to `number | null`, and add after `photos: string[];`:

```ts
  propertyType: Schemas["DuplicateSideOut"]["property_type"];
  dealType: Schemas["DuplicateSideOut"]["deal_type"];
  subtypes: string[];
  landAreaSotix: number | null;
  market: string | null;
```

2. Above `MOCK_PAIRS`:

```ts
/** Every mock side is a rent apartment — the segment these fixtures were written for. */
const RENT_APARTMENT: Pick<DuplicateListingSide, "propertyType" | "dealType" | "subtypes" | "landAreaSotix" | "market"> = {
  propertyType: "apartment", dealType: "rent", subtypes: [], landAreaSotix: null, market: null,
};
```

and add `...RENT_APARTMENT,` to all ten mock side objects (`a:` and `b:` of each pair).
3. `mapSide`: `rooms: s.rooms, floor: s.floor, totalFloors: s.total_floors, areaSqm: s.area_sqm,` and after `photos: s.photos,`:

```ts
    propertyType: s.property_type,
    dealType: s.deal_type,
    subtypes: s.subtypes,
    landAreaSotix: s.land_area_sotix,
    market: s.market,
```

4. After `mapSide`, add and export from `entities/duplicate/index.ts`:

```ts
/** The side's facts in the shape `propertyFacts` (entities/property) reads. */
export function factsOf(side: DuplicateListingSide) {
  return {
    property_type: side.propertyType,
    deal_type: side.dealType,
    rooms: side.rooms,
    floor: side.floor,
    total_floors: side.totalFloors,
    area_sqm: side.areaSqm,
    land_area_sotix: side.landAreaSotix,
    subtypes: side.subtypes,
    market: side.market,
  };
}
```

`entities/duplicate/model.test.ts`: add `propertyType: "apartment", dealType: "rent", subtypes: [], landAreaSotix: null, market: null` to `side`.

`pages/duplicates/ui/ListingCard.tsx`: add `import { propertyFacts } from "@/entities/property";` and `factsOf` to the `@/entities/duplicate` import, and replace the price/attributes line with

```tsx
      <div className="text-sm">
        <span className="num font-semibold">{formatUsdFromMinor(listing.priceUsdMinor)}</span>
        {" · "}
        {propertyFacts(factsOf(listing), t, i18n.language).join(" · ")}
      </div>
```

`pages/duplicates/ui/QueuePanel.tsx`: same imports; replace `{t("properties.rooms", { count: pair.a.rooms })}` with `{propertyFacts(factsOf(pair.a), t, i18n.language)[0] ?? "—"}` (take `i18n` from `useTranslation()` there if the component does not yet).

`pages/dashboard/ui/RecheckCard.tsx` (a commercial premise has no rooms; the API sends null, mapped to 0): replace ` · {t("properties.rooms", { count: item.rooms })}` with `{item.rooms > 0 && <> · {t("properties.rooms", { count: item.rooms })}</>}`.

- [ ] **Step 4: Final gates**

Run: `cd web && pnpm check` — expected exit 0 (typecheck 0 errors, steiger at its current warnings, all tests, `i18n ok`, `api client is current`, build).
Run the backend gates (Global Constraints) — expected green.

- [ ] **Step 5: Commit**

```bash
git add web/src/entities/duplicate web/src/pages/duplicates web/src/pages/dashboard/ui/RecheckCard.tsx
git commit -m "feat(web): duplicates compare per type; no rooms line for premises without rooms"
```

---

### Task 12: Roll out — merge, deploy, add the five sources, verify

Run by the controller (not a subagent): it pushes to GitHub and changes production, so **each of push and deploy needs the user's explicit OK** at the time.

- [ ] **Step 1: With the user's OK** — commit the work on `listing-types` (one commit per task, using the Commit steps above), merge into `main` (fast-forward), `git push origin main`.
- [ ] **Step 2: Deploy** (ssh alias `realtor-vps`; `C="docker compose -f deploy/docker-compose.yml --env-file .env"` in `/srv/realtor-app`):
  1. `git fetch && git reset --hard origin/main` on the server (its tree must be clean first — verify with `git status --short`).
  2. `$C build api worker caddy`.
  3. `$C stop -t 5 worker` (no crawl writes during the migration), `$C up -d api` — wait for healthy; `$C logs api | grep -i "alembic\|0010"` shows the upgrade to 0010.
  4. `$C up -d caddy worker`.
- [ ] **Step 3: Add the sources**, inside the api container (`$C exec -T api python -m app.cli add-source olx <url> --name <name> --property-type <t> --deal-type <d>`):

  | name | url | type | deal |
  |---|---|---|---|
  | olx-apartment-sale | https://www.olx.uz/nedvizhimost/kvartiry/prodazha/tashkent/ | apartment | sale |
  | olx-house-rent | https://www.olx.uz/nedvizhimost/doma/arenda-dolgosrochnaya/tashkent/ | house | rent |
  | olx-house-sale | https://www.olx.uz/nedvizhimost/doma/prodazha/tashkent/ | house | sale |
  | olx-commercial-rent | https://www.olx.uz/nedvizhimost/kommercheskie-pomeshcheniya/arenda/tashkent/ | commercial | rent |
  | olx-commercial-sale | https://www.olx.uz/nedvizhimost/kommercheskie-pomeshcheniya/prodazha/tashkent/ | commercial | sale |

- [ ] **Step 4: Stagger the first runs** (a never-run source runs first and each first run is a full 25-page walk): `UPDATE sources SET next_run_at = now() + interval '<n> hour' WHERE name = '<name>'` with n = 0, 1, 2, 3, 4 in the order above.
- [ ] **Step 5: Verify** — over the following hours: `SELECT s.name, r.started_at, r.found, r.new, r.failed, r.error FROM crawl_runs r JOIN sources s ON s.id = r.source_id ORDER BY r.started_at DESC LIMIT 20`; `SELECT property_type, deal_type, count(*) FROM properties GROUP BY 1, 2 ORDER BY 1, 2`; `olx-rent` keeps running between the new sources; the app shows each segment (Ijara/Sotuv × Kvartira/Uy/Tijorat) with plausible facts and counts; the queue opens in about a second (it took 34 s before Task 5).
- [ ] **Step 6: Record** — update the memory file `realtor-app-deployment.md` (six sources, staggering) and the ledger.
