"""Browser E2E tests for Garment 2D-to-3D generation flow (CORS, Auth, Polling, GLB binary)."""

from __future__ import annotations

import base64
from io import BytesIO
import re

import allure
from PIL import Image
from playwright.sync_api import Page, expect


def _sample_png_base64() -> str:
    buf = BytesIO()
    Image.new("RGB", (512, 640), (40, 110, 190)).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


@allure.epic("UI E2E (Playwright)")
@allure.feature("Garment 2D-to-3D Generation")
@allure.title("TC-E2E-G3D-01: Authenticated browser upload -> poll job -> download valid GLB model")
def test_garment3d_browser_upload_poll_glb_tc_e2e_g3d_01(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    api = e2e_env["backend_url"]
    console_errors: list[str] = []
    page.on("pageerror", lambda err: console_errors.append(str(err)))

    # 1. Login via UI so real JWT token is stored in localStorage
    page.goto(f"{base}/login", wait_until="networkidle")
    page.fill("#login-email", "user@tryon.dev")
    page.fill("#login-password", "User@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)

    # 2. Navigate to /try-on (Outfit Try-On & 2D-to-3D workspace)
    page.goto(f"{base}/try-on", wait_until="networkidle")

    # 3. Execute real browser multipart upload + poll + GLB fetch using stored JWT (verifies CORS + Auth)
    png_b64 = _sample_png_base64()
    result = page.evaluate(
        """async ({ apiUrl, pngB64 }) => {
            const token = localStorage.getItem('vfit_auth_token');
            const binary = atob(pngB64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], { type: 'image/png' });
            const fd = new FormData();
            fd.append('front', blob, 'shirt_front.png');
            fd.append('garment_type', 'tshirt');

            const createRes = await fetch(`${apiUrl}/garment3d/generations`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd,
            });
            const created = await createRes.json();
            const jobRes = await fetch(`${apiUrl}${created.poll_url}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            const job = await jobRes.json();
            const genRes = await fetch(`${apiUrl}${job.result_url}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            const gen = await genRes.json();
            const glbRes = await fetch(`${apiUrl}${gen.assets.glb_url}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            const glbBuf = new Uint8Array(await glbRes.arrayBuffer());
            const magic = String.fromCharCode(glbBuf[0], glbBuf[1], glbBuf[2], glbBuf[3]);
            return {
                createStatus: createRes.status,
                jobStatus: job.status,
                glbStatus: glbRes.status,
                glbLength: glbBuf.length,
                magic,
            };
        }""",
        {"apiUrl": api, "pngB64": png_b64},
    )

    assert result["createStatus"] == 202
    assert result["jobStatus"] == "completed"
    assert result["glbStatus"] == 200
    assert result["glbLength"] > 100
    assert result["magic"] == "glTF"
    assert console_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Garment 2D-to-3D Generation")
@allure.title("TC-E2E-G3D-02: Invalid non-image upload from browser rejected cleanly without crash")
def test_garment3d_browser_invalid_upload_rejected_tc_e2e_g3d_02(page: Page, e2e_env: dict) -> None:
    base = e2e_env["frontend_url"]
    api = e2e_env["backend_url"]

    page.goto(f"{base}/login", wait_until="networkidle")
    page.fill("#login-email", "user@tryon.dev")
    page.fill("#login-password", "User@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)

    status = page.evaluate(
        """async ({ apiUrl }) => {
            const token = localStorage.getItem('vfit_auth_token');
            const fd = new FormData();
            fd.append('front', new Blob(['not-an-image-file'], { type: 'text/plain' }), 'malicious.txt');
            const res = await fetch(`${apiUrl}/garment3d/generations`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd,
            });
            return res.status;
        }""",
        {"apiUrl": api},
    )
    assert status in {400, 415, 422}
