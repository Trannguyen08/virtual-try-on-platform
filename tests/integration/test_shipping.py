"""Manual shipment lifecycle, access and compatibility with order/COD."""
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
import pytest
from sqlalchemy import select
from backend.db.models import OrderRecord, ProductVariantRecord, InventoryMovementRecord, ShipmentRecord

from backend.db.models import UserRecord
from tests.integration.test_orders import postgres_app, shop, prepare, submit  # noqa: F401
from tests.phase0_helpers import authenticate


def test_manual_shipment_access_and_delivery_tc_ship_01(shop):
    """TC-SHIP-01: ownership, permissions, transitions and delivered COD are independent."""
    client, owner = shop
    _, address = prepare(client)
    order = submit(client, address).json()['data']
    order_id = order['id']
    path = f'/api/v1/admin/orders/{order_id}/shipment'
    body = {'carrier': 'Test carrier', 'tracking_number': uuid4().hex, 'shipping_fee': '12000'}
    assert client.get(f'/api/v1/orders/{order_id}/shipment').json()['data'] is None
    assert client.post(path, json=body).status_code == 403
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, owner).role = 'admin'
    authenticate(client, owner)
    assert client.post(path, json=body).status_code == 409
    assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':'confirmed'}).status_code == 200
    created = client.post(path, json=body)
    assert created.status_code == 201, created.text
    shipment = created.json()['data']
    assert shipment['status'] == 'created' and shipment['shipping_fee'] == '12000'
    assert client.post(path, json=body).status_code == 409
    event_path = f"/api/v1/admin/shipments/{shipment['id']}/events"
    assert client.post(event_path, json={'status':'delivered'}).status_code == 409
    assert client.post(event_path, json={'status':'in_transit'}).status_code == 200
    assert client.post(event_path, json={'status':'delivery_failed', 'note':'retry'}).status_code == 200
    assert client.post(event_path, json={'status':'in_transit'}).status_code == 200
    for state in ['packing', 'shipping']:
        assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':state}).status_code == 200
    assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':'delivered'}).status_code == 409
    assert client.post(event_path, json={'status':'delivered'}).status_code == 200
    current = client.get(f'/api/v1/orders/{order_id}').json()['data']
    assert current['payment_status'] == 'unpaid' and current['order_status'] == 'shipping'
    assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':'delivered'}).status_code == 200
    assert client.get(f'/api/v1/orders/{order_id}/shipment').json()['data']['status'] == 'delivered'
    recon = f"/api/v1/admin/shipments/{shipment['id']}/cod-reconciliation"
    recon_body = {'reference': uuid4().hex, 'amount': current['total_amount']}
    assert client.post(recon, json=recon_body).status_code == 409
    assert client.post(f"/api/v1/admin/payments/{current['payment_id']}/confirm-cod", json={'reason':'test'}).status_code == 200
    assert client.post(recon, json={**recon_body, 'amount':'1'}).status_code == 409
    first = client.post(recon, json=recon_body)
    assert first.status_code == 200, first.text
    assert client.post(recon, json=recon_body).json()['data']['id'] == first.json()['data']['id']
    assert client.post(recon, json={**recon_body, 'reference':'different'}).status_code == 409
    assert client.post(event_path, json={'status':'returning'}).status_code == 200
    assert client.post(event_path, json={'status':'returned'}).status_code == 200
    assert client.get(f'/api/v1/orders/{order_id}').json()['data']['payment_status'] == 'paid'
    authenticate(client, 'u' + uuid4().hex)
    assert client.get(f'/api/v1/orders/{order_id}/shipment').status_code == 404
    assert client.post(event_path, json={'status':'returning'}).status_code == 403
    assert client.post(recon, json=recon_body).status_code == 403


def test_return_and_cancel_guard_tc_ship_02(shop):
    """TC-SHIP-02: active shipment blocks stock restoration until returned."""
    client, owner = shop
    _, address = prepare(client)
    order_id = submit(client, address).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, owner).role = 'admin'
    authenticate(client, owner)
    assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':'confirmed'}).status_code == 200
    response = client.post(f'/api/v1/admin/orders/{order_id}/shipment', json={
        'carrier':'Test carrier', 'tracking_number':uuid4().hex, 'shipping_fee':'0'})
    shipment_id = response.json()['data']['id']
    cancel = f'/api/v1/admin/orders/{order_id}/status'
    assert client.patch(cancel, json={'status':'cancelled'}).status_code == 409
    assert client.patch(cancel, json={'status':'packing'}).status_code == 200
    assert client.patch(cancel, json={'status':'shipping'}).status_code == 200
    event = f'/api/v1/admin/shipments/{shipment_id}/events'
    for status in ['in_transit', 'delivery_failed', 'returning', 'returned']:
        assert client.post(event, json={'status':status}).status_code == 200
    assert client.patch(cancel, json={'status':'cancelled'}).status_code == 200


