"""Playwright Browser E2E tests for session features:
- Admin Overview period switcher (day/week/month/year) & revenue/orders line charts
- Admin Vouchers CRUD, Admin Returns tab, Admin Reviews tab
- Customer /favorites route, ProductDetailModal (Buy Now + Reviews), Redesigned Profile (4 tabs)
"""

from __future__ import annotations

import re

import allure
from playwright.sync_api import Page, expect


def _login(page: Page, base: str, email: str, password: str, expected_url: str) -> None:
    page.goto(f"{base}/login", wait_until="networkidle")
    page.fill("#login-email", email)
    page.fill("#login-password", password)
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(expected_url), timeout=12000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Commerce & Dashboard")
@allure.title("TC-E2E-SESSION-01: Admin Overview line charts, Vouchers CRUD, Returns & Reviews tabs")
def test_admin_dashboard_vouchers_returns_reviews_tc_e2e_session_01(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login(page, base, "admin@tryon.dev", "Admin@123456", r"/admin/overview")

    # 1. Overview Period switcher & Line Chart SVG visible
    expect(page.locator(".adm-line-chart-svg")).to_be_visible(timeout=8000)
    page.get_by_test_id("admin-period-month").click()
    expect(page.get_by_test_id("admin-period-month")).to_have_attribute("aria-selected", "true")
    page.get_by_role("button", name="Lượt mua").click()
    expect(page.locator(".adm-line-chart-svg")).to_be_visible(timeout=5000)

    # 2. Admin Vouchers tab: create a new voucher
    page.get_by_test_id("admin-nav-vouchers").click()
    expect(page).to_have_url(re.compile(r"/admin/vouchers"), timeout=6000)
    expect(page.get_by_test_id("admin-vouchers")).to_be_visible(timeout=6000)
    page.get_by_role("button", name="Tạo mã mới").click()
    page.locator("input[placeholder*='SALE20']").fill("E2EPLAY15")
    page.get_by_role("button", name="Tạo mã giảm giá").click()
    expect(page.get_by_test_id("admin-vouchers").get_by_text("E2EPLAY15", exact=True)).to_be_visible(timeout=8000)

    # 3. Admin Returns tab loads cleanly
    page.get_by_test_id("admin-nav-returns").click()
    expect(page).to_have_url(re.compile(r"/admin/returns"), timeout=6000)
    expect(page.get_by_test_id("admin-returns")).to_be_visible(timeout=6000)

    # 4. Admin Reviews tab loads cleanly
    page.get_by_test_id("admin-nav-reviews").click()
    expect(page).to_have_url(re.compile(r"/admin/reviews"), timeout=6000)
    expect(page.get_by_test_id("admin-reviews")).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Customer Favorites, Product Modal & Profile")
@allure.title("TC-E2E-SESSION-02: /favorites route, ProductDetailModal Buy Now + Reviews, Redesigned Profile")
def test_customer_favorites_modal_and_profile_tc_e2e_session_02(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login(page, base, "user@tryon.dev", "User@123456", r"/")

    # 1. Heart icon navigates to /favorites with real DB count (0 initially)
    page.get_by_role("button", name=re.compile(r"Danh sách yêu thích")).click()
    expect(page).to_have_url(re.compile(r"/favorites"), timeout=6000)
    expect(page.get_by_role("tab", name=re.compile(r"Yêu thích \(0\)"))).to_have_attribute("aria-selected", "true")

    # 2. Switch to All products & open ProductDetailModal -> verify Buy Now + Reviews section
    page.get_by_role("tab", name=re.compile(r"Tất cả \(\d+\)")).click()
    expect(page).to_have_url(re.compile(r"/catalog"), timeout=6000)
    first_card = page.locator("article").first
    expect(first_card).to_be_visible(timeout=10000)
    first_card.get_by_role("button", name="Chi tiết", exact=True).click()
    expect(page.get_by_test_id("pdm-buy-now-btn")).to_be_visible(timeout=6000)
    expect(page.get_by_test_id("pdm-reviews-section")).to_be_visible(timeout=6000)
    page.keyboard.press("Escape")

    # 3. Redesigned Profile page: verify all 4 tabs work cleanly
    page.goto(f"{base}/profile", wait_until="networkidle")
    expect(page.get_by_test_id("profile-tab-info")).to_be_visible(timeout=6000)
    page.get_by_test_id("profile-tab-security").click()
    expect(page).to_have_url(re.compile(r"/profile/security"), timeout=6000)
    page.get_by_test_id("profile-tab-orders").click()
    expect(page).to_have_url(re.compile(r"/profile/orders"), timeout=6000)
    page.get_by_test_id("profile-tab-reviews").click()
    expect(page).to_have_url(re.compile(r"/profile/reviews"), timeout=6000)
