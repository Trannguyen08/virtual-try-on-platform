"""Checkpoint 3.1: order security, transactional rollback and PostgreSQL races."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from backend.core.security import create_access_token, utc_now
from backend.db.auth_repository import AuthRepository
from backend.db.models import InventoryMovementRecord, OrderRecord, ProductVariantRecord, UserRecord
from backend.services import orders
from tests.integration.test_orders import postgres_app, shop, prepare, submit  # noqa: F401


@pytest.mark.parametrize('condition', ['revoked', 'inactive', 'locked'])
@pytest.mark.parametrize('admin', [False, True])
def test_security_state_tc_order_hard_01(shop, condition, admin):
    """TC-ORDER-HARD-01: access and admin routes reject revoked, inactive and locked identities."""
    client, uid = shop
    if admin:
        with client.app.state.sessions.begin() as db:
            db.get(UserRecord, uid).role = 'admin'
    token, jti, expires = create_access_token(uid, 'admin' if admin else 'user', client.app.state.settings)
    client.headers['Authorization'] = f'Bearer {token}'
    with client.app.state.sessions.begin() as db:
        user = db.get(UserRecord, uid)
        if condition == 'revoked':
            AuthRepository(client.app.state.sessions).revoke_access_token(db, jti=jti, user_id=uid, expires_at=expires)
        elif condition == 'inactive':
            user.is_active = False
        else:
            user.locked_until = utc_now() + timedelta(minutes=10)
    response = client.get('/api/v1/admin/orders' if admin else '/api/v1/orders')
    assert response.status_code == 401


@pytest.mark.parametrize('field,value', [('price', 1), ('total_amount', 1), ('payment_status', 'paid'), ('order_status', 'delivered')])
def test_untrusted_fields_tc_order_hard_02(shop, field, value):
    """TC-ORDER-HARD-02: client cannot set money or order/payment state."""
    client, _ = shop
    _, address = prepare(client)
    assert submit(client, address, **{field: value}).status_code == 422


@pytest.mark.parametrize('failure', ['movement', 'history', 'audit'])
def test_cancel_rollback_tc_order_hard_03(shop, monkeypatch, failure):
    """TC-ORDER-HARD-03: injected write failures rollback both items and status on admin cancellation."""
    client, uid = shop
    variant, address = prepare(client, 3)
    second = str(uuid4())
    with client.app.state.sessions.begin() as db:
        db.add(ProductVariantRecord(id=second, product_id='coolmate-compact-tee', sku=second, size='L', color=second, stock_quantity=3))
        db.get(UserRecord, uid).role = 'admin'
    assert client.post('/api/v1/cart/items', json={'variant_id': second, 'quantity': 1}).status_code == 200
    order = submit(client, address).json()['data']
    model = {'movement': 'InventoryMovementRecord', 'history': 'OrderHistoryRecord', 'audit': 'AuthAuditLogRecord'}[failure]
    original = getattr(orders, model)
    calls = 0
    def injected(**kwargs):
        nonlocal calls
        calls += 1
        if failure != 'movement' or calls == 2:
            raise RuntimeError('injected write failure')
        return original(**kwargs)
    monkeypatch.setattr(orders, model, injected)
    with pytest.raises(RuntimeError):
        client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status': 'cancelled'})
    monkeypatch.setattr(orders, model, original)
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order['id']).order_status == 'pending'
        assert [db.get(ProductVariantRecord, v).stock_quantity for v in (variant, second)] == [2, 2]
        movements = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id.in_([variant, second]))))
        assert len(movements) == 2 and all(m.quantity == -1 and m.balance_after == 2 for m in movements)
    assert len(client.get(f"/api/v1/orders/{order['id']}/history").json()['data']) == 1
    assert client.get('/api/v1/cart').json()['data']['items'] == []
    assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status': 'cancelled'}).status_code == 200
    assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status': 'cancelled'}).status_code == 409


@pytest.mark.parametrize('failure', ['history', 'audit'])
def test_transition_rollback_tc_order_hard_04(shop, monkeypatch, failure):
    """TC-ORDER-HARD-04: mandatory history or audit write failure rolls back status change."""
    client, uid = shop
    _, address = prepare(client)
    identifier = submit(client, address).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    model = 'OrderHistoryRecord' if failure == 'history' else 'AuthAuditLogRecord'
    original = getattr(orders, model)
    def injected(**kwargs):
        raise RuntimeError('injected write failure')
    monkeypatch.setattr(orders, model, injected)
    with pytest.raises(RuntimeError):
        client.patch(f'/api/v1/admin/orders/{identifier}/status', json={'status': 'confirmed'})
    monkeypatch.setattr(orders, model, original)
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, identifier).order_status == 'pending'
    assert len(client.get(f'/api/v1/orders/{identifier}/history').json()['data']) == 1


def test_different_keys_same_cart_tc_order_hard_05(postgres_app, shop):
    """TC-ORDER-HARD-05: independent requests using different keys serialize on the same cart."""
    client, uid = shop
    variant, address = prepare(client, 3)
    snapshot = client.post('/api/v1/checkout/preview', json={'address_id': address}).json()['data']['cart_snapshot']
    def run(key):
        return submit(client, address, key=key, cart_snapshot=snapshot)
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(run, ['one', 'two']))
    else:
        responses = [run('one'), run('two')]
    assert sorted(response.status_code for response in responses) == [201, 409]
    with client.app.state.sessions() as db:
        assert len(list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))) == 1
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))) == 1


@pytest.mark.parametrize('action', ['patch', 'delete', 'add', 'address_update', 'address_delete'])
def test_checkout_mutation_race_tc_order_hard_06(postgres_app, shop, action):
    """TC-ORDER-HARD-06: checkout and cart/address mutations have a consistent serial outcome."""
    from threading import Barrier
    client, uid = shop
    variant, address = prepare(client, 5)
    item_id = client.get('/api/v1/cart').json()['data']['items'][0]['id']
    snapshot = client.post('/api/v1/checkout/preview', json={'address_id': address}).json()['data']['cart_snapshot']
    barrier = Barrier(2) if postgres_app else None
    def checkout():
        if barrier: barrier.wait(timeout=10)
        return submit(client, address, key='mutation-race', cart_snapshot=snapshot)
    def mutate():
        if barrier: barrier.wait(timeout=10)
        if action == 'patch':
            return client.patch(f'/api/v1/cart/items/{item_id}', json={'quantity': 2})
        if action == 'delete':
            return client.delete(f'/api/v1/cart/items/{item_id}')
        if action == 'add':
            return client.post('/api/v1/cart/items', json={'variant_id': variant, 'quantity': 1})
        if action == 'address_delete':
            return client.delete(f'/api/v1/addresses/{address}')
        return client.put(f'/api/v1/addresses/{address}', json={'recipient_name': 'Updated', 'phone': '0912345678', 'province': 'Test', 'district': 'Test', 'ward': 'Test', 'address_detail': 'Updated', 'is_default': True})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            future1, future2 = pool.submit(checkout), pool.submit(mutate)
            ordered, changed = future1.result(timeout=20), future2.result(timeout=20)
    else:
        ordered, changed = checkout(), mutate()
    assert ordered.status_code in (201, 409, 404)
    assert changed.status_code in (200, 404)
    with client.app.state.sessions() as db:
        created = list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        movements = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
        assert len(created) == (1 if ordered.status_code == 201 else 0)
        assert len(movements) == len(created)
        if created:
            snapshot = created[0].shipping_address_snapshot
            assert snapshot['address_detail'] in ('Synthetic', 'Updated')
            quantity = ordered.json()['data']['items'][0]['quantity']
            assert db.get(ProductVariantRecord, variant).stock_quantity == 5 - quantity
            assert movements[0].quantity == -quantity
        else:
            assert db.get(ProductVariantRecord, variant).stock_quantity == 5
    cart = client.get('/api/v1/cart').json()['data']['items']
    if action == 'add' and ordered.status_code == 201:
        ordered_quantity = ordered.json()['data']['items'][0]['quantity']
        assert ordered_quantity + sum(item['quantity'] for item in cart) == 2


def test_concurrent_admin_transition_tc_order_hard_07(postgres_app, shop):
    """TC-ORDER-HARD-07: two confirmations produce one transition and one history entry."""
    client, uid = shop
    _, address = prepare(client)
    identifier = submit(client, address).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    def run(_):
        return client.patch(f'/api/v1/admin/orders/{identifier}/status', json={'status': 'confirmed'})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(run, range(2)))
    else:
        responses = [run(0), run(1)]
    assert sorted(response.status_code for response in responses) == [200, 409]
    assert [h['new_status'] for h in client.get(f'/api/v1/orders/{identifier}/history').json()['data']] == ['pending', 'confirmed']


@pytest.mark.parametrize('change', ['price', 'inactive', 'sku'])
def test_variant_checkout_race_tc_order_hard_08(postgres_app, shop, change):
    """TC-ORDER-HARD-08: checkout sees one complete variant version under concurrent admin update."""
    from threading import Barrier
    from tests.phase0_helpers import authenticate
    client, uid = shop
    variant, address = prepare(client, 3)
    customer_token = client.headers['Authorization']
    admin_id = 'a' + uuid4().hex
    authenticate(client, admin_id)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, admin_id).role = 'admin'
    admin_token = client.headers['Authorization']
    client.headers['Authorization'] = customer_token
    preview = client.post('/api/v1/checkout/preview', json={'address_id': address})
    assert preview.status_code == 200
    snapshot = preview.json()['data']['cart_snapshot']
    sku = 'SKU' + uuid4().hex.upper()
    body = {'sku': sku, 'size': 'M', 'color': variant, 'price_override': '10' if change == 'price' else None, 'is_active': change != 'inactive'}
    barrier = Barrier(2) if postgres_app else None
    def checkout():
        if barrier: barrier.wait(timeout=10)
        return client.post('/api/v1/orders', headers={'Authorization': customer_token, 'Idempotency-Key': 'variant-race'},
                           json={'address_id': address, 'cart_snapshot': snapshot})
    def update():
        if barrier: barrier.wait(timeout=10)
        return client.put(f'/api/v1/admin/variants/{variant}', headers={'Authorization': admin_token}, json=body)
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.submit(checkout), pool.submit(update)
            ordered, updated = a.result(timeout=20), b.result(timeout=20)
    else:
        ordered, updated = checkout(), update()
    assert updated.status_code == 200
    assert ordered.status_code in (201, 409)
    with client.app.state.sessions() as db:
        created = list(db.scalars(select(OrderRecord).where(OrderRecord.user_id == uid)))
        movements = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
        assert len(created) == len(movements) == (1 if ordered.status_code == 201 else 0)
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3 - len(created)
    if ordered.status_code == 201:
        item = ordered.json()['data']['items'][0]
        if change == 'sku':
            assert item['sku_snapshot'] in (variant, sku)
        else:
            assert item['sku_snapshot'] == variant


def test_customer_admin_cancel_race_tc_order_hard_09(postgres_app, shop):
    """TC-ORDER-HARD-09: customer and admin cancellation restore inventory exactly once."""
    from tests.phase0_helpers import authenticate
    client, uid = shop
    variant, address = prepare(client, 3)
    identifier = submit(client, address).json()['data']['id']
    customer_token = client.headers['Authorization']
    admin_id = 'a' + uuid4().hex
    authenticate(client, admin_id)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, admin_id).role = 'admin'
    admin_token = client.headers['Authorization']
    client.headers['Authorization'] = customer_token
    def customer():
        return client.post(f'/api/v1/orders/{identifier}/cancel', json={})
    def admin():
        return client.patch(f'/api/v1/admin/orders/{identifier}/status', headers={'Authorization': admin_token}, json={'status': 'cancelled'})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.submit(customer), pool.submit(admin)
            results = [a.result(timeout=20), b.result(timeout=20)]
    else:
        results = [customer(), admin()]
    assert sorted(r.status_code for r in results) == [200, 409]
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        movements = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
        assert sorted(m.quantity for m in movements) == [-1, 1]
        assert db.get(OrderRecord, identifier).order_status == 'cancelled'
