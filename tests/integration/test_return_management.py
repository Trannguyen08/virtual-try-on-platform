"""Phase 5A: return policy, cancellation and immutable item inspections."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import select, func

from backend.core.security import utc_now
from backend.db.models import (AuthAuditLogRecord, OrderHistoryRecord, OrderRecord, PaymentRecord,
    ProductVariantRecord, ReturnItemRecord, ReturnRequestRecord, InventoryMovementRecord, UserRecord)
from tests.integration.test_orders import postgres_app, shop, prepare  # noqa: F401
from tests.integration.test_returns import delivered_order
from tests.phase0_helpers import authenticate


def promote(client, uid):
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)


def create_request(client, order, quantity=None):
    items = [{'order_item_id':item['id'], 'quantity':quantity or item['quantity']} for item in order['items']]
    return client.post(f"/api/v1/orders/{order['id']}/returns", headers={'Idempotency-Key':uuid4().hex},
                       json={'reason':'Synthetic return', 'items':items})


def approve_receive(client, uid, row):
    promote(client, uid)
    base = f"/api/v1/admin/returns/{row['id']}"
    assert client.post(base+'/decision', json={'decision':'approved','reason':'Accepted'}).status_code == 200
    assert client.post(base+'/receive', json={'restock':True}).status_code == 409
    result = client.post(base+'/receive', json={})
    assert result.status_code == 200
    assert client.post(base+'/receive', json={}).status_code == 200
    return result.json()['data']


def inspect_path(row, item=None):
    return f"/api/v1/admin/returns/{row['id']}/items/{(item or row['items'][0])['id']}/inspection"


@pytest.mark.parametrize('counts', [(1,1,0), (1,0,1), (0,2,0), (0,0,2)])
def test_inspection_dispositions_tc_return5a_01(shop, counts):
    """TC-RETURN5A-01: only sellable units restock; rejected units have no refund entitlement."""
    client, uid = shop
    variant, order = delivered_order(client, uid)
    row = create_request(client, order).json()['data']
    row = approve_receive(client, uid, row)
    body = dict(zip(['sellable','damaged','rejected'], counts)) | {'note':'Checked each unit'}
    path = inspect_path(row)
    before = client.post(f"/api/v1/admin/returns/{row['id']}/refund")
    assert before.status_code == 409
    result = client.post(path, json=body)
    assert result.status_code == 200, result.text
    assert result.json()['data']['status'] == 'inspected'
    inspection = result.json()['data']['items'][0]['inspection']
    assert inspection['by'] == uid and inspection['at'] and inspection['source'] == 'manual'
    assert client.post(path, json=body).status_code == 200
    assert client.post(path, json={**body, 'note':'Changed'}).status_code == 409
    refund = client.post(f"/api/v1/admin/returns/{row['id']}/refund")
    assert refund.status_code == (200 if sum(counts[:2]) else 409)
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2 + counts[0]
        moves = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant)))
        assert sorted(m.quantity for m in moves) == sorted([-2] + ([counts[0]] if counts[0] else []))
        assert db.get(OrderRecord, order['id']).order_status == 'delivered'
        assert db.get(PaymentRecord, order['payment_id']).status == 'paid'
        assert db.scalar(select(func.count()).select_from(AuthAuditLogRecord).where(
            AuthAuditLogRecord.event_type == 'commerce.return.inspected', AuthAuditLogRecord.user_id == uid)) == 1


def test_policy_window_and_snapshot_tc_return5a_02(shop, monkeypatch):
    """TC-RETURN5A-02: delivery history anchors the configurable window; payment updates do not extend it."""
    client, uid = shop
    _, order = delivered_order(client, uid)
    monkeypatch.setattr(client.app.state, 'settings', replace(client.app.state.settings, return_window_days=7))
    with client.app.state.sessions.begin() as db:
        history = db.scalar(select(OrderHistoryRecord).where(OrderHistoryRecord.order_id == order['id'], OrderHistoryRecord.new_status == 'delivered'))
        history.created_at = utc_now() - timedelta(days=8)
        db.get(OrderRecord, order['id']).updated_at = utc_now()
    policy = client.get(f"/api/v1/orders/{order['id']}/return-policy").json()['data']
    assert not policy['eligible'] and policy['window_days'] == 7
    assert create_request(client, order).json()['error']['code'] == 'RETURN_WINDOW_EXPIRED'
    with client.app.state.sessions.begin() as db:
        db.scalar(select(OrderHistoryRecord).where(OrderHistoryRecord.order_id == order['id'], OrderHistoryRecord.new_status == 'delivered')).created_at = utc_now()-timedelta(days=6)
    created = create_request(client, order, 1)
    assert created.status_code == 201
    assert created.json()['data']['policy_snapshot']['window_days'] == 7
    monkeypatch.setattr(client.app.state, 'settings', replace(client.app.state.settings, return_window_days=1))
    retry = client.post(f"/api/v1/orders/{order['id']}/returns",
        headers={'Idempotency-Key':created.request.headers['Idempotency-Key']},
        json={'reason':'Synthetic return','items':[{'order_item_id':order['items'][0]['id'],'quantity':1}]})
    assert retry.status_code == 201 and retry.json()['data']['id'] == created.json()['data']['id']
    with pytest.raises(ValueError): replace(client.app.state.settings, return_window_days=0)


def test_unverified_delivery_tc_return5a_08(shop):
    """TC-RETURN5A-08: pending orders and missing delivery evidence fail closed."""
    from tests.integration.test_orders import submit
    client, uid = shop
    _, address = prepare(client)
    order = submit(client, address).json()['data']
    assert create_request(client, order).json()['error']['code'] == 'RETURN_NOT_ELIGIBLE'
    with client.app.state.sessions.begin() as db:
        db.get(OrderRecord, order['id']).order_status = 'delivered'
    assert create_request(client, order).json()['error']['code'] == 'RETURN_DELIVERY_UNVERIFIED'


def test_voucher_return_snapshot_tc_return5a_09(shop):
    """TC-RETURN5A-09: return uses discounted price without refunding voucher usage or shipping."""
    from tests.integration.test_vouchers import add_voucher
    from backend.db.models import VoucherRecord
    client, uid = shop
    _, address = prepare(client)
    voucher = add_voucher(client, kind='fixed', value=1000)
    payload = {'address_id':address,'voucher_code':voucher['code']}
    preview = client.post('/api/v1/checkout/preview', json=payload).json()['data']
    payload['cart_snapshot'] = preview['cart_snapshot']
    order = client.post('/api/v1/orders', headers={'Idempotency-Key':uuid4().hex}, json=payload).json()['data']
    promote(client, uid)
    for status in ['confirmed','packing','shipping','delivered']:
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status':status}).status_code == 200
    row = approve_receive(client, uid, create_request(client, order).json()['data'])
    result = client.post(inspect_path(row), json={'sellable':0,'damaged':1,'rejected':0,'note':'Damaged on arrival'})
    assert result.status_code == 200
    assert int(result.json()['data']['items'][0]['eligible_refund_amount']) == int(order['subtotal'])-1000
    with client.app.state.sessions() as db:
        assert db.get(VoucherRecord, voucher['id']).usage_count == 1
        assert db.get(OrderRecord, order['id']).promotion_snapshot == order['promotion_snapshot']


def test_legacy_restock_migration_tc_return5a_10(client):
    """TC-RETURN5A-10: upgrade preserves historic restock without inventing an inspector or stock movement."""
    from alembic import command
    from sqlalchemy import text
    from tests.migration_helpers import rollback_migration_attempt
    uid = authenticate(client, 'u'+uuid4().hex)
    variant, order = delivered_order(client, uid)
    row = approve_receive(client, uid, create_request(client, order).json()['data'])
    with client.app.state.sessions.begin() as db:
        db.get(ReturnRequestRecord, row['id']).policy_snapshot = None
        db.get(ReturnItemRecord, row['items'][0]['id']).restocked = True
        db.get(ProductVariantRecord, variant).stock_quantity += 2
        engine = db.get_bind()
    with rollback_migration_attempt(engine) as config:
        connection = config.attributes['connection']
        command.downgrade(config, '20261213_0017')
        command.upgrade(config, 'head')
        migrated = connection.execute(text('SELECT sellable_quantity, damaged_quantity, inspection_source, inspected_by, inspected_at FROM return_items WHERE id=:id'), {'id':row['items'][0]['id']}).one()
        assert tuple(migrated) == (2, 0, 'legacy_restock', None, None)
        assert connection.execute(text('SELECT stock_quantity FROM product_variants WHERE id=:id'), {'id':variant}).scalar_one() == 4
        with pytest.raises(RuntimeError, match='Phase 5A return data exists'):
            command.downgrade(config, '20261213_0017')


def test_cancel_and_ownership_tc_return5a_03(shop):
    """TC-RETURN5A-03: cancellation is owner-scoped, releases quota and has no money/stock effect."""
    client, uid = shop
    variant, order = delivered_order(client, uid)
    assert create_request(client, order, 3).status_code == 409
    row = create_request(client, order).json()['data']
    cancel = f"/api/v1/returns/{row['id']}/cancel"
    authenticate(client, 'u'+uuid4().hex)
    assert client.post(cancel, json={'reason':'Changed mind'}).status_code == 404
    assert client.get(f"/api/v1/orders/{order['id']}/return-policy").status_code == 404
    assert client.post(inspect_path(row), json={'sellable':2,'damaged':0,'rejected':0,'note':'x'}).status_code == 403
    authenticate(client, uid)
    assert client.post(cancel, json={'reason':'Changed mind'}).status_code == 200
    assert client.post(cancel, json={'reason':'Changed mind'}).status_code == 200
    promote(client, uid)
    assert client.post(f"/api/v1/admin/returns/{row['id']}/decision", json={'decision':'approved','reason':'x'}).status_code == 409
    assert create_request(client, order).status_code == 201
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert db.scalar(select(func.count()).select_from(AuthAuditLogRecord).where(
            AuthAuditLogRecord.event_type=='commerce.return.cancelled', AuthAuditLogRecord.user_id==uid)) == 1


def test_all_items_inspected_before_finance_tc_return5a_04(shop):
    """TC-RETURN5A-04: inspecting one item cannot release the whole return to finance."""
    client, uid = shop
    _, order = delivered_order(client, uid, extra=True)
    row = approve_receive(client, uid, create_request(client, order).json()['data'])
    first, second = row['items']
    result = client.post(inspect_path(row, first), json={'sellable':first['quantity'],'damaged':0,'rejected':0,'note':'Good'})
    assert result.json()['data']['status'] == 'received'
    assert client.post(f"/api/v1/admin/returns/{row['id']}/refund").status_code == 409
    assert client.post(inspect_path(row, second), json={'sellable':0,'damaged':0,'rejected':second['quantity'],'note':'Ineligible'}).json()['data']['status'] == 'inspected'


def test_inspection_concurrency_tc_return5a_05(postgres_app):
    """TC-RETURN5A-05: concurrent identical inspections produce one restock and one audit."""
    if postgres_app is None: pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    uid = authenticate(client, 'u'+uuid4().hex)
    variant, order = delivered_order(client, uid)
    row = approve_receive(client, uid, create_request(client, order).json()['data'])
    path = inspect_path(row)
    body = {'sellable':1,'damaged':1,'rejected':0,'note':'Split condition'}
    barrier = Barrier(2)
    def run(_):
        barrier.wait(timeout=10)
        return client.post(path, json=body).status_code
    with ThreadPoolExecutor(2) as pool: assert list(pool.map(run, range(2))) == [200,200]
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert db.scalar(select(func.count()).select_from(InventoryMovementRecord).where(
            InventoryMovementRecord.reason==f"return:{row['id']}:restock")) == 1


def test_cancel_approval_race_tc_return5a_06(postgres_app):
    """TC-RETURN5A-06: cancellation and approval have one serialized winner."""
    if postgres_app is None: pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    uid = authenticate(client, 'u'+uuid4().hex)
    _, order = delivered_order(client, uid)
    row = create_request(client, order).json()['data']
    promote(client, uid)
    barrier = Barrier(2)
    def run(action):
        barrier.wait(timeout=10)
        return (client.post(f"/api/v1/returns/{row['id']}/cancel", json={'reason':'Cancel'}) if action=='cancel'
                else client.post(f"/api/v1/admin/returns/{row['id']}/decision", json={'decision':'approved','reason':'Approved'})).status_code
    with ThreadPoolExecutor(2) as pool: assert sorted(pool.map(run, ['cancel','approve'])) == [200,409]


def test_inspection_rollback_and_validation_tc_return5a_07(shop, monkeypatch):
    """TC-RETURN5A-07: malformed quantities and audit failure cannot partially restock."""
    import backend.services.returns as service
    client, uid = shop
    variant, order = delivered_order(client, uid)
    row = approve_receive(client, uid, create_request(client, order).json()['data'])
    path = inspect_path(row)
    assert client.post(path, json={'sellable':1,'damaged':0,'rejected':0,'note':'Short'}).status_code == 422
    assert client.post(path, json={'sellable':-1,'damaged':3,'rejected':0,'note':'Invalid'}).status_code == 422
    def fail_audit(**kwargs): raise RuntimeError('Synthetic audit failure')
    monkeypatch.setattr(service, 'AuthAuditLogRecord', fail_audit)
    with pytest.raises(RuntimeError, match='Synthetic audit failure'):
        client.post(path, json={'sellable':2,'damaged':0,'rejected':0,'note':'Checked'})
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert db.get(ReturnItemRecord, row['items'][0]['id']).inspection_source is None
        assert db.get(ReturnRequestRecord, row['id']).status == 'received'
