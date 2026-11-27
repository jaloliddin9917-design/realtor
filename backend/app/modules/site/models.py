"""The public site's tables: the agency's settings, each property's public version
(`Publication`) and the call-back requests visitors leave (`SiteRequest`)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    func,
    true,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin

PUBLICATION_STATUSES = ("draft", "published", "unpublished")
LOCATION_MODES = ("area", "district")
REQUEST_STATUSES = ("new", "called")


class SiteSettings(Base):
    """The one row (id 1) of the agency's name and contacts, set by an admin."""

    __tablename__ = "site_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_site_settings_single_row"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    agency_name: Mapped[str] = mapped_column(
        String(80), nullable=False, default="", server_default=""
    )
    phone: Mapped[str] = mapped_column(String(16), nullable=False, default="", server_default="")
    telegram: Mapped[str] = mapped_column(String(32), nullable=False, default="", server_default="")
    address: Mapped[str] = mapped_column(String(200), nullable=False, default="", server_default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class Publication(IdMixin, TimestampMixin, Base):
    """A property's public version. The slug is fixed at the first publish, so a shared link
    keeps working after edits and after an unpublish/publish round trip."""

    __tablename__ = "publications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'published', 'unpublished')", name="ck_publications_status"
        ),
        CheckConstraint(
            "location_mode IN ('area', 'district')", name="ck_publications_location_mode"
        ),
        Index("ix_publications_status_published_at", "status", "published_at"),
    )

    property_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    slug: Mapped[str | None] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(
        String(12), nullable=False, default="draft", server_default="draft"
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    # display URLs of the chosen photos, in order; the first is the cover
    photo_urls: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, default=list, server_default="{}"
    )
    show_price: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    # None = the property's own price
    price_usd_minor: Mapped[int | None] = mapped_column(BigInteger)
    contact_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    location_mode: Mapped[str] = mapped_column(
        String(12), nullable=False, default="area", server_default="area"
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class SiteRequest(IdMixin, Base):
    """A visitor's call-back request: about one listing (assigned to its contact realtor) or a
    general wish (unassigned until a realtor takes it)."""

    __tablename__ = "site_requests"
    __table_args__ = (
        CheckConstraint("status IN ('new', 'called')", name="ck_site_requests_status"),
        Index("ix_site_requests_status", "status"),
        Index("ix_site_requests_assigned_user_id", "assigned_user_id"),
        Index("ix_site_requests_ip_hash_created_at", "ip_hash", "created_at"),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    phone: Mapped[str] = mapped_column(String(16), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    wish: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    publication_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("publications.id", ondelete="SET NULL")
    )
    assigned_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column(
        String(8), nullable=False, default="new", server_default="new"
    )
    called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    called_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    # salted hash of the visitor's IP, only to rate-limit the public form
    ip_hash: Mapped[str] = mapped_column(String(64), nullable=False, default="", server_default="")
