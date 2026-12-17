"""Browser UI E2E tests (Playwright) covering all Virtual Try-On flows (TC-E2E-TRYON-01..07).

Covers:
- Model Builder (/model): presets, validation, local reference photo, body generation & redirect.
- Catalog -> Outfit Dock -> Product Detail + AI Size Advisor -> /try-on handoff.
- 3D Fitting Room (/try-on): empty-body gate, Top + Bottom + 3D Shoes try-on, real Fit Engine v2
  evaluation, preference override, brand comparison, quick size switcher, AI Size Advisor modal,
  AI Stylist (Shimeji) real /api/v1/ai/chat, 3D Viewer HUD/Settings/Heatmap/Bare-body/Remove-all.
- Studio -> AR Live Mirror (/ar-tryon): outfit handoff, engine/mode switching, real Fit v2 scoring,
  and graceful camera-denied fallback (Zero-Crash).
- Try-On History (/history): stats, search/category filters, 3D inspection dialog, retry & clear.

Heavy Blender/MPFB mesh jobs are stubbed via Playwright route interception returning real fixture
GLBs (/api/assets/body-<id>.glb and /api/assets/mock-tshirt.glb), while Auth, Catalog, Favorites,
Fit Engine v2, AI Stylist chat, WebGL 3D Viewer, and History execute end-to-end against e2e_env.
"""

from __future__ import annotations

import json
import re
import shutil
import uuid
from io import BytesIO
from pathlib import Path

import allure
import pytest
from PIL import Image
from playwright.sync_api import Page, Route, expect
from sqlalchemy import select

from backend.db.models import ResourceOwnerRecord, UserRecord
from body.fit_measurements import extend_body_parameters

PROJECT_ROOT = Path(__file__).resolve().parents[3]
E2E_BODY_ID = "e2e00000000000000000000000000001"
BODY_STORAGE_KEY = "tryon.mpfb.body_id"
STUDIO_AR_KEY = "vfit.studio_ar_outfit"


def _default_body_parameters() -> dict:
    return extend_body_parameters(
        {
            "height_cm": 170,
            "weight_kg": 65,
            "age": 25,
            "gender": "male",
            "skin_color": "#b8b8b8",
            "measurements_cm": {
                "shoulder_width_cm": 44,
                "chest_cm": 96,
                "waist_cm": 80,
                "hip_cm": 96,
                "inseam_cm": 78,
            },
            "proportions": {
                "shoulder_width": 0.5,
                "waist": 0.5,
                "hips": 0.5,
                "chest": 0.5,
                "leg_length": 0.5,
                "arm_length": 0.5,
                "muscle_tone": 0.5,
                "belly": 0.5,
                "buttocks": 0.5,
            },
        },
        refresh_estimates=True,
    )


@pytest.fixture(scope="module")
def seeded_tryon_body(e2e_env: dict) -> dict:
    """Seed one valid MPFB body record + managed GLB asset owned by user@tryon.dev in e2e_env."""
    app = e2e_env["app"]
    storage = app.state.storage
    params = _default_body_parameters()

    with app.state.sessions() as session:
        user = session.scalar(select(UserRecord).where(UserRecord.email == "user@tryon.dev"))
        assert user is not None, "Standard demo user@tryon.dev must be seeded by e2e_env"
        user_id = user.id

    if storage.bodies.get(E2E_BODY_ID) is None:
        fixture_glb = PROJECT_ROOT / "backend" / "fixtures" / "assets" / "mock-body.glb"
        managed_dir = storage.settings.managed_asset_dir.resolve()
        managed_dir.mkdir(parents=True, exist_ok=True)
        target_glb = managed_dir / f"body-{E2E_BODY_ID}.glb"
        shutil.copyfile(fixture_glb, target_glb)
        storage.register_mpfb_body(
            E2E_BODY_ID,
            target_glb,
            metadata={"height_cm": 170, "parameters": params},
        )

    with app.state.sessions.begin() as session:
        existing_owner = session.get(ResourceOwnerRecord, ("body", E2E_BODY_ID))
        if existing_owner is None:
            session.add(
                ResourceOwnerRecord(
                    resource_type="body",
                    resource_id=E2E_BODY_ID,
                    user_id=user_id,
                )
            )

    return {"body_id": E2E_BODY_ID, "user_id": user_id, "parameters": params}


def _make_png_bytes(width: int = 128, height: int = 192) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (width, height), (64, 130, 210)).save(buf, format="PNG")
    return buf.getvalue()


