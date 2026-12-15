"""Prepare payment deadlines and explicit system-generated history."""
from alembic import op
import sqlalchemy as sa
revision = '20261210_0014'
down_revision = '20261210_0013'
branch_labels = depends_on = None


def upgrade():
    with op.batch_alter_table('orders') as b:
        b.add_column(sa.Column('payment_deadline', sa.DateTime(timezone=True)))
    with op.batch_alter_table('payments') as b:
        b.add_column(sa.Column('expires_at', sa.DateTime(timezone=True)))
    with op.batch_alter_table('order_status_history') as b:
        b.alter_column('changed_by', existing_type=sa.String(36), existing_nullable=False, nullable=True)
    with op.batch_alter_table('inventory_movements') as b:
        b.alter_column('created_by', existing_type=sa.String(36), existing_nullable=False, nullable=True)


def downgrade():
    db = op.get_bind()
    if db.execute(sa.text('SELECT 1 FROM payment_refunds LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade: refund requests exist')
    if db.execute(sa.text('SELECT 1 FROM payment_events WHERE actor_id IS NULL LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade: provider events have no local actor')
    if db.execute(sa.text("SELECT 1 FROM payments WHERE payment_method = 'online' LIMIT 1")).first():
        raise RuntimeError('Cannot downgrade: payment attempts or events would be lost')
    for query in ('SELECT 1 FROM orders WHERE payment_deadline IS NOT NULL LIMIT 1',
                  'SELECT 1 FROM payments WHERE expires_at IS NOT NULL LIMIT 1',
                  'SELECT 1 FROM order_status_history WHERE changed_by IS NULL LIMIT 1',
                  'SELECT 1 FROM inventory_movements WHERE created_by IS NULL LIMIT 1'):
        if db.execute(sa.text(query)).first():
            raise RuntimeError('Cannot downgrade: deadline or system history exists')
    with op.batch_alter_table('inventory_movements') as b:
        b.alter_column('created_by', existing_type=sa.String(36), existing_nullable=True, nullable=False)
    with op.batch_alter_table('order_status_history') as b:
        b.alter_column('changed_by', existing_type=sa.String(36), existing_nullable=True, nullable=False)
    with op.batch_alter_table('payments') as b: b.drop_column('expires_at')
    with op.batch_alter_table('orders') as b: b.drop_column('payment_deadline')
