"""Fail-closed authorization shared by every private resource route."""
from fastapi import Depends, Request
from backend.api.dependencies import get_current_user
from backend.core.errors import AppException
from backend.core.rate_limit import enforce_rate_limit
from backend.db.models import ResourceOwnerRecord, UserRecord


def own(request: Request, kind: str, identifier: str, user_id: str) -> None:
    with request.app.state.sessions.begin() as session:
        session.add(ResourceOwnerRecord(resource_type=kind, resource_id=identifier, user_id=user_id))


def own_or_verify(request: Request, kind: str, identifier: str, user_id: str) -> None:
    """Idempotent ownership claim for cached job IDs; fails closed if owned by another user."""
    with request.app.state.sessions.begin() as session:
        row = session.get(ResourceOwnerRecord, (kind, identifier))
        if row is None:
            session.add(ResourceOwnerRecord(resource_type=kind, resource_id=identifier, user_id=user_id))
        elif row.user_id != user_id:
            raise AppException(404, "RESOURCE_NOT_FOUND", "Resource not found")


def require_owner(request: Request, kind: str, identifier: str, user_id: str) -> None:
    with request.app.state.sessions() as session:
        row = session.get(ResourceOwnerRecord, (kind, identifier))
        if row is None or row.user_id != user_id:
            raise AppException(404, "RESOURCE_NOT_FOUND", "Resource not found")


def private_user(request: Request, user: UserRecord = Depends(get_current_user)) -> UserRecord:
    if request.method in {"POST", "PUT"}:
        enforce_rate_limit(request, "heavy", identifier=user.id, max_requests=10, window_seconds=60)
    return user
