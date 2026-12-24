"""Add body_profile_json column to users table.

Revision ID: 20261207_0004
Revises: 20261207_0003
"""

from alembic import op
import sqlalchemy as sa

revision = "20261207_0004"
down_revision = "20261207_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {c["name"]: c for c in sa.inspect(op.get_bind()).get_columns("users")}
    if "body_profile_json" in columns:
        column = columns["body_profile_json"]
        if column["type"]._type_affinity is not sa.JSON or not column["nullable"]:
            raise RuntimeError("Existing body profile schema differs")
        return
    op.add_column("users", sa.Column("body_profile_json", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "body_profile_json")
