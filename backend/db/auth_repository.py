"""SQLAlchemy ORM repository for users, OTP codes, tokens, and audit logs."""

from __future__ import annotations

import unicodedata
import uuid
from datetime import datetime

from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import (
    AuthAuditLogRecord,
    OtpCodeRecord,
    RefreshTokenRecord,
    RevokedAccessTokenRecord,
    UserRecord,
    utc_now,
)

AUDIT_EVENT_LABELS_VI: dict[str, str] = {
    "login_success": "Đăng nhập thành công",
    "login_failed": "Đăng nhập sai thông tin",
    "login_blocked_locked": "Chặn đăng nhập (đang khóa)",
    "google_login_success": "Đăng nhập Google",
    "logout": "Đăng xuất",
    "register": "Đăng ký tài khoản",
    "register_conflict": "Đăng ký trùng email",
    "register_otp_reissued": "Gửi lại OTP đăng ký",
    "verify_otp_success": "Xác thực OTP thành công",
    "verify_otp_failed": "Nhập sai mã OTP",
    "otp_resent": "Yêu cầu gửi lại OTP",
    "forgot_password_otp_sent": "Gửi OTP quên mật khẩu",
    "forgot_password_unknown_email": "Quên mật khẩu (email lạ)",
    "forgot_password_google_only_blocked": "Chặn đổi MK tài khoản Google",
    "reset_password_success": "Đặt lại mật khẩu",
    "reset_password_otp_failed": "Sai OTP đặt lại mật khẩu",
    "account_locked": "Khóa tài khoản (>4 lần sai)",
    "refresh_token_reuse_detected": "Thu hồi phiên (token dùng lại)",
    "profile_updated": "Cập nhật hồ sơ",
    "change_password_success": "Đổi mật khẩu thành công",
    "change_password_failed": "Đổi mật khẩu sai MK cũ",
    "admin_user_status_changed": "Admin đổi trạng thái tài khoản",
    "admin_user_unlocked": "Admin mở khóa tài khoản",
}