def test_concurrent_create_tc_ship_03(postgres_app):
    """TC-SHIP-03: concurrent manual creation cannot create two shipments for one order."""
    if postgres_app is None:
        import pytest
        pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    owner = authenticate(client, 'u' + uuid4().hex)
    _, address = prepare(client)
    order_id = submit(client, address, key=uuid4().hex).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, owner).role = 'admin'
    authenticate(client, owner)
    assert client.patch(f'/api/v1/admin/orders/{order_id}/status', json={'status':'confirmed'}).status_code == 200
    token = client.headers['Authorization']
    path = f'/api/v1/admin/orders/{order_id}/shipment'
    def create(_):
        return client.post(path, headers={'Authorization':token}, json={'carrier':'Test',
            'tracking_number':uuid4().hex, 'shipping_fee':'0'}).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(create, range(2))) == [201, 409]


def test_void_before_dispatch_tc_ship_04(shop):
    """TC-SHIP-04: an uncollected shipment can be voided before order cancellation."""
    client, owner = shop
    _, address = prepare(client)
    order_id = submit(client, address).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, owner).role = 'admin'
    authenticate(client, owner)
    url = f'/api/v1/admin/orders/{order_id}/status'
    assert client.patch(url, json={'status':'confirmed'}).status_code == 200
    created = client.post(f'/api/v1/admin/orders/{order_id}/shipment', json={
        'carrier':'Manual', 'tracking_number':uuid4().hex, 'shipping_fee':'0'})
    event = f"/api/v1/admin/shipments/{created.json()['data']['id']}/events"
    assert client.post(event, json={'status':'voided'}).status_code == 200
    assert client.patch(url, json={'status':'cancelled'}).status_code == 200


def shipment_for_test(client, owner):
    variant, address = prepare(client, 3)
    order_id = submit(client, address).json()['data']['id']
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, owner).role = 'admin'
    authenticate(client, owner)
    url = f'/api/v1/admin/orders/{order_id}/status'
    assert client.patch(url, json={'status':'confirmed'}).status_code == 200
    shipment = client.post(f'/api/v1/admin/orders/{order_id}/shipment', json={
        'carrier':'Manual', 'tracking_number':uuid4().hex, 'shipping_fee':'0'}).json()['data']
    return variant, order_id, url, f"/api/v1/admin/shipments/{shipment['id']}/events", shipment['id']


@pytest.mark.parametrize('status', ['voided', 'returning', 'returned'])
def test_dispatch_rejects_closed_shipment_tc_critical_01(shop, status):
    """TC-CRITICAL-01: a closed/returning shipment cannot strand the order in shipping."""
    client, owner = shop
    variant, oid, url, event, _ = shipment_for_test(client, owner)
    sequence = ['voided'] if status == 'voided' else ['in_transit', 'returning'] + (['returned'] if status == 'returned' else [])
    for target in sequence:
        assert client.post(event, json={'status':target}).status_code == 200
    assert client.patch(url, json={'status':'packing'}).status_code == 200
    assert client.patch(url, json={'status':'shipping'}).status_code == 409
    if status == 'returning':
        assert client.post(event, json={'status':'returned'}).status_code == 200
    assert client.patch(url, json={'status':'cancelled'}).status_code == 200
    assert client.patch(url, json={'status':'cancelled'}).status_code == 409
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
        assert sorted(m.quantity for m in db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant))) == [-1, 1]


def test_recover_legacy_voided_shipping_tc_critical_02(shop):
    """TC-CRITICAL-02: existing invalid shipping/voided rows can be cancelled once."""
    client, owner = shop
    variant, oid, url, event, _ = shipment_for_test(client, owner)
    assert client.post(event, json={'status':'voided'}).status_code == 200
    with client.app.state.sessions.begin() as db:
        db.get(OrderRecord, oid).order_status = 'shipping'  # Row produced by the previous version.
    assert client.patch(url, json={'status':'cancelled'}).status_code == 200
    assert client.patch(url, json={'status':'cancelled'}).status_code == 409
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3


def test_void_dispatch_race_tc_critical_03(postgres_app):
    """TC-CRITICAL-03: void and dispatch serialize, with an exit for either winner."""
    if postgres_app is None:
        pytest.skip('Requires isolated PostgreSQL')
    client = postgres_app
    owner = authenticate(client, 'u'+uuid4().hex)
    variant, oid, url, event, sid = shipment_for_test(client, owner)
    assert client.patch(url, json={'status':'packing'}).status_code == 200
    from threading import Barrier
    barrier = Barrier(2)
    def mutate(which):
        barrier.wait(timeout=10)
        return (client.patch(url, json={'status':'shipping'}) if which == 'dispatch'
                else client.post(event, json={'status':'voided'})).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(mutate, ['dispatch', 'void'])) == [200, 409]
    with client.app.state.sessions() as db:
        state = db.get(ShipmentRecord, sid).status
        assert not (db.get(OrderRecord, oid).order_status == 'shipping' and state == 'voided')
    if state != 'voided':
        for target in ['in_transit', 'returning', 'returned']:
            assert client.post(event, json={'status':target}).status_code == 200
    assert client.patch(url, json={'status':'cancelled'}).status_code == 200
    with client.app.state.sessions() as db:
        assert db.get(ProductVariantRecord, variant).stock_quantity == 3
