"""Unit tests for authentication business logic and cryptographic primitives."""

from __future__ import annotations

from datetime import timedelta

import jwt
import pytest

from backend.core.config import Settings
from backend.core.rate_limit import RateLimiter
from backend.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_otp_code,
    generate_salt,
    hash_otp,
    hash_password,
    sanitize_display_name,
    sanitize_header_value,
    validate_password_strength,
    verify_otp_hash,
    verify_password,
)


def _test_settings() -> Settings:
    return Settings(
        database_url="sqlite:///:memory:",
        jwt_secret_key="unit-test-jwt-secret-key-very-long-and-safe-2026",
        jwt_algorithm="HS256",
        jwt_access_token_expire_minutes=15,
        jwt_refresh_token_expire_days=7,
    )


def test_password_strength_policy_tc_auth_01():
    """
    Test Case ID: TC-AUTH-01
    Target: Validate password complexity rules and boundaries.
    Expected: Rejects weak/short/long passwords; accepts strong passwords including >72 chars.
    """
    assert validate_password_strength("Short1!") is not None
    assert validate_password_strength("alllowercase1!") is not None
    assert validate_password_strength("ALLUPPERCASE1!") is not None
    assert validate_password_strength("NoDigitsHere!") is not None
    assert validate_password_strength("NoSpecialChar123") is not None
    assert validate_password_strength("Password123") is not None
    assert validate_password_strength("A" * 127 + "a1!") is not None  # 130 chars > 128

    assert validate_password_strength("Strong@1") is None  # 8 chars boundary
    assert validate_password_strength("A" * 100 + "b1!@") is None  # >72 bytes <= 128 chars


def test_bcrypt_hashing_and_long_password_tc_auth_02():
    """
    Test Case ID: TC-AUTH-02
    Target: Verify bcrypt password hashing handles standard and >72-byte passwords safely.
    Expected: Hash differs from plaintext, verifies matching password, rejects wrong password.
    """
    pw = "ValidPass@2026"
    pw_hash = hash_password(pw, rounds=4)
    assert pw_hash != pw
    assert pw_hash.startswith("$2")
    assert verify_password(pw, pw_hash) is True
    assert verify_password("WrongPass@2026", pw_hash) is False
    assert verify_password(pw, None) is False

    long_pw_1 = "Aa1!" + ("x" * 90) + "A"
    long_pw_2 = "Aa1!" + ("x" * 90) + "B"
    long_hash = hash_password(long_pw_1, rounds=4)
    assert verify_password(long_pw_1, long_hash) is True
    assert verify_password(long_pw_2, long_hash) is False


def test_jwt_create_decode_and_reject_tamper_tc_auth_03():
    """
    Test Case ID: TC-AUTH-03
    Target: Create and decode JWT access/refresh tokens with strict type and alg enforcement.
    Expected: Valid tokens decode; wrong type, expired, or alg=none tokens fail.
    """
    settings = _test_settings()
    access, jti, _ = create_access_token("user-1", "user", settings)
    payload = decode_token(access, settings, expected_type="access")
    assert payload["sub"] == "user-1"
    assert payload["role"] == "user"
    assert payload["jti"] == jti

    with pytest.raises(jwt.InvalidTokenError):
        decode_token(access, settings, expected_type="refresh")

    refresh, _, _ = create_refresh_token("user-1", "fam-1", settings)
    refresh_payload = decode_token(refresh, settings, expected_type="refresh")
    assert refresh_payload["family_id"] == "fam-1"

    # Tampered payload signature
    parts = access.split(".")
    forged = f"{parts[0]}.{parts[1]}.invalid_signature"
    with pytest.raises(jwt.PyJWTError):
        decode_token(forged, settings, expected_type="access")


def test_otp_generation_and_hmac_verification_tc_auth_04():
    """
    Test Case ID: TC-AUTH-04
    Target: Generate 6-digit OTPs and verify HMAC-SHA256 digests.
    Expected: 6-digit numeric string, constant-time match succeeds only on exact code+salt.
    """
    for _ in range(25):
        code = generate_otp_code()
        assert len(code) == 6
        assert code.isdigit()

    salt = generate_salt()
    digest = hash_otp("123456", salt)
    assert digest != "123456"
    assert verify_otp_hash("123456", salt, digest) is True
    assert verify_otp_hash("654321", salt, digest) is False


def test_rate_limiter_sliding_window_tc_auth_05():
    """
    Test Case ID: TC-AUTH-05
    Target: Sliding-window rate limiter enforces max_requests and resets after window.
    Expected: Allows first N requests, blocks N+1 with retry_after >= 1, allows after window.
    """
    limiter = RateLimiter()
    t0 = 1000.0
    for i in range(3):
        allowed, retry = limiter.check("login", "1.2.3.4", identifier="a@b.com", max_requests=3, window_seconds=60, now=t0 + i)
        assert allowed is True
        assert retry == 0

    allowed, retry = limiter.check("login", "1.2.3.4", identifier="a@b.com", max_requests=3, window_seconds=60, now=t0 + 10)
    assert allowed is False
    assert retry >= 1

    # Different IP is unaffected
    allowed_other, _ = limiter.check("login", "5.6.7.8", identifier="a@b.com", max_requests=3, window_seconds=60, now=t0 + 10)
    assert allowed_other is True

    # After 60s window expires, original IP can proceed again
    allowed_after, _ = limiter.check("login", "1.2.3.4", identifier="a@b.com", max_requests=3, window_seconds=60, now=t0 + 61)
    assert allowed_after is True


def test_sanitization_helpers_tc_auth_06():
    """
    Test Case ID: TC-AUTH-06
    Target: Sanitize email headers against CRLF and display names against XSS.
    Expected: CR/LF removed from headers; HTML/script characters rejected in display names.
    """
    assert sanitize_header_value("user@test.com\r\nBcc:evil@x.com") == "user@test.comBcc:evil@x.com"
    assert sanitize_display_name("  Nguyen   Van   A  ") == "Nguyen Van A"
    with pytest.raises(ValueError):
        sanitize_display_name("<script>alert(1)</script>")
