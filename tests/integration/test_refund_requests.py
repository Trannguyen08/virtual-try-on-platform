"""TC-P43: refund requests on existing payment/order transactions."""
from concurrent.futures import ThreadPoolExecutor
import pytest
from sqlalchemy import select
from backend.db.models import PaymentRecord, PaymentRefundRecord, OrderRecord, ProductVariantRecord, UserRecord
from tests.integration.test_orders import postgres_app, shop, prepare, submit
from tests.phase0_helpers import authenticate


def delivered_cod(client, uid):
    variant, address = prepare(client)
    order = submit(client, address).json()['data']
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    for status in ('confirmed', 'packing', 'shipping', 'delivered'):
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status': status}).status_code == 200
    assert client.post(f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod", json={'reason':'collected'}).status_code == 200
    return order, variant


def refund(client, payment_id, key, amount, reason='refund request'):
    return client.post(f'/api/v1/admin/payments/{payment_id}/refunds', headers={'Idempotency-Key':key}, json={'amount':amount, 'reason':reason})


def test_customer_refund_visibility_tc_refund5b_01(shop):
    """TC-REFUND5B-01: only the order owner sees the pending refund, without administrative details."""
    from uuid import uuid4
    from tests.phase0_helpers import authenticate
    client, uid = shop
    order, _ = delivered_cod(client, uid)
    pid = order['payment_id']
    assert refund(client, pid, 'customer-visible', '100').status_code == 201
    path = f"/api/v1/orders/{order['id']}/refunds"
    result = client.get(path)
    assert result.status_code == 200
    assert result.json()['data'][0]['status'] == 'pending_external'
    assert set(result.json()['data'][0]) == {'id', 'amount', 'currency', 'status', 'created_at'}
    authenticate(client, 'u'+uuid4().hex)
    assert client.get(path).status_code == 404


def test_refund_lookup_retry_tc_critical_04(shop):
    """TC-CRITICAL-04: lookup recovers a committed intent without another reservation."""
    client, uid = shop
    order, _ = delivered_cod(client, uid)
    pid = order['payment_id']
    path = f'/api/v1/admin/payments/{pid}/refunds/by-idempotency-key'
    assert client.get(path, headers={'Idempotency-Key':'intent'}).status_code == 404
    first = refund(client, pid, 'intent', '1')
    assert first.status_code == 201
    found = client.get(path, headers={'Idempotency-Key':'intent'})
    assert found.status_code == 200 and found.json()['data']['id'] == first.json()['data']['id']
    assert refund(client, pid, 'intent', '1').json()['data']['id'] == first.json()['data']['id']
    assert refund(client, pid, 'next-valid-intent', '1').status_code == 201
    assert client.get(path.replace(pid, 'other-payment'), headers={'Idempotency-Key':'intent'}).status_code == 404
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'user'
    assert client.get(path, headers={'Idempotency-Key':'intent'}).status_code == 403
    with client.app.state.sessions() as db:
        assert len(list(db.scalars(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == pid)))) == 2


def test_refund_security_and_amount_tc_p43_01(shop):
    """TC-P43-01: only admin requests a bounded refund, no changes to stock or paid status."""
    client, uid = shop
    variant, address = prepare(client)
    order = submit(client, address).json()['data']; pid = order['payment_id']
    assert refund(client, pid, 'x', '1').status_code == 403
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)
    assert refund(client, pid, 'x', '1').status_code == 409
    for status in ('confirmed', 'packing', 'shipping', 'delivered'):
        assert client.patch(f"/api/v1/admin/orders/{order['id']}/status", json={'status': status}).status_code == 200
    assert client.post(f'/api/v1/admin/payments/{pid}/confirm-cod', json={'reason':'collected'}).status_code == 200
    assert refund(client, pid, 'bad', 1).status_code == 422
    first = refund(client, pid, 'first', '1')
    assert first.status_code == 201 and first.json()['data']['status'] == 'pending_external'
    assert refund(client, pid, 'first', '1').json()['data']['id'] == first.json()['data']['id']
    assert refund(client, pid, 'first', '2').status_code == 409
    assert refund(client, pid, 'too-much', order['total_amount']).status_code == 409
    rest = str(int(order['total_amount']) - 1)
    assert refund(client, pid, 'rest', rest).status_code == 201
    assert len(client.get(f'/api/v1/admin/payments/{pid}/refunds').json()['data']) == 2
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert db.get(OrderRecord, order['id']).payment_status == 'paid'
        assert db.get(PaymentRecord, pid).status == 'paid'


def test_concurrent_refunds_tc_p43_02(postgres_app, shop):
    """TC-P43-02: simultaneous refund reservations cannot exceed collected amount."""
    client, uid = shop
    order, variant = delivered_cod(client, uid)
    def run(key): return refund(client, order['payment_id'], key, order['total_amount'])
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, ('a','b')))
    else: responses = [run('a'), run('b')]
    assert sorted(r.status_code for r in responses) == [201,409]
    with client.app.state.sessions() as db:
        assert sum(r.amount for r in db.scalars(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == order['payment_id']))) == int(order['total_amount'])
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2


def test_refund_audit_failure_tc_p43_03(shop, monkeypatch):
    """TC-P43-03: an audit write failure rolls back the refund request."""
    import backend.services.refunds as service
    client, uid = shop
    order, _ = delivered_cod(client, uid)
    def broken(**kwargs): raise RuntimeError('injected audit failure')
    monkeypatch.setattr(service, 'AuthAuditLogRecord', broken)
    with pytest.raises(RuntimeError): refund(client, order['payment_id'], 'one', '1')
    with client.app.state.sessions() as db:
        assert not list(db.scalars(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == order['payment_id'])))


def test_refund_retry_and_downgrade_guard_tc_p43_05(postgres_app, shop):
    """TC-P43-05: same-key retry is unique, and populated refunds prevent downgrade."""
    from alembic import command
    from alembic.config import Config
    client, uid = shop
    order, _ = delivered_cod(client, uid)
    def run(_): return refund(client, order['payment_id'], 'same', '1')
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, range(2)))
    else: responses = [run(0), run(1)]
    assert [r.status_code for r in responses] == [201, 201]
    assert responses[0].json()['data']['id'] == responses[1].json()['data']['id']
    with client.app.state.sessions() as db: engine = db.get_bind()
    from tests.migration_helpers import rollback_migration_attempt
    with rollback_migration_attempt(engine) as config:
        with pytest.raises(RuntimeError, match='refund requests exist'):
            command.downgrade(config, '20261210_0012')
