"""Integration tests for backend/api/orders.py, backend/services/orders.py & PayOS webhook."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select

from backend.api.payos import _sign_payos_data_dict
from backend.core.security import utc_now
from backend.db.models import OrderRecord, PaymentRecord, ProductRecord, ProductVariantRecord, UserRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    deliver_order,
    login_headers,
    make_commerce_client,
    place_cod_order,
    seed_product,
)


def test_order_lifecycle_status_emails_and_cod_confirm_tc_ord_01(isolated_main_database) -> None:
    """TC-ORD-01: Full COD lifecycle transitions dispatch status & payment emails."""
    client, email_svc = make_commerce_client()
    with client:
        _, v1 = seed_product(client.app)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        order = place_cod_order(client, user_hdrs, v1, addr_id)
        email_svc.outbox.clear()
        deliver_order(client, admin_hdrs, order["id"])

        assert [e.purpose for e in email_svc.outbox] == [
            "order_status_confirmed",
            "order_status_packing",
            "order_status_shipping",
            "order_status_delivered",
        ]

        email_svc.outbox.clear()
        cod_res = client.post(
            f"/api/v1/admin/payments/{order['payment_id']}/confirm-cod",
            headers=admin_hdrs,
            json={"reason": "Shipper đã đối soát"},
        )
        assert cod_res.status_code == 200
        assert any(e.purpose == "payment_succeeded" for e in email_svc.outbox)


def test_orders_edge_cases_idempotency_and_refunds_tc_ord_02(isolated_main_database) -> None:
    """TC-ORD-02: Checkout warnings, idempotency replay/conflict, filters, payments & refund APIs."""
    client, _ = make_commerce_client()
    with client:
        pid, vid = seed_product(client.app, price=300000, stock=5)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        assert client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": "missing"}).status_code == 404
        assert client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).status_code == 409

        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": vid, "quantity": 2}).status_code == 200
        assert client.post("/api/v1/orders", headers={**user_hdrs, "Idempotency-Key": "no-snap"}, json={"address_id": addr_id}).status_code == 422
        assert client.post("/api/v1/orders", headers={**user_hdrs, "Idempotency-Key": "bad-snap"}, json={"address_id": addr_id, "cart_snapshot": "0" * 64}).status_code == 409

        with client.app.state.sessions.begin() as db:
            db.get(ProductRecord, pid).price = 320000
            db.get(ProductVariantRecord, vid).stock_quantity = 4
        prev_warn = client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id})
        codes = {w["code"] for w in prev_warn.json()["data"]["warnings"]}
        assert "PRICE_CHANGED" in codes and "STOCK_CHANGED" in codes
        assert client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": "price-chg"},
            json={"address_id": addr_id, "cart_snapshot": prev_warn.json()["data"]["cart_snapshot"]},
        ).status_code == 409

        with client.app.state.sessions.begin() as db:
            db.get(ProductRecord, pid).price = 300000
            db.get(ProductVariantRecord, vid).stock_quantity = 1
        assert client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).status_code == 409
        with client.app.state.sessions.begin() as db:
            db.get(ProductVariantRecord, vid).stock_quantity = 5
            db.get(ProductVariantRecord, vid).is_active = False
        assert client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).status_code == 409
        with client.app.state.sessions.begin() as db:
            db.get(ProductVariantRecord, vid).is_active = True

        fresh_snap = client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).json()["data"]["cart_snapshot"]
        ord_res = client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": "idem-ord-1"},
            json={"address_id": addr_id, "cart_snapshot": fresh_snap, "payment_method": "cod"},
        )
        assert ord_res.status_code == 201
        order = ord_res.json()["data"]
        oid = order["id"]

        replay = client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": "idem-ord-1"},
            json={"address_id": addr_id, "cart_snapshot": fresh_snap, "payment_method": "cod"},
        )
        assert replay.status_code == 201 and replay.json()["data"]["id"] == oid
        assert client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": "idem-ord-1"},
            json={"address_id": addr_id, "cart_snapshot": fresh_snap, "customer_note": "diff"},
        ).status_code == 409

        assert client.get("/api/v1/orders?status=pending", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/orders/by-idempotency-key", headers={**user_hdrs, "Idempotency-Key": "idem-ord-1"}).status_code == 200
        assert client.get("/api/v1/orders/by-idempotency-key", headers={**user_hdrs, "Idempotency-Key": "missing-key"}).status_code == 404
        assert client.get(f"/api/v1/orders/{oid}", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/orders/missing", headers=user_hdrs).status_code == 404
        assert client.get(f"/api/v1/orders/{oid}/history", headers=user_hdrs).status_code == 200

        with client.app.state.sessions() as db:
            uid = db.scalar(select(UserRecord.id).where(UserRecord.email == "user@tryon.dev"))
        now = utc_now()
        assert client.get(
            "/api/v1/admin/orders",
            params={
                "user_id": uid,
                "order_number": order["order_number"],
                "status": "pending",
                "payment_status": "unpaid",
                "start": (now - timedelta(days=1)).isoformat(),
                "end": (now + timedelta(days=1)).isoformat(),
            },
            headers=admin_hdrs,
        ).status_code == 200
        assert client.get(f"/api/v1/admin/orders/{oid}", headers=admin_hdrs).status_code == 200
        assert client.get(f"/api/v1/admin/orders/{oid}/history", headers=admin_hdrs).status_code == 200

        assert client.patch(f"/api/v1/admin/orders/{oid}/status", headers=admin_hdrs, json={"status": "delivered", "note": "skip"}).status_code == 409
        assert client.patch("/api/v1/admin/orders/missing/status", headers=admin_hdrs, json={"status": "confirmed", "note": "x"}).status_code == 404
        with client.app.state.sessions() as db:
            pay_id = db.scalar(select(PaymentRecord.id).where(PaymentRecord.order_id == oid))
        assert client.post("/api/v1/admin/payments/missing/confirm-cod", headers=admin_hdrs, json={"reason": "x"}).status_code == 404
        assert client.post(f"/api/v1/admin/payments/{pay_id}/confirm-cod", headers=admin_hdrs, json={"reason": "too early"}).status_code == 409

        deliver_order(client, admin_hdrs, oid)
        assert client.post(f"/api/v1/admin/payments/{pay_id}/confirm-cod", headers=admin_hdrs, json={"reason": "paid"}).status_code == 200
        assert client.post(f"/api/v1/orders/{oid}/cancel", headers=user_hdrs, json={"note": "cancel paid"}).status_code == 409

        assert client.get(f"/api/v1/orders/{oid}/payments", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/orders/missing/payments", headers=user_hdrs).status_code == 404
        assert client.get(f"/api/v1/orders/{oid}/refunds", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/orders/missing/refunds", headers=user_hdrs).status_code == 404
        assert client.get(f"/api/v1/payments/{pay_id}", headers=user_hdrs).status_code == 200
        assert client.get("/api/v1/payments/missing", headers=user_hdrs).status_code == 404
        assert client.get(f"/api/v1/admin/payments/{pay_id}/events", headers=admin_hdrs).status_code == 200
        assert client.get("/api/v1/admin/payments/missing/events", headers=admin_hdrs).status_code == 404
        assert client.get("/api/v1/admin/payments/reconciliation", headers=admin_hdrs).status_code == 200

        ref = client.post(
            f"/api/v1/admin/payments/{pay_id}/refunds",
            headers={**admin_hdrs, "Idempotency-Key": "ref-key-1"},
            json={"amount": "100000", "reason": "Hoàn một phần"},
        )
        assert ref.status_code == 201
        ref_id = ref.json()["data"]["id"]
        assert client.get(f"/api/v1/admin/payments/{pay_id}/refunds", headers=admin_hdrs).status_code == 200
        assert client.get("/api/v1/admin/payments/missing/refunds", headers=admin_hdrs).status_code == 404
        assert client.get(f"/api/v1/admin/payments/{pay_id}/refunds/by-idempotency-key", headers={**admin_hdrs, "Idempotency-Key": "ref-key-1"}).status_code == 200
        assert client.get(f"/api/v1/admin/payments/{pay_id}/refunds/by-idempotency-key", headers={**admin_hdrs, "Idempotency-Key": "nope"}).status_code == 404
        assert client.get("/api/v1/admin/refunds", headers=admin_hdrs).status_code == 200
        assert client.get(f"/api/v1/admin/refunds/{ref_id}/events", headers=admin_hdrs).status_code == 200
        assert client.post(f"/api/v1/admin/refunds/{ref_id}/transition", headers={**user_hdrs, "Idempotency-Key": "tr-unauth"}, json={"status": "approved", "note": "no"}).status_code == 403
        assert client.post(f"/api/v1/admin/refunds/{ref_id}/transition", headers={**admin_hdrs, "Idempotency-Key": "tr-app"}, json={"status": "approved", "note": "duyet"}).status_code == 200
        assert client.post(f"/api/v1/admin/refunds/{ref_id}/transition", headers={**admin_hdrs, "Idempotency-Key": "tr-proc"}, json={"status": "processing", "note": "xu ly"}).status_code == 200
        assert client.post(f"/api/v1/admin/refunds/{ref_id}/manual-evidence", headers={**admin_hdrs, "Idempotency-Key": "ev-bad"}, json={"reference": "TXN123456789012", "transfer_at": "2026-12-20T10:00:00"}).status_code == 422
        assert client.post(f"/api/v1/admin/refunds/{ref_id}/manual-evidence", headers={**admin_hdrs, "Idempotency-Key": "ev-ok"}, json={"reference": "TXN123456789012", "transfer_at": now.isoformat()}).status_code in (200, 403)

        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": vid, "quantity": 1}).status_code == 200
        snap2 = client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).json()["data"]["cart_snapshot"]
        ord_onl = client.post("/api/v1/orders", headers={**user_hdrs, "Idempotency-Key": "onl-attempt-1"}, json={"address_id": addr_id, "cart_snapshot": snap2, "payment_method": "online"}).json()["data"]
        assert client.post(f"/api/v1/orders/{ord_onl['id']}/payments", headers={**user_hdrs, "Idempotency-Key": "att-1"}, json={"provider": "payos"}).status_code == 201


def test_customer_cancel_and_payos_webhook_idempotency_tc_payos_01(isolated_main_database) -> None:
    """TC-PAYOS-01: Customer cancels confirmed order (< shipping); PayOS webhook signature & idempotent email."""
    checksum = "unit-test-payos-checksum-2026"
    client, email_svc = make_commerce_client(payos_checksum=checksum)
    with client:
        _, v1 = seed_product(client.app)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        ord1 = place_cod_order(client, user_hdrs, v1, addr_id)
        client.patch(f"/api/v1/admin/orders/{ord1['id']}/status", headers=admin_hdrs, json={"status": "confirmed"})

        email_svc.outbox.clear()
        cancel_res = client.post(f"/api/v1/orders/{ord1['id']}/cancel", headers=user_hdrs, json={"note": "Đổi ý"})
        assert cancel_res.status_code == 200 and cancel_res.json()["data"]["order_status"] == "cancelled"
        assert any(e.purpose == "order_status_cancelled" for e in email_svc.outbox)

        client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v1, "quantity": 1})
        prev2 = client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id}).json()["data"]
        ord2 = client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": f"idem-{uuid4().hex}"},
            json={"address_id": addr_id, "cart_snapshot": prev2["cart_snapshot"], "payment_method": "online"},
        ).json()["data"]

        order_code = 1765432109
        with client.app.state.sessions.begin() as db:
            db.add(
                PaymentRecord(
                    id=str(uuid4()),
                    order_id=ord2["id"],
                    payment_method="online",
                    provider="payos",
                    transaction_reference=str(order_code),
                    idempotency_key=f"payos-{order_code}",
                    request_hash="a" * 64,
                    amount=int(ord2["total_amount"]),
                    currency="VND",
                    status="pending",
                )
            )

        webhook_data = {"orderCode": order_code, "amount": int(ord2["total_amount"]), "reference": "FT2612220001", "description": "VFIT PAYOS"}
        sig = _sign_payos_data_dict(webhook_data, checksum)
        payload = {"code": "00", "desc": "success", "data": webhook_data, "signature": sig}

        assert client.post("/api/v1/payments/payos/webhook", json={**payload, "signature": "bad-sig"}).status_code == 401
        email_svc.outbox.clear()
        assert client.post("/api/v1/payments/payos/webhook", json=payload).status_code == 200
        assert client.post("/api/v1/payments/payos/webhook", json=payload).status_code == 200
        assert len([e for e in email_svc.outbox if e.purpose == "payment_succeeded"]) == 1

        with client.app.state.sessions() as db:
            refreshed = db.scalar(select(OrderRecord).where(OrderRecord.id == ord2["id"]))
            assert refreshed is not None and refreshed.payment_status == "paid"
