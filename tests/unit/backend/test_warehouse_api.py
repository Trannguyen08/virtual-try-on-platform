"""Unit & Integration tests for backend/api/warehouse.py & backend/services/warehouse.py (TC-WH-01..03)."""

from __future__ import annotations

from datetime import date, timedelta
from io import BytesIO

from openpyxl import Workbook, load_workbook
from sqlalchemy import select

from backend.db.models import PaymentRecord, ProductVariantRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    deliver_order,
    login_headers,
    make_commerce_client,
    place_cod_order,
    seed_product,
)


def test_warehouse_receipts_cost_average_payables_and_export_tc_wh_01(isolated_main_database) -> None:
    """TC-WH-01: Import/export receipts, weighted average cost_price, supplier payable payment & RBAC."""
    client, _ = make_commerce_client()
    with client:
        _, v1 = seed_product(client.app, name="Áo Khoác Kho", price=500000, stock=0)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        # Non-admin rejected (403)
        assert client.get("/api/v1/admin/warehouse/receipts", headers=user_hdrs).status_code == 403
        assert client.get("/api/v1/admin/warehouse/cashflow", headers=user_hdrs).status_code == 403

        # Duplicate variant in 1 receipt -> 422; missing variant -> 404
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": "Xưởng A",
                "items": [{"variant_id": v1, "quantity": 5, "unit_cost": 100000}, {"variant_id": v1, "quantity": 2, "unit_cost": 100000}],
            },
        ).status_code == 422
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={"kind": "import", "supplier_name": "Xưởng A", "items": [{"variant_id": "missing", "quantity": 5, "unit_cost": 100000}]},
        ).status_code == 404

        # Reject future receipt_date (422 INVALID_RECEIPT_DATE)
        future_day = (date.today() + timedelta(days=5)).isoformat()
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": "Xưởng Tương Lai",
                "receipt_date": future_day,
                "items": [{"variant_id": v1, "quantity": 5, "unit_cost": 100000}],
            },
        ).status_code == 422

        # Batch import #1 on past date 2026-12-20: 10 units @ 200,000 VND (unpaid payable)
        r1 = client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": "Xưởng May Coolmate",
                "receipt_date": "2026-12-20",
                "payment_status": "unpaid",
                "note": "Lô đầu tiên",
                "items": [{"variant_id": v1, "quantity": 10, "unit_cost": 200000}],
            },
        )
        assert r1.status_code == 201, r1.text
        rec1 = r1.json()["data"]
        assert rec1["receipt_code"] == "PN-20261220-001"
        assert rec1["batch_code"] == "LOT-20261220-001"
        assert rec1["receipt_date"] == "2026-12-20"
        assert rec1["total_quantity"] == 10 and rec1["total_cost"] == "2000000"
        assert rec1["payment_status"] == "unpaid"

        # Batch import #2 on same date 2026-12-20 -> sequential PN-20261220-002 & LOT-20261220-002
        # 10 units @ 300,000 VND (paid) -> weighted avg cost = (10*200k + 10*300k)/20 = 250,000
        r2 = client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": "Xưởng May Coolmate",
                "receipt_date": "2026-12-20",
                "payment_status": "paid",
                "items": [{"variant_id": v1, "quantity": 10, "unit_cost": 300000}],
            },
        )
        assert r2.status_code == 201
        rec2 = r2.json()["data"]
        assert rec2["receipt_code"] == "PN-20261220-002"
        assert rec2["batch_code"] == "LOT-20261220-002"
        with client.app.state.sessions() as db:
            var = db.get(ProductVariantRecord, v1)
            assert var.stock_quantity == 20 and var.cost_price == 250000

        # Mark receipt #1 paid (+ idempotent re-mark) & 404 unknown
        assert client.patch("/api/v1/admin/warehouse/receipts/missing/payment", headers=admin_hdrs).status_code == 404
        paid1 = client.patch(f"/api/v1/admin/warehouse/receipts/{rec1['id']}/payment", headers=admin_hdrs)
        assert paid1.status_code == 200 and paid1.json()["data"]["payment_status"] == "paid"
        assert client.patch(f"/api/v1/admin/warehouse/receipts/{rec1['id']}/payment", headers=admin_hdrs).status_code == 200

        # Export receipt: insufficient stock -> 409; valid export -> 201
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={"kind": "export", "supplier_name": "Xuất hủy", "items": [{"variant_id": v1, "quantity": 999}]},
        ).status_code == 409
        exp = client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "export",
                "supplier_name": "Khách sỉ Hà Nội",
                "recipient_phone": "0909888777",
                "recipient_email": "khachsi@tryon.dev",
                "recipient_address": "88 Phố Huế, Hai Bà Trưng, Hà Nội",
                "items": [{"variant_id": v1, "quantity": 2}],
            },
        )
        assert exp.status_code == 201
        exp_data = exp.json()["data"]
        assert exp_data["receipt_code"].startswith("PX-")
        assert exp_data["total_cost"] == "500000"  # 2 * avg cost 250k
        assert exp_data["recipient_phone"] == "0909888777"
        assert exp_data["recipient_email"] == "khachsi@tryon.dev"
        assert exp_data["linked_order_id"] is not None

        # Verify flexible date search (DD/MM and DD.MM) on receipts, ledger & orders
        assert client.get("/api/v1/admin/warehouse/receipts?search=20/12", headers=admin_hdrs).json()["data"]["total"] >= 2
        assert client.get("/api/v1/admin/warehouse/receipts?search=20.12", headers=admin_hdrs).json()["data"]["total"] >= 2
        assert client.get("/api/v1/admin/orders?order_number=23/12", headers=admin_hdrs).status_code == 200

        # Verify Excel export template & preview (valid + over-stock rejection)
        exp_tpl = client.post(
            "/api/v1/admin/warehouse/import-template",
            headers=admin_hdrs,
            json={"kind": "export", "supplier_name": "Khách sỉ", "recipient_phone": "0901", "recipient_address": "HCM"},
        )
        assert exp_tpl.status_code == 200 and "spreadsheetml" in exp_tpl.headers["content-type"]
        wb_exp = load_workbook(BytesIO(exp_tpl.content))
        ws_exp = wb_exp["Xuat_Kho"]
        ws_exp.cell(row=2, column=9).value = 1
        ws_exp.cell(row=2, column=10).value = 400000
        buf_exp = BytesIO()
        wb_exp.save(buf_exp)
        prev_exp = client.post(
            "/api/v1/admin/warehouse/import-preview?kind=export",
            headers=admin_hdrs,
            files={"file": ("xuat.xlsx", buf_exp.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert prev_exp.status_code == 200 and prev_exp.json()["data"]["can_import"] is True

        # Batch import #3: brand-new product typed directly by user with multiple sizes & colors!
        r_new_prod = client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": "Xưởng Mới",
                "receipt_date": "2026-12-21",
                "payment_status": "paid",
                "items": [
                    {"product_name": "Áo Len Cổ Lọ Mùa Đông", "size": "M", "color": "Be", "quantity": 6, "unit_cost": 180000},
                    {"product_name": "Áo Len Cổ Lọ Mùa Đông", "size": "L", "color": "Đen", "quantity": 4, "unit_cost": 190000},
                ],
            },
        )
        assert r_new_prod.status_code == 201, r_new_prod.text
        assert r_new_prod.json()["data"]["total_quantity"] == 10
        assert r_new_prod.json()["data"]["total_cost"] == "1840000"

        # List, filter, detail & edit receipt (update supplier & unit_cost)
        lst = client.get("/api/v1/admin/warehouse/receipts?kind=import&payment_status=paid&search=Coolmate", headers=admin_hdrs)
        assert lst.status_code == 200 and lst.json()["data"]["total"] == 2
        det = client.get(f"/api/v1/admin/warehouse/receipts/{rec1['id']}", headers=admin_hdrs)
        assert det.status_code == 200 and len(det.json()["data"]["items"]) == 1
        rec1_item_id = det.json()["data"]["items"][0]["id"]
        upd = client.patch(
            f"/api/v1/admin/warehouse/receipts/{rec1['id']}",
            headers=admin_hdrs,
            json={
                "supplier_name": "Xưởng Coolmate Updated",
                "receipt_date": "2026-12-19",
                "note": "Đã sửa đơn giá",
                "items": [{"id": rec1_item_id, "unit_cost": 220000}],
            },
        )
        assert upd.status_code == 200 and upd.json()["data"]["total_cost"] == "2200000"
        assert upd.json()["data"]["receipt_date"] == "2026-12-19"
        assert upd.json()["data"]["batch_code"] == "LOT-20261220-001"  # immutable!
        assert client.patch(
            f"/api/v1/admin/warehouse/receipts/{rec1['id']}",
            headers=admin_hdrs,
            json={"receipt_date": future_day},
        ).status_code == 422
        assert client.patch("/api/v1/admin/warehouse/receipts/missing", headers=admin_hdrs, json={"note": "x"}).status_code == 404
        assert client.get("/api/v1/admin/warehouse/receipts/missing", headers=admin_hdrs).status_code == 404


def test_warehouse_excel_template_and_preview_validation_tc_wh_02(isolated_main_database) -> None:
    """TC-WH-02: Download pre-populated Excel template, preview valid rows & reject malformed/error rows."""
    client, _ = make_commerce_client()
    with client:
        p1, v1 = seed_product(client.app, name="Áo Polo Excel", price=350000, stock=5)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")

        with client.app.state.sessions() as db:
            sku1 = db.get(ProductVariantRecord, v1).sku

        # 1. Download custom template with per-product selections + include_new (every SKU MUST be unique!)
        tpl = client.post(
            "/api/v1/admin/warehouse/import-template",
            headers=admin_hdrs,
            json={
                "selections": [{"product_id": p1, "sizes": ["M", "XL"], "colors": ["Đen", "Xanh Rêu"]}],
                "include_existing": True,
                "include_new": True,
                "new_sku_count": 2,
                "receipt_date": "2026-12-18",
                "supplier_name": "Xưởng Excel",
                "note": "Nhập lô test",
            },
        )
        assert tpl.status_code == 200
        assert "spreadsheetml" in tpl.headers["content-type"]

        # Also check GET template backward-compatibility
        assert client.get("/api/v1/admin/warehouse/import-template", headers=admin_hdrs).status_code == 200

        # Load template: verify Ngay_Nhap col 1 in dd/mm/yyyy + ALL generated SKUs are unique!
        wb = load_workbook(BytesIO(tpl.content))
        ws = wb["Nhap_Kho"]
        assert ws.cell(row=1, column=1).value == "Ngay_Nhap"
        assert ws.cell(row=2, column=1).value == "18/12/2026"
        all_row_skus = [ws.cell(row=r, column=2).value for r in range(2, ws.max_row + 1)]
        assert len(all_row_skus) == 6  # 4 product combos + 2 new blank SKU rows
        assert len(set(all_row_skus)) == 6  # 100% unique SKUs!
        assert "AUTO-NEW" not in all_row_skus

        filled_existing = False
        filled_new = False
        for row in range(2, ws.max_row + 1):
            row_sku = ws.cell(row=row, column=2).value
            row_size = ws.cell(row=row, column=5).value
            row_color = ws.cell(row=row, column=6).value
            if row_sku == sku1:
                ws.cell(row=row, column=9).value = 15
                ws.cell(row=row, column=10).value = "180.000"
                filled_existing = True
            elif row_size == "XL" and row_color == "Xanh Rêu":
                ws.cell(row=row, column=9).value = 5
                ws.cell(row=row, column=10).value = 200000
                filled_new = True
        assert filled_existing and filled_new
        buf = BytesIO()
        wb.save(buf)

        prev = client.post(
            "/api/v1/admin/warehouse/import-preview",
            headers=admin_hdrs,
            files={"file": ("nhap.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert prev.status_code == 200, prev.text
        pdata = prev.json()["data"]
        assert pdata["can_import"] is True
        assert pdata["valid_count"] == 2 and pdata["total_quantity"] == 20 and pdata["total_cost"] == "3700000"
        assert pdata["suggested_receipt_date"] == "2026-12-18"
        assert pdata["suggested_supplier"] == "Xưởng Excel"
        assert pdata["suggested_note"] == "Nhập lô test"

        # Confirm creating receipt including the new variant!
        cr_new = client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={
                "kind": "import",
                "supplier_name": pdata["suggested_supplier"],
                "receipt_date": pdata["suggested_receipt_date"],
                "note": pdata["suggested_note"],
                "items": [
                    {
                        "variant_id": it["variant_id"] or None,
                        "product_id": it["product_id"] if it.get("is_new_variant") else None,
                        "size": it["size"] if it.get("is_new_variant") else None,
                        "color": it["color"] if it.get("is_new_variant") else None,
                        "sku": it["sku"] if it.get("is_new_variant") else None,
                        "quantity": it["quantity"],
                        "unit_cost": int(it["unit_cost"]),
                    }
                    for it in pdata["valid_items"]
                ],
            },
        )
        assert cr_new.status_code == 201, cr_new.text
        assert cr_new.json()["data"]["total_quantity"] == 20

        # 2. Error cases: empty file, invalid bytes, missing columns, no rows, duplicate/bad SKUs & bad qty/cost
        assert client.post("/api/v1/admin/warehouse/import-preview", headers=admin_hdrs, files={"file": ("e.xlsx", b"", "application/octet-stream")}).status_code == 400
        assert client.post("/api/v1/admin/warehouse/import-preview", headers=admin_hdrs, files={"file": ("b.xlsx", b"not-excel", "application/octet-stream")}).status_code == 400

        wb_bad_cols = Workbook()
        wb_bad_cols.active.append(["WrongCol"])
        wb_bad_cols.active.append(["X"])
        b1 = BytesIO()
        wb_bad_cols.save(b1)
        assert client.post("/api/v1/admin/warehouse/import-preview", headers=admin_hdrs, files={"file": ("c.xlsx", b1.getvalue(), "application/octet-stream")}).status_code == 422

        wb_err = Workbook()
        wse = wb_err.active
        wse.title = "Nhap_Kho"
        future_day = (date.today() + timedelta(days=5)).isoformat()
        wse.append(["Ngay_Nhap", "SKU", "So_Luong_Nhap", "Gia_Von_Nhap"])
        wse.append(["2026-12-18", "", 5, 100000])
        wse.append(["2026-12-18", "UNKNOWN-SKU", 5, 100000])
        wse.append([future_day, sku1, 5, 100000])  # future date error
        wse.append(["2026-12-18", sku1, -3, 100000])
        wse.append(["2026-12-18", sku1, 5, 100000])  # duplicate sku
        b2 = BytesIO()
        wb_err.save(b2)
        err_prev = client.post("/api/v1/admin/warehouse/import-preview", headers=admin_hdrs, files={"file": ("err.xlsx", b2.getvalue(), "application/octet-stream")})
        assert err_prev.status_code == 200
        assert err_prev.json()["data"]["can_import"] is False
        assert err_prev.json()["data"]["error_count"] == 5


def test_warehouse_ledger_and_cashflow_periods_tc_wh_03(isolated_main_database) -> None:
    """TC-WH-03: Unified ledger across import/sale/cancel/export and cashflow across day/week/month/year."""
    client, _ = make_commerce_client()
    with client:
        _, v1 = seed_product(client.app, name="Quần Jean Cashflow", price=600000, stock=0)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        # Import 10 units @ 250k (paid) + 5 units @ 250k (unpaid payable)
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={"kind": "import", "supplier_name": "NCC 1", "payment_status": "paid", "items": [{"variant_id": v1, "quantity": 10, "unit_cost": 250000}]},
        ).status_code == 201
        assert client.post(
            "/api/v1/admin/warehouse/receipts",
            headers=admin_hdrs,
            json={"kind": "import", "supplier_name": "NCC 2", "payment_status": "unpaid", "items": [{"variant_id": v1, "quantity": 5, "unit_cost": 250000}]},
        ).status_code == 201

        # Customer buys 2 units & pays COD (revenue inflow = 1,230,000; COGS = 500,000)
        addr_id = create_address(client, user_hdrs)
        order = place_cod_order(client, user_hdrs, v1, addr_id, qty=2)
        deliver_order(client, admin_hdrs, order["id"])
        with client.app.state.sessions() as db:
            pay_id = db.scalar(select(PaymentRecord.id).where(PaymentRecord.order_id == order["id"]))
        assert client.post(f"/api/v1/admin/payments/{pay_id}/confirm-cod", headers=admin_hdrs, json={"reason": "paid"}).status_code == 200

        # Ledger filters
        for src in ("", "import", "order_sale", "order_cancel", "return_restock", "export"):
            qs = f"?source={src}" if src else ""
            res = client.get(f"/api/v1/admin/warehouse/ledger{qs}", headers=admin_hdrs)
            assert res.status_code == 200
        assert client.get("/api/v1/admin/warehouse/ledger?search=Jean", headers=admin_hdrs).json()["data"]["total"] >= 3

        # Cashflow across all 5 periods + sub-filters + 3 paginated product tables
        for qs in (
            "period=day",
            "period=week",
            "period=month",
            "period=month&sub=4",
            "period=quarter",
            "period=quarter&sub=3",
            "period=year",
            "period=year&sub=4",
        ):
            cf = client.get(f"/api/v1/admin/warehouse/cashflow?{qs}", headers=admin_hdrs)
            assert cf.status_code == 200, cf.text
            cdata = cf.json()["data"]
            assert cdata["period_label"]
            assert "fastest_sellout" in cdata and cdata["fastest_sellout"]["page_size"] == 7
            assert "slowest_moving" in cdata and cdata["slowest_moving"]["page_size"] == 7
            assert "highest_profit" in cdata and cdata["highest_profit"]["page_size"] == 7

        cf_week = client.get("/api/v1/admin/warehouse/cashflow?period=week", headers=admin_hdrs).json()["data"]
        assert cf_week["revenue_inflow"] == "1230000"
        assert cf_week["import_outflow_paid"] == "2500000"
        assert cf_week["import_payable_unpaid"] == "1250000"
        assert cf_week["inventory_valuation"] == "3250000"  # 13 units * 250k
        assert cf_week["estimated_cogs"] == "500000"
        assert cf_week["estimated_gross_profit"] == "730000"
        assert cf_week["highest_profit"]["total"] >= 1
        assert cf_week["slowest_moving"]["total"] >= 1

        # Dashboard analytics with new period/sub filters
        for dqs in ("period=day", "period=week", "period=month&sub=all", "period=quarter&sub=all", "period=year&sub=4"):
            da = client.get(f"/api/v1/admin/analytics?{dqs}", headers=admin_hdrs)
            assert da.status_code == 200, da.text
            assert da.json()["data"]["period_label"]
