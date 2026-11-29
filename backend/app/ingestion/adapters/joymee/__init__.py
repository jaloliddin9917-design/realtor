"""joymee.uz — owner rentals in Tashkent, from Joymee's own app API.

Each source names one segment (apartments, houses or commercial; long-term rent). A run walks the
segment's owner ads newest first and fetches only new or changed ones, one request every few
seconds. Like the OLX adapter it stops at the first page with nothing new, and reads every page
on a full walk (the first run, then every `full_walk_every`-th), which is what lets removals show.
"""

import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from app.ingestion.adapters.base import (
    AdapterBackoff,
    InvalidListingUrl,
    ListingGone,
    RawPayload,
    RawRef,
)
from app.ingestion.adapters.joymee.api import (
    LIST_DEAL_TYPES,
    LIST_PROPERTY_TYPES,
    SITE,
    ad_to_payload,
    detail_url,
    iso_time,
    item_signature,
    list_url,
)
from app.ingestion.http import HttpClient, HttpResponse, RateLimiter, backoff_delay
from app.modules.listings.models import RawListing, Source
from app.modules.listings.service import SeenWindow

_HOSTS = ("joymee.uz", "www.joymee.uz")
_AD_PATH = re.compile(r"^/(?:[a-z]{2}/)?announcements/(?:[^/]*?)(\d+)/?$")
ACTIVE = 1
# Joymee's API is Django REST Framework: a browser-like Accept (ours impersonates Chrome) gets its
# HTML "browsable API" page instead of JSON — always ask for JSON
JSON = {"Accept": "application/json"}


def announcement_id_from_url(url: str) -> str:
    """The ad id in a pasted `joymee.uz/announcements/<id>` link (a slug may precede it)."""
    parts = urlsplit(url)
    match = _AD_PATH.match(parts.path)
    if parts.netloc.lower() not in _HOSTS or match is None:
        raise InvalidListingUrl(f"not a joymee ad url: {url}")
    return match.group(1)


@dataclass
class _Walk:
    walked: dict[str, str] = field(default_factory=dict)  # id → signature
    boundary: list[datetime] = field(default_factory=list)
    full: bool = False


class JoymeeAdapter:
    kind = "joymee"

    def __init__(
        self,
        http: HttpClient,
        limiter: RateLimiter,
        *,
        photo_limiter: RateLimiter | None = None,
        max_pages: int = 60,
        full_walk_every: int = 4,
    ) -> None:
        self.http, self.limiter = http, limiter
        self.photo_limiter = photo_limiter or limiter
        self.max_pages, self.full_walk_every = max_pages, full_walk_every
        self._walks: dict[str, _Walk] = {}
        self._confirmed: dict[str, dict[str, str]] = {}

    async def _get(
        self,
        url: str,
        limiter: RateLimiter | None = None,
        headers: dict[str, str] | None = None,
    ) -> HttpResponse:
        await (limiter or self.limiter).wait()
        response = await self.http.get(url, headers=headers)
        if response.status in (403, 429):
            raise AdapterBackoff(backoff_delay(0), f"joymee http {response.status}")
        return response

    async def _json(self, url: str) -> Any:
        """The decoded body, or None for a 404."""
        response = await self._get(url, headers=JSON)
        if response.status == 404:
            return None
        if response.status != 200:
            raise RuntimeError(f"joymee {url}: http {response.status}")
        return json.loads(response.text)

    async def discover(self, source: Source) -> AsyncIterator[RawRef]:
        property_type = str(source.config.get("property_type", "apartment"))
        deal_type = str(source.config.get("deal_type", "rent"))
        if property_type not in LIST_PROPERTY_TYPES or deal_type not in LIST_DEAL_TYPES:
            raise RuntimeError(f"joymee cannot list {deal_type} {property_type}")
        known: dict[str, str] = dict(source.state.get("known", {}))
        run_counter = int(source.state.get("run_counter", 0)) + 1
        walk = _Walk(full=run_counter == 1 or run_counter % self.full_walk_every == 0)
        self._walks[str(source.id)] = walk
        self._confirmed[str(source.id)] = {}
        for page in range(1, self.max_pages + 1):
            data = await self._json(list_url(property_type, deal_type, page))
            if data is None:
                if page == 1:
                    raise RuntimeError("joymee list page 1 not found")
                break
            items = [i for i in data.get("results") or [] if isinstance(i, dict) and i.get("id")]
            if not items:
                break
            fresh = 0
            for item in items:
                ext, sig = str(item["id"]), item_signature(item)
                walk.walked[ext] = sig
                posted = iso_time(item.get("ads_at"))
                if posted is not None:
                    walk.boundary.append(posted)
                if known.get(ext) != sig:
                    fresh += 1
                    yield RawRef(
                        external_id=ext,
                        url=f"{SITE}/announcements/{ext}",
                        posted_at=posted,
                        meta={"sig": sig, "source_id": str(source.id)},
                    )
            if page >= int(data.get("total_pages") or 1):
                break
            if not walk.full and fresh == 0:
                break
        source.state = {**source.state, "run_counter": run_counter}

    def _confirm(self, ref: RawRef) -> None:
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

    async def _fetch(self, announcement_id: str) -> RawPayload:
        ad = await self._json(detail_url(announcement_id))
        if not isinstance(ad, dict) or ad.get("status") != ACTIVE:
            raise ListingGone(announcement_id)
        return ad_to_payload(ad)

    async def fetch_by_url(self, url: str) -> RawPayload:
        return await self._fetch(announcement_id_from_url(url))

    async def seen_window(self, source: Source) -> SeenWindow | None:
        walk = self._walks.pop(str(source.id), None)
        if walk is None:
            return None
        confirmed = self._confirmed.pop(str(source.id), {})
        known: dict[str, str] = dict(source.state.get("known", {}))
        if walk.full:
            # rebuilt from what is listed now, so delisted ads drop out
            new_known = {
                e: s for e, s in walk.walked.items() if s == known.get(e) or e in confirmed
            }
        else:
            new_known = {**known, **confirmed}
        source.state = {**source.state, "known": new_known}
        # newest first: everything posted after the oldest walked ad was on the walk
        return SeenWindow(
            ids=set(walk.walked), oldest_posted_at=min(walk.boundary) if walk.boundary else None
        )

    async def download_photo(self, ref: Any) -> bytes:
        response = await self._get(str(ref), self.photo_limiter)
        if response.status != 200:
            raise RuntimeError(f"joymee photo {ref}: http {response.status}")
        return response.content

    async def rebuild_payload(self, raw: RawListing) -> RawPayload:
        return ad_to_payload(raw.payload["ad"])

    async def aclose(self) -> None:
        """Nothing to release: the HTTP client is shared with, and closed by, the OLX adapter."""
