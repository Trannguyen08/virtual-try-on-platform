"""TC-SHOP: real API/DB integration. Optional disposable PostgreSQL schema per test."""
import os
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from backend.core.config import Settings
from backend.db.models import ProductVariantRecord, ProductRecord
from backend.db.session import make_engine
from backend.main import create_app
from tests.phase0_helpers import authenticate, migrate


@pytest.fixture(scope="module")
def pg_shop():
    url = os.getenv("SHOPPING_TEST_DATABASE_URL")
    if not url:
        yield None
        return
    parsed = make_url(url)
    assert parsed.database.startswith("phase2_"), "Disposable database required"
    engine = make_engine(url)
    schema = "shop_" + uuid4().hex
    with engine.begin() as db:
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    scoped = parsed.update_query_dict({"options": f"-csearch_path={schema}"}).render_as_string(hide_password=False)
    try:
        migrate(scoped)
        with TestClient(create_app(Settings(database_url=scoped, redis_url=""))) as other:
            authenticate(other)
            yield other
    finally:
        with engine.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


@pytest.fixture
def shop(client, pg_shop):
    if pg_shop is None:
        yield client
        return
    from backend.db.models import CartRecord, CartItemRecord, UserAddressRecord
    from sqlalchemy import delete, update
    with pg_shop.app.state.sessions.begin() as db:
        db.execute(delete(CartItemRecord))
        db.execute(delete(CartRecord))
        db.execute(delete(UserAddressRecord))
        db.execute(delete(ProductVariantRecord))
        db.execute(update(ProductRecord).values(is_active=True))
    authenticate(pg_shop)
    yield pg_shop


@pytest.fixture
def variant(shop):
    identifier = str(uuid4())
    with shop.app.state.sessions.begin() as db:
        db.add(ProductVariantRecord(id=identifier, product_id="coolmate-compact-tee", sku=identifier, size="M", color="Test", stock_quantity=5))
    return identifier


def address():
    return dict(recipient_name="Synthetic Test", phone="0912345678", province="Test", district="Test", ward="Test", address_detail="Test address")


def test_cart_crud_prices_tc_shop_01(shop, variant):
    """Test Case ID: TC-SHOP-01. Cart CRUD, duplicate merge, live pricing and warnings without stock reservation."""
    assert shop.get("/api/v1/cart").json()["data"]["items"] == []
    first = shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=1)).json()["data"]
    item = first["items"][0]
    assert first["total"] == "199000"
    merged = shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=2)).json()["data"]
    assert len(merged["items"]) == 1 and merged["items"][0]["quantity"] == 3
    assert merged["total"] == "597000"
    assert shop.patch(f"/api/v1/cart/items/{item['id']}", json={"quantity": 2}).status_code == 200
    with shop.app.state.sessions.begin() as db:
        row = db.get(ProductVariantRecord, variant)
        assert row.stock_quantity == 5
        row.price_override = 250000
        row.stock_quantity = 1
    changed = shop.get("/api/v1/cart").json()["data"]
    assert changed["total"] == "500000"
    assert set(changed["items"][0]["warnings"]) == {"PRICE_CHANGED", "STOCK_CHANGED", "INSUFFICIENT_STOCK"}
    assert shop.delete(f"/api/v1/cart/items/{item['id']}").json()["data"]["items"] == []
    shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=1))
    assert shop.delete("/api/v1/cart/items").json()["data"]["total"] == "0"


@pytest.mark.parametrize("quantity", [0, -1, 1.5, True, "1", 6])
def test_cart_quantity_tc_shop_02(shop, variant, quantity):
    """Test Case ID: TC-SHOP-02. Strict positive integer and current inventory checks."""
    result = shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=quantity))
    assert result.status_code == (409 if quantity == 6 else 422)


@pytest.mark.parametrize("state", ["variant", "product", "stock", "missing"])
def test_cart_unavailable_tc_shop_03(shop, variant, state):
    """Test Case ID: TC-SHOP-03. Disabled product/SKU, absent SKU, zero stock cannot enter cart."""
    with shop.app.state.sessions.begin() as db:
        row = db.get(ProductVariantRecord, variant)
        if state == "variant": row.is_active = False
        if state == "product": db.get(ProductRecord, row.product_id).is_active = False
        if state == "stock": row.stock_quantity = 0
    assert shop.post("/api/v1/cart/items", json=dict(variant_id="missing" if state == "missing" else variant, quantity=1)).status_code == 409


