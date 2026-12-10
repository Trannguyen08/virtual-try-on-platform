"""Negative and boundary tests for authentication, OTP, lockout (>4 attempts), and rate limiting."""

from __future__ import annotations

import time
from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import update

from backend.core.config import Settings
from backend.db.models import OtpCodeRecord, utc_now
from backend.db.seed_auth import seed_auth_users
from backend.main import create_app


def _client(tmp_path: Path, *, rate_limit: int = 40) -> tuple[TestClient, object]:
    settings = Settings(
        database_url=f"sqlite:///{(tmp_path / 'neg.db').as_posix()}",
        jwt_secret_key="negative-boundary-test-secret-key-2026",
        smtp_host="",
        smtp_user="",
        smtp_password="",
        redis_url="",
        auth_rate_limit_max_requests=rate_limit,
        auth_rate_limit_window_seconds=60,
        auth_max_failed_attempts=4,
        auth_lockout_base_seconds=300,
        otp_resend_cooldown_seconds=60,
    )
    from tests.phase0_helpers import migrate
    migrate(settings.database_url)
    app = create_app(settings=settings)
    return TestClient(app), app


def test_password_length_boundaries_tc_auth_14(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-14
    Target: Password boundary lengths (7, 8, 128, 129).
    Expected: 7 and 129 rejected (422); 8 and 128 accepted (201).
    """
    client, _ = _client(tmp_path)
    with client:
        # 7 chars -> fail
        r7 = client.post("/api/auth/register", json={
            "full_name": "Boundary User",
            "email": "b7@example.com",
            "password": "Aa1!xxx",
            "confirm_password": "Aa1!xxx",
            "agree_terms": True,
        })
        assert r7.status_code == 422

        # 8 chars -> pass
        r8 = client.post("/api/auth/register", json={
            "full_name": "Boundary User",
            "email": "b8@example.com",
            "password": "Aa1!xxxx",
            "confirm_password": "Aa1!xxxx",
            "agree_terms": True,
        })
        assert r8.status_code == 201

        # 128 chars -> pass
        pw128 = "Aa1!" + ("x" * 124)
        r128 = client.post("/api/auth/register", json={
            "full_name": "Boundary User",
            "email": "b128@example.com",
            "password": pw128,
            "confirm_password": pw128,
            "agree_terms": True,
        })
        assert r128.status_code == 201

        # 129 chars -> fail
        pw129 = "Aa1!" + ("x" * 125)
        r129 = client.post("/api/auth/register", json={
            "full_name": "Boundary User",
            "email": "b129@example.com",
            "password": pw129,
            "confirm_password": pw129,
            "agree_terms": True,
        })
        assert r129.status_code == 422


def test_register_conflict_and_unverified_login_tc_auth_15(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-15
    Target: Unverified account cannot login; verified duplicate email returns 409.
    Expected: Unverified login -> 403 EMAIL_NOT_VERIFIED; duplicate verified email -> 409.
    """
    client, app = _client(tmp_path)
    with client:
        client.post("/api/auth/register", json={
            "full_name": "Unverified User",
            "email": "unverified@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        login_res = client.post("/api/auth/login", json={
            "email": "unverified@example.com",
            "password": "Password@2026",
        })
        assert login_res.status_code == 403
        assert login_res.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"

        otp = app.state.email_service.outbox[-1].otp_code
        assert client.post("/api/auth/verify-otp", json={
            "email": "unverified@example.com",
            "otp_code": otp,
        }).status_code == 200

        dup = client.post("/api/auth/register", json={
            "full_name": "Unverified User",
            "email": "unverified@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        assert dup.status_code == 409


def test_otp_negative_expired_lockout_and_cooldown_tc_auth_16(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-16
    Target: Wrong OTP > 4 times locks OTP; resend cooldown returns 429; expired OTP fails.
    Expected: 4 wrong attempts -> 400; 5th -> 423 OTP_LOCKED; resend -> 429; expired -> 400 OTP_EXPIRED.
    """
    client, app = _client(tmp_path)
    with client:
        client.post("/api/auth/register", json={
            "full_name": "Otp Test",
            "email": "otpneg@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        real_otp = app.state.email_service.outbox[-1].otp_code
        wrong_otp = "000000" if real_otp != "000000" else "999999"

        # Immediate resend blocked by 60s cooldown
        resend = client.post("/api/auth/resend-otp", json={"email": "otpneg@example.com", "purpose": "register"})
        assert resend.status_code == 429
        assert "Retry-After" in resend.headers

        for _ in range(4):
            bad = client.post("/api/auth/verify-otp", json={"email": "otpneg@example.com", "otp_code": wrong_otp})
            assert bad.status_code == 400

        locked = client.post("/api/auth/verify-otp", json={"email": "otpneg@example.com", "otp_code": wrong_otp})
        assert locked.status_code == 423
        assert locked.json()["error"]["code"] == "OTP_LOCKED"

        # Force expire a newly created OTP by resetting created_at and expires_at
        with app.state.sessions.begin() as session:
            session.execute(
                update(OtpCodeRecord)
                .where(OtpCodeRecord.email == "otpneg@example.com")
                .values(created_at=utc_now() - timedelta(minutes=10))
            )
        assert client.post("/api/auth/resend-otp", json={"email": "otpneg@example.com", "purpose": "register"}).status_code == 200
        with app.state.sessions.begin() as session:
            session.execute(
                update(OtpCodeRecord)
                .where(OtpCodeRecord.email == "otpneg@example.com", OtpCodeRecord.consumed_at.is_(None))
                .values(expires_at=utc_now() - timedelta(seconds=5))
            )
        new_otp = app.state.email_service.outbox[-1].otp_code
        exp_res = client.post("/api/auth/verify-otp", json={"email": "otpneg@example.com", "otp_code": new_otp})
        assert exp_res.status_code == 400
        assert exp_res.json()["error"]["code"] == "OTP_EXPIRED"


def test_account_lockout_after_more_than_four_wrong_logins_tc_auth_17(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-17
    Target: Lockout penalty triggers when wrong password attempts > 4 (on 5th attempt).
    Expected: Attempts 1..4 return 401; attempt 5 returns 423 ACCOUNT_LOCKED with Retry-After;
              even correct password returns 423 while locked.
    """
    client, app = _client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        for i in range(4):
            r = client.post("/api/auth/login", json={
                "email": "user@tryon.dev",
                "password": f"WrongPass!{i}",
            })
            assert r.status_code == 401

        r5 = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "WrongPass!5",
        })
        assert r5.status_code == 423
        assert r5.json()["error"]["code"] == "ACCOUNT_LOCKED"
        assert int(r5.headers["Retry-After"]) >= 290

        # Valid password is still blocked while account is locked
        r_valid_while_locked = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert r_valid_while_locked.status_code == 423


def test_rate_limit_anti_spam_burst_tc_auth_18(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-18
    Target: Anti-spam rate limiter blocks rapid repeated requests.
    Expected: Exceeding max_requests returns 429 RATE_LIMITED with Retry-After header.
    """
    client, _ = _client(tmp_path, rate_limit=3)
    with client:
        for _ in range(3):
            res = client.post("/api/auth/forgot-password", json={"email": "spam@example.com"})
            assert res.status_code == 200

        blocked = client.post("/api/auth/forgot-password", json={"email": "spam@example.com"})
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "RATE_LIMITED"
        assert int(blocked.headers["Retry-After"]) >= 1
