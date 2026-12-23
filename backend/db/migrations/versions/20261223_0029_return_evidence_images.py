"""Add evidence_images JSON column to return_requests."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261223_0029"
down_revision = "20261223_0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "return_requests",
        sa.Column("evidence_images", sa.JSON(), nullable=False, server_default="[]"),
    )


def downgrade() -> None:
    op.drop_column("return_requests", "evidence_images")
