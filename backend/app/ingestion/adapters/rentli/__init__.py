"""rentli.uz — owner rentals in Tashkent ("vositachilarsiz"), re-posted from OLX, Joymee and
Telegram channels.

Polite and robots-friendly: the sitemap (one request) lists every active property with the time
it last changed; only new or changed properties are fetched, one page every few seconds. Rentli's
`/api/` is off-limits in its robots.txt and is never used.
"""

import re
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import urlsplit

from app.ingestion.adapters.base import (
    AdapterBackoff,
    InvalidListingUrl,
    ListingGone,
    RawPayload,
    RawRef,
)
from app.ingestion.adapters.rentli.page import (
    BASE,
    extract_property,
    iso_time,
    parse_sitemap,
    property_to_payload,
)
from app.ingestion.http import HttpClient, HttpResponse, RateLimiter, backoff_delay
from app.modules.listings.models import RawListing, Source
from app.modules.listings.service import SeenWindow

_HOSTS = ("rentli.uz", "www.rentli.uz")
_PROPERTY_PATH = re.compile(r"^/(?:[a-z]{2}/)?property/(\d+)/?$")


def property_id_from_url(url: str) -> str:
    """The property id in a pasted `rentli.uz/<lang>/property/<id>` link."""
    parts = urlsplit(url)
    match = _PROPERTY_PATH.match(parts.path)
    if parts.netloc.lower() not in _HOSTS or match is None:
        raise InvalidListingUrl(f"not a rentli property url: {url}")
    return match.group(1)


class RentliAdapter:
    kind = "rentli"

    def __init__(
        self, http: HttpClient, limiter: RateLimiter, *, photo_limiter: RateLimiter | None = None
    ) -> None:
        self.http, self.limiter = http, limiter
        self.photo_limiter = photo_limiter or limiter
        # per source id: what this pass's sitemap listed (id → lastmod), and what was handled
        self._walks: dict[str, dict[str, str]] = {}
        self._confirmed: dict[str, dict[str, str]] = {}

    async def _get(self, url: str, limiter: RateLimiter | None = None) -> HttpResponse:
        await (limiter or self.limiter).wait()
        response = await self.http.get(url)
        if response.status in (403, 429):
            raise AdapterBackoff(backoff_delay(0), f"rentli http {response.status}")
        return response

    async def discover(self, source: Source) -> AsyncIterator[RawRef]:
        response = await self._get(f"{BASE}/sitemap.xml")
        if response.status != 200:
            raise RuntimeError(f"rentli sitemap: http {response.status}")
        listed = parse_sitemap(response.text)
        known: dict[str, str] = dict(source.state.get("known", {}))
        self._walks[str(source.id)] = listed
        self._confirmed[str(source.id)] = {}
        for pid, lastmod in listed.items():
            if known.get(pid) != lastmod:
                yield RawRef(
                    external_id=pid,
                    url=f"{BASE}/uz/property/{pid}",
                    posted_at=None,
                    meta={"sig": lastmod, "source_id": str(source.id)},
                )

    def _confirm(self, ref: RawRef) -> None:
        """Handled (fetched, or found gone): `seen_window` may remember its lastmod."""
        sig, source_id = ref.meta.get("sig"), ref.meta.get("source_id")
        if sig is not None and source_id is not None:
            self._confirmed.setdefault(str(source_id), {})[ref.external_id] = str(sig)

    async def fetch(self, ref: RawRef) -> RawPayload:
        try:
            payload = await self._fetch(ref.external_id)
        except ListingGone:
            self._confirm(ref)
            raise
        self._confirm(ref)
        return payload

    async def _fetch(self, pid: str) -> RawPayload:
        response = await self._get(f"{BASE}/uz/property/{pid}")
        if response.status == 404:
            raise ListingGone(pid)
        if response.status != 200:
            raise RuntimeError(f"rentli property {pid}: http {response.status}")
        prop, ld = extract_property(response.text, pid)
        if prop.get("status") != "active":
            raise ListingGone(pid)
        return property_to_payload(prop, ld)

    async def fetch_by_url(self, url: str) -> RawPayload:
        return await self._fetch(property_id_from_url(url))

    async def seen_window(self, source: Source) -> SeenWindow | None:
        listed = self._walks.pop(str(source.id), None)
        if listed is None:
            return None
        confirmed = self._confirmed.pop(str(source.id), {})
        known: dict[str, str] = dict(source.state.get("known", {}))
        # what the sitemap lists now: an unchanged property keeps its mark, a handled one takes
        # the new one, and one that dropped out of the sitemap is forgotten
        source.state = {
            **source.state,
            "known": {
                pid: lastmod
                for pid, lastmod in listed.items()
                if known.get(pid) == lastmod or pid in confirmed
            },
        }
        # The sitemap may stop at its most recently changed properties, so only a listing
        # posted after the oldest one it lists can be told missing from it.
        times = [t for t in (iso_time(v) for v in listed.values()) if t is not None]
        return SeenWindow(ids=set(listed), oldest_posted_at=min(times) if times else None)

    async def download_photo(self, ref: Any) -> bytes:
        response = await self._get(str(ref), self.photo_limiter)
        if response.status != 200:
            raise RuntimeError(f"rentli photo {ref}: http {response.status}")
        return response.content

    async def rebuild_payload(self, raw: RawListing) -> RawPayload:
        return property_to_payload(raw.payload["property"], raw.payload.get("ld"))

    async def aclose(self) -> None:
        """Nothing to release: the HTTP client is shared with, and closed by, the OLX adapter."""
