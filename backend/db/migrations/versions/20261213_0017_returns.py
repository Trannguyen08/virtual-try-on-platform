"""Add return requests with item-level quantities and immutable refund estimates."""
from alembic import op
import sqlalchemy as sa

revision = "20261213_0017"
down_revision = "20261213_0016"
branch_labels = depends_on = None


def upgrade():
    op.create_table("return_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("idempotency_key", sa.String(128), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("reason", sa.String(255), nullable=False),
        sa.Column("decision_reason", sa.String(255)),
        sa.Column("tracking_carrier", sa.String(120)),
        sa.Column("tracking_number", sa.String(120)),
        sa.Column("refund_id", sa.String(36), sa.ForeignKey("payment_refunds.id"), unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_return_user_key"),
        sa.CheckConstraint("status IN ('requested','approved','rejected','received','refund_requested')", name="ck_return_status"))
    op.create_index("ix_return_requests_order_id", "return_requests", ["order_id"])
    op.create_table("return_items",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("return_id", sa.String(36), sa.ForeignKey("return_requests.id"), nullable=False),
        sa.Column("order_item_id", sa.String(36), sa.ForeignKey("order_items.id"), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("refund_amount", sa.BigInteger(), nullable=False),
        sa.Column("restocked", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("return_id", "order_item_id", name="uq_return_order_item"),
        sa.CheckConstraint("quantity > 0 AND refund_amount >= 0", name="ck_return_item_amount"))
    op.create_index("ix_return_items_return_id", "return_items", ["return_id"])


def downgrade():
    if op.get_bind().execute(sa.text("SELECT 1 FROM return_requests LIMIT 1")).first():
        raise RuntimeError("Cannot downgrade while return requests exist")
    op.drop_index("ix_return_items_return_id", table_name="return_items")
    op.drop_table("return_items")
    op.drop_index("ix_return_requests_order_id", table_name="return_requests")
    op.drop_table("return_requests")