def normalize_vi(text: str | None) -> str:
    """Normalize Vietnamese text by folding accents and đ/Đ to ASCII lowercase."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return stripped.replace("đ", "d").replace("Đ", "d").lower().strip()


class AuthRepository:
    def __init__(self, sessions: sessionmaker) -> None:
        self.sessions = sessions

    def get_user_by_id(self, session: Session, user_id: str) -> UserRecord | None:
        return session.get(UserRecord, user_id)

    def get_user_by_email(self, session: Session, email: str) -> UserRecord | None:
        return session.scalar(select(UserRecord).where(UserRecord.email == email.lower().strip()))

    def get_user_by_google_sub(self, session: Session, google_sub: str) -> UserRecord | None:
        return session.scalar(select(UserRecord).where(UserRecord.google_sub == google_sub))

    def list_users(self, session: Session, limit: int = 100) -> list[UserRecord]:
        return list(
            session.scalars(
                select(UserRecord).order_by(UserRecord.created_at.desc()).limit(limit)
            )
        )

    def list_users_paginated(
        self,
        session: Session,
        *,
        page: int = 1,
        page_size: int = 10,
        search: str | None = None,
        role: str | None = None,
        is_active: bool | None = None,
        locked_only: bool = False,
    ) -> tuple[list[UserRecord], int]:
        stmt = select(UserRecord)
        if role in {"user", "admin"}:
            stmt = stmt.where(UserRecord.role == role)
        if is_active is not None:
            stmt = stmt.where(UserRecord.is_active.is_(is_active))
        if locked_only:
            stmt = stmt.where(
                UserRecord.locked_until.is_not(None),
                UserRecord.locked_until > utc_now(),
            )
        ordered = stmt.order_by(UserRecord.created_at.desc(), UserRecord.id.asc())
        offset = max(0, (page - 1) * page_size)

        query_norm = normalize_vi(search)
        if query_norm:
            all_rows = list(session.scalars(ordered))
            matched = [
                u
                for u in all_rows
                if query_norm in normalize_vi(u.email) or query_norm in normalize_vi(u.full_name)
            ]
            return matched[offset : offset + page_size], len(matched)

        total = int(session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        items = list(session.scalars(ordered.offset(offset).limit(page_size)))
        return items, total

    def create_user(
        self,
        session: Session,
        *,
        email: str,
        full_name: str,
        password_hash: str | None,
        provider: str = "local",
        google_sub: str | None = None,
        avatar_url: str | None = None,
        is_verified: bool = False,
    ) -> UserRecord:
        now = utc_now()
        # Server always assigns 'user' on self-registration / OAuth creation.
        user = UserRecord(
            id=str(uuid.uuid4()),
            email=email.lower().strip(),
            full_name=full_name,
            password_hash=password_hash,
            role="user",
            provider=provider,
            google_sub=google_sub,
            avatar_url=avatar_url or f"https://api.dicebear.com/7.x/avataaars/svg?seed={email.lower().strip()}",
            is_verified=is_verified,
            is_active=True,
            failed_login_attempts=0,
            lockout_count=0,
            created_at=now,
            updated_at=now,
        )
        session.add(user)
        session.flush()
        return user

    def invalidate_active_otps(self, session: Session, *, email: str, purpose: str) -> None:
        now = utc_now()
        session.execute(
            update(OtpCodeRecord)
            .where(
                OtpCodeRecord.email == email.lower().strip(),
                OtpCodeRecord.purpose == purpose,
                OtpCodeRecord.consumed_at.is_(None),
            )
            .values(consumed_at=now)
        )

    def create_otp(
        self,
        session: Session,
        *,
        user_id: str,
        email: str,
        purpose: str,
        code_hash: str,
        salt: str,
        expires_at: datetime,
    ) -> OtpCodeRecord:
        record = OtpCodeRecord(
            id=str(uuid.uuid4()),
            user_id=user_id,
            email=email.lower().strip(),
            purpose=purpose,
            code_hash=code_hash,
            salt=salt,
            attempts=0,
            expires_at=expires_at,
            created_at=utc_now(),
        )
        session.add(record)
        session.flush()
        return record

    def get_latest_otp(
        self,
        session: Session,
        *,
        email: str,
        purpose: str,
        include_consumed: bool = False,
    ) -> OtpCodeRecord | None:
        stmt = select(OtpCodeRecord).where(
            OtpCodeRecord.email == email.lower().strip(),
            OtpCodeRecord.purpose == purpose,
        )
        if not include_consumed:
            stmt = stmt.where(OtpCodeRecord.consumed_at.is_(None))
        stmt = stmt.order_by(OtpCodeRecord.created_at.desc()).limit(1)
        return session.scalar(stmt)

    def create_refresh_token(
        self,
        session: Session,
        *,
        user_id: str,
        token_hash: str,
        jti: str,
        family_id: str,
        expires_at: datetime,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> RefreshTokenRecord:
        record = RefreshTokenRecord(
            id=str(uuid.uuid4()),
            user_id=user_id,
            token_hash=token_hash,
            jti=jti,
            family_id=family_id,
            expires_at=expires_at,
            ip_address=ip_address,
            user_agent=(user_agent or "")[:255] or None,
            created_at=utc_now(),
        )
        session.add(record)
        session.flush()
        return record

    def get_refresh_token_by_hash(self, session: Session, token_hash: str) -> RefreshTokenRecord | None:
        return session.scalar(
            select(RefreshTokenRecord).where(RefreshTokenRecord.token_hash == token_hash)
        )

    def revoke_refresh_family(self, session: Session, family_id: str) -> None:
        now = utc_now()
        session.execute(
            update(RefreshTokenRecord)
            .where(
                RefreshTokenRecord.family_id == family_id,
                RefreshTokenRecord.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )

    def revoke_all_user_refresh_tokens(self, session: Session, user_id: str) -> None:
        now = utc_now()
        session.execute(
            update(RefreshTokenRecord)
            .where(
                RefreshTokenRecord.user_id == user_id,
                RefreshTokenRecord.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )

    def revoke_access_token(
        self,
        session: Session,
        *,
        jti: str,
        user_id: str,
        expires_at: datetime,
    ) -> None:
        existing = session.get(RevokedAccessTokenRecord, jti)
        if existing is None:
            session.add(RevokedAccessTokenRecord(
                jti=jti,
                user_id=user_id,
                expires_at=expires_at,
                revoked_at=utc_now(),
            ))

    def is_access_token_revoked(self, session: Session, jti: str) -> bool:
        return session.get(RevokedAccessTokenRecord, jti) is not None

    def add_audit_log(
        self,
        session: Session,
        *,
        event_type: str,
        success: bool,
        user_id: str | None = None,
        email: str | None = None,
        ip_address: str | None = None,
        user_agent: str | None = None,
        detail: str | None = None,
    ) -> None:
        session.add(AuthAuditLogRecord(
            user_id=user_id,
            email=email.lower().strip() if email else None,
            event_type=event_type,
            ip_address=ip_address,
            user_agent=(user_agent or "")[:255] or None,
            success=success,
            detail=(detail or "")[:255] or None,
            created_at=utc_now(),
        ))

    def list_audit_logs(
        self,
        session: Session,
        *,
        event_type: str | None = None,
        email: str | None = None,
        limit: int = 100,
    ) -> list[AuthAuditLogRecord]:
        stmt = select(AuthAuditLogRecord)
        if event_type:
            stmt = stmt.where(AuthAuditLogRecord.event_type == event_type.strip())
        if email:
            stmt = stmt.where(AuthAuditLogRecord.email == email.lower().strip())
        return list(
            session.scalars(
                stmt.order_by(AuthAuditLogRecord.created_at.desc(), AuthAuditLogRecord.id.desc()).limit(limit)
            )
        )

    def list_audit_logs_paginated(
        self,
        session: Session,
        *,
        page: int = 1,
        page_size: int = 10,
        event_type: str | None = None,
        search: str | None = None,
        success: bool | None = None,
        risk_only: bool = False,
        risk_events: tuple[str, ...] = (),
    ) -> tuple[list[tuple[AuthAuditLogRecord, str | None]], int]:
        stmt = select(AuthAuditLogRecord, UserRecord.email).outerjoin(
            UserRecord, AuthAuditLogRecord.user_id == UserRecord.id
        )
        if event_type and event_type.strip():
            stmt = stmt.where(AuthAuditLogRecord.event_type == event_type.strip())
        if success is not None:
            stmt = stmt.where(AuthAuditLogRecord.success.is_(success))
        if risk_only:
            if risk_events:
                stmt = stmt.where(
                    or_(
                        AuthAuditLogRecord.success.is_(False),
                        AuthAuditLogRecord.event_type.in_(risk_events),
                    )
                )
            else:
                stmt = stmt.where(AuthAuditLogRecord.success.is_(False))
        ordered = stmt.order_by(AuthAuditLogRecord.created_at.desc(), AuthAuditLogRecord.id.desc())
        offset = max(0, (page - 1) * page_size)

        query_norm = normalize_vi(search)
        if query_norm:
            all_rows = list(session.execute(ordered).all())
            matched: list[tuple[AuthAuditLogRecord, str | None]] = []
            for log_row, joined_email in all_rows:
                email_val = log_row.email or joined_email or ""
                label_vi = AUDIT_EVENT_LABELS_VI.get(log_row.event_type, "")
                if (
                    query_norm in normalize_vi(email_val)
                    or query_norm in normalize_vi(log_row.event_type)
                    or query_norm in normalize_vi(label_vi)
                ):
                    matched.append((log_row, joined_email))
            return matched[offset : offset + page_size], len(matched)

        total = int(session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = list(session.execute(ordered.offset(offset).limit(page_size)).all())
        return [(row[0], row[1]) for row in rows], total

    def get_admin_overview_counts(
        self,
        session: Session,
        *,
        risk_events: tuple[str, ...] = (),
    ) -> dict[str, int]:
        now = utc_now()
        total_users = int(session.scalar(select(func.count()).select_from(UserRecord)) or 0)
        active_users = int(
            session.scalar(select(func.count()).select_from(UserRecord).where(UserRecord.is_active.is_(True))) or 0
        )
        locked_users = int(
            session.scalar(
                select(func.count())
                .select_from(UserRecord)
                .where(UserRecord.locked_until.is_not(None), UserRecord.locked_until > now)
            )
            or 0
        )
        google_users = int(
            session.scalar(select(func.count()).select_from(UserRecord).where(UserRecord.provider == "google")) or 0
        )
        verified_users = int(
            session.scalar(select(func.count()).select_from(UserRecord).where(UserRecord.is_verified.is_(True))) or 0
        )
        admin_users = int(
            session.scalar(select(func.count()).select_from(UserRecord).where(UserRecord.role == "admin")) or 0
        )
        total_audit_logs = int(session.scalar(select(func.count()).select_from(AuthAuditLogRecord)) or 0)
        risk_filter = (
            or_(AuthAuditLogRecord.success.is_(False), AuthAuditLogRecord.event_type.in_(risk_events))
            if risk_events
            else AuthAuditLogRecord.success.is_(False)
        )
        risk_audit_logs = int(
            session.scalar(select(func.count()).select_from(AuthAuditLogRecord).where(risk_filter)) or 0
        )
        return {
            "total_users": total_users,
            "active_users": active_users,
            "locked_users": locked_users,
            "google_users": google_users,
            "local_users": max(0, total_users - google_users),
            "verified_users": verified_users,
            "admin_users": admin_users,
            "total_audit_logs": total_audit_logs,
            "risk_audit_logs": risk_audit_logs,
        }

    def list_distinct_audit_event_types(self, session: Session) -> list[str]:
        rows = session.scalars(
            select(AuthAuditLogRecord.event_type)
            .distinct()
            .order_by(AuthAuditLogRecord.event_type.asc())
        ).all()
        return [str(r) for r in rows if r]
