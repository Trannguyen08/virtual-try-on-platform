"""Return authorisation and stock receipt; refunds remain externally unexecuted."""
import hashlib
import json
from datetime import timedelta
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.core.errors import AppException
from backend.db.models import (AuthAuditLogRecord, InventoryMovementRecord, OrderItemRecord, OrderRecord,
    PaymentRecord, PaymentRefundRecord, ProductVariantRecord, ReturnItemRecord, ReturnRequestRecord, OrderHistoryRecord, utc_now)
from backend.core.security import ensure_utc


def fail(code, message, status=409):
    raise AppException(status, code, message)


def view(db, row):
    items = db.scalars(select(ReturnItemRecord).where(ReturnItemRecord.return_id == row.id).order_by(ReturnItemRecord.order_item_id))
    return {'id': row.id, 'order_id': row.order_id, 'status': row.status, 'reason': row.reason,
        'decision_reason': row.decision_reason, 'tracking_carrier': row.tracking_carrier,
        'tracking_number': row.tracking_number, 'refund_id': row.refund_id, 'created_at': row.created_at,
        'policy_snapshot': row.policy_snapshot,
        'items': [{'id': item.id, 'order_item_id': item.order_item_id, 'quantity': item.quantity,
                   'refund_amount': str(item.refund_amount), 'restocked': item.restocked,
                   'eligible_refund_amount': str(eligible_amount(item)) if item.inspection_source else None,
                   'inspection': {'sellable': item.sellable_quantity, 'damaged': item.damaged_quantity,
                       'rejected': item.rejected_quantity, 'by': item.inspected_by, 'at': item.inspected_at,
                       'note': item.inspection_note, 'source': item.inspection_source} if item.inspection_source else None} for item in items]}


def eligible_amount(item):
    return item.refund_amount * (item.sellable_quantity + item.damaged_quantity) // item.quantity


def return_policy(db, order, window_days):
    delivered = db.scalar(select(func.max(OrderHistoryRecord.created_at)).where(
        OrderHistoryRecord.order_id == order.id, OrderHistoryRecord.new_status == 'delivered'))
    deadline = ensure_utc(delivered) + timedelta(days=window_days) if delivered else None
    reason = ('RETURN_NOT_ELIGIBLE' if order.order_status != 'delivered' else
              'RETURN_DELIVERY_UNVERIFIED' if not deadline or ensure_utc(delivered) > utc_now() else
              'RETURN_WINDOW_EXPIRED' if utc_now() >= deadline else None)
    return {'eligible': reason is None, 'reason': reason, 'window_days': window_days,
            'deadline': deadline.isoformat() if deadline else None,
            'voucher_policy': 'keep_original_discount_and_redemption', 'shipping_fee_refundable': False}


