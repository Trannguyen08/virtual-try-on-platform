"""Add manual shipments and their history."""
from alembic import op
import sqlalchemy as sa

revision = "20261213_0016"
down_revision = "20261213_0015"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("shipments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("order_id", sa.String(36), sa.ForeignKey("orders.id"), nullable=False, unique=True),
        sa.Column("carrier", sa.String(120), nullable=False),
        sa.Column("tracking_number", sa.String(120), nullable=False),
        sa.Column("shipping_fee", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("carrier", "tracking_number", name="uq_shipment_carrier_tracking"),
        sa.CheckConstraint("shipping_fee >= 0", name="ck_shipment_fee"),
        sa.CheckConstraint("status IN ('created','in_transit','delivery_failed','delivered','returning','returned','voided')", name="ck_shipment_status"))
    op.create_table("shipment_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("shipment_id", sa.String(36), sa.ForeignKey("shipments.id"), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("note", sa.String(255)),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_shipment_events_shipment_id", "shipment_events", ["shipment_id"])
    op.create_table("carrier_cod_reconciliations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("shipment_id", sa.String(36), sa.ForeignKey("shipments.id"), nullable=False, unique=True),
        sa.Column("payment_id", sa.String(36), sa.ForeignKey("payments.id"), nullable=False, unique=True),
        sa.Column("reference", sa.String(120), nullable=False, unique=True),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount >= 0", name="ck_carrier_cod_amount"))


def downgrade():
    if op.get_bind().execute(sa.text("SELECT 1 FROM shipments LIMIT 1")).first():
        raise RuntimeError("Cannot downgrade while shipment data exists")
    op.drop_table("carrier_cod_reconciliations")
    op.drop_index("ix_shipment_events_shipment_id", table_name="shipment_events")
    op.drop_table("shipment_events")
    op.drop_table("shipments")
