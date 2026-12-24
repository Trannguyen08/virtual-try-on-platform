"""Manage products and durable ownership without assigning legacy data.

Revision ID: 20261210_0005
Revises: 20261207_0004
"""
from alembic import op
import sqlalchemy as sa

revision = "20261210_0005"
down_revision = "20261207_0004"
branch_labels = None
depends_on = None


def upgrade():
    # Older deployments used create_all: adopt existing products only after
    # checking columns, types and nullability. Never drop live data to migrate.
    columns = [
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
    ]
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("products"):
        op.create_table("products", *columns)
    else:
        actual = {c["name"]: c for c in inspector.get_columns("products")}
        for column in columns:
            item = actual.get(column.name)
            if (item is None or item["nullable"] != column.nullable
                    or item["type"]._type_affinity is not column.type._type_affinity
                    or getattr(item["type"], "length", None) != getattr(column.type, "length", None)):
                raise RuntimeError("Existing products schema differs; reconcile before migrating")
        if inspector.get_pk_constraint("products")["constrained_columns"] != ["id"]:
            raise RuntimeError("Existing products primary key differs")
    indexes = {i["name"]: i for i in sa.inspect(op.get_bind()).get_indexes("products")}
    for name, cols in [("ix_products_category_brand", ["category", "brand"]), ("ix_products_gender", ["gender"])]:
        if name not in indexes:
            op.create_index(name, "products", cols)
        elif indexes[name]["column_names"] != cols or indexes[name]["unique"]:
            raise RuntimeError("Existing product index differs")
    op.create_table(
        "resource_owners",
        sa.Column("resource_type", sa.String(32), primary_key=True),
        sa.Column("resource_id", sa.String(100), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
    )
    op.create_index("ix_resource_owners_user_id", "resource_owners", ["user_id"])


def downgrade():
    # Explicitly preserve commercial data when rolling back application code.
    op.drop_table("resource_owners")
    # Products remain as an adopted legacy table and can be upgraded again.
