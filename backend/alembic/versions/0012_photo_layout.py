"""publications: photo_layout, gallery_frame

The public site showed every photo cropped to a fixed landscape frame, so OLX's portrait and
small photos came out zoomed in and blurry. A publication now keeps how each chosen photo sits
in its frame ({fit, zoom, x, y}, keyed by URL; a photo without an entry is shown whole) and the
frame of the listing page's gallery.

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-28
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "publications",
        sa.Column(
            "photo_layout",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        "publications",
        sa.Column("gallery_frame", sa.String(length=8), server_default="3:2", nullable=False),
    )
    op.create_check_constraint(
        "ck_publications_gallery_frame",
        "publications",
        "gallery_frame IN ('4:3', '3:2', '16:9', '1:1')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_publications_gallery_frame", "publications", type_="check")
    op.drop_column("publications", "gallery_frame")
    op.drop_column("publications", "photo_layout")
