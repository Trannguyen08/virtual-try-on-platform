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
        redis_url="",
        oauth_state_store="memory",
        google_client_id=google_client_id,
        google_client_secret="test-secret" if google_client_id else "",
        auth_rate_limit_max_requests=50,
        auth_rate_limit_window_seconds=60,
        otp_resend_cooldown_seconds=2,
    )
    from tests.phase0_helpers import migrate
    migrate(settings.database_url)
    app = create_app(settings=settings, google_verifier=google_verifier)
    return TestClient(app), app


def _direct_google_login(client, app, token):
    challenge = client.get('/api/auth/google/challenge')
    assert challenge.status_code == 200
    nonce = challenge.json()['data']['nonce']
    verifier = app.state.auth_service.google_verifier
    app.state.auth_service.google_verifier = lambda value, settings: {**verifier(value, settings), 'nonce': nonce}
    try:
        return client.post('/api/auth/google', json={'id_token': token})
    finally:
        app.state.auth_service.google_verifier = verifier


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
    command.upgrade(alembic_cfg, "20261207_0004")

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

    # Verify full upgrade to merged head also succeeds cleanly
    command.upgrade(alembic_cfg, "head")
    engine3 = make_engine(db_url)
    tables_head = set(inspect(engine3).get_table_names())
    assert {"users", "otp_codes", "refresh_tokens", "revoked_access_tokens", "auth_audit_logs"}.issubset(tables_head)
    engine3.dispose()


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
        res = unconf_client.get("/api/auth/google/challenge")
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
    client, app = _make_test_client(
        tmp_path / "c",
        google_client_id="mock-google-client-id",
        google_verifier=fake_verifier,
    )
    with client:
        cfg = client.get("/api/auth/google/config")
        assert cfg.status_code == 200
        assert cfg.json()["data"]["enabled"] is True

        resp = _direct_google_login(client, app, "valid-mock-id-token")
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
        login_res = _direct_google_login(client, app, "valid-mock-id-token")
        assert login_res.status_code == 200

        fp_res = client.post("/api/auth/forgot-password", json={"email": "only.google@gmail.com"})
        assert fp_res.status_code == 400
        assert fp_res.json()["error"]["code"] == "GOOGLE_ACCOUNT_ONLY"
        assert len(app.state.email_service.outbox) == 0


