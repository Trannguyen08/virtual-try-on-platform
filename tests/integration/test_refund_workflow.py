"""Manual refund workflow and isolation from financial settlement."""
from sqlalchemy import select
from backend.db.models import RefundWorkflowEventRecord, OrderRecord, ProductVariantRecord, UserRecord
from tests.integration.test_orders import postgres_app, shop  # noqa: F401
from tests.integration.test_refund_requests import delivered_cod, refund
from tests.phase0_helpers import authenticate
from backend.core.security import utc_now
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier


def test_manual_refund_workflow_tc_refund5b_02(shop):
    """TC-REFUND5B-02: internal actions are idempotent and never mark money transferred."""
    client, uid = shop
    order, variant = delivered_cod(client, uid)
    rid = refund(client, order['payment_id'], 'flow', '100').json()['data']['id']
    url = f'/api/v1/admin/refunds/{rid}/transition'
    def step(key, status):
        return client.post(url, headers={'Idempotency-Key':key}, json={'status':status, 'note':'Synthetic'})
    assert step('a', 'approved').status_code == 200
    assert step('a', 'approved').status_code == 200
    assert step('a', 'rejected').status_code == 409
    assert step('p', 'processing').status_code == 200
    assert step('unknown', 'requires_reconciliation').json()['data']['status'] == 'requires_reconciliation'
    assert step('invalid', 'completed').status_code == 422
    assert step('repeat', 'processing').status_code == 409
    with client.app.state.sessions() as db:
        assert len(list(db.scalars(select(RefundWorkflowEventRecord).where(RefundWorkflowEventRecord.refund_id == rid)))) == 3
        assert db.get(OrderRecord, order['id']).payment_status == 'paid'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
    with client.app.state.sessions.begin() as db: db.get(UserRecord, uid).role = 'user'
    assert step('unauthorized', 'approved').status_code == 403


def test_evidence_separation_retry_tc_refund5b1_01(shop):
    """TC-REFUND5B1-01: manual evidence requires another actor, is idempotent and unverified."""
    client, uid = shop
    order, variant = delivered_cod(client, uid)
    rid = refund(client, order['payment_id'], 'evidence-flow', '100').json()['data']['id']
    url = f'/api/v1/admin/refunds/{rid}/transition'
    for key,status in [('approve','approved'),('process','processing')]:
        assert client.post(url, headers={'Idempotency-Key':key}, json={'status':status, 'note':'Synthetic'}).status_code == 200
    evidence = f'/api/v1/admin/refunds/{rid}/manual-evidence'
    body = {'reference':'synthetic_reference_123456', 'transfer_at':utc_now().isoformat()}
    assert client.post(evidence, headers={'Idempotency-Key':'e1'}, json=body).status_code == 403
    other = 'u'+uuid4().hex
    authenticate(client, other)
    assert client.post(evidence, headers={'Idempotency-Key':'e1'}, json=body).status_code == 403
    with client.app.state.sessions.begin() as db: db.get(UserRecord, other).role = 'admin'
    authenticate(client, other)
    first = client.post(evidence, headers={'Idempotency-Key':'e1'}, json=body)
    assert first.status_code == 200, first.text
    assert first.json()['data']['evidence_status'] == 'manual_recorded_unverified'
    assert first.json()['data']['refund']['status'] == 'requires_reconciliation'
    assert 'synthetic_reference_123456' not in first.text
    assert client.post(evidence, headers={'Idempotency-Key':'e1'}, json=body).status_code == 200
    assert client.post(evidence, headers={'Idempotency-Key':'other'}, json=body).status_code == 409
    assert client.post(url, headers={'Idempotency-Key':'complete'}, json={'status':'completed','note':'x'}).status_code == 422
    with client.app.state.sessions() as db:
        from backend.db.models import RefundEvidenceRecord
        row = db.scalar(select(RefundEvidenceRecord).where(RefundEvidenceRecord.refund_id == rid))
        assert row.reference_hash != body['reference'] and row.recorded_by == other
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert db.get(OrderRecord, order['id']).payment_status == 'paid'


def test_concurrent_approval_tc_refund5b1_02(postgres_app):
    """TC-REFUND5B1-02: two approval attempts yield one event."""
    import pytest
    if postgres_app is None: pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    uid = authenticate(client, 'u'+uuid4().hex)
    order, _ = delivered_cod(client, uid)
    rid = refund(client, order['payment_id'], 'concurrent-flow', '100').json()['data']['id']
    barrier = Barrier(2)
    def run(key):
        barrier.wait(timeout=10)
        return client.post(f'/api/v1/admin/refunds/{rid}/transition', headers={'Idempotency-Key':key},
                           json={'status':'approved', 'note':'Synthetic'}).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(run, ['one','two'])) == [200,409]
    with client.app.state.sessions() as db:
        assert len(list(db.scalars(select(RefundWorkflowEventRecord).where(RefundWorkflowEventRecord.refund_id==rid)))) == 1