def _login_as_user(page: Page, base: str) -> None:
    page.goto(f"{base}/login", wait_until="networkidle")
    page.fill("#login-email", "user@tryon.dev")
    page.fill("#login-password", "User@123456")
    page.click("button[type='submit']")
    expect(page).to_have_url(re.compile(rf"^{re.escape(base)}/?$"), timeout=10000)


def _reset_tryon_client_state(page: Page, body_id: str | None = None) -> None:
    page.evaluate(
        """({ bodyKey, bodyId, studioArKey }) => {
            window.sessionStorage.removeItem('tryon.outfit.v1');
            window.sessionStorage.removeItem('vfit_tryon_history');
            window.sessionStorage.removeItem('vfit_outfit_dock');
            window.localStorage.removeItem(studioArKey);
            window.localStorage.removeItem('vfit_outfit_dock');
            if (bodyId) {
                window.localStorage.setItem(bodyKey, bodyId);
            } else {
                window.localStorage.removeItem(bodyKey);
            }
        }""",
        {"bodyKey": BODY_STORAGE_KEY, "bodyId": body_id, "studioArKey": STUDIO_AR_KEY},
    )


def _install_blender_job_stubs(page: Page, body_id: str, body_parameters: dict) -> dict:
    """Stub only Blender background job creation/polling; keep real DB, Fit v2, AI & GLB routes."""
    state: dict = {"generate_calls": [], "clothing_calls": [], "jobs": {}}

    def _json_response(route: Route, status: int, data: dict) -> None:
        route.fulfill(
            status=status,
            content_type="application/json",
            body=json.dumps({"data": data, "error": None}),
        )

    def handle_generate(route: Route) -> None:
        payload = route.request.post_data_json or {}
        state["generate_calls"].append(payload)
        job_id = body_id
        state["jobs"][job_id] = {
            "job_id": job_id,
            "body_id": body_id,
            "action": "body",
            "status": "completed",
            "source_id": None,
            "asset_url": f"/api/assets/body-{body_id}.glb",
            "error": None,
            "method": "blender_mpfb",
            "source": "module",
            "parameters": body_parameters,
        }
        _json_response(
            route,
            202,
            {
                "job_id": job_id,
                "body_id": body_id,
                "action": "body",
                "status": "pending",
                "source_id": None,
                "asset_url": None,
                "error": None,
                "method": "blender_mpfb",
                "source": "module",
            },
        )

    def handle_clothing(route: Route) -> None:
        payload = route.request.post_data_json or {}
        state["clothing_calls"].append(payload)
        job_id = uuid.uuid4().hex
        state["jobs"][job_id] = {
            "job_id": job_id,
            "body_id": body_id,
            "action": "clothing",
            "status": "completed",
            "source_id": body_id,
            "asset_url": "/api/assets/mock-tshirt.glb",
            "error": None,
            "method": "blender_mpfb",
            "source": "module",
        }
        _json_response(
            route,
            202,
            {
                "job_id": job_id,
                "body_id": body_id,
                "action": "clothing",
                "status": "pending",
                "source_id": body_id,
                "asset_url": None,
                "error": None,
                "method": "blender_mpfb",
                "source": "module",
            },
        )

    def handle_job_poll(route: Route) -> None:
        job_id = route.request.url.rstrip("/").split("/")[-1]
        job = state["jobs"].get(job_id)
        if job is None:
            route.continue_()
            return
        _json_response(route, 200, job)

    page.route("**/api/body-builder/generate", handle_generate)
    page.route("**/api/body-builder/clothing", handle_clothing)
    page.route("**/api/body-builder/jobs/*", handle_job_poll)
    return state


def _ensure_favorite_products(page: Page, api_url: str, product_ids: list[str]) -> None:
    """Ensure given DB product IDs are in the authenticated user's favorites."""
    page.evaluate(
        """async ({ apiUrl, productIds }) => {
            const token = window.localStorage.getItem('vfit_auth_token');
            const headers = { Authorization: `Bearer ${token}` };
            const currentRes = await fetch(`${apiUrl}/api/v1/favorites`, { headers });
            const currentJson = await currentRes.json();
            const existing = new Set(currentJson?.data?.product_ids ?? []);
            for (const pid of productIds) {
                if (!existing.has(pid)) {
                    await fetch(`${apiUrl}/api/v1/favorites/${encodeURIComponent(pid)}/toggle`, {
                        method: 'POST',
                        headers,
                    });
                }
            }
        }""",
        {"apiUrl": api_url, "productIds": product_ids},
    )


