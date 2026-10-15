"""listings: business_account (the source's own private/business flag)

Adds `business_account` to listings — OLX's "Частное лицо / Бизнес" flag (`isBusiness` on
the ad). Contact scoring treats a business account, like an ad charging a commission, as an
agent: an agency's lone listing with no marker words used to score 0.0 and show as "probable
owner". Nullable (None for sources without such a flag); filled for existing rows by
`python -m app.cli reparse --source <olx source>`, populated going forward by the ingestion
pipeline.

Revision ID: 0009
Revises: 0008
Create Date: 2026-10-15
"""

import sqlalchemy as sa

from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("listings", sa.Column("business_account", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("listings", "business_account")