def request_return(sessions, user_id, order_id, key, payload, window_days=30):
    data = payload.model_dump()
    data['items'] = sorted(data['items'], key=lambda item: item['order_item_id'])
    digest = hashlib.sha256(json.dumps({'order_id': order_id, **data}, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    try:
        with sessions.begin() as db:
            order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id, OrderRecord.user_id == user_id).with_for_update())
            if not order:
                fail('ORDER_NOT_FOUND', 'Order not found', 404)
            existing = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.user_id == user_id, ReturnRequestRecord.idempotency_key == key))
            if existing:
                if existing.request_hash != digest:
                    fail('IDEMPOTENCY_CONFLICT', 'Idempotency key used with another request')
                return view(db, existing)
            policy = return_policy(db, order, window_days)
            if not policy['eligible']:
                fail(policy['reason'], 'Order is not eligible for a return within the configured delivery window')
            if len({item['order_item_id'] for item in data['items']}) != len(data['items']):
                fail('DUPLICATE_RETURN_ITEM', 'Duplicate order item', 422)
            row = ReturnRequestRecord(id=str(uuid4()), order_id=order_id, user_id=user_id, idempotency_key=key,
                request_hash=digest, status='requested', reason=payload.reason,
                tracking_carrier=payload.tracking_carrier, tracking_number=payload.tracking_number,
                policy_snapshot=policy)
            db.add(row)
            db.add(AuthAuditLogRecord(user_id=user_id, event_type='commerce.return.requested', success=True,
                                      detail=f'return={row.id} order={order_id}'))
            db.flush()
            for entry in data['items']:
                item = db.scalar(select(OrderItemRecord).where(OrderItemRecord.id == entry['order_item_id'], OrderItemRecord.order_id == order_id))
                if not item:
                    fail('ORDER_ITEM_NOT_FOUND', 'Order item not found', 404)
                reserved = db.scalar(select(func.coalesce(func.sum(ReturnItemRecord.quantity), 0))
                    .join(ReturnRequestRecord, ReturnRequestRecord.id == ReturnItemRecord.return_id)
                    .where(ReturnItemRecord.order_item_id == item.id, ReturnRequestRecord.status.not_in(['rejected', 'cancelled'])))
                if reserved + entry['quantity'] > item.quantity:
                    fail('RETURN_QUANTITY_EXCEEDED', 'Return quantity exceeds purchased quantity')
                amount = (item.unit_price * entry['quantity'] * max(0, order.subtotal - order.discount_amount) // order.subtotal) if order.subtotal else 0
                db.add(ReturnItemRecord(id=str(uuid4()), return_id=row.id, order_item_id=item.id,
                                        quantity=entry['quantity'], refund_amount=amount, restocked=False))
            db.flush()
            return view(db, row)
    except IntegrityError as exc:
        if getattr(exc.orig, 'sqlstate', None) == '23505' or 'UNIQUE constraint failed' in str(exc.orig):
            fail('IDEMPOTENCY_CONFLICT', 'Return request conflicts with an existing request')
        raise


def transition(sessions, return_id, actor, target, reason=None, restock=False):
    with sessions.begin() as db:
        order_id = db.scalar(select(ReturnRequestRecord.order_id).where(ReturnRequestRecord.id == return_id))
        if not order_id:
            fail('RETURN_NOT_FOUND', 'Return request not found', 404)
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        row = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.id == return_id).with_for_update())
        if not order or not row:
            fail('RETURN_NOT_FOUND', 'Return request not found', 404)
        if target == 'received' and not restock and row.status in ('received', 'inspected', 'refund_requested'):
            return view(db, row)
        if target not in {'requested': {'approved', 'rejected'}, 'approved': {'received'}}.get(row.status, set()):
            fail('INVALID_RETURN_TRANSITION', 'Return transition is not permitted')
        if restock:
            fail('ITEM_INSPECTION_REQUIRED', 'Receive without restock, then inspect each item explicitly')
        previous = row.status
        if target in ('approved', 'rejected'):
            row.decision_reason = reason
        row.status, row.updated_at = target, utc_now()
        db.add(AuthAuditLogRecord(user_id=actor, event_type='commerce.return.transition', success=True,
            detail=f'return={row.id} {previous}->{target} restock={restock}'))
        db.flush()
        return view(db, row)


def cancel_return(sessions, return_id, user_id, reason):
    with sessions.begin() as db:
        order_id = db.scalar(select(ReturnRequestRecord.order_id).where(ReturnRequestRecord.id == return_id,
                                                                        ReturnRequestRecord.user_id == user_id))
        if not order_id:
            fail('RETURN_NOT_FOUND', 'Return request not found', 404)
        db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        row = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.id == return_id).with_for_update())
        if row.status == 'cancelled':
            return view(db, row)
        if row.status != 'requested':
            fail('RETURN_ALREADY_DECIDED', 'Only a request awaiting approval may be cancelled')
        row.status, row.decision_reason, row.updated_at = 'cancelled', reason, utc_now()
        db.add(AuthAuditLogRecord(user_id=user_id, event_type='commerce.return.cancelled', success=True,
                                  detail=f'return={row.id}'))
        db.flush()
        return view(db, row)