def test_shopping_ownership_tc_shop_04(shop, variant):
    """Test Case ID: TC-SHOP-04. JWT auth and ownership protect all item/address actions; prices/user IDs are rejected."""
    item = shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=1)).json()["data"]["items"][0]["id"]
    identifier = shop.post("/api/v1/addresses", json=address()).json()["data"]["id"]
    assert shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=1, price=1)).status_code == 422
    assert shop.post("/api/v1/addresses", json=dict(address(), user_id="other")).status_code == 422
    authenticate(shop, "other-user")
    assert shop.get("/api/v1/cart").json()["data"]["items"] == []
    assert shop.patch(f"/api/v1/cart/items/{item}", json={"quantity": 1}).status_code == 404
    assert shop.delete(f"/api/v1/cart/items/{item}").status_code == 404
    assert shop.get(f"/api/v1/addresses/{identifier}").status_code == 404
    assert shop.put(f"/api/v1/addresses/{identifier}", json=address()).status_code == 404
    assert shop.delete(f"/api/v1/addresses/{identifier}").status_code == 404
    assert shop.patch(f"/api/v1/addresses/{identifier}/default").status_code == 404
    shop.headers.clear()
    for path in ("/api/v1/cart", "/api/v1/addresses"):
        assert shop.get(path).status_code == 401
    shop.headers["Authorization"] = "Bearer invalid"
    assert shop.get("/api/v1/cart").status_code == 401


def test_address_crud_default_tc_shop_05(shop):
    """Test Case ID: TC-SHOP-05. First default, swap default, PUT and deletion promote oldest remaining address."""
    first = shop.post("/api/v1/addresses", json=address()).json()["data"]
    assert first["is_default"] is True
    second = shop.post("/api/v1/addresses", json=dict(address(), address_detail="Second")).json()["data"]
    assert second["is_default"] is False
    assert shop.patch(f"/api/v1/addresses/{second['id']}/default").json()["data"]["is_default"] is True
    rows = shop.get("/api/v1/addresses").json()["data"]
    assert sum(row["is_default"] for row in rows) == 1
    assert shop.put(f"/api/v1/addresses/{first['id']}", json=dict(address(), recipient_name="Updated")).status_code == 200
    assert shop.get(f"/api/v1/addresses/{first['id']}").json()["data"]["recipient_name"] == "Updated"
    assert shop.delete(f"/api/v1/addresses/{second['id']}").status_code == 200
    assert shop.get(f"/api/v1/addresses/{first['id']}").json()["data"]["is_default"] is True
    assert shop.delete(f"/api/v1/addresses/{second['id']}").status_code == 404


@pytest.mark.parametrize("change", [{"phone": "123"}, {"recipient_name": " "}, {"province": ""}, {"address_detail": ""}, {"is_default": "true"}])
def test_address_validation_tc_shop_06(shop, change):
    """Test Case ID: TC-SHOP-06. Reject malformed address and nonboolean default."""
    assert shop.post("/api/v1/addresses", json={**address(), **change}).status_code == 422


def test_postgres_concurrency_tc_shop_07(shop, variant):
    """Test Case ID: TC-SHOP-07. PostgreSQL user locks serialize duplicate creation and default swaps; SQLite executes sequentially without claiming row-lock coverage."""
    postgres = shop.app.state.settings.database_url.startswith("postgresql")
    def add(_):
        return shop.post("/api/v1/cart/items", json=dict(variant_id=variant, quantity=1))
    if postgres:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(add, range(2)))
    else:
        results = [add(0), add(1)]
    assert all(result.status_code == 200 for result in results)
    cart = shop.get("/api/v1/cart").json()["data"]
    assert len(cart["items"]) == 1 and cart["items"][0]["quantity"] == 2
    def create(_): return shop.post("/api/v1/addresses", json=dict(address(), is_default=True))
    if postgres:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(create, range(2)))
    else:
        results = [create(0), create(1)]
    assert all(result.status_code == 201 for result in results)
    rows = shop.get("/api/v1/addresses").json()["data"]
    assert len(rows) == 2 and sum(row["is_default"] for row in rows) == 1
    def set_default(row): return shop.patch(f"/api/v1/addresses/{row['id']}/default")
    if postgres:
        with ThreadPoolExecutor(2) as pool: results = list(pool.map(set_default, rows))
    else:
        results = [set_default(row) for row in rows]
    assert all(result.status_code == 200 for result in results)
    assert sum(row["is_default"] for row in shop.get("/api/v1/addresses").json()["data"]) == 1


@pytest.mark.parametrize("kind", ["expired", "invalid"])
def test_shopping_token_rejected_tc_shop_08(shop, kind):
    """Test Case ID: TC-SHOP-08. Both private modules reject invalid and expired access tokens."""
    from dataclasses import replace
    from backend.core.security import create_access_token
    token = "invalid"
    if kind == "expired":
        token, _, _ = create_access_token("phase0-user-a", "user", replace(shop.app.state.settings, jwt_access_token_expire_minutes=-1))
    shop.headers["Authorization"] = f"Bearer {token}"
    assert shop.get("/api/v1/cart").status_code == 401
    assert shop.get("/api/v1/addresses").status_code == 401
