# User Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. (This user runs plans inline — see memory "Inline, not worktrees".)

**Goal:** Let the admin edit, re-password, block/unblock and delete users from Sozlamalar.

**Architecture:** The users router grows a partial `PATCH /users/{id}`, `POST /users/{id}/password` and `DELETE /users/{id}`; the self rule and phone normalisation live in the router, password hashing in `identity.service`, releasing a blocked user's queue claims in `availability.service`. The web replaces the Telegram pencil with one `EditUserDialog` (features/settings/edit-user) per row.

**Tech Stack:** FastAPI + SQLAlchemy async + pytest (backend); React 19 + Effector + i18next + vitest (web).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-29-user-actions-design.md`.
- Phone = `normalize_phone` (`app/ingestion/parse/fields.py`) on create and edit; else 422 `user.invalid_phone`; taken by another user → 409 `user.exists`.
- Name 2–80 characters after trimming; password ≥ 8 characters.
- Acting on yourself: block, delete or role change → 409 `user.self`; name/phone/Telegram/password are allowed.
- Every FK to `users` is `ON DELETE SET NULL` — delete is a plain row delete.
- uz/ru key parity (`pnpm i18n:check`); new error codes listed in `app/api/problems.py` `CODES`.
- No commits unless the user asks; local tests only.

---

### Task 1: Backend — user actions API

**Files:**
- Modify: `backend/app/modules/identity/schemas.py` (`UserName`, `UserCreateIn.name`, `UserUpdateIn` partial, new `UserPasswordIn`)
- Modify: `backend/app/modules/identity/service.py` (new `set_password`)
- Modify: `backend/app/modules/availability/service.py` (new `release_claims_of`)
- Modify: `backend/app/api/routers/users.py` (normalise phone on create; partial PATCH with the self rule; password + delete routes)
- Modify: `backend/app/api/problems.py` (`user.invalid_phone`, `user.self` in `CODES`)
- Test: `backend/tests/api/test_users_api.py`

**Interfaces:**
- Produces: `PATCH /api/v1/users/{user_id}` body `UserUpdateIn{name?, phone?, role?, telegram?, active?}` → `AdminUserOut`; `POST /api/v1/users/{user_id}/password` body `{password}` → 204; `DELETE /api/v1/users/{user_id}` → 204.
- Produces: `identity.service.set_password(session, user, password) -> None`; `availability.service.release_claims_of(session, user_id) -> None`.

- [ ] **Step 1: Failing tests** in `test_users_api.py`:
  `test_admin_edits_a_users_details` (name/phone `"90 123 45 67"`→`"+998901234567"`/role/telegram; login with the new phone works),
  `test_edit_refuses_a_taken_or_bad_phone` (409 `user.exists`, 422 `user.invalid_phone`),
  `test_create_user_normalises_the_phone`,
  `test_admin_sets_a_new_password` (204; new password logs in, old one is 401),
  `test_blocking_locks_the_user_out_and_releases_their_claims` (agent token → 401 `auth.user_inactive`; claim gone; unblock restores),
  `test_admin_cannot_block_demote_or_delete_themselves` (409 `user.self` ×3; own name edit 200),
  `test_delete_removes_the_user_and_keeps_history` (204; property kept, `assigned_agent_id`/`queued_by` NULL; second delete 404),
  `test_user_actions_are_admin_only` (agent → 403 on all three).
- [ ] **Step 2:** `pytest tests/api/test_users_api.py` → the new tests fail (405/422/missing routes).
- [ ] **Step 3: Implement.**

```python
# identity/schemas.py
UserName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]

class UserUpdateIn(BaseModel):
    """An admin's edit of a user: only the fields sent change. `telegram` "" clears it."""
    name: UserName | None = None
    phone: str | None = None
    role: UserRole | None = None
    telegram: str | None = Field(default=None, max_length=64)
    active: bool | None = None

class UserPasswordIn(BaseModel):
    password: str = Field(min_length=8, max_length=128)

