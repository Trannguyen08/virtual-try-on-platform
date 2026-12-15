"""Transactional voucher quoting; VND values are integers and never client-priced."""
from sqlalchemy import select

from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import VoucherRecord, VoucherRedemptionRecord


def quote_voucher(db, code: str | None, user_id: str, subtotal: int, *, lock: bool = False):
    if not code:
        return None, None
    stmt = select(VoucherRecord).where(VoucherRecord.code == code)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    voucher = db.scalar(stmt)
    now = utc_now()
    if (voucher is None or not voucher.is_active or ensure_utc(voucher.starts_at) > now or
            ensure_utc(voucher.ends_at) <= now or voucher.usage_count >= voucher.usage_limit):
        raise AppException(409, "VOUCHER_UNAVAILABLE", "Mã giảm giá không còn hiệu lực.")
    if subtotal < voucher.minimum_subtotal:
        raise AppException(409, "VOUCHER_MINIMUM", "Đơn hàng chưa đạt giá trị tối thiểu.")
    if db.scalar(select(VoucherRedemptionRecord.id).where(
            VoucherRedemptionRecord.voucher_id == voucher.id, VoucherRedemptionRecord.user_id == user_id)):
        raise AppException(409, "VOUCHER_ALREADY_USED", "Bạn đã sử dụng mã này.")
    amount = voucher.value if voucher.kind == "fixed" else subtotal * voucher.value // 100
    amount = min(amount, subtotal, voucher.maximum_discount if voucher.maximum_discount is not None else subtotal)
    snapshot = {"voucher_id": voucher.id, "code": voucher.code, "kind": voucher.kind,
                "value": str(voucher.value), "minimum_subtotal": str(voucher.minimum_subtotal),
                "maximum_discount": str(voucher.maximum_discount) if voucher.maximum_discount is not None else None,
                "starts_at": ensure_utc(voucher.starts_at).isoformat(), "ends_at": ensure_utc(voucher.ends_at).isoformat(),
                "discount_amount": str(amount)}
    return voucher, snapshot
