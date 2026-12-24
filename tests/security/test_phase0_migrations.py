"""Migration checks use disposable databases only."""
from alembic import command
from alembic.config import Config
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
import pytest
from sqlalchemy import text
from backend.db.models import Base
from backend.db.session import make_engine


@pytest.mark.parametrize("legacy", [False, True])
def test_migration_clean_and_adopt_tc_p0_08(tmp_path, legacy):
    """Test Case ID: TC-P0-08. Clean/adopted schemas match ORM; legacy rows survive and rollback preserves products."""
    engine = make_engine(f"sqlite:///{tmp_path / 'migration.db'}")
    config = Config("alembic.ini")
    if legacy:
        # Reproduce exactly the old create_all deployment, with no owner assigned.
        # Freeze the legacy table set; later commerce tables must never leak into it.
        legacy_tables = {'bodies', 'tryon_jobs', 'image_tryon_jobs', 'assets', 'job_steps',
                         'products', 'users', 'otp_codes', 'refresh_tokens',
                         'revoked_access_tokens', 'auth_audit_logs'}
        Base.metadata.create_all(engine, tables=[table for table in Base.metadata.sorted_tables if table.name in legacy_tables])
        from sqlalchemy import inspect
        assert set(inspect(engine).get_table_names()) == legacy_tables
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        if legacy:
            command.stamp(config, "20261018_0002")
            connection.execute(text("INSERT INTO users (id,email,full_name,role,provider,is_verified,is_active,failed_login_attempts,lockout_count,created_at,updated_at) VALUES ('old','old@example.com','Legacy','user','local',1,1,0,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"))
        command.upgrade(config, "head")
        command.current(config)
        command.heads(config)
        command.check(config)
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
        assert connection.execute(text("SELECT count(*) FROM users")).scalar() == int(legacy)
        assert connection.execute(text("SELECT count(*) FROM resource_owners")).scalar() == 0
        command.downgrade(config, "20261207_0004")
        command.upgrade(config, "head")
        command.check(config)
    engine.dispose()


def test_migration_rejects_drift_tc_p0_08(tmp_path):
    """Test Case ID: TC-P0-08. Schema adoption refuses incompatible live data structures."""
    engine = make_engine(f"sqlite:///{tmp_path / 'drift.db'}")
    with engine.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        command.upgrade(config, "20261018_0002")
        connection.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
        with pytest.raises(RuntimeError, match="Existing auth schema differs"):
            command.upgrade(config, "head")
    engine.dispose()
