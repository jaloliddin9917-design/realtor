# Rentli Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. (This user runs plans inline — see memory "Inline, not worktrees".)

**Goal:** Crawl rentli.uz (owner rentals in Tashkent) as a new source kind `rentli`.

**Architecture:** `app/ingestion/adapters/rentli/page.py` parses the sitemap and a property page into a `RawPayload` shaped like OLX's; `RentliAdapter` discovers new/changed ids from the sitemap, fetches pages politely, and reports a seen window; the registry, `SourceKind`, `QueueSource`, the CLI and pasted links learn the kind; the web labels it.

**Tech Stack:** Python (curl_cffi client, stdlib html/json/xml parsing), pytest; React/i18next.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-29-rentli-source-design.md`.
- Only robots-allowed URLs: `/sitemap.xml`, `/uz/property/<id>`. Never `/api/`.
- ≥ 3 s between Rentli requests.
- Test fixtures are synthetic — no real names or phones from Rentli.
- No commits unless the user asks; local tests only.

---

### Task 1: Parser + adapter

**Files:**
- Create: `backend/app/ingestion/adapters/rentli/__init__.py` (`RentliAdapter`, `property_id_from_url`)
- Create: `backend/app/ingestion/adapters/rentli/page.py` (`parse_sitemap(xml) -> dict[str, datetime]`, `extract_property(html) -> tuple[dict, dict | None]`, `property_to_payload(prop, ld) -> RawPayload`)
- Test: `backend/tests/test_rentli_adapter.py`

- [ ] Failing tests → implement → pass: fields (USD/UZS, rooms, floors, area, district, coords, photos, posted, rent/apartment, room sub-type, market, furnished, attributes, business_account for a non-owner seller, contact hints), gone on 404/inactive, discover new/changed only, seen window bounds, fetch_by_url.

### Task 2: Plumbing

**Files:**
- Modify: `backend/app/modules/listings/schemas.py` (`SourceKind` + "rentli"), `backend/app/modules/availability/schemas.py` (`QueueSource` + "rentli"), `backend/app/core/settings.py` (`rentli_request_interval = 3.0`), `backend/app/ingestion/registry.py` (build `RentliAdapter` on the shared client), `backend/app/ingestion/manual.py` (`HOST_KINDS` rentli.uz), `backend/app/cli.py` (`add-source rentli <url>`)
- Regenerate: `backend/openapi.json`, `web/src/shared/api/schema.d.ts`
- Test: registry/CLI/manual tests

### Task 3: Web

**Files:**
- Modify: `web/src/shared/i18n/{uz,ru,zh}.json` (`kind.rentli`, `subtype.room`), `web/src/entities/property/lib/facts.ts` (a room rental leads with "Xona")
- Test: `web/src/entities/property/model.test.ts` or a facts test

### Task 4: Gates, live check

- [ ] Backend ruff/mypy/pytest; web `pnpm check`; one real Rentli page through `extract_property` + `property_to_payload` by hand; restart local api.
