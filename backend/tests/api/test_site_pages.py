"""Pages for link previews and crawlers (spec 2026-11-27-public-site): `/elon/<slug>` is the app
shell with the listing's tags, a hidden listing answers 404, plus the sitemap and robots.txt."""

from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.settings import Settings
from app.modules.identity.models import User
from app.modules.listings.models import ListingPhoto, Source
from app.modules.properties.models import Property
from app.modules.site.models import SiteSettings
from app.modules.site.schemas import PublicationIn
from app.modules.site.service import publish
from app.modules.site.shell import ShellCache, inject_meta
from tests.api.test_properties_list import listing_of, seed

NOW = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
SHELL = (
    '<!doctype html><html lang="uz"><head><meta charset="UTF-8" /><title>Realtor CRM</title>'
    '</head><body><div id="root"></div><script type="module" src="/assets/index.js"></script>'
    "</body></html>"
)


async def stub_fetch(url: str) -> str:
    return SHELL


@pytest.fixture
async def published(
    api: tuple[FastAPI, httpx.AsyncClient], db: AsyncSession, settings: Settings, agent: User
) -> tuple[Property, str]:
    api[0].state.shell_cache = ShellCache("http://shell.test/", fetch=stub_fetch)
    db.add(SiteSettings(agency_name="Uy agentligi"))
    src = Source(kind="olx", name="olx-pages", config={"url": "https://www.olx.uz/x/"})
    db.add(src)
    await db.flush()
    prop = await seed(
        db,
        settings,
        src,
        "pg1",
        "Сдаётся квартира +998901110001",
        {
            "rooms": 2,
            "district": "yakkasaroy",
            "price_amount_minor": 50000,
            "price_currency": "USD",
        },
    )
    listing = await listing_of(db, prop)
    db.add(ListingPhoto(listing_id=listing.id, position=0, source_url="https://cdn.example/c.jpg"))
    await db.flush()
    body = PublicationIn(
        title='2 xonali "Yakkasaroy" <b>uy</b>',
        description="Yorug' va shinam kvartira,\nmetro yaqinida.",
        photo_urls=["https://cdn.example/c.jpg"],
        contact_user_id=agent.id,
    )
    pub = await publish(db, prop, body, agent, NOW)
    assert pub.slug is not None
    return prop, pub.slug


async def test_a_listing_link_carries_its_preview_tags(
    client: httpx.AsyncClient, published: tuple[Property, str]
) -> None:
    _, slug = published
    r = await client.get(f"/elon/{slug}")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    page = r.text
    assert (
        "<title>2 xonali &quot;Yakkasaroy&quot; &lt;b&gt;uy&lt;/b&gt; · Uy agentligi</title>"
        in page
    )
    assert '<meta property="og:image" content="https://cdn.example/c.jpg" />' in page
    assert '<meta property="og:site_name" content="Uy agentligi" />' in page
    assert (
        '<meta name="description" content="Yorug&#x27; va shinam kvartira, metro yaqinida." />'
        in page
    )
    assert f'<link rel="canonical" href="http://test/elon/{slug}" />' in page
    assert '<script type="module" src="/assets/index.js"></script>' in page  # the app still boots
    assert "<b>uy</b>" not in page  # realtors' text never becomes markup


async def test_a_hidden_listing_link_is_not_found(
    client: httpx.AsyncClient, db: AsyncSession, published: tuple[Property, str]
) -> None:
    prop, slug = published
    prop.status = "inactive"
    await db.flush()
    r = await client.get(f"/elon/{slug}")
    assert r.status_code == 404 and "og:title" not in r.text and "Realtor CRM" in r.text


async def test_the_sitemap_lists_the_public_listings(
    client: httpx.AsyncClient, settings: Settings, published: tuple[Property, str]
) -> None:
    _, slug = published
    settings.public_site_url = "https://uy.example/"
    r = await client.get("/sitemap.xml")
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/xml")
    assert "<loc>https://uy.example/</loc>" in r.text
    assert f"<loc>https://uy.example/elon/{slug}</loc>" in r.text


async def test_robots_keeps_the_crm_out_and_points_at_the_sitemap(
    client: httpx.AsyncClient,
) -> None:
    text = (await client.get("/robots.txt")).text
    assert "Disallow: /properties" in text and "Disallow: /login" in text
    assert "Allow: /api/v1/public/" in text and "Sitemap: http://test/sitemap.xml" in text


async def test_the_shell_keeps_the_last_good_copy_when_a_fetch_fails() -> None:
    calls = {"n": 0}

    async def flaky(url: str) -> str:
        calls["n"] += 1
        if calls["n"] > 1:
            raise OSError("caddy is restarting")
        return SHELL

    cache = ShellCache("http://shell.test/", ttl=0, fetch=flaky)
    assert await cache.get() == SHELL
    assert await cache.get() == SHELL  # refetch failed: the stale copy stays


def test_inject_meta_survives_backslashes_in_titles() -> None:
    page = inject_meta(SHELL, title=r"Uy \1 \g<0>", tags={}, canonical="https://x/")
    assert r"<title>Uy \1 \g&lt;0&gt;</title>" in page
