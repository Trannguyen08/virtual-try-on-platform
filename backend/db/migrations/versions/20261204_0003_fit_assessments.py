"""Store fit assessment snapshots.

Revision ID: 20261204_0003
Revises: 20261018_0002
"""
from alembic import op
import sqlalchemy as sa

revision = "20261204_0003"
down_revision = "20261018_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Older deployments created products at application startup without a migration.
    if not sa.inspect(op.get_bind()).has_table("products"):
        op.create_table(
            "products",
            sa.Column("id", sa.String(100), primary_key=True),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("brand", sa.String(100), nullable=False),
            sa.Column("category", sa.String(50), nullable=False),
            sa.Column("gender", sa.String(32), nullable=False),
            sa.Column("price", sa.Integer(), nullable=False),
            sa.Column("original_price", sa.Integer()),
            sa.Column("material", sa.String(255), nullable=False),
            sa.Column("stretch_factor", sa.Float(), nullable=False),
            sa.Column("size_chart", sa.JSON(), nullable=False),
            sa.Column("available_sizes", sa.JSON(), nullable=False),
            sa.Column("colors", sa.JSON(), nullable=False),
            sa.Column("image_url", sa.String(500), nullable=False),
            sa.Column("asset_3d_id", sa.String(100)),
            sa.Column("fitting_mode", sa.String(50), nullable=False),
            sa.Column("description", sa.Text()),
            sa.Column("is_active", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_products_category_brand", "products", ["category", "brand"])
        op.create_index("ix_products_gender", "products", ["gender"])
    # Some local installations already created this additive table at startup.
    if sa.inspect(op.get_bind()).has_table("fit_assessments"):
        return
    op.create_table(
        "fit_assessments",
        sa.Column("assessment_id", sa.String(32), primary_key=True),
        sa.Column("body_id", sa.String(100), sa.ForeignKey("bodies.body_id"), nullable=False),
        sa.Column("method", sa.String(64), nullable=False),
        sa.Column("algorithm_version", sa.String(64), nullable=False),
        sa.Column("input_json", sa.JSON(), nullable=False),
        sa.Column("result_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_fit_assessments_body_created", "fit_assessments", ["body_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_fit_assessments_body_created", table_name="fit_assessments")
    op.drop_table("fit_assessments")
