"""TC-MONEY-3.2A: exact money from catalog through order."""
from backend.db.models import ProductRecord, ProductVariantRecord, UserRecord
from tests.integration.test_orders import postgres_app, shop, prepare, submit  # noqa: F401


def test_catalog_to_order_bigint_tc_money32a_01(shop):
    """TC-MONEY32A-01: values beyond JS safe integer survive DB and all API responses."""
    client, uid = shop
    amount = 9_007_199_254_740_993
    with client.app.state.sessions.begin() as db:
        product = db.get(ProductRecord, 'coolmate-compact-tee')
        original = product.price
        product.price = amount
    try:
        variant, address = prepare(client, 2)
        product_response = client.get('/api/v1/products/coolmate-compact-tee').json()['data']
        variant_response = client.get(f'/api/v1/variants/{variant}').json()['data']
        cart = client.get('/api/v1/cart').json()['data']
        preview = client.post('/api/v1/checkout/preview', json={'address_id': address}).json()['data']
        order = submit(client, address).json()['data']
        assert product_response['price'] == variant_response['price'] == cart['items'][0]['unit_price'] == preview['items'][0]['unit_price'] == order['items'][0]['unit_price'] == str(amount)
        assert order['subtotal'] == str(amount)
        order_id = order['id']
        my_orders = client.get('/api/v1/orders').json()['data']['items']
        detail = client.get(f'/api/v1/orders/{order_id}').json()['data']
        assert next(row for row in my_orders if row['id'] == order_id)['items'][0]['unit_price'] == str(amount)
        assert detail['items'][0]['unit_price'] == str(amount)
        with client.app.state.sessions.begin() as db:
            db.get(UserRecord, uid).role = 'admin'
        admin_order = client.get(f'/api/v1/admin/orders/{order_id}').json()['data']
        assert admin_order['items'][0]['unit_price'] == str(amount)
        for view in (preview, order, detail, admin_order):
            assert all(isinstance(view[field], str) for field in ('subtotal', 'shipping_fee', 'discount_amount', 'total_amount'))
        with client.app.state.sessions() as db:
            assert db.get(ProductRecord, 'coolmate-compact-tee').price == amount
            assert db.get(ProductVariantRecord, variant).stock_quantity == 1
    finally:
        with client.app.state.sessions.begin() as db:
            db.get(ProductRecord, 'coolmate-compact-tee').price = original


def test_admin_bigint_and_cart_overflow_tc_money32a_05(shop):
    """TC-MONEY32A-05: admin string price stays exact and overflowing cart is rejected atomically."""
    client, uid = shop
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = 'admin'
    payload = {'sku': 'BIG-PRICE-' + uid.upper(), 'size': 'M', 'color': uid,
               'price_override': '9223372036854775807', 'is_active': True}
    response = client.post('/api/v1/admin/products/coolmate-compact-tee/variants', json=payload)
    assert response.status_code == 201
    assert response.json()['data']['price'] == '9223372036854775807'
    identifier = response.json()['data']['id']
    assert client.post(f'/api/v1/admin/variants/{identifier}/inventory', json={'quantity': 2, 'reason': 'test'}).status_code == 200
    assert client.post('/api/v1/cart/items', json={'variant_id': identifier, 'quantity': 2}).status_code == 409
    assert client.get('/api/v1/cart').json()['data']['items'] == []
