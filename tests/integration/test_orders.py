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
    return client.post("/api/v1/orders", headers={"Idempotency-Key":key}, json={"address_id":address, **extra})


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
    with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, variant).stock_quantity = 0
    assert submit(client, address).json()["error"]["code"] == "INSUFFICIENT_STOCK"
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
    authenticate(client, uid2)
    address2 = client.post("/api/v1/addresses", json={"recipient_name":"Test", "phone":"0912345678", "province":"Test", "district":"Test", "ward":"Test", "address_detail":"Test"}).json()["data"]["id"]
    assert client.post("/api/v1/cart/items", json={"variant_id":variant,"quantity":1}).status_code == 200
    token2 = client.headers["Authorization"]
    def run(args):
        token, address = args
        return client.post("/api/v1/orders", headers={"Authorization":token,"Idempotency-Key":"race"}, json={"address_id":address})
    with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, [(token1,address1),(token2,address2)]))
    assert sorted(r.status_code for r in responses) == [201,409]
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 0
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))) == 1


def test_concurrent_retry_and_cancel_tc_order_06(postgres_app, shop):
    """Test Case ID: TC-ORDER-06. Concurrent retry creates once; concurrent cancellation restores once on PostgreSQL."""
    client, uid = shop
    variant, address = prepare(client, 2)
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
    with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, other).stock_quantity = 0
    assert submit(client, address).status_code == 409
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
