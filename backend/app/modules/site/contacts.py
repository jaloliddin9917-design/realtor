"""Spellings people type for a Telegram account, reduced to the bare username."""

import re

USERNAME_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]{4,31}")


def normalize_telegram(raw: str) -> str | None:
    """`name` from `name`, `@name` or `https://t.me/name`; "" for an empty value; None when it
    can't be a Telegram username (5–32 letters, digits or _, starting with a letter)."""
    value = raw.strip()
    if not value:
        return ""
    value = re.sub(r"^(https?://)?(www\.)?(t|telegram)\.me/", "", value, flags=re.I)
    value = value.lstrip("@").strip("/")
    return value if USERNAME_RE.fullmatch(value) else None
