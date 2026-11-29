"""publications: manual listings (no property), publication_photos

Realtors also put listings they find on other sites onto the public site by hand, without a
CRM property. Such a publication (kind "manual") keeps its own facts, two CRM-only notes
(where it was found, whom to call) and its uploaded photos in `publication_photos`.

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-28
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

KIND_SHAPE = (
    "(kind = 'property' AND property_id IS NOT NULL) OR (kind = 'manual' AND "
    "property_id IS NULL AND deal_type IS NOT NULL AND property_type IS NOT NULL)"
)


def upgrade() -> None:
    op.alter_column(
        "publications", "property_id", existing_type=postgresql.UUID(as_uuid=True), nullable=True
    )
    op.add_column(
        "publications",
        sa.Column("kind", sa.String(12), nullable=False, server_default="property"),
    )
    for column in (
        sa.Column("deal_type", sa.String(8), nullable=True),
        sa.Column("property_type", sa.String(16), nullable=True),
        sa.Column("subtypes", postgresql.ARRAY(sa.String(24)), nullable=False, server_default="{}"),
        sa.Column("district", sa.String(32), nullable=True),
        sa.Column("rooms", sa.Integer(), nullable=True),
        sa.Column("area_sqm", sa.Float(), nullable=True),
        sa.Column("floor", sa.Integer(), nullable=True),
        sa.Column("total_floors", sa.Integer(), nullable=True),
        sa.Column("land_area_sotix", sa.Float(), nullable=True),
        sa.Column("source_note", sa.Text(), nullable=False, server_default=""),
        sa.Column("owner_contact", sa.String(64), nullable=False, server_default=""),
    ):
        op.add_column("publications", column)
    op.create_check_constraint(
        "ck_publications_kind", "publications", "kind IN ('property', 'manual')"
    )
    op.create_check_constraint("ck_publications_kind_shape", "publications", KIND_SHAPE)
    op.create_table(
        "publication_photos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "publication_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("publications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("storage_key", sa.String(200), nullable=False, unique=True),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index(
        "ix_publication_photos_publication_id", "publication_photos", ["publication_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_publication_photos_publication_id", table_name="publication_photos")
    op.drop_table("publication_photos")
    # a manual listing has no property to stay attached to
    op.execute("DELETE FROM publications WHERE kind = 'manual'")
    op.drop_constraint("ck_publications_kind_shape", "publications", type_="check")
    op.drop_constraint("ck_publications_kind", "publications", type_="check")
    for name in (
        "owner_contact",
        "source_note",
        "land_area_sotix",
        "total_floors",
        "floor",
        "area_sqm",
        "rooms",
        "district",
        "subtypes",
        "property_type",
        "deal_type",
        "kind",
    ):
        op.drop_column("publications", name)
    op.alter_column(
        "publications", "property_id", existing_type=postgresql.UUID(as_uuid=True), nullable=False
    )
