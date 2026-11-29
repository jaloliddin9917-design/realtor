import uuid
from datetime import datetime
from typing import Annotated, Literal, cast

from pydantic import BaseModel, Field, StringConstraints

from app.modules.identity.models import User

UserRole = Literal["admin", "agent"]
# a person's name as the admin types it: trimmed, 2–80 characters (the column holds 80)
UserName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]


class LoginIn(BaseModel):
    phone: str
    password: str


class UserCreateIn(BaseModel):
    """Admin Settings "add user" form. `role` is a closed set and `password` a minimum
    length, both enforced here so a bad request is a 422 before the service is called."""

    name: UserName
    phone: str
    password: str = Field(min_length=8, max_length=128)
    role: UserRole


class RefreshIn(BaseModel):
    refresh: str


class TokenPair(BaseModel):
    access: str
    refresh: str
    token_type: Literal["bearer"] = "bearer"


class UserOut(BaseModel):
    id: uuid.UUID
    phone: str
    name: str
    role: str
    locale: str

    @classmethod
    def from_user(cls, user: User) -> "UserOut":
        return cls(
            id=user.id, phone=user.phone_e164, name=user.name, role=user.role, locale=user.locale
        )


class AdminUserOut(BaseModel):
    """One user row for the admin Settings screen. Never carries the password hash."""

    id: uuid.UUID
    name: str
    phone: str
    role: UserRole
    active: bool
    telegram: str | None
    created_at: datetime

    @classmethod
    def from_user(cls, user: User) -> "AdminUserOut":
        return cls(
            id=user.id,
            name=user.name,
            phone=user.phone_e164,
            # plain `str` column; pydantic validates it against UserRole on construction
            role=cast(UserRole, user.role),
            active=user.active,
            telegram=user.telegram,
            created_at=user.created_at,
        )


class UserUpdateIn(BaseModel):
    """An admin's edit of a user: only the fields sent change. `telegram` is the username the
    public site links to (`name`, `@name` or a t.me link; "" clears it); `active` false blocks
    the user (no login, the open session ends at its next request)."""

    name: UserName | None = None
    phone: str | None = None
    role: UserRole | None = None
    telegram: str | None = Field(default=None, max_length=64)
    active: bool | None = None


class UserPasswordIn(BaseModel):
    """A new password an admin sets for a user (used from their next login)."""

    password: str = Field(min_length=8, max_length=128)