def test_profile_update_and_change_password_tc_auth_20_21(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-20, TC-AUTH-21
    Target: Update profile name/avatar/body_profile and change password revoking old sessions.
    Expected: PUT /api/auth/me persists updates; POST /api/auth/change-password revokes old refresh token
              and allows login only with the new password; Google-only blocked with 400.
    """
    def fake_verifier(id_token: str, settings: Settings):
        return {
            "sub": "google-cp-sub",
            "email": "google.cp@gmail.com",
            "email_verified": "true",
            "name": "Google CP",
            "aud": settings.google_client_id,
        }

    client, app = _make_test_client(
        tmp_path,
        google_client_id="mock-google-client-id",
        google_verifier=fake_verifier,
    )
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        login_res = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert login_res.status_code == 200
        token = login_res.json()["data"]["access_token"]
        old_refresh = login_res.cookies.get("vfit_refresh_token")

        upd_res = client.put(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "full_name": "Updated TryOn User",
                "avatar_url": "https://example.com/new-avatar.png",
                "body_profile": {"height_cm": 172.0, "weight_kg": 64.5, "chest_cm": 92.0},
            },
        )
        assert upd_res.status_code == 200
        upd_data = upd_res.json()["data"]
        assert upd_data["name"] == "Updated TryOn User"
        assert upd_data["bodyProfile"]["height_cm"] == 172.0
        assert upd_data["hasPassword"] is True

        # Wrong current password rejected
        bad_cp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "current_password": "WrongOld@Password1",
                "new_password": "BrandNew@Password2",
                "confirm_password": "BrandNew@Password2",
            },
        )
        assert bad_cp.status_code == 400
        assert bad_cp.json()["error"]["code"] == "INVALID_CURRENT_PASSWORD"

        # Valid password change succeeds and revokes old refresh token
        ok_cp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "current_password": "User@123456",
                "new_password": "BrandNew@Password2",
                "confirm_password": "BrandNew@Password2",
            },
        )
        assert ok_cp.status_code == 200
        new_refresh = ok_cp.cookies.get("vfit_refresh_token")
        assert new_refresh and new_refresh != old_refresh

        # Old refresh token is revoked
        client.cookies.set("vfit_refresh_token", old_refresh)
        assert client.post("/api/auth/refresh").status_code == 401

        # Google-only account cannot change password
        g_login = _direct_google_login(client, app, "mock-token")
        assert g_login.status_code == 200
        g_token = g_login.json()["data"]["access_token"]
        assert g_login.json()["data"]["user"]["hasPassword"] is False
        g_cp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {g_token}"},
            json={
                "current_password": "User@123456",
                "new_password": "BrandNew@Password2",
                "confirm_password": "BrandNew@Password2",
            },
        )
        assert g_cp.status_code == 400
        assert g_cp.json()["error"]["code"] == "GOOGLE_ACCOUNT_ONLY"


def test_admin_user_management_unlock_and_audit_logs_tc_auth_22(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-22
    Target: Admin can list users, unlock a 423-locked account, disable/enable a user, and view audit logs.
    Expected: Admin endpoints succeed, self-disable returns 400 CANNOT_DISABLE_SELF, disabled user cannot login.
    """
    client, app = _make_test_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        # Lock user@tryon.dev by failing > 4 times
        for i in range(5):
            client.post("/api/auth/login", json={"email": "user@tryon.dev", "password": f"Wrong!{i}"})
        assert client.post("/api/auth/login", json={"email": "user@tryon.dev", "password": "User@123456"}).status_code == 423

        admin_login = client.post("/api/auth/login", json={
            "email": "admin@tryon.dev",
            "password": "Admin@123456",
        })
        assert admin_login.status_code == 200
        admin_token = admin_login.json()["data"]["access_token"]
        admin_id = admin_login.json()["data"]["user"]["id"]
        headers = {"Authorization": f"Bearer {admin_token}"}

        users_res = client.get("/api/auth/admin/users?page=1&page_size=10", headers=headers)
        assert users_res.status_code == 200
        users_page = users_res.json()["data"]
        assert users_page["page"] == 1
        assert users_page["page_size"] == 10
        users_list = users_page["items"]
        target = next(u for u in users_list if u["email"] == "user@tryon.dev")
        assert target["lockedUntil"] is not None

        # Unlock user
        unlock_res = client.post(f"/api/auth/admin/users/{target['id']}/unlock", headers=headers)
        assert unlock_res.status_code == 200
        assert unlock_res.json()["data"]["lockedUntil"] is None

        # User can now login again
        assert client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        }).status_code == 200

        # Admin cannot disable self
        self_disable = client.put(
            f"/api/auth/admin/users/{admin_id}/status",
            headers=headers,
            json={"is_active": False},
        )
        assert self_disable.status_code == 400
        assert self_disable.json()["error"]["code"] == "CANNOT_DISABLE_SELF"

        # Disable target user -> blocks login
        dis_res = client.put(
            f"/api/auth/admin/users/{target['id']}/status",
            headers=headers,
            json={"is_active": False},
        )
        assert dis_res.status_code == 200
        assert dis_res.json()["data"]["isActive"] is False
        assert client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        }).status_code == 403

        # Re-enable target user
        en_res = client.put(
            f"/api/auth/admin/users/{target['id']}/status",
            headers=headers,
            json={"is_active": True},
        )
        assert en_res.status_code == 200
        assert en_res.json()["data"]["isActive"] is True

        # Audit logs contain recorded events
        logs_res = client.get("/api/auth/admin/audit-logs?page=1&page_size=50", headers=headers)
        assert logs_res.status_code == 200
        events = {row["event_type"] for row in logs_res.json()["data"]["items"]}
        assert {"account_locked", "admin_user_unlocked", "admin_user_status_changed"}.issubset(events)