def test_audit_rollback_tc_refund5b1_03(shop, monkeypatch):
    """TC-REFUND5B1-03: audit failure rolls back the approval and its event."""
    import pytest
    import backend.services.refunds as service
    from backend.db.models import PaymentRefundRecord
    client, uid = shop
    order, _ = delivered_cod(client, uid)
    rid = refund(client, order['payment_id'], 'rollback-flow', '100').json()['data']['id']
    def fail(**kwargs): raise RuntimeError('Synthetic audit failure')
    monkeypatch.setattr(service, 'AuthAuditLogRecord', fail)
    with pytest.raises(RuntimeError, match='Synthetic audit failure'):
        client.post(f'/api/v1/admin/refunds/{rid}/transition', headers={'Idempotency-Key':'a'},
                    json={'status':'approved', 'note':'Synthetic'})
    with client.app.state.sessions() as db:
        assert db.get(PaymentRefundRecord, rid).status == 'pending_external'
        assert not list(db.scalars(select(RefundWorkflowEventRecord).where(RefundWorkflowEventRecord.refund_id==rid)))


def test_admin_refunds_list_filters_and_events_tc_refund5b2_01(shop):
    """TC-REFUND5B2-01: system-wide admin refund listing, server-side filters, events, return linkage, and no raw reference leak."""
    from datetime import timedelta
    from tests.integration.test_returns import delivered_order, inspect_all

    client, uid = shop
    # Order 1: Return-linked refund -> approved -> processing -> manual-evidence (2nd admin)
    _, order1 = delivered_order(client, uid)
    ret = client.post(
        f"/api/v1/orders/{order1['id']}/returns",
        headers={'Idempotency-Key': 'ret-5b2-01'},
        json={'reason': 'defective', 'items': [{'order_item_id': order1['items'][0]['id'], 'quantity': 1}]},
    )
    assert ret.status_code == 201, ret.text
    ret_id = ret.json()['data']['id']

    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    authenticate(client, uid)

    assert client.post(f"/api/v1/admin/returns/{ret_id}/decision", json={'decision': 'approved', 'reason': 'ok'}).status_code == 200
    rec = client.post(f"/api/v1/admin/returns/{ret_id}/receive", json={'restock': False})
    assert rec.status_code == 200
    inspect_all(client, rec.json()['data'], sellable=False)
    ret_refund = client.post(f"/api/v1/admin/returns/{ret_id}/refund")
    assert ret_refund.status_code == 200
    rid1 = ret_refund.json()['data']['refund_id']

    for key, status in [('ap1', 'approved'), ('pr1', 'processing')]:
        assert client.post(
            f'/api/v1/admin/refunds/{rid1}/transition',
            headers={'Idempotency-Key': key},
            json={'status': status, 'note': f'step-{status}'},
        ).status_code == 200

    # Second admin records manual evidence
    admin2 = 'u' + uuid4().hex
    authenticate(client, admin2)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, admin2).role = 'admin'
    authenticate(client, admin2)
    raw_ref = 'synthetic_ref_secret_987654'
    ev_resp = client.post(
        f'/api/v1/admin/refunds/{rid1}/manual-evidence',
        headers={'Idempotency-Key': 'ev-5b2-01'},
        json={'reference': raw_ref, 'transfer_at': (utc_now() - timedelta(minutes=5)).isoformat()},
    )
    assert ev_resp.status_code == 200, ev_resp.text

    # Order 2: Manual refund stays pending_external
    order2, _ = delivered_cod(client, uid)
    authenticate(client, uid)
    rid2 = refund(client, order2['payment_id'], 'manual-5b2', '500', 'manual reason').json()['data']['id']

    # System-wide listing
    all_resp = client.get('/api/v1/admin/refunds')
    assert all_resp.status_code == 200, all_resp.text
    assert raw_ref not in all_resp.text
    assert 'reference_hash' not in all_resp.text
    data = all_resp.json()['data']
    by_id = {item['id']: item for item in data['items']}
    assert rid1 in by_id and rid2 in by_id
    assert by_id[rid1]['return_request_id'] == ret_id
    assert by_id[rid1]['evidence_recorded'] is True
    assert by_id[rid1]['evidence_status'] == 'manual_recorded_unverified'
    assert by_id[rid1]['approved_by'] == uid
    assert by_id[rid2]['return_request_id'] is None
    assert by_id[rid2]['evidence_recorded'] is False

    # Server-side filters: status, order_number, date_from/date_to
    filtered_status = client.get('/api/v1/admin/refunds', params={'status': 'requires_reconciliation'}).json()['data']
    assert all(item['status'] == 'requires_reconciliation' for item in filtered_status['items'])
    assert any(item['id'] == rid1 for item in filtered_status['items'])

    filtered_order = client.get('/api/v1/admin/refunds', params={'order_number': order2['order_number']}).json()['data']
    assert [item['id'] for item in filtered_order['items']] == [rid2]

    future = (utc_now() + timedelta(days=2)).isoformat()
    empty_date = client.get('/api/v1/admin/refunds', params={'date_from': future}).json()['data']
    assert empty_date['total'] == 0 and empty_date['items'] == []

    # Events + evidence + return linkage endpoint
    events_resp = client.get(f'/api/v1/admin/refunds/{rid1}/events')
    assert events_resp.status_code == 200, events_resp.text
    assert raw_ref not in events_resp.text
    assert 'reference_hash' not in events_resp.text
    ev_data = events_resp.json()['data']
    assert [(e['old_status'], e['new_status']) for e in ev_data['events']] == [
        ('pending_external', 'approved'),
        ('approved', 'processing'),
        ('processing', 'requires_reconciliation'),
    ]
    assert ev_data['evidence']['evidence_status'] == 'manual_recorded_unverified'
    assert ev_data['evidence']['recorded_by'] == admin2
    assert ev_data['return_request']['id'] == ret_id

    assert client.get('/api/v1/admin/refunds/nonexistent-id/events').status_code == 404

    # Non-admin blocked (403)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'user'
    authenticate(client, uid)
    assert client.get('/api/v1/admin/refunds').status_code == 403
    assert client.get(f'/api/v1/admin/refunds/{rid1}/events').status_code == 403


