"""The React app's index.html with a listing's title, description and preview image written in.

Telegram (and other link previews) read a page's HTML without running JavaScript, so the API
serves `/elon/<slug>` itself: the app's shell, fetched from Caddy's internal file server and
cached for a minute, plus the listing's tags. The browser then boots the app as usual.
"""

import html
import re
import time
from collections.abc import Awaitable, Callable

import httpx
import structlog

log = structlog.get_logger()

Fetch = Callable[[str], Awaitable[str]]


async def _http_fetch(url: str) -> str:
    async with httpx.AsyncClient(timeout=3.0) as client:
        response = await client.get(url)
        response.raise_for_status()
        return response.text


class ShellCache:
    """The app shell, refetched at most every `ttl` seconds; on a failed fetch the last good
    copy is kept (None before the first success)."""

    def __init__(self, url: str, ttl: float = 60.0, fetch: Fetch | None = None) -> None:
        self.url, self.ttl, self._fetch = url, ttl, fetch or _http_fetch
        self._shell: str | None = None
        self._at = 0.0

    async def get(self) -> str | None:
        if self._shell is None or time.monotonic() - self._at > self.ttl:
            try:
                self._shell = await self._fetch(self.url)
                self._at = time.monotonic()
            except Exception as exc:  # the page still works from the stale copy or a stub
                log.warning("spa_shell_fetch_failed", url=self.url, error=str(exc))
        return self._shell


def inject_meta(shell: str, *, title: str, tags: dict[str, str], canonical: str) -> str:
    """The shell with its <title> replaced and the listing's meta tags before </head>. Every
    value is HTML-escaped: titles and descriptions are realtors' free text."""
    esc = html.escape
    # a function, not a string: re.sub would read backslashes in the title as group references
    new_title = f"<title>{esc(title)}</title>"
    out = re.sub(r"<title>.*?</title>", lambda _: new_title, shell, count=1, flags=re.S)
    lines = [f'<link rel="canonical" href="{esc(canonical, quote=True)}" />']
    for key, value in tags.items():
        attr = "name" if key in ("description",) or key.startswith("twitter:") else "property"
        lines.append(f'<meta {attr}="{esc(key, quote=True)}" content="{esc(value, quote=True)}" />')
    block = "\n    ".join(lines)
    return out.replace("</head>", f"    {block}\n  </head>", 1)
