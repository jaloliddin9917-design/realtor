# Joymee source — design

Approved by the user on 2026-11-29 ("lets try add second joymee"; chose apartments, houses and
commercial). Earlier finding: Joymee's pages carry SEO data only; its website reads everything
from its own app API at `https://api.joymee.uz/api/v1`, which answers without login and is
reachable from the VPS (unlike rentli.uz).

## Joymee's API, as measured

- `GET /announcement/?deal_type=2&property_type=<1|2|4>&region=59&advertiser_type=1&ordering=newest&page=N`
  — long-term rent (`deal_type` 2; 1 daily, 3 sale), apartment 1 / house 2 / commercial 4 (land 5),
  Toshkent shahri (`region` 59), owners (`advertiser_type` 1 = OWNER, 2 = AGENCY — Joymee's own
  "Egasi" chip). 12 per page with `page`, `total_pages`, `filtered_count`; items carry `id`,
  `title`, `pricing`, `ads_at`, `address_line`, `status`. Owner rentals today: 287 apartments,
  77 houses, 265 commercial.
- `GET /announcement/<id>/` — `deal_type`, `property_type`, `advertiser_type`, `description`,
  `address_line`, `phone_number` (plain), `location {latitude, longitude}`, `district {name}`,
  `region`, `media[].file.url` (+ `order`), `pricing {currency 1 UZS | 2 USD, price}`,
  `detail {area_m2, room_quantity, floor_number, floors_count, repair, apartment_type}`,
  `seller`, `status` (1 active), `ads_at`.
- Codes: repair 1 REQUIRED, 2 GOOD, 3 COSMETIC, 4 EURO, 5 DESIGN, 6 CAPITAL; apartment_type
  1 SECONDARY, 2 NEW.

## What changes

1. **Adapter `joymee`** (`app/ingestion/adapters/joymee/`):
   - `discover`: walk the source's filtered list newest first; yield ads whose signature
     (`ads_at`, price, currency, title) changed; stop at the first page with nothing new, except
     on a full walk (the first run, then every 4th) which reads every page.
   - `fetch`: the ad's detail; 404 or a status other than 1 → gone; else a `RawPayload` shaped
     like OLX's: title, text, price (minor units + UZS/USD), rooms, floor, total floors, area,
     renovation (needs repair / average / cosmetic / euro / designer; capital unmapped), market
     (secondary / new building), district (`match_district`), the map point (precise), address,
     rent/sale and type, photos in order, posted time, `business_account` = advertiser is not the
     owner, and the owner's phone as a contact hint.
   - `seen_window`: the walked ids, bounded by the oldest `ads_at` walked.
   - `fetch_by_url` for a pasted `joymee.uz/announcements/<id>` link; `download_photo`;
     `rebuild_payload`.
   - One request every 3 s (`JOYMEE_REQUEST_INTERVAL`); region 59 and the owner filter are fixed;
     the source's `property_type`/`deal_type` config picks the category.
2. **Plumbing**: `SourceKind`/`QueueSource` + `joymee`; registry (shared HTTP client); pasted
   joymee.uz links; `add-source joymee https://joymee.uz --property-type … --deal-type rent`.
3. **Web**: the "Joymee" source label.

Owners-only gate and purge apply as for every crawl; duplicates of OLX/Rentli ads are merged by
the existing duplicate matching. This is Joymee's internal app API, not an official one: if it
changes, runs fail visibly and the adapter is adjusted.

## Testing

Synthetic API responses (no real names or phones): detail → every field (UZS/USD, house,
commercial, agency → business, codes), gone on 404/inactive, discover only new/changed and stop
early on a partial walk, full walk reads every page, seen window, pasted links, registry, the
source-kind sets. One real ad is checked by hand.
