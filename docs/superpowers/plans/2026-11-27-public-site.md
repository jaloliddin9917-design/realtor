# Public site Implementation Plan

> Executed inline in the main tree (user's choice: no worktrees, no per-task subagents), local tests only, no commits unless the user asks. Spec: `docs/superpowers/specs/2026-11-27-public-site-design.md`. Mockup: https://claude.ai/artifact/17u5y27GSMz1EYGUsBmXMX.

**Goal:** a public site inside the React app (`/`, `/elon/:slug`) showing listings realtors publish, with call / Telegram / call-back requests, plus the CRM publish editor, requests inbox and site settings.

**Architecture:** new backend module `app/modules/site` (models, schemas, service, public query, HTML shell injection), three routers (`public` without login, `site` with login, `pages` for `/elon/*`, `/sitemap.xml`, `/robots.txt`), migration 0011. Web: public pages under FSD (`entities/site`, `features/site/*`, `widgets/site-layout`, `pages/site-*`) and CRM pieces (`entities/publication`, `features/publication/edit`, `pages/publish`, `entities/site-request`, `pages/requests`, settings sections).

**Tech:** FastAPI, SQLAlchemy 2 async, Alembic, pytest; React 19, Effector, atomic-router, i18next, shadcn, vitest.

## Global constraints

- Backend gates from `backend/`: `.venv/bin/ruff check .`, `.venv/bin/ruff format --check <touched files>`, `.venv/bin/mypy app`, `.venv/bin/pytest -q`; regenerate `openapi.json` with `.venv/bin/python -m app.api openapi > openapi.json`.
- Web gates from `web/`: `pnpm api:generate` after the OpenAPI changes, `pnpm vitest run <paths>`, `pnpm check` (21 old steiger warnings allowed).
- uz/ru catalogues keep identical keys; all copy in both.
- The public API never returns owner names, owner phones, listing source URLs or exact addresses; coordinates only in `area` mode.
- No personal data in URLs. Stage each finished task with `git add -A backend web docs`; never add `docs/Realtor-CRM-Overview.docx`.

## Tasks

1. **Data** — migration `0011_public_site.py` (`site_settings`, `publications`, `site_requests`, `users.telegram`), models in `app/modules/site/models.py`, `User.telegram`, settings `public_site_url` + `spa_shell_url`, model import in `tests/conftest.py` and `alembic/env.py`. Test: tables round-trip, unique `publications.property_id` and `slug`.
2. **Publications (CRM)** — `service.py`: prefilled draft, save, publish (title + ≥1 photo + contact required; slug fixed at first publish), unpublish; visibility rule helper. Router `site.py`: `GET/PUT /properties/{id}/publication`, `POST …/publish`, `POST …/unpublish`. Tests: draft prefill, save, publish/unpublish, slug stable, validation errors, `visible` false when the property is inactive or removed.
3. **Public reads** — `query.py` + router `public.py`: `GET /public/site`, `GET /public/listings` (filters, page of 12, per-type counts), `GET /public/listings/{slug}` (404 when hidden). Tests: only visible listings, filters, no owner data in the JSON, coordinates only in `area` mode, hidden price → null.
4. **Requests** — `POST /public/requests` (Uzbek phone normalization, honeypot, 5 per IP hash per 10 min → 429, listing request assigned to the contact realtor), CRM `GET /site/requests?status`, `POST /site/requests/{id}/take`, `POST /site/requests/{id}/called`, `GET /site/requests/count`. Tests for each rule, agent vs admin visibility.
5. **Settings and users** — `GET/PUT /site/settings` (admin), `PATCH /users/{id}` `{telegram}` (admin), `AdminUserOut.telegram`. Tests: admin-only, validation of Telegram usernames.
6. **HTML routes** — `pages.py`: `/elon/{slug}` (shell from `SPA_SHELL_URL`, cached 60 s, escaped meta, 404 shell when hidden), `/sitemap.xml`, `/robots.txt`; `include_in_schema=False`. Tests with a stubbed shell fetch. Regenerate `openapi.json`.
7. **Web foundation** — `pnpm api:generate`; routes `home`, `siteListing`, `publish`, `requests`; unknown path → home; guards for the CRM routes only; i18n keys; `entities/site`, `entities/publication`, `entities/site-request`. Tests: routing (public without login, unknown → home), entity mappers.
8. **Public pages** — `widgets/site-layout`, `features/site/search` (URL-synced), `features/site/request-form`, `pages/site-home`, `pages/site-listing` (phone bottom bar, map in `area` mode). Tests: search model, form states, listing facts/contact/price.
9. **Publish editor** — `features/publication/edit` model + UI, `pages/publish`, "Saytga chiqarish" button and site status on the property page. Tests: prefill, photo toggles and cover, price toggle, publish/unpublish states.
10. **Requests inbox** — `pages/requests`, So'rovlar item with a count badge in the sidebar and phone menu. Tests: tabs, take, called.
11. **Settings** — Sayt section (admin) and Telegram in the users section. Tests: form save, telegram edit.
12. **Deploy and gates** — Caddyfile (`/elon/*`, `/sitemap.xml`, `/robots.txt` → api; internal `:8081` for the shell), `.env.example` (`PUBLIC_SITE_URL`, `SPA_SHELL_URL`), docs note; full backend and web gates.
