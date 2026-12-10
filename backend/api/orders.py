"""Checkout and order APIs; no payment is collected in this checkpoint."""
from datetime import datetime
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from backend.api.dependencies import get_current_user, require_admin
from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import OrderRecord, UserRecord
from backend.schemas.common import SuccessResponse
from backend.services.orders import create_order, order_view, preview, transition

router = APIRouter(tags=["orders"])
Status = Literal["pending", "confirmed", "packing", "shipping", "delivered", "cancelled"]


def order_user(user: UserRecord = Depends(get_current_user)) -> UserRecord:
    # Login lockout also protects orders, including already-issued access tokens.
    if user.locked_until and ensure_utc(user.locked_until) > utc_now():
        raise AppException(401, "USER_LOCKED", "Tài khoản đang bị khóa.")
    return user


def order_admin(user: UserRecord = Depends(require_admin)) -> UserRecord:
    return order_user(user)


class CheckoutInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    address_id: str = Field(min_length=1, max_length=36)
    customer_note: str | None = Field(default=None, max_length=500)


class TransitionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: Status
    note: str | None = Field(default=None, max_length=255)


class CancelInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    note: str | None = Field(default=None, max_length=255)


@router.post("/checkout/preview")
def checkout_preview(payload: CheckoutInput, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=preview(request.app.state.sessions, user.id, payload, request.app.state.settings.ecommerce_shipping_fee_vnd))


@router.post("/orders", status_code=201)
def submit_order(payload: CheckoutInput, request: Request, key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"), user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=create_order(request.app.state.sessions, user.id, payload, key, request.app.state.settings.ecommerce_shipping_fee_vnd))


def list_orders(request, user_id=None, status=None, payment_status=None, order_number=None, start=None, end=None, page=1, page_size=20):
    with request.app.state.sessions() as db:
        stmt = select(OrderRecord)
        if user_id: stmt = stmt.where(OrderRecord.user_id == user_id)
        if status: stmt = stmt.where(OrderRecord.order_status == status)
        if payment_status: stmt = stmt.where(OrderRecord.payment_status == payment_status)
        if order_number: stmt = stmt.where(OrderRecord.order_number == order_number)
        if start: stmt = stmt.where(OrderRecord.created_at >= start)
        if end: stmt = stmt.where(OrderRecord.created_at <= end)
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = db.scalars(stmt.order_by(OrderRecord.created_at.desc(), OrderRecord.id.desc()).offset((page-1)*page_size).limit(page_size))
        return {"items": [order_view(db, row) for row in rows], "total": total, "page": page, "page_size": page_size}


@router.get("/orders")
def my_orders(request: Request, status: Status | None = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=list_orders(request, user_id=user.id, status=status, page=page, page_size=page_size))


def get_order(request, identifier, user_id=None):
    with request.app.state.sessions() as db:
        stmt = select(OrderRecord).where(OrderRecord.id == identifier)
        if user_id: stmt = stmt.where(OrderRecord.user_id == user_id)
        row = db.scalar(stmt)
        if row is None: raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        return order_view(db, row)


@router.get("/orders/{identifier}")
def my_order(identifier: str, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=get_order(request, identifier, user.id))


@router.get("/orders/{identifier}/history")
def my_history(identifier: str, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=get_order(request, identifier, user.id)["history"])


@router.post("/orders/{identifier}/cancel")
def cancel(identifier: str, payload: CancelInput, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=transition(request.app.state.sessions, user.id, identifier, "cancelled", payload.note))


@router.get("/admin/orders")
def admin_list(request: Request, user_id: str | None = None, order_number: str | None = None,
               status: Status | None = None, payment_status: Literal["unpaid"] | None = None,
               start: datetime | None = None, end: datetime | None = None,
               page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=list_orders(request, user_id, status, payment_status, order_number, start, end, page, page_size))


@router.get("/admin/orders/{identifier}")
def admin_order(identifier: str, request: Request, admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=get_order(request, identifier))


@router.get("/admin/orders/{identifier}/history")
def admin_history(identifier: str, request: Request, admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=get_order(request, identifier)["history"])


@router.patch("/admin/orders/{identifier}/status")
def admin_transition(identifier: str, payload: TransitionInput, request: Request, admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=transition(request.app.state.sessions, admin.id, identifier, payload.status, payload.note, admin=True))
