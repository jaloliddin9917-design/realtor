# Public site for clients — design

Approved mockup: https://claude.ai/artifact/17u5y27GSMz1EYGUsBmXMX (boards Main, Listing, PhoneListing, Publish, Requests).

## Goal

Give the agency a public website where people looking to rent or buy browse the listings its realtors choose to publish, and reach a realtor by phone, Telegram or a call-back request. The CRM stays the realtors' private tool; it gains a publish editor, a requests inbox and site settings.

## Decisions (from the user)

- Visitors can **call, write on Telegram, or leave a request** (name + phone). A request lands in the CRM for a realtor to call back.
- **The admin sets the site's name and contacts** (agency name, phone, Telegram, address) in Sozlamalar; a placeholder shows until then.
- **Every realtor can publish.** A listing shows the contact realtor's own phone and Telegram; its requests go to that realtor.
- **The public pages live inside the existing React app**, with server help for link previews (below).

## What visitors see

- `/` — home: search (Ijara/Sotuv, type, district, price), the newest published listings with type chips, "how we work", a general request form ("couldn't find it?"), footer with the agency's contacts. Filters live in the URL (`?deal=sale&type=house&district=chilonzor&price_min=…&page=2`).
- `/elon/:slug` — listing: the realtor's photos and text, facts (rooms, area, floor, plot, kinds…), price (or "Narxi kelishiladi"), approximate area on the map or just the district, when it was last checked as available, the contact realtor with Call and Telegram, and a call-back form. Phones get a bottom bar with Call and Telegram.
- Uzbek by default, Russian from a header toggle (remembered in the browser).

## What realtors do (CRM)

- **Publish editor** — `/properties/:id/publish`, opened from a "Saytga chiqarish" button on the property page. Prefilled from the property: a title from its facts ("2 xonali kvartira, Yakkasaroy"), the listing's description, all its photos selected, its price, the current user as contact. The realtor edits the title and description, picks photos (the first picked is the cover), sets the public price or hides it, picks the contact realtor, picks "approximate area" or "district only", sees a live card preview, and publishes, saves changes, or unpublishes.
- **Requests** — `/requests`, a new "So'rovlar" sidebar item with a count of new requests. Tabs: Yangi / Qo'ng'iroq qilindi / Hammasi. A listing request is assigned to that listing's contact realtor; a general request is unassigned until a realtor presses "Men olaman". "Qo'ng'iroq qilindi" closes a request. Agents see their own and unassigned requests; admins see all.
- **Settings › Sayt** (admin) — agency name, phone, Telegram, address. **Settings › Users** gains each user's Telegram username.

## Visibility rule

A listing is public while its publication is `published` **and** its property is not `inactive` and not removed from its source. So a property marked taken or sold leaves the site at once, without a separate job, and comes back if it is marked available again. The editor says why a published listing is not showing ("obyekt band").

## Link previews and search engines

The React app alone can't give Telegram a photo + title preview, because Telegram reads the HTML without running JavaScript. So:

- Caddy sends `/elon/*` to the API. The API takes the app's `index.html` (fetched from Caddy's internal file server, `SPA_SHELL_URL`, cached for a minute), writes the listing's `<title>`, description, `og:title`, `og:description`, `og:image` (the cover photo), `og:url` and a canonical link into it, and returns it. The browser then boots the app as usual. An unknown or hidden slug returns the plain shell with status 404 (the app shows "not found").
- `/sitemap.xml` (every public listing plus the home page) and `/robots.txt` (allows the public pages, disallows the CRM paths) come from the API.
- On the client, each public page sets its own document title and description.

## Data (migration 0011)

