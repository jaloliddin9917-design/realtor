"""properties: queued_at, queued_by — the call queue is filled by hand

The agents' queue used to hold every property due for a check (a new listing after a grace
period, a recheck after the last call): with tens of thousands of crawled properties it was
endless. Now realtors put properties into it themselves (`queued_at`, `queued_by`), and a clear
call result takes one out again. Nothing is queued after this migration: the queue starts empty.

Revision ID: 0014
Revises: 0013
Create Date: 2026-11-28
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("properties", sa.Column("queued_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "properties",
        sa.Column(
            "queued_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_properties_queued_at",
        "properties",
        ["queued_at"],
        postgresql_where=sa.text("queued_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_properties_queued_at", table_name="properties")
    op.drop_column("properties", "queued_by")
    op.drop_column("properties", "queued_at")
