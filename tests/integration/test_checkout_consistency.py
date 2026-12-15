"""TC-CHECKOUT: snapshot preconditions and idempotency on real transactions."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
from sqlalchemy import select
from backend.db.models import OrderRecord, OrderItemRecord, OrderHistoryRecord, InventoryMovementRecord, ProductVariantRecord
from tests.integration.test_orders import postgres_app, shop, prepare
from tests.phase0_helpers import authenticate


def preview(client, address):
    result = client.post('/api/v1/checkout/preview', json={'address_id':address})
    assert result.status_code == 200, result.text
    return result.json()['data']['cart_snapshot']


def create(client, address, snapshot, key='checkout-key'):
    return client.post('/api/v1/orders', headers={'Idempotency-Key':key}, json={'address_id':address, 'cart_snapshot':snapshot})


def test_cart_change_rejected_atomically_tc_checkout_01(shop):
    """TC-CHECKOUT-01: changed cart cannot create an order or mutate stock."""
    client, uid = shop
    variant, address = prepare(client, stock=4)
    snapshot = preview(client, address)
    item = client.get('/api/v1/cart').json()['data']['items'][0]
    assert client.patch(f"/api/v1/cart/items/{item['id']}", json={'quantity':2}).status_code == 200
    response = create(client, address, snapshot)
    assert response.status_code == 409 and response.json()['error']['code'] == 'CART_CHANGED'
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 4
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        assert not list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
    assert client.get('/api/v1/cart').json()['data']['items'][0]['quantity'] == 2


def test_retry_and_lookup_tc_checkout_02(shop):
    """TC-CHECKOUT-02: lost response is recovered despite an emptied or changed cart."""
    client, uid = shop
    variant, address = prepare(client, stock=4)
    snapshot = preview(client, address)
    result = create(client, address, snapshot)
    assert result.status_code == 201
    order = result.json()['data']
    assert client.get('/api/v1/orders/by-idempotency-key', headers={'Idempotency-Key':'checkout-key'}).json()['data']['id'] == order['id']
    assert create(client, address, snapshot).json()['data']['id'] == order['id']
    assert client.post('/api/v1/cart/items', json={'variant_id':variant,'quantity':1}).status_code == 200
    assert create(client, address, snapshot).json()['data']['id'] == order['id']
    assert len(client.get('/api/v1/cart').json()['data']['items']) == 1
    changed = create(client, address, '0'*64)
    assert changed.status_code == 409 and changed.json()['error']['code'] == 'IDEMPOTENCY_CONFLICT'
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert len(list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))) == 1
        assert len(list(db.scalars(select(OrderItemRecord).where(OrderItemRecord.order_id == order['id'])))) == 1
        assert len(list(db.scalars(select(OrderHistoryRecord).where(OrderHistoryRecord.order_id == order['id'])))) == 1
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))) == 1
    authenticate(client, 'o'+uuid4().hex)
    assert client.get('/api/v1/orders/by-idempotency-key', headers={'Idempotency-Key':'checkout-key'}).status_code == 404


def test_checkout_cart_mutation_race_tc_checkout_03(postgres_app, shop):
    """TC-CHECKOUT-03: PostgreSQL serializes cart mutation and checkout without mixed snapshots."""
    client, uid = shop
    variant, address = prepare(client, stock=4)
    snapshot = preview(client, address)
    item = client.get('/api/v1/cart').json()['data']['items'][0]
    def mutate(): return client.patch(f"/api/v1/cart/items/{item['id']}", json={'quantity':2})
    def checkout(): return create(client, address, snapshot, key='race')
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            a=pool.submit(mutate); b=pool.submit(checkout); mutation=a.result(); result=b.result()
    else:
        mutation=mutate(); result=checkout()
    if result.status_code == 201:
        assert mutation.status_code == 404
        order = result.json()['data']
        assert order['items'][0]['quantity'] == 1
        with client.app.state.sessions() as db: assert db.get(ProductVariantRecord, variant).stock_quantity == 3
    else:
        assert mutation.status_code == 200 and result.status_code == 409
        assert result.json()['error']['code'] == 'CART_CHANGED'
        with client.app.state.sessions() as db:
            assert db.get(ProductVariantRecord, variant).stock_quantity == 4
            assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))


def test_snapshot_required_and_clear_tc_checkout_04(shop):
    """TC-CHECKOUT-04: new requests require a snapshot and clearing invalidates it."""
    client, _ = shop
    _, address = prepare(client)
    token = preview(client, address)
    missing = client.post('/api/v1/orders', headers={'Idempotency-Key':'missing'}, json={'address_id':address})
    assert missing.status_code == 422 and missing.json()['error']['code'] == 'CART_SNAPSHOT_REQUIRED'
    assert client.delete('/api/v1/cart/items').status_code == 200
    changed = create(client, address, token)
    assert changed.status_code == 409 and changed.json()['error']['code'] == 'CART_CHANGED'


def test_legacy_key_retry_tc_checkout_05(shop):
    """TC-CHECKOUT-05: pre-snapshot orders remain retryable with their original payload."""
    import hashlib, json
    client, _ = shop
    _, address = prepare(client)
    token = preview(client, address)
    response = create(client, address, token, key='legacy-key')
    assert response.status_code == 201
    order_id = response.json()['data']['id']
    legacy = hashlib.sha256(json.dumps({'address_id':address, 'customer_note':None}, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    with client.app.state.sessions.begin() as db: db.get(OrderRecord, order_id).request_hash = legacy
    retry = client.post('/api/v1/orders', headers={'Idempotency-Key':'legacy-key'}, json={'address_id':address})
    assert retry.status_code == 201 and retry.json()['data']['id'] == order_id


def test_read_cart_does_not_invalidate_snapshot_tc_checkout_06(shop):
    """TC-CHECKOUT-06: another tab reading a cart is not a cart mutation."""
    client, _ = shop
    _, address = prepare(client)
    snapshot = preview(client, address)
    assert client.get('/api/v1/cart').status_code == 200
    assert create(client, address, snapshot, key='read-only').status_code == 201


def test_address_change_requires_review_tc_checkout_07(shop):
    """TC-CHECKOUT-07: changed delivery snapshot requires a fresh preview."""
    client, uid = shop
    variant, address = prepare(client)
    snapshot = preview(client, address)
    payload = {'recipient_name':'Changed', 'phone':'0912345678', 'province':'Test', 'district':'Test', 'ward':'Test', 'address_detail':'Changed', 'is_default':True}
    assert client.put(f'/api/v1/addresses/{address}', json=payload).status_code == 200
    response = create(client, address, snapshot, key='address-change')
    assert response.status_code == 409 and response.json()['error']['code'] == 'CART_CHANGED'
    with client.app.state.sessions() as db:
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3


def test_variant_change_invalidates_snapshot_tc_checkout_08(shop):
    """TC-CHECKOUT-08: a changed SKU after preview cannot silently alter the order snapshot."""
    client, uid = shop
    variant, address = prepare(client)
    snapshot = preview(client, address)
    with client.app.state.sessions.begin() as db:
        db.get(ProductVariantRecord, variant).sku = 'CHANGED-' + uuid4().hex
    response = create(client, address, snapshot, key='sku-change')
    assert response.status_code == 409 and response.json()['error']['code'] == 'CART_CHANGED'
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))


def test_variant_change_during_checkout_tc_checkout_09(postgres_app, shop, monkeypatch):
    """TC-CHECKOUT-09: changed SKU between validation and row lock cannot enter an order."""
    from threading import Event
    from backend.services import orders as order_service
    client, uid = shop
    variant, address = prepare(client)
    snapshot = preview(client, address)
    if postgres_app:
        checked, proceed = Event(), Event()
        original = order_service.cart_snapshot
        calls = 0
        def intercepted(*args, **kwargs):
            nonlocal calls
            value = original(*args, **kwargs)
            calls += 1
            if calls == 1:
                checked.set()
                assert proceed.wait(10)
            return value
        monkeypatch.setattr(order_service, 'cart_snapshot', intercepted)
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(create, client, address, snapshot, 'sku-race')
            assert checked.wait(10)
            with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, variant).sku = 'RACE-' + uuid4().hex
            proceed.set()
            response = future.result(timeout=20)
    else:
        with client.app.state.sessions.begin() as db: db.get(ProductVariantRecord, variant).sku = 'RACE-' + uuid4().hex
        response = create(client, address, snapshot, 'sku-race')
    assert response.status_code == 409 and response.json()['error']['code'] == 'CART_CHANGED'
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert not list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
