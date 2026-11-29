"""Users behind the admin Settings screen: list them, create one, edit one (details, block or
unblock), set a new password and delete one. Admin-only.

An admin cannot block, delete or demote themselves (409 `user.self`). That alone keeps an
active admin: whoever acts is one and stays one."""

import uuid

from fastapi import APIRouter, Response
from sqlalchemy.exc import IntegrityError

from app.api.deps import AdminUser, SessionDep
from app.api.problems import PROBLEM_422, ApiError, problem_response
from app.ingestion.parse import normalize_phone
from app.modules.availability.service import release_claims_of
from app.modules.identity.models import User
from app.modules.identity.schemas import AdminUserOut, UserCreateIn, UserPasswordIn, UserUpdateIn
from app.modules.identity.service import create_user, get_user_by_phone, list_users, set_password
from app.modules.site.contacts import normalize_telegram

router = APIRouter(tags=["users"])

_NOT_FOUND = problem_response("user not found")


def _phone(raw: str) -> str:
    """The phone the way login reads it (+998XXXXXXXXX), so the user can sign in with it."""
    phone = normalize_phone(raw)
    if phone is None:
        raise ApiError(
            422, "user.invalid_phone", "enter an Uzbek phone number, e.g. +998 90 123 45 67"
        )
    return phone


async def _user(session: SessionDep, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise ApiError(404, "not_found", "user not found")
    return user


async def _commit(session: SessionDep, phone: str) -> None:
    try:
        await session.commit()
    except IntegrityError as exc:
        # Backstop for a race between two writes of the same phone: the check before lost
        # against another insert or update between its SELECT and this commit.
        # `users.phone_e164` is unique for exactly this.
        await session.rollback()
        raise ApiError(409, "user.exists", f"user {phone!r} already exists") from exc


@router.get("/users", response_model=list[AdminUserOut])
async def list_users_endpoint(session: SessionDep, _: AdminUser) -> list[AdminUserOut]:
    return [AdminUserOut.from_user(u) for u in await list_users(session)]


@router.post(
    "/users",
    response_model=AdminUserOut,
    status_code=201,
    responses={409: problem_response("phone already registered"), **PROBLEM_422},
)
async def create_user_endpoint(
    body: UserCreateIn, session: SessionDep, _: AdminUser
) -> AdminUserOut:
    """Create a user. Duplicate phone -> 409 `user.exists`; a phone that isn't an Uzbek number
    -> 422 `user.invalid_phone`; a too-short password or a role outside {admin, agent} is a 422
    from `UserCreateIn` before this body runs. Never returns the password hash."""
    phone = _phone(body.phone)
    if await get_user_by_phone(session, phone) is not None:
        raise ApiError(409, "user.exists", f"user {phone!r} already exists")
    user = await create_user(
        session, phone_e164=phone, name=body.name, password=body.password, role=body.role
    )
    await _commit(session, phone)
    return AdminUserOut.from_user(user)


@router.patch(
    "/users/{user_id}",
    response_model=AdminUserOut,
    responses={
        404: _NOT_FOUND,
        409: problem_response("phone already registered, or a change to yourself"),
        **PROBLEM_422,
    },
)
async def update_user_endpoint(
    user_id: uuid.UUID, body: UserUpdateIn, session: SessionDep, actor: AdminUser
) -> AdminUserOut:
    """Change what is sent: name, phone, role, Telegram (422 `user.invalid_telegram` for a value
    that can't be a username; "" clears it) and `active` (false blocks the user and gives their
    queue claims back to the team). 409 `user.self` for blocking or demoting yourself."""
    user = await _user(session, user_id)
    if user.id == actor.id and (
        (body.role is not None and body.role != user.role) or body.active is False
    ):
        raise ApiError(409, "user.self", "you can't block or demote yourself")
    if body.name is not None:
        user.name = body.name
    if body.phone is not None:
        phone = _phone(body.phone)
        if phone != user.phone_e164:
            if await get_user_by_phone(session, phone) is not None:
                raise ApiError(409, "user.exists", f"user {phone!r} already exists")
            user.phone_e164 = phone
    if body.telegram is not None:
        telegram = normalize_telegram(body.telegram)
        if telegram is None:
            raise ApiError(422, "user.invalid_telegram", "enter a Telegram username")
        user.telegram = telegram or None
    if body.role is not None:
        user.role = body.role
    if body.active is not None:
        user.active = body.active
        if not body.active:
            await release_claims_of(session, user.id)
    await _commit(session, user.phone_e164)
    return AdminUserOut.from_user(user)


@router.post(
    "/users/{user_id}/password",
    status_code=204,
    response_class=Response,
    responses={404: _NOT_FOUND, **PROBLEM_422},
)
async def set_password_endpoint(
    user_id: uuid.UUID, body: UserPasswordIn, session: SessionDep, _: AdminUser
) -> Response:
    """Set a new password (≥ 8 characters) — for a realtor who forgot theirs. It is used from
    their next login; to end an open session at once, block the user."""
    user = await _user(session, user_id)
    await set_password(session, user, body.password)
    await session.commit()
    return Response(status_code=204)


@router.delete(
    "/users/{user_id}",
    status_code=204,
    response_class=Response,
    responses={404: _NOT_FOUND, 409: problem_response("you can't delete yourself"), **PROBLEM_422},
)
async def delete_user_endpoint(
    user_id: uuid.UUID, session: SessionDep, actor: AdminUser
) -> Response:
    """Delete a user for good. Their calls, queue claims and site listings stay — every link to
    `users` is ON DELETE SET NULL — but no longer name them. 409 `user.self` for yourself."""
    user = await _user(session, user_id)
    if user.id == actor.id:
        raise ApiError(409, "user.self", "you can't delete yourself")
    await session.delete(user)
    await session.commit()
    return Response(status_code=204)
