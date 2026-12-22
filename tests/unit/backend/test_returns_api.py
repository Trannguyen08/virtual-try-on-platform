"""Integration tests for backend/api/returns.py (TC-RET-01..02)."""

from __future__ import annotations

from sqlalchemy import select

from backend.db.models import PaymentRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    deliver_order,
    login_headers,
    make_commerce_client,
    place_cod_order,
    seed_product,
)


def test_returns_policy_tracking_cancel_and_full_refund_flow_tc_ret_01(isolated_main_database) -> None:
    """TC-RET-01: Return policy, list, tracking update, customer cancel, approve, receive, inspect & refund."""
    client, _ = make_commerce_client()
    with client:
        _, vid = seed_product(client.app)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        order = place_cod_order(client, user_hdrs, vid, addr_id, qty=2)
        oid = order["id"]
        item_id = order["items"][0]["id"]
        deliver_order(client, admin_hdrs, oid)

        with client.app.state.sessions() as db:
            pay_id = db.scalar(select(PaymentRecord.id).where(PaymentRecord.order_id == oid))
        assert client.post(f"/api/v1/admin/payments/{pay_id}/confirm-cod", headers=admin_hdrs, json={"reason": "collected"}).status_code == 200

        assert client.get("/api/v1/orders/missing/return-policy", headers=user_hdrs).status_code == 404
        pol = client.get(f"/api/v1/orders/{oid}/return-policy", headers=user_hdrs)
        assert pol.status_code == 200 and pol.json()["data"]["eligible"] is True

        assert client.get("/api/v1/orders/missing/returns", headers=user_hdrs).status_code == 404
        assert client.get(f"/api/v1/orders/{oid}/returns", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/admin/orders/missing/returns", headers=admin_hdrs).status_code == 404

        r1 = client.post(
            f"/api/v1/orders/{oid}/returns",
            headers={**user_hdrs, "Idempotency-Key": "ret-cancel-1"},
            json={"reason": "Đổi ý", "items": [{"order_item_id": item_id, "quantity": 1}]},
        )
        assert r1.status_code == 201
        ret1_id = r1.json()["data"]["id"]
        assert client.patch("/api/v1/returns/missing/tracking", headers=user_hdrs, json={"carrier": "GHTK", "tracking_number": "TK1"}).status_code == 404
        assert client.patch(f"/api/v1/returns/{ret1_id}/tracking", headers=user_hdrs, json={"carrier": "GHTK", "tracking_number": "TK1"}).status_code == 200
        assert client.post(f"/api/v1/returns/{ret1_id}/cancel", headers=user_hdrs, json={"reason": "Giữ lại dùng"}).status_code == 200
        assert client.patch(f"/api/v1/returns/{ret1_id}/tracking", headers=user_hdrs, json={"carrier": "GHTK", "tracking_number": "TK2"}).status_code == 409

        r2 = client.post(
            f"/api/v1/orders/{oid}/returns",
            headers={**user_hdrs, "Idempotency-Key": "ret-full-2"},
            json={"reason": "Lỗi đường may", "items": [{"order_item_id": item_id, "quantity": 1}]},
        )
        assert r2.status_code == 201
        ret2 = r2.json()["data"]
        ret2_id, ret2_item_id = ret2["id"], ret2["items"][0]["id"]

        admin_list = client.get("/api/v1/admin/returns", headers=admin_hdrs)
        assert admin_list.status_code == 200 and any(r["id"] == ret2_id for r in admin_list.json()["data"])
        assert client.get(f"/api/v1/admin/orders/{oid}/returns", headers=admin_hdrs).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{ret2_id}/decision", headers=admin_hdrs, json={"decision": "approved", "reason": "ok"}).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{ret2_id}/receive", headers=admin_hdrs, json={"restock": False}).status_code == 200
        assert client.post(
            f"/api/v1/admin/returns/{ret2_id}/items/{ret2_item_id}/inspection",
            headers=admin_hdrs,
            json={"sellable": 1, "damaged": 0, "rejected": 0, "note": "Hàng nguyên vẹn"},
        ).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{ret2_id}/refund", headers=admin_hdrs).status_code == 200
