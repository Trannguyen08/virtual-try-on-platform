"""Authentication REST endpoints: Register, Real SMTP OTP, Login, JWT Refresh, Google OAuth, RBAC."""

from __future__ import annotations

import hmac
from urllib.parse import urlencode

from fastapi import APIRouter, Cookie, Depends, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from backend.api.dependencies import (
    bearer_scheme,
    get_auth_service,
    get_current_user,
    get_db,
    require_admin,
)
from backend.core.errors import AppException
from backend.core.rate_limit import enforce_rate_limit, extract_client_ip
from backend.db.auth_repository import AuthRepository
from backend.db.models import UserRecord
from backend.schemas.auth import (
    AuthTokenResponse,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    GoogleConfigResponse,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
    ResendOtpRequest,
    ResetPasswordRequest,
    UserPublicResponse,
    VerifyOtpRequest,
)
from backend.schemas.common import SuccessResponse
from backend.services.auth_service import AuthService, SessionTokensResult, to_public_user

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE_NAME = "vfit_refresh_token"
GOOGLE_STATE_COOKIE_NAME = "vfit_google_oauth_state"


def _set_refresh_cookie(response: Response, result: SessionTokensResult, request: Request) -> None:
    settings = request.app.state.settings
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
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_register", identifier=payload.email)
    result = auth_service.register(
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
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
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_resend_otp", identifier=payload.email)
    result = auth_service.resend_otp(
        email=payload.email,
        purpose=payload.purpose,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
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
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[MessageResponse]:
    enforce_rate_limit(request, "auth_forgot_password", identifier=payload.email)
    result = auth_service.forgot_password(
        email=payload.email,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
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

    if error:
        qs = urlencode({"auth": "google_error", "reason": "access_denied"})
        return RedirectResponse(url=f"{frontend_base}/auth?{qs}", status_code=302)

    if not code or not state or not vfit_google_oauth_state:
        qs = urlencode({"auth": "google_error", "reason": "invalid_state"})
        return RedirectResponse(url=f"{frontend_base}/auth?{qs}", status_code=302)

    if not hmac.compare_digest(state, vfit_google_oauth_state):
        qs = urlencode({"auth": "google_error", "reason": "state_mismatch"})
        return RedirectResponse(url=f"{frontend_base}/auth?{qs}", status_code=302)

    result = auth_service.exchange_google_code(
        code=code,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    resp = RedirectResponse(url=f"{frontend_base}/?auth=google_success", status_code=302)
    resp.delete_cookie(key=GOOGLE_STATE_COOKIE_NAME, path="/api/auth/google")
    _set_refresh_cookie(resp, result, request)
    return resp


@router.post("/google", response_model=SuccessResponse[AuthTokenResponse])
def google_id_token_login(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    auth_service: AuthService = Depends(get_auth_service),
) -> SuccessResponse[AuthTokenResponse]:
    enforce_rate_limit(request, "auth_google")
    result = auth_service.google_authenticate(
        id_token=payload.id_token,
        ip_address=extract_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    _set_refresh_cookie(response, result, request)
    return SuccessResponse(data=result.response)


@router.get("/me", response_model=SuccessResponse[UserPublicResponse])
def get_me(current_user: UserRecord = Depends(get_current_user)) -> SuccessResponse[UserPublicResponse]:
    return SuccessResponse(data=to_public_user(current_user))


@router.get("/admin/users", response_model=SuccessResponse[list[UserPublicResponse]])
def admin_list_users(
    request: Request,
    _: UserRecord = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SuccessResponse[list[UserPublicResponse]]:
    repo = AuthRepository(request.app.state.sessions)
    users = repo.list_users(db)
    return SuccessResponse(data=[to_public_user(u) for u in users])
