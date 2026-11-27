"""public site: site_settings, publications, site_requests, users.telegram

The agency's public site shows the listings realtors publish from the CRM. `publications`
holds each property's public version (its own title, text, chosen photos, price and contact
realtor), `site_requests` the call-back requests visitors leave, and `site_settings` the one
row of the agency's name and contacts. Realtors get a Telegram username for the site.

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-27
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def _created_at() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
    )


def _updated_at() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
    )


def upgrade() -> None:
    op.add_column("users", sa.Column("telegram", sa.String(32), nullable=True))

    op.create_table(
        "site_settings",
        sa.Column("id", sa.SmallInteger(), primary_key=True),
        sa.Column("agency_name", sa.String(80), nullable=False, server_default=""),
        sa.Column("phone", sa.String(16), nullable=False, server_default=""),
        sa.Column("telegram", sa.String(32), nullable=False, server_default=""),
        sa.Column("address", sa.String(200), nullable=False, server_default=""),
        _updated_at(),
        sa.CheckConstraint("id = 1", name="ck_site_settings_single_row"),
    )

    op.create_table(
        "publications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "property_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("properties.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("slug", sa.String(64), nullable=True, unique=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="draft"),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("photo_urls", postgresql.ARRAY(sa.Text()), nullable=False, server_default="{}"),
        sa.Column("show_price", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("price_usd_minor", sa.BigInteger(), nullable=True),
        sa.Column(
            "contact_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("location_mode", sa.String(12), nullable=False, server_default="area"),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        _created_at(),
        _updated_at(),
        sa.CheckConstraint(
            "status IN ('draft', 'published', 'unpublished')", name="ck_publications_status"
        ),
        sa.CheckConstraint(
            "location_mode IN ('area', 'district')", name="ck_publications_location_mode"
        ),
    )
    op.create_index(
        "ix_publications_status_published_at", "publications", ["status", "published_at"]
    )

    op.create_table(
        "site_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        _created_at(),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("phone", sa.String(16), nullable=False),
        sa.Column("message", sa.Text(), nullable=False, server_default=""),
        sa.Column("wish", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "publication_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("publications.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "assigned_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("status", sa.String(8), nullable=False, server_default="new"),
        sa.Column("called_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "called_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("ip_hash", sa.String(64), nullable=False, server_default=""),
        sa.CheckConstraint("status IN ('new', 'called')", name="ck_site_requests_status"),
    )
    op.create_index("ix_site_requests_status", "site_requests", ["status"])
    op.create_index("ix_site_requests_assigned_user_id", "site_requests", ["assigned_user_id"])
    op.create_index(
        "ix_site_requests_ip_hash_created_at", "site_requests", ["ip_hash", "created_at"]
    )


def downgrade() -> None:
    op.drop_table("site_requests")
    op.drop_table("publications")
    op.drop_table("site_settings")
    op.drop_column("users", "telegram")
