# User actions in Sozlamalar — design

Approved by the user on 2026-11-29 ("i can not edit users, implement actions for users: realtors";
chose edit details, set new password, block/unblock and delete permanently).

## Problem

Sozlamalar → Foydalanuvchilar can only add a user and set their Telegram. The admin cannot fix a
name or phone, change a role, reset a forgotten password, lock out someone who left, or remove a
user. Also, adding a user stores the phone exactly as typed while login normalises it, so a user
added as `90 123 45 67` can never log in.

## What the admin gets

One **Tahrirlash** button per row opens a dialog with four independent parts, each with its own
button:

1. **Details** — name, phone, role (admin / rieltor), Telegram → *Saqlash*.
2. **Password** — a new password (≥ 8 characters) → *Parolni o'rnatish*. It is used at the next
   login; existing sessions are not ended (blocking does that).
3. **Status** — *Bloklash* / *Blokdan chiqarish*.
4. **Delete** — *O'chirish*, then a second confirming click (*Ha, butunlay o'chirish*).

The table shows Telegram as text (editing moves into the dialog; `features/settings/user-telegram`
goes away) and the status as a Faol / Bloklangan badge.

## Rules (enforced by the server)

- Phone is normalised like login (`normalize_phone`), on create and on edit; one that can't be
  normalised is 422 `user.invalid_phone`; a phone held by another user is 409 `user.exists`.
- Name is 2–80 characters after trimming.
- An admin cannot block, delete or demote themselves → 409 `user.self`. This alone keeps at least
  one active admin: whoever acts is an active admin and stays one, so no separate "last admin"
  rule is needed.
- Blocking (`active=false`): the user's next request is refused and login fails (already enforced
  by `current_user` / `authenticate`); their live queue claims go back to the team; they drop out
  of the publish editor's realtor list (`/site/realtors` lists active users only).
- Deleting removes the `users` row. Every foreign key to users is `ON DELETE SET NULL`
  (properties.assigned_agent_id/queued_by, property_checks.agent_id, publications.created_by/
  contact_user_id, site_requests.called_by_id/assigned_user_id), so history stays without a name;
  a listing that showed their contact falls back to the agency's. `property_status_events.actor_id`
  and `dedupe_reviews.decided_by` hold plain ids (no FK) and keep them.

## API

- `PATCH /users/{id}` — partial: `name`, `phone`, `role`, `telegram`, `active` (all optional).
- `POST /users/{id}/password` — `{password}` → 204.
- `DELETE /users/{id}` — 204.
- `POST /users` — now normalises the phone (same rule as edit).

## Testing

Backend API tests for each action and each rule (self, duplicate/invalid phone,
blocked user's token refused, claims released, delete keeps history). Web tests for the dialog:
saving details, setting a password, blocking, the two-step delete, and the hidden self-actions.
