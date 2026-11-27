"""Pages for crawlers and link previews, outside `/api` and the OpenAPI schema: a public listing
with its preview tags (`/elon/<slug>`), the sitemap and robots.txt. Caddy sends these paths
here; everything else the browser loads straight from the React build."""

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, Response

from app.api.deps import SessionDep, SettingsDep
from app.core.settings import Settings
from app.modules.site.models import Publication
from app.modules.site.query import public_listing, public_site, visible
from app.modules.site.shell import ShellCache, inject_meta

router = APIRouter(include_in_schema=False)

# the CRM's paths: kept out of search engines (the public API and photos stay crawlable, as
# Google fetches them while rendering the public pages)
CRM_PATHS = (
    "/login",
    "/dashboard",
    "/properties",
    "/queue",
    "/duplicates",
    "/bot",
    "/settings",
    "/admin",
    "/requests",
)

FALLBACK_SHELL = (
    '<!doctype html><html lang="uz"><head><meta charset="UTF-8" /><title></title></head>'
    '<body><div id="root"></div></body></html>'
)


def site_base(request: Request, settings: Settings) -> str:
    """The public site's origin: PUBLIC_SITE_URL, else what the visitor asked for (Caddy
    passes the Host header and X-Forwarded-Proto)."""
    if settings.public_site_url:
        return settings.public_site_url.rstrip("/")
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    return f"{proto}://{host}"


def _absolute(url: str, base: str) -> str:
    return url if url.startswith(("http://", "https://")) else f"{base}{url}"


@router.get("/elon/{slug}", response_class=HTMLResponse)
async def listing_page(
    slug: str, request: Request, session: SessionDep, settings: SettingsDep
) -> HTMLResponse:
    cache: ShellCache = request.app.state.shell_cache
    shell = await cache.get() or FALLBACK_SHELL
    listing = await public_listing(session, slug)
    if listing is None:
        # the app shows its own "not found"; search engines get the status
        return HTMLResponse(shell, status_code=404)
    base = site_base(request, settings)
    site = await public_site(session)
    url = f"{base}/elon/{slug}"
    description = " ".join(listing.description.split())[:200]
    tags = {
        "description": description,
        "og:type": "website",
        "og:title": listing.title,
        "og:description": description,
        "og:url": url,
        "twitter:card": "summary_large_image",
    }
    if site.agency_name:
        tags["og:site_name"] = site.agency_name
    if listing.cover_url:
        tags["og:image"] = _absolute(listing.cover_url, base)
    title = f"{listing.title} · {site.agency_name}" if site.agency_name else listing.title
    return HTMLResponse(inject_meta(shell, title=title, tags=tags, canonical=url))


@router.get("/sitemap.xml")
async def sitemap(request: Request, session: SessionDep, settings: SettingsDep) -> Response:
    base = site_base(request, settings)
    rows = await session.execute(
        visible()
        .with_only_columns(Publication.slug, Publication.updated_at)
        .order_by(Publication.published_at.desc())
    )
    urls = [f"  <url><loc>{base}/</loc></url>"]
    urls += [
        f"  <url><loc>{base}/elon/{slug}</loc><lastmod>{updated:%Y-%m-%d}</lastmod></url>"
        for slug, updated in rows
    ]
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
    return Response(body, media_type="application/xml")


@router.get("/robots.txt", response_class=PlainTextResponse)
async def robots(request: Request, settings: SettingsDep) -> str:
    lines = ["User-agent: *", "Allow: /", "Allow: /api/v1/public/", "Allow: /api/v1/photos/"]
    lines += ["Disallow: /api/"] + [f"Disallow: {path}" for path in CRM_PATHS]
    lines.append(f"Sitemap: {site_base(request, settings)}/sitemap.xml")
    return "\n".join(lines) + "\n"
