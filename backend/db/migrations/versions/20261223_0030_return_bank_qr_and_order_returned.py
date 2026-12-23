"""Add refund bank/QR fields, confirmation token to return_requests and 'returned' status to orders."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261223_0030"
down_revision = "20261223_0029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    dialect = op.get_bind().dialect.name

    op.add_column("return_requests", sa.Column("refund_bank_name", sa.String(length=120), nullable=True))
    op.add_column("return_requests", sa.Column("refund_account_number", sa.String(length=64), nullable=True))
    op.add_column("return_requests", sa.Column("refund_account_holder", sa.String(length=120), nullable=True))
    op.add_column("return_requests", sa.Column("refund_qr_image", sa.String(length=500), nullable=True))
    op.add_column("return_requests", sa.Column("refund_confirm_token", sa.String(length=128), nullable=True))
    op.add_column("return_requests", sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("return_requests", sa.Column("customer_confirmed_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_return_requests_confirm_token", "return_requests", ["refund_confirm_token"])

    if dialect == "postgresql":
        op.drop_constraint("ck_return_status", "return_requests", type_="check")
        op.create_check_constraint(
            "ck_return_status",
            "return_requests",
            "status IN ('requested','approved','rejected','cancelled','received','inspected','refund_requested','refunded','completed')",
        )
        op.drop_constraint("ck_order_status", "orders", type_="check")
        op.create_check_constraint(
            "ck_order_status",
            "orders",
            "order_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')",
        )
        op.drop_constraint("ck_order_history_status", "order_status_history", type_="check")
        op.create_check_constraint(
            "ck_order_history_status",
            "order_status_history",
            "(old_status IS NULL OR old_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')) AND new_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')",
        )
    else:
        with op.batch_alter_table("return_requests", recreate="always") as batch_op:
            batch_op.drop_constraint("ck_return_status", type_="check")
            batch_op.create_check_constraint(
                "ck_return_status",
                "status IN ('requested','approved','rejected','cancelled','received','inspected','refund_requested','refunded','completed')",
            )
        with op.batch_alter_table("orders", recreate="always") as batch_op:
            batch_op.drop_constraint("ck_order_status", type_="check")
            batch_op.create_check_constraint(
                "ck_order_status",
                "order_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')",
            )
        with op.batch_alter_table("order_status_history", recreate="always") as batch_op:
            batch_op.drop_constraint("ck_order_history_status", type_="check")
            batch_op.create_check_constraint(
                "ck_order_history_status",
                "(old_status IS NULL OR old_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')) AND new_status IN ('pending','confirmed','packing','shipping','delivered','cancelled','returned')",
            )


def downgrade() -> None:
    op.drop_index("ix_return_requests_confirm_token", table_name="return_requests")
    for col in (
        "customer_confirmed_at",
        "refunded_at",
        "refund_confirm_token",
        "refund_qr_image",
        "refund_account_holder",
        "refund_account_number",
        "refund_bank_name",
    ):
        op.drop_column("return_requests", col)
