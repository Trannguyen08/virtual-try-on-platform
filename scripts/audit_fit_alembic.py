"""Compare local PostgreSQL with an Alembic reference in a rolled-back transaction."""
import argparse
import json
from uuid import uuid4

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import MetaData, Table, func, inspect, select, text
from sqlalchemy.schema import CreateSchema

from backend.core.config import Settings
from backend.db.session import make_engine


def signature(connection, table):
    inspector = inspect(connection)
    keys = {
        "columns": inspector.get_columns,
        "pk": lambda name: [inspector.get_pk_constraint(name)],
        "fk": inspector.get_foreign_keys,
        "unique": inspector.get_unique_constraints,
        "check": inspector.get_check_constraints,
        "indexes": inspector.get_indexes,
    }
    result = {}
    for group, getter in keys.items():
        rows = []
        for item in getter(table):
            row = dict(item)
            if group != "columns":
                row.pop("name", None)
            for field in ("comment", "duplicates_constraint", "duplicates_index"):
                row.pop(field, None)
            if row.get("referred_schema") == connection.scalar(text("select current_schema()")):
                row["referred_schema"] = None
            rows.append(json.dumps(row, sort_keys=True, default=str))
        result[group] = sorted(rows)
    return result


def audit(*, baseline=False):
    engine = make_engine(Settings().database_url)
    if engine.dialect.name != "postgresql" or engine.url.host not in {"127.0.0.1", "::1", "localhost"}:
        raise RuntimeError("The audit requires local PostgreSQL")
    try:
        with engine.connect() as connection:
            with connection.begin():
                revision = MigrationContext.configure(connection).get_current_heads()
                local = {name: signature(connection, name) for name in inspect(connection).get_table_names()
                         if name != "alembic_version"}
                config = Config("alembic.ini")
                config.attributes["connection"] = connection
                checkpoint = connection.begin_nested()
                try:
                    shadow = "fit_schema_audit_" + uuid4().hex
                    connection.execute(CreateSchema(shadow))
                    connection.execute(text(f'SET LOCAL search_path TO "{shadow}"'))
                    command.upgrade(config, "head")
                    reference = {name: signature(connection, name) for name in inspect(connection).get_table_names()
                                 if name != "alembic_version"}
                    target = MigrationContext.configure(connection).get_current_heads()
                finally:
                    checkpoint.rollback()
                differences = {}
                for name in sorted(local.keys() & reference.keys()):
                    groups = {}
                    for group in local[name]:
                        before, expected = set(local[name][group]), set(reference[name][group])
                        if before != expected:
                            groups[group] = {"local_only": sorted(before-expected),
                                             "reference_only": sorted(expected-before)}
                    if groups:
                        differences[name] = groups
                report = dict(current_revision=revision, reference_revision=target, reference_table_count=len(reference),
                    missing_tables=sorted(reference.keys()-local.keys()),
                    extra_tables=sorted(local.keys()-reference.keys()), differences=differences)
                if baseline:
                    if (revision or differences or report["missing_tables"]
                            or report["extra_tables"] or len(target) != 1):
                        raise RuntimeError("Local schema is not eligible for initial stamping")
                    important = [Table(name, MetaData(), autoload_with=connection)
                                 for name in ("products", "bodies", "fit_assessments", "fit_garment_charts")]
                    counts = {table.name: connection.scalar(select(func.count()).select_from(table))
                              for table in important}
                    command.stamp(config, target[0])
                    stamped = MigrationContext.configure(connection).get_current_heads()
                    after = {table.name: connection.scalar(select(func.count()).select_from(table))
                             for table in important}
                    if stamped != target or counts != after:
                        raise RuntimeError("Stamp verification failed")
                    report.update(stamped=stamped, row_counts_before=counts, row_counts_after=after)
                return report
    finally:
        engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", action="store_true", help="Stamp only if local schema matches")
    print(json.dumps(audit(baseline=parser.parse_args().baseline), indent=2))
