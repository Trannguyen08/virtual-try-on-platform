"""Variant and inventory contracts for the first ecommerce checkpoint."""
from uuid import uuid4
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from backend.api.dependencies import require_admin, require_permission
from backend.core.errors import AppException
from backend.db.models import ProductRecord, ProductVariantRecord, InventoryMovementRecord, AuthAuditLogRecord, UserRecord, utc_now
from backend.schemas.common import SuccessResponse
from backend.core.money import MAX_MONEY, money_string

router = APIRouter(tags=["commerce"])


class VariantInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    sku: str = Field(min_length=1, max_length=100, pattern=r"^[A-Z0-9][A-Z0-9_-]*$")
    size: str = Field(min_length=1, max_length=32)
    color: str = Field(min_length=1, max_length=120)
    price_override: str | None = Field(default=None, pattern=r'^(0|[1-9][0-9]*)$', max_length=19)
    is_active: bool = True

    @field_validator('price_override')
    @classmethod
    def check_range(cls, value):
        if value is not None and int(value) > MAX_MONEY:
            raise ValueError('Price exceeds BIGINT range')
        return value

    def values_for_db(self):
        result = self.model_dump()
        if result['price_override'] is not None:
            result['price_override'] = int(result['price_override'])
        return result


class Adjustment(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    quantity: int = Field(strict=True, ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=1, max_length=255)


class BulkAdjustment(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    variant_ids: list[str] = Field(min_length=1, max_length=100)
    quantity: int = Field(strict=True, ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=1, max_length=255)


def view(variant, product):
    return {"id": variant.id, "product_id": variant.product_id, "product_name": product.name, "product_brand": product.brand, "sku": variant.sku,
            "size": variant.size, "color": variant.color, "price": money_string(product.price if variant.price_override is None else variant.price_override),
            "price_override": money_string(variant.price_override) if variant.price_override is not None else None, "currency": "VND", "is_active": variant.is_active,
            "stock_quantity": variant.stock_quantity,
            "available": product.is_active and variant.is_active and variant.stock_quantity > 0}


@router.get("/products/{product_id}/variants")
def variants(product_id: str, request: Request):
    with request.app.state.sessions() as db:
        product = db.get(ProductRecord, product_id)
        if product is None or not product.is_active:
            raise AppException(404, "PRODUCT_NOT_FOUND", "Product not found")
        rows = db.scalars(select(ProductVariantRecord).where(ProductVariantRecord.product_id == product_id, ProductVariantRecord.is_active.is_(True)).order_by(ProductVariantRecord.sku))
        return SuccessResponse(data=[view(row, product) for row in rows])


@router.get("/variants/{variant_id}")
def variant_detail(variant_id: str, request: Request):
    with request.app.state.sessions() as db:
        row = db.get(ProductVariantRecord, variant_id)
        product = db.get(ProductRecord, row.product_id) if row else None
        if row is None or not row.is_active or product is None or not product.is_active:
            raise AppException(404, "VARIANT_NOT_FOUND", "Variant not found")
        return SuccessResponse(data=view(row, product))


@router.post("/admin/products/{product_id}/variants", status_code=201)
def create_variant(product_id: str, payload: VariantInput, request: Request, admin: UserRecord = Depends(require_permission("catalog.write"))):
    try:
        with request.app.state.sessions.begin() as db:
            product = db.get(ProductRecord, product_id)
            if product is None:
                raise AppException(404, "PRODUCT_NOT_FOUND", "Product not found")
            row = ProductVariantRecord(id=str(uuid4()), product_id=product_id, **payload.values_for_db())
            db.add(row)
            db.flush()
            db.add(AuthAuditLogRecord(user_id=admin.id, event_type="commerce.variant.created", success=True, detail=f"variant_id={row.id}"))
            return SuccessResponse(data=view(row, product))
    except IntegrityError as exc:
        raise AppException(409, "VARIANT_CONFLICT", "SKU or product options already exist") from exc


@router.put("/admin/variants/{variant_id}")
def edit_variant(variant_id: str, payload: VariantInput, request: Request, admin: UserRecord = Depends(require_permission("catalog.write"))):
    try:
        with request.app.state.sessions.begin() as db:
            row = db.scalar(select(ProductVariantRecord).where(ProductVariantRecord.id == variant_id).with_for_update())
            if row is None:
                raise AppException(404, "VARIANT_NOT_FOUND", "Variant not found")
            for key, value in payload.values_for_db().items():
                setattr(row, key, value)
            row.updated_at = utc_now()
            db.flush()
            db.add(AuthAuditLogRecord(user_id=admin.id, event_type="commerce.variant.updated", success=True, detail=f"variant_id={row.id}"))
            return SuccessResponse(data=view(row, db.get(ProductRecord, row.product_id)))
    except IntegrityError as exc:
        raise AppException(409, "VARIANT_CONFLICT", "SKU or product options already exist") from exc


@router.post("/admin/variants/{variant_id}/inventory")
def adjust_inventory(variant_id: str, payload: Adjustment, request: Request, admin: UserRecord = Depends(require_permission("inventory.write"))):
    if payload.quantity == 0:
        raise AppException(422, "EMPTY_ADJUSTMENT", "Quantity must be nonzero")
    with request.app.state.sessions.begin() as db:
        # Conditional SQL increment serializes concurrent updates on PostgreSQL;
        # never read a balance and then overwrite it from a stale client value.
        balance = db.execute(update(ProductVariantRecord).where(
            ProductVariantRecord.id == variant_id,
            ProductVariantRecord.stock_quantity + payload.quantity >= 0,
            ProductVariantRecord.stock_quantity + payload.quantity <= 2_000_000_000,
        ).values(stock_quantity=ProductVariantRecord.stock_quantity + payload.quantity, updated_at=utc_now()).returning(ProductVariantRecord.stock_quantity)).scalar_one_or_none()
        if balance is None:
            raise AppException(409, "INVENTORY_CONFLICT", "Variant missing or adjustment exceeds stock limits")
        db.add(InventoryMovementRecord(id=str(uuid4()), variant_id=variant_id, quantity=payload.quantity,
            balance_after=balance, reason=payload.reason, created_by=admin.id))
        return SuccessResponse(data={"stock_quantity": balance})


@router.post("/admin/inventory/bulk-adjust")
def bulk_adjust_inventory(payload: BulkAdjustment, request: Request, admin: UserRecord = Depends(require_permission("inventory.write"))):
    if payload.quantity == 0:
        raise AppException(422, "EMPTY_ADJUSTMENT", "Quantity must be nonzero")
    unique_ids = list(dict.fromkeys(v.strip() for v in payload.variant_ids if v.strip()))
    if not unique_ids:
        raise AppException(422, "EMPTY_VARIANTS", "At least one variant_id is required")
    updated: list[dict] = []
    with request.app.state.sessions.begin() as db:
        for variant_id in unique_ids:
            balance = db.execute(update(ProductVariantRecord).where(
                ProductVariantRecord.id == variant_id,
                ProductVariantRecord.stock_quantity + payload.quantity >= 0,
                ProductVariantRecord.stock_quantity + payload.quantity <= 2_000_000_000,
            ).values(stock_quantity=ProductVariantRecord.stock_quantity + payload.quantity, updated_at=utc_now()).returning(ProductVariantRecord.stock_quantity)).scalar_one_or_none()
            if balance is None:
                raise AppException(409, "INVENTORY_CONFLICT", f"Variant {variant_id} missing or adjustment exceeds stock limits")
            db.add(InventoryMovementRecord(id=str(uuid4()), variant_id=variant_id, quantity=payload.quantity,
                balance_after=balance, reason=payload.reason, created_by=admin.id))
            updated.append({"variant_id": variant_id, "stock_quantity": balance})
        db.add(AuthAuditLogRecord(user_id=admin.id, email=admin.email, event_type="commerce.inventory.bulk_adjusted",
            success=True, detail=f"count={len(updated)},qty={payload.quantity}"))
        return SuccessResponse(data={"updated_count": len(updated), "items": updated})


@router.get("/admin/inventory")
def inventory(
    request: Request,
    search: str | None = Query(default=None, max_length=120),
    product_id: str | None = Query(default=None, max_length=100),
    low_stock: bool = Query(default=False),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: UserRecord = Depends(require_permission("inventory.read")),
):
    with request.app.state.sessions() as db:
        stmt = select(ProductVariantRecord, ProductRecord).join(ProductRecord)
        if search and search.strip():
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    ProductVariantRecord.sku.ilike(term),
                    ProductRecord.name.ilike(term),
                    ProductRecord.brand.ilike(term),
                    ProductVariantRecord.color.ilike(term),
                )
            )
        if product_id:
            stmt = stmt.where(ProductVariantRecord.product_id == product_id)
        if low_stock:
            stmt = stmt.where(ProductVariantRecord.stock_quantity <= 5)

        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.execute(stmt.order_by(ProductVariantRecord.sku).offset((page - 1) * page_size).limit(page_size))
        return SuccessResponse(
            data={
                "items": [view(row, product) for row, product in rows],
                "total": total,
                "page": page,
                "page_size": page_size,
            }
        )


@router.get("/admin/variants/{variant_id}/inventory-history")
def inventory_history(variant_id: str, request: Request, page: int = Query(1, ge=1), admin: UserRecord = Depends(require_permission("inventory.read"))):
    with request.app.state.sessions() as db:
        rows = db.scalars(select(InventoryMovementRecord).where(InventoryMovementRecord.variant_id == variant_id).order_by(InventoryMovementRecord.created_at.desc(), InventoryMovementRecord.id).offset((page-1)*50).limit(50))
        return SuccessResponse(data=[{"id": row.id, "quantity": row.quantity, "balance_after": row.balance_after,
            "reason": row.reason, "created_by": row.created_by, "created_at": row.created_at} for row in rows])
