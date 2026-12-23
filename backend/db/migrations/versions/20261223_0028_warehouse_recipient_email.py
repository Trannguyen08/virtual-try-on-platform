"""Add recipient_email column to warehouse_receipts."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261223_0028"
down_revision = "20261223_0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("warehouse_receipts", sa.Column("recipient_email", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("warehouse_receipts", "recipient_email")
