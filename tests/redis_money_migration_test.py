"""Standalone PostgreSQL migration verification; requires a phase3_ test database."""
import os
from uuid import uuid4
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from backend.db.session import make_engine, make_session_factory
from backend.db.seed_products import seed_products
from backend.db.models import ProductRecord, ProductVariantRecord, UserRecord, CartRecord, CartItemRecord, OrderRecord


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
        sessions = make_session_factory(scoped)
        with sessions() as db:
            seed_products(db)
        with sessions.begin() as db:
            db.add(UserRecord(id='money-user', email='money@example.test', full_name='Test', is_verified=True))
            db.flush()
            db.add(ProductVariantRecord(id='money-var', product_id='coolmate-compact-tee', sku='MONEY-TEST', size='M', color='Test', price_override=123, stock_quantity=3))
            db.add(CartRecord(id='money-cart', user_id='money-user'))
            db.flush()
            db.add(CartItemRecord(id='money-item', cart_id='money-cart', variant_id='money-var', quantity=1, added_unit_price=123, observed_stock_quantity=3))
            db.add(OrderRecord(id='money-order', order_number='MONEY-ORDER', user_id='money-user', idempotency_key='key', request_hash='x'*64, subtotal=123, shipping_fee=0, discount_amount=0, total_amount=123, order_status='pending', payment_status='unpaid', shipping_address_snapshot={}))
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
                assert db.scalar(text('SELECT version_num FROM alembic_version')) == '20261210_0009'
                db.execute(text(f'UPDATE {table} SET {column}=:value WHERE id=:id'), {'id': identifier, 'value': previous})
        migration('downgrade', '20261210_0008')
        migration('upgrade', 'head')
        assert snapshot() == before
    finally:
        scoped.dispose()
        with engine.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
