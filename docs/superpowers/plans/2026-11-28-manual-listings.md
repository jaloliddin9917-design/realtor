# Hand-made site listings ("Qo'lda e'lon") — lean plan

**Goal:** realtors find listings on other sites (uybor, Telegram, Instagram, other agencies) and put them on the public site directly, without a CRM object. A new CRM page, "Sayt e'lonlari", lists every site listing, with a "+ Qo'lda e'lon" button that opens a publish-style editor.

**Approved by the user (2026-11-28):** "not need added object because realtor find new listing another sites and publish to landing page", then "lets build". Built on branch `photo-framing` because it reuses the photo editor. Local only, no commit until asked.

**Design**
- `publications.property_id` becomes nullable, plus a new `kind` column (`property` | `manual`).
  - A manual listing keeps its own facts: deal, type, subtypes, district, rooms, area, floor/total, land sotix.
  - It also keeps two CRM-only fields: `source_note` (where it was found) and `owner_contact`. Neither is ever public.
  - A check constraint enforces the shape: a property listing has a property; a manual one has none, but has a deal and a type.
- `publication_photos`: photos uploaded for a manual listing.
  - Pillow-normalised JPEG, longest side 1600, stored under `PHOTO_DIR/site/<publication>/<uuid>.jpg` and served by the existing `/api/v1/photos` mount.
  - A manual listing's "available photos" are its uploads.
- Public queries: `visible()` is an outer join on property (published, and either no property or an available one).
  - Filters and counts read `coalesce(property column, publication column)`.
  - Cards and pages take their facts from the publication when there is no property.
  - Manual listings never hide automatically: the realtor unpublishes them.
- API (signed in):
  - `GET /site/publications` (the list), `POST /site/manual`, `GET|PUT|DELETE /site/manual/{id}`, `POST …/publish`, `POST …/unpublish`.
  - `POST …/photos` (multipart), `DELETE …/photos?url=`.
  - The requests inbox links a request to a manual listing.
- Web:
  - A sidebar item "Sayt e'lonlari" (`/site/listings`): both kinds, status tabs, source badge, request count, edit and open links.
  - "+ Qo'lda e'lon" creates a draft and opens `/site/listings/:id`. That editor has a facts card, a photos card (upload, remove, cover, the photo editor dialog, frame), text, price and contact, private notes, status/publish/unpublish/delete, and a preview.
  - The photo editor dialog moves to `entities/publication/ui` so both editors share it.

**Tasks**
1. Model, migration 0013, schemas, `site/manual.py` service, query/requests changes, router, problem codes, `tests/api/test_site_manual.py`, OpenAPI.
2. Web entity API calls and the shared photo editor UI.
3. The `features/publication/manual-edit` model and UI, plus the page and route.
4. The "Sayt e'lonlari" page, sidebar item, route wiring, and uz/ru strings.
5. Tests, gates, and a local run.
