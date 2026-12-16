"""Browser UI E2E tests for Admin Console (System & Security, Pagination, URL F5, Vietnamese Search)."""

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
@allure.title("TC-E2E-ADMIN-01: Admin login navigates to standalone /admin/overview with Sidebar & Cache pill")
def test_admin_login_standalone_overview_tc_e2e_admin_01(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    expect(page.locator(".adm-sidebar")).to_be_visible(timeout=6000)
    expect(page.locator(".adm-cache-pill")).to_be_visible(timeout=6000)
    expect(page.get_by_role("heading", name="Tổng quan Kinh doanh")).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-02: 10-per-page pagination on /admin/users persists across F5 reload")
def test_admin_pagination_and_reload_persistence_tc_e2e_admin_02(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-users").click()
    expect(page).to_have_url(re.compile(r"/admin/users\?page=1"), timeout=6000)
    expect(page.locator(".adm-table tbody tr")).to_have_count(10, timeout=6000)

    # Go to page 2 -> URL becomes /admin/users?page=2 -> F5 stays on page 2!
    page.get_by_test_id("admin-users-page-2").click()
    expect(page).to_have_url(re.compile(r"/admin/users\?page=2"), timeout=6000)
    page.wait_for_timeout(400)
    rows_page2 = page.locator(".adm-table tbody tr").count()
    assert 1 <= rows_page2 <= 10

    page.reload(wait_until="networkidle")
    expect(page).to_have_url(re.compile(r"/admin/users\?page=2"), timeout=6000)
    expect(page.locator(".adm-table tbody tr")).to_have_count(rows_page2, timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-03: Vietnamese accent-insensitive search works on Users and Audit Logs")
def test_admin_vietnamese_accent_insensitive_search_tc_e2e_admin_03(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    # Search 'tran chi nguyen' on Users
    page.get_by_test_id("admin-nav-users").click()
    expect(page).to_have_url(re.compile(r"/admin/users"), timeout=6000)
    search_input = page.locator(".adm-input").first
    search_input.fill("tran chi nguyen")
    expect(page.get_by_text("Trần Chí Nguyên")).to_be_visible(timeout=6000)
    expect(page.locator(".adm-table tbody tr")).to_have_count(1, timeout=6000)

    # Search 'dang nhap' on Audit Logs
    page.get_by_test_id("admin-nav-logs").click()
    expect(page).to_have_url(re.compile(r"/admin/logs"), timeout=6000)
    log_search = page.locator(".adm-input").first
    log_search.fill("dang nhap")
    expect(page.locator(".adm-table tbody").get_by_text("Đăng nhập thành công").first).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Admin Console UI")
@allure.title("TC-E2E-ADMIN-04: Admin icon button disables/re-enables user and prevents self-disable")
def test_admin_toggle_user_status_ui_tc_e2e_admin_04(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    _login_as_admin(page, base)

    page.get_by_test_id("admin-nav-users").click()
    expect(page).to_have_url(re.compile(r"/admin/users"), timeout=6000)

    # Self-disable button for admin@tryon.dev must be disabled
    search_input = page.locator(".adm-input").first
    search_input.fill("admin@tryon.dev")
    expect(page.locator(".adm-table tbody tr")).to_have_count(1, timeout=6000)
    self_btn = page.locator('button[aria-label="Khóa admin@tryon.dev"]')
    expect(self_btn).to_be_disabled()

    # Disable & re-enable a normal user
    search_input.fill("e2e.user09@tryon.dev")
    expect(page.locator(".adm-table tbody tr")).to_have_count(1, timeout=6000)

    page.locator('button[aria-label="Khóa e2e.user09@tryon.dev"]').click()
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=6000)
    expect(page.locator(".adm-table tbody").get_by_text("Vô hiệu hóa")).to_be_visible(timeout=6000)

    page.locator('button[aria-label="Kích hoạt e2e.user09@tryon.dev"]').click()
    expect(page.locator(".adm-table tbody").get_by_text("Hoạt động").first).to_be_visible(timeout=6000)
