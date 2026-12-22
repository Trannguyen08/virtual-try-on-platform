"""PayOS v2 online payment integration for checkout."""
import hashlib
import hmac
import secrets
import time
from uuid import uuid4

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.api.dependencies import get_current_user
from backend.core.errors import AppException
from backend.db.models import (
    AuthAuditLogRecord,
    OrderRecord,
    PaymentEventRecord,
    PaymentRecord,
    UserRecord,
    utc_now,
)
from backend.schemas.common import SuccessResponse
from backend.services.orders import order_view

router = APIRouter(prefix="/payments/payos", tags=["payos"])

PAYOS_API_BASE = "https://api-merchant.payos.vn/v2/payment-requests"


class PayOSCreateLinkInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    order_id: str = Field(min_length=1, max_length=36)


def _sign_payos_create(
    amount: int,
    cancel_url: str,
    description: str,
    order_code: int,
    return_url: str,
    checksum_key: str,
) -> str:
    raw = (
        f"amount={amount}"
        f"&cancelUrl={cancel_url}"
        f"&description={description}"
        f"&orderCode={order_code}"
        f"&returnUrl={return_url}"
    )
    return hmac.new(checksum_key.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()


def _sign_payos_data_dict(data: dict, checksum_key: str) -> str:
    sorted_keys = sorted(data.keys())
    pairs = []
    for k in sorted_keys:
        v = data[k]
        if v is None or v == "null" or v == "undefined":
            val_str = ""
        elif isinstance(v, (dict, list)):
            import json
            val_str = json.dumps(v, separators=(",", ":"), ensure_ascii=False)
        else:
            val_str = str(v)
        pairs.append(f"{k}={val_str}")
    raw = "&".join(pairs)
    return hmac.new(checksum_key.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()


def _mark_payos_paid(db, order: OrderRecord, payment: PaymentRecord, provider_tx_id: str | None, reason: str) -> bool:
    if payment.status == "succeeded" and order.payment_status == "paid":
        return False
    old_status = payment.status
    payment.status = "succeeded"
    if provider_tx_id:
        payment.provider_transaction_id = provider_tx_id
    payment.updated_at = utc_now()
    order.payment_status = "paid"
    order.updated_at = utc_now()
    event_key = f"payos:{payment.transaction_reference}:paid"
    existing_evt = db.scalar(select(PaymentEventRecord).where(PaymentEventRecord.event_key == event_key))
    if existing_evt is None:
        db.add(
            PaymentEventRecord(
                id=str(uuid4()),
                payment_id=payment.id,
                actor_id=order.user_id,
                old_status=old_status,
                new_status="succeeded",
                event_key=event_key,
                reason=reason,
            )
        )
        db.add(
            AuthAuditLogRecord(
                user_id=order.user_id,
                event_type="commerce.payment.payos_paid",
                success=True,
                detail=f"order={order.order_number} ref={payment.transaction_reference}"[:255],
            )
        )
    return True


@router.post("/create-link")
def create_payos_link(
    payload: PayOSCreateLinkInput,
    request: Request,
    user: UserRecord = Depends(get_current_user),
):
    settings = request.app.state.settings
    if not (settings.payos_client_id and settings.payos_api_key and settings.payos_checksum_key):
        raise AppException(
            503,
            "PAYOS_NOT_CONFIGURED",
            "Cổng thanh toán PayOS chưa được cấu hình khóa API trong hệ thống.",
        )

    frontend_base = settings.frontend_url.rstrip("/")

    with request.app.state.sessions.begin() as db:
        order = db.scalar(
            select(OrderRecord)
            .where(OrderRecord.id == payload.order_id, OrderRecord.user_id == user.id)
            .with_for_update()
        )
        if order is None:
            raise AppException(404, "ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.")
        if order.payment_status == "paid":
            raise AppException(409, "ORDER_ALREADY_PAID", "Đơn hàng này đã được thanh toán.")
        if order.order_status == "cancelled":
            raise AppException(409, "ORDER_CANCELLED", "Không thể thanh toán đơn hàng đã hủy.")

        amount = int(order.total_amount)
        if amount < 1000:
            raise AppException(400, "AMOUNT_TOO_SMALL", "PayOS yêu cầu số tiền tối thiểu 1.000 đ.")

        # Generate unique numeric orderCode (PayOS requires positive integer <= 9007199254740991)
        order_code = int(f"{int(time.time())}{secrets.randbelow(900) + 100}")
        description = f"VFIT {order.order_number[-12:]}"[:25]
        return_url = f"{frontend_base}/checkout?payos=success&orderId={order.id}&orderCode={order_code}"
        cancel_url = f"{frontend_base}/checkout?payos=cancel&orderId={order.id}&orderCode={order_code}"
        signature = _sign_payos_create(
            amount=amount,
            cancel_url=cancel_url,
            description=description,
            order_code=order_code,
            return_url=return_url,
            checksum_key=settings.payos_checksum_key,
        )

        # Cancel any previous pending online attempt for this order
        prev_active = db.scalars(
            select(PaymentRecord).where(
                PaymentRecord.order_id == order.id,
                PaymentRecord.status.in_(("unpaid", "created", "pending", "requires_reconciliation")),
            )
        ).all()
        for prev in prev_active:
            prev.status = "cancelled"
            prev.updated_at = utc_now()
        db.flush()

        payment_id = str(uuid4())
        idem_key = f"payos-{order_code}"
        req_hash = hashlib.sha256(f"{order.id}:{order_code}:{amount}".encode("utf-8")).hexdigest()
        payment = PaymentRecord(
            id=payment_id,
            order_id=order.id,
            payment_method="online",
            provider="payos",
            transaction_reference=str(order_code),
            idempotency_key=idem_key,
            request_hash=req_hash,
            amount=amount,
            currency="VND",
            status="pending",
        )
        db.add(payment)
        order.payment_method = "online"
        order.payment_status = "pending"
        order.updated_at = utc_now()
        db.flush()

    body = {
        "orderCode": order_code,
        "amount": amount,
        "description": description,
        "returnUrl": return_url,
        "cancelUrl": cancel_url,
        "signature": signature,
    }
    headers = {
        "x-client-id": settings.payos_client_id,
        "x-api-key": settings.payos_api_key,
        "Content-Type": "application/json",
    }

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(PAYOS_API_BASE, json=body, headers=headers)
            data = resp.json()
    except Exception as exc:
        raise AppException(502, "PAYOS_NETWORK_ERROR", f"Không thể kết nối tới PayOS: {exc}") from exc

    if resp.status_code >= 400 or data.get("code") != "00" or not data.get("data"):
        msg = data.get("desc") or data.get("message") or "PayOS từ chối tạo liên kết thanh toán."
        raise AppException(502, "PAYOS_CREATE_FAILED", f"PayOS: {msg}")

    payos_data = data["data"]
    return SuccessResponse(
        data={
            "payment_id": payment_id,
            "order_id": payload.order_id,
            "order_code": order_code,
            "amount": amount,
            "checkout_url": payos_data.get("checkoutUrl"),
            "qr_code": payos_data.get("qrCode"),
            "payment_link_id": payos_data.get("paymentLinkId"),
            "status": payos_data.get("status"),
        }
    )


@router.post("/verify/{order_id}")
def verify_payos_order(
    order_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    user: UserRecord = Depends(get_current_user),
):
    """Query PayOS directly to confirm payment status (works on localhost without public webhook)."""
    settings = request.app.state.settings
    if not (settings.payos_client_id and settings.payos_api_key):
        raise AppException(503, "PAYOS_NOT_CONFIGURED", "PayOS chưa được cấu hình.")

    with request.app.state.sessions() as db:
        order = db.scalar(
            select(OrderRecord).where(OrderRecord.id == order_id, OrderRecord.user_id == user.id)
        )
        if order is None:
            raise AppException(404, "ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.")
        payment = db.scalar(
            select(PaymentRecord)
            .where(PaymentRecord.order_id == order.id, PaymentRecord.provider == "payos")
            .order_by(PaymentRecord.created_at.desc())
            .limit(1)
        )
        if payment is None or not payment.transaction_reference:
            raise AppException(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch PayOS cho đơn hàng này.")
        order_code = payment.transaction_reference
        payment_id = payment.id

    headers = {
        "x-client-id": settings.payos_client_id,
        "x-api-key": settings.payos_api_key,
    }
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.get(f"{PAYOS_API_BASE}/{order_code}", headers=headers)
            data = resp.json()
    except Exception as exc:
        raise AppException(502, "PAYOS_NETWORK_ERROR", f"Không thể kiểm tra trạng thái PayOS: {exc}") from exc

    payos_data = data.get("data") or {}
    payos_status = str(payos_data.get("status") or "").upper()

    with request.app.state.sessions.begin() as db:
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        if order and payment:
            newly_paid = False
            order_snapshot = None
            if payos_status == "PAID":
                tx_id = str(payos_data.get("id") or f"payos-{order_code}")
                newly_paid = _mark_payos_paid(db, order, payment, tx_id, "Xác nhận thanh toán thành công qua PayOS")
                if newly_paid:
                    order_snapshot = order_view(db, order)
            elif payos_status in {"CANCELLED", "EXPIRED"} and payment.status != "succeeded":
                payment.status = "cancelled" if payos_status == "CANCELLED" else "expired"
                payment.updated_at = utc_now()
                if order.payment_status != "paid":
                    order.payment_status = "unpaid"
                    order.updated_at = utc_now()
            db.flush()
            if newly_paid and order_snapshot is not None:
                email_svc = getattr(request.app.state, "email_service", None)
                if email_svc is not None:
                    background_tasks.add_task(
                        email_svc.send_payment_success_email_background,
                        to_email=user.email,
                        full_name=user.full_name,
                        order=order_snapshot,
                        provider_label="PayOS (VietQR)",
                        transaction_ref=str(order_code),
                    )
            return SuccessResponse(
                data={
                    "order_id": order.id,
                    "order_number": order.order_number,
                    "order_status": order.order_status,
                    "payment_status": order.payment_status,
                    "payos_status": payos_status,
                }
            )
    raise AppException(404, "ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.")


@router.post("/webhook")
async def payos_webhook(request: Request, background_tasks: BackgroundTasks):
    """Receive PayOS payment confirmation webhook."""
    settings = request.app.state.settings
    payload = await request.json()
    data = payload.get("data")
    signature = payload.get("signature")
    if not isinstance(data, dict):
        return {"success": True, "message": "Webhook test acknowledged"}

    if settings.payos_checksum_key and signature:
        expected = _sign_payos_data_dict(data, settings.payos_checksum_key)
        if not hmac.compare_digest(expected, str(signature)):
            raise AppException(401, "INVALID_PAYOS_SIGNATURE", "Chữ ký PayOS webhook không hợp lệ.")

    order_code = str(data.get("orderCode") or "")
    if payload.get("code") == "00" and order_code:
        with request.app.state.sessions.begin() as db:
            payment = db.scalar(
                select(PaymentRecord)
                .where(PaymentRecord.provider == "payos", PaymentRecord.transaction_reference == order_code)
                .with_for_update()
            )
            if payment is not None:
                order = db.scalar(
                    select(OrderRecord).where(OrderRecord.id == payment.order_id).with_for_update()
                )
                if order is not None:
                    tx_id = str(data.get("reference") or data.get("paymentLinkId") or f"payos-{order_code}")
                    newly_paid = _mark_payos_paid(db, order, payment, tx_id, "Webhook PayOS xác nhận đã thanh toán")
                    if newly_paid:
                        owner = db.get(UserRecord, order.user_id)
                        email_svc = getattr(request.app.state, "email_service", None)
                        if owner is not None and email_svc is not None:
                            background_tasks.add_task(
                                email_svc.send_payment_success_email_background,
                                to_email=owner.email,
                                full_name=owner.full_name,
                                order=order_view(db, order),
                                provider_label="PayOS (VietQR)",
                                transaction_ref=order_code,
                            )
    return {"success": True}
