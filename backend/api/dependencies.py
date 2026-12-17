from collections.abc import Generator

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from backend.core.errors import AppException
from backend.core.permissions import ADMIN_PERMISSIONS, permissions_for_role
from backend.core.security import decode_token, ensure_utc, utc_now
from backend.db.auth_repository import AuthRepository
from backend.db.models import UserRecord
from backend.services.auth_service import AuthService
from backend.services.orchestrator import TryOnOrchestrator

bearer_scheme = HTTPBearer(auto_error=False)


def get_orchestrator(request: Request) -> TryOnOrchestrator:
    return request.app.state.orchestrator


def get_db(request: Request) -> Generator[Session, None, None]:
    sessions = request.app.state.sessions
    with sessions() as session:
        yield session


def get_auth_service(request: Request) -> AuthService:
    return request.app.state.auth_service


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> UserRecord:
    asset_request = request.method == "GET" and any(
        prefix in request.url.path for prefix in ("/api/assets/", "/api/body-builder/assets/", "/garment3d/artifacts/")
    )
    if credentials is None and asset_request:
        cookie = request.cookies.get("vfit_asset_access")
        if cookie:
            credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=cookie)
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppException(401, "UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.")

    settings = request.app.state.settings
    try:
        payload = decode_token(credentials.credentials, settings, expected_type="access")
    except jwt.ExpiredSignatureError as exc:
        raise AppException(401, "TOKEN_EXPIRED", "Phiên đăng nhập đã hết hạn.") from exc
    except jwt.PyJWTError as exc:
        raise AppException(401, "INVALID_TOKEN", "Token xác thực không hợp lệ.") from exc

    repo = AuthRepository(request.app.state.sessions)
    if repo.is_access_token_revoked(db, payload["jti"]):
        raise AppException(401, "TOKEN_REVOKED", "Token đã bị thu hồi.")

    user = repo.get_user_by_id(db, payload["sub"])
    if user is None or not user.is_active:
        raise AppException(401, "USER_INACTIVE", "Tài khoản không tồn tại hoặc đã bị khóa.")
    if user.locked_until and ensure_utc(user.locked_until) > utc_now():
        raise AppException(401, "USER_LOCKED", "Tài khoản đang bị khóa.")
    return user


def require_admin(current_user: UserRecord = Depends(get_current_user)) -> UserRecord:
    """Enforce RBAC strictly from authoritative DB user record, never JWT/client payload alone."""
    if current_user.role != "admin":
        raise AppException(403, "FORBIDDEN", "Bạn không có quyền truy cập tài nguyên quản trị.")
    return current_user


def require_permission(permission: str):
    """Authorize a named action using the current authoritative DB role."""
    if permission not in ADMIN_PERMISSIONS:
        raise ValueError("Unknown permission")

    def check(current_user: UserRecord = Depends(get_current_user)) -> UserRecord:
        if permission not in permissions_for_role(current_user.role):
            raise AppException(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.")
        return current_user

    return check
