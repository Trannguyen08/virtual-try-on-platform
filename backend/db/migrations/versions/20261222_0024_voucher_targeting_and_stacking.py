"""Add voucher product targeting, new-user-only flag, and n+1 stacking support.

Revision ID: 20261222_0024
Revises: 20261217_0023
"""

from alembic import op
import sqlalchemy as sa


revision = "20261222_0024"
down_revision = "20261217_0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "vouchers",
        sa.Column("new_user_only", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "vouchers",
        sa.Column("applicable_product_ids", sa.JSON(), nullable=False, server_default="[]"),
    )

    bind = op.get_bind()
    dialect = bind.dialect.name
    if dialect == "sqlite":
        # SQLite inline `order_id UNIQUE` is unnamed; rebuild table cleanly without single-column UNIQUE on order_id.
        op.create_table(
            "voucher_redemptions_new",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("voucher_id", sa.String(length=36), sa.ForeignKey("vouchers.id"), nullable=False),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("order_id", sa.String(length=36), sa.ForeignKey("orders.id"), nullable=False),
            sa.Column("discount_amount", sa.BigInteger(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("voucher_id", "user_id", name="uq_voucher_redemption_user"),
            sa.UniqueConstraint("voucher_id", "order_id", name="uq_voucher_redemption_order"),
            sa.CheckConstraint("discount_amount >= 0", name="ck_voucher_redemption_amount"),
        )
        op.execute(
            "INSERT INTO voucher_redemptions_new (id, voucher_id, user_id, order_id, discount_amount, created_at) "
            "SELECT id, voucher_id, user_id, order_id, discount_amount, created_at FROM voucher_redemptions"
        )
        op.drop_table("voucher_redemptions")
        op.rename_table("voucher_redemptions_new", "voucher_redemptions")
        op.create_index("ix_voucher_redemptions_order_id", "voucher_redemptions", ["order_id"])
    else:
        inspector = sa.inspect(bind)
        existing_uqs = inspector.get_unique_constraints("voucher_redemptions")
        order_only_uq_names = [
            uq["name"]
            for uq in existing_uqs
            if uq.get("name") and set(uq.get("column_names") or []) == {"order_id"}
        ]
        with op.batch_alter_table("voucher_redemptions") as batch:
            for uq_name in order_only_uq_names:
                batch.drop_constraint(uq_name, type_="unique")
            batch.create_unique_constraint("uq_voucher_redemption_order", ["voucher_id", "order_id"])
            batch.create_index("ix_voucher_redemptions_order_id", ["order_id"])


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "sqlite":
        op.drop_index("ix_voucher_redemptions_order_id", table_name="voucher_redemptions")
        op.create_table(
            "voucher_redemptions_old",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("voucher_id", sa.String(length=36), sa.ForeignKey("vouchers.id"), nullable=False),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("order_id", sa.String(length=36), sa.ForeignKey("orders.id"), nullable=False, unique=True),
            sa.Column("discount_amount", sa.BigInteger(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("voucher_id", "user_id", name="uq_voucher_redemption_user"),
            sa.CheckConstraint("discount_amount >= 0", name="ck_voucher_redemption_amount"),
        )
        op.execute(
            "INSERT INTO voucher_redemptions_old (id, voucher_id, user_id, order_id, discount_amount, created_at) "
            "SELECT id, voucher_id, user_id, order_id, discount_amount, created_at FROM voucher_redemptions"
        )
        op.drop_table("voucher_redemptions")
        op.rename_table("voucher_redemptions_old", "voucher_redemptions")
    else:
        with op.batch_alter_table("voucher_redemptions") as batch:
            batch.drop_index("ix_voucher_redemptions_order_id")
            batch.drop_constraint("uq_voucher_redemption_order", type_="unique")
            batch.create_unique_constraint("voucher_redemptions_order_id_key", ["order_id"])

    op.drop_column("vouchers", "applicable_product_ids")
    op.drop_column("vouchers", "new_user_only")
