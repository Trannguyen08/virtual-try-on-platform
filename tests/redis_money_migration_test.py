"""Standalone PostgreSQL migration verification; requires a phase3_ test database."""
import os
from uuid import uuid4

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url

from backend.db.session import make_engine


def test_money_migration_safe_tc_money32a_02():
    """TC-MONEY32A-02: preserve populated rows, reject lossy downgrade, downgrade and re-upgrade."""
    parsed = make_url(os.environ['ORDERS_TEST_DATABASE_URL'])
    assert parsed.database.startswith('phase3_')
    engine = make_engine(parsed.render_as_string(hide_password=False))
    schema = 'money_' + uuid4().hex
    with engine.begin() as db:
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    scoped = make_engine(parsed.update_query_dict({'options': f'-csearch_path={schema}'}).render_as_string(hide_password=False))
    cfg = Config('alembic.ini')

    def migration(action, version):
        with scoped.begin() as db:
            cfg.attributes['connection'] = db
            getattr(command, action)(cfg, version)

    try:
        migration('upgrade', '20261210_0008')
        # Seed strictly with revision 20261210_0008 SQL DDL — never use HEAD ORM models on older revisions.
        with scoped.begin() as db:
            db.execute(
                text(
                    "INSERT INTO products (id, name, brand, category, gender, price, original_price, material, "
                    "stretch_factor, size_chart, available_sizes, colors, image_url, fitting_mode, is_active, created_at, updated_at) "
                    "VALUES ('coolmate-compact-tee', 'Coolmate Compact Tee', 'Coolmate', 't_shirt', 'unisex', 299000, 350000, "
                    "'Cotton', 1.0, '{}', '[\"M\"]', '[{\"name\":\"Black\",\"hex\":\"#111111\"}]', '/images/mpfb-tshirt.svg', "
                    "'body_refit', true, NOW(), NOW())"
                )
            )
            db.execute(
                text(
                    "INSERT INTO users (id, email, full_name, role, provider, is_verified, is_active, "
                    "failed_login_attempts, lockout_count, created_at, updated_at) "
                    "VALUES ('money-user', 'money@example.test', 'Test', 'user', 'local', true, true, 0, 0, NOW(), NOW())"
                )
            )
            db.execute(
                text(
                    "INSERT INTO product_variants (id, product_id, sku, size, color, price_override, stock_quantity, is_active, created_at, updated_at) "
                    "VALUES ('money-var', 'coolmate-compact-tee', 'MONEY-TEST', 'M', 'Test', 123, 3, true, NOW(), NOW())"
                )
            )
            db.execute(
                text(
                    "INSERT INTO carts (id, user_id, status, created_at, updated_at) "
                    "VALUES ('money-cart', 'money-user', 'active', NOW(), NOW())"
                )
            )
            db.execute(
                text(
                    "INSERT INTO cart_items (id, cart_id, variant_id, quantity, added_unit_price, observed_stock_quantity, created_at, updated_at) "
                    "VALUES ('money-item', 'money-cart', 'money-var', 1, 123, 3, NOW(), NOW())"
                )
            )
            db.execute(
                text(
                    "INSERT INTO orders (id, order_number, user_id, idempotency_key, request_hash, subtotal, shipping_fee, "
                    "discount_amount, total_amount, order_status, payment_status, shipping_address_snapshot, created_at, updated_at) "
                    "VALUES ('money-order', 'MONEY-ORDER', 'money-user', 'key', :rhash, 123, 0, 0, 123, 'pending', 'unpaid', '{}', NOW(), NOW())"
                ),
                {'rhash': 'x' * 64},
            )

        def snapshot():
            with scoped.connect() as db:
                return tuple(db.execute(text(q)).scalar_one() for q in [
                    "SELECT price FROM products WHERE id='coolmate-compact-tee'",
                    "SELECT price_override FROM product_variants WHERE id='money-var'",
                    "SELECT added_unit_price FROM cart_items WHERE id='money-item'",
                    "SELECT total_amount FROM orders WHERE id='money-order'"])

        before = snapshot()
        migration('upgrade', 'head')
        assert snapshot() == before
        with scoped.begin() as db:
            cfg.attributes['connection'] = db
            command.check(cfg)

        # Position at 20261210_0009 to exercise the 0009 -> 0008 BIGINT overflow downgrade guard directly.
        migration('downgrade', '20261210_0009')
        for table, column, identifier in [
            ('products', 'price', 'coolmate-compact-tee'),
            ('products', 'original_price', 'coolmate-compact-tee'),
            ('product_variants', 'price_override', 'money-var'),
            ('cart_items', 'added_unit_price', 'money-item'),
        ]:
            with scoped.begin() as db:
                previous = db.scalar(text(f'SELECT {column} FROM {table} WHERE id=:id'), {'id': identifier})
                db.execute(text(f'UPDATE {table} SET {column}=:value WHERE id=:id'), {'id': identifier, 'value': 9007199254740993})
            with pytest.raises(RuntimeError, match='exceeds INTEGER range'):
                migration('downgrade', '20261210_0008')
            with scoped.begin() as db:
                versions = set(db.scalars(text('SELECT version_num FROM alembic_version')))
                assert '20261210_0009' in versions and '20261210_0008' not in versions
                db.execute(text(f'UPDATE {table} SET {column}=:value WHERE id=:id'), {'id': identifier, 'value': previous})
        migration('downgrade', '20261210_0008')
        migration('upgrade', 'head')
        assert snapshot() == before
    finally:
        scoped.dispose()
        with engine.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
