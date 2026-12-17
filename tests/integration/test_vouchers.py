"""Voucher checkout, limits and PostgreSQL concurrency."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from backend.core.security import utc_now
from backend.db.models import VoucherRecord, VoucherRedemptionRecord
from tests.integration.test_orders import postgres_app, shop, prepare  # noqa: F401
from tests.phase0_helpers import authenticate


def add_voucher(client, **options):
    now = utc_now()
    values = dict(id=str(uuid4()), code="TEST" + uuid4().hex.upper(), kind="percent", value=25,
                  minimum_subtotal=0, maximum_discount=1000, starts_at=now - timedelta(minutes=1),
                  ends_at=now + timedelta(hours=1), usage_limit=1, usage_count=0, is_active=True)
    values.update(options)
    with client.app.state.sessions.begin() as db:
        db.add(VoucherRecord(**values))
    return values


def test_voucher_checkout_and_replay_tc_voucher_01(shop):
    """TC-VOUCHER-01: server computes capped integer VND and redemption is idempotent."""
    client, uid = shop
    variant, address = prepare(client)
    voucher = add_voucher(client)
    payload = {"address_id": address, "voucher_code": voucher['code'].lower()}
    response = client.post('/api/v1/checkout/preview', json=payload)
    assert response.status_code == 200, response.text
    preview = response.json()['data']
    assert int(preview['discount_amount']) == min(int(preview['subtotal']) * 25 // 100, 1000)
    payload['cart_snapshot'] = preview['cart_snapshot']
    first = client.post('/api/v1/orders', headers={'Idempotency-Key': 'voucher-test'}, json=payload)
    assert first.status_code == 201, first.text
    assert first.json()['data']['discount_amount'] == preview['discount_amount']
    assert first.json()['data']['promotion_snapshot']['code'] == voucher['code']
    retry = client.post('/api/v1/orders', headers={'Idempotency-Key': 'voucher-test'}, json=payload)
    assert retry.status_code == 201 and retry.json()['data']['id'] == first.json()['data']['id']
    with client.app.state.sessions() as db:
        assert db.get(VoucherRecord, voucher['id']).usage_count == 1
        assert len(list(db.scalars(select(VoucherRedemptionRecord).where(VoucherRedemptionRecord.user_id == uid)))) == 1


@pytest.mark.parametrize('mode', ['expired', 'minimum', 'fixed'])
def test_voucher_rules_tc_voucher_02(shop, mode):
    """TC-VOUCHER-02: expiration, minimum order and fixed discount are server enforced."""
    client, _ = shop
    _, address = prepare(client)
    now = utc_now()
    opts = {'ends_at': now - timedelta(seconds=1), 'starts_at': now - timedelta(hours=2)} if mode == 'expired' else {}
    if mode == 'minimum': opts['minimum_subtotal'] = 9_000_000
    if mode == 'fixed': opts.update(kind='fixed', value=300, maximum_discount=None)
    voucher = add_voucher(client, **opts)
    response = client.post('/api/v1/checkout/preview', json={'address_id': address, 'voucher_code': voucher['code']})
    if mode == 'fixed':
        assert response.status_code == 200 and response.json()['data']['discount_amount'] == '300'
    else:
        assert response.status_code == 409


def test_voucher_last_use_race_tc_voucher_03(postgres_app):
    """TC-VOUCHER-03: two customers cannot redeem the last use concurrently."""
    if postgres_app is None:
        pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    authenticate(client, 'v' + uuid4().hex[:20])
    variant, first_address = prepare(client, 2)
    first_token = client.headers['Authorization']
    voucher = add_voucher(client)
    first = {'address_id': first_address, 'voucher_code': voucher['code']}
    first['cart_snapshot'] = client.post('/api/v1/checkout/preview', json=first).json()['data']['cart_snapshot']
    authenticate(client, 'v' + uuid4().hex[:20])
    second_token = client.headers['Authorization']
    second_address = client.post('/api/v1/addresses', json={'recipient_name':'Test','phone':'0912345678',
        'province':'Test','district':'Test','ward':'Test','address_detail':'Test'}).json()['data']['id']
    assert client.post('/api/v1/cart/items', json={'variant_id': variant, 'quantity': 1}).status_code == 200
    second = {'address_id': second_address, 'voucher_code': voucher['code']}
    second['cart_snapshot'] = client.post('/api/v1/checkout/preview', json=second).json()['data']['cart_snapshot']
    def submit(args):
        token, body = args
        return client.post('/api/v1/orders', headers={'Authorization':token, 'Idempotency-Key':'race-voucher'}, json=body)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(submit, [(first_token, first), (second_token, second)]))
    assert sorted(r.status_code for r in results) == [201, 409]
    with client.app.state.sessions() as db:
        assert db.get(VoucherRecord, voucher['id']).usage_count == 1
        assert len(list(db.scalars(select(VoucherRedemptionRecord).where(VoucherRedemptionRecord.voucher_id == voucher['id'])))) == 1
