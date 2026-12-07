"""Authentication, OTP, JWT session rotation, lockout, and Google OAuth service."""

from __future__ import annotations

import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Callable
from urllib.parse import urlencode

import httpx
import jwt
from sqlalchemy.orm import Session, sessionmaker

from backend.core.config import Settings
from backend.core.errors import AppException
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
from backend.schemas.auth import AuthTokenResponse, MessageResponse, UserPublicResponse
from backend.services.email_service import EmailService

logger = logging.getLogger(__name__)

GoogleTokenVerifier = Callable[[str, Settings], dict[str, Any]]


@dataclass(frozen=True)
class SessionTokensResult:
    response: AuthTokenResponse
    refresh_token: str
    refresh_max_age: int


def default_google_id_token_verifier(id_token: str, settings: Settings) -> dict[str, Any]:
    """Verify a Google ID token via Google's tokeninfo endpoint."""
    try:
        resp = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": id_token},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise AppException(502, "GOOGLE_VERIFY_FAILED", "Không thể kết nối máy chủ xác thực Google.") from exc

    if resp.status_code != 200:
        raise AppException(401, "INVALID_GOOGLE_TOKEN", "Google token không hợp lệ hoặc đã hết hạn.")

    claims = resp.json()
    if settings.google_client_id and claims.get("aud") != settings.google_client_id:
        raise AppException(401, "INVALID_GOOGLE_AUDIENCE", "Google token không thuộc ứng dụng này.")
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
    return UserPublicResponse(
        id=user.id,
        email=user.email,
        name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        provider=user.provider,  # type: ignore[arg-type]
        avatarUrl=user.avatar_url,
        isVerified=user.is_verified,
        createdAt=ensure_utc(user.created_at),
    )


class AuthService:
    def __init__(
        self,
        settings: Settings,
        sessions: sessionmaker,
        email_service: EmailService,
        google_verifier: GoogleTokenVerifier | None = None,
    ) -> None:
        self.settings = settings
        self.sessions = sessions
        self.repo = AuthRepository(sessions)
        self.email_service = email_service
        self.google_verifier = google_verifier or default_google_id_token_verifier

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

    def _create_and_send_otp(
        self,
        session: Session,
        *,
        user: UserRecord,
        purpose: str,
    ) -> None:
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
        self.email_service.send_otp_email(
            to_email=user.email,
            full_name=user.full_name,
            otp_code=otp_code,
            purpose=purpose,
        )

    def register(
        self,
        *,
        full_name: str,
        email: str,
        password: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        pending_error: AppException | None = None
        response: MessageResponse | None = None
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
                    self._create_and_send_otp(session, user=existing, purpose="register")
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
                self._create_and_send_otp(session, user=user, purpose="register")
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

        if pending_error is not None:
            raise pending_error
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
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        now = utc_now()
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

            self._create_and_send_otp(session, user=user, purpose=purpose)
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
                self.repo.add_audit_log(
                    session,
                    event_type="refresh_token_reuse_detected",
                    success=False,
                    user_id=record.user_id,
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
                if record is not None and record.revoked_at is None:
                    record.revoked_at = utc_now()
                    user_id = user_id or record.user_id

            self.repo.add_audit_log(
                session,
                event_type="logout",
                success=True,
                user_id=user_id,
                ip_address=ip_address,
                user_agent=user_agent,
            )
        return MessageResponse(message="Đã đăng xuất an toàn.")

    def forgot_password(
        self,
        *,
        email: str,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> MessageResponse:
        normalized_email = email.lower().strip()
        generic_msg = "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi."
        pending_error: AppException | None = None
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
                    self._create_and_send_otp(session, user=user, purpose="reset_password")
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

        if pending_error is not None:
            raise pending_error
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

        if pending_error is not None:
            raise pending_error
        return MessageResponse(message="Đặt lại mật khẩu thành công! Bạn có thể đăng nhập với mật khẩu mới.")

    def google_authenticate(
        self,
        *,
        id_token: str,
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
                    user.google_sub = sub
                    if picture and not user.avatar_url:
                        user.avatar_url = picture
                    user.is_verified = True
                else:
                    user = self.repo.create_user(
                        session,
                        email=email,
                        full_name=name,
                        password_hash=None,
                        provider="google",
                        google_sub=sub,
                        avatar_url=picture,
                        is_verified=True,
                    )

            if not user.is_active:
                raise AppException(403, "ACCOUNT_DISABLED", "Tài khoản đã bị vô hiệu hóa.")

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
            return self._issue_session_tokens(
                session,
                user,
                message="Đăng nhập Google thành công!",
                ip_address=ip_address,
                user_agent=user_agent,
            )

    def build_google_oauth_url(self) -> tuple[str, str]:
        if not self.settings.google_client_id or not self.settings.google_client_secret:
            raise AppException(
                503,
                "GOOGLE_OAUTH_NOT_CONFIGURED",
                "Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trong .env).",
            )
        state = secrets.token_urlsafe(32)
        params = urlencode({
            "client_id": self.settings.google_client_id,
            "redirect_uri": self.settings.google_redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "access_type": "offline",
            "prompt": "select_account",
        })
        return f"https://accounts.google.com/o/oauth2/v2/auth?{params}", state

    def exchange_google_code(
        self,
        *,
        code: str,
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
        return self._login_or_create_google_claims(
            claims, ip_address=ip_address, user_agent=user_agent
        )
