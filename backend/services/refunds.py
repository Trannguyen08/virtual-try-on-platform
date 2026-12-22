"""Admin-only internal refund requests; no provider call or refund completion."""
import hashlib
import json
from uuid import uuid4
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY, money_string
from backend.db.models import (
    AuthAuditLogRecord,
    OrderRecord,
    PaymentRecord,
    PaymentRefundRecord,
    RefundEvidenceRecord,
    RefundWorkflowEventRecord,
    ReturnRequestRecord,
    UserRecord,
    utc_now,
)
from backend.core.security import ensure_utc

REFUND_STATUSES = (
    'pending_external',
    'approved',
    'rejected',
    'processing',
    'requires_reconciliation',
    'failed',
)


def refund_view(refund):
    return {'id': refund.id, 'payment_id': refund.payment_id, 'refund_reference': refund.refund_reference,
            'amount': money_string(refund.amount), 'currency': refund.currency, 'status': refund.status,
            'reason': refund.reason, 'requested_by': refund.requested_by,
            'created_at': refund.created_at, 'updated_at': refund.updated_at}


def _admin_refund_item(refund, payment, order, ret, evidence, approved_by=None):
    return {
        **refund_view(refund),
        'order_id': order.id,
        'order_number': order.order_number,
        'payment_method': payment.payment_method,
        'payment_status': payment.status,
        'return_request_id': ret.id if ret is not None else None,
        'return_status': ret.status if ret is not None else None,
        'evidence_recorded': evidence is not None,
        'evidence_status': 'manual_recorded_unverified' if evidence is not None else None,
        'approved_by': approved_by,
    }


