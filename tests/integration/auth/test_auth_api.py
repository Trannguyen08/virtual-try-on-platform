"""Integration tests for Auth API, SQLAlchemy DB, Alembic migrations, OTP, and Google OAuth."""

from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from backend.core.config import Settings
from backend.db.models import Base
from backend.db.seed_auth import seed_auth_users
from backend.db.session import make_engine, make_session_factory
from backend.main import create_app


def _make_test_client(tmp_path: Path, *, google_client_id: str = "", google_verifier=None):
    db_file = tmp_path / "auth_int.db"
    settings = Settings(
        database_url=f"sqlite:///{db_file.as_posix()}",
        jwt_secret_key="integration-test-jwt-secret-key-2026-secure",
        jwt_algorithm="HS256",
        smtp_host="",
        smtp_user="",
        smtp_password="",
        google_client_id=google_client_id,
        google_client_secret="test-secret" if google_client_id else "",
        auth_rate_limit_max_requests=50,
        auth_rate_limit_window_seconds=60,
        otp_resend_cooldown_seconds=2,
    )
    app = create_app(settings=settings, google_verifier=google_verifier)
    return TestClient(app), app


def test_alembic_migration_upgrade_and_downgrade_tc_auth_07(tmp_path: Path, monkeypatch):
    """
    Test Case ID: TC-AUTH-07
    Target: Verify Alembic migrations create and cleanly downgrade auth tables.
    Expected: All 5 auth tables exist at head and are dropped on downgrade to 20261018_0002.
    """
    db_path = tmp_path / "alembic_auth.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(Path(__file__).resolve().parents[3] / "alembic.ini"))
    command.upgrade(alembic_cfg, "head")

    engine = make_engine(db_url)
    tables = set(inspect(engine).get_table_names())
    assert {"users", "otp_codes", "refresh_tokens", "revoked_access_tokens", "auth_audit_logs"}.issubset(tables)
    engine.dispose()

    command.downgrade(alembic_cfg, "20261018_0002")
    engine2 = make_engine(db_url)
    tables_after = set(inspect(engine2).get_table_names())
    assert "users" not in tables_after
    assert "otp_codes" not in tables_after
    engine2.dispose()


