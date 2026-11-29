"""The CRM side of the public site: a property's publication (draft, save, publish,
unpublish), listings added by hand from other sites, the list of everything on the site and the
inbox of call-back requests. Any signed-in realtor may publish."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Query, Response, UploadFile
from sqlalchemy import select

from app.api.deps import AdminUser, CurrentUser, SessionDep, SettingsDep
from app.api.problems import PROBLEM_403, PROBLEM_422, problem_response
from app.modules.identity.models import User
from app.modules.site.manual import (
    add_photos,
    create_manual,
    delete_manual,
    manual_or_404,
    manual_view,
    publish_manual,
    remove_photo,
    remove_photo_dir,
    save_manual,
    site_publications,
    unpublish_manual,
)
from app.modules.site.query import site_settings
from app.modules.site.requests import count_new, list_requests, mark_called, request_out, take
from app.modules.site.schemas import (
    ManualPublicationIn,
    ManualPublicationOut,
    PublicationIn,
    PublicationOut,
    PublicationStatus,
    RealtorOut,
    RequestCountOut,
    SitePublicationRow,
    SiteRequestOut,
    SiteSettingsIn,
    SiteSettingsOut,
)
from app.modules.site.service import (
    property_or_404,
    publication_view,
    publish,
    save_publication,
    save_site_settings,
    unpublish,
)

router = APIRouter(tags=["site"])

NOT_FOUND: dict[int | str, dict[str, Any]] = {
    404: problem_response("property (or its publication) not found")
}
MANUAL_NOT_FOUND: dict[int | str, dict[str, Any]] = {
    404: problem_response("manual listing not found")
}


@router.get(
    "/properties/{property_id}/publication",
    response_model=PublicationOut,
    responses={**NOT_FOUND, **PROBLEM_422},
)
async def get_publication(
    property_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> PublicationOut:
    """The saved publication, or a draft prefilled from the property (`saved` false)."""
    prop = await property_or_404(session, property_id)
    return await publication_view(session, prop, user)


@router.put(
    "/properties/{property_id}/publication",
    response_model=PublicationOut,
    responses={**NOT_FOUND, **PROBLEM_422},
)
async def save_publication_endpoint(
    property_id: uuid.UUID, body: PublicationIn, session: SessionDep, user: CurrentUser
) -> PublicationOut:
    """Save the public version. A published listing shows the change at once."""
    prop = await property_or_404(session, property_id)
    await save_publication(session, prop, body, user)
    await session.commit()
    return await publication_view(session, prop, user)


@router.post(
    "/properties/{property_id}/publication/publish",
    response_model=PublicationOut,
    responses={**NOT_FOUND, **PROBLEM_422},
)
async def publish_endpoint(
    property_id: uuid.UUID, body: PublicationIn, session: SessionDep, user: CurrentUser
) -> PublicationOut:
    """Save and publish. 422 `publication.photos_required` / `publication.contact_required`
    when there is nothing to show or nobody to call."""
    prop = await property_or_404(session, property_id)
    await publish(session, prop, body, user, datetime.now(UTC))
    await session.commit()
    return await publication_view(session, prop, user)


@router.post(
    "/properties/{property_id}/publication/unpublish",
    response_model=PublicationOut,
    responses={**NOT_FOUND, **PROBLEM_422},
)
async def unpublish_endpoint(
    property_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> PublicationOut:
    """Take the listing off the site; its link starts answering "not found"."""
    prop = await property_or_404(session, property_id)
    await unpublish(session, prop)
    await session.commit()
    return await publication_view(session, prop, user)


REQUEST_ERRORS: dict[int | str, dict[str, Any]] = {
    404: problem_response("request not found"),
    409: problem_response("another realtor has this request"),
}


@router.get("/site/requests", response_model=list[SiteRequestOut], responses=PROBLEM_422)
async def list_requests_endpoint(
    session: SessionDep, user: CurrentUser, status: Literal["new", "called", "all"] = "new"
) -> list[SiteRequestOut]:
    """Newest first. An agent sees their own and the unassigned requests; an admin sees all."""
    return await list_requests(session, user, None if status == "all" else status)


@router.get("/site/requests/count", response_model=RequestCountOut)
async def count_requests_endpoint(session: SessionDep, user: CurrentUser) -> RequestCountOut:
    return RequestCountOut(new=await count_new(session, user))


@router.post(
    "/site/requests/{request_id}/take",
    response_model=SiteRequestOut,
    responses={**REQUEST_ERRORS, **PROBLEM_422},
)
async def take_request_endpoint(
    request_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> SiteRequestOut:
    req = await take(session, request_id, user)
    await session.commit()
    return await request_out(session, req)


@router.post(
    "/site/requests/{request_id}/called",
    response_model=SiteRequestOut,
    responses={**REQUEST_ERRORS, **PROBLEM_422},
)
async def called_request_endpoint(
    request_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> SiteRequestOut:
    req = await mark_called(session, request_id, user, datetime.now(UTC))
    await session.commit()
    return await request_out(session, req)


def _settings_out(row: object) -> SiteSettingsOut:
    return SiteSettingsOut.model_validate(row, from_attributes=True)


@router.get("/site/settings", response_model=SiteSettingsOut, responses=PROBLEM_403)
async def get_site_settings(session: SessionDep, _: AdminUser) -> SiteSettingsOut:
    row = await site_settings(session)
    await session.commit()
    return _settings_out(row)


@router.put(
    "/site/settings", response_model=SiteSettingsOut, responses={**PROBLEM_403, **PROBLEM_422}
)
async def put_site_settings(
    body: SiteSettingsIn, session: SessionDep, _: AdminUser
) -> SiteSettingsOut:
    """The agency's name and contacts on the public site. 422 `site.invalid_phone` /
    `site.invalid_telegram`."""
    row = await save_site_settings(session, body)
    await session.commit()
    return _settings_out(row)


@router.get("/site/realtors", response_model=list[RealtorOut])
async def list_realtors(session: SessionDep, _: CurrentUser) -> list[RealtorOut]:
    """Active users, for the editor's "who do visitors call" choice (names only)."""
    rows = await session.execute(select(User.id, User.name).where(User.active).order_by(User.name))
    return [RealtorOut(id=uid, name=name) for uid, name in rows]


