"""Gateway-neutral attempt core. Provider verification belongs to a future adapter."""
import hashlib
import json
from datetime import timedelta
from dataclasses import dataclass
from uuid import uuid4
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from backend.core.errors import AppException
from backend.core.money import money_string
from backend.db.models import OrderRecord, PaymentRecord, PaymentEventRecord, AuthAuditLogRecord, utc_now

ACTIVE = {'created', 'pending', 'requires_reconciliation'}
TRANSITIONS = {
    'created': {'pending', 'failed', 'requires_reconciliation'},
    'pending': {'succeeded', 'failed', 'expired', 'requires_reconciliation'},
    'requires_reconciliation': {'succeeded', 'failed'},
}


def fail(code, message, status=409):
    raise AppException(status, code, message)


def view(p):
    return {'id': p.id, 'order_id': p.order_id, 'payment_method': p.payment_method,
            'provider': p.provider, 'transaction_reference': p.transaction_reference,
            'amount': money_string(p.amount), 'currency': p.currency, 'status': p.status,
            'created_at': p.created_at, 'updated_at': p.updated_at}


def create_attempt(sessions, uid, order_id, key, provider, expiration_minutes=15):
    if not 1 <= expiration_minutes <= 1440:
        fail('INVALID_PAYMENT_CONFIG', 'Payment attempt expiration is invalid', 503)
    digest = hashlib.sha256(json.dumps({'provider': provider}, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    with sessions.begin() as db:
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id, OrderRecord.user_id == uid).with_for_update())
        if not order:
            fail('ORDER_NOT_FOUND', 'Order not found', 404)
        existing = db.scalar(select(PaymentRecord).where(PaymentRecord.order_id == order_id, PaymentRecord.idempotency_key == key))
        if existing:
            if existing.request_hash != digest:
                fail('IDEMPOTENCY_CONFLICT', 'Idempotency key used with a different request')
            return view(existing)
        if order.payment_method != 'online':
            fail('INVALID_PAYMENT_METHOD', 'Order is not an online payment order')
        if order.order_status != 'pending' or order.payment_status == 'paid':
            fail('INVALID_ORDER_STATE', 'Order cannot accept another attempt')
        if db.scalar(select(PaymentRecord.id).where(PaymentRecord.order_id == order.id, PaymentRecord.status.in_(ACTIVE))):
            fail('PAYMENT_IN_PROGRESS', 'An attempt is active or requires reconciliation')
        payment = PaymentRecord(id=str(uuid4()), order_id=order.id, payment_method='online', provider=provider,
            transaction_reference=uuid4().hex, idempotency_key=key, request_hash=digest,
            amount=order.total_amount, currency='VND', status='created')
        if order.payment_deadline:
            from backend.core.security import ensure_utc
            deadline = ensure_utc(order.payment_deadline)
            if deadline <= utc_now():
                fail('ORDER_PAYMENT_DEADLINE_PASSED', 'Order payment deadline has passed')
            payment.expires_at = min(utc_now() + timedelta(minutes=expiration_minutes), deadline)
        db.add(payment)
        order.payment_status = 'pending'
        order.updated_at = utc_now()
        db.flush()
        return view(payment)


def apply_verified_result(sessions, payment_id, target, event_key, actor_id, reason):
    try:
        return _apply_verified_result(sessions, payment_id, target, event_key, actor_id, reason)
    except IntegrityError as exc:
        # Concurrent events for different orders can race on the globally unique
        # event key. Never report success when this transaction rolled back.
        _raise_integrity_error(exc)


def _raise_integrity_error(exc):
    original = exc.orig
    if getattr(original, 'sqlstate', None) == '23505' or getattr(original, 'sqlite_errorcode', None) in (1555, 2067):
        raise AppException(409, 'PAYMENT_CONFLICT', 'Payment event conflicts with an existing transaction') from exc
    raise exc


@dataclass(frozen=True)
class ProviderEvidence:
    """Data already authenticated by a provider adapter, never user input."""
    provider: str
    reference: str
    transaction_id: str
    amount: int
    currency: str


def apply_provider_result(sessions, payment_id, target, event_key, evidence):
    if not event_key or not evidence.transaction_id:
        fail('INVALID_PROVIDER_EVENT', 'Provider event identity is required', 400)
    try:
        return _apply_verified_result(sessions, payment_id, target, event_key, None,
                                      'Authenticated provider result', evidence)
    except IntegrityError as exc:
        _raise_integrity_error(exc)


def _apply_verified_result(sessions, payment_id, target, event_key, actor_id, reason, evidence=None):
    """Trusted internal boundary only; callers must authenticate provider evidence first.

    This function intentionally has no HTTP route. It records late or duplicate
    settlements as exceptions instead of silently marking a cancelled/paid order paid.
    """
    with sessions.begin() as db:
        order_id = db.scalar(select(PaymentRecord.order_id).where(PaymentRecord.id == payment_id))
        if not order_id:
            fail('PAYMENT_NOT_FOUND', 'Payment not found', 404)
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        if evidence is not None:
            if (payment.provider != evidence.provider or payment.transaction_reference != evidence.reference
                    or payment.amount != evidence.amount or order.total_amount != evidence.amount
                    or payment.currency != evidence.currency or evidence.currency != 'VND'
                    or (payment.provider_transaction_id is not None and payment.provider_transaction_id != evidence.transaction_id)):
                fail('PROVIDER_PAYMENT_MISMATCH', 'Provider result does not match the stored payment')
        previous_event = db.scalar(select(PaymentEventRecord).where(PaymentEventRecord.event_key == event_key))
        if previous_event:
            if previous_event.payment_id != payment_id or previous_event.new_status != target and not (target == 'succeeded' and previous_event.new_status == 'late_success_exception'):
                fail('PAYMENT_EVENT_CONFLICT', 'Event key already used for a different result')
            return view(payment)
        if payment.payment_method != 'online':
            fail('INVALID_PAYMENT_METHOD', 'Payment is not online')
        old = payment.status
        if target == 'succeeded' and old in {'pending', 'requires_reconciliation', 'failed', 'expired', 'cancelled'} and (order.order_status == 'cancelled' or order.payment_status == 'paid' or old in {'failed', 'expired', 'cancelled'}):
            actual = 'late_success_exception'
        else:
            if target not in TRANSITIONS.get(old, set()):
                fail('INVALID_PAYMENT_TRANSITION', 'Payment transition is not allowed')
            actual = target
        if actual == 'succeeded':
            order.payment_status = 'paid'
        elif actual in {'failed', 'expired'}:
            order.payment_status = 'unpaid'
        # Exception never changes the order's payment status.
        payment.status = actual
        if evidence is not None:
            payment.provider_transaction_id = evidence.transaction_id
        payment.updated_at = utc_now()
        order.updated_at = utc_now()
        db.add(PaymentEventRecord(id=str(uuid4()), payment_id=payment.id, actor_id=actor_id,
            old_status=old, new_status=actual, event_key=event_key, reason=reason))
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type='commerce.payment.transition', success=True,
            detail=f'payment={payment.id} {old}->{actual}'[:255]))
        db.flush()
        return view(payment)
