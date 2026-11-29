# Photo framing for published listings — lean plan

**Goal:** stop the public site from cropping and stretching listing photos. By default each photo shows whole, with a blurred copy behind it, and small photos are never enlarged. The publish editor gets a per-photo editor (whole / fill, zoom 1–3×, drag to position) and one gallery frame per listing (4:3 · 3:2 · 16:9 · 1:1).

**Approved by the user (2026-11-28):** "Whole photo + editor", then "Build it now". Built inline on branch `photo-framing`, local only, no commit until asked.

**Why:** the site put every photo in a fixed landscape frame with `object-cover`. OLX photos are often portrait or small (for example `393x699`), so they came out zoomed in and blurry.

**Design**
- Only settings are stored; the photos themselves are never changed, so OLX-hosted (hotlinked) photos work as they are.
- `publications.photo_layout` (JSONB, keyed by photo URL): `{fit: "contain"|"cover", zoom: 1–3, x: 0–100, y: 0–100}`.
  - Only chosen photos with a non-default layout are stored.
  - A missing entry means the photo is shown whole.
- `publications.gallery_frame`: one of `4:3`, `3:2`, `16:9`, `1:1`. The default `3:2` keeps today's gallery.
- Public API:
  - `PublicListing.photo_layout` and `gallery_frame`.
  - `PublicCard.cover_layout`: home cards stay 4:3, framed like the cover photo.
- Web:
  - `shared/ui/photo-frame`:
    - `contain`: a blurred backdrop plus the photo at most its natural size.
    - `cover`: `object-position x% y%`, scaled by `zoom` around the same point.
  - It is used by the listing gallery, the site cards and the editor preview. Thumbnails stay cropped.

**Tasks**
1. **Backend.**
   - Schemas: `PhotoLayout`, `GalleryFrame`, and the new fields on In/Out/Card/Listing.
   - Model and migration `0012_photo_layout` (with a check constraint on the frame).
   - Service: keep layouts only for chosen photos, drop default ones.
   - Query: `cover_layout`, `photo_layout`, `gallery_frame`.
   - Tests: round trip, draft defaults, refused values, public fields.
   - Regenerate `openapi.json`.
2. **`PhotoFrame` component and test.** Run `pnpm api:generate`.
3. **Site.** The listing gallery uses the frame and the layouts; the card uses `cover_layout`. Tests.
4. **Editor model.**
   - `$photoLayout` with `photoLayoutChanged` and `photoLayoutReset`.
   - `$galleryFrame` with `galleryFrameChanged`.
   - Both go into `$body`; `$preview` gets the cover layout.
   - Tests.
5. **Editor UI.**
   - A pencil button on each chosen photo opens `PhotoEditorDialog`. It has To'liq/To'ldirish, a zoom slider, drag and arrow keys to move, the photo's real size with a small-photo warning, reset, and apply.
   - A frame selector in the photos card.
   - uz/ru strings and page tests.
6. **Gates and local run.**
   - Backend: ruff, mypy, pytest. Web: `pnpm check`.
   - Run `alembic upgrade head` locally, then restart `realtor-api` and try it in the browser.
