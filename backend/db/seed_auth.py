"""Idempotent seed script for sample authentication accounts."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.config import Settings
from backend.core.security import hash_password
from backend.db.models import UserRecord, utc_now
from backend.db.schema import require_current_schema
from backend.db.session import make_engine, make_session_factory

SAMPLE_USERS: tuple[dict[str, str], ...] = (
    {
        "email": "user@tryon.dev",
        "full_name": "TryOn Standard User",
        "password": "User@123456",
        "role": "user",
    },
    {
        "email": "admin@tryon.dev",
        "full_name": "TryOn System Admin",
        "password": "Admin@123456",
        "role": "admin",
    },
)


def seed_auth_users(session: Session) -> int:
    """Seed sample user and admin accounts if missing. Returns number created."""
    created = 0
    now = utc_now()
    for spec in SAMPLE_USERS:
        existing = session.scalar(
            select(UserRecord).where(UserRecord.email == spec["email"])
        )
        if existing is not None:
            continue
        user = UserRecord(
            id=str(uuid.uuid4()),
            email=spec["email"],
            full_name=spec["full_name"],
            password_hash=hash_password(spec["password"]),
            role=spec["role"],
            provider="local",
            avatar_url=f"https://api.dicebear.com/7.x/avataaars/svg?seed={spec['email']}",
            is_verified=True,
            is_active=True,
            failed_login_attempts=0,
            lockout_count=0,
            created_at=now,
            updated_at=now,
        )
        session.add(user)
        created += 1
    session.commit()
    return created


def main() -> None:
    settings = Settings()
    engine = make_engine(settings.database_url)
    require_current_schema(engine)
    sessions = make_session_factory(engine)
    with sessions() as session:
        created = seed_auth_users(session)
    engine.dispose()
    print(f"Seeded {created} sample auth user(s).")


if __name__ == "__main__":
    main()
