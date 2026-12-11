"""Transactional cart/address operations, serialized on the authoritative user row.

Cart validation is advisory, not a reservation. Checkout must recheck stock/price.
"""
from uuid import uuid4
from sqlalchemy import select, delete, update
from backend.core.errors import AppException
from backend.core.money import money_string, MAX_MONEY
from backend.db.models import CartRecord, CartItemRecord, UserAddressRecord, UserRecord, ProductVariantRecord, ProductRecord, utc_now


def lock_user(db, user_id):
    # Serialize cart/address operations without blocking FK KEY SHARE checks from
    # order cancellation or inventory movements referencing the same user.
    db.execute(select(UserRecord.id).where(UserRecord.id == user_id).with_for_update(key_share=True)).scalar_one()


def cart_for(db, user_id):
    cart = db.scalar(select(CartRecord).where(CartRecord.user_id == user_id, CartRecord.status == "active"))
    if cart is None:
        cart = CartRecord(id=str(uuid4()), user_id=user_id)
        db.add(cart)
        db.flush()
    return cart


def price(variant, product):
    return product.price if variant.price_override is None else variant.price_override


def snapshot(db, cart):
    rows = db.execute(select(CartItemRecord, ProductVariantRecord, ProductRecord).join(ProductVariantRecord, CartItemRecord.variant_id == ProductVariantRecord.id).join(ProductRecord, ProductVariantRecord.product_id == ProductRecord.id).where(CartItemRecord.cart_id == cart.id).order_by(CartItemRecord.created_at, CartItemRecord.id))
    items = []
    total = 0
    for item, variant, product in rows:
        current = price(variant, product)
        warnings = []
        if current != item.added_unit_price:
            warnings.append("PRICE_CHANGED")
        if variant.stock_quantity != item.observed_stock_quantity:
            warnings.append("STOCK_CHANGED")
        if not product.is_active or not variant.is_active:
            warnings.append("INACTIVE")
        if item.quantity > variant.stock_quantity:
            warnings.append("INSUFFICIENT_STOCK")
        subtotal = current * item.quantity
        total += subtotal
        if subtotal > MAX_MONEY or total > MAX_MONEY:
            raise AppException(409, 'AMOUNT_TOO_LARGE', 'Cart amount exceeds supported limit')
        items.append(dict(id=item.id, product_id=product.id, variant_id=variant.id, sku=variant.sku,
            product_name=product.name, size=variant.size, color=variant.color, image=product.image_url,
            quantity=item.quantity, unit_price=money_string(current), subtotal=money_string(subtotal),
            added_unit_price=money_string(item.added_unit_price), stock_quantity=variant.stock_quantity, warnings=warnings))
    return dict(id=cart.id, items=items, total=money_string(total), currency="VND")


def cart_operation(sessions, user_id, action="get", item_id=None, payload=None):
    with sessions.begin() as db:
        lock_user(db, user_id)
        cart = cart_for(db, user_id)
        if action == "clear":
            db.execute(delete(CartItemRecord).where(CartItemRecord.cart_id == cart.id))
        elif action != "get":
            item = None
            if action in {"patch", "delete"}:
                item = db.scalar(select(CartItemRecord).where(CartItemRecord.id == item_id, CartItemRecord.cart_id == cart.id))
                if item is None:
                    raise AppException(404, "CART_ITEM_NOT_FOUND", "Cart item not found")
            if action == "delete":
                db.delete(item)
            else:
                variant_id = payload.variant_id if action == "add" else item.variant_id
                variant = db.scalar(select(ProductVariantRecord).where(ProductVariantRecord.id == variant_id).with_for_update())
                product = db.scalar(select(ProductRecord).where(ProductRecord.id == variant.product_id).with_for_update()) if variant else None
                if not variant or not product or not variant.is_active or not product.is_active:
                    raise AppException(409, "VARIANT_UNAVAILABLE", "Variant is unavailable")
                if action == "add":
                    item = db.scalar(select(CartItemRecord).where(CartItemRecord.cart_id == cart.id, CartItemRecord.variant_id == variant.id))
                quantity = payload.quantity + (item.quantity if item and action == "add" else 0)
                if quantity > variant.stock_quantity or quantity > 1_000_000:
                    raise AppException(409, "INSUFFICIENT_STOCK", "Requested quantity exceeds stock")
                if item is None:
                    item = CartItemRecord(id=str(uuid4()), cart_id=cart.id, variant_id=variant.id, quantity=quantity, added_unit_price=price(variant, product), observed_stock_quantity=variant.stock_quantity)
                    db.add(item)
                else:
                    item.quantity = quantity
                    if action == "patch":
                        item.added_unit_price = price(variant, product)
                        item.observed_stock_quantity = variant.stock_quantity
                    item.updated_at = utc_now()
        if action != 'get':
            cart.updated_at = utc_now()
        db.flush()
        return snapshot(db, cart)


def address_view(row):
    return {key: getattr(row, key) for key in ("id", "recipient_name", "phone", "province", "district", "ward", "address_detail", "is_default", "created_at", "updated_at")}


def addresses_operation(sessions, user_id, action="list", identifier=None, payload=None):
    with sessions.begin() as db:
        lock_user(db, user_id)
        rows = list(db.scalars(select(UserAddressRecord).where(UserAddressRecord.user_id == user_id).order_by(UserAddressRecord.created_at, UserAddressRecord.id)))
        if action == "list":
            return [address_view(row) for row in rows]
        row = next((row for row in rows if row.id == identifier), None)
        if action != "create" and row is None:
            raise AppException(404, "ADDRESS_NOT_FOUND", "Address not found")
        if action == "get":
            return address_view(row)
        if action == "delete":
            was_default = row.is_default
            db.delete(row)
            db.flush()
            remaining = [other for other in rows if other.id != row.id]
            if was_default and remaining:
                remaining[0].is_default = True
                remaining[0].updated_at = utc_now()
            return {"deleted": True}
        make_default = action == "default" or (payload.is_default if payload else False) or not rows
        if make_default:
            db.execute(update(UserAddressRecord).where(UserAddressRecord.user_id == user_id).values(is_default=False, updated_at=utc_now()))
        if action == "create":
            row = UserAddressRecord(id=str(uuid4()), user_id=user_id, **payload.model_dump(exclude={"is_default"}), is_default=make_default)
            db.add(row)
        elif action == "put":
            for key, value in payload.model_dump(exclude={"is_default"}).items():
                setattr(row, key, value)
            row.is_default = make_default
        else:
            row.is_default = True
        row.updated_at = utc_now()
        db.flush()
        return address_view(row)
