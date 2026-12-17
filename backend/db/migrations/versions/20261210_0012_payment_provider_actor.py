"""Allow authenticated provider events without impersonating a local user."""
from alembic import op
import sqlalchemy as sa

revision = '20261210_0012'
down_revision = '20261210_0011'
branch_labels = depends_on = None


def upgrade():
    with op.batch_alter_table('payment_events') as batch:
        batch.alter_column('actor_id', existing_type=sa.String(36), existing_nullable=False, nullable=True)


def downgrade():
    if op.get_bind().execute(sa.text('SELECT 1 FROM payment_events WHERE actor_id IS NULL LIMIT 1')).first():
        raise RuntimeError('Cannot downgrade: provider events have no local actor')
    # Preserve online attempts when downgrade spans multiple revisions and the
    # caller catches an exception inside an existing transaction.
    if op.get_bind().execute(sa.text("SELECT 1 FROM payments WHERE payment_method = 'online' LIMIT 1")).first():
        raise RuntimeError('Cannot downgrade: payment attempts or events would be lost')
    with op.batch_alter_table('payment_events') as batch:
        batch.alter_column('actor_id', existing_type=sa.String(36), existing_nullable=True, nullable=False)
