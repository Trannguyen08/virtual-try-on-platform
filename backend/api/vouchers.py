"""Admin voucher configuration and public active voucher discovery."""
from datetime import datetime
from typing import Literal
from uuid import uuid4

import jwt
from fastapi import APIRouter, Depends, Query, Request
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import select

from backend.api.dependencies import bearer_scheme, require_permission
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY
from backend.core.security import decode_token, ensure_utc, utc_now
from backend.db.models import AuthAuditLogRecord, ProductRecord, UserRecord, VoucherRecord, VoucherRedemptionRecord
from backend.schemas.common import SuccessResponse
from backend.services.vouchers import is_new_buyer

router = APIRouter(tags=["vouchers"])


class VoucherInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    code: str = Field(min_length=1, max_length=50, pattern=r"^[A-Z0-9_-]+$")
    kind: Literal["fixed", "percent"]
    value: str = Field(pattern=r"^[1-9][0-9]*$", max_length=19)
    minimum_subtotal: str = Field(default="0", pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    maximum_discount: str | None = Field(default=None, pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    starts_at: datetime
    ends_at: datetime
    usage_limit: int = Field(gt=0, le=2_000_000_000, strict=True)
    new_user_only: bool = False
    applicable_product_ids: list[str] = Field(default_factory=list, max_length=200)

    @field_validator("code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @field_validator("applicable_product_ids", mode="before")
    @classmethod
    def normalize_product_ids(cls, value):
        if value is None:
            return []
        if isinstance(value, list):
            seen: set[str] = set()
            result: list[str] = []
            for item in value:
                s = str(item).strip()
                if s and s not in seen:
                    seen.add(s)
                    result.append(s)
            return result
        return value

    @model_validator(mode="after")
    def valid_rules(self):
        if any(int(value) > MAX_MONEY for value in (self.value, self.minimum_subtotal, self.maximum_discount) if value is not None):
            raise ValueError("amount exceeds supported range")
        if self.kind == "percent" and int(self.value) > 100:
            raise ValueError("percent must not exceed 100")
        if self.starts_at.utcoffset() is None or self.ends_at.utcoffset() is None:
            raise ValueError("timezone is required")
        if self.ends_at <= self.starts_at:
            raise ValueError("end must follow start")
        return self


class VoucherPatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool | None = None
    usage_limit: int | None = Field(default=None, gt=0, le=2_000_000_000, strict=True)
    ends_at: datetime | None = None
    new_user_only: bool | None = None
    applicable_product_ids: list[str] | None = Field(default=None, max_length=200)


def _serialize_voucher(row: VoucherRecord) -> dict:
    product_ids = list(row.applicable_product_ids or [])
    return {
        "id": row.id,
        "code": row.code,
        "kind": row.kind,
        "scope": "product" if product_ids else "order",
        "value": str(row.value),
        "minimum_subtotal": str(row.minimum_subtotal),
        "maximum_discount": str(row.maximum_discount) if row.maximum_discount is not None else None,
        "starts_at": ensure_utc(row.starts_at).isoformat(),
        "ends_at": ensure_utc(row.ends_at).isoformat(),
        "usage_count": row.usage_count,
        "usage_limit": row.usage_limit,
        "is_active": row.is_active,
        "new_user_only": bool(row.new_user_only),
        "applicable_product_ids": product_ids,
    }


def _optional_user_id(request: Request, credentials: HTTPAuthorizationCredentials | None) -> str | None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = decode_token(credentials.credentials, request.app.state.settings, expected_type="access")
        return str(payload.get("sub") or "") or None
    except jwt.PyJWTError:
        return None


@router.get("/vouchers/active")
def list_active_vouchers(
    request: Request,
    product_id: str | None = Query(default=None, max_length=100),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
):
    """Public/authenticated list of currently active, eligible vouchers.

    - Logged-in returning buyers (with >= 1 non-cancelled order) do NOT see `new_user_only` vouchers.
    - Logged-in users also do NOT see vouchers they have already redeemed.
    - Optional `product_id` filters to vouchers specifically attached to that product.
    """
    now = utc_now()
    user_id = _optional_user_id(request, credentials)
    with request.app.state.sessions() as db:
        rows = list(
            db.scalars(
                select(VoucherRecord)
                .where(
                    VoucherRecord.is_active.is_(True),
                    VoucherRecord.starts_at <= now,
                    VoucherRecord.ends_at > now,
                    VoucherRecord.usage_count < VoucherRecord.usage_limit,
                )
                .order_by(VoucherRecord.new_user_only.desc(), VoucherRecord.ends_at.asc())
                .limit(50)
            )
        )
        redeemed_ids: set[str] = set()
        buyer_is_new = True
        if user_id:
            buyer_is_new = is_new_buyer(db, user_id)
            redeemed_ids = set(
                db.scalars(select(VoucherRedemptionRecord.voucher_id).where(VoucherRedemptionRecord.user_id == user_id))
            )

        filtered: list[dict] = []
        for row in rows:
            if row.id in redeemed_ids:
                continue
            if row.new_user_only and not buyer_is_new:
                continue
            if product_id:
                app_ids = row.applicable_product_ids or []
                if product_id not in app_ids:
                    continue
            filtered.append(_serialize_voucher(row))
        return SuccessResponse(data=filtered)


@router.post("/admin/vouchers", status_code=201)
def create_voucher(payload: VoucherInput, request: Request, admin: UserRecord = Depends(require_permission("catalog.write"))):
    with request.app.state.sessions.begin() as db:
        if db.scalar(select(VoucherRecord.id).where(VoucherRecord.code == payload.code)):
            raise AppException(409, "VOUCHER_EXISTS", "Mã giảm giá đã tồn tại.")
        if payload.applicable_product_ids:
            existing_pids = set(
                db.scalars(select(ProductRecord.id).where(ProductRecord.id.in_(payload.applicable_product_ids)))
            )
            missing = [pid for pid in payload.applicable_product_ids if pid not in existing_pids]
            if missing:
                raise AppException(404, "PRODUCT_NOT_FOUND", f"Không tìm thấy sản phẩm: {', '.join(missing[:3])}")
        values = payload.model_dump()
        for name in ("value", "minimum_subtotal", "maximum_discount"):
            if values[name] is not None:
                values[name] = int(values[name])
        voucher = VoucherRecord(id=str(uuid4()), **values, usage_count=0, is_active=True)
        db.add(voucher)
        db.add(AuthAuditLogRecord(user_id=admin.id, event_type="commerce.voucher.created", success=True,
                                  detail=f"voucher={voucher.id}"))
        db.flush()
        return SuccessResponse(data=_serialize_voucher(voucher))


@router.get("/admin/vouchers")
def list_vouchers(request: Request, admin: UserRecord = Depends(require_permission("catalog.read"))):
    with request.app.state.sessions() as db:
        rows = db.scalars(select(VoucherRecord).order_by(VoucherRecord.is_active.desc(), VoucherRecord.code).limit(200))
        return SuccessResponse(data=[_serialize_voucher(row) for row in rows])


@router.patch("/admin/vouchers/{voucher_id}")
def update_voucher(
    voucher_id: str,
    payload: VoucherPatchInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("catalog.write")),
):
    with request.app.state.sessions.begin() as db:
        voucher = db.get(VoucherRecord, voucher_id)
        if voucher is None:
            raise AppException(404, "VOUCHER_NOT_FOUND", "Không tìm thấy mã giảm giá.")
        if payload.is_active is not None:
            voucher.is_active = payload.is_active
        if payload.usage_limit is not None:
            if payload.usage_limit < voucher.usage_count:
                raise AppException(409, "INVALID_LIMIT", "Giới hạn lượt dùng không được nhỏ hơn số lượt đã sử dụng.")
            voucher.usage_limit = payload.usage_limit
        if payload.ends_at is not None:
            if ensure_utc(payload.ends_at) <= ensure_utc(voucher.starts_at):
                raise AppException(422, "INVALID_DATES", "Ngày kết thúc phải sau ngày bắt đầu.")
            voucher.ends_at = ensure_utc(payload.ends_at)
        if payload.new_user_only is not None:
            voucher.new_user_only = payload.new_user_only
        if payload.applicable_product_ids is not None:
            cleaned = list(dict.fromkeys(s.strip() for s in payload.applicable_product_ids if s and s.strip()))
            if cleaned:
                existing_pids = set(db.scalars(select(ProductRecord.id).where(ProductRecord.id.in_(cleaned))))
                missing = [pid for pid in cleaned if pid not in existing_pids]
                if missing:
                    raise AppException(404, "PRODUCT_NOT_FOUND", f"Không tìm thấy sản phẩm: {', '.join(missing[:3])}")
            voucher.applicable_product_ids = cleaned
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                event_type="commerce.voucher.updated",
                success=True,
                detail=f"voucher={voucher.id} active={voucher.is_active}",
            )
        )
        db.flush()
        return SuccessResponse(data=_serialize_voucher(voucher))
