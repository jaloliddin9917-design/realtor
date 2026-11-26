"""listings + properties: property_type, deal_type, land_area_sotix, subtypes, market

The app now tracks six segments — apartment/house/commercial × rent/sale (OLX categories
1147/13/330/18/11/14) — instead of long-term apartment rentals only. Every row that exists
today is a rent apartment, so the server defaults are also the correct backfill.

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-18
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

TABLES = ("listings", "properties")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(
            table,
            sa.Column("property_type", sa.String(16), nullable=False, server_default="apartment"),
        )
        op.add_column(
            table, sa.Column("deal_type", sa.String(8), nullable=False, server_default="rent")
        )
        op.add_column(table, sa.Column("land_area_sotix", sa.Float(), nullable=True))
        op.add_column(
            table,
            sa.Column(
                "subtypes",
                postgresql.ARRAY(sa.String(24)),
                nullable=False,
                server_default=sa.text("'{}'"),
            ),
        )
        op.add_column(table, sa.Column("market", sa.String(16), nullable=True))
    op.create_index(
        "ix_properties_deal_type_property_type", "properties", ["deal_type", "property_type"]
    )


def downgrade() -> None:
    op.drop_index("ix_properties_deal_type_property_type", table_name="properties")
    for table in TABLES:
        for column in ("market", "subtypes", "land_area_sotix", "deal_type", "property_type"):
            op.drop_column(table, column)
