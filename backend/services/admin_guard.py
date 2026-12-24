"""Serialize changes that can remove administrative access."""
from sqlalchemy import select, text

from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import UserRecord


def lock_and_recheck_admin(session, admin_id: str) -> UserRecord:
    # PostgreSQL transaction-scoped advisory lock also covers concurrent
    # requests targeting different administrator rows.
    if session.get_bind().dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(781047511)"))
    admin = session.scalar(select(UserRecord).where(UserRecord.id == admin_id).with_for_update())
    if (admin is None or not admin.is_active or admin.role != "admin" or
            (admin.locked_until and ensure_utc(admin.locked_until) > utc_now())):
        raise AppException(403, "FORBIDDEN", "Quyền quản trị không còn hợp lệ.")
    return admin
