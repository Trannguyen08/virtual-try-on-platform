"""Checkout and order APIs; no payment is collected in this checkpoint."""
from datetime import datetime
from typing import Literal
from fastapi import APIRouter, BackgroundTasks, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import String, cast, func, or_, select
from backend.services.time_filter import parse_search_date_range
from backend.api.dependencies import get_current_user, require_admin, require_permission
from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import OrderRecord, UserRecord, PaymentRecord, PaymentEventRecord, PaymentRefundRecord
from backend.schemas.common import SuccessResponse
from backend.services.orders import confirm_cod, create_order, order_view, preview, transition
from backend.services.payments import create_attempt, view as payment_view
from backend.services.refunds import (
    create_refund,
    get_admin_refund_events,
    list_admin_refunds,
    record_manual_evidence,
    refund_view,
    transition_refund,
)

router = APIRouter(tags=["orders"])
Status = Literal["pending", "confirmed", "packing", "shipping", "delivered", "cancelled", "returned"]
RefundStatus = Literal["pending_external", "approved", "rejected", "processing", "requires_reconciliation", "failed"]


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
    voucher_code: str | None = Field(default=None, min_length=1, max_length=50, pattern=r"^[A-Z0-9_-]+$")
    product_voucher_codes: list[str] | None = Field(default=None, max_length=50)
    selected_item_ids: list[str] | None = Field(default=None)

    @field_validator("voucher_code", mode="before")
    @classmethod
    def normalize_voucher(cls, value):
        return (value.strip().upper() or None) if isinstance(value, str) else value

    @field_validator("product_voucher_codes", mode="before")
    @classmethod
    def normalize_product_vouchers(cls, value):
        if value is None:
            return None
        if isinstance(value, list):
            cleaned = list(dict.fromkeys(str(v).strip().upper() for v in value if isinstance(v, str) and v.strip()))
            return cleaned or None
        return value


class CreateOrderInput(CheckoutInput):
    cart_snapshot: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')
    payment_method: Literal["cod", "online"] = "cod"


class TransitionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: Status
    note: str | None = Field(default=None, max_length=255)


class CancelInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    note: str | None = Field(default=None, max_length=255)


def _lookup_order_owner(request: Request, order_id: str) -> tuple[str, str] | None:
    with request.app.state.sessions() as db:
        row = db.execute(
            select(UserRecord.email, UserRecord.full_name)
            .join(OrderRecord, OrderRecord.user_id == UserRecord.id)
            .where(OrderRecord.id == order_id)
        ).first()
        return (row[0], row[1]) if row else None


@router.post("/checkout/preview")
def checkout_preview(payload: CheckoutInput, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=preview(request.app.state.sessions, user.id, payload, request.app.state.settings.ecommerce_shipping_fee_vnd))


@router.post("/orders", status_code=201)
def submit_order(
    payload: CreateOrderInput,
    request: Request,
    background_tasks: BackgroundTasks,
    key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"),
    user: UserRecord = Depends(order_user),
):
    order_data = create_order(request.app.state.sessions, user.id, payload, key, request.app.state.settings.ecommerce_shipping_fee_vnd)
    email_svc = getattr(request.app.state, "email_service", None)
    if email_svc is not None:
        background_tasks.add_task(
            email_svc.send_order_created_email_background,
            to_email=user.email,
            full_name=user.full_name,
            order=order_data,
        )
    return SuccessResponse(data=order_data)


def list_orders(request, user_id=None, status=None, payment_status=None, order_number=None, start=None, end=None, page=1, page_size=20):
    with request.app.state.sessions() as db:
        stmt = select(OrderRecord)
        if user_id: stmt = stmt.where(OrderRecord.user_id == user_id)
        if status: stmt = stmt.where(OrderRecord.order_status == status)
        if payment_status: stmt = stmt.where(OrderRecord.payment_status == payment_status)
        if order_number:
            q = order_number.strip()
            dr = parse_search_date_range(q)
            if dr is not None:
                _, _, s_utc, e_utc = dr
                stmt = stmt.where(
                    or_(
                        (OrderRecord.created_at >= s_utc) & (OrderRecord.created_at < e_utc),
                        OrderRecord.order_number.ilike(f"%{q}%"),
                    )
                )
            else:
                term = f"%{q}%"
                stmt = stmt.where(
                    or_(
                        OrderRecord.order_number.ilike(term),
                        cast(OrderRecord.shipping_address_snapshot, String).ilike(term),
                    )
                )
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
def cancel(identifier: str, payload: CancelInput, request: Request, background_tasks: BackgroundTasks, user: UserRecord = Depends(order_user)):
    order_data = transition(request.app.state.sessions, user.id, identifier, "cancelled", payload.note)
    email_svc = getattr(request.app.state, "email_service", None)
    if email_svc is not None:
        background_tasks.add_task(
            email_svc.send_order_status_email_background,
            to_email=user.email,
            full_name=user.full_name,
            order=order_data,
            new_status="cancelled",
            note=payload.note,
        )
    return SuccessResponse(data=order_data)


