# Owners only — design

Approved by the user on 2026-11-29: "i want make crawler need fetch only Хозяин objects without
realtors". Choices: OLX private filter **plus our checks**; existing realtor objects are **deleted
permanently**; the purge also runs **after every crawl**.

## Facts (production, 2026-11-29)

- Last 24 h of new OLX ads: 1,236 from business accounts, 297 from private persons (39 of those
  charge a commission).
- 17,551 objects whose probable owner is a realtor (5,856 of them already gone from OLX), with
  23,300 ads; 2,332 live owner objects. The team has touched only a handful of realtor objects
  (1 claimed, 1 called, 1 published, 2 with a status set by a person, 0 queued).
- OLX honours `search[private_business]=private` ("Частное лицо"): page 1 of the apartments
  category had 0 business ads of 52 with it, 44 of 52 without.

## What changes

1. **Crawl owners only.** The OLX adapter adds `search[private_business]=private` to every list
   page of every OLX source, so business ads are never listed or fetched.
2. **Skip realtors posing as owners.** Before a crawled ad is stored, it is skipped when it is
   from an OLX business account, charges a commission, or its poster (OLX account id or phone,
   from `RawPayload.contact_hints`) is a contact classified as a realtor
   (`coalesce(human_decision, classification) = 'agent'`). Skipped ads are not stored; the walk
   still remembers them, so they are not fetched again unless they change. `crawl_runs.skipped`
   counts them. A link pasted by hand is never skipped.
3. **Delete realtor objects.** `purge_realtor_objects` deletes properties whose probable owner is a
   realtor, with their listings, photos, contact links, raw payloads, status events, dedupe reviews
   and outreach rows — except objects the team worked on: in the Navbat, claimed, with a logged
   call, published on the site, or with a status event not made by the crawler. Contacts are kept,
   so a known realtor's next ads are skipped.
   - Once at deploy time, via `python -m app.cli purge-realtors` (with `--dry-run` to count first),
     after a backup and the user's final yes.
   - After every crawl run, in the worker, for posters that only now turn out to be realtors.
4. **Removal check.** With a private-only walk, an owner object's business ads are never listed,
   so they must not collect "misses": `SeenWindow.private_only` makes `apply_misses` ignore
   listings with `business_account = true`.
5. **Append-only status events.** `forbid_change()` keeps refusing UPDATE and DELETE, except a
   DELETE inside a transaction that set `realtor.purge = on` (only the purge does). Migration 0015
   also adds `crawl_runs.skipped`.

## Not changing

The "Faqat egasi" list filter and the owner badges stay (protected realtor objects can remain).
Telegram sources are unaffected by the OLX filter; the gate and the purge apply to them too.

## Testing

OLX adapter: every list page carries the private filter. Gate: business, commission and known
realtor are skipped; an owner ad is stored; `skipped` counted. Misses: a business listing on a
private-only walk is not marked removed. Purge: realtor objects and their rows go; owner objects
and every protected kind stay; status events stay append-only outside the purge. CLI dry run
counts without deleting.