def inspect_item(sessions, return_id, item_id, actor, payload):
    with sessions.begin() as db:
        order_id = db.scalar(select(ReturnRequestRecord.order_id).where(ReturnRequestRecord.id == return_id))
        if not order_id:
            fail('RETURN_NOT_FOUND', 'Return request not found', 404)
        db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        row = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.id == return_id).with_for_update())
        item = db.scalar(select(ReturnItemRecord).where(ReturnItemRecord.id == item_id,
            ReturnItemRecord.return_id == row.id).with_for_update())
        if not item:
            fail('RETURN_ITEM_NOT_FOUND', 'Return item not found', 404)
        counts = (payload.sellable, payload.damaged, payload.rejected)
        if sum(counts) != item.quantity:
            fail('INSPECTION_QUANTITY_MISMATCH', 'Inspection counts must equal the requested quantity', 422)
        if item.inspection_source:
            if item.inspection_source == 'manual' and counts == (item.sellable_quantity, item.damaged_quantity, item.rejected_quantity) and payload.note == item.inspection_note:
                return view(db, row)
            fail('ITEM_ALREADY_INSPECTED', 'Inspection is immutable; review its existing result')
        if row.status != 'received':
            fail('RETURN_NOT_RECEIVED', 'Receive the return before inspecting its items')
        item.sellable_quantity, item.damaged_quantity, item.rejected_quantity = counts
        item.inspected_by, item.inspected_at = actor, utc_now()
        item.inspection_note, item.inspection_source = payload.note, 'manual'
        if payload.sellable:
            original = db.get(OrderItemRecord, item.order_item_id)
            variant = db.scalar(select(ProductVariantRecord).where(ProductVariantRecord.id == original.variant_id).with_for_update())
            if not variant or variant.stock_quantity + payload.sellable > 2_000_000_000:
                fail('INVENTORY_CONFLICT', 'Cannot restore inventory')
            variant.stock_quantity += payload.sellable
            variant.updated_at = utc_now()
            item.restocked = True
            db.add(InventoryMovementRecord(id=str(uuid4()), variant_id=variant.id, quantity=payload.sellable,
                balance_after=variant.stock_quantity, reason=f'return:{row.id}:restock', created_by=actor))
        db.add(AuthAuditLogRecord(user_id=actor, event_type='commerce.return.inspected', success=True,
            detail=f'return={row.id} item={item.id} sellable={payload.sellable} damaged={payload.damaged} rejected={payload.rejected}'))
        db.flush()
        pending = db.scalar(select(func.count()).select_from(ReturnItemRecord).where(ReturnItemRecord.return_id == row.id,
                                                                                   ReturnItemRecord.inspection_source.is_(None)))
        if pending == 0:
            row.status = 'inspected'
        row.updated_at = utc_now()
        db.flush()
        return view(db, row)


def request_return_refund(sessions, return_id, actor):
    with sessions.begin() as db:
        order_id = db.scalar(select(ReturnRequestRecord.order_id).where(ReturnRequestRecord.id == return_id))
        if not order_id:
            fail('RETURN_NOT_FOUND', 'Return request not found', 404)
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        row = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.id == return_id).with_for_update())
        if row.refund_id:
            return view(db, row)
        if row.status != 'inspected':
            fail('RETURN_NOT_INSPECTED', 'Every item must be inspected before refund request')
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.order_id == order_id,
            PaymentRecord.status.in_(['paid', 'succeeded'])).with_for_update())
        if not payment or (payment.payment_method == 'online' and not payment.provider_transaction_id):
            fail('PAYMENT_NOT_COLLECTED', 'Payment has not been confirmed collected')
        amount = sum(eligible_amount(item) for item in db.scalars(select(ReturnItemRecord).where(ReturnItemRecord.return_id == row.id)))
        if amount <= 0:
            fail('INVALID_REFUND_AMOUNT', 'No refundable item amount')
        reserved = db.scalar(select(func.coalesce(func.sum(PaymentRefundRecord.amount), 0)).where(PaymentRefundRecord.payment_id == payment.id, PaymentRefundRecord.status != 'rejected'))
        if amount > payment.amount - reserved:
            fail('REFUND_AMOUNT_EXCEEDED', 'Refund amount exceeds the remaining collected amount')
        if db.scalar(select(PaymentRefundRecord.id).where(PaymentRefundRecord.payment_id == payment.id,
                                                         PaymentRefundRecord.idempotency_key == f'return:{row.id}')):
            fail('IDEMPOTENCY_CONFLICT', 'Refund key already in use')
        refund = PaymentRefundRecord(id=str(uuid4()), payment_id=payment.id, refund_reference=uuid4().hex,
            idempotency_key=f'return:{row.id}', request_hash=hashlib.sha256(row.id.encode()).hexdigest(),
            amount=amount, currency='VND', status='pending_external', reason='Approved return', requested_by=actor)
        db.add(refund)
        db.flush()
        row.refund_id, row.status, row.updated_at = refund.id, 'refund_requested', utc_now()
        db.add(AuthAuditLogRecord(user_id=actor, event_type='commerce.return.refund_request', success=True,
            detail=f'return={row.id} refund={refund.id} amount={amount}'))
        db.flush()
        return view(db, row)
