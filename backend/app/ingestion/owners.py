"""Owners only: whether a crawled ad is a realtor's, so the crawl can leave it out.

The OLX crawl already lists private persons only (`olx.page_url`); this catches the realtors that
get through anyway, before anything is stored: an ad from a business account, an ad that charges
a commission ("Комиссионные: Да"), or one whose poster — a phone or Telegram name in the text, or
the source's own hint such as the OLX account — is a contact already known as a realtor. A hand
decision on a contact wins over the computed classification, as everywhere else. Contacts are
kept when realtor objects are purged, so a known realtor's next ads keep being left out.
"""

from typing import Literal

from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.ingestion.adapters.base import RawPayload
from app.ingestion.parse import parse_text
from app.modules.contacts.models import Contact

RealtorReason = Literal["business_account", "commission", "known_realtor"]


def poster_identities(payload: RawPayload) -> list[tuple[str, str]]:
    """The (kind, identifier) pairs the stored listing would be linked to — the same set
    `persist_parsed` builds: phones and a Telegram name found in the text, then the hints."""
    try:
        parsed = parse_text(
            payload.text, sender_username=payload.sender_username, structured=payload.structured
        )
    except Exception:  # noqa: BLE001 — an unparseable ad is process_raw's to record, not ours
        return list(payload.contact_hints)
    identities: list[tuple[str, str]] = [("phone", p) for p in parsed.phones]
    if parsed.telegram_username:
        identities.append(("telegram", parsed.telegram_username))
    identities.extend(payload.contact_hints)
    return identities


async def realtor_reason(session: AsyncSession, payload: RawPayload) -> RealtorReason | None:
    """Why this crawled ad is a realtor's, or None for an owner's."""
    structured = payload.structured or {}
    if structured.get("business_account") is True:
        return "business_account"
    if (structured.get("attributes") or {}).get("commission") is True:
        return "commission"
    identities = poster_identities(payload)
    if identities:
        known = await session.scalar(
            select(Contact.id)
            .where(
                tuple_(Contact.kind, Contact.identifier).in_(identities),
                func.coalesce(Contact.human_decision, Contact.classification) == "agent",
            )
            .limit(1)
        )
        if known is not None:
            return "known_realtor"
    return None
