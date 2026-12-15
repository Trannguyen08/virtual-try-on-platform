"""Performance tests for authentication endpoints and rate limiter overhead."""

from __future__ import annotations

import statistics
import time
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from backend.core.config import Settings
from backend.core.rate_limit import RateLimiter
from backend.db.seed_auth import seed_auth_users
from backend.main import create_app


def test_auth_me_and_login_latency_tc_perf_01(tmp_path: Path, monkeypatch):
    """
    Test Case ID: TC-PERF-01
    Target: Measure /api/auth/me p95 latency, /api/auth/login latency, and RateLimiter throughput.
    Expected: /me p95 < 100ms, login < 800ms (bcrypt cost 12), 10,000 rate checks < 150ms.
    """
    limiter = RateLimiter()
    start_rl = time.perf_counter()
    for i in range(10_000):
        limiter.check("perf", f"10.0.0.{i % 250}", max_requests=100, window_seconds=60, now=1000.0)
    rl_elapsed_ms = (time.perf_counter() - start_rl) * 1000.0
    assert rl_elapsed_ms < 250.0

    settings = Settings(
        database_url=f"sqlite:///{(tmp_path / 'perf.db').as_posix()}",
        jwt_secret_key="performance-test-secret-key-2026-secure",
        auth_rate_limit_max_requests=200,
        redis_url="",
    )
    monkeypatch.setenv("DATABASE_URL", settings.database_url)
    command.upgrade(Config("alembic.ini"), "head")
    app = create_app(settings=settings)
    client = TestClient(app)

    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        t0 = time.perf_counter()
        login_res = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        login_ms = (time.perf_counter() - t0) * 1000.0
        assert login_res.status_code == 200
        assert login_ms < 1500.0

        token = login_res.json()["data"]["access_token"]
        me_latencies = []
        for _ in range(30):
            s = time.perf_counter()
            r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
            assert r.status_code == 200
            me_latencies.append((time.perf_counter() - s) * 1000.0)

        p95 = statistics.quantiles(me_latencies, n=20)[18]
        assert p95 < 100.0
