# Rentli source — design

Approved by the user on 2026-11-29 (from a message by Umid aka: Joymee seller page + rentli.uz).
Rentli now; Joymee later — its link is Umid Kamilov's own agent page, and Joymee's ads are only
served by its private app API. Rentli already re-posts owner ads from Joymee, OLX and Telegram
channels.

## Rentli, as measured

- Owner rentals in Tashkent ("vositachilarsiz"); robots.txt allows the site except `/api/`, auth
  and profile pages; `sitemap.xml` lists ~500 active properties (×3 languages) with `lastmod`.
- `/uz/property/<id>` is server-rendered: a schema.org `RealEstateListing` (price, currency, address,
  district, coordinates, area, first photo) and the page's app data holds the whole property object
  — `status`, `category.slug` (rent), `subcategory.slug` (apartment | room), `price` + `currency`
  (USD or UZS) per `price_period` (monthly), `area`, `district` (Russian), `address`, `landmark`,
  `latitude`/`longitude`, `created_at`, `owner {id, name, phone}`, `media` (photo URLs), and
  `field_values` (seller_type "Собственник", rooms, floor, total_floors, amenities, condition,
  building_type, deposit). The owner's name is sometimes a phone number; `phone` is hidden.

## What changes

1. **Adapter `rentli`** (`app/ingestion/adapters/rentli/`):
   - `discover`: read the sitemap; yield `/uz/property/<id>` refs whose `lastmod` differs from the
     one remembered in `source.state["known"]`.
   - `fetch`: read the property page; 404 or a status other than active → gone; else a `RawPayload`
     shaped like OLX's: title, text, price (minor units + currency), rooms, area, floor, total
     floors, district (`match_district`), coordinates, location label, posted date, photos,
     rent/sale and type (room → apartment with sub-type `room`), market from building_type,
     furnished from amenities, an attributes bag (deposit, condition, …), and
     `business_account` = seller_type is not "Собственник". Contact hints: the owner as
     `rentli_user`, and their name when it is a phone.
   - `seen_window`: the sitemap's ids, bounded by its oldest `lastmod` (a listing created after
     it that is missing collects a miss; three misses mark it removed).
   - `fetch_by_url` (a pasted `rentli.uz/…/property/<id>` link), `download_photo`,
     `rebuild_payload`.
   - One request every 3 s (`RENTLI_REQUEST_INTERVAL`).
2. **Plumbing**: `SourceKind` and `QueueSource` gain `rentli`; the registry builds the adapter (it
   shares OLX's HTTP client); `add-source rentli https://rentli.uz`; pasted rentli.uz links map to
   it.
3. **Web**: the source label "Rentli"; a room rental reads "Xona · 2-xonali · 3/7 qavat".

Owners-only rules apply as for every crawl (gate + purge). Duplicates of ads we already have
(Rentli's OLX re-posts) are merged by the existing duplicate matching.

## Testing

Parser against a synthetic page (no real person's data in fixtures): every field, UZS price,
room, agent seller type, inactive status. Sitemap parsing; discover yields only new/changed;
fetch → gone on 404/inactive; seen window; registry and pasted-link mapping; web facts for a room.
One real page is checked by hand before shipping.
