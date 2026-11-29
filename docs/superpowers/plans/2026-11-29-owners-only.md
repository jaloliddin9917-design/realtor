# Owners Only Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. (This user runs plans inline — see memory "Inline, not worktrees".)

**Goal:** The crawler keeps only owner ("Хозяин") objects: OLX private filter, a realtor gate before storing, and a purge of realtor objects (once at deploy, then after every crawl).

**Architecture:** `olx.page_url` always adds `search[private_business]=private`; `app/ingestion/owners.py` decides whether a fetched payload is a realtor's and `run_source` skips it; `app/modules/properties/purge.py` deletes unprotected realtor objects under a transaction-local `realtor.purge` flag that the append-only trigger honours (migration 0015); the worker calls the purge after each source run; `app.cli purge-realtors` runs it in batches.

**Tech Stack:** FastAPI/SQLAlchemy async, Alembic, typer CLI, pytest.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-29-owners-only-design.md`.
- Realtor = `coalesce(contacts.human_decision, contacts.classification) = 'agent'` for the probable owner (purge) or for any contact hint of the ad (gate); plus `business_account is true` or `attributes.commission is true` (gate).
- Protected objects (never purged): `queued_at` set, `assigned_agent_id` set, any `property_checks`, any `publications`, any `property_status_events` with `actor_type <> 'crawler'`.
- Status events stay append-only except DELETE with `realtor.purge = on` (transaction-local).
- Production purge only at deploy, after a backup and the user's explicit yes with the count.
- No commits unless the user asks; local tests only.

---

### Task 1: Migration 0015 + OLX private filter + private-only misses

**Files:**
- Create: `backend/alembic/versions/0015_owners_only.py` (replace `forbid_change()`; add `crawl_runs.skipped int not null default 0`)
- Modify: `backend/app/modules/listings/models.py` (`CrawlRun.skipped`)
- Modify: `backend/app/ingestion/adapters/olx/__init__.py` (`page_url` adds the filter on every page; `seen_window` → `private_only=True`)
- Modify: `backend/app/modules/listings/service.py` (`SeenWindow.private_only: bool = False`; `apply_misses` ignores `business_account is true` when set)
- Test: `backend/tests/test_olx_adapter.py` (expected URLs carry the filter), `backend/tests/test_listings_service.py` or `test_pipeline.py` (private-only misses)

- [ ] Failing tests → implement → `pytest tests/test_olx_adapter.py tests/test_pipeline.py`.

```sql
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  -- the realtor purge (app/modules/properties/purge.py) removes whole objects, events included
  IF TG_OP = 'DELETE' AND current_setting('realtor.purge', true) = 'on' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'property_status_events is append-only';
END; $$ LANGUAGE plpgsql;
```

### Task 2: Realtor gate in the crawl

**Files:**
- Create: `backend/app/ingestion/owners.py` — `async def realtor_reason(session, payload) -> str | None` ("business_account" | "commission" | "known_realtor" | None)
- Modify: `backend/app/ingestion/pipeline.py` (`run_source`: after `adapter.fetch`, before `store_raw`: skip + `run.skipped += 1`)
- Modify: `backend/app/worker/loop.py` (log `skipped`)
- Test: `backend/tests/test_owners_gate.py`

- [ ] Failing tests (each reason, owner stored, skipped counted, existing tests that crawl business ads updated) → implement → pass.

### Task 3: Purge

**Files:**
- Create: `backend/app/modules/properties/purge.py` — `realtor_objects()` select, `async def count_realtor_objects(session) -> int`, `async def purge_realtor_objects(session, *, limit=500) -> PurgeResult(properties, listings)`
- Modify: `backend/app/worker/loop.py` (after a successful `run_source`: purge in a savepoint, log `realtors_purged`)
- Modify: `backend/app/cli.py` (`purge-realtors [--dry-run] [--batch 500]`, commit per batch)
- Test: `backend/tests/test_purge.py`

- [ ] Failing tests (realtor object + listing/raw/photos/contact links/status events gone; owner object stays; each protected kind stays; a plain DELETE/UPDATE of a status event still raises; dry run deletes nothing) → implement → pass.

### Task 4: Gates and local run

- [ ] `ruff check .`, `mypy app`, full `pytest`, `alembic upgrade head` on the local DB, `alembic check` (only the old lat/lon drift), openapi unchanged or regenerated, restart `realtor-api` (worker stays off locally).
- [ ] `purge-realtors --dry-run` on the local DB to report the count (no local delete without the user's yes).
