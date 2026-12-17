"""Playwright UI E2E fixtures: isolated FastAPI backend + Vite frontend + Allure screenshot hook."""

from __future__ import annotations

import os
import socket
import subprocess
import threading
import time
from dataclasses import replace
from pathlib import Path
from typing import Iterator

import allure
import httpx
import pytest
import uvicorn
from alembic import command
from alembic.config import Config

from backend.core.config import Settings
from backend.core.security import hash_password
from backend.db.models import UserRecord
from backend.db.seed_auth import seed_auth_users
from backend.db.session import make_engine
from backend.garment3d.settings import Garment3DSettings
from backend.main import create_app

PROJECT_ROOT = Path(__file__).resolve().parents[3]


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_http(url: str, timeout: float = 30.0) -> None:
    deadline = time.monotonic() + timeout
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            resp = httpx.get(url, timeout=2.0)
            if resp.status_code < 500:
                return
        except Exception as exc:
            last_err = exc
        time.sleep(0.3)
    raise RuntimeError(f"Service at {url} did not become ready within {timeout}s: {last_err}")


@pytest.fixture(scope="session")
def e2e_env(tmp_path_factory: pytest.TempPathFactory) -> Iterator[dict]:
    """Boot an isolated FastAPI backend and Vite frontend for browser E2E tests."""
    tmp_dir = tmp_path_factory.mktemp("playwright_e2e")
    db_file = tmp_dir / "e2e.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    alembic_cfg = Config(str(PROJECT_ROOT / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    eng = make_engine(db_url)
    with eng.connect() as conn:
        alembic_cfg.attributes["connection"] = conn
        command.upgrade(alembic_cfg, "head")
    eng.dispose()

    backend_port = _free_port()
    frontend_port = _free_port()
    backend_url = f"http://127.0.0.1:{backend_port}"
    frontend_url = f"http://127.0.0.1:{frontend_port}"

    settings = Settings(
        database_url=db_url,
        jwt_secret_key="playwright-e2e-jwt-secret-key-2026-secure",
        jwt_algorithm="HS256",
        smtp_host="",
        smtp_user="",
        smtp_password="",
        redis_url="",
        cors_origins=(frontend_url, f"http://localhost:{frontend_port}"),
        frontend_url=frontend_url,
        auth_rate_limit_max_requests=500,
        auth_rate_limit_window_seconds=60,
        auth_max_failed_attempts=4,
        auth_lockout_base_seconds=60,
    )
    g3d_settings = replace(
        Garment3DSettings.from_environment(),
        provider="mock",
        output_dir=tmp_dir / "g3d_outputs",
        sqlite_path=tmp_dir / "g3d_jobs.sqlite3",
        poll_cache_seconds=0,
    )
    app = create_app(settings=settings, garment3d_settings=g3d_settings)

    # Seed standard user, admin, and 13 extra users (15 total -> 2 pages of 10 + 5)
    with app.state.sessions() as session:
        seed_auth_users(session)
    with app.state.sessions.begin() as session:
        pw_hash = hash_password("Sample@123456")
        for idx in range(13):
            session.add(
                UserRecord(
                    id=f"usr-e2e-{idx:02d}",
                    email=f"e2e.user{idx:02d}@tryon.dev",
                    full_name="Trần Chí Nguyên" if idx == 0 else f"Thành viên mẫu {idx:02d}",
                    password_hash=pw_hash,
                    role="user",
                    provider="local",
                    is_verified=True,
                    is_active=True,
                )
            )

    config = uvicorn.Config(app, host="127.0.0.1", port=backend_port, log_level="warning")
    server = uvicorn.Server(config)
    server.install_signal_handlers = lambda: None  # type: ignore[method-assign]
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    _wait_http(f"{backend_url}/health", timeout=30.0)

    # Start Vite dev server pointing at the isolated E2E backend
    vite_env = os.environ.copy()
    vite_env["VITE_API_URL"] = backend_url
    vite_env["VITE_API_BASE_URL"] = backend_url
    npx_cmd = "npx.cmd" if os.name == "nt" else "npx"
    vite_proc = subprocess.Popen(
        [npx_cmd, "vite", "--host", "127.0.0.1", "--port", str(frontend_port), "--strictPort"],
        cwd=str(PROJECT_ROOT / "frontend"),
        env=vite_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        _wait_http(frontend_url, timeout=40.0)
        yield {
            "backend_url": backend_url,
            "frontend_url": frontend_url,
            "app": app,
        }
    finally:
        vite_proc.terminate()
        try:
            vite_proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            vite_proc.kill()
        server.should_exit = True
        thread.join(timeout=8)


@pytest.hookimpl(tryfirst=True, hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """Attach a Playwright screenshot to Allure report whenever a browser test fails."""
    outcome = yield
    rep = outcome.get_result()
    if rep.when == "call" and rep.failed:
        page = item.funcargs.get("page")
        if page is not None:
            try:
                allure.attach(
                    page.screenshot(full_page=True),
                    name=f"failure-{item.name}",
                    attachment_type=allure.attachment_type.PNG,
                )
            except Exception:
                pass
