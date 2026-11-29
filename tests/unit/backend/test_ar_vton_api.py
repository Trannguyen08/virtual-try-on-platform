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


def test_tc_ar_vton_002_tryon_zero_crash_fallback_when_not_installed(monkeypatch):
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

    app = create_app()
    client = TestClient(app)
    resp = client.post(
        "/api/ar-vton/tryon",
        files={"person_image": ("cam.png", _make_png_bytes(), "image/png")},
        data={"garment_id": "royal-knit"},
    )
    assert resp.status_code == 503
    err = resp.json()["error"]
    assert err["code"] == "AI_VTON_NOT_READY"
    assert "setup_catvton_rtx3060.ps1" in err["message"]
