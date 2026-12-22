"""Shared test helpers for commerce/admin/email module test suites."""

from __future__ import annotations

import os
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.core.config import Settings
from backend.db.models import ProductRecord, ProductVariantRecord
from backend.db.seed_auth import seed_auth_users
from backend.main import create_app
from backend.services.email_service import EmailService


def make_commerce_client(*, payos_checksum: str = "test-payos-checksum-key") -> tuple[TestClient, EmailService]:
    settings = Settings(
        database_url=os.environ["DATABASE_URL"],
        enable_mock_tryon=True,
        smtp_host="",
        smtp_user="",
        smtp_password="",
        redis_url="",
        payos_client_id="test-client",
        payos_api_key="test-api-key",
        payos_checksum_key=payos_checksum,
        ecommerce_shipping_fee_vnd=30000,
    )
    email_svc = EmailService(settings, capture_outbox=True)
    app = create_app(settings=settings, email_service=email_svc)
    with app.state.sessions() as db:
        seed_auth_users(db)
    return TestClient(app), email_svc


def login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    payload = res.json()
    token = (payload.get("data") or payload)["access_token"]
    return {"Authorization": f"Bearer {token}"}


def seed_product(
    app,
    *,
    name: str = "Áo Thun Test",
    category: str = "t_shirt",
    price: int = 350000,
    stock: int = 20,
) -> tuple[str, str]:
    pid, vid = f"prod-test-{uuid4().hex[:6]}", str(uuid4())
    with app.state.sessions.begin() as db:
        db.add(
            ProductRecord(
                id=pid,
                name=name,
                brand="VFit",
                category=category,
                gender="unisex",
                price=price,
                material="Cotton",
                stretch_factor=0.1,
                size_chart={"M": {"bust": 94}},
                available_sizes=["M"],
                colors=[{"name": "Đen", "hex": "#111111"}],
                image_url="/assets/test.png",
                fitting_mode="3d",
                is_active=True,
            )
        )
        db.add(
            ProductVariantRecord(
                id=vid,
                product_id=pid,
                sku=f"SKU-{uuid4().hex[:8].upper()}",
                size="M",
                color="Đen",
                stock_quantity=stock,
                is_active=True,
            )
        )
    return pid, vid


def create_address(client: TestClient, headers: dict[str, str]) -> str:
    res = client.post(
        "/api/v1/addresses",
        headers=headers,
        json={
            "recipient_name": "Nguyễn Văn Test",
            "phone": "0901234567",
            "province": "TP. Hồ Chí Minh",
            "district": "Quận 1",
            "ward": "Bến Nghé",
            "address_detail": "123 Lê Lợi",
            "is_default": True,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["data"]["id"]


def place_cod_order(
    client: TestClient,
    headers: dict[str, str],
    variant_id: str,
    address_id: str,
    *,
    qty: int = 1,
    key: str | None = None,
) -> dict:
    assert client.post("/api/v1/cart/items", headers=headers, json={"variant_id": variant_id, "quantity": qty}).status_code == 200
    prev = client.post("/api/v1/checkout/preview", headers=headers, json={"address_id": address_id})
    assert prev.status_code == 200, prev.text
    snap = prev.json()["data"]["cart_snapshot"]
    idem = key or f"ord-{uuid4().hex[:8]}"
    res = client.post(
        "/api/v1/orders",
        headers={**headers, "Idempotency-Key": idem},
        json={"address_id": address_id, "cart_snapshot": snap, "payment_method": "cod"},
    )
    assert res.status_code == 201, res.text
    return res.json()["data"]


def deliver_order(client: TestClient, admin_hdrs: dict[str, str], order_id: str) -> None:
    for next_st in ("confirmed", "packing", "shipping", "delivered"):
        res = client.patch(
            f"/api/v1/admin/orders/{order_id}/status",
            headers=admin_hdrs,
            json={"status": next_st, "note": f"Step {next_st}"},
        )
        assert res.status_code == 200, res.text
