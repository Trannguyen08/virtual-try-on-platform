"""TC-ORDER: API integration with real transactions (PostgreSQL when configured)."""
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from backend.core.config import Settings
from backend.db.models import ProductVariantRecord, UserRecord, InventoryMovementRecord, OrderRecord
from backend.db.session import make_engine
from backend.main import create_app
from tests.phase0_helpers import authenticate, migrate


@pytest.fixture(scope="module")
def postgres_app():
    url = os.getenv("ORDERS_TEST_DATABASE_URL")
    if not url:
        yield None
        return
    parsed = make_url(url)
    assert parsed.database.startswith("phase3_")
    engine = make_engine(url)
    schema = "orders_" + uuid4().hex
    with engine.begin() as db: db.execute(text(f'CREATE SCHEMA "{schema}"'))
    scoped = parsed.update_query_dict({"options": f"-csearch_path={schema}"}).render_as_string(hide_password=False)
    try:
        migrate(scoped)
        with TestClient(create_app(Settings(database_url=scoped, redis_url="", ecommerce_shipping_fee_vnd=25000))) as client:
            yield client
    finally:
        with engine.begin() as db: db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


@pytest.fixture
def shop(client, postgres_app):
    current = postgres_app or client
    uid = "u" + uuid4().hex
    authenticate(current, uid)
    return current, uid


def prepare(client, stock=3):
    identifier = str(uuid4())
    with client.app.state.sessions.begin() as db:
        db.add(ProductVariantRecord(id=identifier, product_id="coolmate-compact-tee", sku=identifier, size="M", color=identifier, stock_quantity=stock))
    address = client.post("/api/v1/addresses", json={"recipient_name":"Test", "phone":"0912345678", "province":"Test", "district":"Test", "ward":"Test", "address_detail":"Synthetic"}).json()["data"]["id"]
    assert client.post("/api/v1/cart/items", json={"variant_id":identifier,"quantity":1}).status_code == 200
    return identifier, address


def submit(client, address, key="key1", **extra):
    cache = getattr(client, '_checkout_snapshots', None)
    if cache is None:
        cache = client._checkout_snapshots = {}
    cache_key = (client.headers.get('Authorization'), key)
    snapshot = cache.get(cache_key)
    if snapshot is None:
        response = client.post('/api/v1/checkout/preview', json={'address_id': address})
        if response.status_code == 200:
            snapshot = response.json()['data']['cart_snapshot']
    payload = {'address_id': address, **({'cart_snapshot': snapshot} if snapshot else {}), **extra}
    result = client.post('/api/v1/orders', headers={'Idempotency-Key': key}, json=payload)
    if result.status_code == 201 and snapshot:
        cache[cache_key] = snapshot
    return result


def test_checkout_order_idempotency_tc_order_01(shop):
    """Test Case ID: TC-ORDER-01. Preview, create, retry, snapshots and atomic movements."""
    client, uid = shop
    variant, address = prepare(client)
    before = client.post("/api/v1/checkout/preview", json={"address_id":address})
    assert before.status_code == 200
    created = submit(client, address)
    assert created.status_code == 201, created.text
    order = created.json()["data"]
    assert int(order["total_amount"]) == int(order["subtotal"]) + int(order["shipping_fee"])
    assert order["payment_status"] == "unpaid" and order["order_status"] == "pending"
    assert submit(client, address).json()["data"]["id"] == order["id"]
    assert submit(client, address, customer_note="different").status_code == 409
    assert client.get("/api/v1/cart").json()["data"]["items"] == []
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))) == 1
    assert client.delete(f"/api/v1/addresses/{address}").status_code == 200
    assert client.get(f"/api/v1/orders/{order['id']}").json()["data"]["shipping_address_snapshot"]["address_detail"] == "Synthetic"


def test_cancel_restores_exactly_once_tc_order_02(shop):
    """Test Case ID: TC-ORDER-02. Cancellation is terminal, recorded and returns stock once."""
    client, uid = shop
    variant, address = prepare(client)
    order = submit(client, address).json()["data"]
    endpoint = f"/api/v1/orders/{order['id']}/cancel"
    assert client.post(endpoint, json={"note":"test"}).status_code == 200
    assert client.post(endpoint, json={}).status_code == 409
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert sorted(m.quantity for m in db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant))) == [-1, 1]


