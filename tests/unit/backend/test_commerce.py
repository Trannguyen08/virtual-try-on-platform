"""TC-COM-01: variant, stock and RBAC acceptance for Phase 1 checkpoint."""
from backend.db.models import UserRecord


def test_variant_inventory_rbac_tc_com_01(client):
    """Test Case ID: TC-COM-01. Server price inheritance, conflicts, auth, stock safety and audit commit together."""
    path = "/api/v1/admin/products/coolmate-compact-tee/variants"
    payload = {"sku": "TEST-SKU", "size": "M", "color": "Test"}
    assert client.post(path, json=payload).status_code == 403
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
    created = client.post(path, json=payload)
    assert created.status_code == 201, created.text
    item = created.json()["data"]
    assert item["price"] == "199000"
    assert item["stock_quantity"] == 0 and item["available"] is False
    assert client.post(path, json=payload).status_code == 409
    assert client.post(path, json={**payload, "sku": "OTHER", "stock_quantity": 20}).status_code == 422
    stock = f"/api/v1/admin/variants/{item['id']}/inventory"
    assert client.post(stock, json={"quantity": 2, "reason": "Received"}).json()["data"]["stock_quantity"] == 2
    assert client.post(stock, json={"quantity": -3, "reason": "Too many"}).status_code == 409
    assert client.get(f"/api/v1/variants/{item['id']}").json()["data"]["available"] is True
    history = client.get(f"/api/v1/admin/variants/{item['id']}/inventory-history").json()["data"]
    assert len(history) == 1 and history[0]["quantity"] == 2
    assert client.put(f"/api/v1/admin/variants/{item['id']}", json={**payload, "is_active": False}).status_code == 200
    assert client.get(f"/api/v1/variants/{item['id']}").status_code == 404
    client.headers.clear()
    assert client.post(stock, json={"quantity": 1, "reason": "Anonymous"}).status_code == 401


def test_legacy_backfill_tc_com_02(tmp_path):
    """Test Case ID: TC-COM-02. Migration preserves product rows and creates only zero-stock SKU options; ORM check and safe rollback."""
    from alembic import command
    from alembic.config import Config
    from backend.db.session import make_engine, make_session_factory
    from backend.db.seed_products import seed_products
    from sqlalchemy import text
    engine = make_engine(f"sqlite:///{tmp_path / 'commerce.db'}")
    with engine.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        command.upgrade(config, "20261210_0005")
    with make_session_factory(engine)() as db:
        seed_products(db)
    with engine.begin() as connection:
        before = connection.execute(text("select * from products order by id")).all()
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
        command.check(config)
        assert connection.execute(text("select * from products order by id")).all() == before
        assert connection.execute(text("select count(*) from product_variants")).scalar() > 21
        assert connection.execute(text("select sum(stock_quantity) from product_variants")).scalar() == 0
        command.downgrade(config, "20261210_0005")
        assert connection.execute(text("select * from products order by id")).all() == before
    engine.dispose()
