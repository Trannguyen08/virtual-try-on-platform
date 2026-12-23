"""Add recipient_phone, recipient_address, and linked_order_id to warehouse_receipts."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261223_0027"
down_revision = "20261223_0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("warehouse_receipts", sa.Column("recipient_phone", sa.String(length=32), nullable=True))
    op.add_column("warehouse_receipts", sa.Column("recipient_address", sa.String(length=500), nullable=True))
    op.add_column("warehouse_receipts", sa.Column("linked_order_id", sa.String(length=36), nullable=True))
    op.create_index("ix_warehouse_receipts_linked_order_id", "warehouse_receipts", ["linked_order_id"])


def downgrade() -> None:
    op.drop_index("ix_warehouse_receipts_linked_order_id", table_name="warehouse_receipts")
    op.drop_column("warehouse_receipts", "linked_order_id")
    op.drop_column("warehouse_receipts", "recipient_address")
    op.drop_column("warehouse_receipts", "recipient_phone")