def _open_tryon_with_first_tshirt_and_apply(page: Page, base: str) -> str:
    """Navigate via Catalog -> first T-shirt 'Thử 3D' -> apply on /try-on; returns product name."""
    page.goto(f"{base}/catalog", wait_until="networkidle")
    expect(page.locator("article.ds-product-card").first).to_be_visible(timeout=10000)
    page.get_by_role("tab", name="Áo thun").click()
    first_card = page.locator("article.ds-product-card").first
    expect(first_card).to_be_visible(timeout=8000)
    product_name = first_card.locator("button.ds-product-title-btn").inner_text().strip()
    first_card.get_by_role("button", name="Thử 3D").click()

    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=10000)
    expect(page.locator(".outfit-page.neo-fit-mode")).to_be_visible(timeout=10000)
    expect(page.locator(".vfit-rail-slot.filled").first).to_be_visible(timeout=8000)

    page.locator("button.vfit-rail-tryon-btn").click()
    expect(page.locator("aside.vfit-floating-assessment-panel")).to_be_visible(timeout=15000)
    return product_name


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: Model Builder")
@allure.title("TC-E2E-TRYON-01: Model Builder presets, measurement bounds, photo validation & generate redirect")
def test_model_builder_presets_validation_photo_and_generate_tc_e2e_tryon_01(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-01
    Target: /model preset selection, range validation, reference photo preview/error, and body creation.
    Expected: Invalid file shows alert, out-of-range height disables submit, valid submit saves body_id
    and redirects to /try-on studio without uncaught page errors.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=None)
    stub_state = _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    page.goto(f"{base}/model", wait_until="networkidle")
    expect(page.get_by_role("heading", name="Tạo & tùy chỉnh Model 3D theo số đo")).to_be_visible(timeout=8000)

    # 1. Local reference photo validation: invalid type rejected, valid PNG previewed
    file_input = page.locator("section.outfit-photo input[type='file']")
    file_input.set_input_files(
        {"name": "invalid.txt", "mimeType": "text/plain", "buffer": b"not-an-image"}
    )
    expect(page.locator("p.outfit-error[role='alert']")).to_contain_text("JPEG, PNG hoặc WebP", timeout=5000)

    file_input.set_input_files(
        {"name": "reference.png", "mimeType": "image/png", "buffer": _make_png_bytes()}
    )
    expect(page.locator("img[alt='Ảnh cá nhân đã chọn']")).to_be_visible(timeout=5000)

    # 2. Preset selection & out-of-range height validation
    page.get_by_role("button", name="Nam cao", exact=True).click()
    height_input = page.locator("input[type='number'][min='140'][max='210']")
    expect(height_input).to_have_value("180")

    submit_btn = page.get_by_role("button", name="Lưu & sử dụng Model này")
    height_input.fill("120")
    expect(submit_btn).to_be_disabled()

    page.get_by_role("button", name="Mặc định", exact=True).click()
    expect(height_input).to_have_value("170")
    expect(submit_btn).to_be_enabled()

    # 3. Submit model generation -> polls stubbed Blender job -> persists body_id -> redirects to /try-on
    submit_btn.click()
    expect(page.locator(".ds-alert--success")).to_be_visible(timeout=10000)
    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=15000)
    expect(page.locator(".outfit-page.neo-fit-mode")).to_be_visible(timeout=10000)

    stored_body_id = page.evaluate("() => window.localStorage.getItem('tryon.mpfb.body_id')")
    assert stored_body_id == body_id
    assert len(stub_state["generate_calls"]) == 1
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: Catalog & Outfit Dock")
@allure.title("TC-E2E-TRYON-02: Catalog filter, favorite, detail AI size advisor, outfit dock & auto try-on")
def test_catalog_favorite_dock_detail_and_handoff_to_tryon_tc_e2e_tryon_02(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-02
    Target: /catalog discovery -> favorite -> detail modal AI Size Advisor -> Top+Bottom Outfit Dock
    -> OutfitConfirmationModal -> auto-triggered try-on on /try-on.
    Expected: Dock shows AI pairing score, AI Size Advisor returns real Fit v2 ranking, and confirming
    outfit opens /try-on with both garments loaded and Fit Matrix rendered.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=body_id)
    stub_state = _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    page.goto(f"{base}/catalog", wait_until="networkidle")
    expect(page.locator("article.ds-product-card").first).to_be_visible(timeout=10000)

    # 1. Pick a T-shirt -> favorite -> add to Outfit Dock
    page.get_by_role("tab", name="Áo thun").click()
    first_tee = page.locator("article.ds-product-card").first
    expect(first_tee).to_be_visible(timeout=8000)

    fav_btn = first_tee.locator("button.cat-fav-btn")
    if fav_btn.get_attribute("aria-pressed") != "true":
        fav_btn.click()
        expect(fav_btn).to_have_attribute("aria-pressed", "true", timeout=6000)

    first_tee.locator("button.cat-card-mini-btn", has_text="Khay phối").click()
    dock_bar = page.locator("aside[aria-label='Khay phối đồ']")
    expect(dock_bar).to_be_visible(timeout=6000)

    # 2. Switch to Pants -> add to Outfit Dock -> verify AI Pairing score appears in Dock
    page.get_by_role("tab", name="Quần").click()
    first_pants = page.locator("article.ds-product-card").first
    expect(first_pants).to_be_visible(timeout=8000)
    first_pants.locator("button.cat-card-mini-btn", has_text="Khay phối").click()
    expect(dock_bar).to_contain_text(re.compile(r"✨\s*\d+%"), timeout=6000)
    expect(dock_bar.get_by_role("button", name=re.compile(r"THỬ 3D \(2\)"))).to_be_visible(timeout=6000)

    # 3. Open Product Detail Modal -> open AI Size Advisor -> run real Fit v2 calculation -> close modals
    first_pants.get_by_role("button", name="Chi tiết").click()
    detail_dialog = page.locator("div.pdm-dialog[role='dialog']")
    expect(detail_dialog).to_be_visible(timeout=8000)

    detail_dialog.get_by_role("button", name="Tư vấn size AI").click()
    advisor_dialog = page.locator("section.fit-size-advisor[role='dialog']")
    expect(advisor_dialog).to_be_visible(timeout=6000)
    advisor_dialog.get_by_role("button", name="Tính gợi ý").click()
    expect(advisor_dialog.locator("ol.fit-size-advisor__ranked-sizes li").first).to_be_visible(timeout=10000)
    advisor_dialog.locator("button.fit-size-advisor__close").click()
    expect(advisor_dialog).to_be_hidden(timeout=5000)

    detail_dialog.locator("button.pdm-close-btn").click()
    expect(detail_dialog).to_be_hidden(timeout=5000)

    # 4. Confirm outfit in OutfitConfirmationModal -> auto-redirect & auto-apply in /try-on
    dock_bar.get_by_role("button", name=re.compile(r"THỬ 3D \(2\)")).click()
    expect(page.get_by_role("heading", name=re.compile(r"Xác Nhận Set Đồ Thử 3D"))).to_be_visible(timeout=6000)
    expect(page.get_by_text("ĐÁNH GIÁ PHỐI ĐỒ AI STYLIST")).to_be_visible(timeout=6000)

    page.get_by_role("button", name=re.compile(r"XÁC NHẬN & VÀO THỬ NGAY")).click()
    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=10000)
    expect(page.locator(".vfit-rail-slot.filled")).to_have_count(2, timeout=10000)
    expect(page.locator("aside.vfit-floating-assessment-panel")).to_be_visible(timeout=20000)
    assert len(stub_state["clothing_calls"]) >= 2
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: 3D Fitting Room & Fit Engine v2")
@allure.title("TC-E2E-TRYON-03: Empty-body gate, multi-slot try-on (Top+Bottom+3D Shoes), Fit v2 & Brand Compare")
def test_tryon_studio_empty_gate_apply_fit_v2_and_brand_compare_tc_e2e_tryon_03(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-03
    Target: /try-on empty-body prompt, Cyber Wardrobe selection (Top + Bottom + Procedural 3D Shoes),
    real Fit v2 scoring, preference re-evaluation, brand size comparison, and slot tab switching.
    Expected: Real /api/fit/v2/evaluate and /api/fit/v2/compare return HTTP 200 with numeric scores
    and Ease Matrix rows rendered on screen.
    """
    base = e2e_env["frontend_url"]
    api = e2e_env["backend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)

    # Part A: Empty-body gate redirects cleanly to /model
    _reset_tryon_client_state(page, body_id=None)
    page.goto(f"{base}/try-on", wait_until="networkidle")
    expect(page.get_by_text("Chưa Có Model Cơ Thể 3D")).to_be_visible(timeout=8000)
    page.get_by_role("button", name=re.compile(r"Tạo Model 3D Ngay")).click()
    expect(page).to_have_url(re.compile(r"/model$"), timeout=8000)

    # Part B: Seed favorites + body_id -> open /try-on -> pick Top + Bottom + 3D Shoes -> apply
    _reset_tryon_client_state(page, body_id=body_id)
    _ensure_favorite_products(page, api, ["coolmate-compact-tee", "coolmate-daily-pants"])
    _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    # Also put procedural 3D sneakers into session outfit via Catalog 'Giày 3D' dock?
    # Better: pick Top & Bottom from Cyber Wardrobe, and open /catalog to add 3D Shoes via dock first.
    page.goto(f"{base}/catalog", wait_until="networkidle")
    expect(page.locator("article.ds-product-card").first).to_be_visible(timeout=10000)
    page.get_by_role("tab", name="Giày 3D").click()
    first_shoe = page.locator("article.ds-product-card").first
    expect(first_shoe).to_be_visible(timeout=8000)
    first_shoe.get_by_role("button", name="Thử 3D").click()

    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=10000)
    expect(page.locator(".outfit-page.neo-fit-mode")).to_be_visible(timeout=10000)

    # Select Top from Cyber Wardrobe
    page.locator("button.vfit-main-cat-btn", has_text="Tops").click()
    expect(page.locator(".vfit-wardrobe-card-square").first).to_be_visible(timeout=8000)
    page.locator(".vfit-wardrobe-card-square").first.click()

    # Select Bottom from Cyber Wardrobe
    page.locator("button.vfit-main-cat-btn", has_text="Bottoms").click()
    expect(page.locator(".vfit-wardrobe-card-square").first).to_be_visible(timeout=8000)
    page.locator(".vfit-wardrobe-card-square").first.click()

    # Confirm 3 slots filled (Top + Bottom + 3D Shoes) and apply
    expect(page.locator(".vfit-rail-slot.filled")).to_have_count(3, timeout=8000)
    page.locator("button.vfit-rail-tryon-btn").click()

    panel = page.locator("aside.vfit-floating-assessment-panel")
    expect(panel).to_be_visible(timeout=20000)
    expect(page.locator("div[aria-label='Model 3D, kéo để xoay và cuộn để phóng to'] canvas")).to_be_visible(
        timeout=10000
    )

    # Verify real numeric Fit v2 score
    score_el = panel.locator(".vfit-fit-dial-circle .score-num")
    expect(score_el).to_have_text(re.compile(r"^\d+(\.\d+)?$"), timeout=10000)

    # Expand Fit details -> verify Ease Matrix, change preference to 'slim', re-evaluate, and Compare Brands
    fit_details = panel.locator("details.vfit-fit-details")
    fit_details.locator("summary", has_text="Chi tiết số đo, chất liệu và so sánh size").click()
    expect(fit_details.locator(".vfit-zone-matrix .vfit-zone-row").first).to_be_visible(timeout=6000)

    measurement_details = fit_details.locator("details", has_text="Số đo dùng để đánh giá fit")
    measurement_details.locator("summary", has_text="Số đo dùng để đánh giá fit").click()
    measurement_details.locator("label", has_text="Gu mặc").locator("select").select_option("slim")
    with page.expect_response(lambda r: "/api/fit/v2/evaluate" in r.url and r.status == 200):
        measurement_details.get_by_role("button", name="Đánh giá theo số đo").click()

    with page.expect_response(lambda r: "/api/fit/v2/compare" in r.url and r.status == 200):
        fit_details.get_by_role("button", name="So sánh size các hãng").click()
    expect(fit_details).to_contain_text("Coolmate", timeout=8000)

    # Switch assessment tab to Bottom (Quần) and verify pants sizes appear
    panel.locator("button.vfit-panel-garment-tab", has_text="Quần").click()
    expect(panel.locator(".vfit-fit-dial-circle .score-num")).to_have_text(re.compile(r"^\d+(\.\d+)?$"), timeout=8000)
    expect(panel.locator(".vfit-quick-size-pills .vfit-size-pill").first).to_be_visible(timeout=6000)
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: Size Switch, AI Size Advisor & AI Stylist")
@allure.title("TC-E2E-TRYON-04: Quick size switcher, AI Size Advisor modal apply & Shimeji AI Stylist chat")
def test_tryon_quick_size_switch_ai_advisor_and_stylist_chat_tc_e2e_tryon_04(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-04
    Target: Quick size switch pill -> AI Size Advisor calculation & apply -> AI Stylist 3-posture chat.
    Expected: Size pills re-apply and update topbar chip; AI Size Advisor applies recommended size;
    Shimeji AI Stylist receives real HTTP 200 from /api/v1/ai/chat and displays bot response.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=body_id)
    _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    _open_tryon_with_first_tshirt_and_apply(page, base)
    panel = page.locator("aside.vfit-floating-assessment-panel")

    # 1. Quick Size Switcher: switch from current active size to 'L'
    size_l_btn = panel.locator(".vfit-quick-size-pills button.vfit-size-pill", has_text=re.compile(r"^L$"))
    if "active" not in (size_l_btn.get_attribute("class") or ""):
        with page.expect_response(lambda r: "/api/fit/v2/evaluate" in r.url and r.status == 200):
            size_l_btn.click()
    expect(size_l_btn).to_have_class(re.compile(r"\bactive\b"), timeout=15000)
    expect(page.locator(".vfit-outfit-chips")).to_contain_text("(L)", timeout=8000)

    # 2. AI Size Advisor Modal -> calculate with 'oversized' -> click 'Mặc size này'
    panel.get_by_role("button", name=re.compile(r"AI Gợi Ý Size Thông Minh")).click()
    advisor = page.locator("section.fit-size-advisor[role='dialog']")
    expect(advisor).to_be_visible(timeout=6000)
    advisor.locator("select").select_option("oversized")
    with page.expect_response(lambda r: "/api/fit/v2/evaluate" in r.url and r.status == 200):
        advisor.get_by_role("button", name="Tính gợi ý").click()

    ranked_first = advisor.locator("ol.fit-size-advisor__ranked-sizes li").first
    expect(ranked_first).to_be_visible(timeout=10000)
    ranked_first.get_by_role("button", name="Mặc size này").click()
    expect(advisor).to_be_hidden(timeout=6000)
    expect(panel.locator(".vfit-fit-dial-circle .score-num")).to_have_text(re.compile(r"^\d+(\.\d+)?$"), timeout=15000)

    # 3. AI Stylist 3-posture analysis (Shimeji calls real /api/v1/ai/chat)
    with page.expect_response(lambda r: "/api/v1/ai/chat" in r.url and r.status == 200):
        panel.get_by_role("button", name=re.compile(r"Cảm Giác Mặc 3 Tư Thế")).click()

    bubble = page.locator(".vfit-shimeji-bubble")
    expect(bubble).to_be_visible(timeout=10000)
    expect(bubble.locator(".vfit-bubble-msg-bubble.bot").last).to_be_visible(timeout=10000)
    assert len(bubble.locator(".vfit-bubble-msg-bubble.bot").last.inner_text().strip()) > 10
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: 3D Viewer HUD & Studio Controls")
@allure.title("TC-E2E-TRYON-05: 3D Viewer camera HUD, Studio settings, Heatmap, Bare body & Remove all")
def test_tryon_3d_viewer_hud_settings_heatmap_and_remove_all_tc_e2e_tryon_05(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-05
    Target: Interactive 3D Viewer HUD camera presets, Settings popover, Heatmap/Bare toggles,
    panel collapse/expand, and Remove All ('Cởi hết').
    Expected: Every control updates state cleanly without WebGL or JS page errors.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=body_id)
    _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    _open_tryon_with_first_tshirt_and_apply(page, base)

    # 1. Camera HUD presets & 360 rotation toggle
    camera_hud = page.locator(".vfit-viewer-hud-camera")
    expect(camera_hud).to_be_visible(timeout=8000)
    camera_hud.get_by_role("button", name=re.compile(r"Áo")).click()
    camera_hud.get_by_role("button", name=re.compile(r"Quần")).click()
    camera_hud.get_by_role("button", name=re.compile(r"Toàn thân")).click()

    rotate_btn = camera_hud.locator("button[title='Tự động xoay 360 độ']")
    rotate_btn.click()
    expect(rotate_btn).to_contain_text("Dừng", timeout=5000)
    rotate_btn.click()
    expect(rotate_btn).to_contain_text("360°", timeout=5000)

    # 2. Studio Settings popover -> toggle decor option -> reset default -> close
    page.locator("button.vfit-hud-btn-settings").click()
    popover = page.locator(".vfit-viewer-settings-popover")
    expect(popover).to_be_visible(timeout=5000)
    popover.get_by_role("button", name=re.compile(r"Trang trí Model")).click()
    laser_checkbox = popover.locator("label", has_text="Laser quét dọc").locator("input[type='checkbox']")
    laser_checkbox.click()
    popover.locator("button.vfit-settings-reset-btn").click()
    popover.locator("button.vfit-settings-close-btn").click()
    expect(popover).to_be_hidden(timeout=5000)

    # 3. Bottom capsule: Heatmap legend toggle & Bare-body toggle
    capsule = page.locator(".vfit-bottom-command-capsule")
    heatmap_btn = capsule.get_by_role("button", name=re.compile(r"Heatmap"))
    heatmap_btn.click()
    expect(heatmap_btn).to_have_class(re.compile(r"\bactive\b"), timeout=5000)
    expect(page.get_by_text("Vừa vặn:")).to_be_visible(timeout=5000)

    bare_btn = capsule.get_by_role("button", name=re.compile(r"Mộc"))
    bare_btn.click()
    expect(bare_btn).to_have_class(re.compile(r"\bactive\b"), timeout=5000)
    expect(page.get_by_text("Vừa vặn:")).to_be_hidden(timeout=5000)
    bare_btn.click()
    expect(bare_btn).not_to_have_class(re.compile(r"\bactive\b"), timeout=5000)

    # 4. Collapse & reopen Left Fit Matrix drawer and Right Cyber Wardrobe
    page.locator("aside.vfit-floating-assessment-panel button.vfit-panel-toggle-btn").click()
    reopen_left = page.locator("button.vfit-floating-left-collapsed-btn")
    expect(reopen_left).to_be_visible(timeout=5000)
    reopen_left.click()
    expect(page.locator("aside.vfit-floating-assessment-panel")).to_be_visible(timeout=5000)

    page.locator("section.vfit-cyber-wardrobe button.vfit-panel-toggle-btn").click()
    reopen_right = page.locator(".vfit-cyber-wardrobe-collapsed-strip")
    expect(reopen_right).to_be_visible(timeout=5000)
    reopen_right.click()
    expect(page.locator("section.vfit-cyber-wardrobe")).to_be_visible(timeout=5000)

    # 5. Remove All ('Cởi hết') clears worn chips & hides assessment panel
    page.locator("button.vfit-btn-remove-all-topbar").click()
    expect(page.locator(".vfit-outfit-chips")).to_contain_text("Chưa mặc trang phục nào", timeout=6000)
    expect(page.locator("aside.vfit-floating-assessment-panel")).to_be_hidden(timeout=6000)
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: AR Live Mirror")
@allure.title("TC-E2E-TRYON-06: Studio -> AR Mirror handoff, engine/mode switches, Fit v2 & camera-denied fallback")
def test_studio_to_ar_live_mirror_controls_fit_and_camera_fallback_tc_e2e_tryon_06(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-06
    Target: /try-on -> 'Soi Gương AR Live' -> /ar-tryon handoff, mode/engine switches, real Fit v2
    evaluation in AR sidebar, and Zero-Crash fallback when camera permission is denied.
    Expected: Outfit transfers via localStorage, AR Fit evaluation displays numeric score, denied
    camera shows status alert cleanly, and navigation back to /try-on succeeds.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=body_id)
    _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    _open_tryon_with_first_tshirt_and_apply(page, base)

    # 1. Jump from 3D Studio to AR Live Mirror
    page.locator("button.vfit-btn-cyber-ar-live").click()
    expect(page).to_have_url(re.compile(r"/ar-tryon$"), timeout=10000)
    expect(page.get_by_text("Gương Thử Đồ AR Live")).to_be_visible(timeout=8000)
    expect(page.get_by_text("STANDBY")).to_be_visible(timeout=6000)

    transferred = page.evaluate("() => window.localStorage.getItem('vfit.studio_ar_outfit')")
    assert transferred is not None and body_id in transferred

    # 2. Evaluate real Fit v2 inside AR sidebar
    fit_card = page.locator("div[aria-label='Fit theo hồ sơ cơ thể']")
    expect(fit_card).to_be_visible(timeout=8000)
    with page.expect_response(lambda r: "/api/fit/v2/evaluate" in r.url and r.status == 200):
        fit_card.get_by_role("button", name="Đánh giá Fit").first.click()
    expect(fit_card).to_contain_text(re.compile(r"\d+(\.\d+)?/100"), timeout=10000)

    # 3. Switch mode to 'Áo + Quần (Đứng)' -> verify Pants panel appears & switch pants card
    page.get_by_role("button", name=re.compile(r"Áo \+ Quần")).click()
    expect(page.get_by_text(re.compile(r"Tủ Quần \(\d+ Mẫu\)"))).to_be_visible(timeout=6000)
    pants_cards = page.locator(".vfit-ar-panel-card", has_text="Tủ Quần").locator(".vfit-ar-garment-card")
    pants_cards.nth(1).click()
    expect(pants_cards.nth(1)).to_have_class(re.compile(r"\bselected\b"), timeout=5000)

    # 4. Switch AR engine to '3D minh họa' -> verify 3D PBR presets & switch back to 'Ảnh Thật 2.5D'
    page.get_by_role("button", name="3D minh họa").click()
    expect(page.get_by_text(re.compile(r"Tủ Đồ 3D PBR"))).to_be_visible(timeout=6000)
    page.get_by_role("button", name=re.compile(r"Ảnh Thật 2\.5D")).click()
    expect(fit_card).to_be_visible(timeout=6000)

    # 5. Toggle mirror switches (skeleton & hand gesture)
    skeleton_cb = page.locator(".vfit-ar-switch-row", has_text="Hiện Khung Xương & Tay").locator("input[type='checkbox']")
    skeleton_cb.check()
    expect(skeleton_cb).to_be_checked()

    # 6. Zero-Crash Fallback when browser camera access is denied
    page.evaluate(
        """() => {
            Object.defineProperty(navigator, 'mediaDevices', {
                configurable: true,
                value: {
                    getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
                },
            });
        }"""
    )
    page.locator("button.vfit-ar-camera-btn").click()
    expect(page.locator("p[role='status']", has_text="Không khởi động được AR")).to_be_visible(timeout=10000)

    # 7. Return cleanly to 3D Fitting Room
    page.locator("button.vfit-ar-btn-jump-3d").click()
    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=10000)
    assert page_errors == []


@allure.epic("UI E2E (Playwright)")
@allure.feature("Try-On: Session History")
@allure.title("TC-E2E-TRYON-07: History stats, search/category filters, 3D viewer dialog, retry & clear history")
def test_tryon_history_stats_filter_3d_modal_retry_and_delete_tc_e2e_tryon_07(
    page: Page, e2e_env: dict, seeded_tryon_body: dict
) -> None:
    """
    Test Case ID: TC-E2E-TRYON-07
    Target: /history after applying a garment in /try-on: stats strip, search & category filters,
    3D inspection dialog, retry back to /try-on, and clear history confirmation.
    Expected: Applied outfit appears in /history with stats = 1, filters narrow/reset accurately,
    3D modal opens/closes cleanly, retry re-opens /try-on, and clear empties history.
    """
    base = e2e_env["frontend_url"]
    body_id = seeded_tryon_body["body_id"]
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    _login_as_user(page, base)
    _reset_tryon_client_state(page, body_id=body_id)
    _install_blender_job_stubs(page, body_id, seeded_tryon_body["parameters"])

    # 1. Perform one try-on so sessionStorage['vfit_tryon_history'] receives a real record
    applied_product_name = _open_tryon_with_first_tshirt_and_apply(page, base)

    # 2. Navigate to /history via Navbar (keeps SPA session intact)
    page.locator("nav.ds-nav").get_by_role("button", name="Lịch sử").click()
    expect(page).to_have_url(re.compile(r"/history$"), timeout=8000)
    expect(page.get_by_role("heading", name="LỊCH SỬ THỬ ĐỒ ẢO")).to_be_visible(timeout=8000)
    expect(page.locator(".vfit-stats-strip")).to_contain_text("1 Lần thử đồ", timeout=6000)

    first_card = page.locator("article.vfit-history-card").first
    expect(first_card).to_be_visible(timeout=6000)
    expect(first_card).to_contain_text(applied_product_name)

    # 3. Search & Category filters + Reset
    search_input = page.locator(".vfit-history-toolbar input[type='text']")
    search_input.fill("khong-ton-tai-xyz")
    expect(page.get_by_text("Không tìm thấy lượt thử đồ phù hợp")).to_be_visible(timeout=6000)
    page.locator(".vfit-history-toolbar").get_by_role("button", name="Xóa bộ lọc").click()
    expect(first_card).to_be_visible(timeout=6000)

    category_select = page.locator(".vfit-history-toolbar select").nth(1)
    category_select.select_option("pants")
    expect(page.get_by_text("Không tìm thấy lượt thử đồ phù hợp")).to_be_visible(timeout=6000)
    category_select.select_option("t_shirt")
    expect(first_card).to_be_visible(timeout=6000)
    category_select.select_option("all")

    # 4. Open 3D Result Viewer Dialog & close
    first_card.locator("button.vfit-btn-view-3d").click()
    viewer_dialog = page.locator("section.vfit-history-viewer-dialog[role='dialog']")
    expect(viewer_dialog).to_be_visible(timeout=8000)
    viewer_dialog.get_by_role("button", name="Đóng").click()
    expect(viewer_dialog).to_be_hidden(timeout=5000)

    # 5. Click 'Thử lại' -> navigates back to /try-on with product
    first_card.get_by_role("button", name="Thử lại").click()
    expect(page).to_have_url(re.compile(r"/try-on$"), timeout=10000)
    expect(page.locator(".outfit-page.neo-fit-mode")).to_be_visible(timeout=10000)

    # 6. Return to /history -> clear history (accept browser confirm dialog)
    page.locator("nav.ds-nav").get_by_role("button", name="Lịch sử").click()
    expect(page).to_have_url(re.compile(r"/history$"), timeout=8000)
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("button.vfit-history-clear").click()

    expect(page.get_by_text("Chưa có lượt thử đồ gần đây")).to_be_visible(timeout=6000)
    expect(page.locator(".vfit-stats-strip")).to_contain_text("0 Lần thử đồ", timeout=6000)
    assert page_errors == []
