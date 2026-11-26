# Listing types: rent/sale × apartment/house/commercial — design

**Date:** 2026-10-18 · **Status:** approved by the user (mockup reviewed, "lets start implementation")
**Mockup (clickable):** https://claude.ai/artifact/2Mig3Q6rsUTwvLFkb5p7RE

## Goal

Today the app knows one kind of listing: a long-term apartment for rent (OLX category 1147).
Add **houses** and **commercial premises** (the user's "buildings" — OLX "Коммерческие
помещения": offices, shops, warehouses, standalone buildings), each **for rent and for sale**,
so the team works six segments with the same core loop: fetch everything, dedupe, check
availability by message/call, re-check.

## Scope and rules

- Six segments = OLX Tashkent categories (ids from OLX's own category tree):

  | | rent | sale |
  |---|---|---|
  | apartment (Kvartira) | 1147 `kvartiry/arenda-dolgosrochnaya` (existing) | 13 `kvartiry/prodazha` |
  | house (Uy) | 330 `doma/arenda-dolgosrochnaya` | 18 `doma/prodazha` |
  | commercial (Tijorat) | 11 `kommercheskie-pomeshcheniya/arenda` | 14 `kommercheskie-pomeshcheniya/prodazha` |

  Out of scope: land, garages, daily rent, exchange, other cities.
- One CRM, one queue: every segment uses the same statuses, queue, call log, duplicates.
- Existing stack and conventions (FSD, Effector, shadcn, i18next uz+ru parity, `pnpm check`,
  `make lint`/mypy/pytest); no workarounds. Outreach sending stays gated off.
- Crawl load is bounded by OLX itself: a category lists only its newest ~1000 ads
  (25 pages; `totalElements` caps at 1000), so a new category costs ~1000 detail fetches once,
  then only new ads. Photos stay hotlink-only on production (`CRAWL_DOWNLOAD_PHOTOS=false`).

## Data model

New columns on **`listings`** and **`properties`** (migration `0010`):

| column | type | meaning |
|---|---|---|
| `property_type` | `varchar(16) not null default 'apartment'` | `apartment` · `house` · `commercial` |
| `deal_type` | `varchar(8) not null default 'rent'` | `rent` · `sale` |
| `land_area_sotix` | `float null` | house plot, in sotix (1 sotix = 100 m²) |
| `subtypes` | `varchar(24)[] not null default '{}'` | house kind or commercial premise kinds |
| `market` | `varchar(16) null` | apartments for sale: `new_building` · `secondary` |

Plus `ix_properties_deal_type_property_type`. Every existing row is a rent apartment, which is
exactly what the defaults say — no backfill needed. `recompute` copies all five from the best
listing (a property's listings always share type and deal, see dedupe).

Vocabularies (codes; labels live in i18n):
- house `subtypes`: `house` (Дом) · `cottage` · `part` (Часть дома) · `dacha` · `townhouse`
- commercial `subtypes` (OLX lets sellers tick several): `office` · `shop` · `salon` ·
  `restaurant` · `warehouse` · `building` (Отдельно стоящие здания) · `building_part` ·
  `free_purpose` · `industrial` · `maf` · `recreation` · `other`

## Ingestion

- **OLX parser** (`adapters/olx/state.py`):
  - `ad.category.id` → `(property_type, deal_type)` through the table above; any other
    category leaves both unset.
  - `plot` → `land_area_sotix`: the value is sotix; above 100 it is m² (sellers mix units) and
    is divided by 100.
  - `private_house_type` → house subtype; `premise_type` (comma-separated) → commercial subtypes;
    `type_of_market` → `market`. Matched like the existing vocabularies (substring of
    `translit(value)`, first match wins).
  - Houses use different keys for shared fields: `house_repairs` → `renovation`,
    `furnished_house` → `is_furnished`. `house_type` (wall material) already maps to
    `building_type`. Also add "avtorsk" (Авторский проект, the most common OLX renovation value)
    to `designer`.
- **Fallback:** a payload without a type (Telegram, a pasted ad outside the six categories)
  takes `source.config.property_type` / `deal_type`, else `apartment` / `rent`.
- **Sources:** five new OLX sources, one per category URL
  (`https://www.olx.uz/nedvizhimost/<path>/tashkent/`), created with
  `app.cli add-source olx <url> --name … --property-type … --deal-type …` (new options, stored in
  `config`). The existing `olx-rent` needs no change (defaults = apartment/rent).
- **Pasted links:** `ingest_url` attributes the ad to the enabled OLX source whose config
  matches the ad's type and deal (missing config = apartment/rent), so the crawl of that
  category later updates the same raw row instead of storing a duplicate.

## Dedupe

`find_candidates` only proposes properties with the **same `property_type` and `deal_type`**:
the same flat offered for rent and for sale stays two properties (different price and status
meaning), and a realtor's shared phone never pulls an office into an apartment's review.

## Statuses

Unchanged values (`new`/`active`/`inactive`); the labels depend on the deal:

| | new | active | inactive |
|---|---|---|---|
| rent | Yangi / Новый | Faol / Свободен | Nofaol / Сдан |
| sale | Yangi / Новый | Sotuvda / В продаже | Sotilgan / Продан |

Call outcomes follow: `still_available` = "Sotuvda — hali bor" for sale, `taken` = "Sotilgan".
The server-composed queue activity text uses "sotuvda ekan" / "sotilgan" for sale.

## API

- `PropertyRow`, `PinOut`, `QueueItemOut`, `DuplicateSideOut` gain `property_type`, `deal_type`,
  `land_area_sotix`, `subtypes`, `market`.
- `/properties`, `/properties/pins` gain filters `deal`, `property_type`, `land_min`/`land_max`
  (sotix), `subtype` (any-of). The two endpoints share one filter dependency.
- `PropertyPage` gains `segments: [{property_type, count}]` — properties per type under the same
  filters minus `property_type` — the counts on the type chips, in the same round trip as the
  list (no extra request per filter change).
- `GET /queue` is filtered and paged by the server: `scope`, `deal`, `property_type`, `limit`
  (1–100, default 50), `offset` → `{items, counts: {today, retry, all}}`, the agent's own claims
  first. Loading every member at once took 34 s and 735 MB on production at 13 028 items, and
  the new categories multiply that.

## Web

- **Naming:** the section becomes **Obyektlar / Объекты** (nav, title, back links); "Uy" is now
  one of the types. Generic "uy"/"квартира" copy elsewhere becomes "obyekt"/"объект".
- **Deal + type bar** above the results (both layouts): a two-segment **Ijara | Sotuv** switch
  (default Ijara) and chips **Hammasi · Kvartira · Uy · Tijorat** (counts from `segments`, shown
  from `lg` up). Both live in the URL (`deal=sale`, `type=house`), like every filter; the
  property page's back link returns to the property's own segment.
- **Filters by type** (rail and phone sheet show only what applies):

  | filter | Hammasi | Kvartira | Uy | Tijorat |
  |---|---|---|---|---|
  | rooms · building type · furnished | ✓ | ✓ | ✓ | — |
  | floor range · not first/top floor | ✓ | ✓ | — | ✓ |
  | land (sotix) | — | — | ✓ | — |
  | kind (Uy turi / Obyekt turi) | — | — | ✓ | ✓ |
  | everything else | ✓ | ✓ | ✓ | ✓ |

  Changing the type clears filters that do not apply to the new one (kinds always); changing
  the deal clears the price range (rent and sale prices differ ~100×).
- **Cards, map popup, queue, call screen, duplicates** share one facts formatter:
  - apartment: `2-xonali · 4/9 qavat · 60 m²` (+ `· yangi bino`/`· ikkilamchi` on sale)
  - house: `6-xonali hovli · 180 m² · 2 sotix · 2 qavatli`
  - commercial: `Ofis · 74 m² · 8/10 qavat`
- **Price:** "/ oy" only on rent; sale shows the total, plus `$/m²` for apartments and
  commercial when the area is known. In "Hammasi" a card shows its type on the photo.
- **Property page:** title from the facts; the spec grid adds Bitim, Obyekt turi, Uchastka,
  Qavatlar (houses), Bozor (sale apartments); status buttons and pills use the deal labels.
- **Queue:** Hammasi/Ijara/Sotuv switch + type chips, applied by the server like the tabs, with
  a "Yana ko'rsatish" button for the next page; each card carries a "Uy · Sotuv" line; the
  vacancy chip reads "Sotuvda · …" for sale.

## Rollout

1. Deploy the new code; the API container runs `alembic upgrade head` when it starts. Stop the
   worker first and start it after the API is up, so no crawl writes during the migration.
2. Add the five sources; stagger their first runs ~1 h apart (the worker runs sources one at a
   time and a never-run source goes first, so all five at once would delay rent apartments for
   hours).
3. Watch `crawl_runs` and the per-type property counts; spot-check each segment in the app.

## Testing

Backend: parser vocab + category mapping + land units, pipeline fallback, dedupe type/deal
constraint, pasted-link source choice, new filters, `segments` counts, queue and duplicates
fields, sale labels, migration defaults. Web: filter stores/URL/resets, deal-type bar, facts formatter, price unit and
`$/m²`, status labels by deal, spec grid, queue chips, call labels. Gates: `make lint`, mypy,
pytest; `pnpm check`.

## Not in this change

Price-per-m² or market filters; land/garages/daily rent; per-type dedupe weights; outreach
templates for sale (outreach is gated off; its rent wording would need a sale variant before
enabling).