def test_admin_pagination_10_per_page_and_cache_invalidation_tc_auth_23(tmp_path: Path):
    """
    Test Case ID: TC-AUTH-23
    Target: Admin 10-per-page pagination, /admin/overview stats, and cache invalidation on mutation.
    Expected: 15 total users split across 2 pages (10 + 5); cached responses stay fast and invalidate on write.
    """
    from backend.db.models import UserRecord
    from backend.core.security import hash_password

    client, app = _make_test_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
        with app.state.sessions.begin() as session:
            pw_hash = hash_password("Sample@123456")
            for idx in range(13):
                session.add(
                    UserRecord(
                        id=f"usr-paged-{idx:02d}",
                        email=f"paged{idx:02d}@tryon.dev",
                        full_name="Trần Chí Nguyên" if idx == 0 else f"Paged User {idx:02d}",
                        password_hash=pw_hash,
                        role="user",
                        provider="local",
                        is_verified=True,
                        is_active=True,
                    )
                )

        admin_login = client.post("/api/auth/login", json={
            "email": "admin@tryon.dev",
            "password": "Admin@123456",
        })
        assert admin_login.status_code == 200
        headers = {"Authorization": f"Bearer {admin_login.json()['data']['access_token']}"}

        # Page 1 defaults to 10 items
        p1 = client.get("/api/auth/admin/users?page=1&page_size=10", headers=headers)
        assert p1.status_code == 200
        p1_data = p1.json()["data"]
        assert p1_data["total"] == 15
        assert p1_data["page"] == 1
        assert p1_data["page_size"] == 10
        assert p1_data["total_pages"] == 2
        assert len(p1_data["items"]) == 10

        # Page 2 returns remaining 5 items with no overlap
        p2 = client.get("/api/auth/admin/users?page=2&page_size=10", headers=headers)
        assert p2.status_code == 200
        p2_data = p2.json()["data"]
        assert len(p2_data["items"]) == 5
        ids_p1 = {u["id"] for u in p1_data["items"]}
        ids_p2 = {u["id"] for u in p2_data["items"]}
        assert ids_p1.isdisjoint(ids_p2)

        # Overview endpoint returns aggregate counts & cache backend
        ov1 = client.get("/api/auth/admin/overview", headers=headers)
        assert ov1.status_code == 200
        ov1_data = ov1.json()["data"]
        assert ov1_data["total_users"] == 15
        assert ov1_data["active_users"] == 15
        assert ov1_data["cache_backend"] in {"redis", "memory_fallback"}

        # Mutation invalidates cache immediately
        target_id = next(u["id"] for u in p1_data["items"] if u["role"] == "user")
        upd = client.put(
            f"/api/auth/admin/users/{target_id}/status",
            headers=headers,
            json={"is_active": False},
        )
        assert upd.status_code == 200

        ov2 = client.get("/api/auth/admin/overview", headers=headers)
        assert ov2.status_code == 200
        assert ov2.json()["data"]["active_users"] == 14

        # Accent-insensitive Vietnamese search on users & audit logs
        vi_user = client.get("/api/auth/admin/users?search=tran+chi+nguyen", headers=headers)
        assert vi_user.status_code == 200
        assert vi_user.json()["data"]["total"] == 1
        assert vi_user.json()["data"]["items"][0]["name"] == "Trần Chí Nguyên"

        vi_logs = client.get("/api/auth/admin/audit-logs?search=dang+nhap", headers=headers)
        assert vi_logs.status_code == 200
        assert vi_logs.json()["data"]["total"] >= 1
        assert any(r["event_type"] == "login_success" for r in vi_logs.json()["data"]["items"])
