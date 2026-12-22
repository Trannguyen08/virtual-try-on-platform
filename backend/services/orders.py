"""Order creation and transitions; transaction and inventory have one owner."""
import hashlib
import json
from uuid import uuid4
from sqlalchemy import delete, func, select
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY, money_string
from backend.db.models import (OrderRecord, OrderItemRecord, OrderHistoryRecord, CartRecord, CartItemRecord,
    ProductVariantRecord, ProductRecord, ProductReviewRecord, UserAddressRecord, InventoryMovementRecord, AuthAuditLogRecord, PaymentRecord, PaymentEventRecord, utc_now)
from backend.services.shopping import lock_user, price
from backend.services.vouchers import quote_vouchers
from backend.db.models import VoucherRedemptionRecord, ShipmentRecord

TRANSITIONS = {"pending": {"confirmed", "cancelled"}, "confirmed": {"packing", "cancelled"},
               "packing": {"shipping", "cancelled"}, "shipping": {"delivered", "cancelled"}}


def fail(code, message, status=409):
    raise AppException(status, code, message)


def cart_snapshot(db, user_id, address_id, shipping_fee, promotion=None, selected_item_ids=None):
    """Fingerprint server-owned cart and delivery snapshot while the user row is locked."""
    cart = db.scalar(select(CartRecord).where(CartRecord.user_id == user_id, CartRecord.status == 'active'))
    if cart is None:
        fail('CART_CHANGED', 'Cart has changed; review checkout again')
    address = db.scalar(select(UserAddressRecord).where(UserAddressRecord.id == address_id, UserAddressRecord.user_id == user_id))
    if not address:
        fail('ADDRESS_NOT_FOUND', 'Address not found', 404)
    item_stmt = select(CartItemRecord).where(CartItemRecord.cart_id == cart.id)
    if selected_item_ids is not None:
        item_stmt = item_stmt.where(CartItemRecord.id.in_(selected_item_ids))
    items = list(db.scalars(item_stmt.order_by(CartItemRecord.variant_id, CartItemRecord.id)))
    variants = list(db.execute(select(ProductVariantRecord, ProductRecord)
        .join(ProductRecord, ProductRecord.id == ProductVariantRecord.product_id)
        .where(ProductVariantRecord.id.in_([item.variant_id for item in items]))
        .order_by(ProductVariantRecord.id)))
    data = {'user': user_id, 'cart': cart.id, 'updated': cart.updated_at.isoformat(), 'fee': str(shipping_fee),
            'address': [address.id, address.recipient_name, address.phone, address.province, address.district, address.ward, address.address_detail],
            'items': [[item.id, item.variant_id, item.quantity, item.added_unit_price, item.observed_stock_quantity] for item in items],
            'variants': [[variant.id, variant.sku, variant.size, variant.color,
                          variant.is_active, product.id, product.name, product.is_active, price(variant, product)]
                         for variant, product in variants]}
    if promotion is not None:
        data['promotion'] = promotion
    return hashlib.sha256(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')).hexdigest()


def order_view(db, order):
    items = list(db.scalars(select(OrderItemRecord).where(OrderItemRecord.order_id == order.id).order_by(OrderItemRecord.id)))
    histories = list(db.scalars(select(OrderHistoryRecord).where(OrderHistoryRecord.order_id == order.id).order_by(OrderHistoryRecord.created_at, OrderHistoryRecord.id)))
    monetary = {"subtotal", "shipping_fee", "discount_amount", "total_amount", "unit_price"}
    def fields(row, keys):
        return {key: money_string(getattr(row, key)) if key in monetary else getattr(row, key) for key in keys}
    payment = db.scalar(select(PaymentRecord).where(PaymentRecord.order_id == order.id).order_by(PaymentRecord.created_at.desc(), PaymentRecord.id.desc()).limit(1))
    variant_ids = [item.variant_id for item in items]
    variant_product_map = {}
    if variant_ids:
        for vid, pid, pimg in db.execute(
            select(ProductVariantRecord.id, ProductVariantRecord.product_id, ProductRecord.image_url)
            .join(ProductRecord, ProductRecord.id == ProductVariantRecord.product_id)
            .where(ProductVariantRecord.id.in_(variant_ids))
        ):
            variant_product_map[vid] = (pid, pimg)
    reviewed_product_ids = list(
        db.scalars(select(ProductReviewRecord.product_id).where(ProductReviewRecord.order_id == order.id, ProductReviewRecord.user_id == order.user_id))
    )
    return fields(order, ("id", "order_number", "order_status", "payment_status", "payment_method", "subtotal", "shipping_fee", "discount_amount", "total_amount", "shipping_address_snapshot", "customer_note", "created_at", "updated_at")) | {
        "promotion_snapshot": order.promotion_snapshot,
        "payment_id": payment.id if payment else None,
        "reviewed_product_ids": reviewed_product_ids,
        "items": [
            fields(item, ("id", "variant_id", "product_name_snapshot", "sku_snapshot", "size_snapshot", "color_snapshot", "unit_price", "quantity", "subtotal"))
            | {
                "product_id": variant_product_map.get(item.variant_id, (None, None))[0],
                "product_image": variant_product_map.get(item.variant_id, (None, None))[1],
            }
            for item in items
        ],
        "history": [{key: getattr(item, key) for key in ("old_status", "new_status", "changed_by", "note", "created_at")} for item in histories]}


def build_checkout(db, user_id, payload, shipping_fee, lock=False):
    address = db.scalar(select(UserAddressRecord).where(UserAddressRecord.id == payload.address_id, UserAddressRecord.user_id == user_id))
    if not address:
        fail("ADDRESS_NOT_FOUND", "Address not found", 404)
    cart = db.scalar(select(CartRecord).where(CartRecord.user_id == user_id, CartRecord.status == "active"))
    selected_ids = getattr(payload, "selected_item_ids", None)
    if cart:
        item_stmt = select(CartItemRecord).where(CartItemRecord.cart_id == cart.id)
        if selected_ids is not None:
            item_stmt = item_stmt.where(CartItemRecord.id.in_(selected_ids))
        items = list(db.scalars(item_stmt.order_by(CartItemRecord.variant_id)))
    else:
        items = []
    if not items:
        fail("CART_EMPTY", "Vui lòng chọn ít nhất một sản phẩm trong giỏ hàng")
    result, warnings = [], []
    variants = {}
    products = {}
    for item in items:
        stmt = select(ProductVariantRecord).where(ProductVariantRecord.id == item.variant_id)
        variant = db.scalar(stmt.with_for_update().execution_options(populate_existing=True) if lock else stmt)
        if variant:
            variants[item.variant_id] = variant
    for product_id in sorted({variant.product_id for variant in variants.values()}):
        stmt = select(ProductRecord).where(ProductRecord.id == product_id)
        products[product_id] = db.scalar(stmt.with_for_update().execution_options(populate_existing=True) if lock else stmt)
    for item in items:
        variant = variants.get(item.variant_id)
        product = products.get(variant.product_id) if variant else None
        if not variant or not product or not variant.is_active or not product.is_active or not variant.sku:
            fail("VARIANT_UNAVAILABLE", "Cart contains an unavailable variant")
        if item.quantity > variant.stock_quantity:
            fail("INSUFFICIENT_STOCK", "Cart contains insufficient stock")
        unit = price(variant, product)
        if unit < 0:
            fail("INVALID_PRICE", "Cart contains an invalid price")
        if unit != item.added_unit_price:
            warnings.append({"variant_id": variant.id, "code": "PRICE_CHANGED"})
        if variant.stock_quantity != item.observed_stock_quantity:
            warnings.append({"variant_id": variant.id, "code": "STOCK_CHANGED"})
        result.append((item, variant, product, unit))
    subtotal = sum(item.quantity * unit for item, _, _, unit in result)
    if subtotal + shipping_fee > MAX_MONEY:
        fail("AMOUNT_TOO_LARGE", "Order amount exceeds supported limit")
    address_data = {k: getattr(address, k) for k in ("recipient_name", "phone", "province", "district", "ward", "address_detail")}
    return cart, result, address_data, subtotal, warnings


def preview(sessions, uid, payload, fee):
    with sessions.begin() as db:
        lock_user(db, uid)
        cart, rows, address, subtotal, warnings = build_checkout(db, uid, payload, fee)
        product_codes = getattr(payload, "product_voucher_codes", None)
        _, promotion = quote_vouchers(db, payload.voucher_code, product_codes, uid, rows, subtotal)
        discount = int(promotion['discount_amount']) if promotion else 0
        return {"items": [{"product_id": p.id, "product_name": p.name, "product_image": p.image_url, "sku": v.sku, "size": v.size, "color": v.color,
            "quantity": i.quantity, "unit_price": money_string(unit), "subtotal": money_string(i.quantity * unit)} for i, v, p, unit in rows],
            "shipping_address": address, "subtotal": money_string(subtotal), "shipping_fee": money_string(fee), "discount_amount": money_string(discount),
            "total_amount": money_string(subtotal + fee - discount), "warnings": warnings, "checkout_valid": True,
            "promotion_snapshot": promotion,
            "cart_snapshot": cart_snapshot(db, uid, payload.address_id, fee, promotion, getattr(payload, "selected_item_ids", None))}


def create_order(sessions, uid, payload, key, fee):
    data = payload.model_dump()
    if data.get('cart_snapshot') is None:
        data.pop('cart_snapshot', None)  # Preserve idempotency of orders created before this contract.
    if data.get('voucher_code') is None:
        data.pop('voucher_code', None)  # Preserve hashes for all orders before voucher support.
    if not data.get('product_voucher_codes'):
        data.pop('product_voucher_codes', None)
    if data.get('selected_item_ids') is None:
        data.pop('selected_item_ids', None)
    if data.get('payment_method') == 'cod':
        data.pop('payment_method', None)
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    selected_ids = getattr(payload, "selected_item_ids", None)
    product_codes = getattr(payload, "product_voucher_codes", None)
    pay_method = getattr(payload, "payment_method", "cod") or "cod"
    with sessions.begin() as db:
        lock_user(db, uid)
        existing = db.scalar(select(OrderRecord).where(OrderRecord.user_id == uid, OrderRecord.idempotency_key == key))
        if existing:
            if existing.request_hash != digest:
                fail("IDEMPOTENCY_CONFLICT", "Idempotency key used with a different request")
            return order_view(db, existing)
        if not payload.cart_snapshot:
            fail('CART_SNAPSHOT_REQUIRED', 'Review checkout before placing an order', 422)
        promotion = None
        if payload.voucher_code or product_codes:
            _, rows_before, _, subtotal_before, _ = build_checkout(db, uid, payload, fee)
            _, promotion = quote_vouchers(db, payload.voucher_code, product_codes, uid, rows_before, subtotal_before)
        if cart_snapshot(db, uid, payload.address_id, fee, promotion, selected_ids) != payload.cart_snapshot:
            fail('CART_CHANGED', 'Cart or delivery details changed; review checkout again')
        cart, rows, address, subtotal, warnings = build_checkout(db, uid, payload, fee, lock=True)
        applied_vouchers, promotion = quote_vouchers(db, payload.voucher_code, product_codes, uid, rows, subtotal, lock=True)
        if cart_snapshot(db, uid, payload.address_id, fee, promotion, selected_ids) != payload.cart_snapshot:
            fail('CART_CHANGED', 'Cart or product details changed; review checkout again')
        if any(w["code"] == "PRICE_CHANGED" for w in warnings):
            fail("PRICE_CHANGED", "Cart price changed; review and update the cart before ordering")
        identifier = str(uuid4())
        discount = int(promotion['discount_amount']) if promotion else 0
        order = OrderRecord(id=identifier, order_number="ORD-" + uuid4().hex.upper(), user_id=uid,
            idempotency_key=key, request_hash=digest, subtotal=subtotal, shipping_fee=fee, discount_amount=discount,
            total_amount=subtotal + fee - discount, order_status="pending", payment_status="unpaid", payment_method=pay_method,
            promotion_snapshot=promotion, shipping_address_snapshot=address, customer_note=payload.customer_note)
        db.add(order)
        db.flush()
        for voucher, v_discount in applied_vouchers:
            voucher.usage_count += 1
            db.add(VoucherRedemptionRecord(id=str(uuid4()), voucher_id=voucher.id, user_id=uid,
                                          order_id=identifier, discount_amount=v_discount))
        if pay_method == "cod":
            db.add(PaymentRecord(id=str(uuid4()), order_id=identifier, payment_method="cod", amount=order.total_amount, currency="VND", status="unpaid"))
        for item, variant, product, unit in rows:
            variant.stock_quantity -= item.quantity
            variant.updated_at = utc_now()
            db.add(OrderItemRecord(id=str(uuid4()), order_id=identifier, variant_id=variant.id,
                product_name_snapshot=product.name, sku_snapshot=variant.sku, size_snapshot=variant.size,
                color_snapshot=variant.color, unit_price=unit, quantity=item.quantity, subtotal=unit * item.quantity))
            db.add(InventoryMovementRecord(id=str(uuid4()), variant_id=variant.id, quantity=-item.quantity,
                balance_after=variant.stock_quantity, reason=f"order:{identifier}:decrement", created_by=uid))
        db.add(OrderHistoryRecord(id=str(uuid4()), order_id=identifier, old_status=None, new_status="pending", changed_by=uid))
        ordered_cart_item_ids = [item.id for item, _, _, _ in rows]
        if selected_ids is not None:
            db.execute(delete(CartItemRecord).where(CartItemRecord.cart_id == cart.id, CartItemRecord.id.in_(ordered_cart_item_ids)))
        else:
            db.execute(delete(CartItemRecord).where(CartItemRecord.cart_id == cart.id))
        db.flush()
        return order_view(db, order)


def transition(sessions, uid, identifier, target, note, admin=False):
    with sessions.begin() as db:
        return transition_in_transaction(db, uid, identifier, target, note, admin)


def transition_in_transaction(db, uid, identifier, target, note, admin=False):
    statement = select(OrderRecord).where(OrderRecord.id == identifier)
    if not admin:
        statement = statement.where(OrderRecord.user_id == uid)
    order = db.scalar(statement.with_for_update())
    if not order:
        fail("ORDER_NOT_FOUND", "Order not found", 404)
    old = order.order_status
    if target not in TRANSITIONS.get(old, set()) or (not admin and (target != "cancelled" or old not in ("pending", "confirmed", "packing"))):
        fail("INVALID_ORDER_TRANSITION", "Order transition is not permitted")
    shipment = db.scalar(select(ShipmentRecord).where(ShipmentRecord.order_id == identifier).with_for_update())
    if target == "shipping" and shipment and shipment.status in ("voided", "returning", "returned"):
        fail("SHIPMENT_NOT_DISPATCHABLE", "Shipment has been voided or is being returned")
    # Also recover rows that the previous version allowed into shipping after void.
    if old == "shipping" and target == "cancelled" and (not shipment or shipment.status not in ("returned", "voided")):
        fail("SHIPMENT_NOT_RETURNED", "A shipped order can only be cancelled after return")
    if shipment and target == "cancelled" and shipment.status not in ("returned", "voided"):
        fail("SHIPMENT_ACTIVE", "Shipment must be returned or voided before cancelling the order")
    if shipment and target == "delivered" and shipment.status != "delivered":
        fail("SHIPMENT_NOT_DELIVERED", "Shipment has not been marked delivered")
    if target == "cancelled":
        if order.payment_status == "paid":
            fail("PAYMENT_ALREADY_PAID", "Paid orders cannot be cancelled without an adjustment workflow")
        if order.payment_method == "online":
            history = list(db.scalars(select(PaymentRecord).where(PaymentRecord.order_id == order.id).with_for_update()))
            non_payos = [p for p in history if p.provider != "payos"]
            if any(p.status != "failed" or not p.provider_transaction_id for p in non_payos):
                fail("PAYMENT_RECONCILIATION_REQUIRED", "Online payment must be reconciled before cancellation")
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.order_id == order.id, PaymentRecord.status.in_(["unpaid", "created", "pending", "requires_reconciliation"])).with_for_update())
        if payment:
            if payment.payment_method == "online" and payment.provider != "payos" and payment.status in ("created", "pending", "requires_reconciliation"):
                fail("PAYMENT_RECONCILIATION_REQUIRED", "Online payment must be reconciled before cancellation")
            previous_payment_status = payment.status
            payment.status = "cancelled"
            payment.updated_at = utc_now()
            db.add(PaymentEventRecord(id=str(uuid4()), payment_id=payment.id, actor_id=uid, old_status=previous_payment_status, new_status="cancelled", reason="Order cancelled"))
        order.payment_status = "unpaid"
        items = list(db.scalars(select(OrderItemRecord).where(OrderItemRecord.order_id == order.id).order_by(OrderItemRecord.variant_id)))
        for item in items:
            variant = db.scalar(select(ProductVariantRecord).where(ProductVariantRecord.id == item.variant_id).with_for_update())
            if variant.stock_quantity + item.quantity > 2_000_000_000:
                fail("INVENTORY_CONFLICT", "Cannot restore inventory")
            variant.stock_quantity += item.quantity
            variant.updated_at = utc_now()
            db.add(InventoryMovementRecord(id=str(uuid4()), variant_id=variant.id, quantity=item.quantity,
                balance_after=variant.stock_quantity, reason=f"order:{identifier}:restore", created_by=uid))
    order.order_status = target
    order.updated_at = utc_now()
    db.add(OrderHistoryRecord(id=str(uuid4()), order_id=identifier, old_status=old, new_status=target, changed_by=uid, note=note))
    if admin:
        db.add(AuthAuditLogRecord(user_id=uid, event_type="commerce.order.transition", success=True,
            detail=f"order={identifier} {old}->{target}"))
    db.flush()
    return order_view(db, order)


