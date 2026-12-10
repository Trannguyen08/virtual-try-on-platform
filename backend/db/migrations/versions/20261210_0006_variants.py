"""Variants and auditable inventory; legacy options are never stock.

Revision ID: 20261210_0006
Revises: 20261210_0005
"""
from uuid import uuid5, NAMESPACE_URL
from datetime import datetime, timezone
from alembic import op
import sqlalchemy as sa

revision = "20261210_0006"
down_revision = "20261210_0005"
branch_labels = depends_on = None


def upgrade():
    variants = op.create_table(
        "product_variants",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("product_id", sa.String(100), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("sku", sa.String(100), nullable=False, unique=True),
        sa.Column("size", sa.String(32), nullable=False),
        sa.Column("color", sa.String(120), nullable=False),
        sa.Column("price_override", sa.Integer()),
        sa.Column("stock_quantity", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("product_id", "size", "color", name="uq_variant_options"),
        sa.CheckConstraint("stock_quantity >= 0", name="ck_variant_stock"),
        sa.CheckConstraint("price_override IS NULL OR price_override >= 0", name="ck_variant_price"),
    )
    op.create_index("ix_product_variants_product_id", "product_variants", ["product_id"])
    op.create_table(
        "inventory_movements",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("variant_id", sa.String(36), sa.ForeignKey("product_variants.id"), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("balance_after", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(255), nullable=False),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("quantity != 0", name="ck_movement_quantity"),
        sa.CheckConstraint("balance_after >= 0", name="ck_movement_balance"),
    )
    op.create_index("ix_inventory_movements_variant_id", "inventory_movements", ["variant_id"])
    connection = op.get_bind()
    products = sa.table("products", sa.column("id"), sa.column("available_sizes", sa.JSON), sa.column("colors", sa.JSON))
    for product in connection.execute(sa.select(products)).mappings():
        sizes, colors = product["available_sizes"], product["colors"]
        if not isinstance(sizes, list) or not isinstance(colors, list):
            continue
        valid_sizes = {s.strip() for s in sizes if isinstance(s, str) and 0 < len(s.strip()) <= 32}
        valid_colors = {c["name"].strip() for c in colors if isinstance(c, dict) and isinstance(c.get("name"), str) and 0 < len(c["name"].strip()) <= 120}
        for size in sorted(valid_sizes):
            for color in sorted(valid_colors):
                identifier = str(uuid5(NAMESPACE_URL, repr((product["id"], size, color))))
                now = datetime.now(timezone.utc)
                connection.execute(variants.insert().values(id=identifier, product_id=product["id"], sku="LEGACY-" + identifier,
                    size=size, color=color, price_override=None, stock_quantity=0, is_active=True, created_at=now, updated_at=now))


def downgrade():
    # Refuse to destroy inventory/admin data during an operational rollback.
    connection = op.get_bind()
    if connection.execute(sa.text("SELECT count(*) FROM inventory_movements")).scalar() or connection.execute(sa.text("SELECT count(*) FROM product_variants WHERE stock_quantity != 0 OR sku NOT LIKE 'LEGACY-%' OR price_override IS NOT NULL OR updated_at != created_at OR NOT is_active")).scalar():
        raise RuntimeError("Inventory data exists; export/reconcile before downgrade")
    op.drop_table("inventory_movements")
    op.drop_table("product_variants")
