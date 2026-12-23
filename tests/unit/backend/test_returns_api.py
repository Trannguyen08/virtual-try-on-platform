"""Integration tests for backend/api/returns.py (TC-RET-01..02)."""

from __future__ import annotations

from io import BytesIO

from PIL import Image
from sqlalchemy import select

from backend.db.models import OrderRecord, PaymentRecord, ReturnRequestRecord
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


def _make_png_bytes(width: int = 80, height: int = 80) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (width, height), color=(34, 139, 34)).save(buf, format="PNG")
    return buf.getvalue()


def test_returns_evidence_bank_qr_mark_refunded_confirm_and_revenue_exclusion_tc_ret_02(isolated_main_database) -> None:
    """TC-RET-02: Evidence image upload, bank/QR info, mark-refunded email, customer confirm (token & in-app) -> order 'returned' excluded from revenue."""
    client, _ = make_commerce_client()
    with client:
        _, vid = seed_product(client.app, name="Áo Khoác Đổi Trả", price=400000, stock=10)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        # 1. Evidence image upload validation & retrieval
        assert client.post("/api/v1/returns/evidence-image", headers=user_hdrs, files={"file": ("e.png", b"", "image/png")}).status_code == 400
        assert client.post("/api/v1/returns/evidence-image", headers=user_hdrs, files={"file": ("b.png", b"not-an-image", "image/png")}).status_code == 400
        assert client.get("/api/v1/returns/evidence-images/../../etc/passwd").status_code == 404
        assert client.get("/api/v1/returns/evidence-images/00000000000000000000000000000000.png").status_code == 404

        up = client.post(
            "/api/v1/returns/evidence-image",
            headers=user_hdrs,
            files={"file": ("defect.png", _make_png_bytes(1600, 1000), "image/png")},
        )
        assert up.status_code == 201, up.text
        img_url = up.json()["data"]["image_url"]
        assert client.get(img_url).status_code == 200

        # 2. Place, deliver & collect COD for 2 orders (order1 -> confirm via email token; order2 -> confirm in-app)
        order1 = place_cod_order(client, user_hdrs, vid, addr_id, qty=1)
        order2 = place_cod_order(client, user_hdrs, vid, addr_id, qty=1)
        for o in (order1, order2):
            deliver_order(client, admin_hdrs, o["id"])
            with client.app.state.sessions() as db:
                pid = db.scalar(select(PaymentRecord.id).where(PaymentRecord.order_id == o["id"]))
            assert client.post(f"/api/v1/admin/payments/{pid}/confirm-cod", headers=admin_hdrs, json={"reason": "paid"}).status_code == 200

        # Before returns complete: revenue includes both orders (2 * 430,000 = 860,000)
        cf_before = client.get("/api/v1/admin/warehouse/cashflow?period=week", headers=admin_hdrs).json()["data"]
        assert cf_before["revenue_inflow"] == "860000"

        # 3. Customer submits return #1 with evidence image + bank/QR info
        r1 = client.post(
            f"/api/v1/orders/{order1['id']}/returns",
            headers={**user_hdrs, "Idempotency-Key": "ret-ev-1"},
            json={
                "reason": "Áo bị rách vai",
                "items": [{"order_item_id": order1["items"][0]["id"], "quantity": 1}],
                "evidence_images": [img_url],
                "refund_bank_name": "Vietcombank",
                "refund_account_number": "1029384756",
                "refund_account_holder": "TRAN CHI NGUYEN",
                "refund_qr_image": img_url,
            },
        )
        assert r1.status_code == 201, r1.text
        ret1 = r1.json()["data"]
        assert ret1["order_number"] == order1["order_number"]
        assert ret1["evidence_images"] == [img_url]
        assert ret1["refund_bank_name"] == "Vietcombank"

        # Admin approves -> receives -> inspects -> marks refunded (triggers email)
        assert client.post(f"/api/v1/admin/returns/{ret1['id']}/decision", headers=admin_hdrs, json={"decision": "approved", "reason": "ok"}).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{ret1['id']}/receive", headers=admin_hdrs, json={"restock": False}).status_code == 200
        assert client.post(
            f"/api/v1/admin/returns/{ret1['id']}/items/{ret1['items'][0]['id']}/inspection",
            headers=admin_hdrs,
            json={"sellable": 0, "damaged": 1, "rejected": 0, "note": "Hàng lỗi đúng ảnh"},
        ).status_code == 200
        mk1 = client.post(f"/api/v1/admin/returns/{ret1['id']}/mark-refunded", headers=admin_hdrs)
        assert mk1.status_code == 200 and mk1.json()["data"]["status"] == "refunded"
        # Idempotent re-call
        assert client.post(f"/api/v1/admin/returns/{ret1['id']}/mark-refunded", headers=admin_hdrs).status_code == 200

        with client.app.state.sessions() as db:
            token1 = db.scalar(select(ReturnRequestRecord.refund_confirm_token).where(ReturnRequestRecord.id == ret1["id"]))
        assert token1

        # Invalid token -> 404; valid token -> return 'completed' & order 'returned'
        assert client.post("/api/v1/returns/confirm-refund?token=invalid-token-123456").status_code == 404
        conf1 = client.post(f"/api/v1/returns/confirm-refund?token={token1}")
        assert conf1.status_code == 200 and conf1.json()["data"]["status"] == "completed"
        assert client.post(f"/api/v1/returns/confirm-refund?token={token1}").status_code == 200  # idempotent

        with client.app.state.sessions() as db:
            o1_db = db.get(OrderRecord, order1["id"])
            assert o1_db.order_status == "returned"

        # 4. Return #2 confirmed via in-app button
        r2 = client.post(
            f"/api/v1/orders/{order2['id']}/returns",
            headers={**user_hdrs, "Idempotency-Key": "ret-ev-2"},
            json={"reason": "Không vừa", "items": [{"order_item_id": order2["items"][0]["id"], "quantity": 1}]},
        ).json()["data"]
        assert client.post(f"/api/v1/admin/returns/{r2['id']}/decision", headers=admin_hdrs, json={"decision": "approved", "reason": "ok"}).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{r2['id']}/receive", headers=admin_hdrs, json={"restock": False}).status_code == 200
        assert client.post(f"/api/v1/admin/returns/{r2['id']}/mark-refunded", headers=admin_hdrs).status_code == 200
        conf2 = client.post(f"/api/v1/returns/{r2['id']}/confirm-refund", headers=user_hdrs)
        assert conf2.status_code == 200 and conf2.json()["data"]["status"] == "completed"

        # Both orders are now 'returned' -> BOTH Cashflow & Dashboard revenue MUST be 0 (excluded cleanly!)
        cf_after = client.get("/api/v1/admin/warehouse/cashflow?period=week", headers=admin_hdrs).json()["data"]
        assert cf_after["revenue_inflow"] == "0"
        dash_after = client.get("/api/v1/admin/analytics?period=week", headers=admin_hdrs).json()["data"]
        assert dash_after["commerce"]["paid_revenue"] == "0"
        assert dash_after["commerce"]["period_revenue"] == "0"
        assert dash_after["commerce"]["orders_by_status"]["returned"] == 2
