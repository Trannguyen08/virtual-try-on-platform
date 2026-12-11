"""Add COD payment records without assigning a method to legacy orders."""
from alembic import op
import sqlalchemy as sa

revision = "20261210_0010"
down_revision = "20261210_0009"
branch_labels = depends_on = None

def upgrade():
    with op.batch_alter_table("orders") as batch:
        batch.add_column(sa.Column("payment_method", sa.String(16), nullable=True))
        batch.drop_constraint("ck_order_payment_status", type_="check")
        batch.create_check_constraint("ck_order_payment_status", "payment_status IN ('unpaid','paid')")
        batch.create_check_constraint("ck_order_payment_method", "payment_method IS NULL OR payment_method = 'cod'")
    op.create_table("payments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), nullable=False, unique=True),
        sa.Column("payment_method", sa.String(16), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount >= 0", name="ck_payment_amount"),
        sa.CheckConstraint("payment_method = 'cod' AND currency = 'VND'", name="ck_payment_cod"),
        sa.CheckConstraint("status IN ('unpaid','paid','cancelled')", name="ck_payment_status"))
    op.create_table("payment_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("payment_id", sa.String(36), sa.ForeignKey("payments.id"), nullable=False),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("old_status", sa.String(16), nullable=False),
        sa.Column("new_status", sa.String(16), nullable=False),
        sa.Column("reason", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_payment_events_payment_id", "payment_events", ["payment_id"])

def downgrade():
    db = op.get_bind()
    if db.execute(sa.text("SELECT 1 FROM payments LIMIT 1")).first() or db.execute(sa.text("SELECT 1 FROM orders WHERE payment_method IS NOT NULL OR payment_status <> 'unpaid' LIMIT 1")).first():
        raise RuntimeError("Cannot downgrade: payment data exists")
    op.drop_index("ix_payment_events_payment_id", table_name="payment_events")
    op.drop_table("payment_events")
    op.drop_table("payments")
    with op.batch_alter_table("orders") as batch:
        batch.drop_constraint("ck_order_payment_method", type_="check")
        batch.drop_constraint("ck_order_payment_status", type_="check")
        batch.create_check_constraint("ck_order_payment_status", "payment_status = 'unpaid'")
        batch.drop_column("payment_method")