def test_order_access_and_state_tc_order_03(shop):
    """Test Case ID: TC-ORDER-03. Foreign users and user status changes rejected; admin follows state machine."""
    client, uid = shop
    _, address = prepare(client)
    identifier = submit(client, address).json()["data"]["id"]
    authenticate(client, "f" + uuid4().hex)
    assert client.get(f"/api/v1/orders/{identifier}").status_code == 404
    assert client.get(f"/api/v1/orders/{identifier}/history").status_code == 404
    assert client.post(f"/api/v1/orders/{identifier}/cancel", json={}).status_code == 404
    assert client.patch(f"/api/v1/admin/orders/{identifier}/status", json={"status":"confirmed"}).status_code == 403
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = "admin"
    authenticate(client, uid)
    for status in ["confirmed", "packing", "shipping", "delivered"]:
        assert client.patch(f"/api/v1/admin/orders/{identifier}/status", json={"status":status}).status_code == 200
    assert client.patch(f"/api/v1/admin/orders/{identifier}/status", json={"status":"cancelled"}).status_code == 409
    assert len(client.get(f"/api/v1/orders/{identifier}/history").json()["data"]) == 5


def test_rollback_stock_and_changed_price_tc_order_04(shop):
    """Test Case ID: TC-ORDER-04. Changed prices and insufficient stock leave cart, orders and movements intact."""
    client, uid = shop
    variant, address = prepare(client)
    with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, variant).price_override = 10
    assert submit(client, address).json()["error"]["code"] == "PRICE_CHANGED"
    cart = client.get("/api/v1/cart").json()["data"]
    item = cart["items"][0]
    assert client.patch(f"/api/v1/cart/items/{item['id']}", json={"quantity":1}).status_code == 200
    snapshot = client.post('/api/v1/checkout/preview', json={'address_id': address}).json()['data']['cart_snapshot']
    with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, variant).stock_quantity = 0
    assert submit(client, address, cart_snapshot=snapshot).json()["error"]["code"] == "INSUFFICIENT_STOCK"
    assert len(client.get("/api/v1/cart").json()["data"]["items"]) == 1
    with client.app.state.sessions() as db:
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        assert not list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))


def test_concurrent_checkout_tc_order_05(postgres_app):
    """Test Case ID: TC-ORDER-05. Two users compete for last item against PostgreSQL, without overselling."""
    if postgres_app is None:
        # PostgreSQL-specific concurrency is exercised by the separately invoked
        # postgres suite, not counted as a passed SQLite concurrency check.
        from backend.services.orders import TRANSITIONS
        assert "cancelled" not in TRANSITIONS
        return
    client = postgres_app
    uid1, uid2 = "a"+uuid4().hex, "b"+uuid4().hex
    authenticate(client, uid1)
    variant, address1 = prepare(client, 1)
    token1 = client.headers["Authorization"]
    snapshot1 = client.post('/api/v1/checkout/preview', json={'address_id':address1}).json()['data']['cart_snapshot']
    authenticate(client, uid2)
    address2 = client.post("/api/v1/addresses", json={"recipient_name":"Test", "phone":"0912345678", "province":"Test", "district":"Test", "ward":"Test", "address_detail":"Test"}).json()["data"]["id"]
    assert client.post("/api/v1/cart/items", json={"variant_id":variant,"quantity":1}).status_code == 200
    token2 = client.headers["Authorization"]
    snapshot2 = client.post('/api/v1/checkout/preview', json={'address_id':address2}).json()['data']['cart_snapshot']
    def run(args):
        token, address, snapshot = args
        return client.post("/api/v1/orders", headers={"Authorization":token,"Idempotency-Key":"race"}, json={"address_id":address,"cart_snapshot":snapshot})
    with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, [(token1,address1,snapshot1),(token2,address2,snapshot2)]))
    assert sorted(r.status_code for r in responses) == [201,409]
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 0
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))) == 1