@router.get("/admin/orders")
def admin_list(request: Request, user_id: str | None = None, order_number: str | None = None,
               status: Status | None = None, payment_status: Literal["unpaid", "pending", "paid"] | None = None,
               start: datetime | None = None, end: datetime | None = None,
               page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), admin: UserRecord = Depends(require_permission("orders.read"))):
    return SuccessResponse(data=list_orders(request, user_id, status, payment_status, order_number, start, end, page, page_size))


@router.get("/admin/orders/{identifier}")
def admin_order(identifier: str, request: Request, admin: UserRecord = Depends(require_permission("orders.read"))):
    return SuccessResponse(data=get_order(request, identifier))


@router.get("/admin/orders/{identifier}/history")
def admin_history(identifier: str, request: Request, admin: UserRecord = Depends(require_permission("orders.read"))):
    return SuccessResponse(data=get_order(request, identifier)["history"])


@router.patch("/admin/orders/{identifier}/status")
def admin_transition(
    identifier: str,
    payload: TransitionInput,
    request: Request,
    background_tasks: BackgroundTasks,
    admin: UserRecord = Depends(require_permission("orders.write")),
):
    order_data = transition(request.app.state.sessions, admin.id, identifier, payload.status, payload.note, admin=True)
    email_svc = getattr(request.app.state, "email_service", None)
    if email_svc is not None:
        owner = _lookup_order_owner(request, order_data["id"])
        if owner:
            background_tasks.add_task(
                email_svc.send_order_status_email_background,
                to_email=owner[0],
                full_name=owner[1],
                order=order_data,
                new_status=payload.status,
                note=payload.note,
            )
    return SuccessResponse(data=order_data)


class ConfirmCODInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=180)


@router.post("/admin/payments/{payment_id}/confirm-cod")
def admin_confirm_cod(
    payment_id: str,
    payload: ConfirmCODInput,
    request: Request,
    background_tasks: BackgroundTasks,
    admin: UserRecord = Depends(require_permission("payments.write")),
):
    order_data = confirm_cod(request.app.state.sessions, admin.id, payment_id, payload.reason)
    email_svc = getattr(request.app.state, "email_service", None)
    if email_svc is not None:
        owner = _lookup_order_owner(request, order_data["id"])
        if owner:
            background_tasks.add_task(
                email_svc.send_payment_success_email_background,
                to_email=owner[0],
                full_name=owner[1],
                order=order_data,
                provider_label="Thanh toán khi nhận hàng (COD)",
                transaction_ref=payment_id,
            )
    return SuccessResponse(data=order_data)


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


@router.get("/orders/{identifier}/refunds")
def customer_order_refunds(identifier: str, request: Request, user: UserRecord = Depends(order_user)):
    """Expose only the owner's refund status, without internal actor or idempotency data."""
    with request.app.state.sessions() as db:
        if not db.scalar(select(OrderRecord.id).where(OrderRecord.id == identifier, OrderRecord.user_id == user.id)):
            raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        rows = db.scalars(select(PaymentRefundRecord).join(PaymentRecord, PaymentRecord.id == PaymentRefundRecord.payment_id)
                          .where(PaymentRecord.order_id == identifier)
                          .order_by(PaymentRefundRecord.created_at, PaymentRefundRecord.id))
        return SuccessResponse(data=[{"id": row.id, "amount": str(row.amount), "currency": row.currency,
                                      "status": row.status, "created_at": row.created_at} for row in rows])


