"""Security and abuse-resistance tests for Garment 2D-to-3D generation endpoints."""

from __future__ import annotations

from dataclasses import replace
from io import BytesIO
from pathlib import Path

import allure
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from PIL import Image

from backend.core.config import Settings
from backend.db.seed_auth import seed_auth_users
from backend.garment3d.settings import Garment3DSettings
from backend.main import create_app


def _make_g3d_client(tmp_path: Path, *, max_upload_bytes: int = 2 * 1024 * 1024) -> tuple[TestClient, object]:
    db_file = tmp_path / "g3d_sec.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    alembic_cfg = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    from backend.db.session import make_engine
    eng = make_engine(db_url)
    with eng.connect() as conn:
        alembic_cfg.attributes["connection"] = conn
        command.upgrade(alembic_cfg, "head")
    eng.dispose()

    settings = Settings(
        database_url=db_url,
        jwt_secret_key="garment3d-security-test-secret-key-2026",
        smtp_host="",
        smtp_user="",
        smtp_password="",
        redis_url="",
        auth_rate_limit_max_requests=200,
    )
    g3d_settings = replace(
        Garment3DSettings.from_environment(),
        provider="mock",
        output_dir=tmp_path / "outputs",
        sqlite_path=tmp_path / "jobs.sqlite3",
        poll_cache_seconds=0,
        max_upload_bytes=max_upload_bytes,
    )
    app = create_app(settings=settings, garment3d_settings=g3d_settings)
    return TestClient(app), app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["data"]["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _valid_png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (512, 640), (45, 95, 175)).save(buf, format="PNG")
    return buf.getvalue()


@allure.epic("Garment 3D Security")
@allure.feature("Upload Validation & Malware Defense")
@allure.title("TC-G3D-SEC-01: Reject spoofed MIME / non-image executable payload")
def test_garment3d_rejects_spoofed_mime_payload_tc_g3d_sec_01(tmp_path: Path) -> None:
    """
    Test Case ID: TC-G3D-SEC-01
    Target: Upload a spoofed executable/script disguised as image/png.
    Expected: Rejected with 400/415/422; no orphan upload temp directory left behind.
    """
    client, app = _make_g3d_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
        headers = _login_headers(client, "user@tryon.dev", "User@123456")

        spoofed_payload = b"MZ\x90\x00<script>alert('xss')</script>#!/bin/sh\nrm -rf /"
        resp = client.post(
            "/garment3d/generations",
            files={"front": ("evil.png", spoofed_payload, "image/png")},
            headers=headers,
        )
        assert resp.status_code in {400, 415, 422}, resp.text

        leftover_temps = list((tmp_path / "outputs").glob("garment3d-upload-*"))
        assert leftover_temps == []


@allure.epic("Garment 3D Security")
@allure.feature("Upload Size Limit")
@allure.title("TC-G3D-SEC-02: Enforce max_upload_bytes limit to prevent OOM / DoS")
def test_garment3d_enforces_upload_size_limit_tc_g3d_sec_02(tmp_path: Path) -> None:
    """
    Test Case ID: TC-G3D-SEC-02
    Target: Upload payload exceeding configured max_upload_bytes (64 KB test limit).
    Expected: Rejected with 413/400/422 without crashing the worker.
    """
    client, app = _make_g3d_client(tmp_path, max_upload_bytes=64 * 1024)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
        headers = _login_headers(client, "user@tryon.dev", "User@123456")

        oversized = b"\x89PNG\r\n\x1a\n" + (b"\x00" * (80 * 1024))
        resp = client.post(
            "/garment3d/generations",
            files={"front": ("huge.png", oversized, "image/png")},
            headers=headers,
        )
        assert resp.status_code in {400, 413, 422}, resp.text


@allure.epic("Garment 3D Security")
@allure.feature("Path Traversal Defense")
@allure.title("TC-G3D-SEC-03: Block path traversal on artifact & generation endpoints")
def test_garment3d_blocks_path_traversal_tc_g3d_sec_03(tmp_path: Path) -> None:
    """
    Test Case ID: TC-G3D-SEC-03
    Target: Attempt directory traversal on /garment3d/artifacts and /garment3d/generations.
    Expected: Blocked with 400/403/404; never leaks .env or host files.
    """
    client, app = _make_g3d_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
        headers = _login_headers(client, "user@tryon.dev", "User@123456")

        traversal_paths = [
            "/garment3d/artifacts/../../.env/model.glb",
            "/garment3d/artifacts/..%2F..%2F.env/model.glb",
            "/garment3d/artifacts/gen_fake/..%2F..%2F.env",
            "/garment3d/generations/../../.env",
        ]
        for path in traversal_paths:
            resp = client.get(path, headers=headers)
            assert resp.status_code in {400, 403, 404, 422}, f"{path} -> {resp.status_code}"
            assert "JWT_SECRET_KEY" not in resp.text
            assert "SMTP_PASSWORD" not in resp.text


@allure.epic("Garment 3D Security")
@allure.feature("AuthN & IDOR Isolation")
@allure.title("TC-G3D-SEC-04: Require auth and prevent cross-user IDOR on jobs & GLB artifacts")
def test_garment3d_requires_auth_and_blocks_idor_tc_g3d_sec_04(tmp_path: Path) -> None:
    """
    Test Case ID: TC-G3D-SEC-04
    Target: Unauthenticated requests rejected (401); another user cannot read someone else's job/GLB (403/404).
    Expected: Strict owner isolation on /garment3d/generations, /jobs/{id}, and /artifacts/{id}/model.glb.
    """
    client, app = _make_g3d_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        png = _valid_png_bytes()

        # 1. Unauthenticated upload rejected
        anon_res = client.post(
            "/garment3d/generations",
            files={"front": ("shirt.png", png, "image/png")},
        )
        assert anon_res.status_code == 401

        # 2. Standard user creates a generation
        user_headers = _login_headers(client, "user@tryon.dev", "User@123456")
        created = client.post(
            "/garment3d/generations",
            files={"front": ("shirt.png", png, "image/png")},
            headers=user_headers,
        )
        assert created.status_code == 202, created.text
        poll_url = created.json()["poll_url"]
        gen_id = created.json()["generation_id"]

        # Owner can poll and download GLB
        owner_job = client.get(poll_url, headers=user_headers)
        assert owner_job.status_code == 200
        assert owner_job.json()["status"] == "completed"
        owner_glb = client.get(f"/garment3d/artifacts/{gen_id}/model.glb", headers=user_headers)
        assert owner_glb.status_code == 200
        assert owner_glb.content[:4] == b"glTF"

        # 3. Different account cannot hijack owner's job or GLB (IDOR blocked)
        other_headers = _login_headers(client, "admin@tryon.dev", "Admin@123456")
        other_job = client.get(poll_url, headers=other_headers)
        assert other_job.status_code in {403, 404}
        other_gen = client.get(f"/garment3d/generations/{gen_id}", headers=other_headers)
        assert other_gen.status_code in {403, 404}
        other_glb = client.get(f"/garment3d/artifacts/{gen_id}/model.glb", headers=other_headers)
        assert other_glb.status_code in {403, 404}
