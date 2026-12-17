"""Browser UI E2E tests for Auth & Profile flows using Playwright."""

from __future__ import annotations

import re
import time

import allure
from playwright.sync_api import Page, expect


@allure.epic("UI E2E (Playwright)")
@allure.feature("Authentication UI")
@allure.title("TC-E2E-AUTH-01: Register -> fast redirect to OTP -> verify OTP -> logged in")
def test_register_otp_verify_ui_tc_e2e_auth_01(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    app = e2e_env["app"]
    app.state.email_service.outbox.clear()

    email = "playwright.newuser@tryon.dev"
    page.goto(f"{base}/register", wait_until="networkidle")

    page.fill("#register-name", "Nguyễn Minh Anh")
    page.fill("#register-email", email)
    page.fill("#register-password", "Playwright@2026")
    page.fill("#register-confirm-password", "Playwright@2026")
    page.check("input.vfit-checkbox-input")

    t0 = time.perf_counter()
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(r"/verify-otp"), timeout=5000)
    elapsed_s = time.perf_counter() - t0
    allure.attach(f"{elapsed_s:.3f}s", name="register-to-otp-latency", attachment_type=allure.attachment_type.TEXT)
    assert elapsed_s < 3.0

    # Wait briefly for BackgroundTasks to populate in-memory outbox
    otp_code = None
    for _ in range(30):
        matching = [m for m in app.state.email_service.outbox if m.to_email == email]
        if matching:
            otp_code = matching[-1].otp_code
            break
        time.sleep(0.1)
    assert otp_code is not None, "OTP email was not dispatched to outbox"

    # Submit wrong OTP first -> error toast appears, stays on /verify-otp
    for i, ch in enumerate("000000"):
        page.get_by_test_id(f"otp-digit-{i}").fill(ch)
    page.get_by_test_id("verify-otp-submit-btn").click()
    expect(page.locator('[data-toast-type="error"]').first).to_be_visible(timeout=5000)

    # Submit real OTP -> logs in and redirects to /
    for i, ch in enumerate(otp_code):
        page.get_by_test_id(f"otp-digit-{i}").fill(ch)
    page.get_by_test_id("verify-otp-submit-btn").click()
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)
    expect(page.get_by_text("Nguyễn Minh Anh").first).to_be_visible(timeout=5000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Authentication UI")
@allure.title("TC-E2E-AUTH-02: >4 failed login attempts trigger 423 lockout cooldown badge")
def test_login_lockout_423_ui_tc_e2e_auth_02(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    page.goto(f"{base}/login", wait_until="networkidle")

    target_email = "e2e.user05@tryon.dev"
    for _ in range(5):
        page.fill("#login-email", target_email)
        page.fill("#login-password", "WrongPassword@999")
        with page.expect_response(lambda r: "/api/auth/login" in r.url and r.request.method == "POST"):
            page.click("button[type='submit']")

    expect(page.get_by_test_id("login-cooldown-badge")).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("Profile & Security UI")
@allure.title("TC-E2E-AUTH-03: Profile update, /profile/security reload persistence & password change")
def test_profile_and_security_reload_ui_tc_e2e_auth_03(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    page.goto(f"{base}/login", wait_until="networkidle")

    page.fill("#login-email", "e2e.user06@tryon.dev")
    page.fill("#login-password", "Sample@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)

    page.goto(f"{base}/profile", wait_until="networkidle")
    expect(page.locator("#profile-fullname")).to_be_visible(timeout=5000)
    page.fill("#profile-fullname", "Lê Hoàng Nam")
    page.click("button[type='submit']")
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=5000)

    # Switch to security tab -> URL updates to /profile/security -> F5 keeps tab!
    page.get_by_test_id("profile-tab-security").click()
    expect(page).to_have_url(re.compile(r"/profile/security$"), timeout=5000)
    page.reload(wait_until="networkidle")
    expect(page).to_have_url(re.compile(r"/profile/security$"))
    expect(page.locator("#cp-current")).to_be_visible(timeout=5000)

    page.fill("#cp-current", "Sample@123456")
    page.fill("#cp-new", "NewSecure@2026")
    page.fill("#cp-confirm", "NewSecure@2026")
    page.click("button[type='submit']")
    expect(page.locator('[data-toast-type="success"]').first).to_be_visible(timeout=6000)


@allure.epic("UI E2E (Playwright)")
@allure.feature("RBAC Access Control UI")
@allure.title("TC-E2E-AUTH-04: Standard user visiting /admin sees 403 Forbidden screen")
def test_standard_user_blocked_from_admin_ui_tc_e2e_auth_04(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    page.goto(f"{base}/login", wait_until="networkidle")

    page.fill("#login-email", "user@tryon.dev")
    page.fill("#login-password", "User@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)

    page.goto(f"{base}/admin/overview", wait_until="networkidle")
    expect(page.get_by_text("Không có quyền truy cập (403)")).to_be_visible(timeout=6000)