def confirm_cod(sessions, actor_id, payment_id, reason):
    with sessions.begin() as db:
        # All operations lock order before payment, matching cancellation.
        order_id = db.scalar(select(PaymentRecord.order_id).where(PaymentRecord.id == payment_id))
        if order_id is None:
            fail("PAYMENT_NOT_FOUND", "Payment not found", 404)
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.id == payment_id).with_for_update())
        if not order or not payment:
            fail("PAYMENT_NOT_FOUND", "Payment not found", 404)
        if order.payment_method != "cod" or payment.payment_method != "cod":
            fail("INVALID_PAYMENT_METHOD", "Payment is not COD")
        if order.order_status != "delivered" or order.payment_status != "unpaid" or payment.status != "unpaid":
            fail("INVALID_PAYMENT_STATE", "COD collection requires an unpaid delivered order")
        if payment.amount != order.total_amount or payment.currency != "VND":
            fail("PAYMENT_AMOUNT_MISMATCH", "Payment does not match order")
        payment.status = "paid"
        payment.updated_at = utc_now()
        order.payment_status = "paid"
        order.updated_at = utc_now()
        db.add(PaymentEventRecord(id=str(uuid4()), payment_id=payment.id, actor_id=actor_id, old_status="unpaid", new_status="paid", reason=reason))
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type="commerce.payment.cod_confirm", success=True, detail=f"payment={payment.id} unpaid->paid; reason={reason}"[:255]))
        db.flush()
        return order_view(db, order)
