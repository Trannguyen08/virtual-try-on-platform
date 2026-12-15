"""Store unverified manual refund references as hashes."""
from alembic import op
import sqlalchemy as sa

revision = '20261214_0020'
down_revision = '20261214_0019'
branch_labels = depends_on = None


def upgrade():
    op.create_table('refund_evidence',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('refund_id', sa.String(36), sa.ForeignKey('payment_refunds.id'), nullable=False, unique=True),
        sa.Column('recorded_by', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('reference_hash', sa.String(64), nullable=False, unique=True),
        sa.Column('transfer_recorded_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('recorded_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('operation_key', sa.String(128), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False))


def downgrade():
    if op.get_bind().execute(sa.text('SELECT 1 FROM refund_evidence LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade while refund evidence exists')
    op.drop_table('refund_evidence')
