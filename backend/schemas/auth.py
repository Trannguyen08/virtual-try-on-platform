"""Strict Pydantic schemas for authentication endpoints (extra='forbid' via ContractModel)."""

from __future__ import annotations

from datetime import datetime
from typing import Generic, Literal, TypeVar

from pydantic import EmailStr, Field, field_validator, model_validator

from backend.core.security import sanitize_display_name, validate_password_strength
from backend.schemas.common import ContractModel

ItemT = TypeVar("ItemT")


class RegisterRequest(ContractModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    agree_terms: bool = True

    @field_validator("full_name")
    @classmethod
    def check_full_name(cls, value: str) -> str:
        return sanitize_display_name(value)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, value: str) -> str:
        reason = validate_password_strength(value)
        if reason:
            raise ValueError(reason)
        return value

    @model_validator(mode="after")
    def check_passwords_match(self) -> RegisterRequest:
        if self.password != self.confirm_password:
            raise ValueError("Mật khẩu xác nhận không khớp")
        if not self.agree_terms:
            raise ValueError("Vui lòng đồng ý với Điều khoản dịch vụ")
        return self


class VerifyOtpRequest(ContractModel):
    email: EmailStr
    otp_code: str = Field(pattern=r"^\d{6}$")
    purpose: Literal["register", "reset_password"] = "register"

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()


class ResendOtpRequest(ContractModel):
    email: EmailStr
    purpose: Literal["register", "reset_password"] = "register"

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()


class LoginRequest(ContractModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()


class ForgotPasswordRequest(ContractModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()


class ResetPasswordRequest(ContractModel):
    email: EmailStr
    otp_code: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).lower().strip()

    @field_validator("new_password")
    @classmethod
    def check_password_strength(cls, value: str) -> str:
        reason = validate_password_strength(value)
        if reason:
            raise ValueError(reason)
        return value

    @model_validator(mode="after")
    def check_passwords_match(self) -> ResetPasswordRequest:
        if self.new_password != self.confirm_password:
            raise ValueError("Mật khẩu xác nhận không khớp")
        return self


class GoogleAuthRequest(ContractModel):
    id_token: str = Field(min_length=10, max_length=4096)


class BodyProfileSchema(ContractModel):
    height_cm: float | None = Field(default=None, ge=100, le=250)
    weight_kg: float | None = Field(default=None, ge=25, le=250)
    chest_cm: float | None = Field(default=None, ge=50, le=180)
    waist_cm: float | None = Field(default=None, ge=40, le=180)
    hip_cm: float | None = Field(default=None, ge=50, le=190)


class UpdateProfileRequest(ContractModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    avatar_url: str | None = Field(default=None, max_length=512)
    body_profile: BodyProfileSchema | None = None

    @field_validator("full_name")
    @classmethod
    def check_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return sanitize_display_name(value)

    @field_validator("avatar_url")
    @classmethod
    def check_avatar_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
            raise ValueError("Avatar URL phải bắt đầu bằng http:// hoặc https://")
        return cleaned


class ChangePasswordRequest(ContractModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def check_password_strength(cls, value: str) -> str:
        reason = validate_password_strength(value)
        if reason:
            raise ValueError(reason)
        return value

    @model_validator(mode="after")
    def check_passwords(self) -> ChangePasswordRequest:
        if self.new_password != self.confirm_password:
            raise ValueError("Mật khẩu mới xác nhận không khớp")
        if self.new_password == self.current_password:
            raise ValueError("Mật khẩu mới phải khác mật khẩu hiện tại")
        return self


class UserPublicResponse(ContractModel):
    id: str
    email: str
    name: str
    role: Literal["user", "admin"]
    provider: Literal["local", "google"]
    avatarUrl: str | None = None
    isVerified: bool
    hasPassword: bool = True
    bodyProfile: BodyProfileSchema | None = None
    createdAt: datetime


class AdminUserResponse(UserPublicResponse):
    isActive: bool
    failedLoginAttempts: int
    lockedUntil: datetime | None = None
    lastLoginAt: datetime | None = None


class AdminUpdateUserStatusRequest(ContractModel):
    is_active: bool


class AuditLogResponse(ContractModel):
    id: int
    user_id: str | None = None
    email: str | None = None
    event_type: str
    ip_address: str | None = None
    user_agent: str | None = None
    success: bool
    detail: str | None = None
    created_at: datetime


class PaginatedResponse(ContractModel, Generic[ItemT]):
    items: list[ItemT]
    total: int
    page: int
    page_size: int
    total_pages: int


class AdminOverviewStatsResponse(ContractModel):
    total_users: int
    active_users: int
    locked_users: int
    google_users: int
    local_users: int
    verified_users: int
    admin_users: int
    total_audit_logs: int
    risk_audit_logs: int
    cache_backend: str
    recent_logs: list[AuditLogResponse]
    event_types: list[str]


class AuthTokenResponse(ContractModel):
    user: UserPublicResponse
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    message: str


class MessageResponse(ContractModel):
    message: str
    email: str | None = None
    requires_otp: bool = False


class GoogleConfigResponse(ContractModel):
    enabled: bool
    client_id: str | None = None
    auth_url: str | None = None
