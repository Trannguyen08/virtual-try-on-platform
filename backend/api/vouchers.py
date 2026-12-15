"""Admin voucher configuration; redemption is part of order creation."""
from datetime import datetime
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import select

from backend.api.dependencies import require_permission
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY
from backend.db.models import AuthAuditLogRecord, UserRecord, VoucherRecord
from backend.schemas.common import SuccessResponse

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

    @field_validator("code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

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


@router.post("/admin/vouchers", status_code=201)
def create_voucher(payload: VoucherInput, request: Request, admin: UserRecord = Depends(require_permission("catalog.write"))):
    with request.app.state.sessions.begin() as db:
        if db.scalar(select(VoucherRecord.id).where(VoucherRecord.code == payload.code)):
            raise AppException(409, "VOUCHER_EXISTS", "Mã giảm giá đã tồn tại.")
        values = payload.model_dump()
        for name in ("value", "minimum_subtotal", "maximum_discount"):
            if values[name] is not None:
                values[name] = int(values[name])
        voucher = VoucherRecord(id=str(uuid4()), **values, usage_count=0, is_active=True)
        db.add(voucher)
        db.add(AuthAuditLogRecord(user_id=admin.id, event_type="commerce.voucher.created", success=True,
                                  detail=f"voucher={voucher.id}"))
        return SuccessResponse(data={"id": voucher.id, "code": voucher.code})


@router.get("/admin/vouchers")
def list_vouchers(request: Request, admin: UserRecord = Depends(require_permission("catalog.read"))):
    with request.app.state.sessions() as db:
        rows = db.scalars(select(VoucherRecord).order_by(VoucherRecord.code).limit(200))
        return SuccessResponse(data=[{"id": row.id, "code": row.code, "kind": row.kind,
                                      "value": str(row.value), "usage_count": row.usage_count,
                                      "usage_limit": row.usage_limit, "is_active": row.is_active} for row in rows])