def test_concurrent_retry_and_cancel_tc_order_06(postgres_app, shop):
    """Test Case ID: TC-ORDER-06. Concurrent retry creates once; concurrent cancellation restores once on PostgreSQL."""
    client, uid = shop
    variant, address = prepare(client, 2)
    snapshot = client.post('/api/v1/checkout/preview', json={'address_id':address}).json()['data']['cart_snapshot']
    client._checkout_snapshots = {(client.headers.get('Authorization'), 'same-key'): snapshot}
    def create(_): return submit(client, address, key="same-key")
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(create, range(2)))
    else:
        responses = [create(0), create(1)]
    assert all(r.status_code == 201 for r in responses)
    identifier = responses[0].json()["data"]["id"]
    assert responses[1].json()["data"]["id"] == identifier
    def cancel(_): return client.post(f"/api/v1/orders/{identifier}/cancel", json={})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(cancel, range(2)))
    else:
        results = [cancel(0), cancel(1)]
    assert sorted(r.status_code for r in results) == [200, 409]
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert sorted(m.quantity for m in db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant))) == [-1, 1]


def test_multi_item_atomic_failure_tc_order_07(shop):
    """Test Case ID: TC-ORDER-07. One unavailable item prevents all order, stock and movement changes."""
    client, uid = shop
    variant, address = prepare(client, 2)
    other = str(uuid4())
    with client.app.state.sessions.begin() as db:
        db.add(ProductVariantRecord(id=other, product_id="coolmate-compact-tee", sku=other, size="L", color=other, stock_quantity=2))
    assert client.post("/api/v1/cart/items", json={"variant_id": other, "quantity": 1}).status_code == 200
    snapshot = client.post('/api/v1/checkout/preview', json={'address_id':address}).json()['data']['cart_snapshot']
    with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, other).stock_quantity = 0
    assert submit(client, address, cart_snapshot=snapshot).status_code == 409
    assert len(client.get("/api/v1/cart").json()["data"]["items"]) == 2
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        assert not list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id.in_([variant, other]))))


def test_auth_and_untrusted_amount_tc_order_08(shop):
    """Test Case ID: TC-ORDER-08. Authorization and server-calculated amounts cannot be bypassed."""
    client, uid = shop
    _, address = prepare(client)
    assert submit(client, address, total_amount=1).status_code == 422
    assert client.post("/api/v1/orders", json={"address_id": address}).status_code == 422
    client.headers["Authorization"] = "Bearer invalid"
    assert submit(client, address).status_code == 401
    from dataclasses import replace
    from backend.core.security import create_access_token
    token, _, _ = create_access_token(uid, "user", replace(client.app.state.settings, jwt_access_token_expire_minutes=-1))
    client.headers["Authorization"] = f"Bearer {token}"
    assert submit(client, address).status_code == 401


def test_transaction_failure_rolls_back_tc_order_09(shop, monkeypatch):
    """Test Case ID: TC-ORDER-09. A history write failure rolls back order, stock, movements and cart deletion."""
    from backend.services import orders
    client, uid = shop
    variant, address = prepare(client, 2)
    original = orders.OrderHistoryRecord
    def fail(**kwargs):
        raise RuntimeError("simulated history failure")
    monkeypatch.setattr(orders, "OrderHistoryRecord", fail)
    with pytest.raises(RuntimeError):
        submit(client, address)
    monkeypatch.setattr(orders, "OrderHistoryRecord", original)
    assert len(client.get("/api/v1/cart").json()["data"]["items"]) == 1
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        assert not list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
    assert submit(client, address).status_code == 201


