"""Add authentication, OTP, refresh token, and audit log tables.

Revision ID: 20261207_0003
Revises: 20261018_0002
"""

from alembic import op
import sqlalchemy as sa

revision = "20261207_0003"
down_revision = "20261018_0002"
branch_labels = None
depends_on = None


def _create_table(name, *items):
    # Compatibility with deployments previously initialized by create_all.
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table(name):
        op.create_table(name, *items)
        return
    actual = {column["name"]: column for column in inspector.get_columns(name)}
    for column in (item for item in items if isinstance(item, sa.Column)):
        found = actual.get(column.name)
        if (found is None or found["nullable"] != column.nullable
                or found["type"]._type_affinity is not column.type._type_affinity
                or getattr(found["type"], "length", None) != getattr(column.type, "length", None)):
            raise RuntimeError("Existing auth schema differs; reconcile before migrating")
    expected_pk = [item.name for item in items if isinstance(item, sa.Column) and item.primary_key]
    if inspector.get_pk_constraint(name)["constrained_columns"] != expected_pk:
        raise RuntimeError("Existing auth primary key differs")
    actual_fks = {
        (tuple(fk["constrained_columns"]), fk["referred_table"], tuple(fk["referred_columns"]), fk.get("options", {}).get("ondelete"))
        for fk in inspector.get_foreign_keys(name)
    }
    unique_columns = {tuple(item["column_names"]) for item in inspector.get_unique_constraints(name)}
    unique_columns.update(tuple(item["column_names"]) for item in inspector.get_indexes(name) if item["unique"])
    for column in (item for item in items if isinstance(item, sa.Column)):
        if column.unique and (column.name,) not in unique_columns:
            raise RuntimeError("Existing auth uniqueness differs")
        for fk in column.foreign_keys:
            table, field = fk.target_fullname.rsplit(".", 1)
            if ((column.name,), table, (field,), fk.ondelete) not in actual_fks:
                raise RuntimeError("Existing auth foreign key differs")
    checks = {check["name"] for check in inspector.get_check_constraints(name)}
    if any(item.name not in checks for item in items if isinstance(item, sa.CheckConstraint)):
        raise RuntimeError("Existing auth check constraint missing")


def _create_index(name, table, columns, **kwargs):
    indexes = {index["name"]: index for index in sa.inspect(op.get_bind()).get_indexes(table)}
    if name in indexes:
        if indexes[name]["column_names"] != columns or bool(indexes[name]["unique"]) != kwargs.get("unique", False):
            raise RuntimeError("Existing auth index differs")
        return
    op.create_index(name, table, columns, **kwargs)


def upgrade() -> None:
    _create_table(
        "users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("full_name", sa.String(120), nullable=False),
        sa.Column("password_hash", sa.String(255)),
        sa.Column("role", sa.String(32), nullable=False, server_default="user"),
        sa.Column("provider", sa.String(32), nullable=False, server_default="local"),
        sa.Column("google_sub", sa.String(255), unique=True),
        sa.Column("avatar_url", sa.String(512)),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("lockout_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("locked_until", sa.DateTime(timezone=True)),
        sa.Column("last_login_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('user', 'admin')", name="ck_users_role"),
        sa.CheckConstraint("provider IN ('local', 'google')", name="ck_users_provider"),
        sa.CheckConstraint("failed_login_attempts >= 0", name="ck_users_failed_attempts"),
        sa.CheckConstraint("lockout_count >= 0", name="ck_users_lockout_count"),
    )
    _create_index("ix_users_email", "users", ["email"], unique=True)
    _create_index("ix_users_role_active", "users", ["role", "is_active"])

    _create_table(
        "otp_codes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("purpose", sa.String(32), nullable=False),
        sa.Column("code_hash", sa.String(128), nullable=False),
        sa.Column("salt", sa.String(64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("purpose IN ('register', 'reset_password')", name="ck_otp_codes_purpose"),
        sa.CheckConstraint("attempts >= 0", name="ck_otp_codes_attempts"),
    )
    _create_index("ix_otp_codes_email", "otp_codes", ["email"])
    _create_index("ix_otp_codes_email_purpose_created", "otp_codes", ["email", "purpose", "created_at"])

    _create_table(
        "refresh_tokens",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("jti", sa.String(64), nullable=False, unique=True),
        sa.Column("family_id", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("replaced_by_jti", sa.String(64)),
        sa.Column("ip_address", sa.String(64)),
        sa.Column("user_agent", sa.String(255)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    _create_index("ix_refresh_tokens_family_id", "refresh_tokens", ["family_id"])
    _create_index("ix_refresh_tokens_user_revoked", "refresh_tokens", ["user_id", "revoked_at"])

    _create_table(
        "revoked_access_tokens",
        sa.Column("jti", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=False),
    )
    _create_index("ix_revoked_access_tokens_user_id", "revoked_access_tokens", ["user_id"])

    _create_table(
        "auth_audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.String(36)),
        sa.Column("email", sa.String(255)),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("ip_address", sa.String(64)),
        sa.Column("user_agent", sa.String(255)),
        sa.Column("success", sa.Boolean(), nullable=False),
        sa.Column("detail", sa.String(255)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    _create_index("ix_auth_audit_logs_user_id", "auth_audit_logs", ["user_id"])
    _create_index("ix_auth_audit_logs_email", "auth_audit_logs", ["email"])
    _create_index("ix_auth_audit_logs_event_created", "auth_audit_logs", ["event_type", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_auth_audit_logs_event_created", table_name="auth_audit_logs")
    op.drop_index("ix_auth_audit_logs_email", table_name="auth_audit_logs")
    op.drop_index("ix_auth_audit_logs_user_id", table_name="auth_audit_logs")
    op.drop_table("auth_audit_logs")

    op.drop_index("ix_revoked_access_tokens_user_id", table_name="revoked_access_tokens")
    op.drop_table("revoked_access_tokens")

    op.drop_index("ix_refresh_tokens_user_revoked", table_name="refresh_tokens")
    op.drop_index("ix_refresh_tokens_family_id", table_name="refresh_tokens")
    op.drop_table("refresh_tokens")

    op.drop_index("ix_otp_codes_email_purpose_created", table_name="otp_codes")
    op.drop_index("ix_otp_codes_email", table_name="otp_codes")
    op.drop_table("otp_codes")

    op.drop_index("ix_users_role_active", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
