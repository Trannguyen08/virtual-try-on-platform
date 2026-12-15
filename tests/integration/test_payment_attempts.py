"""Gateway-neutral payment core tests; PostgreSQL is used when explicitly configured."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from sqlalchemy import delete, select
from backend.db.models import OrderRecord, PaymentRecord, PaymentEventRecord, ProductVariantRecord
from backend.services.payments import apply_verified_result
from tests.integration.test_orders import postgres_app, shop, prepare, submit
from tests.phase0_helpers import authenticate


def online_order(client):
    variant, address = prepare(client)
    order = submit(client, address, key=uuid4().hex).json()['data']
    # Synthetic test fixture: production checkout does not yet expose online mode.
    with client.app.state.sessions.begin() as db:
        db.execute(delete(PaymentRecord).where(PaymentRecord.order_id == order['id']))
        db.get(OrderRecord, order['id']).payment_method = 'online'
    return order['id'], variant


def attempt(client, order, key, provider='sandbox_candidate'):
    return client.post(f'/api/v1/orders/{order}/payments', headers={'Idempotency-Key': key}, json={'provider': provider})


def test_attempt_retry_idempotency_tc_p41_01(shop):
    """TC-P41-01: attempt retry retains history, ownership, amount and idempotency."""
    client, uid = shop
    order, variant = online_order(client)
    first = attempt(client, order, 'one')
    assert first.status_code == 201, first.text
    item = first.json()['data']
    assert attempt(client, order, 'one').json()['data']['id'] == item['id']
    assert attempt(client, order, 'one', 'different').status_code == 409
    assert attempt(client, order, 'two').status_code == 409
    assert client.post(f'/api/v1/orders/{order}/payments', headers={'Idempotency-Key':'x'}, json={'provider':'candidate','amount':'1'}).status_code == 422
    apply_verified_result(client.app.state.sessions, item['id'], 'pending', 'event-1', uid, 'synthetic')
    apply_verified_result(client.app.state.sessions, item['id'], 'failed', 'event-2', uid, 'synthetic')
    assert client.get(f'/api/v1/orders/{order}').json()['data']['payment_status'] == 'unpaid'
    second = attempt(client, order, 'two').json()['data']
    assert second['id'] != item['id'] and second['transaction_reference'] != item['transaction_reference']
    assert len(client.get(f'/api/v1/orders/{order}/payments').json()['data']) == 2
    with client.app.state.sessions() as db: assert db.get(ProductVariantRecord, variant).stock_quantity == 2
    authenticate(client, 'o'+uuid4().hex)
    assert client.get(f'/api/v1/payments/{item["id"]}').status_code == 404
    assert client.get(f'/api/v1/orders/{order}/payments').status_code == 404
    assert attempt(client, order, 'three').status_code == 404


def test_payment_exception_and_dedup_tc_p41_02(shop):
    """TC-P41-02: late success is recorded without silently paying a cancelled order."""
    client, uid = shop
    order, variant = online_order(client)
    payment = attempt(client, order, 'one').json()['data']
    apply_verified_result(client.app.state.sessions, payment['id'], 'pending', 'event-a', uid, 'synthetic')
    assert client.post(f'/api/v1/orders/{order}/cancel', json={}).status_code == 409
    from backend.services.payments import ProviderEvidence, apply_provider_result
    evidence = ProviderEvidence(payment['provider'], payment['transaction_reference'], 'verified-failure', int(payment['amount']), 'VND')
    apply_provider_result(client.app.state.sessions, payment['id'], 'failed', 'event-failure', evidence)
    assert client.post(f'/api/v1/orders/{order}/cancel', json={}).status_code == 200
    result = apply_verified_result(client.app.state.sessions, payment['id'], 'succeeded', 'event-b', uid, 'synthetic')
    assert result['status'] == 'late_success_exception'
    assert apply_verified_result(client.app.state.sessions, payment['id'], 'succeeded', 'event-b', uid, 'synthetic')['status'] == 'late_success_exception'
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'unpaid'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert len(list(db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == payment['id'])))) == 3


def test_attempt_concurrency_tc_p41_03(postgres_app, shop):
    """TC-P41-03: two keys compete for one active attempt; PG uses concurrent requests."""
    client, uid = shop
    order, _ = online_order(client)
    def run(key): return attempt(client, order, key)
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, ['one','two']))
    else:
        responses = [run('one'), run('two')]
    assert sorted(r.status_code for r in responses) == [201,409]
    with client.app.state.sessions() as db:
        assert len(list(db.scalars(select(PaymentRecord).where(PaymentRecord.order_id == order)))) == 1


def test_verified_success_and_event_rollback_tc_p41_04(shop, monkeypatch):
    """TC-P41-04: verified settlement updates order atomically, and event errors roll back."""
    import backend.services.payments as service
    client, uid = shop
    order, variant = online_order(client)
    payment = attempt(client, order, 'one').json()['data']
    service.apply_verified_result(client.app.state.sessions, payment['id'], 'pending', 'p', uid, 'synthetic')
    original = service.PaymentEventRecord
    def broken(**kwargs): raise RuntimeError('injected event error')
    monkeypatch.setattr(service, 'PaymentEventRecord', broken)
    with pytest.raises(RuntimeError): service.apply_verified_result(client.app.state.sessions, payment['id'], 'succeeded', 's', uid, 'synthetic')
    monkeypatch.setattr(service, 'PaymentEventRecord', original)
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'pending'
        assert db.get(PaymentRecord, payment['id']).status == 'pending'
    assert service.apply_verified_result(client.app.state.sessions, payment['id'], 'succeeded', 's', uid, 'synthetic')['status'] == 'succeeded'
    assert attempt(client, order, 'two').status_code == 409
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'paid'
        assert db.get(OrderRecord, order).order_status == 'pending'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2


def test_expired_attempt_and_duplicate_success_tc_p41_05(shop):
    """TC-P41-05: expired attempts can be retried, late funds are recorded as an exception."""
    client, uid = shop
    order, variant = online_order(client)
    first = attempt(client, order, 'one').json()['data']
    apply_verified_result(client.app.state.sessions, first['id'], 'pending', 'ex-p', uid, 'synthetic')
    apply_verified_result(client.app.state.sessions, first['id'], 'expired', 'ex-e', uid, 'synthetic')
    second = attempt(client, order, 'two').json()['data']
    apply_verified_result(client.app.state.sessions, second['id'], 'pending', 'ex-p2', uid, 'synthetic')
    assert apply_verified_result(client.app.state.sessions, second['id'], 'succeeded', 'ex-s2', uid, 'synthetic')['status'] == 'succeeded'
    assert apply_verified_result(client.app.state.sessions, first['id'], 'succeeded', 'ex-late', uid, 'synthetic')['status'] == 'late_success_exception'
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'paid'
        assert db.get(ProductVariantRecord, variant).stock_quantity == 2


def test_same_key_concurrent_tc_p41_06(postgres_app, shop):
    """TC-P41-06: concurrent identical requests return the same persistent attempt."""
    client, _ = shop
    order, _ = online_order(client)
    def run(_): return attempt(client, order, 'same')
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: responses = list(pool.map(run, range(2)))
    else:
        responses = [run(0), run(1)]
    assert [r.status_code for r in responses] == [201, 201]
    assert responses[0].json()['data']['id'] == responses[1].json()['data']['id']


def test_concurrent_success_exception_tc_p41_07(postgres_app, shop):
    """TC-P41-07: two settlements retain the accepted payment and record extra funds."""
    client, uid = shop
    order, _ = online_order(client)
    first = attempt(client, order, 'one').json()['data']
    apply_verified_result(client.app.state.sessions, first['id'], 'pending', 'c-p1', uid, 'synthetic')
    apply_verified_result(client.app.state.sessions, first['id'], 'expired', 'c-e1', uid, 'synthetic')
    second = attempt(client, order, 'two').json()['data']
    apply_verified_result(client.app.state.sessions, second['id'], 'pending', 'c-p2', uid, 'synthetic')
    def settle(args):
        payment, event = args
        return apply_verified_result(client.app.state.sessions, payment, 'succeeded', event, uid, 'synthetic')
    args = [(first['id'], 'c-s1'), (second['id'], 'c-s2')]
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(settle, args))
    else:
        results = [settle(arg) for arg in args]
    assert sorted(p['status'] for p in results) == ['late_success_exception','succeeded']
    with client.app.state.sessions() as db:
        assert db.get(OrderRecord, order).payment_status == 'paid'
        assert db.get(PaymentRecord, first['id']).status == 'late_success_exception'
        assert db.get(PaymentRecord, second['id']).status == 'succeeded'


def test_attempt_downgrade_guard_tc_p41_08(shop):
    """TC-P41-08: migration downgrade refuses to discard online attempt data."""
    from alembic import command
    from alembic.config import Config
    client, _ = shop
    order, _ = online_order(client)
    payment = attempt(client, order, 'one').json()['data']
    with client.app.state.sessions() as db: engine = db.get_bind()
    with engine.begin() as connection:
        config = Config('alembic.ini')
        config.attributes['connection'] = connection
        with pytest.raises(RuntimeError, match='payment attempts or events would be lost|provider events have no local actor'):
            command.downgrade(config, '20261210_0010')
    with client.app.state.sessions() as db: assert db.get(PaymentRecord, payment['id']) is not None


def test_event_key_cross_order_race_tc_p42_01(postgres_app, shop):
    """TC-P42-01: a reused global provider event key cannot settle two orders."""
    from backend.core.errors import AppException
    client, uid = shop
    first_order, _ = online_order(client)
    second_order, _ = online_order(client)
    first = attempt(client, first_order, 'one').json()['data']
    second = attempt(client, second_order, 'two').json()['data']
    apply_verified_result(client.app.state.sessions, first['id'], 'pending', 'race-setup-1', uid, 'synthetic')
    apply_verified_result(client.app.state.sessions, second['id'], 'pending', 'race-setup-2', uid, 'synthetic')
    def settle(payment):
        try:
            return apply_verified_result(client.app.state.sessions, payment['id'], 'succeeded', 'shared-provider-event', uid, 'synthetic')['status']
        except AppException as exc:
            return exc.error.code
    if postgres_app:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(settle, [first, second]))
    else:
        results = [settle(first), settle(second)]
    assert results.count('succeeded') == 1
    assert any(result in ('PAYMENT_EVENT_CONFLICT', 'PAYMENT_CONFLICT') for result in results)
    with client.app.state.sessions() as db:
        assert sorted([db.get(OrderRecord, first_order).payment_status, db.get(OrderRecord, second_order).payment_status]) == ['paid', 'pending']
        assert len(list(db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.event_key == 'shared-provider-event')))) == 1


def test_provider_evidence_binding_tc_p42_02(shop):
    """TC-P42-02: trusted-result boundary rejects amount, reference, provider and currency mismatch."""
    from dataclasses import replace
    from backend.core.errors import AppException
    from backend.services.payments import ProviderEvidence, apply_provider_result
    client, uid = shop
    order, _ = online_order(client)
    payment = attempt(client, order, 'provider').json()['data']
    apply_verified_result(client.app.state.sessions, payment['id'], 'pending', 'setup-provider', uid, 'synthetic')
    evidence = ProviderEvidence(provider=payment['provider'], reference=payment['transaction_reference'],
                                transaction_id='provider-transaction-synthetic', amount=int(payment['amount']), currency='VND')
    for i, invalid in enumerate([replace(evidence, amount=evidence.amount + 1), replace(evidence, provider='other'),
                                 replace(evidence, reference='other'), replace(evidence, currency='USD')]):
        with pytest.raises(AppException, match='Provider result does not match'):
            apply_provider_result(client.app.state.sessions, payment['id'], 'succeeded', f'invalid-{i}', invalid)
    result = apply_provider_result(client.app.state.sessions, payment['id'], 'succeeded', 'valid-provider-event', evidence)
    assert result['status'] == 'succeeded'
    assert apply_provider_result(client.app.state.sessions, payment['id'], 'succeeded', 'valid-provider-event', evidence)['status'] == 'succeeded'
    with client.app.state.sessions() as db:
        event = db.scalar(select(PaymentEventRecord).where(PaymentEventRecord.event_key == 'valid-provider-event'))
        assert event.actor_id is None
        assert db.get(PaymentRecord, payment['id']).provider_transaction_id == evidence.transaction_id


def test_provider_event_downgrade_guard_tc_p42_03(shop):
    """TC-P42-03: a provider event cannot be discarded by migration downgrade."""
    from alembic import command
    from alembic.config import Config
    from backend.services.payments import ProviderEvidence, apply_provider_result
    client, uid = shop
    order, _ = online_order(client)
    payment = attempt(client, order, 'provider').json()['data']
    apply_verified_result(client.app.state.sessions, payment['id'], 'pending', 'guard-pending', uid, 'synthetic')
    evidence = ProviderEvidence(payment['provider'], payment['transaction_reference'], 'transaction-guard', int(payment['amount']), 'VND')
    apply_provider_result(client.app.state.sessions, payment['id'], 'succeeded', 'guard-event', evidence)
    with client.app.state.sessions() as db: engine = db.get_bind()
    with engine.begin() as connection:
        config = Config('alembic.ini'); config.attributes['connection'] = connection
        with pytest.raises(RuntimeError, match='provider events have no local actor'):
            command.downgrade(config, '20261210_0011')
    with client.app.state.sessions() as db:
        assert db.scalar(select(PaymentEventRecord).where(PaymentEventRecord.event_key == 'guard-event')).actor_id is None
