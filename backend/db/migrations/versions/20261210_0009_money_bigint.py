"""Widen commerce money fields; reject lossy downgrades."""
from alembic import op
import sqlalchemy as sa

revision = '20261210_0009'
down_revision = '20261210_0008'
branch_labels = depends_on = None

FIELDS = {
    'products': [('price', False), ('original_price', True)],
    'product_variants': [('price_override', True)],
    'cart_items': [('added_unit_price', False)],
}


def upgrade():
    connection = op.get_bind()
    for table, columns in FIELDS.items():
        for name, _ in columns:
            if connection.execute(sa.text(f'SELECT 1 FROM {table} WHERE {name} < 0 LIMIT 1')).first():
                raise RuntimeError(f'Cannot upgrade: {table}.{name} contains negative money')
    for table, columns in FIELDS.items():
        with op.batch_alter_table(table) as batch:
            for name, nullable in columns:
                batch.alter_column(name, existing_type=sa.Integer(), type_=sa.BigInteger(), existing_nullable=nullable)


def downgrade():
    connection = op.get_bind()
    for table, columns in FIELDS.items():
        for name, _ in columns:
            if connection.execute(sa.text(f'SELECT 1 FROM {table} WHERE {name} < -2147483648 OR {name} > 2147483647 LIMIT 1')).first():
                raise RuntimeError(f'Cannot downgrade: {table}.{name} exceeds INTEGER range')
    for table, columns in reversed(list(FIELDS.items())):
        with op.batch_alter_table(table) as batch:
            for name, nullable in columns:
                batch.alter_column(name, existing_type=sa.BigInteger(), type_=sa.Integer(), existing_nullable=nullable)
