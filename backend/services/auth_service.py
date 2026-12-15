"""Authentication, OTP, JWT session rotation, lockout, and Google OAuth service."""

from __future__ import annotations

import hashlib
import base64
import hmac
import logging
import math
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Callable
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import BackgroundTasks
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.exc import IntegrityError

from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.permissions import permissions_for_role
from backend.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    ensure_utc,
    generate_otp_code,
    generate_salt,
    hash_otp,
    hash_password,
    hash_token,
    utc_now,
    verify_dummy_password,
    verify_otp_hash,
    verify_password,
)
from backend.db.auth_repository import AuthRepository
from backend.db.models import UserRecord
from backend.schemas.auth import (
    AdminOverviewStatsResponse,
    AdminUserResponse,
    AuditLogResponse,
    AuthTokenResponse,
    BodyProfileSchema,
    MessageResponse,
    PaginatedResponse,
    UserPublicResponse,
)
from backend.services.cache_service import CacheService
from backend.services.admin_guard import lock_and_recheck_admin
from backend.services.email_service import EmailService

logger = logging.getLogger(__name__)

GoogleTokenVerifier = Callable[[str, Settings], dict[str, Any]]
GOOGLE_JWKS = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", timeout=10)
GOOGLE_IAT_CLOCK_SKEW_SECONDS = 10

ADMIN_CACHE_PREFIX = "vfit:auth:admin:"
HIGH_RISK_AUDIT_EVENTS: tuple[str, ...] = (
    "login_failed",
    "login_blocked_locked",
    "account_locked",
    "refresh_token_reuse_detected",
    "verify_otp_failed",
    "reset_password_otp_failed",
    "forgot_password_google_only_blocked",
    "change_password_failed",
)


@dataclass(frozen=True)
class SessionTokensResult:
    response: AuthTokenResponse
    refresh_token: str
    refresh_max_age: int


def default_google_id_token_verifier(id_token: str, settings: Settings) -> dict[str, Any]:
    """Verify Google signatures using its fixed JWKS, never put tokens in URLs."""
    try:
        key = GOOGLE_JWKS.get_signing_key_from_jwt(id_token).key
        claims = jwt.decode(
            id_token, key, algorithms=["RS256"], audience=settings.google_client_id,
            issuer=["accounts.google.com", "https://accounts.google.com"],
            options={"require": ["iss", "aud", "exp", "iat", "sub"], "verify_iat": False},
        )
        # Google and the local clock may differ slightly; expiration and nbf
        # remain subject to PyJWT's strict checks without a general leeway.
        issued_at = int(claims["iat"])
        if issued_at > utc_now().timestamp() + GOOGLE_IAT_CLOCK_SKEW_SECONDS:
            raise jwt.ImmatureSignatureError("Token issued too far in the future")
    except jwt.PyJWKClientConnectionError as exc:
        raise AppException(502, "GOOGLE_VERIFY_FAILED", "Không thể kết nối máy chủ xác thực Google.") from exc
    except (jwt.PyJWTError, ValueError, TypeError, OverflowError) as exc:
        raise AppException(401, "INVALID_GOOGLE_TOKEN", "Google token không hợp lệ hoặc đã hết hạn.") from exc
    audience = claims.get("aud")
    authorized_party = claims.get("azp")
    if (authorized_party is not None and authorized_party != settings.google_client_id) or (
        isinstance(audience, list) and len(audience) > 1 and authorized_party != settings.google_client_id
    ):
        raise AppException(401, "INVALID_GOOGLE_TOKEN", "Google token không thuộc ứng dụng này.")
    if str(claims.get("email_verified", "")).lower() != "true":
        raise AppException(401, "GOOGLE_EMAIL_UNVERIFIED", "Tài khoản Google chưa xác minh email.")
    return claims


def _is_google_only_account(user: UserRecord) -> bool:
    return user.provider == "google" and user.password_hash is None


def _google_only_reset_error() -> AppException:
    return AppException(
        400,
        "GOOGLE_ACCOUNT_ONLY",
        "Tài khoản này sử dụng đăng nhập bằng Google và không dùng mật khẩu. Vui lòng chọn 'Đăng nhập với Google'.",
    )


def to_public_user(user: UserRecord) -> UserPublicResponse:
    body_profile = (
        BodyProfileSchema.model_validate(user.body_profile_json)
        if user.body_profile_json
        else None
    )
    return UserPublicResponse(
        id=user.id,
        email=user.email,
        name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        provider=user.provider,  # type: ignore[arg-type]
        avatarUrl=user.avatar_url,
        isVerified=user.is_verified,
        hasPassword=bool(user.password_hash),
        bodyProfile=body_profile,
        createdAt=ensure_utc(user.created_at),
    )


def to_admin_user(user: UserRecord) -> AdminUserResponse:
    pub = to_public_user(user)
    return AdminUserResponse(
        **pub.model_dump(),
        isActive=user.is_active,
        failedLoginAttempts=user.failed_login_attempts,
        lockedUntil=ensure_utc(user.locked_until) if user.locked_until else None,
        lastLoginAt=ensure_utc(user.last_login_at) if user.last_login_at else None,
    )


