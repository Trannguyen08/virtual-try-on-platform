"""Admin-only internal refund requests; no provider call or refund completion."""
import hashlib
import json
from uuid import uuid4
from sqlalchemy import func, select
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY, money_string
from backend.db.models import AuthAuditLogRecord, OrderRecord, PaymentRecord, PaymentRefundRecord


def refund_view(refund):
    return {'id': refund.id, 'payment_id': refund.payment_id, 'refund_reference': refund.refund_reference,
            'amount': money_string(refund.amount), 'currency': refund.currency, 'status': refund.status,
            'reason': refund.reason, 'requested_by': refund.requested_by,
            'created_at': refund.created_at, 'updated_at': refund.updated_at}


def create_refund(sessions, payment_id, actor_id, key, amount, reason):
    if type(amount) is not int or amount <= 0 or amount > MAX_MONEY:
        raise AppException(422, 'INVALID_REFUND_AMOUNT', 'Refund amount is invalid')
    digest = hashlib.sha256(json.dumps({'amount': str(amount), 'reason': reason}, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')).hexdigest()
    with sessions.begin() as db:
        order_id = db.scalar(select(PaymentRecord.order_id).where(PaymentRecord.id == payment_id))
        if not order_id:
            raise AppException(404, 'PAYMENT_NOT_FOUND', 'Payment not found')
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        if not order or not payment:
            raise AppException(404, 'PAYMENT_NOT_FOUND', 'Payment not found')
        existing = db.scalar(select(PaymentRefundRecord).where(PaymentRefundRecord.payment_id == payment_id, PaymentRefundRecord.idempotency_key == key))
        if existing:
            if existing.request_hash != digest:
                raise AppException(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key used with another request')
            return refund_view(existing)
        if payment.status not in ('paid', 'succeeded', 'late_success_exception'):
            raise AppException(409, 'PAYMENT_NOT_COLLECTED', 'Payment has not been confirmed collected')
        if payment.payment_method == 'online' and not payment.provider_transaction_id:
            raise AppException(409, 'PAYMENT_NOT_VERIFIED', 'Provider transaction has not been verified')
        reserved = db.scalar(select(func.coalesce(func.sum(PaymentRefundRecord.amount), 0)).where(PaymentRefundRecord.payment_id == payment.id))
        if amount > payment.amount - reserved:
            raise AppException(409, 'REFUND_AMOUNT_EXCEEDED', 'Refund amount exceeds the remaining collected amount')
        refund = PaymentRefundRecord(id=str(uuid4()), payment_id=payment.id, refund_reference=uuid4().hex,
            idempotency_key=key, request_hash=digest, amount=amount, currency='VND',
            status='pending_external', reason=reason, requested_by=actor_id)
        db.add(refund)
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type='commerce.payment.refund_request', success=True,
            detail=f'payment={payment.id} amount={amount} none->pending_external reason={reason}'[:255]))
        db.flush()
        return refund_view(refund)
