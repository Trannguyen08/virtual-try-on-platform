"""Expand COD payments to gateway-neutral attempts without modifying existing records."""
from alembic import op
import sqlalchemy as sa

revision = "20261210_0011"
down_revision = "20261210_0010"
branch_labels = depends_on = None

METHOD_STATE = "currency = 'VND' AND ((payment_method = 'cod' AND status IN ('unpaid','paid','cancelled') AND transaction_reference IS NULL AND idempotency_key IS NULL AND request_hash IS NULL) OR (payment_method = 'online' AND status IN ('created','pending','succeeded','failed','expired','cancelled','requires_reconciliation','late_success_exception') AND transaction_reference IS NOT NULL AND idempotency_key IS NOT NULL AND request_hash IS NOT NULL))"


def upgrade():
    with op.batch_alter_table('orders') as b:
        b.drop_constraint('ck_order_payment_status', type_='check')
        b.drop_constraint('ck_order_payment_method', type_='check')
        b.create_check_constraint('ck_order_payment_status', "payment_status IN ('unpaid','pending','paid')")
        b.create_check_constraint('ck_order_payment_method', "payment_method IS NULL OR payment_method IN ('cod','online')")
    unique_name = 'payments_order_id_key' if op.get_bind().dialect.name == 'postgresql' else 'uq_payments_order_id'
    with op.batch_alter_table('payments', naming_convention={'uq': 'uq_%(table_name)s_%(column_0_name)s'}) as b:
        b.drop_constraint(unique_name, type_='unique')
        b.drop_constraint('ck_payment_cod', type_='check')
        b.drop_constraint('ck_payment_status', type_='check')
        b.alter_column('status', existing_type=sa.String(16), type_=sa.String(32), existing_nullable=False)
        b.add_column(sa.Column('transaction_reference', sa.String(64)))
        b.add_column(sa.Column('provider', sa.String(32)))
        b.add_column(sa.Column('provider_transaction_id', sa.String(128)))
        b.add_column(sa.Column('idempotency_key', sa.String(128)))
        b.add_column(sa.Column('request_hash', sa.String(64)))
        b.create_unique_constraint('uq_payments_transaction_reference', ['transaction_reference'])
        b.create_unique_constraint('uq_payments_provider_transaction_id', ['provider_transaction_id'])
        b.create_unique_constraint('uq_payment_order_idempotency', ['order_id', 'idempotency_key'])
        b.create_check_constraint('ck_payment_method_state', METHOD_STATE)
    for name, condition in [('uq_payment_one_accepted', "status IN ('paid','succeeded')"), ('uq_payment_one_active', "status IN ('unpaid','created','pending','requires_reconciliation')")]:
        op.create_index(name, 'payments', ['order_id'], unique=True, postgresql_where=sa.text(condition), sqlite_where=sa.text(condition))
    with op.batch_alter_table('payment_events') as b:
        b.alter_column('old_status', existing_type=sa.String(16), type_=sa.String(32), existing_nullable=False)
        b.alter_column('new_status', existing_type=sa.String(16), type_=sa.String(32), existing_nullable=False)
        b.add_column(sa.Column('event_key', sa.String(128)))
        b.create_unique_constraint('uq_payment_events_event_key', ['event_key'])


def downgrade():
    db = op.get_bind()
    if db.execute(sa.text("SELECT 1 FROM payments WHERE payment_method <> 'cod' OR provider IS NOT NULL OR transaction_reference IS NOT NULL OR provider_transaction_id IS NOT NULL OR idempotency_key IS NOT NULL OR request_hash IS NOT NULL LIMIT 1")).first() or db.execute(sa.text("SELECT 1 FROM payment_events WHERE event_key IS NOT NULL LIMIT 1")).first() or db.execute(sa.text("SELECT 1 FROM orders WHERE payment_method = 'online' OR payment_status = 'pending' LIMIT 1")).first() or db.execute(sa.text('SELECT 1 FROM payments GROUP BY order_id HAVING count(*) > 1 LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade: payment attempts or events would be lost')
    with op.batch_alter_table('payment_events') as b:
        b.drop_constraint('uq_payment_events_event_key', type_='unique')
        b.drop_column('event_key')
        b.alter_column('old_status', existing_type=sa.String(32), type_=sa.String(16), existing_nullable=False)
        b.alter_column('new_status', existing_type=sa.String(32), type_=sa.String(16), existing_nullable=False)
    op.drop_index('uq_payment_one_active', table_name='payments')
    op.drop_index('uq_payment_one_accepted', table_name='payments')
    with op.batch_alter_table('payments') as b:
        b.drop_constraint('ck_payment_method_state', type_='check')
        b.drop_constraint('uq_payment_order_idempotency', type_='unique')
        b.drop_constraint('uq_payments_provider_transaction_id', type_='unique')
        b.drop_constraint('uq_payments_transaction_reference', type_='unique')
        for col in ('request_hash','idempotency_key','provider_transaction_id','transaction_reference','provider'): b.drop_column(col)
        b.alter_column('status', existing_type=sa.String(32), type_=sa.String(16), existing_nullable=False)
        b.create_unique_constraint('payments_order_id_key', ['order_id'])
        b.create_check_constraint('ck_payment_cod', "payment_method = 'cod' AND currency = 'VND'")
        b.create_check_constraint('ck_payment_status', "status IN ('unpaid','paid','cancelled')")
    with op.batch_alter_table('orders') as b:
        b.drop_constraint('ck_order_payment_status', type_='check')
        b.drop_constraint('ck_order_payment_method', type_='check')
        b.create_check_constraint('ck_order_payment_status', "payment_status IN ('unpaid','paid')")
        b.create_check_constraint('ck_order_payment_method', "payment_method IS NULL OR payment_method = 'cod'")
