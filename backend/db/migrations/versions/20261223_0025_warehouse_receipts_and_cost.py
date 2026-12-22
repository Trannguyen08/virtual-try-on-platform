"""Add warehouse import/export receipts, item cost_price, and receipt linkage on inventory_movements.

Revision ID: 20261223_0025
Revises: 20261222_0024
"""

from alembic import op
import sqlalchemy as sa


revision = "20261223_0025"
down_revision = "20261222_0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "product_variants",
        sa.Column("cost_price", sa.BigInteger(), nullable=True),
    )

    op.create_table(
        "warehouse_receipts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("receipt_code", sa.String(length=64), nullable=False, unique=True),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("supplier_name", sa.String(length=200), nullable=False),
        sa.Column("batch_code", sa.String(length=100), nullable=True),
        sa.Column("total_quantity", sa.Integer(), nullable=False),
        sa.Column("total_cost", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("payment_status", sa.String(length=16), nullable=False, server_default="paid"),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("created_by", sa.String(length=36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('import', 'export')", name="ck_warehouse_receipt_kind"),
        sa.CheckConstraint("payment_status IN ('paid', 'unpaid')", name="ck_warehouse_receipt_payment"),
        sa.CheckConstraint("total_quantity > 0 AND total_cost >= 0", name="ck_warehouse_receipt_totals"),
    )
    op.create_index("ix_warehouse_receipts_kind_created", "warehouse_receipts", ["kind", "created_at"])

    op.create_table(
        "warehouse_receipt_items",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("receipt_id", sa.String(length=36), sa.ForeignKey("warehouse_receipts.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("variant_id", sa.String(length=36), sa.ForeignKey("product_variants.id"), nullable=False, index=True),
        sa.Column("sku_snapshot", sa.String(length=100), nullable=False),
        sa.Column("product_name_snapshot", sa.String(length=255), nullable=False),
        sa.Column("size_snapshot", sa.String(length=32), nullable=False),
        sa.Column("color_snapshot", sa.String(length=120), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_cost", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("subtotal", sa.BigInteger(), nullable=False, server_default="0"),
        sa.CheckConstraint("quantity > 0 AND unit_cost >= 0 AND subtotal = quantity * unit_cost", name="ck_warehouse_item_amounts"),
    )

    op.add_column(
        "inventory_movements",
        sa.Column("receipt_id", sa.String(length=36), nullable=True),
    )
    op.create_index("ix_inventory_movements_receipt_id", "inventory_movements", ["receipt_id"])


def downgrade() -> None:
    op.drop_index("ix_inventory_movements_receipt_id", table_name="inventory_movements")
    op.drop_column("inventory_movements", "receipt_id")
    op.drop_table("warehouse_receipt_items")
    op.drop_index("ix_warehouse_receipts_kind_created", table_name="warehouse_receipts")
    op.drop_table("warehouse_receipts")
    op.drop_column("product_variants", "cost_price")
