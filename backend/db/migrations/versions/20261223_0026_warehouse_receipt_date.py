"""Add receipt_date column to warehouse_receipts for backdated import/export tracking.

Revision ID: 20261223_0026
Revises: 20261223_0025
"""

from alembic import op
import sqlalchemy as sa


revision = "20261223_0026"
down_revision = "20261223_0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "warehouse_receipts",
        sa.Column("receipt_date", sa.Date(), nullable=True),
    )
    op.execute("UPDATE warehouse_receipts SET receipt_date = DATE(created_at) WHERE receipt_date IS NULL")
    op.create_index("ix_warehouse_receipts_receipt_date", "warehouse_receipts", ["receipt_date"])


def downgrade() -> None:
    op.drop_index("ix_warehouse_receipts_receipt_date", table_name="warehouse_receipts")
    op.drop_column("warehouse_receipts", "receipt_date")
