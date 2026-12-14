"""Add guarded manual refund workflow without asserting external settlement."""
from alembic import op
import sqlalchemy as sa

revision = '20261214_0019'
down_revision = '20261214_0018'
branch_labels = depends_on = None


def upgrade():
    with op.batch_alter_table('payment_refunds') as batch:
        batch.drop_constraint('ck_refund_status', type_='check')
        batch.create_check_constraint('ck_refund_status', "status IN ('pending_external','approved','rejected','processing','requires_reconciliation','failed')")
    op.create_table('refund_workflow_events',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('refund_id', sa.String(36), sa.ForeignKey('payment_refunds.id'), nullable=False),
        sa.Column('actor_id', sa.String(36), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('operation_key', sa.String(128), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('old_status', sa.String(32), nullable=False),
        sa.Column('new_status', sa.String(32), nullable=False),
        sa.Column('note', sa.String(255), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('refund_id', 'operation_key', name='uq_refund_workflow_operation'))
    op.create_index('ix_refund_workflow_events_refund_id', 'refund_workflow_events', ['refund_id'])


def downgrade():
    db = op.get_bind()
    if db.execute(sa.text("SELECT 1 FROM refund_workflow_events LIMIT 1")).first() or db.execute(sa.text("SELECT 1 FROM payment_refunds WHERE status <> 'pending_external' LIMIT 1")).first():
        raise RuntimeError('Cannot downgrade while refund workflow data exists')
    op.drop_index('ix_refund_workflow_events_refund_id', table_name='refund_workflow_events')
    op.drop_table('refund_workflow_events')
    with op.batch_alter_table('payment_refunds') as batch:
        batch.drop_constraint('ck_refund_status', type_='check')
        batch.create_check_constraint('ck_refund_status', "status = 'pending_external'")
