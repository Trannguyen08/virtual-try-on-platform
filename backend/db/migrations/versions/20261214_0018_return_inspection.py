"""Return cancellation, policy snapshots and immutable item inspections."""
from alembic import op
import sqlalchemy as sa

revision = '20261214_0018'
down_revision = '20261213_0017'
branch_labels = depends_on = None

OLD_STATUS = "status IN ('requested','approved','rejected','received','refund_requested')"
NEW_STATUS = "status IN ('requested','approved','rejected','cancelled','received','inspected','refund_requested')"
INSPECTION = "(inspection_source IS NULL AND sellable_quantity IS NULL AND damaged_quantity IS NULL AND rejected_quantity IS NULL) OR (inspection_source IS NOT NULL AND inspection_source IN ('manual','legacy_restock') AND sellable_quantity IS NOT NULL AND damaged_quantity IS NOT NULL AND rejected_quantity IS NOT NULL AND sellable_quantity >= 0 AND damaged_quantity >= 0 AND rejected_quantity >= 0 AND sellable_quantity + damaged_quantity + rejected_quantity = quantity AND (inspection_source = 'legacy_restock' OR (inspected_by IS NOT NULL AND inspected_at IS NOT NULL)))"


def upgrade():
    with op.batch_alter_table('return_requests') as batch:
        batch.add_column(sa.Column('policy_snapshot', sa.JSON(none_as_null=True), nullable=True))
        batch.drop_constraint('ck_return_status', type_='check')
        batch.create_check_constraint('ck_return_status', NEW_STATUS)
    with op.batch_alter_table('return_items') as batch:
        for name in ['sellable_quantity', 'damaged_quantity', 'rejected_quantity']:
            batch.add_column(sa.Column(name, sa.Integer(), nullable=True))
        batch.add_column(sa.Column('inspected_by', sa.String(36), nullable=True))
        batch.add_column(sa.Column('inspected_at', sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column('inspection_note', sa.String(255), nullable=True))
        batch.add_column(sa.Column('inspection_source', sa.String(24), nullable=True))
        batch.create_foreign_key('fk_return_item_inspector', 'users', ['inspected_by'], ['id'])
        batch.create_check_constraint('ck_return_item_inspection', INSPECTION)
    # Preserve known historic restocks without claiming an inspector/time that was never recorded.
    op.execute("UPDATE return_items SET sellable_quantity=quantity, damaged_quantity=0, rejected_quantity=0, inspection_source='legacy_restock' WHERE restocked=true")
    op.execute("UPDATE return_requests SET status='inspected' WHERE status='received' AND EXISTS (SELECT 1 FROM return_items WHERE return_id=return_requests.id) AND NOT EXISTS (SELECT 1 FROM return_items WHERE return_id=return_requests.id AND inspection_source IS NULL)")


def downgrade():
    db = op.get_bind()
    if db.execute(sa.text("SELECT 1 FROM return_requests WHERE policy_snapshot IS NOT NULL OR status IN ('cancelled','inspected') LIMIT 1")).first() or db.execute(sa.text("SELECT 1 FROM return_items WHERE inspection_source='manual' LIMIT 1")).first():
        raise RuntimeError('Cannot downgrade while Phase 5A return data exists')
    with op.batch_alter_table('return_items') as batch:
        batch.drop_constraint('ck_return_item_inspection', type_='check')
        batch.drop_constraint('fk_return_item_inspector', type_='foreignkey')
        for name in ['sellable_quantity', 'damaged_quantity', 'rejected_quantity', 'inspected_by', 'inspected_at', 'inspection_note', 'inspection_source']:
            batch.drop_column(name)
    with op.batch_alter_table('return_requests') as batch:
        batch.drop_constraint('ck_return_status', type_='check')
        batch.create_check_constraint('ck_return_status', OLD_STATUS)
        batch.drop_column('policy_snapshot')