def test_seed_auth_users_idempotent_tc_auth_08(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-08
    Target: Seed sample user and admin accounts idempotently.
    Expected: First run creates 2 accounts; second run creates 0.
    """
    db_url = f"sqlite:///{(tmp_path / 'seed.db').as_posix()}"
    engine = make_engine(db_url)
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)

    with sessions() as session:
        assert seed_auth_users(session) == 2
        assert seed_auth_users(session) == 0
    engine.dispose()


def test_full_register_otp_login_refresh_logout_flow_tc_auth_09_10_11(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-09, TC-AUTH-10, TC-AUTH-11
    Target: End-to-end API+DB registration -> OTP email -> verify -> /me -> refresh -> logout.
    Expected: OTP email captured in outbox; verified user receives JWT; refresh rotates token; logout revokes token.
    """
    client, app = _make_test_client(tmp_path)
    with client:
        reg_resp = client.post("/api/auth/register", json={
            "full_name": "Nguyen Thi Hoa",
            "email": "hoa@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        assert reg_resp.status_code == 201
        assert reg_resp.json()["data"]["requires_otp"] is True

        outbox = app.state.email_service.outbox
        assert len(outbox) == 1
        assert outbox[0].to_email == "hoa@example.com"
        otp_code = outbox[0].otp_code

        verify_resp = client.post("/api/auth/verify-otp", json={
            "email": "hoa@example.com",
            "otp_code": otp_code,
            "purpose": "register",
        })
        assert verify_resp.status_code == 200
        body = verify_resp.json()["data"]
        access_token = body["access_token"]
        assert body["user"]["role"] == "user"
        assert body["user"]["isVerified"] is True
        assert "vfit_refresh_token" in verify_resp.cookies

        me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {access_token}"})
        assert me_resp.status_code == 200
        assert me_resp.json()["data"]["email"] == "hoa@example.com"

        refresh_resp = client.post("/api/auth/refresh")
        assert refresh_resp.status_code == 200
        new_access_token = refresh_resp.json()["data"]["access_token"]
        assert new_access_token

        logout_resp = client.post(
            "/api/auth/logout",
            headers={"Authorization": f"Bearer {new_access_token}"},
        )
        assert logout_resp.status_code == 200

        # Revoked access token is rejected
        me_after_logout = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {new_access_token}"},
        )
        assert me_after_logout.status_code == 401


def test_forgot_and_reset_password_flow_tc_auth_12(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-12
    Target: Forgot password OTP delivery and password reset invalidating old credentials.
    Expected: Reset updates password, allows login with new password, rejects old password.
    """
    client, app = _make_test_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        forgot_resp = client.post("/api/auth/forgot-password", json={"email": "user@tryon.dev"})
        assert forgot_resp.status_code == 200
        reset_otp = app.state.email_service.outbox[-1].otp_code

        reset_resp = client.post("/api/auth/reset-password", json={
            "email": "user@tryon.dev",
            "otp_code": reset_otp,
            "new_password": "NewStrong@Password1",
            "confirm_password": "NewStrong@Password1",
        })
        assert reset_resp.status_code == 200

        old_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert old_login.status_code == 401

        new_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "NewStrong@Password1",
        })
        assert new_login.status_code == 200


def test_google_oauth_login_tc_auth_13(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-13
    Target: Google ID token login creates verified user and issues JWT + refresh cookie.
    Expected: Returns 503 when unconfigured; returns 200 and user profile when configured.
    """
    unconf_client, _ = _make_test_client(tmp_path / "u")
    (tmp_path / "u").mkdir(parents=True, exist_ok=True)
    with unconf_client:
        res = unconf_client.post("/api/auth/google", json={"id_token": "dummy-token-123456"})
        assert res.status_code == 503

    def fake_verifier(id_token: str, settings: Settings):
        return {
            "sub": "google-sub-999",
            "email": "google.user@gmail.com",
            "email_verified": "true",
            "name": "Google Fashionista",
            "picture": "https://example.com/avatar.png",
            "aud": settings.google_client_id,
        }

    (tmp_path / "c").mkdir(parents=True, exist_ok=True)
    client, _ = _make_test_client(
        tmp_path / "c",
        google_client_id="mock-google-client-id",
        google_verifier=fake_verifier,
    )
    with client:
        cfg = client.get("/api/auth/google/config")
        assert cfg.status_code == 200
        assert cfg.json()["data"]["enabled"] is True

        resp = client.post("/api/auth/google", json={"id_token": "valid-mock-id-token"})
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["user"]["email"] == "google.user@gmail.com"
        assert data["user"]["provider"] == "google"
        assert data["user"]["role"] == "user"
        assert data["user"]["isVerified"] is True


def test_google_only_account_cannot_forgot_password_tc_auth_19(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-19
    Target: Google-only account cannot use forgot-password and gets immediate API error without sending email.
    Expected: POST /api/auth/forgot-password returns 400 GOOGLE_ACCOUNT_ONLY and outbox remains empty.
    """
    def fake_verifier(id_token: str, settings: Settings):
        return {
            "sub": "google-only-sub-777",
            "email": "only.google@gmail.com",
            "email_verified": "true",
            "name": "Google Only User",
            "aud": settings.google_client_id,
        }

    client, app = _make_test_client(
        tmp_path,
        google_client_id="mock-google-client-id",
        google_verifier=fake_verifier,
    )
    with client:
        login_res = client.post("/api/auth/google", json={"id_token": "valid-mock-id-token"})
        assert login_res.status_code == 200

        fp_res = client.post("/api/auth/forgot-password", json={"email": "only.google@gmail.com"})
        assert fp_res.status_code == 400
        assert fp_res.json()["error"]["code"] == "GOOGLE_ACCOUNT_ONLY"
        assert len(app.state.email_service.outbox) == 0
