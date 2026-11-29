"""owners only: the purge may delete status events; crawl_runs.skipped

The crawler keeps owner ("Хозяин") objects only. Realtor objects are deleted by
`app/modules/properties/purge.py`, whole — their status events included — so the append-only
guard on `property_status_events` lets a DELETE through when the transaction set
`realtor.purge = on` (only the purge does). Every UPDATE, and every other DELETE, is still
refused. `crawl_runs.skipped` counts the realtor ads a run left out.

Revision ID: 0015
Revises: 0014
Create Date: 2026-11-29
"""

import sqlalchemy as sa

from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

_GUARD = """
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  -- the realtor purge removes whole objects, their history included
  IF TG_OP = 'DELETE' AND current_setting('realtor.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'property_status_events is append-only';
END;
$$ LANGUAGE plpgsql;
"""

_ORIGINAL_GUARD = """
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'property_status_events is append-only'; END;
$$ LANGUAGE plpgsql;
"""


def upgrade() -> None:
    op.execute(_GUARD)
    op.add_column(
        "crawl_runs",
        sa.Column("skipped", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("crawl_runs", "skipped")
    op.execute(_ORIGINAL_GUARD)