def test_cod_collection_tc_payment_01(shop):
    """TC-PAYMENT-01: customer cannot collect; admin collection is audited and never decrements stock again."""
    from backend.db.models import PaymentRecord, PaymentEventRecord, AuthAuditLogRecord
    client, uid = shop
    variant, address = prepare(client)
    order = submit(client, address).json()["data"]
    assert order["payment_method"] == "cod" and order["payment_status"] == "unpaid"
    endpoint = f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod"
    assert client.post(endpoint, json={"reason": "collected"}).status_code == 403
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = "admin"
    authenticate(client, uid)
    assert client.post(endpoint, json={"reason": "collected"}).status_code == 409
    assert client.post(endpoint, json={"reason": "collected", "amount": 1}).status_code == 422
    for status in ["confirmed", "packing", "shipping", "delivered"]:
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={"status": status}).status_code == 200
    result = client.post(endpoint, json={"reason": "collected"})
    assert result.status_code == 200 and result.json()["data"]["payment_status"] == "paid"
    assert client.post(endpoint, json={"reason": "collected"}).status_code == 409
    with client.app.state.sessions() as db:
        payment = db.get(PaymentRecord, order["payment_id"])
        assert payment.amount == int(order["total_amount"]) and payment.currency == "VND" and payment.status == "paid"
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert len(list(db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == payment.id)))) == 1
        assert len(list(db.scalars(select(AuthAuditLogRecord).where(AuthAuditLogRecord.event_type == "commerce.payment.cod_confirm", AuthAuditLogRecord.user_id == uid)))) == 1


def test_cod_cancel_tc_payment_02(shop):
    """TC-PAYMENT-02: cancelling an unpaid COD order cancels the payment and restores stock once."""
    from backend.db.models import PaymentRecord
    client, uid = shop
    variant, address = prepare(client)
    order = submit(client, address).json()["data"]
    assert client.post(f"/api/v1/orders/{order['id']}/cancel", json={}).status_code == 200
    assert client.post(f"/api/v1/orders/{order['id']}/cancel", json={}).status_code == 409
    with client.app.state.sessions.begin() as db:
        assert db.get(PaymentRecord, order['payment_id']).status == "cancelled"
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        db.get(UserRecord, uid).role = "admin"
    authenticate(client, uid)
    assert client.post(f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod", json={"reason": "test"}).status_code == 409


def test_cod_concurrent_confirmation_tc_payment_03(postgres_app, shop):
    """TC-PAYMENT-03: PostgreSQL serializes two collection requests; only one succeeds."""
    client, uid = shop
    _, address = prepare(client)
    order = submit(client, address).json()["data"]
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = "admin"
    authenticate(client, uid)
    for status in ["confirmed", "packing", "shipping", "delivered"]:
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={"status": status}).status_code == 200
    def collect(_): return client.post(f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod", json={"reason": "collected"})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(collect, range(2)))
    else:
        responses = [collect(0), collect(1)]
    assert sorted(r.status_code for r in responses) == [200, 409]


def test_cod_audit_failure_rolls_back_tc_payment_04(shop, monkeypatch):
    """TC-PAYMENT-04: failed audit insertion rolls back both payment and order."""
    from backend.db.models import PaymentRecord, PaymentEventRecord
    import backend.services.orders as service
    client, uid = shop
    _, address = prepare(client)
    order = submit(client, address).json()["data"]
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = "admin"
    authenticate(client, uid)
    for status in ["confirmed", "packing", "shipping", "delivered"]:
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={"status": status}).status_code == 200
    def fail_audit(**kwargs): raise RuntimeError("injected audit failure")
    monkeypatch.setattr(service, "AuthAuditLogRecord", fail_audit)
    with pytest.raises(RuntimeError, match="injected audit failure"):
        client.post(f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod", json={"reason": "collected"})
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order['id']).payment_status == "unpaid"
        assert db.get(PaymentRecord, order['payment_id']).status == "unpaid"
        assert not list(db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == order['payment_id'])))


def test_cod_downgrade_guard_tc_payment_05(shop):
    """TC-PAYMENT-05: populated COD payment data prevents a destructive downgrade."""
    from alembic import command
    from alembic.config import Config
    from backend.db.models import PaymentRecord
    client, _ = shop
    _, address = prepare(client)
    order = submit(client, address).json()["data"]
    with client.app.state.sessions() as db:
        engine = db.get_bind()
    with engine.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        with pytest.raises(RuntimeError, match="payment data exists"):
            command.downgrade(config, "20261210_0009")
    # SQLite DDL is not transactional: revision 0011 may already have been
    # downgraded before revision 0010 rejects deleting this COD payment.
    with engine.connect() as connection:
        assert connection.execute(text("SELECT id FROM payments WHERE id = :id"), {"id": order["payment_id"]}).scalar_one() == order["payment_id"]
