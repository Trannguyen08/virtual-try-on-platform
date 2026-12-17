"""Add relational Fashion Fit catalog and measurement tables."""
from alembic import op
import sqlalchemy as sa

from backend.db.fashion_fit import TABLES

revision = "20261204_0004"
down_revision = "20261204_0003"
branch_labels = None
depends_on = None


def upgrade():
    connection = op.get_bind()
    for table in TABLES:
        table.create(connection, checkfirst=not op.get_context().as_sql)
    if not op.get_context().as_sql:
        columns = sa.inspect(connection).get_columns("fit_garment_measurements")
        if not any(column["name"] == "payload" for column in columns):
            op.add_column("fit_garment_measurements",
                          sa.Column("payload", sa.JSON(), nullable=False, server_default="{}"))


def downgrade():
    raise RuntimeError("Export and preserve Fashion Fit records before removing this schema")