- `site_settings` — one row: `agency_name`, `phone`, `telegram`, `address`, `updated_at`.
- `publications` — `id`, `property_id` (unique), `slug` (unique, `<district>-<6 random chars>`, fixed at the first publish), `status` (`draft` | `published` | `unpublished`), `title`, `description`, `photo_urls` (ordered text array; the first is the cover), `show_price`, `price_usd_minor` (null = the property's price), `contact_user_id`, `location_mode` (`area` | `district`), `published_at`, `created_by`, `created_at`, `updated_at`.
- `site_requests` — `id`, `created_at`, `name`, `phone` (E.164), `message`, `wish` (general requests), `publication_id` (null for general), `assigned_user_id` (null until taken), `status` (`new` | `called`), `called_at`, `called_by_id`, `ip_hash` (salted hash, for rate limiting only).
- `users.telegram` — optional Telegram username.

## API

Public (no login), under `/api/v1/public`:
- `GET /site` → agency name and contacts.
- `GET /listings?deal&property_type&district&price_min&price_max&page` → public cards (title, cover, price or null, deal, type, facts, district, last checked, slug), newest first, 12 per page, with per-type counts like the CRM list.
- `GET /listings/{slug}` → the public listing (never the owner's name or phone, never the exact address; approximate coordinates only in `area` mode).
- `POST /requests` `{name, phone, message?, wish?, slug?}` → 201. Phone must be an Uzbek number (normalized to `+998…`); a hidden honeypot field filled in means a bot (answered 201, not stored); more than 5 requests from one IP hash in 10 minutes → 429.

CRM (login):
- `GET /site/settings`, `PUT /site/settings` (admin).
- `GET /properties/{id}/publication` (the saved publication, or an unsaved prefilled draft), `PUT` (save), `POST …/publish`, `POST …/unpublish`.
- `GET /site/requests?status=new|called|all`, `POST /site/requests/{id}/take`, `POST /site/requests/{id}/called`, `GET /site/requests/count` (new requests the user can act on, for the badge).
- `PATCH /users/{id}` `{telegram}` (admin).

HTML (not under `/api`): `GET /elon/{slug}`, `GET /sitemap.xml`, `GET /robots.txt`.

## Frontend (FSD)

- Routes: `home` `/` and `siteListing` `/elon/:slug` (public, no guard); `publish` `/properties/:id/publish` and `requests` `/requests` (logged in). Unknown paths now go to `/` instead of the CRM list; logging in still lands on Obyektlar.
- Public: `widgets/site-layout` (header with language toggle and phone, footer with contacts), `entities/site` (public listing and settings types, API, stores), `features/site/search` (URL-synced filters), `features/site/request-form`, `pages/site-home`, `pages/site-listing` (reuses the shared map component for the approximate area).
- CRM: `entities/publication`, `features/publication/edit` (the editor model), `pages/publish`, `entities/site-request`, `pages/requests`, a Sayt section in `pages/settings`, Telegram in the users section, the "Saytga chiqarish" button and site status on the property page, the So'rovlar item with its badge in the sidebar and phone menu.
- All copy in uz/ru (i18n parity check).

## Privacy and abuse

- The public API only reads publications and the facts listed above; owner contacts, listings' source links and CRM fields never leave it.
- Visitors' phone numbers are visible only in the CRM, to the assigned realtor and admins.
- Rate limit and honeypot on `POST /public/requests`; no personal data in URLs.

## Deploy

- Caddyfile: `/elon/*`, `/sitemap.xml`, `/robots.txt` → API; an internal `:8081` site serving `/srv` (not published) for the shell fetch.
- Env: `PUBLIC_SITE_URL` (absolute links in previews and the sitemap), `SPA_SHELL_URL` (default `http://caddy:8081/index.html`).
- The public site shares the CRM's domain for now; a domain of its own is a later step.

## Testing

Backend: visibility rule, public serializers never leak owner data, publish/unpublish and slug stability, request validation, honeypot, rate limit, assignment and take/called rules, admin-only settings and user edits, the shell injection (escaped values, 404 for hidden), sitemap. Web: search model and URL sync, request form states, listing page facts and contact, editor model (photo picking, cover, price toggle, publish states), requests page tabs and actions, settings form, routing (public pages without login, unknown path → home).

## Not in this version

Telegram notifications to realtors about new requests (outreach stays off), Russian URLs for search engines, uploading the agency's own photos, view counts, a "Saytda" badge on the Obyektlar list, a custom domain.
