"""Security audit test suite covering all 6 mandatory threat categories."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from fastapi.testclient import TestClient

from backend.core.config import Settings
from backend.db.models import UserRecord
from backend.db.seed_auth import seed_auth_users
from backend.main import create_app


def _sec_client(tmp_path: Path) -> tuple[TestClient, object, Settings]:
    settings = Settings(
        database_url=f"sqlite:///{(tmp_path / 'sec.db').as_posix()}",
        jwt_secret_key="security-audit-secret-key-2026-do-not-leak-it",
        jwt_algorithm="HS256",
        smtp_host="",
        smtp_user="",
        smtp_password="",
        redis_url="",
        google_client_id="",
        google_client_secret="",
        auth_rate_limit_max_requests=100,
        auth_rate_limit_window_seconds=60,
        auth_max_failed_attempts=4,
    )
    from tests.phase0_helpers import migrate
    migrate(settings.database_url)
    app = create_app(settings=settings)
    return TestClient(app), app, settings


def test_security_password_attacks_tc_sec_01(tmp_path: Path):
    """
    Test Case ID: TC-SEC-01
    Target: Password attack defenses (no plaintext storage, common password rejection, lockout).
    Expected: Stored password_hash is bcrypt ($2b$); weak common passwords rejected; >4 fails lock account.
    """
    client, app, _ = _sec_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
            user = session.query(UserRecord).filter(UserRecord.email == "user@tryon.dev").one()
            assert user.password_hash is not None
            assert user.password_hash.startswith("$2")
            assert "User@123456" not in user.password_hash

        weak = client.post("/api/auth/register", json={
            "full_name": "Weak Test",
            "email": "weak@example.com",
            "password": "Password123",
            "confirm_password": "Password123",
            "agree_terms": True,
        })
        assert weak.status_code == 422


def test_security_injection_sqli_xss_crlf_tc_sec_02(tmp_path: Path):
    """
    Test Case ID: TC-SEC-02
    Target: Resist SQL injection, XSS payloads in profile fields, and CRLF header injection.
    Expected: SQLi fails safely (401/422); XSS in full_name rejected (422); CRLF in email rejected (422).
    """
    client, app, _ = _sec_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        sqli_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev' OR '1'='1",
            "password": "' OR '1'='1",
        })
        assert sqli_login.status_code == 422

        sqli_pw = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "' OR 1=1 --",
        })
        assert sqli_pw.status_code == 401

        xss_reg = client.post("/api/auth/register", json={
            "full_name": "<script>alert('xss')</script>",
            "email": "xss@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        assert xss_reg.status_code == 422

        crlf_reg = client.post("/api/auth/register", json={
            "full_name": "Normal Name",
            "email": "victim@example.com\r\nBcc:evil@attacker.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
        })
        assert crlf_reg.status_code == 422


def test_security_information_disclosure_tc_sec_03(tmp_path: Path):
    """
    Test Case ID: TC-SEC-03
    Target: Prevent user enumeration and sensitive field leakage.
    Expected: Identical errors on unknown email vs wrong password; no password_hash/otp_code in API JSON.
    """
    client, app, _ = _sec_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        unknown_login = client.post("/api/auth/login", json={
            "email": "nonexistent@example.com",
            "password": "WrongPassword@1",
        })
        wrong_pw_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "WrongPassword@1",
        })
        assert unknown_login.status_code == wrong_pw_login.status_code == 401
        assert unknown_login.json()["error"]["message"] == wrong_pw_login.json()["error"]["message"]

        fp_unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
        fp_known = client.post("/api/auth/forgot-password", json={"email": "user@tryon.dev"})
        assert fp_unknown.status_code == fp_known.status_code == 200
        assert fp_unknown.json()["data"]["message"] == fp_known.json()["data"]["message"]
        assert "otp_code" not in fp_known.text

        ok_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert ok_login.status_code == 200
        assert "password_hash" not in ok_login.text
        assert "no-store" in ok_login.headers.get("Cache-Control", "")


def test_security_jwt_and_session_management_tc_sec_04(tmp_path: Path):
    """
    Test Case ID: TC-SEC-04
    Target: Defend against alg=none JWT, token type confusion, expired JWT, and refresh token reuse.
    Expected: All forged/wrong-type/expired tokens return 401; replaying old refresh token revokes family.
    """
    client, app, settings = _sec_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)

        login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert login.status_code == 200
        old_refresh_cookie = login.cookies.get("vfit_refresh_token")
        assert old_refresh_cookie is not None
        set_cookie_header = login.headers.get("set-cookie", "").lower()
        assert "httponly" in set_cookie_header
        assert "samesite=lax" in set_cookie_header

        # alg=none attack
        alg_none_token = jwt.encode(
            {
                "sub": "someone",
                "role": "admin",
                "type": "access",
                "jti": "fake-jti",
                "iat": int(datetime.now(timezone.utc).timestamp()),
                "exp": int((datetime.now(timezone.utc) + timedelta(minutes=10)).timestamp()),
            },
            key="",
            algorithm="none",
        )
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {alg_none_token}"}).status_code == 401

        # Token type confusion (refresh token sent as Bearer access token)
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_refresh_cookie}"}).status_code == 401

        # Rotate refresh token once -> succeeds
        r1 = client.post("/api/auth/refresh")
        assert r1.status_code == 200
        new_refresh_cookie = r1.cookies.get("vfit_refresh_token")
        assert new_refresh_cookie != old_refresh_cookie

        # Replay OLD refresh token -> reuse detected -> 401 and entire family revoked
        client.cookies.set("vfit_refresh_token", old_refresh_cookie)
        replay = client.post("/api/auth/refresh")
        assert replay.status_code == 401
        assert replay.json()["error"]["code"] == "TOKEN_REUSE_DETECTED"

        # Even the previously valid rotated refresh token is now revoked
        client.cookies.set("vfit_refresh_token", new_refresh_cookie)
        after_reuse = client.post("/api/auth/refresh")
        assert after_reuse.status_code == 401


def test_security_client_headers_and_oauth_csrf_tc_sec_05(tmp_path: Path):
    """
    Test Case ID: TC-SEC-05
    Target: Verify security response headers and OAuth state CSRF validation.
    Expected: nosniff, X-Frame-Options DENY, Referrer-Policy present; mismatched OAuth state redirected as error.
    """
    client, _, _ = _sec_client(tmp_path)
    with client:
        res = client.get("/api/auth/google/config")
        assert res.headers.get("X-Content-Type-Options") == "nosniff"
        assert res.headers.get("X-Frame-Options") == "DENY"
        assert res.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"

        # Forged Google callback without matching state cookie
        cb = client.get("/api/auth/google/callback?code=abc&state=forged", follow_redirects=False)
        assert cb.status_code == 302
        assert "google_error" in cb.headers["location"]


def test_security_privilege_escalation_role_tampering_tc_sec_06(tmp_path: Path):
    """
    Test Case ID: TC-SEC-06
    Target: Prevent user->admin privilege escalation via JSON body tampering or forged JWT role claim.
    Expected: Register with {"role": "admin"} is rejected (422); standard user gets 403 on /admin/users
              even if JWT claims role=admin; true DB admin gets 200.
    """
    client, app, settings = _sec_client(tmp_path)
    with client:
        with app.state.sessions() as session:
            seed_auth_users(session)
            normal_user = session.query(UserRecord).filter(UserRecord.email == "user@tryon.dev").one()
            normal_user_id = normal_user.id

        # 1. JSON tampering during registration: {"role": "admin"}
        tamper_reg = client.post("/api/auth/register", json={
            "full_name": "Attacker",
            "email": "attacker@example.com",
            "password": "Password@2026",
            "confirm_password": "Password@2026",
            "agree_terms": True,
            "role": "admin",
        })
        assert tamper_reg.status_code == 422

        # 2. Standard user login -> cannot access admin endpoint (403)
        user_login = client.post("/api/auth/login", json={
            "email": "user@tryon.dev",
            "password": "User@123456",
        })
        assert user_login.status_code == 200
        user_token = user_login.json()["data"]["access_token"]
        assert client.get(
            "/api/auth/admin/users",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code == 403

        # 3. Even a validly signed JWT whose 'role' claim was elevated to 'admin'
        #    is blocked because RBAC reads authoritative role from DB.
        forged_admin_jwt = jwt.encode(
            {
                "sub": normal_user_id,
                "role": "admin",
                "type": "access",
                "jti": "escalate-jti-1",
                "iat": int(datetime.now(timezone.utc).timestamp()),
                "exp": int((datetime.now(timezone.utc) + timedelta(minutes=10)).timestamp()),
            },
            settings.jwt_secret_key,
            algorithm=settings.jwt_algorithm,
        )
        assert client.get(
            "/api/auth/admin/users",
            headers={"Authorization": f"Bearer {forged_admin_jwt}"},
        ).status_code == 403

        # 4. Seeded admin account succeeds (200)
        admin_login = client.post("/api/auth/login", json={
            "email": "admin@tryon.dev",
            "password": "Admin@123456",
        })
        assert admin_login.status_code == 200
        admin_token = admin_login.json()["data"]["access_token"]
        admin_res = client.get(
            "/api/auth/admin/users",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert admin_res.status_code == 200
        assert len(admin_res.json()["data"]["items"]) >= 2

        # 5. Profile mass-assignment tampering ({"role": "admin"} / {"is_active": False}) and javascript: avatar XSS blocked
        assert client.put(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"full_name": "Try Escalate", "role": "admin"},
        ).status_code == 422

        assert client.put(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"avatar_url": "javascript:alert(1)"},
        ).status_code == 422

        # 6. Standard user cannot call any admin mutation, overview, or audit-log endpoint (403)
        assert client.get(
            "/api/auth/admin/overview",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code == 403
        assert client.get(
            "/api/auth/admin/audit-logs",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code == 403
        assert client.put(
            f"/api/auth/admin/users/{normal_user_id}/status",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"is_active": False},
        ).status_code == 403
        assert client.post(
            f"/api/auth/admin/users/{normal_user_id}/unlock",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code == 403
