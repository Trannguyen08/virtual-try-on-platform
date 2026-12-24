"""Authentication REST endpoints: Register, Real SMTP OTP, Login, JWT Refresh, Google OAuth, RBAC."""

from __future__ import annotations

import hmac
from urllib.parse import urlencode, urlsplit

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from backend.api.dependencies import (
    bearer_scheme,
    get_auth_service,
    get_current_user,
    get_db,
    require_admin,
    require_permission,
)
from backend.core.errors import AppException
from backend.core.permissions import permissions_for_role
from backend.core.rate_limit import enforce_rate_limit, extract_client_ip
from backend.db.auth_repository import AuthRepository
from backend.db.models import UserRecord
from backend.schemas.auth import (
    AdminOverviewStatsResponse,
    AdminUpdateUserStatusRequest,
    AdminUserResponse,
    AuditLogResponse,
    AuthTokenResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    GoogleConfigResponse,
    LoginRequest,
    MessageResponse,
    PaginatedResponse,
    RegisterRequest,
    ResendOtpRequest,
    ResetPasswordRequest,
    UpdateProfileRequest,
    UserPublicResponse,
    VerifyOtpRequest,
)
from backend.schemas.common import SuccessResponse
from backend.services.auth_service import (
    AuthService,
    SessionTokensResult,
    to_admin_user,
    to_public_user,
)

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE_NAME = "vfit_refresh_token"
GOOGLE_STATE_COOKIE_NAME = "vfit_google_oauth_state"
GOOGLE_DIRECT_COOKIE_NAME = "vfit_google_direct_state"


def _check_cookie_origin(request: Request) -> None:
    """Reject cross-origin browser writes while preserving non-browser clients."""
    origin = request.headers.get("origin")
    base = urlsplit(str(request.base_url))
    same_origin = f"{base.scheme}://{base.netloc}"
    if origin and origin != same_origin and origin not in request.app.state.settings.cors_origins:
        raise AppException(403, "INVALID_ORIGIN", "Nguồn yêu cầu không được phép.")
    if not origin and request.headers.get("sec-fetch-site", "").lower() == "cross-site":
        raise AppException(403, "INVALID_ORIGIN", "Nguồn yêu cầu không được phép.")


def _set_refresh_cookie(response: Response, result: SessionTokensResult, request: Request) -> None:
    settings = request.app.state.settings
    response.set_cookie(
        key="vfit_asset_access", value=result.response.access_token,
        httponly=True, secure=settings.cookie_secure, samesite="lax",
        max_age=result.response.expires_in, path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=result.refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=result.refresh_max_age,
        path="/api/auth",
    )


def _clear_refresh_cookie(response: Response, request: Request) -> None:
    settings = request.app.state.settings
    response.delete_cookie(key="vfit_asset_access", path="/", httponly=True,
                           secure=settings.cookie_secure, samesite="lax")
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/api/auth",
    )


