"""Manual E2E on a running isolated phase3_commerce PostgreSQL environment.

Requires Playwright/Edge, PHASE1_BROWSER_TEST_DATABASE_URL, and local test servers.
Never point this script at a shared or production database.
"""
import os
import secrets
import sys
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import sync_playwright
from sqlalchemy import create_engine, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.core.security import hash_password
from backend.db.models import InventoryMovementRecord, OrderRecord, ProductRecord, ProductVariantRecord, UserRecord


def main():
    url = os.environ["PHASE1_BROWSER_TEST_DATABASE_URL"]
    parsed = make_url(url)
    if parsed.host != "127.0.0.1" or parsed.port != 55441 or parsed.database != "phase3_commerce_phase1":
        raise RuntimeError("Browser test requires the dedicated Phase 1 PostgreSQL test database")
    base = "http://127.0.0.1:15174"
    engine = create_engine(url)
    run_id = uuid4().hex[:12]
    product_id, sku_id = f"phase1-{run_id}", f"variant-{run_id}"
    name = f"PhaseOneTest{run_id}"
    password = secrets.token_urlsafe(24)
    users = {role: f"phase1-{role}-{run_id}" for role in ("user", "admin")}
    with Session(engine) as db:
        for role, uid in users.items():
            db.add(UserRecord(id=uid, email=f"{uid}@example.com", full_name=f"Test {role}", role=role,
                              provider="local", is_verified=True, is_active=True, password_hash=hash_password(password)))
        db.add(ProductRecord(id=product_id, name=name, brand="PhaseOneTest", category="t_shirt",
                             gender="unisex", price=200000, material="Cotton", stretch_factor=1.0,
                             size_chart={}, available_sizes=["M", "L"],
                             colors=[{"name": "Black", "hex": "#111111"}, {"name": "Blue", "hex": "#0000ff"}],
                             image_url="/images/mpfb-tshirt.svg", is_active=True))
        db.add(ProductVariantRecord(id=sku_id, product_id=product_id, sku=f"TEST-{run_id}",
                                    size="L", color="Blue", stock_quantity=3, is_active=True))
        db.commit()

    steps = []
    out = Path("report/phase1-commerce/browser-e2e.md")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                                        headless=True, args=["--disable-gpu"])

            def login(page, role):
                page.goto(base + "/login", wait_until="domcontentloaded")
                page.locator("#login-email").fill(f"{users[role]}@example.com")
                page.locator("#login-password").fill(password)
                page.get_by_test_id("login-submit-btn").click()
                page.wait_for_function("location.pathname !== '/login'", timeout=30000)

            page = browser.new_page(viewport={"width": 1366, "height": 768})
            page.on("dialog", lambda dialog: dialog.accept())
            login(page, "user")
            page.goto(base + "/catalog", wait_until="domcontentloaded")
            page.get_by_role("button", name="Lưới", exact=True).click()
            page.locator(".cat-page").get_by_role("searchbox").fill(name)
            page.get_by_role("button", name=f"Xem chi tiết {name}").click(timeout=30000)
            page.get_by_role("radio", name="Blue", exact=True).click()
            page.get_by_role("radio", name="L", exact=True).click()
            page.get_by_text(f"TEST-{run_id}", exact=True).wait_for(timeout=15000)
            page.get_by_role("button", name="Thêm vào giỏ hàng", exact=True).click()
            page.get_by_text("Đã thêm 1 sản phẩm (L / Blue) vào giỏ hàng.").wait_for(timeout=15000)
            steps.append("PASS catalog, SKU selection and add to cart")
            page.goto(base + "/cart", wait_until="domcontentloaded")
            page.get_by_text(f"TEST-{run_id}", exact=False).first.wait_for(timeout=15000)
            page.get_by_role("button", name="Tiếp tục thanh toán").first.click()
            for field, value in {"addr-recipient": "Test Customer", "addr-phone": "0912345678",
                                 "addr-province": "Test Province", "addr-district": "Test District",
                                 "addr-ward": "Test Ward", "addr-detail": "Synthetic Street"}.items():
                page.locator("#" + field).fill(value)
            page.get_by_role("button", name="Thêm địa chỉ", exact=True).click()
            page.get_by_text("Đã lưu địa chỉ giao hàng.").wait_for(timeout=15000)
            page.get_by_role("button", name="Xem lại đơn hàng").click()
            page.get_by_role("button", name="Xác nhận đặt hàng", exact=True).click()
            page.get_by_text("Đặt hàng thành công. Thanh toán khi nhận hàng.").wait_for(timeout=20000)
            with Session(engine) as db:
                order = db.scalar(select(OrderRecord).where(OrderRecord.user_id == users["user"]))
                assert order and order.order_status == "pending" and order.payment_status == "unpaid"
                order_id, order_number = order.id, order.order_number
                assert db.get(ProductVariantRecord, sku_id).stock_quantity == 2
            steps.append("PASS checkout preview, COD creation and stock decrement")
            page.goto(base + "/orders", wait_until="domcontentloaded")
            page.get_by_text(order_number, exact=True).first.wait_for(timeout=15000)
            steps.append("PASS customer order history")

            admin = browser.new_page(viewport={"width": 1366, "height": 768})
            admin.on("dialog", lambda dialog: dialog.accept())
            login(admin, "admin")
            admin.goto(base + "/admin/payments", wait_until="domcontentloaded")
            admin.get_by_text(order_number, exact=True).first.wait_for(timeout=20000)
            row = admin.locator("tr").filter(has_text=order_number)
            row.get_by_role("button", name="Chi tiết").click()
            for label in ("Xác nhận đơn", "Đóng gói", "Bàn giao vận chuyển", "Đánh dấu đã giao"):
                admin.get_by_role("button", name=label, exact=True).click(timeout=15000)
            admin.locator("#adm-cod-reason").fill("Synthetic collection confirmation")
            admin.get_by_role("button", name="Xác nhận đã thu COD").click()
            with Session(engine) as db:
                db.expire_all()
                for _ in range(50):
                    order = db.get(OrderRecord, order_id)
                    if order.payment_status == "paid":
                        break
                    import time
                    time.sleep(0.2)
                    db.expire_all()
                assert order.order_status == "delivered" and order.payment_status == "paid"
                assert db.get(ProductVariantRecord, sku_id).stock_quantity == 2
                moves = list(db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == sku_id)))
                assert len(moves) == 1 and moves[0].quantity == -1
            steps.append("PASS admin UI transitions, COD collection and no double stock decrement")
            browser.close()
    except Exception as exc:
        steps.append(f"FAIL {type(exc).__name__}: {str(exc).splitlines()[0][:180]}")
        raise
    finally:
        out.write_text("# Phase 1 COD browser E2E\n\n" + "\n".join(f"- {step}" for step in steps)
                       + "\n\nSynthetic accounts and data; isolated local PostgreSQL and mock Garment3D.\n", encoding="utf-8")
        engine.dispose()


if __name__ == "__main__":
    sys.exit(main())