# identity/service.py
async def set_password(session: AsyncSession, user: User, password: str) -> None:
    user.password_hash = await anyio.to_thread.run_sync(hash_password, password)
    await session.flush()

# availability/service.py
async def release_claims_of(session: AsyncSession, user_id: uuid.UUID) -> None:
    """A blocked user's queue claims go back to the team."""
    await session.execute(
        update(Property).where(Property.assigned_agent_id == user_id)
        .values(assigned_agent_id=None, assignment_expires_at=None)
        .execution_options(synchronize_session="fetch")
    )

# routers/users.py
def _phone(raw: str) -> str:
    phone = normalize_phone(raw)
    if phone is None:
        raise ApiError(422, "user.invalid_phone", "enter an Uzbek phone number, e.g. +998 90 123 45 67")
    return phone
# PATCH: load or 404; if user.id == actor.id and (role changes or active is False) → 409 user.self;
# apply name; phone (→ _phone, 409 user.exists if another user has it); telegram (normalize_telegram,
# 422 user.invalid_telegram); role; active (False → release_claims_of). Commit with the same
# IntegrityError → 409 user.exists backstop as create.
# POST /password: load or 404 → set_password → commit → 204.
# DELETE: load or 404; self → 409 user.self; session.delete → commit → 204.
```

- [ ] **Step 4:** `pytest tests/api/test_users_api.py tests/api/test_site_settings.py` → pass; `ruff check`, `mypy app`.

### Task 2: Web — "Tahrirlash" dialog

**Files:**
- Modify: `web/src/entities/setting/{api.ts,model.ts,index.ts}` — `updateUser(id, patch)`, `setUserPassword(id, password)`, `deleteUser(id)`, `userRemoved`; drop `updateUserTelegram`.
- Create: `web/src/features/settings/edit-user/{model.ts,ui.tsx,index.ts,ui.test.tsx}` — `EditUserDialog({ user, isSelf })`.
- Modify: `web/src/pages/settings/ui/UsersSection.tsx` — Telegram as text, status badge, actions column.
- Delete: `web/src/features/settings/user-telegram/` (its job moves into the dialog).
- Modify: `web/src/shared/i18n/{uz,ru}.json` — `settingsPage.users.edit.*`, status labels, `errors.user.{invalid_phone,self}`.
- Regenerate: `backend/openapi.json`, `web/src/shared/api/schema.d.ts`.

**Interfaces:**
- Consumes: Task 1 routes.
- Produces: `updateUser(id: string, patch: UserPatch): Promise<SettingUser>`, `setUserPassword(id: string, password: string): Promise<void>`, `deleteUser(id: string): Promise<void>`, `userRemoved: EventCallable<string>`.

- [ ] **Step 1: Failing tests** in `edit-user/ui.test.tsx`: saving sends only the changed fields and updates the row; the password section posts `{password}`; Bloklash sends `{active:false}` and flips to Blokdan chiqarish; delete needs the second click and removes the row; on yourself the block/delete parts are hidden and the role select is disabled.
- [ ] **Step 2:** `vitest run src/features/settings/edit-user` → fails (module missing).
- [ ] **Step 3:** Implement the entity calls, the model (effects `saveDetailsFx`, `setPasswordFx`, `setActiveFx`, `deleteUserFx`; done → `userUpdated` / `userRemoved` + toasts; the dialog awaits them and shows a refused request inline), the dialog (four parts, each with its own button; `DialogContent` scrolls within 90dvh), the table changes, i18n.
- [ ] **Step 4:** `pnpm check` → exit 0.

### Task 3: Gates and local run

- [ ] Backend: `ruff check .`, `mypy app`, full `pytest`, openapi regenerated (`test_committed_contract_is_current`).
- [ ] Web: `pnpm check`.
- [ ] Restart `realtor-api` (user unit); `/api/v1/openapi.json` lists the new routes; ledger + memory updated.
