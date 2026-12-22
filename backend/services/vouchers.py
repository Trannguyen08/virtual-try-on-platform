"""Transactional voucher quoting with product-scope, new-user-only, and n+1 stacking rules.

VND values are integers and never client-priced.
Stacking rule (n + 1):
- Up to `n` product-specific vouchers (at most 1 product voucher per eligible product in the cart),
  each discounting ONLY its matching product(s)' subtotal.
- Plus up to 1 order-wide voucher applied to the remaining order subtotal.
"""
from sqlalchemy import func, select

from backend.core.errors import AppException
from backend.core.security import ensure_utc, utc_now
from backend.db.models import OrderRecord, VoucherRecord, VoucherRedemptionRecord


def is_new_buyer(db, user_id: str) -> bool:
    """Return True iff the user has zero non-cancelled orders."""
    order_count = int(
        db.scalar(
            select(func.count(OrderRecord.id)).where(
                OrderRecord.user_id == user_id,
                OrderRecord.order_status != "cancelled",
            )
        )
        or 0
    )
    return order_count == 0


def _load_and_validate_voucher(db, code: str, user_id: str, *, new_buyer: bool, lock: bool) -> VoucherRecord:
    stmt = select(VoucherRecord).where(VoucherRecord.code == code)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    voucher = db.scalar(stmt)
    now = utc_now()
    if (
        voucher is None
        or not voucher.is_active
        or ensure_utc(voucher.starts_at) > now
        or ensure_utc(voucher.ends_at) <= now
        or voucher.usage_count >= voucher.usage_limit
    ):
        raise AppException(409, "VOUCHER_UNAVAILABLE", f"Mã giảm giá {code} không còn hiệu lực.")
    if voucher.new_user_only and not new_buyer:
        raise AppException(409, "VOUCHER_NEW_USER_ONLY", f"Mã giảm giá {code} chỉ dành cho khách hàng mới chưa từng đặt hàng.")
    if db.scalar(
        select(VoucherRedemptionRecord.id).where(
            VoucherRedemptionRecord.voucher_id == voucher.id,
            VoucherRedemptionRecord.user_id == user_id,
        )
    ):
        raise AppException(409, "VOUCHER_ALREADY_USED", f"Bạn đã sử dụng mã {code}.")
    return voucher


def _compute_discount(voucher: VoucherRecord, base_amount: int) -> int:
    amount = voucher.value if voucher.kind == "fixed" else base_amount * voucher.value // 100
    cap = voucher.maximum_discount if voucher.maximum_discount is not None else base_amount
    return min(amount, base_amount, cap)


def _voucher_entry(voucher: VoucherRecord, discount: int, matched_product_ids: list[str] | None = None) -> dict:
    applicable = list(voucher.applicable_product_ids or [])
    return {
        "voucher_id": voucher.id,
        "code": voucher.code,
        "kind": voucher.kind,
        "scope": "product" if applicable else "order",
        "value": str(voucher.value),
        "minimum_subtotal": str(voucher.minimum_subtotal),
        "maximum_discount": str(voucher.maximum_discount) if voucher.maximum_discount is not None else None,
        "starts_at": ensure_utc(voucher.starts_at).isoformat(),
        "ends_at": ensure_utc(voucher.ends_at).isoformat(),
        "new_user_only": bool(voucher.new_user_only),
        "applicable_product_ids": applicable,
        "matched_product_ids": matched_product_ids or [],
        "discount_amount": str(discount),
    }


def quote_voucher(db, code: str | None, user_id: str, subtotal: int, *, lock: bool = False):
    """Backward-compatible single order-wide voucher quote."""
    if not code:
        return None, None
    new_buyer = is_new_buyer(db, user_id)
    voucher = _load_and_validate_voucher(db, code, user_id, new_buyer=new_buyer, lock=lock)
    if subtotal < voucher.minimum_subtotal:
        raise AppException(409, "VOUCHER_MINIMUM", "Đơn hàng chưa đạt giá trị tối thiểu.")
    amount = _compute_discount(voucher, subtotal)
    return voucher, _voucher_entry(voucher, amount)


