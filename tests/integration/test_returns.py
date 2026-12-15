"""Return authorization, partial quantities, payment reservation and concurrency."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from sqlalchemy import select
from backend.db.models import AuthAuditLogRecord, InventoryMovementRecord, PaymentRefundRecord, ProductVariantRecord, UserRecord
from tests.integration.test_orders import postgres_app, shop, prepare, submit  # noqa: F401
from tests.phase0_helpers import authenticate


def delivered_order(client, uid, extra=False):
    variant, address = prepare(client, 4)
    assert client.patch(f'/api/v1/cart/items/{client.get("/api/v1/cart").json()["data"]["items"][0]["id"]}', json={'quantity':2}).status_code == 200
    if extra:
        other = str(uuid4())
        with client.app.state.sessions.begin() as db:
            product_id = db.get(ProductVariantRecord, variant).product_id
            db.add(ProductVariantRecord(id=other, product_id=product_id, sku=other, size='L', color=other, stock_quantity=2))
        assert client.post('/api/v1/cart/items', json={'variant_id':other, 'quantity':1}).status_code == 200
    order = submit(client, address, key=uuid4().hex).json()['data']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    for status in ['confirmed', 'packing', 'shipping', 'delivered']:
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status':status}).status_code == 200
    assert client.post(f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod", json={'reason':'test'}).status_code == 200
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'user'
    authenticate(client, uid)
    return variant, order


def inspect_all(client, row, sellable=False):
    for item in row['items']:
        result = client.post(f"/api/v1/admin/returns/{row['id']}/items/{item['id']}/inspection", json={
            'sellable':item['quantity'] if sellable else 0, 'damaged':0 if sellable else item['quantity'],
            'rejected':0, 'note':'Synthetic inspection'})
        assert result.status_code == 200, result.text
    return result.json()['data']


def test_partial_return_and_refund_tc_return_01(shop):
    """TC-RETURN-01: receipt restores once, refund stays pending and is idempotent."""
    client, uid = shop
    variant, order = delivered_order(client, uid)
    order_id = order['id']
    item_id = order['items'][0]['id']
    endpoint = f'/api/v1/orders/{order_id}/returns'
    body = {'reason':'defective', 'items':[{'order_item_id':item_id, 'quantity':1}]}
    created = client.post(endpoint, headers={'Idempotency-Key':'return-one'}, json=body)
    assert created.status_code == 201, created.text
    row = created.json()['data']
    assert client.post(endpoint, headers={'Idempotency-Key':'return-one'}, json=body).json()['data']['id'] == row['id']
    assert client.patch(f"/api/v1/returns/{row['id']}/tracking", json={'carrier':'Test', 'tracking_number':'TEST'}).status_code == 200
    assert client.post(f"/api/v1/admin/returns/{row['id']}/decision", json={'decision':'approved','reason':'ok'}).status_code == 403
    other = 'u' + uuid4().hex
    authenticate(client, other)
    assert client.get(endpoint).status_code == 404
    assert client.post(endpoint, headers={'Idempotency-Key':'other'}, json=body).status_code == 404
    assert client.patch(f"/api/v1/returns/{row['id']}/tracking", json={'carrier':'Test', 'tracking_number':'TEST'}).status_code == 404
    authenticate(client, uid)
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    base = f"/api/v1/admin/returns/{row['id']}"
    assert client.post(base+'/refund').status_code == 409
    assert client.post(base+'/decision', json={'decision':'approved','reason':'checked'}).status_code == 200
    assert client.post(base+'/receive', json={'restock':True}).status_code == 409
    receipt = client.post(base+'/receive', json={'restock':False})
    assert receipt.status_code == 200
    inspect_all(client, receipt.json()['data'], sellable=True)
    assert client.post(base+'/receive', json={'restock':True}).status_code == 409
    first = client.post(base+'/refund')
    assert first.status_code == 200, first.text
    assert client.post(base+'/refund').json()['data']['refund_id'] == first.json()['data']['refund_id']
    with client.app.state.sessions() as db:
        refund = db.get(PaymentRefundRecord, first.json()['data']['refund_id'])
        assert refund.status == 'pending_external' and refund.amount == int(order['items'][0]['unit_price'])
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert len(list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.reason == f"return:{row['id']}:restock")))) == 1
        assert len(list(db.scalars(select(AuthAuditLogRecord).where(AuthAuditLogRecord.event_type == 'commerce.return.transition')))) >= 2


def test_refund_reservation_and_rejection_tc_return_03(shop):
    """TC-RETURN-03: rejection releases quantity; an existing refund reserves collected funds."""
    client, uid = shop
    _, order = delivered_order(client, uid)
    endpoint = f"/api/v1/orders/{order['id']}/returns"
    body = {'reason':'damaged', 'items':[{'order_item_id':order['items'][0]['id'], 'quantity':1}]}
    one = client.post(endpoint, headers={'Idempotency-Key':'one'}, json=body).json()['data']
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    assert client.post(f"/api/v1/admin/returns/{one['id']}/decision", json={'decision':'rejected','reason':'evidence'}).status_code == 200
    assert client.post(f"/api/v1/admin/returns/{one['id']}/receive", json={'restock':True}).status_code == 409
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'user'
    authenticate(client, uid)
    two = client.post(endpoint, headers={'Idempotency-Key':'two'}, json=body)
    assert two.status_code == 201
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    base = f"/api/v1/admin/returns/{two.json()['data']['id']}"
    assert client.post(base+'/decision', json={'decision':'approved','reason':'checked'}).status_code == 200
    receipt = client.post(base+'/receive', json={'restock':False})
    assert receipt.status_code == 200
    inspect_all(client, receipt.json()['data'])
    remaining = str(int(order['total_amount']) - int(order['items'][0]['unit_price']) + 1)
    assert client.post(f"/api/v1/admin/payments/{order['payment_id']}/refunds", headers={'Idempotency-Key':'legacy'},
                       json={'amount':remaining, 'reason':'existing'}).status_code == 201
    assert client.post(base+'/refund').json()['error']['code'] == 'REFUND_AMOUNT_EXCEEDED'


def test_competing_return_quantities_tc_return_02(postgres_app):
    """TC-RETURN-02: competing returns cannot reserve more items than purchased."""
    if postgres_app is None:
        pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    uid = authenticate(client, 'u' + uuid4().hex)
    _, order = delivered_order(client, uid)
    token = client.headers['Authorization']
    endpoint = f"/api/v1/orders/{order['id']}/returns"
    body = {'reason':'return', 'items':[{'order_item_id':order['items'][0]['id'], 'quantity':2}]}
    def make(_):
        return client.post(endpoint, headers={'Authorization':token, 'Idempotency-Key':uuid4().hex}, json=body).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(make, range(2))) == [201, 409]


def test_concurrent_refund_reservations_tc_return_04(postgres_app):
    """TC-RETURN-04: return refund and legacy refund share the same collected limit."""
    if postgres_app is None:
        pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    uid = authenticate(client, 'u' + uuid4().hex)
    _, order = delivered_order(client, uid)
    body = {'reason':'return', 'items':[{'order_item_id':order['items'][0]['id'], 'quantity':1}]}
    row = client.post(f"/api/v1/orders/{order['id']}/returns", headers={'Idempotency-Key':uuid4().hex}, json=body).json()['data']
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    base = f"/api/v1/admin/returns/{row['id']}"
    assert client.post(base+'/decision', json={'decision':'approved','reason':'checked'}).status_code == 200
    receipt = client.post(base+'/receive', json={'restock':False})
    assert receipt.status_code == 200
    inspect_all(client, receipt.json()['data'])
    token = client.headers['Authorization']
    def submit_refund(which):
        headers = {'Authorization':token}
        if which == 'return':
            return client.post(base+'/refund', headers=headers).status_code
        headers['Idempotency-Key'] = uuid4().hex
        return client.post(f"/api/v1/admin/payments/{order['payment_id']}/refunds", headers=headers,
                           json={'amount':order['total_amount'], 'reason':'test'}).status_code
    with ThreadPoolExecutor(2) as pool:
        outcomes = list(pool.map(submit_refund, ['return', 'legacy']))
    assert len([status for status in outcomes if status in (200, 201)]) == 1
    assert 409 in outcomes
