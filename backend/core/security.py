"""Cryptographic primitives, password policy, JWT tokens, and OTP utilities."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from backend.core.config import Settings

COMMON_WEAK_PASSWORDS = frozenset({
    "password", "password123", "12345678", "123456789", "qwerty123",
    "admin123", "admin@123", "letmein", "welcome1", "abc12345",
})

_UPPER_RE = re.compile(r"[A-Z]")
_LOWER_RE = re.compile(r"[a-z]")
_DIGIT_RE = re.compile(r"\d")
_SPECIAL_RE = re.compile(r"[^A-Za-z0-9\s]")
_DISALLOWED_NAME_RE = re.compile(r"[<>\"'`\x00-\x1f\x7f]")

# Pre-hashed dummy secret for constant-time user-not-found login resistance.
_DUMMY_BCRYPT_HASH = bcrypt.hashpw(b"dummy-timing-guard-vfit-2026", bcrypt.gensalt(rounds=10))


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    """Normalize SQLite naive datetimes back to UTC-aware datetimes."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def validate_password_strength(password: str) -> str | None:
    """Return an error reason if password is weak, or None if valid."""
    if not isinstance(password, str):
        return "Mật khẩu không hợp lệ"
    if len(password) < 8:
        return "Mật khẩu phải có ít nhất 8 ký tự"
    if len(password) > 128:
        return "Mật khẩu không được vượt quá 128 ký tự"
    if password.lower() in COMMON_WEAK_PASSWORDS:
        return "Mật khẩu quá phổ biến, vui lòng chọn mật khẩu mạnh hơn"
    if not _UPPER_RE.search(password):
        return "Mật khẩu phải có ít nhất 1 chữ hoa"
    if not _LOWER_RE.search(password):
        return "Mật khẩu phải có ít nhất 1 chữ thường"
    if not _DIGIT_RE.search(password):
        return "Mật khẩu phải có ít nhất 1 chữ số"
    if not _SPECIAL_RE.search(password):
        return "Mật khẩu phải có ít nhất 1 ký tự đặc biệt"
    return None


def _prehash_password(password: str) -> bytes:
    """SHA-256 + base64 pre-hash avoids bcrypt's 72-byte truncation limit."""
    digest = hashlib.sha256(password.encode("utf-8")).digest()
    return base64.b64encode(digest)


def hash_password(password: str, rounds: int = 12) -> str:
    salt = bcrypt.gensalt(rounds=rounds)
    return bcrypt.hashpw(_prehash_password(password), salt).decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        bcrypt.checkpw(_prehash_password(password or ""), _DUMMY_BCRYPT_HASH)
        return False
    try:
        return bcrypt.checkpw(_prehash_password(password), password_hash.encode("utf-8"))
    except ValueError:
        return False


def verify_dummy_password(password: str) -> None:
    """Run bcrypt on a dummy hash to equalize response timing on missing users."""
    bcrypt.checkpw(_prehash_password(password or ""), _DUMMY_BCRYPT_HASH)


def create_access_token(
    user_id: str,
    role: str,
    settings: Settings,
) -> tuple[str, str, datetime]:
    now = utc_now()
    jti = str(uuid.uuid4())
    expires_at = now + timedelta(minutes=settings.jwt_access_token_expire_minutes)
    payload = {
        "sub": user_id,
        "role": role,
        "type": "access",
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, jti, expires_at


def create_refresh_token(
    user_id: str,
    family_id: str,
    settings: Settings,
) -> tuple[str, str, datetime]:
    now = utc_now()
    jti = str(uuid.uuid4())
    expires_at = now + timedelta(days=settings.jwt_refresh_token_expire_days)
    payload = {
        "sub": user_id,
        "family_id": family_id,
        "type": "refresh",
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return token, jti, expires_at


def decode_token(
    token: str,
    settings: Settings,
    expected_type: str,
) -> dict:
    """Decode and strictly verify JWT signature, algorithm, expiry, and token type."""
    if not token or len(token) > 4096:
        raise jwt.InvalidTokenError("Malformed token")
    header = jwt.get_unverified_header(token)
    alg = header.get("alg")
    if alg != settings.jwt_algorithm or str(alg).lower() == "none":
        raise jwt.InvalidAlgorithmError("Disallowed JWT algorithm")
    payload = jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["sub", "jti", "exp", "iat", "type"]},
    )
    if payload.get("type") != expected_type:
        raise jwt.InvalidTokenError("Unexpected token type")
    return payload


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def generate_salt() -> str:
    return secrets.token_hex(16)


def hash_otp(code: str, salt: str) -> str:
    return hmac.new(
        salt.encode("utf-8"),
        code.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_otp_hash(code: str, salt: str, expected_hash: str) -> bool:
    computed = hash_otp(code, salt)
    return hmac.compare_digest(computed, expected_hash)


def sanitize_header_value(value: str) -> str:
    """Strip CR/LF and ASCII control characters to prevent SMTP/HTTP header injection."""
    return re.sub(r"[\r\n\x00-\x1f\x7f]+", "", value).strip()


def sanitize_display_name(name: str) -> str:
    cleaned = " ".join(name.strip().split())
    if not cleaned:
        raise ValueError("Họ và tên không được để trống")
    if _DISALLOWED_NAME_RE.search(cleaned):
        raise ValueError("Họ và tên chứa ký tự không hợp lệ")
    return cleaned