@router.get("/payments/{payment_id}")
def payment_details(payment_id: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        payment = db.scalar(select(PaymentRecord).join(OrderRecord, PaymentRecord.order_id == OrderRecord.id).where(PaymentRecord.id == payment_id, OrderRecord.user_id == user.id))
        if not payment:
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        return SuccessResponse(data=payment_view(payment))


@router.get("/admin/payments/{payment_id}/events")
def payment_events(payment_id: str, request: Request, admin: UserRecord = Depends(require_permission("payments.read"))):
    with request.app.state.sessions() as db:
        if not db.get(PaymentRecord, payment_id):
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        rows = db.scalars(select(PaymentEventRecord).where(PaymentEventRecord.payment_id == payment_id).order_by(PaymentEventRecord.created_at, PaymentEventRecord.id))
        return SuccessResponse(data=[{"id": row.id, "old_status": row.old_status, "new_status": row.new_status, "reason": row.reason, "created_at": row.created_at} for row in rows])


@router.get("/admin/payments/reconciliation")
def reconciliation_queue(request: Request, page: int = Query(1, ge=1),
                         page_size: int = Query(20, ge=1, le=100), admin: UserRecord = Depends(require_permission("payments.read"))):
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
        admin: UserRecord = Depends(require_permission("payments.write"))):
    return SuccessResponse(data=create_refund(request.app.state.sessions, payment_id, admin.id,
                                               key, int(payload.amount), payload.reason))


@router.get("/admin/payments/{payment_id}/refunds")
def list_refunds(payment_id: str, request: Request, admin: UserRecord = Depends(require_permission("payments.read"))):
    with request.app.state.sessions() as db:
        if not db.get(PaymentRecord, payment_id):
            raise AppException(404, "PAYMENT_NOT_FOUND", "Payment not found")
        rows = db.scalars(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == payment_id)
                          .order_by(PaymentRefundRecord.created_at, PaymentRefundRecord.id))
        return SuccessResponse(data=[refund_view(row) for row in rows])


@router.get("/admin/payments/{payment_id}/refunds/by-idempotency-key")
def refund_by_key(payment_id: str, request: Request,
        key: str = Header(alias="Idempotency-Key", min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_.:-]+$"),
        admin: UserRecord = Depends(require_permission("payments.read"))):
    with request.app.state.sessions() as db:
        row = db.scalar(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == payment_id,
                                                         PaymentRefundRecord.idempotency_key == key))
        if row is None:
            raise AppException(404, "REFUND_NOT_FOUND", "Refund request not found")
        return SuccessResponse(data=refund_view(row))


class RefundTransitionInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    status: Literal['approved', 'rejected', 'processing', 'requires_reconciliation', 'failed']
    note: str = Field(min_length=1, max_length=255)


class RefundEvidenceInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    reference: str = Field(min_length=12, max_length=128, pattern=r'^[A-Za-z0-9_-]+$')
    transfer_at: datetime

    @field_validator('transfer_at')
    @classmethod
    def require_timezone(cls, value):
        if value.utcoffset() is None:
            raise ValueError('Timezone is required')
        return value


@router.get("/admin/refunds")
def admin_list_refunds(
    request: Request,
    status: RefundStatus | None = None,
    order_number: str | None = Query(default=None, max_length=64),
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: UserRecord = Depends(require_permission("payments.read")),
):
    return SuccessResponse(
        data=list_admin_refunds(
            request.app.state.sessions,
            status=status,
            order_number=order_number,
            date_from=date_from,
            date_to=date_to,
            page=page,
            page_size=page_size,
        )
    )


@router.get("/admin/refunds/{refund_id}/events")
def admin_refund_events(
    refund_id: str,
    request: Request,
    admin: UserRecord = Depends(require_permission("payments.read")),
):
    return SuccessResponse(data=get_admin_refund_events(request.app.state.sessions, refund_id))


@router.post('/admin/refunds/{refund_id}/manual-evidence')
def refund_manual_evidence(refund_id: str, payload: RefundEvidenceInput, request: Request,
        key: str = Header(alias='Idempotency-Key', min_length=1, max_length=128, pattern=r'^[A-Za-z0-9_.:-]+$'),
        admin: UserRecord = Depends(require_permission('refund.reconcile'))):
    return SuccessResponse(data=record_manual_evidence(request.app.state.sessions, refund_id, admin.id,
                                                      key, payload.reference, payload.transfer_at))


@router.post('/admin/refunds/{refund_id}/transition')
def update_refund_status(refund_id: str, payload: RefundTransitionInput, request: Request,
        key: str = Header(alias='Idempotency-Key', min_length=1, max_length=128, pattern=r'^[A-Za-z0-9_.:-]+$'),
        user: UserRecord = Depends(get_current_user)):
    permission = ('refund.approve' if payload.status in ('approved', 'rejected') else
                  'refund.reconcile' if payload.status == 'requires_reconciliation' else 'refund.process')
    from backend.core.permissions import permissions_for_role
    if permission not in permissions_for_role(user.role):
        raise AppException(403, 'FORBIDDEN', 'Permission denied')
    return SuccessResponse(data=transition_refund(request.app.state.sessions, refund_id, user.id,
                                                  payload.status, key, payload.note))
