# Joymee Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. (This user runs plans inline — see memory "Inline, not worktrees".)

**Goal:** Crawl Joymee's owner rentals in Tashkent (apartments, houses, commercial) as source kind `joymee`.

**Architecture:** `app/ingestion/adapters/joymee/api.py` builds list URLs and turns a detail response into a `RawPayload` shaped like OLX's; `JoymeeAdapter` walks the filtered list newest-first (partial walks stop early, a full walk every 4th run), fetches details politely, reports a seen window. Plumbing mirrors the Rentli source.

**Tech Stack:** Python (curl_cffi client, json), pytest; React/i18next.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-29-joymee-source-design.md`.
- ≥ 3 s between Joymee requests; filters fixed to region 59, long-term rent, `advertiser_type=1`.
- Synthetic fixtures only — no real names or phones.
- No commits unless the user asks; local tests only.

---

### Task 1: API mapping + adapter

**Files:**
- Create: `backend/app/ingestion/adapters/joymee/__init__.py` (`JoymeeAdapter`, `announcement_id_from_url`)
- Create: `backend/app/ingestion/adapters/joymee/api.py` (`API`, `list_url(property_type, deal_type, page)`, `item_signature(item)`, `ad_to_payload(ad) -> RawPayload`)
- Test: `backend/tests/test_joymee_adapter.py`

- [ ] Failing tests → implement → pass.

### Task 2: Plumbing

**Files:** `listings/schemas.py` (`SourceKind`), `availability/schemas.py` (`QueueSource`), `core/settings.py` (`joymee_request_interval = 3.0`), `ingestion/registry.py`, `ingestion/manual.py` (`HOST_KINDS`), `cli.py` (`add-source joymee`), tests pinning kinds (`tests/api/test_meta.py`, `tests/api/test_openapi.py`, `tests/test_registry.py`); regenerate `openapi.json` + `schema.d.ts`.

### Task 3: Web

**Files:** `web/src/shared/i18n/{uz,ru}.json` (`kind.joymee`).

### Task 4: Gates, live check

- [ ] ruff/mypy/pytest; `pnpm check`; one real Joymee ad through `ad_to_payload`; restart local api.
