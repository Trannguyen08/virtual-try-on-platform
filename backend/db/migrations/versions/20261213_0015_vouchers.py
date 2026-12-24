"""Add vouchers and immutable order promotion snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "20261213_0015"
down_revision = "20261210_0014"
branch_labels = depends_on = None


def upgrade():
    with op.batch_alter_table("orders") as batch:
        batch.add_column(sa.Column("promotion_snapshot", sa.JSON(none_as_null=True), nullable=True))
    op.create_table(
        "vouchers",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("code", sa.String(50), nullable=False, unique=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("value", sa.BigInteger(), nullable=False),
        sa.Column("minimum_subtotal", sa.BigInteger(), nullable=False),
        sa.Column("maximum_discount", sa.BigInteger()),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("usage_limit", sa.Integer(), nullable=False),
        sa.Column("usage_count", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.CheckConstraint("kind IN ('fixed','percent') AND value > 0 AND (kind != 'percent' OR value <= 100)", name="ck_voucher_kind_value"),
        sa.CheckConstraint("minimum_subtotal >= 0 AND (maximum_discount IS NULL OR maximum_discount >= 0)", name="ck_voucher_amounts"),
        sa.CheckConstraint("usage_limit > 0 AND usage_count >= 0 AND usage_count <= usage_limit", name="ck_voucher_usage"),
        sa.CheckConstraint("ends_at > starts_at", name="ck_voucher_dates"),
    )
    op.create_table(
        "voucher_redemptions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("voucher_id", sa.String(36), sa.ForeignKey("vouchers.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), nullable=False, unique=True),
        sa.Column("discount_amount", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("voucher_id", "user_id", name="uq_voucher_redemption_user"),
        sa.CheckConstraint("discount_amount >= 0", name="ck_voucher_redemption_amount"),
    )


def downgrade():
    db = op.get_bind()
    if db.execute(sa.text("SELECT 1 FROM vouchers LIMIT 1")).first() or db.execute(
        sa.text("SELECT 1 FROM orders WHERE promotion_snapshot IS NOT NULL LIMIT 1")
    ).first():
        raise RuntimeError("Cannot downgrade while voucher data or order snapshots exist")
    op.drop_table("voucher_redemptions")
    op.drop_table("vouchers")
    with op.batch_alter_table("orders") as batch:
        batch.drop_column("promotion_snapshot")
