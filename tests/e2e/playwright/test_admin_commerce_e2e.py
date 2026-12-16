"""Browser UI E2E tests (Playwright) for extended Admin Console features (TC-E2E-ADMIN-05..10)."""

from __future__ import annotations

import re

import allure
from playwright.sync_api import Page, expect


def _login_as_admin(page: Page, base: str) -> None:
    page.goto(f"{base}/login", wait_until="networkidle")
    page.fill("#login-email", "admin@tryon.dev")
    page.fill("#login-password", "Admin@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(r"/admin/overview"), timeout=10000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-05: Overview displays period KPIs, financial reconciliation, line chart, and top lists")
def test_admin_overview_analytics_ui_tc_e2e_admin_05(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    expect(page.get_by_text("Đã ghi nhận thanh toán", exact=True)).to_be_visible(timeout=8000)
    expect(page.get_by_text("Hạn mức hoàn đang giữ (Reserved)", exact=True)).to_be_visible(timeout=8000)
    expect(page.get_by_text("Đơn chờ duyệt", exact=True)).to_be_visible(timeout=8000)
    expect(page.get_by_text("Sản phẩm đang bán", exact=True)).to_be_visible(timeout=8000)
    expect(page.locator('[aria-label="Biểu đồ đường doanh thu theo kỳ"]')).to_be_visible(timeout=8000)
    expect(page.get_by_role("heading", name="Thống kê theo Danh mục (Category)")).to_be_visible(timeout=8000)
    expect(page.get_by_role("heading", name="Đơn hàng chờ duyệt")).to_be_visible(timeout=8000)
    expect(page.get_by_role("heading", name="Top khách hàng mua nhiều")).to_be_visible(timeout=8000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-06: Products tab creates product with quick sizes, color picker & Size Chart table")
def test_admin_products_crud_ui_tc_e2e_admin_06(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-products").click()
    expect(page).to_have_url(re.compile(r"/admin/products"), timeout=6000)
    expect(page.get_by_text("Quản lý Sản phẩm & Size Chart 3D")).to_be_visible(timeout=6000)

    # Open Create Product modal
    page.get_by_role("button", name="Thêm sản phẩm").click()
    dialog = page.locator('[role="dialog"]')
    expect(dialog).to_be_visible(timeout=6000)

    # Fill core fields
    dialog.locator('input[placeholder="vd: coolmate-polo-basic"]').fill("e2e-admin-polo-01")
    dialog.locator('input.ds-input').nth(1).fill("Áo Polo E2E Playwright")

    # Toggle quick size chip 'XL'
    dialog.get_by_role("button", name="XL", exact=True).click()

    # Add a new color row via visual Color Picker
    dialog.get_by_role("button", name="Thêm màu").click()
    color_inputs = dialog.locator('input[placeholder="Tên màu (VD: Đen Huyền Bí)"]')
    color_inputs.last.fill("Xanh Cobalt")

    # Submit create product
    dialog.get_by_role("button", name="Tạo sản phẩm").click()
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=8000)

    # Search newly created product
    page.locator(".adm-input").first.fill("e2e-admin-polo-01")
    expect(page.locator(".adm-table tbody").get_by_text("Áo Polo E2E Playwright")).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-07: Inventory tab syncs SKU size/color dropdowns and adjusts stock (+10)")
def test_admin_inventory_sku_and_stock_ui_tc_e2e_admin_07(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-inventory").click()
    expect(page).to_have_url(re.compile(r"/admin/inventory"), timeout=6000)
    expect(page.get_by_text("Quản lý Kho & Biến thể (SKU)")).to_be_visible(timeout=6000)

    # Open Add SKU modal and verify Size & Color dropdowns are synced (not free-text)
    page.get_by_role("button", name="Thêm SKU").click()
    dialog = page.locator('[role="dialog"]')
    expect(dialog).to_be_visible(timeout=6000)
    expect(dialog.locator("select.ds-select")).to_have_count(3, timeout=6000)

    dialog.locator('input[placeholder="VD: CM-TEE-BLK-M"]').fill("E2E-SKU-SYNC-01")
    dialog.get_by_role("button", name="Lưu SKU").click()
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=8000)

    # Search new SKU and adjust stock +10
    page.locator(".adm-input").first.fill("E2E-SKU-SYNC-01")
    expect(page.locator(".adm-table tbody").get_by_text("E2E-SKU-SYNC-01")).to_be_visible(timeout=6000)
    page.locator('button[aria-label="Điều chỉnh kho E2E-SKU-SYNC-01"]').click()

    stock_dialog = page.locator('[role="dialog"]')
    expect(stock_dialog).to_be_visible(timeout=6000)
    stock_dialog.get_by_role("button", name="Xác nhận kho").click()
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=8000)
    expect(page.locator(".adm-table tbody").get_by_text("10", exact=True)).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-08: Orders & Payments tab filters orders and switches reconciliation sub-tab")
def test_admin_orders_filters_and_subtabs_ui_tc_e2e_admin_08(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-payments").click()
    expect(page).to_have_url(re.compile(r"/admin/payments"), timeout=6000)
    expect(page.locator("#adm-order-status-filter")).to_be_visible(timeout=6000)
    expect(page.locator("#adm-payment-status-filter")).to_be_visible(timeout=6000)

    # Filter by status + payment_status without error
    page.select_option("#adm-order-status-filter", "pending")
    page.select_option("#adm-payment-status-filter", "unpaid")
    page.wait_for_timeout(300)

    # Switch to Reconciliation sub-tab
    page.get_by_role("button", name=re.compile(r"Hàng đợi đối soát")).click()
    expect(page.get_by_text("Không có giao dịch nào đang chờ đối soát.")).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-09: 3D/AI Jobs monitor shows storage stats and switches job kinds")
def test_admin_jobs_monitor_ui_tc_e2e_admin_09(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-jobs").click()
    expect(page).to_have_url(re.compile(r"/admin/jobs"), timeout=6000)
    expect(page.get_by_text("Giám sát Hàng đợi 3D & AI")).to_be_visible(timeout=6000)
    expect(page.get_by_text("Tổng dung lượng dữ liệu:")).to_be_visible(timeout=6000)

    # Switch across all 3 job sub-tabs
    page.get_by_role("button", name="Fit / Try-On Jobs").click()
    page.get_by_role("button", name="Tạo Body 3D (MPFB / Analyze)").click()
    page.get_by_role("button", name="Thử đồ từ ảnh (Image Try-On)").click()


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-10: Users tab creates verified user, guards self role change, and opens detail modal")
def test_admin_users_create_and_summary_ui_tc_e2e_admin_10(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-users").click()
    expect(page).to_have_url(re.compile(r"/admin/users"), timeout=6000)

    # Create a new verified user directly via modal
    page.get_by_role("button", name="Tạo tài khoản").click()
    dialog = page.locator('[role="dialog"]')
    expect(dialog).to_be_visible(timeout=6000)

    dialog.locator('input[placeholder="Ví dụ: Nguyễn Văn A"]').fill("Playwright Staff")
    dialog.locator('input[type="email"]').fill("pw.staff@tryon.dev")
    dialog.locator('input[type="password"]').fill("Staff@2026!")
    dialog.get_by_role("button", name="Tạo tài khoản").click()
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=8000)

    # Verify newly created user appears and open user summary modal
    page.locator(".adm-input").first.fill("pw.staff@tryon.dev")
    expect(page.locator(".adm-table tbody").get_by_text("Playwright Staff")).to_be_visible(timeout=6000)
    page.locator('button[aria-label="Chi tiết pw.staff@tryon.dev"]').click()

    summary_dialog = page.locator('[role="dialog"][aria-label="Chi tiết người dùng"]')
    expect(summary_dialog.get_by_role("heading", name="Playwright Staff")).to_be_visible(timeout=6000)
    expect(summary_dialog.get_by_text("Đơn hàng đã mua")).to_be_visible(timeout=6000)
    summary_dialog.locator('button[aria-label="Đóng"]').click()

    # Self role change button for admin@tryon.dev must be disabled
    page.locator(".adm-input").first.fill("admin@tryon.dev")
    expect(page.locator('button[aria-label="Đổi quyền admin@tryon.dev"]')).to_be_disabled(timeout=6000)