# --- everything on the site, and listings added by hand ------------------------------------


@router.get("/site/publications", response_model=list[SitePublicationRow], responses=PROBLEM_422)
async def list_site_publications(
    session: SessionDep, user: CurrentUser, status: PublicationStatus | None = None
) -> list[SitePublicationRow]:
    """Every listing on (or meant for) the site, newest change first: the ones published from
    a property and the ones added by hand."""
    return await site_publications(session, status)


@router.post("/site/manual", response_model=ManualPublicationOut, status_code=201)
async def create_manual_endpoint(session: SessionDep, user: CurrentUser) -> ManualPublicationOut:
    """An empty draft for a listing found on another site; the realtor fills it in."""
    pub = await create_manual(session, user)
    await session.commit()
    return await manual_view(session, pub)


@router.get(
    "/site/manual/{publication_id}",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def get_manual(
    publication_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> ManualPublicationOut:
    return await manual_view(session, await manual_or_404(session, publication_id))


@router.put(
    "/site/manual/{publication_id}",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def save_manual_endpoint(
    publication_id: uuid.UUID, body: ManualPublicationIn, session: SessionDep, user: CurrentUser
) -> ManualPublicationOut:
    """Save the listing. A published one shows the change at once."""
    pub = await manual_or_404(session, publication_id)
    await save_manual(session, pub, body)
    await session.commit()
    return await manual_view(session, pub)


@router.post(
    "/site/manual/{publication_id}/publish",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def publish_manual_endpoint(
    publication_id: uuid.UUID, body: ManualPublicationIn, session: SessionDep, user: CurrentUser
) -> ManualPublicationOut:
    """Save and publish. 422 `publication.title_required` / `publication.photos_required` /
    `publication.contact_required` when the listing is not ready."""
    pub = await manual_or_404(session, publication_id)
    await publish_manual(session, pub, body, datetime.now(UTC))
    await session.commit()
    return await manual_view(session, pub)


@router.post(
    "/site/manual/{publication_id}/unpublish",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def unpublish_manual_endpoint(
    publication_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> ManualPublicationOut:
    """Take the listing off the site (it keeps its link for a later publish)."""
    pub = await manual_or_404(session, publication_id)
    await unpublish_manual(session, pub)
    await session.commit()
    return await manual_view(session, pub)


@router.delete(
    "/site/manual/{publication_id}",
    status_code=204,
    response_class=Response,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def delete_manual_endpoint(
    publication_id: uuid.UUID, session: SessionDep, settings: SettingsDep, user: CurrentUser
) -> Response:
    """Delete the listing and its photos; requests about it stay, without the listing."""
    pub = await manual_or_404(session, publication_id)
    await delete_manual(session, pub)
    await session.commit()
    await remove_photo_dir(settings.photo_dir, publication_id)
    return Response(status_code=204)


@router.post(
    "/site/manual/{publication_id}/photos",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def upload_manual_photos(
    publication_id: uuid.UUID,
    photos: Annotated[list[UploadFile], File()],
    session: SessionDep,
    settings: SettingsDep,
    user: CurrentUser,
) -> ManualPublicationOut:
    """Add photos to the listing (stored as JPEGs on this server). 422 `photo.invalid`,
    `photo.too_large` (over 15 MB) or `photo.too_many` (over 30 per listing)."""
    pub = await manual_or_404(session, publication_id)
    uploads = [(f.filename or "photo", await f.read()) for f in photos]
    await add_photos(session, pub, uploads, settings.photo_dir)
    await session.commit()
    return await manual_view(session, pub)


@router.delete(
    "/site/manual/{publication_id}/photos",
    response_model=ManualPublicationOut,
    responses={**MANUAL_NOT_FOUND, **PROBLEM_422},
)
async def delete_manual_photo(
    publication_id: uuid.UUID,
    session: SessionDep,
    settings: SettingsDep,
    user: CurrentUser,
    url: Annotated[str, Query(max_length=500)],
) -> ManualPublicationOut:
    """Remove an uploaded photo from the listing (and from the site, if it was shown)."""
    pub = await manual_or_404(session, publication_id)
    key = await remove_photo(session, pub, url)
    await session.commit()
    (settings.photo_dir / key).unlink(missing_ok=True)
    return await manual_view(session, pub)
