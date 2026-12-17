"""Match favorite and review product references to the product primary key.

Revision ID: 20261217_0023
Revises: 20261217_0022
"""

from alembic import op
import sqlalchemy as sa


revision = "20261217_0023"
down_revision = "20261217_0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("user_favorites", "product_reviews"):
        with op.batch_alter_table(table) as batch:
            batch.alter_column(
                "product_id",
                existing_type=sa.String(length=36),
                type_=sa.String(length=100),
                existing_nullable=False,
            )


def downgrade() -> None:
    connection = op.get_bind()
    for table in ("user_favorites", "product_reviews"):
        too_long = connection.scalar(
            sa.text(f"SELECT COUNT(*) FROM {table} WHERE length(product_id) > 36")
        )
        if too_long:
            raise RuntimeError(
                f"Cannot shrink {table}.product_id: {too_long} product references exceed 36 characters"
            )
        with op.batch_alter_table(table) as batch:
            batch.alter_column(
                "product_id",
                existing_type=sa.String(length=100),
                type_=sa.String(length=36),
                existing_nullable=False,
            )
