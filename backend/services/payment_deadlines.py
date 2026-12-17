"""Conservative PostgreSQL deadline worker; never assumes a provider result."""
import argparse
import logging
import time
from uuid import uuid4
from sqlalchemy import and_, exists, or_, select, text
from backend.core.config import Settings
from backend.db.models import OrderRecord, PaymentRecord, PaymentEventRecord, utc_now
from backend.db.session import make_engine
from sqlalchemy.orm import sessionmaker
from backend.services.orders import transition_in_transaction

log = logging.getLogger('payment_deadlines')


def process_batch(sessions, batch_size=50):
    if not 1 <= batch_size <= 500:
        raise ValueError('batch_size must be between 1 and 500')
    now = utc_now()
    stats = {'scanned': 0, 'needs_reconciliation': 0, 'cancelled': 0, 'blocked': 0}
    due_attempt = exists(select(PaymentRecord.id).where(PaymentRecord.order_id == OrderRecord.id,
        PaymentRecord.payment_method == 'online', PaymentRecord.status.in_(['created', 'pending']),
        PaymentRecord.expires_at.is_not(None), PaymentRecord.expires_at <= now))
    unknown_result = exists(select(PaymentRecord.id).where(PaymentRecord.order_id == OrderRecord.id,
        or_(PaymentRecord.status != 'failed', PaymentRecord.provider_transaction_id.is_(None))))
    releasable_deadline = and_(OrderRecord.payment_deadline <= now, ~unknown_result)
    with sessions.begin() as db:
        if db.get_bind().dialect.name != 'postgresql':
            raise RuntimeError('Deadline worker requires PostgreSQL row locks')
        db.execute(text("SET LOCAL lock_timeout = '3s'"))
        db.execute(text("SET LOCAL statement_timeout = '15s'"))
        candidates = list(db.scalars(select(OrderRecord).where(OrderRecord.payment_method == 'online',
            OrderRecord.order_status == 'pending', OrderRecord.payment_status != 'paid',
            or_(due_attempt, releasable_deadline))
            .order_by(OrderRecord.id).limit(batch_size).with_for_update(skip_locked=True)))
        for order in candidates:
            stats['scanned'] += 1
            payments = list(db.scalars(select(PaymentRecord).where(PaymentRecord.order_id == order.id)
                                       .order_by(PaymentRecord.id).with_for_update()))
            for payment in payments:
                if payment.status in ('created', 'pending') and payment.expires_at:
                    from backend.core.security import ensure_utc
                    if ensure_utc(payment.expires_at) <= now:
                        old = payment.status
                        # Dispatch is not durably recorded yet: treat both states as uncertain.
                        payment.status = 'requires_reconciliation'
                        payment.updated_at = now
                        db.add(PaymentEventRecord(id=str(uuid4()), payment_id=payment.id, actor_id=None,
                            old_status=old, new_status='requires_reconciliation', reason='Attempt deadline: provider result unknown'))
                        stats['needs_reconciliation'] += 1
            if not order.payment_deadline:
                continue
            from backend.core.security import ensure_utc
            if ensure_utc(order.payment_deadline) > now:
                continue
            # Only no attempts, or verified definitive failures, permit stock release.
            unsafe = any(p.status != 'failed' or not p.provider_transaction_id for p in payments)
            if unsafe:
                stats['blocked'] += 1
                continue
            transition_in_transaction(db, None, order.id, 'cancelled', 'Payment deadline expired', admin=True)
            stats['cancelled'] += 1
    return stats


def main():
    parser = argparse.ArgumentParser(description='Process payment deadlines with PostgreSQL SKIP LOCKED')
    parser.add_argument('--batch-size', type=int, default=50)
    parser.add_argument('--interval-seconds', type=int, default=60)
    parser.add_argument('--max-failures', type=int, default=5)
    parser.add_argument('--once', action='store_true')
    args = parser.parse_args()
    if not 1 <= args.interval_seconds <= 86400:
        parser.error('interval must be between 1 and 86400 seconds')
    if not 1 <= args.max_failures <= 100:
        parser.error('max-failures must be between 1 and 100')
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    engine = make_engine(Settings().database_url)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    failures = 0
    try:
        while True:
            correlation_id = uuid4().hex
            try:
                stats = process_batch(sessions, args.batch_size)
                log.info('batch=%s scanned=%d reconciliation=%d cancelled=%d blocked=%d',
                         correlation_id, stats['scanned'], stats['needs_reconciliation'], stats['cancelled'], stats['blocked'])
                failures = 0
            except Exception:
                # Do not log exception text: connection errors may contain credentials.
                log.error('batch=%s failed; will retry', correlation_id)
                failures += 1
                if args.once or failures >= args.max_failures:
                    raise SystemExit(1)
            if args.once:
                break
            time.sleep(args.interval_seconds)
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
