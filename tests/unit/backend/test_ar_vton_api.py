"""Unit tests for local RTX 3060 AR AI Virtual Try-On router and service."""

from io import BytesIO
from fastapi.testclient import TestClient
from PIL import Image

from backend.main import create_app


def _make_png_bytes(color=(120, 140, 180)) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="PNG")
    return buf.getvalue()


def test_tc_ar_vton_001_status_endpoint_returns_diagnostics():
    """TC-AR-VTON-001: Status endpoint returns structured GPU/CatVTON diagnostics without crashing."""
    app = create_app()
    client = TestClient(app)

    resp = client.get("/api/ar-vton/status")
    assert resp.status_code == 200
    payload = resp.json()["data"]
    assert "ready" in payload
    assert "gpu_available" in payload
    assert "torch_installed" in payload
    assert payload["setup_script"] == "scripts/setup_catvton_rtx3060.ps1"


def test_tc_ar_vton_002_tryon_zero_crash_fallback_when_not_installed(monkeypatch, client):
    """TC-AR-VTON-002: When PyTorch/CatVTON is absent, POST /api/ar-vton/tryon returns 503 AI_VTON_NOT_READY cleanly."""
    from backend.services import ar_vton_service as svc_mod

    monkeypatch.setattr(
        svc_mod.ar_vton_service,
        "get_status",
        lambda: {
            "ready": False,
            "gpu_available": False,
            "torch_installed": False,
            "diffusers_installed": False,
            "accelerate_installed": False,
            "catvton_repo_present": False,
            "setup_script": "scripts/setup_catvton_rtx3060.ps1",
        },
    )
    svc_mod.ar_vton_service._pipeline = None

    resp = client.post(
        "/api/ar-vton/tryon",
        files={"person_image": ("cam.png", _make_png_bytes(), "image/png")},
        data={"garment_id": "royal-knit"},
    )
    assert resp.status_code == 503
    err = resp.json()["error"]
    assert err["code"] == "AI_VTON_NOT_READY"
    assert "setup_catvton_rtx3060.ps1" in err["message"]


def test_tc_ar_vton_003_resolutions_divisible_by_64_and_repaint_preserves_unmasked():
    """TC-AR-VTON-003: Primary/fallback CatVTON sizes are multiples of 64; repaint preserves mask==0 pixels."""
    import numpy as np
    from backend.services.ar_vton_service import (
        PRIMARY_TARGET_SIZE,
        FALLBACK_TARGET_SIZE,
        repaint_result,
    )

    for w, h in (PRIMARY_TARGET_SIZE, FALLBACK_TARGET_SIZE):
        assert w % 64 == 0, f"Width {w} must be multiple of 64"
        assert h % 64 == 0, f"Height {h} must be multiple of 64"
    assert PRIMARY_TARGET_SIZE == (576, 768)

    person = Image.new("RGB", (64, 64), (20, 40, 200))
    generated = Image.new("RGB", (64, 64), (240, 10, 10))
    mask = Image.new("L", (64, 64), 0)
    # Only repaint bottom half
    for y in range(32, 64):
        for x in range(64):
            mask.putpixel((x, y), 255)

    out = np.asarray(repaint_result(person, mask, generated))
    # Top half (mask==0) must equal original person exactly
    assert np.all(out[:32, :, :] == np.array([20, 40, 200]))
    # Bottom half (mask==255) must equal generated garment pixels exactly
    assert np.all(out[32:, :, :] == np.array([240, 10, 10]))


def test_tc_ar_vton_004_resolve_garment_prefers_intact_photos_dir(monkeypatch, tmp_path):
    """TC-AR-VTON-004: CatVTON resolves garment reference from intact STUDIO_PHOTOS_DIR before AR cutouts."""
    from backend.services import ar_vton_service as svc_mod

    photos_dir = tmp_path / "photos"
    cutouts_dir = tmp_path / "ar-cutouts"
    photos_dir.mkdir()
    cutouts_dir.mkdir()
    Image.new("RGB", (32, 32), (10, 200, 30)).save(photos_dir / "studio-test-tee.webp", format="WEBP")
    Image.new("RGB", (32, 32), (220, 10, 10)).save(cutouts_dir / "studio-test-tee.webp", format="WEBP")

    monkeypatch.setattr(svc_mod, "STUDIO_PHOTOS_DIR", photos_dir)
    monkeypatch.setattr(svc_mod, "STUDIO_AR_CUTOUTS_DIR", cutouts_dir)

    img = svc_mod.ar_vton_service.resolve_garment_image("studio-test-tee", None)
    r, g, b = img.getpixel((16, 16))
    # Green from photos_dir must dominate over red from cutouts_dir
    assert g > r and g > b

