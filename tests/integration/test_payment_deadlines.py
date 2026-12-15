"""TC-P43 worker tests; real row locking only with PostgreSQL fixture."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from sqlalchemy import select
from backend.db.models import OrderRecord, PaymentRecord, PaymentEventRecord, ProductVariantRecord, UserRecord, utc_now
from backend.services.payment_deadlines import process_batch
from tests.integration.test_orders import postgres_app, shop
from tests.integration.test_payment_attempts import online_order, attempt


def test_deadline_worker_tc_p43_04(postgres_app, shop):
    """TC-P43-04: no attempt permits cancellation, while unknown payment retains inventory."""
    client, uid = shop
    if not postgres_app:
        import pytest
        with pytest.raises(RuntimeError, match='requires PostgreSQL'):
            process_batch(client.app.state.sessions)
        return
    order, variant = online_order(client)
    other, other_variant = online_order(client)
    with client.app.state.sessions.begin() as db:
        db.get(OrderRecord, order).payment_deadline = utc_now() - timedelta(minutes=1)
        db.get(OrderRecord, other).payment_deadline = utc_now() + timedelta(minutes=5)
    payment = attempt(client, other, 'deadline-test').json()['data']
    with client.app.state.sessions.begin() as db:
        db.get(PaymentRecord, payment['id']).expires_at = utc_now() - timedelta(seconds=1)
        db.get(OrderRecord, other).payment_deadline = utc_now() - timedelta(seconds=1)
    def run(_): return process_batch(client.app.state.sessions)
    with ThreadPoolExecutor(2) as pool: list(pool.map(run, range(2)))
    process_batch(client.app.state.sessions)
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).order_status == 'cancelled'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert db.get(OrderRecord, other).order_status == 'pending'
        assert db.get(ProductVariantRecord, other_variant).stock_quantity == 2
        assert db.get(PaymentRecord, payment['id']).status == 'requires_reconciliation'
        events = list(db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == payment['id'])))
        assert len(events) == 1 and events[0].actor_id is None
    assert client.get('/api/v1/admin/payments/reconciliation').status_code == 403
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    from tests.phase0_helpers import authenticate
    authenticate(client, uid)
    queue = client.get('/api/v1/admin/payments/reconciliation')
    assert queue.status_code == 200
    assert payment['id'] in [item['id'] for item in queue.json()['data']['items']]


def test_worker_and_verified_success_race_tc_p43_06(postgres_app, shop):
    """TC-P43-06: settlement racing expiry never restores inventory or loses paid state."""
    client, uid = shop
    if not postgres_app:
        import pytest
        with pytest.raises(RuntimeError, match='requires PostgreSQL'): process_batch(client.app.state.sessions)
        return
    from backend.services.payments import ProviderEvidence, apply_provider_result, apply_verified_result
    order, variant = online_order(client)
    payment = attempt(client, order, 'race').json()['data']
    apply_verified_result(client.app.state.sessions, payment['id'], 'pending', 'worker-race-pending', uid, 'synthetic')
    with client.app.state.sessions.begin() as db:
        db.get(OrderRecord, order).payment_deadline = utc_now() - timedelta(seconds=1)
        db.get(PaymentRecord, payment['id']).expires_at = utc_now() - timedelta(seconds=1)
    evidence = ProviderEvidence(payment['provider'], payment['transaction_reference'], 'worker-race-transaction', int(payment['amount']), 'VND')
    def settle():
        return apply_provider_result(client.app.state.sessions, payment['id'], 'succeeded', 'worker-race-success', evidence)
    with ThreadPoolExecutor(2) as pool:
        future_worker = pool.submit(process_batch, client.app.state.sessions)
        future_pay = pool.submit(settle)
        future_worker.result(); future_pay.result()
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'paid'
        assert db.get(OrderRecord, order).order_status == 'pending'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2
        assert db.get(PaymentRecord, payment['id']).status == 'succeeded'
