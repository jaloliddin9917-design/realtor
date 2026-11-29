import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin


class Property(IdMixin, TimestampMixin, Base):
    __tablename__ = "properties"
    __table_args__ = (
        Index("ix_properties_search", "search_vector", postgresql_using="gin"),
        Index("ix_properties_deal_type_property_type", "deal_type", "property_type"),
        Index(
            "ix_properties_queued_at", "queued_at", postgresql_where=text("queued_at IS NOT NULL")
        ),
    )

    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="new"
    )  # new | active | inactive
    district: Mapped[str | None] = mapped_column(String(32), index=True)
    rooms: Mapped[int | None] = mapped_column(Integer)
    floor: Mapped[int | None] = mapped_column(Integer)
    total_floors: Mapped[int | None] = mapped_column(Integer)
    area_sqm: Mapped[float | None] = mapped_column(Float)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    location_radius_m: Mapped[int | None] = mapped_column(Integer)
    location_label: Mapped[str | None] = mapped_column(Text)
    building_type: Mapped[str | None] = mapped_column(String(16))
    is_furnished: Mapped[bool | None] = mapped_column(Boolean)
    renovation: Mapped[str | None] = mapped_column(String(16))
    year_built: Mapped[int | None] = mapped_column(Integer)
    # The segment, rolled up from the listings (which always share it — dedupe never crosses
    # segments), and its type-specific facts.
    property_type: Mapped[str] = mapped_column(
        String(16), nullable=False, default="apartment", server_default="apartment"
    )
    deal_type: Mapped[str] = mapped_column(
        String(8), nullable=False, default="rent", server_default="rent"
    )
    land_area_sotix: Mapped[float | None] = mapped_column(Float)
    subtypes: Mapped[list[str]] = mapped_column(
        ARRAY(String(24)), nullable=False, default=list, server_default=text("'{}'")
    )
    market: Mapped[str | None] = mapped_column(String(16))
    price_usd_min_minor: Mapped[int | None] = mapped_column(BigInteger)
    probable_owner_contact_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("contacts.id", ondelete="SET NULL")
    )
    owner_confidence: Mapped[float | None] = mapped_column(Float)
    source_removed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    needs_recheck: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    search_vector: Mapped[str | None] = mapped_column(TSVECTOR)
    # --- availability / agent-queue (m1-2) -----------------------------------------
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    assigned_agent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    assignment_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # In the agents' call queue since then: realtors put a property there by hand, and a clear
    # call result takes it out again. NULL = not in the queue.
    queued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    queued_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    terms: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )


class PropertyStatusEvent(Base):
    __tablename__ = "property_status_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    property_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), nullable=False, index=True
    )
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16), nullable=False)
    actor_type: Mapped[str] = mapped_column(
        String(16), nullable=False
    )  # crawler | agent | admin | bot
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