def list_admin_refunds(sessions, status=None, order_number=None, date_from=None, date_to=None, page=1, page_size=20):
    """System-wide paginated admin refund list with server-side filters and sanitized linkage."""
    with sessions() as db:
        stmt = (
            select(PaymentRefundRecord, PaymentRecord, OrderRecord, ReturnRequestRecord, RefundEvidenceRecord)
            .join(PaymentRecord, PaymentRecord.id == PaymentRefundRecord.payment_id)
            .join(OrderRecord, OrderRecord.id == PaymentRecord.order_id)
            .outerjoin(ReturnRequestRecord, ReturnRequestRecord.refund_id == PaymentRefundRecord.id)
            .outerjoin(RefundEvidenceRecord, RefundEvidenceRecord.refund_id == PaymentRefundRecord.id)
        )
        if status:
            stmt = stmt.where(PaymentRefundRecord.status == status)
        if order_number and order_number.strip():
            term = f"%{order_number.strip()}%"
            stmt = stmt.where(OrderRecord.order_number.ilike(term))
        if date_from is not None:
            stmt = stmt.where(PaymentRefundRecord.created_at >= ensure_utc(date_from))
        if date_to is not None:
            stmt = stmt.where(PaymentRefundRecord.created_at <= ensure_utc(date_to))

        count_stmt = (
            select(func.count(PaymentRefundRecord.id))
            .select_from(PaymentRefundRecord)
            .join(PaymentRecord, PaymentRecord.id == PaymentRefundRecord.payment_id)
            .join(OrderRecord, OrderRecord.id == PaymentRecord.order_id)
        )
        if status:
            count_stmt = count_stmt.where(PaymentRefundRecord.status == status)
        if order_number and order_number.strip():
            count_stmt = count_stmt.where(OrderRecord.order_number.ilike(f"%{order_number.strip()}%"))
        if date_from is not None:
            count_stmt = count_stmt.where(PaymentRefundRecord.created_at >= ensure_utc(date_from))
        if date_to is not None:
            count_stmt = count_stmt.where(PaymentRefundRecord.created_at <= ensure_utc(date_to))

        total = int(db.scalar(count_stmt) or 0)
        rows = db.execute(
            stmt.order_by(PaymentRefundRecord.created_at.desc(), PaymentRefundRecord.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        refund_ids = [row[0].id for row in rows]
        approvers: dict[str, str] = {}
        if refund_ids:
            approval_rows = db.execute(
                select(RefundWorkflowEventRecord.refund_id, RefundWorkflowEventRecord.actor_id)
                .where(
                    RefundWorkflowEventRecord.refund_id.in_(refund_ids),
                    RefundWorkflowEventRecord.new_status == 'approved',
                )
                .order_by(RefundWorkflowEventRecord.created_at.asc(), RefundWorkflowEventRecord.id.asc())
            ).all()
            for rid, actor_id in approval_rows:
                approvers[str(rid)] = str(actor_id)

        return {
            'items': [
                _admin_refund_item(refund, payment, order, ret, evidence, approvers.get(refund.id))
                for refund, payment, order, ret, evidence in rows
            ],
            'total': total,
            'page': page,
            'page_size': page_size,
        }


def get_admin_refund_events(sessions, refund_id):
    """Return chronological refund workflow events, sanitized evidence metadata, and linked return summary."""
    with sessions() as db:
        row = db.execute(
            select(PaymentRefundRecord, PaymentRecord, OrderRecord, ReturnRequestRecord, RefundEvidenceRecord)
            .join(PaymentRecord, PaymentRecord.id == PaymentRefundRecord.payment_id)
            .join(OrderRecord, OrderRecord.id == PaymentRecord.order_id)
            .outerjoin(ReturnRequestRecord, ReturnRequestRecord.refund_id == PaymentRefundRecord.id)
            .outerjoin(RefundEvidenceRecord, RefundEvidenceRecord.refund_id == PaymentRefundRecord.id)
            .where(PaymentRefundRecord.id == refund_id)
        ).first()
        if row is None:
            raise AppException(404, 'REFUND_NOT_FOUND', 'Refund request not found')
        refund, payment, order, ret, evidence = row

        events = list(
            db.scalars(
                select(RefundWorkflowEventRecord)
                .where(RefundWorkflowEventRecord.refund_id == refund_id)
                .order_by(RefundWorkflowEventRecord.created_at.asc(), RefundWorkflowEventRecord.id.asc())
            )
        )
        approved_by = next((e.actor_id for e in events if e.new_status == 'approved'), None)

        actor_ids = {e.actor_id for e in events if e.actor_id}
        if evidence is not None and evidence.recorded_by:
            actor_ids.add(evidence.recorded_by)
        if refund.requested_by:
            actor_ids.add(refund.requested_by)

        actor_emails: dict[str, str] = {}
        if actor_ids:
            for uid, email in db.execute(
                select(UserRecord.id, UserRecord.email).where(UserRecord.id.in_(actor_ids))
            ).all():
                actor_emails[str(uid)] = str(email)

        return {
            'refund': _admin_refund_item(refund, payment, order, ret, evidence, approved_by),
            'events': [
                {
                    'id': e.id,
                    'actor_id': e.actor_id,
                    'actor_email': actor_emails.get(e.actor_id),
                    'old_status': e.old_status,
                    'new_status': e.new_status,
                    'note': e.note,
                    'created_at': e.created_at,
                }
                for e in events
            ],
            'evidence': (
                {
                    'id': evidence.id,
                    'recorded_by': evidence.recorded_by,
                    'recorded_by_email': actor_emails.get(evidence.recorded_by),
                    'transfer_recorded_at': evidence.transfer_recorded_at,
                    'recorded_at': evidence.recorded_at,
                    'evidence_status': 'manual_recorded_unverified',
                }
                if evidence is not None
                else None
            ),
            'return_request': (
                {
                    'id': ret.id,
                    'order_id': ret.order_id,
                    'status': ret.status,
                    'reason': ret.reason,
                    'created_at': ret.created_at,
                }
                if ret is not None
                else None
            ),
        }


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
        reserved = db.scalar(select(func.coalesce(func.sum(PaymentRefundRecord.amount), 0)).where(PaymentRefundRecord.payment_id == payment.id, PaymentRefundRecord.status != 'rejected'))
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


def transition_refund(sessions, refund_id, actor_id, target, key, note):
    """Record internal actions only; no operator statement verifies settlement."""
    allowed = {'pending_external': {'approved', 'rejected'}, 'approved': {'processing'},
               'processing': {'requires_reconciliation', 'failed'}, 'failed': {'requires_reconciliation'}}
    digest = hashlib.sha256(json.dumps({'target':target, 'note':note}, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    with sessions.begin() as db:
        payment_id = db.scalar(select(PaymentRefundRecord.payment_id).where(PaymentRefundRecord.id == refund_id))
        if payment_id is None:
            raise AppException(404, 'REFUND_NOT_FOUND', 'Refund request not found')
        order_id = db.scalar(select(PaymentRecord.order_id).where(PaymentRecord.id == payment_id))
        db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        refund = db.scalar(select(PaymentRefundRecord).where(PaymentRefundRecord.id == refund_id).with_for_update())
        previous = db.scalar(select(RefundWorkflowEventRecord).where(RefundWorkflowEventRecord.refund_id == refund_id,
                                                                      RefundWorkflowEventRecord.operation_key == key))
        if previous:
            if previous.request_hash != digest:
                raise AppException(409, 'IDEMPOTENCY_CONFLICT', 'Operation key used with different data')
            return refund_view(refund)
        if payment.payment_method != 'cod':
            raise AppException(409, 'REFUND_METHOD_UNSUPPORTED', 'Only manual COD workflow is supported')
        if target not in allowed.get(refund.status, set()):
            raise AppException(409, 'INVALID_REFUND_TRANSITION', 'Refund transition not permitted')
        old = refund.status
        refund.status, refund.updated_at = target, utc_now()
        db.add(RefundWorkflowEventRecord(id=str(uuid4()), refund_id=refund_id, actor_id=actor_id,
            operation_key=key, request_hash=digest, old_status=old, new_status=target, note=note))
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type='commerce.refund.transition', success=True,
                                  detail=f'refund={refund_id} {old}->{target}'))
        db.flush()
        return refund_view(refund)


def record_manual_evidence(sessions, refund_id, actor_id, key, reference, transfer_at):
    """Record an unverified reference hash; never infer bank settlement."""
    ref_hash = hashlib.sha256(reference.encode('utf-8')).hexdigest()
    digest = hashlib.sha256(json.dumps({'reference_hash':ref_hash, 'transfer_at':ensure_utc(transfer_at).isoformat()}, sort_keys=True).encode()).hexdigest()
    if ensure_utc(transfer_at) > utc_now():
        raise AppException(422, 'INVALID_TRANSFER_TIME', 'Transfer time must not be in the future')
    with sessions.begin() as db:
        payment_id = db.scalar(select(PaymentRefundRecord.payment_id).where(PaymentRefundRecord.id == refund_id))
        if not payment_id:
            raise AppException(404, 'REFUND_NOT_FOUND', 'Refund request not found')
        order_id = db.scalar(select(PaymentRecord.order_id).where(PaymentRecord.id == payment_id))
        db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        refund = db.scalar(select(PaymentRefundRecord).where(PaymentRefundRecord.id == refund_id).with_for_update())
        existing = db.scalar(select(RefundEvidenceRecord).where(RefundEvidenceRecord.refund_id == refund_id))
        if existing:
            if existing.operation_key != key or existing.request_hash != digest:
                raise AppException(409, 'EVIDENCE_ALREADY_RECORDED', 'Evidence is already recorded')
            return {'refund':refund_view(refund), 'evidence_status':'manual_recorded_unverified'}
        if payment.payment_method != 'cod' or refund.status != 'processing':
            raise AppException(409, 'INVALID_REFUND_TRANSITION', 'A processing COD refund is required')
        approval = db.scalar(select(RefundWorkflowEventRecord).where(RefundWorkflowEventRecord.refund_id == refund_id,
                                                                      RefundWorkflowEventRecord.new_status == 'approved'))
        if not approval:
            raise AppException(403, 'INDEPENDENT_ACTOR_REQUIRED', 'Refund must be approved before recording evidence')
        if approval.actor_id == actor_id:
            active_admins = int(
                db.scalar(
                    select(func.count(UserRecord.id)).where(
                        UserRecord.role == 'admin',
                        UserRecord.is_active.is_(True),
                    )
                )
                or 0
            )
            if active_admins > 1:
                raise AppException(403, 'INDEPENDENT_ACTOR_REQUIRED', 'A different actor from the approver must record evidence')
        if db.scalar(select(RefundEvidenceRecord.id).where(RefundEvidenceRecord.reference_hash == ref_hash)):
            raise AppException(409, 'EVIDENCE_REFERENCE_USED', 'Reference already recorded')
        db.add(RefundEvidenceRecord(id=str(uuid4()), refund_id=refund_id, recorded_by=actor_id,
            reference_hash=ref_hash, transfer_recorded_at=ensure_utc(transfer_at), operation_key=key, request_hash=digest))
        refund.status, refund.updated_at = 'requires_reconciliation', utc_now()
        db.add(RefundWorkflowEventRecord(id=str(uuid4()), refund_id=refund_id, actor_id=actor_id,
            operation_key='evidence:'+hashlib.sha256(key.encode()).hexdigest(), request_hash=digest, old_status='processing',
            new_status='requires_reconciliation', note='Manual reference recorded; not independently verified'))
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type='commerce.refund.evidence_recorded', success=True,
                                  detail=f'refund={refund_id} unverified'))
        try:
            db.flush()
        except IntegrityError as exc:
            if getattr(exc.orig, 'sqlstate', None) == '23505' or 'UNIQUE constraint failed' in str(exc.orig):
                raise AppException(409, 'EVIDENCE_CONFLICT', 'Evidence conflicts with an existing record') from exc
            raise
        return {'refund':refund_view(refund), 'evidence_status':'manual_recorded_unverified'}