@router.post("/register", response_model=SuccessResponse[MessageResponse], status_code=201)
def register(
    payload: RegisterRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_register", identifier=payload.email)
    result = auth_service.register(
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
        background_tasks=background_tasks,
    )
    return SuccessResponse(data=result)


@router.post("/verify-otp", response_model=SuccessResponse[AuthTokenResponse])
def verify_otp(
    payload: VerifyOtpRequest,
    request: Request,
    response: Response,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    enforce_rate_limit(request, "auth_verify_otp", identifier=payload.email)
    if payload.purpose != "register":
        raise AppException(400, "INVALID_OTP_PURPOSE", "Vui lòng dùng endpoint đặt lại mật khẩu cho OTP khôi phục.")
    result = auth_service.verify_register_otp(
        email=payload.email,
        otp_code=payload.otp_code,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    return SuccessResponse(data=result.response)


@router.post("/resend-otp", response_model=SuccessResponse[MessageResponse])
def resend_otp(
    payload: ResendOtpRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_resend_otp", identifier=payload.email)
    result = auth_service.resend_otp(
        email=payload.email,
        purpose=payload.purpose,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
        background_tasks=background_tasks,
    )
    return SuccessResponse(data=result)


@router.post("/login", response_model=SuccessResponse[AuthTokenResponse])
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    enforce_rate_limit(request, "auth_login", identifier=payload.email)
    result = auth_service.login(
        email=payload.email,
        password=payload.password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    return SuccessResponse(data=result.response)


@router.post("/refresh", response_model=SuccessResponse[AuthTokenResponse])
def refresh_token(
    request: Request,
    response: Response,
    vfit_refresh_token: str | None = Cookie(default=None),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    _check_cookie_origin(request)
    enforce_rate_limit(request, "auth_refresh")
    result = auth_service.refresh_session(
        refresh_token=vfit_refresh_token,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    return SuccessResponse(data=result.response)


@router.post("/logout", response_model=SuccessResponse[MessageResponse])
def logout(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    vfit_refresh_token: str | None = Cookie(default=None),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    _check_cookie_origin(request)
    access_token = credentials.credentials if credentials else None
    result = auth_service.logout(
        access_token=access_token,
        refresh_token=vfit_refresh_token,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _clear_refresh_cookie(response, request)
    return SuccessResponse(data=result)


@router.post("/forgot-password", response_model=SuccessResponse[MessageResponse])
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_forgot_password", identifier=payload.email)
    result = auth_service.forgot_password(
        email=payload.email,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
        background_tasks=background_tasks,
    )
    return SuccessResponse(data=result)


@router.post("/reset-password", response_model=SuccessResponse[MessageResponse])
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_reset_password", identifier=payload.email)
    result = auth_service.reset_password(
        email=payload.email,
        otp_code=payload.otp_code,
        new_password=payload.new_password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    return SuccessResponse(data=result)


@router.get("/google/config", response_model=SuccessResponse[GoogleConfigResponse])
def google_config(request: Request) -> SuccessResponse[GoogleConfigResponse]:
    settings = request.app.state.settings
    enabled = bool(settings.google_client_id)
    return SuccessResponse(data=GoogleConfigResponse(
        enabled=enabled,
        client_id=settings.google_client_id or None,
        auth_url="/api/auth/google/login" if (enabled and settings.google_client_secret) else None,
    ))


@router.get("/google/login")
def google_login_redirect(
    request: Request,
    auth_service: AuthService = Depends(get_auth_service),
) -> RedirectResponse:
    enforce_rate_limit(request, "auth_google_login")
    url, state = auth_service.build_google_oauth_url()
    settings = request.app.state.settings
    resp = RedirectResponse(url=url, status_code=302)
    resp.set_cookie(
        key=GOOGLE_STATE_COOKIE_NAME,
        value=state,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=300,
        path="/api/auth/google",
    )
    return resp


@router.get("/google/callback")
def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    vfit_google_oauth_state: str | None = Cookie(default=None),
    auth_service: AuthService = Depends(get_auth_service),
) -> RedirectResponse:
    settings = request.app.state.settings
    frontend_base = settings.frontend_url.rstrip("/")

    def redirect_error(reason: str) -> RedirectResponse:
        qs = urlencode({"auth": "google_error", "reason": reason})
        response = RedirectResponse(url=f"{frontend_base}/auth?{qs}", status_code=302)
        response.delete_cookie(key=GOOGLE_STATE_COOKIE_NAME, path="/api/auth/google")
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    if error:
        return redirect_error("access_denied")

    if not code or not state or not vfit_google_oauth_state:
        return redirect_error("invalid_state")

    if len(state) > 128 or not hmac.compare_digest(state.encode("utf-8"), vfit_google_oauth_state.encode("utf-8")):
        return redirect_error("state_mismatch")

    oauth_state = auth_service.consume_google_state(state)
    if oauth_state is None:
        return redirect_error("invalid_state")

    try:
        result = auth_service.exchange_google_code(
            code=code,
            oauth_state=oauth_state,
            ip_address=extract_client_ip(request),
            user_agent=request.headers.get("User-Agent"),
        )
    except AppException as exc:
        reason = {
            "GOOGLE_ACCOUNT_LINK_REQUIRED": "account_link_required",
            "ACCOUNT_LOCKED": "account_locked",
            "ACCOUNT_DISABLED": "account_disabled",
        }.get(exc.error.code, "authentication_failed")
        return redirect_error(reason)
    resp = RedirectResponse(url=f"{frontend_base}/?auth=google_success", status_code=302)
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.delete_cookie(key=GOOGLE_STATE_COOKIE_NAME, path="/api/auth/google")
    _set_refresh_cookie(resp, result, request)
    return resp


@router.get("/google/challenge")
def google_direct_challenge(request: Request, response: Response, auth_service: AuthService = Depends(get_auth_service)):
    enforce_rate_limit(request, "auth_google")
    state, nonce = auth_service.create_google_direct_challenge()
    response.set_cookie(GOOGLE_DIRECT_COOKIE_NAME, state, httponly=True,
                        secure=request.app.state.settings.cookie_secure, samesite="strict",
                        max_age=300, path="/api/auth/google")
    response.headers["Cache-Control"] = "no-store"
    return SuccessResponse(data={"nonce": nonce})


@router.post("/google", response_model=SuccessResponse[AuthTokenResponse])
def google_id_token_login(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    vfit_google_direct_state: str | None = Cookie(default=None),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    _check_cookie_origin(request)
    enforce_rate_limit(request, "auth_google")
    if not vfit_google_direct_state or len(vfit_google_direct_state) > 128:
        raise AppException(401, "INVALID_GOOGLE_STATE", "Phiên đăng nhập Google không hợp lệ.")
    nonce = auth_service.consume_google_direct_challenge(vfit_google_direct_state)
    if not nonce:
        raise AppException(401, "INVALID_GOOGLE_STATE", "Phiên đăng nhập Google không hợp lệ.")
    result = auth_service.google_authenticate(
        id_token=payload.id_token,
        nonce=nonce,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    response.delete_cookie(GOOGLE_DIRECT_COOKIE_NAME, path="/api/auth/google")
    return SuccessResponse(data=result.response)


@router.get("/me", response_model=SuccessResponse[UserPublicResponse])
def get_me(current_user: UserRecord = Depends(get_current_user)) -> SuccessResponse[UserPublicResponse]:
    return SuccessResponse(data=to_public_user(current_user))


@router.get("/permissions")
def get_permissions(current_user: UserRecord = Depends(get_current_user)):
    """Return effective permissions from the current database role."""
    return SuccessResponse(data={"permissions": sorted(permissions_for_role(current_user.role))})


@router.put("/me", response_model=SuccessResponse[UserPublicResponse])
def update_me(
    payload: UpdateProfileRequest,
    request: Request,
    current_user: UserRecord = Depends(get_current_user),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[UserPublicResponse]:
    enforce_rate_limit(request, "auth_update_profile", identifier=current_user.id)
    updated = auth_service.update_profile(
        user_id=current_user.id,
        full_name=payload.full_name,
        avatar_url=payload.avatar_url,
        avatar_url_set="avatar_url" in payload.model_fields_set,
        body_profile=payload.body_profile,
        body_profile_set="body_profile" in payload.model_fields_set,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    return SuccessResponse(data=updated)


@router.post("/change-password", response_model=SuccessResponse[AuthTokenResponse])
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: UserRecord = Depends(get_current_user),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    enforce_rate_limit(request, "auth_change_password", identifier=current_user.id)
    result = auth_service.change_password(
        user_id=current_user.id,
        current_password=payload.current_password,
        new_password=payload.new_password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    return SuccessResponse(data=result.response)


@router.get("/admin/overview", response_model=SuccessResponse[AdminOverviewStatsResponse])
def admin_overview(
    _: UserRecord = Depends(require_permission("dashboard.read")),
    _audit: UserRecord = Depends(require_permission("audit.read")),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AdminOverviewStatsResponse]:
    return SuccessResponse(data=auth_service.admin_get_overview())


@router.get("/admin/users", response_model=SuccessResponse[PaginatedResponse[AdminUserResponse]])
def admin_list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    search: str | None = Query(default=None, max_length=255),
    role: str | None = Query(default=None, pattern=r"^(user|admin)$"),
    is_active: bool | None = Query(default=None),
    locked_only: bool = Query(default=False),
    _: UserRecord = Depends(require_permission("users.read")),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[PaginatedResponse[AdminUserResponse]]:
    result = auth_service.admin_list_users_paginated(
        page=page,
        page_size=page_size,
        search=search,
        role=role,
        is_active=is_active,
        locked_only=locked_only,
    )
    return SuccessResponse(data=result)


@router.put("/admin/users/{user_id}/status", response_model=SuccessResponse[AdminUserResponse])
def admin_update_user_status(
    user_id: str,
    payload: AdminUpdateUserStatusRequest,
    request: Request,
    admin_user: UserRecord = Depends(require_permission("users.write")),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AdminUserResponse]:
    updated = auth_service.admin_update_user_status(
        admin_user_id=admin_user.id,
        target_user_id=user_id,
        is_active=payload.is_active,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    return SuccessResponse(data=updated)


@router.post("/admin/users/{user_id}/unlock", response_model=SuccessResponse[AdminUserResponse])
def admin_unlock_user(
    user_id: str,
    request: Request,
    admin_user: UserRecord = Depends(require_permission("users.write")),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AdminUserResponse]:
    updated = auth_service.admin_unlock_user(
        admin_user_id=admin_user.id,
        target_user_id=user_id,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    return SuccessResponse(data=updated)


@router.get("/admin/audit-logs", response_model=SuccessResponse[PaginatedResponse[AuditLogResponse]])
def admin_list_audit_logs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    event_type: str | None = Query(default=None, max_length=64),
    search: str | None = Query(default=None, max_length=255),
    email: str | None = Query(default=None, max_length=255),
    success: bool | None = Query(default=None),
    risk_only: bool = Query(default=False),
    _: UserRecord = Depends(require_permission("audit.read")),
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[PaginatedResponse[AuditLogResponse]]:
    result = auth_service.admin_list_audit_logs_paginated(
        page=page,
        page_size=page_size,
        event_type=event_type,
        search=search or email,
        success=success,
        risk_only=risk_only,
    )
    return SuccessResponse(data=result)
