"""SQLAlchemy ORM repository for users, OTP codes, tokens, and audit logs."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import (
    AuthAuditLogRecord,
    OtpCodeRecord,
    RefreshTokenRecord,
    RevokedAccessTokenRecord,
    UserRecord,
    utc_now,
)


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