def test_dashboard_refund_aggregates_tc_refund5b2_02(shop):
    """TC-REFUND5B2-02: dashboard aggregates match SQL reservation rules and never subtract from paid_revenue."""
    from datetime import timedelta

    client, uid = shop
    order, _ = delivered_cod(client, uid)
    pid = order['payment_id']

    before = client.get('/api/v1/admin/analytics').json()['data']['commerce']
    paid_before = int(before['paid_revenue'])
    pending_before = int(before['pending_refund_request_amount'])
    reserved_before = int(before['refund_reserved_amount'])
    recon_amt_before = int(before['refund_requires_reconciliation_amount'])
    recon_cnt_before = int(before['refund_requires_reconciliation_count'])

    # 1) 100 pending_external
    assert refund(client, pid, 'agg-p', '100', 'pending').status_code == 201
    # 2) 200 approved
    r_app = refund(client, pid, 'agg-a', '200', 'approve').json()['data']['id']
    assert client.post(
        f'/api/v1/admin/refunds/{r_app}/transition',
        headers={'Idempotency-Key': 'agg-a-t1'},
        json={'status': 'approved', 'note': 'ok'},
    ).status_code == 200
    # 3) 300 requires_reconciliation via manual evidence by 2nd admin
    r_rec = refund(client, pid, 'agg-r', '300', 'recon').json()['data']['id']
    for k, st in [('agg-r-1', 'approved'), ('agg-r-2', 'processing')]:
        assert client.post(
            f'/api/v1/admin/refunds/{r_rec}/transition',
            headers={'Idempotency-Key': k},
            json={'status': st, 'note': st},
        ).status_code == 200
    admin2 = 'u' + uuid4().hex
    authenticate(client, admin2)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, admin2).role = 'admin'
    authenticate(client, admin2)
    assert client.post(
        f'/api/v1/admin/refunds/{r_rec}/manual-evidence',
        headers={'Idempotency-Key': 'agg-r-ev'},
        json={'reference': 'agg_synthetic_ref_00001', 'transfer_at': (utc_now() - timedelta(minutes=2)).isoformat()},
    ).status_code == 200
    # 4) 400 rejected (must NOT count toward reserved)
    authenticate(client, uid)
    r_rej = refund(client, pid, 'agg-j', '400', 'reject').json()['data']['id']
    assert client.post(
        f'/api/v1/admin/refunds/{r_rej}/transition',
        headers={'Idempotency-Key': 'agg-j-t1'},
        json={'status': 'rejected', 'note': 'nope'},
    ).status_code == 200

    after = client.get('/api/v1/admin/analytics').json()['data']['commerce']
    assert int(after['paid_revenue']) == paid_before
    assert int(after['pending_refund_request_amount']) == pending_before + 100
    assert int(after['refund_reserved_amount']) == reserved_before + 600
    assert int(after['refund_requires_reconciliation_amount']) == recon_amt_before + 300
    assert int(after['refund_requires_reconciliation_count']) == recon_cnt_before + 1
    assert 'completed_refund_amount' not in after
    assert 'net_revenue' not in after
    assert set(after['refund_by_status'].keys()) == {
        'pending_external',
        'approved',
        'processing',
        'failed',
        'requires_reconciliation',
        'rejected',
    }
