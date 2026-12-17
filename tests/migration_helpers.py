"""Rollback every attempted migration, including DDL before a downgrade guard."""
from contextlib import contextmanager

from alembic.config import Config
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from backend.db.schema import require_current_schema
from backend.db.models import Base


@contextmanager
def rollback_migration_attempt(engine):
    with engine.connect() as connection:
        transaction = connection.begin()
        if engine.dialect.name == 'sqlite':
            # sqlite3 legacy transaction mode otherwise auto-commits initial DDL.
            connection.exec_driver_sql('BEGIN')
        config = Config('alembic.ini')
        config.attributes['connection'] = connection
        try:
            yield config
        finally:
            transaction.rollback()
    require_current_schema(engine)
    with engine.connect() as connection:
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
