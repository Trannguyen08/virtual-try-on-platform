"""Add bounded internal refund requests; no provider result is inferred."""
from alembic import op
import sqlalchemy as sa

revision = '20261210_0013'
down_revision = '20261210_0012'
branch_labels = depends_on = None


def upgrade():
    op.create_table('payment_refunds',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('payment_id', sa.String(36), sa.ForeignKey('payments.id'), nullable=False),
        sa.Column('refund_reference', sa.String(64), nullable=False, unique=True),
        sa.Column('idempotency_key', sa.String(128), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('amount', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(3), nullable=False),
        sa.Column('status', sa.String(24), nullable=False),
        sa.Column('reason', sa.String(255), nullable=False),
        sa.Column('requested_by', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('payment_id', 'idempotency_key', name='uq_refund_payment_key'),
        sa.CheckConstraint("amount > 0 AND currency = 'VND'", name='ck_refund_amount_currency'),
        sa.CheckConstraint("status = 'pending_external'", name='ck_refund_status'))
    op.create_index('ix_payment_refunds_payment_id', 'payment_refunds', ['payment_id'])


def downgrade():
    if op.get_bind().execute(sa.text('SELECT 1 FROM payment_refunds LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade: refund requests exist')
    op.drop_index('ix_payment_refunds_payment_id', table_name='payment_refunds')
    op.drop_table('payment_refunds')