def quote_vouchers(
    db,
    order_voucher_code: str | None,
    product_voucher_codes: list[str] | None,
    user_id: str,
    rows: list,
    subtotal: int,
    *,
    lock: bool = False,
) -> tuple[list[tuple[VoucherRecord, int]], dict | None]:
    """Quote up to `n` product-scoped vouchers (max 1 per product) + 1 order-wide voucher."""
    norm_order_code = (order_voucher_code or "").strip().upper() or None
    norm_product_codes: list[str] = []
    seen_codes: set[str] = set()
    for raw in product_voucher_codes or []:
        c = (raw or "").strip().upper()
        if c and c not in seen_codes:
            seen_codes.add(c)
            norm_product_codes.append(c)

    if not norm_order_code and not norm_product_codes:
        return [], None

    new_buyer = is_new_buyer(db, user_id)
    cart_product_subtotals: dict[str, int] = {}
    for item, _, product, unit in rows:
        cart_product_subtotals[product.id] = cart_product_subtotals.get(product.id, 0) + item.quantity * unit

    applied_records: list[tuple[VoucherRecord, int]] = []
    applied_entries: list[dict] = []
    claimed_product_ids: set[str] = set()
    total_product_discount = 0

    # If caller passed a product-scoped code in `voucher_code` without `product_voucher_codes`,
    # route it seamlessly into product vouchers for backward compatibility.
    order_voucher: VoucherRecord | None = None
    if norm_order_code:
        if norm_order_code in seen_codes:
            raise AppException(409, "VOUCHER_DUPLICATE", f"Mã giảm giá {norm_order_code} bị trùng lặp.")
        candidate = _load_and_validate_voucher(db, norm_order_code, user_id, new_buyer=new_buyer, lock=lock)
        if candidate.applicable_product_ids:
            if norm_product_codes:
                raise AppException(
                    409,
                    "VOUCHER_SCOPE_MISMATCH",
                    f"Mã {norm_order_code} là mã theo sản phẩm, không thể dùng ở ô mã toàn đơn khi đã chọn mã sản phẩm.",
                )
            norm_product_codes.append(norm_order_code)
            seen_codes.add(norm_order_code)
            preloaded_map = {norm_order_code: candidate}
        else:
            order_voucher = candidate
            preloaded_map = {}
    else:
        preloaded_map = {}

    # 1. Apply product-specific vouchers (max 1 voucher per product, discounting ONLY eligible products)
    for code in norm_product_codes:
        voucher = preloaded_map.get(code) or _load_and_validate_voucher(db, code, user_id, new_buyer=new_buyer, lock=lock)
        applicable = list(voucher.applicable_product_ids or [])
        if not applicable:
            raise AppException(
                409,
                "VOUCHER_SCOPE_MISMATCH",
                f"Mã {code} là mã toàn đơn hàng, chỉ được áp dụng tối đa 1 mã toàn đơn.",
            )
        matched = sorted(pid for pid in set(applicable) if pid in cart_product_subtotals)
        if not matched:
            raise AppException(
                409,
                "VOUCHER_PRODUCT_MISMATCH",
                f"Mã {code} không áp dụng cho sản phẩm nào trong đơn hàng đã chọn.",
            )
        overlap = claimed_product_ids.intersection(matched)
        if overlap:
            raise AppException(
                409,
                "VOUCHER_PRODUCT_CONFLICT",
                "Mỗi sản phẩm chỉ được áp dụng tối đa 1 mã giảm giá riêng.",
            )
        eligible_subtotal = sum(cart_product_subtotals[pid] for pid in matched)
        if eligible_subtotal < voucher.minimum_subtotal:
            raise AppException(
                409,
                "VOUCHER_MINIMUM",
                f"Sản phẩm áp dụng mã {code} chưa đạt giá trị tối thiểu.",
            )
        discount = _compute_discount(voucher, eligible_subtotal)
        claimed_product_ids.update(matched)
        total_product_discount += discount
        applied_records.append((voucher, discount))
        applied_entries.append(_voucher_entry(voucher, discount, matched_product_ids=matched))

    # 2. Apply at most 1 order-wide voucher on remaining subtotal
    order_discount = 0
    if order_voucher is not None:
        if subtotal < order_voucher.minimum_subtotal:
            raise AppException(409, "VOUCHER_MINIMUM", "Đơn hàng chưa đạt giá trị tối thiểu.")
        remaining = max(0, subtotal - total_product_discount)
        order_discount = _compute_discount(order_voucher, remaining)
        applied_records.append((order_voucher, order_discount))
        applied_entries.append(_voucher_entry(order_voucher, order_discount))

    total_discount = min(subtotal, total_product_discount + order_discount)
    primary = applied_entries[-1]
    snapshot = {
        **primary,
        "discount_amount": str(total_discount),
        "applied_vouchers": applied_entries,
    }
    return applied_records, snapshot
