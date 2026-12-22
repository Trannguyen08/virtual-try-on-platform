"""Integration tests for backend/api/vouchers.py (TC-VOUCHER-01..02)."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

from backend.core.security import utc_now
from backend.db.models import VoucherRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    login_headers,
    make_commerce_client,
    seed_product,
)


def test_voucher_active_list_selective_checkout_and_soft_delete_tc_voucher_01(isolated_main_database) -> None:
    """TC-VOUCHER-01: Active list, selective cart checkout with voucher, hard vs soft delete."""
    client, email_svc = make_commerce_client()
    with client:
        p1, v1 = seed_product(client.app, name="Áo Thun Voucher", price=350000)
        _, v2 = seed_product(client.app, name="Quần Tây Voucher", price=550000)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        now = utc_now()
        v_sale = client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={
                "code": "SALE10",
                "kind": "percent",
                "value": "10",
                "minimum_subtotal": "100000",
                "maximum_discount": "100000",
                "starts_at": (now - timedelta(hours=1)).isoformat(),
                "ends_at": (now + timedelta(days=7)).isoformat(),
                "usage_limit": 50,
            },
        )
        assert v_sale.status_code == 201, v_sale.text
        v_sale_id = v_sale.json()["data"]["id"]

        v_temp = client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={
                "code": "TEMP50",
                "kind": "fixed",
                "value": "50000",
                "minimum_subtotal": "0",
                "starts_at": (now - timedelta(hours=1)).isoformat(),
                "ends_at": (now + timedelta(days=7)).isoformat(),
                "usage_limit": 10,
            },
        )
        assert v_temp.status_code == 201
        v_temp_id = v_temp.json()["data"]["id"]

        pub = client.get("/api/v1/vouchers/active")
        assert pub.status_code == 200
        codes = [v["code"] for v in pub.json()["data"]]
        assert "SALE10" in codes and "TEMP50" in codes

        # Admin hides TEMP50 (no hard delete allowed: DELETE must return 405)
        assert client.delete(f"/api/v1/admin/vouchers/{v_temp_id}", headers=admin_hdrs).status_code == 405
        hide_temp = client.patch(f"/api/v1/admin/vouchers/{v_temp_id}", headers=admin_hdrs, json={"is_active": False})
        assert hide_temp.status_code == 200 and hide_temp.json()["data"]["is_active"] is False

        client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v1, "quantity": 2})
        cart_res = client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v2, "quantity": 1})
        item1_id = next(it["id"] for it in cart_res.json()["data"]["items"] if it["variant_id"] == v1)

        addr_id = create_address(client, user_hdrs)
        prev = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "SALE10", "selected_item_ids": [item1_id]},
        )
        assert prev.status_code == 200
        prev_data = prev.json()["data"]
        assert prev_data["subtotal"] == "700000"
        assert prev_data["discount_amount"] == "70000"
        assert prev_data["total_amount"] == "660000"

        email_svc.outbox.clear()
        ord_res = client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": f"idem-{uuid4().hex}"},
            json={
                "address_id": addr_id,
                "voucher_code": "SALE10",
                "selected_item_ids": [item1_id],
                "cart_snapshot": prev_data["cart_snapshot"],
                "payment_method": "cod",
            },
        )
        assert ord_res.status_code == 201
        assert ord_res.json()["data"]["items"][0]["product_id"] == p1

        cart_after = client.get("/api/v1/cart", headers=user_hdrs).json()["data"]
        assert len(cart_after["items"]) == 1 and cart_after["items"][0]["variant_id"] == v2

        # Admin hides redeemed SALE10 (vouchers are never deleted, only hidden or expired)
        hide_used = client.patch(f"/api/v1/admin/vouchers/{v_sale_id}", headers=admin_hdrs, json={"is_active": False})
        assert hide_used.status_code == 200 and hide_used.json()["data"]["is_active"] is False
        assert any(e.purpose == "order_created" and e.to_email == "user@tryon.dev" for e in email_svc.outbox)


def test_voucher_validation_patch_and_error_branches_tc_voucher_02(isolated_main_database) -> None:
    """TC-VOUCHER-02: Schema validators, duplicate 409, PATCH updates/limits/dates, 404s."""
    client, _ = make_commerce_client()
    with client:
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        now = utc_now()
        start = (now - timedelta(hours=1)).isoformat()
        end = (now + timedelta(days=5)).isoformat()
        base = {"code": "BAD1", "kind": "percent", "value": "10", "starts_at": start, "ends_at": end, "usage_limit": 5}

        assert client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "value": "150"}).status_code == 422
        assert client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "kind": "fixed", "value": "9999999999999999999"}).status_code == 422
        assert client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "starts_at": "2026-01-01T00:00:00"}).status_code == 422
        assert client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "ends_at": start}).status_code == 422

        cr = client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "code": "cov20"})
        assert cr.status_code == 201
        vid = cr.json()["data"]["id"]
        assert client.post("/api/v1/admin/vouchers", headers=admin_hdrs, json={**base, "code": "COV20"}).status_code == 409

        lst = client.get("/api/v1/admin/vouchers", headers=admin_hdrs)
        assert lst.status_code == 200 and any(v["id"] == vid for v in lst.json()["data"])

        assert client.patch("/api/v1/admin/vouchers/missing", headers=admin_hdrs, json={"is_active": False}).status_code == 404
        assert client.patch(
            f"/api/v1/admin/vouchers/{vid}",
            headers=admin_hdrs,
            json={"is_active": False, "usage_limit": 10, "ends_at": (now + timedelta(days=10)).isoformat()},
        ).status_code == 200
        assert client.patch(
            f"/api/v1/admin/vouchers/{vid}",
            headers=admin_hdrs,
            json={"ends_at": (now - timedelta(days=2)).isoformat()},
        ).status_code == 422

        with client.app.state.sessions.begin() as db:
            db.get(VoucherRecord, vid).usage_count = 3
        assert client.patch(f"/api/v1/admin/vouchers/{vid}", headers=admin_hdrs, json={"usage_limit": 1}).status_code == 409
        assert client.delete(f"/api/v1/admin/vouchers/{vid}", headers=admin_hdrs).status_code == 405


def test_voucher_product_scope_n_plus_1_stacking_and_new_user_only_tc_voucher_03(isolated_main_database) -> None:
    """TC-VOUCHER-03: Product-only discount in mixed cart, n+1 stacking, conflict block, and new-user-only visibility."""
    client, _ = make_commerce_client()
    with client:
        p1, v1 = seed_product(client.app, name="Áo Có Voucher", price=400000)
        p2, v2 = seed_product(client.app, name="Quần Có Voucher", price=600000)
        p3, v3 = seed_product(client.app, name="Phụ Kiện Không Voucher", price=200000)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        now = utc_now()
        start = (now - timedelta(hours=1)).isoformat()
        end = (now + timedelta(days=7)).isoformat()

        # Unknown product_id rejected (404)
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "BADP", "kind": "percent", "value": "10", "starts_at": start, "ends_at": end, "usage_limit": 10, "applicable_product_ids": ["nonexistent"]},
        ).status_code == 404

        # Create 2 vouchers for p1 (to test conflict), 1 voucher for p2, and 1 order-wide new-user voucher
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "P1_20", "kind": "percent", "value": "20", "starts_at": start, "ends_at": end, "usage_limit": 50, "applicable_product_ids": [p1]},
        ).status_code == 201
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "P1_ALT", "kind": "fixed", "value": "50000", "starts_at": start, "ends_at": end, "usage_limit": 50, "applicable_product_ids": [p1]},
        ).status_code == 201
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "P2_50K", "kind": "fixed", "value": "50000", "starts_at": start, "ends_at": end, "usage_limit": 50, "applicable_product_ids": [p2]},
        ).status_code == 201
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "NEWUSER10", "kind": "percent", "value": "10", "starts_at": start, "ends_at": end, "usage_limit": 50, "new_user_only": True},
        ).status_code == 201

        # New user (0 orders) & guest BOTH see NEWUSER10 on /vouchers/active
        guest_codes = [v["code"] for v in client.get("/api/v1/vouchers/active").json()["data"]]
        new_user_codes = [v["code"] for v in client.get("/api/v1/vouchers/active", headers=user_hdrs).json()["data"]]
        assert "NEWUSER10" in guest_codes and "NEWUSER10" in new_user_codes

        # ?product_id=p1 returns ONLY vouchers attached to p1
        p1_codes = [v["code"] for v in client.get(f"/api/v1/vouchers/active?product_id={p1}", headers=user_hdrs).json()["data"]]
        assert set(p1_codes) == {"P1_20", "P1_ALT"}

        # Mixed cart: p1 (400k, eligible for P1_20) + p3 (200k, NO voucher)
        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v1, "quantity": 1}).status_code == 200
        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v3, "quantity": 1}).status_code == 200
        addr_id = create_address(client, user_hdrs)

        # P1_20 (20%) MUST discount ONLY p1 (20% of 400k = 80k), NOT p3 (200k)!
        mixed_prev = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "product_voucher_codes": ["P1_20"]},
        )
        assert mixed_prev.status_code == 200, mixed_prev.text
        assert mixed_prev.json()["data"]["subtotal"] == "600000"
        assert mixed_prev.json()["data"]["discount_amount"] == "80000"

        # Conflict: 2 product vouchers targeting the same product p1 -> 409 VOUCHER_PRODUCT_CONFLICT
        conflict = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "product_voucher_codes": ["P1_20", "P1_ALT"]},
        )
        assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "VOUCHER_PRODUCT_CONFLICT"

        # Additional n+1 guardrails: product mismatch, scope mismatch, duplicate code
        assert client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "product_voucher_codes": ["P2_50K"]},
        ).status_code == 409  # p2 not in cart yet -> VOUCHER_PRODUCT_MISMATCH
        assert client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "product_voucher_codes": ["NEWUSER10"]},
        ).status_code == 409  # order-wide code in product_voucher_codes -> VOUCHER_SCOPE_MISMATCH
        assert client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "P1_20", "product_voucher_codes": ["P1_20"]},
        ).status_code == 409  # VOUCHER_DUPLICATE
        assert client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "P1_ALT", "product_voucher_codes": ["P1_20"]},
        ).status_code == 409  # product voucher in order slot when product_voucher_codes present
        # Backward-compat: single product voucher passed in voucher_code alone works cleanly
        single_compat = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "P1_20"},
        )
        assert single_compat.status_code == 200 and single_compat.json()["data"]["discount_amount"] == "80000"

        # Add p2 (600k) and stack n+1 = 2 product vouchers (P1_20 + P2_50K) + 1 order-wide (NEWUSER10)!
        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v2, "quantity": 1}).status_code == 200
        # Subtotal = 400k + 200k + 600k = 1,200,000
        # Product discounts: P1_20 = 80,000 (on p1) + P2_50K = 50,000 (on p2) = 130,000
        # Remaining = 1,200,000 - 130,000 = 1,070,000 -> NEWUSER10 (10%) = 107,000
        # Total discount = 237,000; Total = 1,200,000 + 30,000 - 237,000 = 993,000
        stack_prev = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "NEWUSER10", "product_voucher_codes": ["P1_20", "P2_50K"]},
        )
        assert stack_prev.status_code == 200, stack_prev.text
        sp = stack_prev.json()["data"]
        assert sp["discount_amount"] == "237000"
        assert sp["total_amount"] == "993000"
        assert len(sp["promotion_snapshot"]["applied_vouchers"]) == 3

        # Place order with all 3 stacked vouchers!
        ord_res = client.post(
            "/api/v1/orders",
            headers={**user_hdrs, "Idempotency-Key": f"stack-{uuid4().hex}"},
            json={
                "address_id": addr_id,
                "voucher_code": "NEWUSER10",
                "product_voucher_codes": ["P1_20", "P2_50K"],
                "cart_snapshot": sp["cart_snapshot"],
                "payment_method": "cod",
            },
        )
        assert ord_res.status_code == 201, ord_res.text

        # Now user is NO LONGER a new buyer: NEWUSER10 & another new-user voucher MUST be hidden on /vouchers/active!
        assert client.post(
            "/api/v1/admin/vouchers",
            headers=admin_hdrs,
            json={"code": "WELCOME2", "kind": "fixed", "value": "30000", "starts_at": start, "ends_at": end, "usage_limit": 50, "new_user_only": True},
        ).status_code == 201
        returning_codes = [v["code"] for v in client.get("/api/v1/vouchers/active", headers=user_hdrs).json()["data"]]
        assert "WELCOME2" not in returning_codes
        assert "NEWUSER10" not in returning_codes

        # Attempting to use WELCOME2 as a returning buyer -> 409 VOUCHER_NEW_USER_ONLY
        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v3, "quantity": 1}).status_code == 200
        blocked = client.post(
            "/api/v1/checkout/preview",
            headers=user_hdrs,
            json={"address_id": addr_id, "voucher_code": "WELCOME2"},
        )
        assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "VOUCHER_NEW_USER_ONLY"
        # Unknown code & already-used code -> 409
        assert client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id, "voucher_code": "NOPE999"}).status_code == 409
        assert client.post("/api/v1/cart/items", headers=user_hdrs, json={"variant_id": v1, "quantity": 1}).status_code == 200
        reused = client.post("/api/v1/checkout/preview", headers=user_hdrs, json={"address_id": addr_id, "product_voucher_codes": ["P1_20"]})
        assert reused.status_code == 409 and reused.json()["error"]["code"] == "VOUCHER_ALREADY_USED"