class AuthService:
    def __init__(
        self,
        settings: Settings,
        sessions: sessionmaker,
        email_service: EmailService,
        google_verifier: GoogleTokenVerifier | None = None,
        cache_service: CacheService | None = None,
    ) -> None:
        self.settings = settings
        self.sessions = sessions
        self.repo = AuthRepository(sessions)
        self.email_service = email_service
        self.google_verifier = google_verifier or default_google_id_token_verifier
        self.cache = cache_service or CacheService(
            redis_url=settings.redis_url,
            default_ttl_seconds=settings.redis_cache_ttl_seconds,
        )

    def _invalidate_admin_cache(self) -> None:
        self.cache.delete_prefix(ADMIN_CACHE_PREFIX)

    def _make_admin_cache_key(self, namespace: str, **params: Any) -> str:
        raw = "|".join(f"{k}={params[k]!r}" for k in sorted(params))
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
        return f"{ADMIN_CACHE_PREFIX}{namespace}:{digest}"

    def _issue_session_tokens(
        self,
        session: Session,
        user: UserRecord,
        *,
        message: str,
        family_id: str | None = None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        fam_id = family_id or str(uuid.uuid4())
        access_token, _, _ = create_access_token(user.id, user.role, self.settings)
        refresh_token, refresh_jti, refresh_exp = create_refresh_token(
            user.id, fam_id, self.settings
        )
        self.repo.create_refresh_token(
            session,
            user_id=user.id,
            token_hash=hash_token(refresh_token),
            jti=refresh_jti,
            family_id=fam_id,
            expires_at=refresh_exp,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return SessionTokensResult(
            response=AuthTokenResponse(
                user=to_public_user(user),
                access_token=access_token,
                expires_in=self.settings.jwt_access_token_expire_minutes * 60,
                message=message,
            ),
            refresh_token=refresh_token,
            refresh_max_age=self.settings.jwt_refresh_token_expire_days * 86400,
        )

    def _create_otp_for_user(
        self,
        session: Session,
        *,
        user: UserRecord,
        purpose: str,
    ) -> dict[str, str]:
        self.repo.invalidate_active_otps(session, email=user.email, purpose=purpose)
        otp_code = generate_otp_code()
        salt = generate_salt()
        expires_at = utc_now() + timedelta(minutes=self.settings.otp_expire_minutes)
        self.repo.create_otp(
            session,
            user_id=user.id,
            email=user.email,
            purpose=purpose,
            code_hash=hash_otp(otp_code, salt),
            salt=salt,
            expires_at=expires_at,
        )
        return {
            "to_email": user.email,
            "full_name": user.full_name,
            "otp_code": otp_code,
            "purpose": purpose,
        }

    def _dispatch_otp_email(
        self,
        email_payload: dict[str, str] | None,
        background_tasks: BackgroundTasks | None,
    ) -> None:
        if email_payload is None:
            return
        if background_tasks is not None and self.email_service.is_smtp_configured():
            background_tasks.add_task(self.email_service.send_otp_email_background, **email_payload)
        else:
            self.email_service.send_otp_email(**email_payload)

    def register(
        self,
        *,
        full_name: str,
        email: str,
        password: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        pending_error: AppException | None = None
        response: MessageResponse | None = None
        email_payload: dict[str, str] | None = None
        with self.sessions.begin() as session:
            existing = self.repo.get_user_by_email(session, normalized_email)
            if existing is not None:
                if existing.is_verified:
                    self.repo.add_audit_log(
                        session,
                        event_type="register_conflict",
                        success=False,
                        user_id=existing.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                        detail="Email already registered",
                    )
                    pending_error = AppException(
                        409,
                        "EMAIL_ALREADY_EXISTS",
                        "Email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng chức năng quên mật khẩu.",
                    )
                else:
                    # Refresh unverified local account password & resend OTP
                    existing.full_name = full_name
                    existing.password_hash = hash_password(password)
                    existing.updated_at = utc_now()
                    email_payload = self._create_otp_for_user(session, user=existing, purpose="register")
                    self.repo.add_audit_log(
                        session,
                        event_type="register_otp_reissued",
                        success=True,
                        user_id=existing.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                    )
                    response = MessageResponse(
                        message="Đã gửi lại mã OTP xác thực tới email của bạn. Vui lòng kiểm tra hộp thư.",
                        email=normalized_email,
                        requires_otp=True,
                    )
            else:
                user = self.repo.create_user(
                    session,
                    email=normalized_email,
                    full_name=full_name,
                    password_hash=hash_password(password),
                    provider="local",
                    is_verified=False,
                )
                email_payload = self._create_otp_for_user(session, user=user, purpose="register")
                self.repo.add_audit_log(
                    session,
                    event_type="register",
                    success=True,
                    user_id=user.id,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )
                response = MessageResponse(
                    message="Đăng ký thành công! Vui lòng kiểm tra email để nhập mã OTP xác thực.",
                    email=normalized_email,
                    requires_otp=True,
                )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        self._dispatch_otp_email(email_payload, background_tasks)
        assert response is not None
        return response

    def verify_register_otp(
        self,
        *,
        email: str,
        otp_code: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        normalized_email = email.lower().strip()
        now = utc_now()
        pending_error: AppException | None = None
        result: SessionTokensResult | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_email(session, normalized_email)
            otp = self.repo.get_latest_otp(session, email=normalized_email, purpose="register")
            if user is None or otp is None:
                pending_error = AppException(400, "INVALID_OTP", "Mã OTP không hợp lệ hoặc đã hết hạn.")
            elif ensure_utc(otp.expires_at) <= now:
                otp.consumed_at = now
                pending_error = AppException(400, "OTP_EXPIRED", "Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.")
            elif not verify_otp_hash(otp_code, otp.salt, otp.code_hash):
                otp.attempts += 1
                self.repo.add_audit_log(
                    session,
                    event_type="verify_otp_failed",
                    success=False,
                    user_id=user.id,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                    detail=f"Attempt {otp.attempts}",
                )
                if otp.attempts > self.settings.auth_max_failed_attempts:
                    otp.consumed_at = now
                    pending_error = AppException(
                        423,
                        "OTP_LOCKED",
                        "Bạn đã nhập sai mã OTP quá nhiều lần. Mã cũ đã bị hủy, vui lòng gửi lại mã mới.",
                    )
                else:
                    pending_error = AppException(400, "INVALID_OTP", "Mã OTP không chính xác.")
            else:
                otp.consumed_at = now
                user.is_verified = True
                user.last_login_at = now
                user.updated_at = now
                self.repo.add_audit_log(
                    session,
                    event_type="verify_otp_success",
                    success=True,
                    user_id=user.id,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )
                result = self._issue_session_tokens(
                    session,
                    user,
                    message="Xác thực email thành công! Chào mừng bạn đến với AI TRY-ON.",
                    ip_address=ip_address,
                    user_agent=user_agent,
                )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        assert result is not None
        return result

    def resend_otp(
        self,
        *,
        email: str,
        purpose: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        now = utc_now()
        email_payload: dict[str, str] | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_email(session, normalized_email)
            if user is None:
                if purpose == "reset_password":
                    return MessageResponse(
                        message="Nếu email tồn tại trong hệ thống, mã OTP mới đã được gửi.",
                        email=normalized_email,
                        requires_otp=True,
                    )
                raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy tài khoản với email này.")

            if purpose == "register" and user.is_verified:
                raise AppException(400, "ALREADY_VERIFIED", "Tài khoản này đã được xác thực trước đó.")

            if purpose == "reset_password" and _is_google_only_account(user):
                raise _google_only_reset_error()

            latest = self.repo.get_latest_otp(
                session,
                email=normalized_email,
                purpose=purpose,
                include_consumed=True,
            )
            if latest is not None:
                elapsed = (now - ensure_utc(latest.created_at)).total_seconds()
                if elapsed < self.settings.otp_resend_cooldown_seconds:
                    wait_sec = max(1, int(self.settings.otp_resend_cooldown_seconds - elapsed))
                    raise AppException(
                        429,
                        "OTP_COOLDOWN",
                        f"Vui lòng chờ {wait_sec} giây trước khi gửi lại mã OTP.",
                        headers={"Retry-After": str(wait_sec)},
                    )

            email_payload = self._create_otp_for_user(session, user=user, purpose=purpose)
            self.repo.add_audit_log(
                session,
                event_type="otp_resent",
                success=True,
                user_id=user.id,
                email=normalized_email,
                ip_address=ip_address,
                user_agent=user_agent,
                detail=purpose,
            )

        self._invalidate_admin_cache()
        self._dispatch_otp_email(email_payload, background_tasks)
        return MessageResponse(
            message="Đã gửi lại mã OTP mới tới email của bạn.",
            email=normalized_email,
            requires_otp=True,
        )

    def login(
        self,
        *,
        email: str,
        password: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        normalized_email = email.lower().strip()
        now = utc_now()
        pending_error: AppException | None = None
        result: SessionTokensResult | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_email(session, normalized_email)
            if user is None:
                verify_dummy_password(password)
                self.repo.add_audit_log(
                    session,
                    event_type="login_failed",
                    success=False,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                    detail="Unknown email",
                )
                pending_error = AppException(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.")
            elif not user.is_active:
                verify_dummy_password(password)
                pending_error = AppException(403, "ACCOUNT_DISABLED", "Tài khoản đã bị vô hiệu hóa.")
            elif user.locked_until is not None and ensure_utc(user.locked_until) > now:
                remaining = max(1, int((ensure_utc(user.locked_until) - now).total_seconds()))
                self.repo.add_audit_log(
                    session,
                    event_type="login_blocked_locked",
                    success=False,
                    user_id=user.id,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )
                pending_error = AppException(
                    423,
                    "ACCOUNT_LOCKED",
                    f"Tài khoản đang tạm khóa do nhập sai quá nhiều lần. Vui lòng thử lại sau {remaining} giây.",
                    headers={"Retry-After": str(remaining)},
                )
            elif not verify_password(password, user.password_hash):
                user.failed_login_attempts += 1
                user.updated_at = now
                if user.failed_login_attempts > self.settings.auth_max_failed_attempts:
                    user.lockout_count += 1
                    lock_seconds = min(
                        3600,
                        self.settings.auth_lockout_base_seconds * (2 ** (user.lockout_count - 1)),
                    )
                    user.locked_until = now + timedelta(seconds=lock_seconds)
                    user.failed_login_attempts = 0
                    self.repo.add_audit_log(
                        session,
                        event_type="account_locked",
                        success=False,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                        detail=f"Locked for {lock_seconds}s",
                    )
                    pending_error = AppException(
                        423,
                        "ACCOUNT_LOCKED",
                        f"Bạn đã nhập sai quá {self.settings.auth_max_failed_attempts} lần. "
                        f"Tài khoản bị khóa tạm thời {lock_seconds} giây.",
                        headers={"Retry-After": str(lock_seconds)},
                    )
                else:
                    self.repo.add_audit_log(
                        session,
                        event_type="login_failed",
                        success=False,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                        detail=f"Wrong password ({user.failed_login_attempts})",
                    )
                    pending_error = AppException(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.")
            elif not user.is_verified:
                pending_error = AppException(
                    403,
                    "EMAIL_NOT_VERIFIED",
                    "Tài khoản chưa xác thực OTP qua email. Vui lòng xác thực trước khi đăng nhập.",
                )
            else:
                user.failed_login_attempts = 0
                user.lockout_count = 0
                user.locked_until = None
                user.last_login_at = now
                user.updated_at = now
                self.repo.add_audit_log(
                    session,
                    event_type="login_success",
                    success=True,
                    user_id=user.id,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )
                result = self._issue_session_tokens(
                    session,
                    user,
                    message="Đăng nhập thành công!",
                    ip_address=ip_address,
                    user_agent=user_agent,
                )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        assert result is not None
        return result

    def refresh_session(
        self,
        *,
        refresh_token: str | None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        if not refresh_token:
            raise AppException(401, "MISSING_REFRESH_TOKEN", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")

        try:
            payload = decode_token(refresh_token, self.settings, expected_type="refresh")
        except jwt.PyJWTError as exc:
            raise AppException(401, "INVALID_REFRESH_TOKEN", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.") from exc

        token_digest = hash_token(refresh_token)
        now = utc_now()
        pending_error: AppException | None = None
        result: SessionTokensResult | None = None
        with self.sessions.begin() as session:
            record = self.repo.get_refresh_token_by_hash(session, token_digest)
            if record is None:
                pending_error = AppException(401, "INVALID_REFRESH_TOKEN", "Refresh token không tồn tại.")
            elif record.revoked_at is not None:
                # Token reuse detected: revoke entire family immediately.
                self.repo.revoke_refresh_family(session, record.family_id)
                reuse_user = self.repo.get_user_by_id(session, record.user_id)
                self.repo.add_audit_log(
                    session,
                    event_type="refresh_token_reuse_detected",
                    success=False,
                    user_id=record.user_id,
                    email=reuse_user.email if reuse_user else None,
                    ip_address=ip_address,
                    user_agent=user_agent,
                    detail=f"Family {record.family_id} revoked",
                )
                pending_error = AppException(
                    401,
                    "TOKEN_REUSE_DETECTED",
                    "Phát hiện bất thường về phiên đăng nhập. Vui lòng đăng nhập lại.",
                )
            elif ensure_utc(record.expires_at) <= now:
                record.revoked_at = now
                pending_error = AppException(401, "REFRESH_TOKEN_EXPIRED", "Phiên đăng nhập đã hết hạn.")
            else:
                user = self.repo.get_user_by_id(session, payload["sub"])
                if user is None or not user.is_active:
                    pending_error = AppException(401, "USER_INACTIVE", "Tài khoản không còn hoạt động.")
                elif user.locked_until and ensure_utc(user.locked_until) > now:
                    pending_error = AppException(401, "USER_LOCKED", "Tài khoản đang bị khóa.")
                else:
                    result = self._issue_session_tokens(
                        session,
                        user,
                        message="Làm mới phiên đăng nhập thành công.",
                        family_id=record.family_id,
                        ip_address=ip_address,
                        user_agent=user_agent,
                    )
                    new_jti = decode_token(result.refresh_token, self.settings, expected_type="refresh")["jti"]
                    record.revoked_at = now
                    record.replaced_by_jti = new_jti

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        assert result is not None
        return result

    def logout(
        self,
        *,
        access_token: str | None,
        refresh_token: str | None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> MessageResponse:
        with self.sessions.begin() as session:
            user_id: str | None = None
            if access_token:
                try:
                    payload = decode_token(access_token, self.settings, expected_type="access")
                    user_id = payload.get("sub")
                    exp_ts = payload.get("exp")
                    if payload.get("jti") and user_id and exp_ts:
                        from datetime import datetime, timezone
                        self.repo.revoke_access_token(
                            session,
                            jti=payload["jti"],
                            user_id=user_id,
                            expires_at=datetime.fromtimestamp(exp_ts, tz=timezone.utc),
                        )
                except jwt.PyJWTError:
                    pass

            if refresh_token:
                record = self.repo.get_refresh_token_by_hash(session, hash_token(refresh_token))
                if record is not None:
                    if record.revoked_at is None:
                        record.revoked_at = utc_now()
                    user_id = user_id or record.user_id

            logout_user = self.repo.get_user_by_id(session, user_id) if user_id else None
            self.repo.add_audit_log(
                session,
                event_type="logout",
                success=True,
                user_id=user_id,
                email=logout_user.email if logout_user else None,
                ip_address=ip_address,
                user_agent=user_agent,
            )
        self._invalidate_admin_cache()
        return MessageResponse(message="Đã đăng xuất an toàn.")

    def forgot_password(
        self,
        *,
        email: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
        background_tasks: BackgroundTasks | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        generic_msg = "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi."
        pending_error: AppException | None = None
        email_payload: dict[str, str] | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_email(session, normalized_email)
            if user is not None and user.is_active:
                if _is_google_only_account(user):
                    self.repo.add_audit_log(
                        session,
                        event_type="forgot_password_google_only_blocked",
                        success=False,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                    )
                    pending_error = _google_only_reset_error()
                else:
                    email_payload = self._create_otp_for_user(session, user=user, purpose="reset_password")
                    self.repo.add_audit_log(
                        session,
                        event_type="forgot_password_otp_sent",
                        success=True,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                    )
            else:
                self.repo.add_audit_log(
                    session,
                    event_type="forgot_password_unknown_email",
                    success=False,
                    email=normalized_email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        self._dispatch_otp_email(email_payload, background_tasks)
        return MessageResponse(message=generic_msg, email=normalized_email, requires_otp=True)

    def reset_password(
        self,
        *,
        email: str,
        otp_code: str,
        new_password: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        now = utc_now()
        pending_error: AppException | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_email(session, normalized_email)
            if user is not None and _is_google_only_account(user):
                pending_error = _google_only_reset_error()
            else:
                otp = self.repo.get_latest_otp(session, email=normalized_email, purpose="reset_password")
                if user is None or otp is None:
                    pending_error = AppException(400, "INVALID_OTP", "Mã OTP đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.")
                elif ensure_utc(otp.expires_at) <= now:
                    otp.consumed_at = now
                    pending_error = AppException(400, "OTP_EXPIRED", "Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.")
                elif not verify_otp_hash(otp_code, otp.salt, otp.code_hash):
                    otp.attempts += 1
                    self.repo.add_audit_log(
                        session,
                        event_type="reset_password_otp_failed",
                        success=False,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                        detail=f"Attempt {otp.attempts}",
                    )
                    if otp.attempts > self.settings.auth_max_failed_attempts:
                        otp.consumed_at = now
                        pending_error = AppException(
                            423,
                            "OTP_LOCKED",
                            "Bạn đã nhập sai OTP quá nhiều lần. Vui lòng yêu cầu mã OTP đặt lại mật khẩu mới.",
                        )
                    else:
                        pending_error = AppException(400, "INVALID_OTP", "Mã OTP không chính xác.")
                else:
                    otp.consumed_at = now
                    user.password_hash = hash_password(new_password)
                    user.is_verified = True
                    user.failed_login_attempts = 0
                    user.lockout_count = 0
                    user.locked_until = None
                    user.updated_at = now
                    self.repo.revoke_all_user_refresh_tokens(session, user.id)
                    self.repo.add_audit_log(
                        session,
                        event_type="reset_password_success",
                        success=True,
                        user_id=user.id,
                        email=normalized_email,
                        ip_address=ip_address,
                        user_agent=user_agent,
                    )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        return MessageResponse(message="Đặt lại mật khẩu thành công! Bạn có thể đăng nhập với mật khẩu mới.")

    def google_authenticate(
        self,
        *,
        id_token: str,
        nonce: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        if not self.settings.google_client_id:
            raise AppException(
                503,
                "GOOGLE_OAUTH_NOT_CONFIGURED",
                "Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID trong .env).",
            )

        claims = self.google_verifier(id_token, self.settings)
        actual_nonce = claims.get("nonce")
        if not isinstance(actual_nonce, str) or not hmac.compare_digest(actual_nonce.encode(), nonce.encode()):
            raise AppException(401, "INVALID_GOOGLE_NONCE", "Phiên đăng nhập Google không hợp lệ.")
        return self._login_or_create_google_claims(
            claims, ip_address=ip_address, user_agent=user_agent
        )

    def _login_or_create_google_claims(
        self,
        claims: dict[str, Any],
        *,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        sub = str(claims.get("sub") or "").strip()
        email = str(claims.get("email") or "").lower().strip()
        if not sub or not email:
            raise AppException(401, "INVALID_GOOGLE_CLAIMS", "Thiếu thông tin định danh từ Google.")

        name = str(claims.get("name") or email.split("@")[0]).strip()[:120]
        picture = str(claims.get("picture") or "").strip() or None
        now = utc_now()

        with self.sessions.begin() as session:
            user = self.repo.get_user_by_google_sub(session, sub)
            if user is None:
                user = self.repo.get_user_by_email(session, email)
                if user is not None:
                    raise AppException(409, "GOOGLE_ACCOUNT_LINK_REQUIRED", "Email đã có tài khoản; cần xác minh trước khi liên kết Google.")
                else:
                    try:
                        with session.begin_nested():
                            user = self.repo.create_user(
                                session, email=email, full_name=name, password_hash=None,
                                provider="google", google_sub=sub, avatar_url=picture, is_verified=True,
                            )
                    except IntegrityError:
                        user = self.repo.get_user_by_google_sub(session, sub)
                        if user is None:
                            raise AppException(409, "GOOGLE_ACCOUNT_LINK_REQUIRED", "Email đã có tài khoản; cần xác minh trước khi liên kết Google.")

            if not user.is_active:
                raise AppException(403, "ACCOUNT_DISABLED", "Tài khoản đã bị vô hiệu hóa.")
            if user.locked_until and ensure_utc(user.locked_until) > now:
                raise AppException(403, "ACCOUNT_LOCKED", "Tài khoản đang bị khóa.")

            user.last_login_at = now
            user.updated_at = now
            self.repo.add_audit_log(
                session,
                event_type="google_login_success",
                success=True,
                user_id=user.id,
                email=user.email,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            result = self._issue_session_tokens(
                session,
                user,
                message="Đăng nhập Google thành công!",
                ip_address=ip_address,
                user_agent=user_agent,
            )
        self._invalidate_admin_cache()
        return result

    def build_google_oauth_url(self) -> tuple[str, str]:
        if not self.settings.google_client_id or not self.settings.google_client_secret:
            raise AppException(
                503,
                "GOOGLE_OAUTH_NOT_CONFIGURED",
                "Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trong .env).",
            )
        state = secrets.token_urlsafe(32)
        nonce = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(64)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
        self.cache.oauth_set("vfit:oauth:" + hashlib.sha256(state.encode()).hexdigest(),
                            {"nonce": nonce, "verifier": verifier}, memory=self.settings.oauth_state_store == "memory", ttl_seconds=300)
        params = urlencode({
            "client_id": self.settings.google_client_id,
            "redirect_uri": self.settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "access_type": "offline",
            "prompt": "select_account",
        })
        return f"https://accounts.google.com/o/oauth2/v2/auth?{params}", state

    def consume_google_state(self, state: str) -> dict[str, str] | None:
        value = self.cache.oauth_consume("vfit:oauth:" + hashlib.sha256(state.encode()).hexdigest(), memory=self.settings.oauth_state_store == "memory")
        return value if isinstance(value, dict) and value.get("nonce") and value.get("verifier") else None

    def create_google_direct_challenge(self) -> tuple[str, str]:
        if not self.settings.google_client_id:
            raise AppException(503, "GOOGLE_OAUTH_NOT_CONFIGURED", "Đăng nhập Google chưa được cấu hình.")
        state, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        self.cache.oauth_set("vfit:oauth:direct:" + hashlib.sha256(state.encode()).hexdigest(),
                             {"nonce": nonce}, memory=self.settings.oauth_state_store == "memory", ttl_seconds=300)
        return state, nonce

    def consume_google_direct_challenge(self, state: str) -> str | None:
        value = self.cache.oauth_consume("vfit:oauth:direct:" + hashlib.sha256(state.encode()).hexdigest(),
                                         memory=self.settings.oauth_state_store == "memory")
        return value.get("nonce") if isinstance(value, dict) else None

    def exchange_google_code(
        self,
        *,
        code: str,
        oauth_state: dict[str, str],
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        if not self.settings.google_client_id or not self.settings.google_client_secret:
            raise AppException(
                503,
                "GOOGLE_OAUTH_NOT_CONFIGURED",
                "Đăng nhập Google chưa được cấu hình.",
            )
        try:
            token_resp = httpx.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": self.settings.google_client_id,
                    "client_secret": self.settings.google_client_secret,
                    "redirect_uri": self.settings.google_redirect_uri,
                    "grant_type": "authorization_code",
                    "code_verifier": oauth_state["verifier"],
                },
                timeout=10.0,
            )
        except httpx.HTTPError as exc:
            raise AppException(502, "GOOGLE_EXCHANGE_FAILED", "Không thể kết nối Google OAuth.") from exc

        if token_resp.status_code != 200:
            raise AppException(401, "GOOGLE_CODE_INVALID", "Mã xác thực Google không hợp lệ hoặc đã hết hạn.")

        id_token = token_resp.json().get("id_token")
        if not id_token:
            raise AppException(401, "GOOGLE_ID_TOKEN_MISSING", "Google không trả về id_token hợp lệ.")
        claims = self.google_verifier(id_token, self.settings)
        received_nonce = claims.get("nonce")
        if not isinstance(received_nonce, str) or not hmac.compare_digest(received_nonce.encode(), oauth_state["nonce"].encode()):
            raise AppException(401, "INVALID_GOOGLE_NONCE", "Phiên đăng nhập Google không hợp lệ.")
        return self._login_or_create_google_claims(
            claims, ip_address=ip_address, user_agent=user_agent
        )

    def update_profile(
        self,
        *,
        user_id: str,
        full_name: str | None = None,
        avatar_url: str | None = None,
        avatar_url_set: bool = False,
        body_profile: BodyProfileSchema | None = None,
        body_profile_set: bool = False,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> UserPublicResponse:
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_id(session, user_id)
            if user is None:
                raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")

            if full_name is not None:
                user.full_name = full_name
            if avatar_url_set:
                user.avatar_url = (
                    avatar_url
                    or f"https://api.dicebear.com/7.x/avataaars/svg?seed={user.email}"
                )
            if body_profile_set:
                user.body_profile_json = (
                    body_profile.model_dump(exclude_none=True)
                    if body_profile is not None
                    else None
                )
            user.updated_at = utc_now()
            self.repo.add_audit_log(
                session,
                event_type="profile_updated",
                success=True,
                user_id=user.id,
                email=user.email,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            public_user = to_public_user(user)
        self._invalidate_admin_cache()
        return public_user

    def change_password(
        self,
        *,
        user_id: str,
        current_password: str,
        new_password: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SessionTokensResult:
        now = utc_now()
        pending_error: AppException | None = None
        result: SessionTokensResult | None = None
        with self.sessions.begin() as session:
            user = self.repo.get_user_by_id(session, user_id)
            if user is None:
                pending_error = AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")
            elif _is_google_only_account(user):
                pending_error = AppException(
                    400,
                    "GOOGLE_ACCOUNT_ONLY",
                    "Tài khoản đăng nhập qua Google không sử dụng mật khẩu riêng.",
                )
            elif not verify_password(current_password, user.password_hash):
                self.repo.add_audit_log(
                    session,
                    event_type="change_password_failed",
                    success=False,
                    user_id=user.id,
                    email=user.email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                    detail="Wrong current password",
                )
                pending_error = AppException(
                    400,
                    "INVALID_CURRENT_PASSWORD",
                    "Mật khẩu hiện tại không chính xác.",
                )
            else:
                user.password_hash = hash_password(new_password)
                user.failed_login_attempts = 0
                user.lockout_count = 0
                user.locked_until = None
                user.updated_at = now
                self.repo.revoke_all_user_refresh_tokens(session, user.id)
                self.repo.add_audit_log(
                    session,
                    event_type="change_password_success",
                    success=True,
                    user_id=user.id,
                    email=user.email,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )
                result = self._issue_session_tokens(
                    session,
                    user,
                    message="Đổi mật khẩu thành công! Các phiên đăng nhập cũ đã được thu hồi.",
                    ip_address=ip_address,
                    user_agent=user_agent,
                )

        self._invalidate_admin_cache()
        if pending_error is not None:
            raise pending_error
        assert result is not None
        return result

    def admin_update_user_status(
        self,
        *,
        admin_user_id: str,
        target_user_id: str,
        is_active: bool,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminUserResponse:
        if admin_user_id == target_user_id and not is_active:
            raise AppException(400, "CANNOT_DISABLE_SELF", "Không thể tự vô hiệu hóa tài khoản quản trị đang đăng nhập.")

        with self.sessions.begin() as session:
            actor = lock_and_recheck_admin(session, admin_user_id)
            target = self.repo.get_user_by_id(session, target_user_id)
            if target is None:
                raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")

            if "users.write" not in permissions_for_role(actor.role) or (
                target.role == "admin" and "roles.write" not in permissions_for_role(actor.role)
            ):
                raise AppException(403, "FORBIDDEN", "Quyền quản trị không còn hợp lệ.")

            if not is_active and target.is_active and target.role == "admin":
                other_admins = session.scalar(select(func.count(UserRecord.id)).where(
                    UserRecord.role == "admin", UserRecord.is_active.is_(True), UserRecord.id != target.id,
                ))
                if not other_admins:
                    raise AppException(400, "LAST_ADMIN_FORBIDDEN", "Hệ thống phải giữ lại quản trị viên đang hoạt động.")

            target.is_active = is_active
            target.updated_at = utc_now()
            if not is_active:
                self.repo.revoke_all_user_refresh_tokens(session, target.id)
            self.repo.add_audit_log(
                session,
                event_type="admin_user_status_changed",
                success=True,
                user_id=target.id,
                email=target.email,
                ip_address=ip_address,
                user_agent=user_agent,
                detail=f"is_active={is_active} by {admin_user_id}",
            )
            updated = to_admin_user(target)
        self._invalidate_admin_cache()
        return updated

    def admin_unlock_user(
        self,
        *,
        admin_user_id: str,
        target_user_id: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> AdminUserResponse:
        with self.sessions.begin() as session:
            actor = lock_and_recheck_admin(session, admin_user_id)
            target = self.repo.get_user_by_id(session, target_user_id)
            if target is None:
                raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")

            if "users.write" not in permissions_for_role(actor.role) or (
                target.role == "admin" and "roles.write" not in permissions_for_role(actor.role)
            ):
                raise AppException(403, "FORBIDDEN", "Quyền quản trị không còn hợp lệ.")

            target.locked_until = None
            target.failed_login_attempts = 0
            target.lockout_count = 0
            target.updated_at = utc_now()
            self.repo.add_audit_log(
                session,
                event_type="admin_user_unlocked",
                success=True,
                user_id=target.id,
                email=target.email,
                ip_address=ip_address,
                user_agent=user_agent,
                detail=f"unlocked by {admin_user_id}",
            )
            updated = to_admin_user(target)
        self._invalidate_admin_cache()
        return updated

    def _to_audit_log_response(self, row: Any, joined_email: str | None = None) -> AuditLogResponse:
        return AuditLogResponse(
            id=row.id,
            user_id=row.user_id,
            email=row.email or joined_email,
            event_type=row.event_type,
            ip_address=row.ip_address,
            user_agent=row.user_agent,
            success=row.success,
            detail=row.detail,
            created_at=ensure_utc(row.created_at),
        )

    def admin_get_overview(self) -> AdminOverviewStatsResponse:
        cache_key = f"{ADMIN_CACHE_PREFIX}overview"
        cached = self.cache.get_json(cache_key)
        if cached is not None:
            return AdminOverviewStatsResponse.model_validate(cached)

        with self.sessions() as session:
            counts = self.repo.get_admin_overview_counts(
                session, risk_events=HIGH_RISK_AUDIT_EVENTS
            )
            recent_pairs, _ = self.repo.list_audit_logs_paginated(
                session, page=1, page_size=6
            )
            event_types = self.repo.list_distinct_audit_event_types(session)
            overview = AdminOverviewStatsResponse(
                **counts,
                cache_backend=self.cache.backend_name,
                recent_logs=[
                    self._to_audit_log_response(log_row, joined_email)
                    for log_row, joined_email in recent_pairs
                ],
                event_types=event_types,
            )

        self.cache.set_json(cache_key, overview.model_dump(mode="json"))
        return overview

    def admin_list_users_paginated(
        self,
        *,
        page: int = 1,
        page_size: int = 10,
        search: str | None = None,
        role: str | None = None,
        is_active: bool | None = None,
        locked_only: bool = False,
    ) -> PaginatedResponse[AdminUserResponse]:
        cache_key = self._make_admin_cache_key(
            "users",
            page=page,
            page_size=page_size,
            search=(search or "").strip().lower(),
            role=role,
            is_active=is_active,
            locked_only=locked_only,
        )
        cached = self.cache.get_json(cache_key)
        if cached is not None:
            return PaginatedResponse[AdminUserResponse].model_validate(cached)

        with self.sessions() as session:
            users, total = self.repo.list_users_paginated(
                session,
                page=page,
                page_size=page_size,
                search=search,
                role=role,
                is_active=is_active,
                locked_only=locked_only,
            )
            total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
            result = PaginatedResponse[AdminUserResponse](
                items=[to_admin_user(u) for u in users],
                total=total,
                page=page,
                page_size=page_size,
                total_pages=total_pages,
            )

        self.cache.set_json(cache_key, result.model_dump(mode="json"))
        return result

    def admin_list_audit_logs_paginated(
        self,
        *,
        page: int = 1,
        page_size: int = 10,
        event_type: str | None = None,
        search: str | None = None,
        success: bool | None = None,
        risk_only: bool = False,
    ) -> PaginatedResponse[AuditLogResponse]:
        cache_key = self._make_admin_cache_key(
            "audit_logs",
            page=page,
            page_size=page_size,
            event_type=(event_type or "").strip(),
            search=(search or "").strip().lower(),
            success=success,
            risk_only=risk_only,
        )
        cached = self.cache.get_json(cache_key)
        if cached is not None:
            return PaginatedResponse[AuditLogResponse].model_validate(cached)

        with self.sessions() as session:
            pairs, total = self.repo.list_audit_logs_paginated(
                session,
                page=page,
                page_size=page_size,
                event_type=event_type,
                search=search,
                success=success,
                risk_only=risk_only,
                risk_events=HIGH_RISK_AUDIT_EVENTS,
            )
            total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
            result = PaginatedResponse[AuditLogResponse](
                items=[
                    self._to_audit_log_response(log_row, joined_email)
                    for log_row, joined_email in pairs
                ],
                total=total,
                page=page,
                page_size=page_size,
                total_pages=total_pages,
            )

        self.cache.set_json(cache_key, result.model_dump(mode="json"))
        return result

    def admin_list_audit_logs(
        self,
        *,
        event_type: str | None = None,
        email: str | None = None,
        limit: int = 100,
    ) -> list[AuditLogResponse]:
        with self.sessions() as session:
            rows = self.repo.list_audit_logs(
                session, event_type=event_type, email=email, limit=limit
            )
            return [self._to_audit_log_response(r) for r in rows]
