"""Checkout and order APIs; no payment is collected in this checkpoint."""
from datetime import datetime
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from backend.api.dependencies import get_current_user, require_admin
from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import OrderRecord, UserRecord, PaymentRecord, PaymentEventRecord, PaymentRefundRecord
from backend.schemas.common import SuccessResponse
from backend.services.orders import confirm_cod, create_order, order_view, preview, transition
from backend.services.payments import create_attempt, view as payment_view
from backend.services.refunds import create_refund, refund_view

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


class CreateOrderInput(CheckoutInput):
    cart_snapshot: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')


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
def submit_order(payload: CreateOrderInput, request: Request, key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"), user: UserRecord = Depends(order_user)):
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


@router.get("/orders/by-idempotency-key")
def order_by_idempotency_key(request: Request, key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"), user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        order = db.scalar(select(OrderRecord).where(OrderRecord.user_id == user.id, OrderRecord.idempotency_key == key))
        if order is None:
            raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        return SuccessResponse(data=order_view(db, order))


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
               status: Status | None = None, payment_status: Literal["unpaid", "pending", "paid"] | None = None,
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


class ConfirmCODInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=180)


@router.post("/admin/payments/{payment_id}/confirm-cod")
def admin_confirm_cod(payment_id: str, payload: ConfirmCODInput, request: Request, admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=confirm_cod(request.app.state.sessions, admin.id, payment_id, payload.reason))


class CreatePaymentAttemptInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    provider: str = Field(min_length=1, max_length=32, pattern=r"^[a-z0-9_-]+$")


@router.post("/orders/{identifier}/payments", status_code=201)
def create_payment_attempt(identifier: str, payload: CreatePaymentAttemptInput, request: Request,
        key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"),
        user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=create_attempt(request.app.state.sessions, user.id, identifier, key, payload.provider,
                                               request.app.state.settings.payment_attempt_expiration_minutes))


@router.get("/orders/{identifier}/payments")
def order_payments(identifier: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        if not db.scalar(select(OrderRecord.id).where(OrderRecord.id == identifier, OrderRecord.user_id == user.id)):
            raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        rows = db.scalars(select(PaymentRecord).where(PaymentRecord.order_id == identifier).order_by(PaymentRecord.created_at, PaymentRecord.id))
        return SuccessResponse(data=[payment_view(row) for row in rows])


@router.get("/payments/{payment_id}")
def payment_details(payment_id: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        payment = db.scalar(select(PaymentRecord).join(OrderRecord, PaymentRecord.order_id == OrderRecord.id).where(PaymentRecord.id == payment_id, OrderRecord.user_id == user.id))
        if not payment:
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        return SuccessResponse(data=payment_view(payment))


@router.get("/admin/payments/{payment_id}/events")
def payment_events(payment_id: str, request: Request, admin: UserRecord = Depends(order_admin)):
    with request.app.state.sessions() as db:
        if not db.get(PaymentRecord, payment_id):
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        rows = db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == payment_id).order_by(PaymentEventRecord.created_at, PaymentEventRecord.id))
        return SuccessResponse(data=[{"id": row.id, "old_status": row.old_status, "new_status": row.new_status, "reason": row.reason, "created_at": row.created_at} for row in rows])


@router.get("/admin/payments/reconciliation")
def reconciliation_queue(request: Request, page: int = Query(1, ge=1),
                         page_size: int = Query(20, ge=1, le=100), admin: UserRecord = Depends(order_admin)):
    with request.app.state.sessions() as db:
        stmt = select(PaymentRecord).where(PaymentRecord.status.in_(['requires_reconciliation', 'late_success_exception']))
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = db.scalars(stmt.order_by(PaymentRecord.created_at, PaymentRecord.id).offset((page - 1) * page_size).limit(page_size))
        return SuccessResponse(data={'items': [payment_view(row) for row in rows], 'total': total, 'page': page, 'page_size': page_size})


class RefundRequestInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    amount: str = Field(min_length=1, max_length=19, pattern=r"^[1-9][0-9]*$")
    reason: str = Field(min_length=1, max_length=180)


@router.post("/admin/payments/{payment_id}/refunds", status_code=201)
def request_refund(payment_id: str, payload: RefundRequestInput, request: Request,
        key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"),
        admin: UserRecord = Depends(order_admin)):
    return SuccessResponse(data=create_refund(request.app.state.sessions, payment_id, admin.id,
                                               key, int(payload.amount), payload.reason))


@router.get("/admin/payments/{payment_id}/refunds")
def list_refunds(payment_id: str, request: Request, admin: UserRecord = Depends(order_admin)):
    with request.app.state.sessions() as db:
        if not db.get(PaymentRecord, payment_id):
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        rows = db.scalars(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == payment_id)
                          .order_by(PaymentRefundRecord.created_at, PaymentRefundRecord.id))
        return SuccessResponse(data=[refund_view(row) for row in rows])
