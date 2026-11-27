"""The public site's API — no login. It reads only published listings whose property is still
available, and only the fields of `PublicCard` / `PublicListing`."""

from datetime import UTC, datetime

from fastapi import APIRouter, Query, Request

from app.api.deps import SessionDep, SettingsDep
from app.api.problems import PROBLEM_422, ApiError, problem_response
from app.modules.listings.schemas import DealType, PropertyType
from app.modules.site.query import PublicFilters, public_cards, public_listing, public_site
from app.modules.site.requests import create_request, hash_ip
from app.modules.site.schemas import (
    PublicListing,
    PublicListingsPage,
    PublicRequestIn,
    PublicSite,
    RequestAccepted,
)

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/site", response_model=PublicSite)
async def get_site(session: SessionDep) -> PublicSite:
    return await public_site(session)


@router.get("/listings", response_model=PublicListingsPage, responses=PROBLEM_422)
async def list_listings(
    session: SessionDep,
    deal: DealType | None = None,
    property_type: PropertyType | None = None,
    district: str | None = Query(default=None, max_length=32),
    price_min: int | None = Query(default=None, ge=0),
    price_max: int | None = Query(default=None, ge=0),
    page: int = Query(default=1, ge=1, le=1000),
) -> PublicListingsPage:
    """Newest first, 12 a page; `counts` holds each type's count under the other filters."""
    filters = PublicFilters(
        deal=deal,
        property_type=property_type,
        district=district or None,
        price_min=price_min,
        price_max=price_max,
    )
    return await public_cards(session, filters, page)


@router.get(
    "/listings/{slug}",
    response_model=PublicListing,
    responses={404: problem_response("no public listing with this address"), **PROBLEM_422},
)
async def get_listing(slug: str, session: SessionDep) -> PublicListing:
    listing = await public_listing(session, slug)
    if listing is None:
        raise ApiError(404, "not_found", "no public listing with this address")
    return listing


def _client_ip(request: Request) -> str:
    """The visitor's address: Caddy puts it first in X-Forwarded-For."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else ""


@router.post(
    "/requests",
    response_model=RequestAccepted,
    status_code=201,
    responses={**PROBLEM_422, 429: problem_response("too many requests from this visitor")},
)
async def create_request_endpoint(
    body: PublicRequestIn, request: Request, session: SessionDep, settings: SettingsDep
) -> RequestAccepted:
    """A call-back request from the site. 422 `request.invalid_phone` for a non-Uzbek number,
    429 `request.too_many` after 5 requests from one visitor in 10 minutes."""
    await create_request(
        session, body, hash_ip(_client_ip(request), settings.jwt_secret), datetime.now(UTC)
    )
    await session.commit()
    return RequestAccepted()
