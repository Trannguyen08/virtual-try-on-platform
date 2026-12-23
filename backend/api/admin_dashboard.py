"""Admin dashboard APIs: analytics, product CRUD, 3D/AI job ops, and user RBAC."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Literal

from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy import case, func, or_, select

from backend.api.dependencies import require_admin, require_permission
from backend.core.config import PROJECT_ROOT
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY, money_string
from backend.core.permissions import permissions_for_role
from backend.core.security import ensure_utc, hash_password, utc_now, validate_password_strength
from backend.db.models import (
    AuthAuditLogRecord,
    BodyRecord,
    CartItemRecord,
    ImageTryOnRecord,
    JobRecord,
    OrderItemRecord,
    OrderRecord,
    PaymentRecord,
    PaymentRefundRecord,
    ProductRecord,
    ProductReviewRecord,
    ProductVariantRecord,
    ReturnRequestRecord,
    UserAddressRecord,
    UserFavoriteRecord,
    UserRecord,
)
from backend.schemas.common import SuccessResponse
from backend.services.admin_guard import lock_and_recheck_admin
from backend.services.time_filter import resolve_period_window

router = APIRouter(prefix="/admin", tags=["admin"])

LOW_STOCK_THRESHOLD = 5


class ColorOptionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    hex: str = Field(min_length=4, max_length=16, pattern=r"^#[0-9A-Fa-f]{3,8}$")


class AdminProductCreateInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=2, max_length=100, pattern=r"^[a-z0-9][a-z0-9_-]*$")
    name: str = Field(min_length=1, max_length=255)
    brand: str = Field(min_length=1, max_length=100)
    category: str = Field(min_length=1, max_length=50)
    gender: Literal["menswear", "womenswear", "unisex"] = "unisex"
    price: str = Field(pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    original_price: str | None = Field(default=None, pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    material: str = Field(min_length=1, max_length=255)
    stretch_factor: float = Field(default=1.0, ge=0.5, le=2.0)
    size_chart: dict[str, dict[str, float]] = Field(default_factory=dict)
    available_sizes: list[str] = Field(min_length=1)
    colors: list[ColorOptionInput] = Field(default_factory=list)
    image_url: str = Field(min_length=1, max_length=500)
    asset_3d_id: str | None = Field(default=None, max_length=100)
    fitting_mode: str = Field(default="body_refit", min_length=1, max_length=50)
    description: str | None = Field(default=None, max_length=2000)
    is_active: bool = True

    @field_validator("price", "original_price")
    @classmethod
    def check_money_range(cls, value: str | None) -> str | None:
        if value is not None and int(value) > MAX_MONEY:
            raise ValueError("Price exceeds BIGINT range")
        return value

    @field_validator("available_sizes")
    @classmethod
    def check_sizes(cls, value: list[str]) -> list[str]:
        cleaned = [s.strip() for s in value if s.strip()]
        if not cleaned:
            raise ValueError("At least one size is required")
        return cleaned


class AdminProductUpdateInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=255)
    brand: str = Field(min_length=1, max_length=100)
    category: str = Field(min_length=1, max_length=50)
    gender: Literal["menswear", "womenswear", "unisex"] = "unisex"
    price: str = Field(pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    original_price: str | None = Field(default=None, pattern=r"^(0|[1-9][0-9]*)$", max_length=19)
    material: str = Field(min_length=1, max_length=255)
    stretch_factor: float = Field(default=1.0, ge=0.5, le=2.0)
    size_chart: dict[str, dict[str, float]] = Field(default_factory=dict)
    available_sizes: list[str] = Field(min_length=1)
    colors: list[ColorOptionInput] = Field(default_factory=list)
    image_url: str = Field(min_length=1, max_length=500)
    asset_3d_id: str | None = Field(default=None, max_length=100)
    fitting_mode: str = Field(default="body_refit", min_length=1, max_length=50)
    description: str | None = Field(default=None, max_length=2000)
    is_active: bool = True

    @field_validator("price", "original_price")
    @classmethod
    def check_money_range(cls, value: str | None) -> str | None:
        if value is not None and int(value) > MAX_MONEY:
            raise ValueError("Price exceeds BIGINT range")
        return value

    @field_validator("available_sizes")
    @classmethod
    def check_sizes(cls, value: list[str]) -> list[str]:
        cleaned = [s.strip() for s in value if s.strip()]
        if not cleaned:
            raise ValueError("At least one size is required")
        return cleaned


class AdminProductStatusInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool


class AdminUserRoleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "admin"]


class AdminCreateUserInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: Literal["user", "admin"] = "user"
    is_verified: bool = True


ALLOWED_IMAGE_FORMATS = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}
MAX_UPLOAD_IMAGE_BYTES = 5 * 1024 * 1024
MAX_UPLOAD_IMAGE_PIXELS = 25_000_000
MAX_UPLOAD_IMAGE_DIM = 1600


def _product_view(
    record: ProductRecord,
    variant_count: int = 0,
    total_stock: int = 0,
) -> dict[str, Any]:
    return {
        "id": record.id,
        "name": record.name,
        "brand": record.brand,
        "category": record.category,
        "gender": record.gender,
        "price": money_string(record.price),
        "original_price": money_string(record.original_price) if record.original_price is not None else None,
        "material": record.material,
        "stretch_factor": record.stretch_factor,
        "size_chart": record.size_chart,
        "available_sizes": record.available_sizes,
        "colors": record.colors,
        "image_url": record.image_url,
        "asset_3d_id": record.asset_3d_id,
        "fitting_mode": record.fitting_mode,
        "description": record.description,
        "is_active": record.is_active,
        "variant_count": variant_count,
        "total_stock": total_stock,
        "created_at": ensure_utc(record.created_at).isoformat(),
        "updated_at": ensure_utc(record.updated_at).isoformat(),
    }


@router.get("/analytics")
def admin_analytics(
    request: Request,
    days: int = Query(default=14, ge=7, le=90),
    period: Literal["day", "week", "month", "quarter", "year"] = Query(default="week"),
    ref_date: date | None = Query(default=None),
    year: int | None = Query(default=None, ge=2000, le=2100),
    quarter: int | None = Query(default=None, ge=1, le=4),
    month: int | None = Query(default=None, ge=1, le=12),
    sub: str | None = Query(default=None, max_length=16),
    _: UserRecord = Depends(require_permission("dashboard.read")),
):
    now = utc_now()
    start_day = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    win = resolve_period_window(
        period=period,
        ref_date=ref_date,
        year=year,
        quarter=quarter,
        month=month,
        sub=sub,
    )

    with request.app.state.sessions() as db:
        orders_by_status: dict[str, int] = {
            "pending": 0,
            "confirmed": 0,
            "packing": 0,
            "shipping": 0,
            "delivered": 0,
            "cancelled": 0,
            "returned": 0,
        }
        for order_status, count in db.execute(
            select(OrderRecord.order_status, func.count()).group_by(OrderRecord.order_status)
        ):
            orders_by_status[order_status] = int(count)
        total_orders = sum(orders_by_status.values())
        totals = db.execute(select(
            func.coalesce(func.sum(case(((OrderRecord.payment_status == "paid") & (OrderRecord.order_status.notin_(("cancelled", "returned"))), OrderRecord.total_amount), else_=0)), 0),
            func.coalesce(func.sum(case((OrderRecord.order_status.notin_(("cancelled", "returned")), OrderRecord.total_amount), else_=0)), 0),
            func.coalesce(func.sum(case(((OrderRecord.payment_method == "cod") &
                                        (OrderRecord.payment_status == "paid") &
                                        (OrderRecord.order_status.notin_(("cancelled", "returned"))), OrderRecord.total_amount), else_=0)), 0),
            func.coalesce(func.sum(case(((OrderRecord.payment_method == "cod") &
                                        (OrderRecord.order_status == "delivered") &
                                        (OrderRecord.payment_status == "unpaid"), OrderRecord.total_amount), else_=0)), 0),
        )).one()
        paid_revenue, gmv_non_cancelled, cod_confirmed, cod_delivered_unpaid = map(int, totals)
        refund_statuses = (
            "pending_external",
            "approved",
            "processing",
            "failed",
            "requires_reconciliation",
            "rejected",
        )
        refund_by_status_raw: dict[str, dict[str, int]] = {
            st: {"count": 0, "amount": 0} for st in refund_statuses
        }
        for ref_status, ref_count, ref_amount in db.execute(
            select(
                PaymentRefundRecord.status,
                func.count(PaymentRefundRecord.id),
                func.coalesce(func.sum(PaymentRefundRecord.amount), 0),
            ).group_by(PaymentRefundRecord.status)
        ):
            refund_by_status_raw[str(ref_status)] = {
                "count": int(ref_count or 0),
                "amount": int(ref_amount or 0),
            }
        approved_refunds_total = refund_by_status_raw["approved"]["amount"]
        paid_revenue = max(0, paid_revenue - approved_refunds_total)
        gmv_non_cancelled = max(0, gmv_non_cancelled - approved_refunds_total)
        pending_refunds = refund_by_status_raw["pending_external"]["amount"]
        refund_reserved_amount = sum(
            bucket["amount"]
            for st, bucket in refund_by_status_raw.items()
            if st != "rejected"
        )
        refund_requires_reconciliation_amount = refund_by_status_raw["requires_reconciliation"]["amount"]
        refund_requires_reconciliation_count = refund_by_status_raw["requires_reconciliation"]["count"]
        refund_by_status = {
            st: {"count": bucket["count"], "amount": money_string(bucket["amount"])}
            for st, bucket in refund_by_status_raw.items()
        }
        daily_buckets: dict[str, dict[str, int]] = {}
        for offset in range(days):
            day_key = (start_day + timedelta(days=offset)).strftime("%Y-%m-%d")
            daily_buckets[day_key] = {"revenue": 0, "orders": 0}

        created_date = func.date(func.timezone("UTC", OrderRecord.created_at)) if db.get_bind().dialect.name == "postgresql" else func.date(OrderRecord.created_at)
        for day_key, count, gmv in db.execute(
            select(created_date, func.count(), func.coalesce(func.sum(case(
                (OrderRecord.order_status != "cancelled", OrderRecord.total_amount), else_=0)), 0))
            .where(OrderRecord.created_at >= start_day, OrderRecord.created_at < start_day + timedelta(days=days))
            .group_by(created_date)
        ):
            key = str(day_key)
            if key in daily_buckets:
                daily_buckets[key] = {"orders": int(count), "revenue": int(gmv)}

        daily_series = [
            {
                "date": day_key,
                "revenue": money_string(bucket["revenue"]),
                "orders": bucket["orders"],
            }
            for day_key, bucket in daily_buckets.items()
        ]

        # Period-based series using unified Vietnam-TZ time_filter engine
        period_start = win.start_utc
        period_buckets: dict[str, dict[str, Any]] = {
            b.key: {"label": b.label, "date": b.date_str, "revenue": 0, "orders": 0}
            for b in win.buckets
        }

        period_orders_rows = db.execute(
            select(OrderRecord.created_at, OrderRecord.order_status, OrderRecord.total_amount)
            .where(OrderRecord.created_at >= win.start_utc, OrderRecord.created_at < win.end_utc)
        ).all()
        period_revenue_total = 0
        period_orders_total = 0
        for created_at, o_status, o_amount in period_orders_rows:
            bkey = win.bucket_for_dt(created_at)
            if bkey in period_buckets:
                period_buckets[bkey]["orders"] += 1
                period_orders_total += 1
                if o_status not in ("cancelled", "returned"):
                    amt = int(o_amount or 0)
                    period_buckets[bkey]["revenue"] += amt
                    period_revenue_total += amt

        # Subtract approved refunds only for orders NOT already excluded as 'returned' (prevents double-subtraction)
        period_refund_rows = db.execute(
            select(PaymentRefundRecord.amount, PaymentRefundRecord.updated_at, PaymentRefundRecord.created_at)
            .join(PaymentRecord, PaymentRecord.id == PaymentRefundRecord.payment_id)
            .join(OrderRecord, OrderRecord.id == PaymentRecord.order_id)
            .where(
                PaymentRefundRecord.status == "approved",
                OrderRecord.order_status.notin_(("cancelled", "returned")),
                PaymentRefundRecord.updated_at >= win.start_utc,
                PaymentRefundRecord.updated_at < win.end_utc,
            )
        ).all()
        for ref_amt, ref_upd, ref_crt in period_refund_rows:
            r_val = int(ref_amt or 0)
            period_revenue_total = max(0, period_revenue_total - r_val)
            bkey = win.bucket_for_dt(ref_upd or ref_crt)
            if bkey in period_buckets:
                period_buckets[bkey]["revenue"] = max(0, period_buckets[bkey]["revenue"] - r_val)

        period_series = [
            {
                "label": b["label"],
                "date": b["date"],
                "revenue": money_string(b["revenue"]),
                "orders": b["orders"],
            }
            for b in period_buckets.values()
        ]

        # Category breakdown (sales in selected period + catalog product count)
        cat_product_counts: dict[str, int] = {}
        for cat_name, prod_cnt in db.execute(
            select(ProductRecord.category, func.count(ProductRecord.id))
            .where(ProductRecord.is_active.is_(True))
            .group_by(ProductRecord.category)
        ):
            cat_product_counts[str(cat_name)] = int(prod_cnt or 0)

        cat_sales: dict[str, dict[str, int]] = {}
        for cat_name, units_sold, rev_sum, ord_cnt in db.execute(
            select(
                ProductRecord.category,
                func.coalesce(func.sum(OrderItemRecord.quantity), 0),
                func.coalesce(func.sum(OrderItemRecord.subtotal), 0),
                func.count(func.distinct(OrderItemRecord.order_id)),
            )
            .join(OrderRecord, OrderItemRecord.order_id == OrderRecord.id)
            .join(ProductVariantRecord, OrderItemRecord.variant_id == ProductVariantRecord.id)
            .join(ProductRecord, ProductVariantRecord.product_id == ProductRecord.id)
            .where(
                OrderRecord.order_status != "cancelled",
                OrderRecord.created_at >= win.start_utc,
                OrderRecord.created_at < win.end_utc,
            )
            .group_by(ProductRecord.category)
        ):
            cat_sales[str(cat_name)] = {
                "units_sold": int(units_sold or 0),
                "revenue": int(rev_sum or 0),
                "orders_count": int(ord_cnt or 0),
            }

        all_categories = sorted(set(cat_product_counts.keys()) | set(cat_sales.keys()))
        category_breakdown = sorted(
            [
                {
                    "category": cat,
                    "units_sold": cat_sales.get(cat, {}).get("units_sold", 0),
                    "revenue": money_string(cat_sales.get(cat, {}).get("revenue", 0)),
                    "orders_count": cat_sales.get(cat, {}).get("orders_count", 0),
                    "product_count": cat_product_counts.get(cat, 0),
                }
                for cat in all_categories
            ],
            key=lambda x: (int(x["revenue"]), x["units_sold"], x["product_count"]),
            reverse=True,
        )

        # Pending orders awaiting approval
        pending_order_rows = db.execute(
            select(OrderRecord, UserRecord.full_name, UserRecord.email)
            .outerjoin(UserRecord, OrderRecord.user_id == UserRecord.id)
            .where(OrderRecord.order_status == "pending")
            .order_by(OrderRecord.created_at.desc())
            .limit(8)
        ).all()
        pending_orders_list = [
            {
                "id": ord_row.id,
                "order_number": ord_row.order_number,
                "customer_name": full_name or "Khách hàng",
                "customer_email": u_email or "",
                "total_amount": money_string(int(ord_row.total_amount or 0)),
                "payment_method": ord_row.payment_method,
                "payment_status": ord_row.payment_status,
                "created_at": ensure_utc(ord_row.created_at).isoformat(),
            }
            for ord_row, full_name, u_email in pending_order_rows
        ]

        # Top buyers (customers with highest non-cancelled spend in selected period)
        buyer_rows = db.execute(
            select(
                UserRecord.id,
                UserRecord.full_name,
                UserRecord.email,
                func.count(OrderRecord.id).label("orders_count"),
                func.coalesce(func.sum(OrderRecord.total_amount), 0).label("total_spent"),
            )
            .join(OrderRecord, OrderRecord.user_id == UserRecord.id)
            .where(
                OrderRecord.order_status != "cancelled",
                OrderRecord.created_at >= win.start_utc,
                OrderRecord.created_at < win.end_utc,
            )
            .group_by(UserRecord.id, UserRecord.full_name, UserRecord.email)
            .order_by(func.sum(OrderRecord.total_amount).desc(), func.count(OrderRecord.id).desc())
            .limit(6)
        ).all()
        top_buyers = [
            {
                "user_id": row[0],
                "name": row[1],
                "email": row[2],
                "orders_count": int(row[3] or 0),
                "total_spent": money_string(int(row[4] or 0)),
            }
            for row in buyer_rows
        ]

        # Top products added to cart
        cart_rows = db.execute(
            select(
                ProductRecord.id,
                ProductRecord.name,
                ProductRecord.category,
                func.count(CartItemRecord.id).label("cart_adds"),
                func.coalesce(func.sum(CartItemRecord.quantity), 0).label("total_qty"),
            )
            .join(ProductVariantRecord, ProductVariantRecord.product_id == ProductRecord.id)
            .join(CartItemRecord, CartItemRecord.variant_id == ProductVariantRecord.id)
            .group_by(ProductRecord.id, ProductRecord.name, ProductRecord.category)
            .order_by(func.sum(CartItemRecord.quantity).desc(), func.count(CartItemRecord.id).desc())
            .limit(6)
        ).all()
        top_cart_products = [
            {
                "product_id": row[0],
                "product_name": row[1],
                "category": row[2],
                "cart_adds": int(row[3] or 0),
                "total_quantity": int(row[4] or 0),
            }
            for row in cart_rows
        ]

        # Top favorited products from DB
        fav_rows = db.execute(
            select(
                ProductRecord.id,
                ProductRecord.name,
                ProductRecord.category,
                ProductRecord.price,
                func.count(UserFavoriteRecord.id).label("favorites_count"),
            )
            .join(UserFavoriteRecord, UserFavoriteRecord.product_id == ProductRecord.id)
            .group_by(ProductRecord.id, ProductRecord.name, ProductRecord.category, ProductRecord.price)
            .order_by(func.count(UserFavoriteRecord.id).desc())
            .limit(6)
        ).all()
        top_favorited_products = [
            {
                "product_id": row[0],
                "product_name": row[1],
                "category": row[2],
                "price": money_string(int(row[3] or 0)),
                "favorites_count": int(row[4] or 0),
            }
            for row in fav_rows
        ]

        top_rows = db.execute(
            select(
                OrderItemRecord.product_name_snapshot,
                func.sum(OrderItemRecord.quantity).label("units"),
                func.sum(OrderItemRecord.subtotal).label("revenue"),
            )
            .join(OrderRecord, OrderItemRecord.order_id == OrderRecord.id)
            .where(OrderRecord.order_status != "cancelled")
            .group_by(OrderItemRecord.product_name_snapshot)
            .order_by(func.sum(OrderItemRecord.quantity).desc())
            .limit(5)
        ).all()
        top_products = [
            {
                "product_name": row[0],
                "units_sold": int(row[1] or 0),
                "revenue": money_string(int(row[2] or 0)),
            }
            for row in top_rows
        ]

        total_products = int(db.scalar(select(func.count(ProductRecord.id))) or 0)
        active_products = int(
            db.scalar(select(func.count(ProductRecord.id)).where(ProductRecord.is_active.is_(True))) or 0
        )
        products_with_3d = int(
            db.scalar(
                select(func.count(ProductRecord.id)).where(
                    ProductRecord.is_active.is_(True),
                    ProductRecord.asset_3d_id.is_not(None),
                    ProductRecord.asset_3d_id != "",
                )
            )
            or 0
        )
        size_rows = db.execute(
            select(
                OrderItemRecord.size_snapshot,
                func.sum(OrderItemRecord.quantity).label("units"),
                func.sum(OrderItemRecord.subtotal).label("revenue"),
            )
            .join(OrderRecord, OrderItemRecord.order_id == OrderRecord.id)
            .where(OrderRecord.order_status != "cancelled")
            .group_by(OrderItemRecord.size_snapshot)
            .order_by(func.sum(OrderItemRecord.quantity).desc())
            .limit(8)
        ).all()
        size_distribution = [
            {
                "size": str(row[0]),
                "units_sold": int(row[1] or 0),
                "revenue": money_string(int(row[2] or 0)),
            }
            for row in size_rows
        ]
        pending_returns = int(
            db.scalar(
                select(func.count(ReturnRequestRecord.id)).where(ReturnRequestRecord.status == "requested")
            )
            or 0
        )
        locked_users = int(
            db.scalar(
                select(func.count(UserRecord.id)).where(
                    UserRecord.locked_until.is_not(None),
                    UserRecord.locked_until > now,
                )
            )
            or 0
        )
        total_variants = int(db.scalar(select(func.count(ProductVariantRecord.id))) or 0)
        low_stock_variants = int(
            db.scalar(
                select(func.count(ProductVariantRecord.id)).where(
                    ProductVariantRecord.is_active.is_(True),
                    ProductVariantRecord.stock_quantity > 0,
                    ProductVariantRecord.stock_quantity <= LOW_STOCK_THRESHOLD,
                )
            )
            or 0
        )
        out_of_stock_variants = int(
            db.scalar(
                select(func.count(ProductVariantRecord.id)).where(
                    ProductVariantRecord.is_active.is_(True),
                    ProductVariantRecord.stock_quantity == 0,
                )
            )
            or 0
        )

        def _count_by_status(model: Any) -> dict[str, int]:
            rows = db.execute(select(model.status, func.count()).group_by(model.status)).all()
            return {str(st): int(cnt) for st, cnt in rows}

        body_stats = _count_by_status(BodyRecord)
        tryon_stats = _count_by_status(JobRecord)
        image_tryon_stats = _count_by_status(ImageTryOnRecord)

        return SuccessResponse(
            data={
                "days": days,
                "period": win.period,
                "sub": win.sub,
                "period_label": win.label,
                "commerce": {
                    "total_orders": total_orders,
                    "paid_revenue": money_string(paid_revenue),
                    "gmv_non_cancelled": money_string(gmv_non_cancelled),
                    "period_revenue": money_string(period_revenue_total),
                    "period_orders": period_orders_total,
                    "cod_confirmed_amount": money_string(cod_confirmed),
                    "cod_delivered_unpaid_amount": money_string(cod_delivered_unpaid),
                    "pending_refund_request_amount": money_string(pending_refunds),
                    "refund_reserved_amount": money_string(refund_reserved_amount),
                    "refund_requires_reconciliation_amount": money_string(refund_requires_reconciliation_amount),
                    "refund_requires_reconciliation_count": refund_requires_reconciliation_count,
                    "refund_by_status": refund_by_status,
                    "orders_by_status": orders_by_status,
                    "daily_series": daily_series,
                    "period_series": period_series,
                    "category_breakdown": category_breakdown,
                    "pending_orders_list": pending_orders_list,
                    "top_buyers": top_buyers,
                    "top_cart_products": top_cart_products,
                    "top_favorited_products": top_favorited_products,
                    "top_products": top_products,
                    "size_distribution": size_distribution,
                },
                "catalog": {
                    "total_products": total_products,
                    "active_products": active_products,
                    "products_with_3d": products_with_3d,
                    "total_variants": total_variants,
                    "low_stock_variants": low_stock_variants,
                    "out_of_stock_variants": out_of_stock_variants,
                    "low_stock_threshold": LOW_STOCK_THRESHOLD,
                },
                "action_center": {
                    "pending_orders": orders_by_status.get("pending", 0),
                    "pending_returns": pending_returns,
                    "low_or_out_stock_variants": low_stock_variants + out_of_stock_variants,
                    "locked_users": locked_users,
                    "reconciliation_refunds": refund_requires_reconciliation_count,
                },
                "tryon": {
                    "bodies_total": sum(body_stats.values()),
                    "bodies_by_status": body_stats,
                    "tryon_jobs_total": sum(tryon_stats.values()),
                    "tryon_jobs_by_status": tryon_stats,
                    "image_tryon_jobs_total": sum(image_tryon_stats.values()),
                    "image_tryon_jobs_by_status": image_tryon_stats,
                },
            }
        )


@router.get("/products")
def admin_list_products(
    request: Request,
    search: str | None = Query(default=None, max_length=120),
    category: str | None = Query(default=None, max_length=50),
    brand: str | None = Query(default=None, max_length=100),
    is_active: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: UserRecord = Depends(require_permission("catalog.read")),
):
    with request.app.state.sessions() as db:
        stmt = select(ProductRecord)
        if search and search.strip():
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    ProductRecord.id.ilike(term),
                    ProductRecord.name.ilike(term),
                    ProductRecord.brand.ilike(term),
                )
            )
        if category:
            stmt = stmt.where(ProductRecord.category == category)
        if brand:
            stmt = stmt.where(ProductRecord.brand == brand)
        if is_active is not None:
            stmt = stmt.where(ProductRecord.is_active.is_(is_active))

        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.scalars(
            stmt.order_by(ProductRecord.created_at.desc(), ProductRecord.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        product_ids = [r.id for r in rows]
        variant_agg: dict[str, tuple[int, int]] = {}
        if product_ids:
            agg_rows = db.execute(
                select(
                    ProductVariantRecord.product_id,
                    func.count(ProductVariantRecord.id),
                    func.coalesce(func.sum(ProductVariantRecord.stock_quantity), 0),
                )
                .where(ProductVariantRecord.product_id.in_(product_ids))
                .group_by(ProductVariantRecord.product_id)
            ).all()
            variant_agg = {str(pid): (int(cnt), int(stk)) for pid, cnt, stk in agg_rows}

        items = [
            _product_view(r, *variant_agg.get(r.id, (0, 0)))
            for r in rows
        ]
        return SuccessResponse(
            data={
                "items": items,
                "total": total,
                "page": page,
                "page_size": page_size,
            }
        )


@router.post("/products", status_code=201)
def admin_create_product(
    payload: AdminProductCreateInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("catalog.write")),
):
    with request.app.state.sessions.begin() as db:
        if db.get(ProductRecord, payload.id) is not None:
            raise AppException(409, "PRODUCT_EXISTS", f"Sản phẩm với mã '{payload.id}' đã tồn tại.")

        row = ProductRecord(
            id=payload.id,
            name=payload.name,
            brand=payload.brand,
            category=payload.category,
            gender=payload.gender,
            price=int(payload.price),
            original_price=int(payload.original_price) if payload.original_price is not None else None,
            material=payload.material,
            stretch_factor=payload.stretch_factor,
            size_chart=payload.size_chart,
            available_sizes=payload.available_sizes,
            colors=[c.model_dump() for c in payload.colors],
            image_url=payload.image_url,
            asset_3d_id=payload.asset_3d_id or None,
            fitting_mode=payload.fitting_mode,
            description=payload.description,
            is_active=payload.is_active,
        )
        db.add(row)
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_product_created",
                success=True,
                detail=f"product_id={row.id}",
            )
        )
        return SuccessResponse(data=_product_view(row))


@router.put("/products/{product_id}")
def admin_update_product(
    product_id: str,
    payload: AdminProductUpdateInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("catalog.write")),
):
    with request.app.state.sessions.begin() as db:
        row = db.get(ProductRecord, product_id)
        if row is None:
            raise AppException(404, "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm.")

        row.name = payload.name
        row.brand = payload.brand
        row.category = payload.category
        row.gender = payload.gender
        row.price = int(payload.price)
        row.original_price = int(payload.original_price) if payload.original_price is not None else None
        row.material = payload.material
        row.stretch_factor = payload.stretch_factor
        row.size_chart = payload.size_chart
        row.available_sizes = payload.available_sizes
        row.colors = [c.model_dump() for c in payload.colors]
        row.image_url = payload.image_url
        row.asset_3d_id = payload.asset_3d_id or None
        row.fitting_mode = payload.fitting_mode
        row.description = payload.description
        row.is_active = payload.is_active
        row.updated_at = utc_now()
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_product_updated",
                success=True,
                detail=f"product_id={row.id}",
            )
        )
        return SuccessResponse(data=_product_view(row))


@router.patch("/products/{product_id}/status")
def admin_toggle_product_status(
    product_id: str,
    payload: AdminProductStatusInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("catalog.write")),
):
    with request.app.state.sessions.begin() as db:
        row = db.get(ProductRecord, product_id)
        if row is None:
            raise AppException(404, "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm.")
        row.is_active = payload.is_active
        row.updated_at = utc_now()
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_product_status_changed",
                success=True,
                detail=f"product_id={row.id},is_active={row.is_active}",
            )
        )
        return SuccessResponse(data=_product_view(row))


@router.get("/jobs")
def admin_list_jobs(
    request: Request,
    kind: Literal["image_tryon", "tryon", "body"] = Query(default="image_tryon"),
    status: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: UserRecord = Depends(require_permission("jobs.read")),
):
    with request.app.state.sessions() as db:
        if kind == "image_tryon":
            stmt = select(ImageTryOnRecord)
            if status:
                stmt = stmt.where(ImageTryOnRecord.status == status)
            total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
            rows = db.scalars(
                stmt.order_by(ImageTryOnRecord.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            items = [
                {
                    "id": r.job_id,
                    "kind": "image_tryon",
                    "body_id": r.body_id,
                    "status": r.status,
                    "source": "image_tryon",
                    "method": (r.request_json or {}).get("garment_type", "auto"),
                    "attempt_count": r.attempt_count,
                    "duration_ms": None,
                    "error": r.error_json,
                    "created_at": ensure_utc(r.created_at).isoformat(),
                    "updated_at": ensure_utc(r.updated_at).isoformat(),
                }
                for r in rows
            ]
        elif kind == "tryon":
            stmt = select(JobRecord)
            if status:
                stmt = stmt.where(JobRecord.status == status)
            total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
            rows = db.scalars(
                stmt.order_by(JobRecord.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            items = [
                {
                    "id": r.job_id,
                    "kind": "tryon",
                    "body_id": r.body_id,
                    "status": r.status,
                    "source": r.source,
                    "method": f"{r.garment_id} ({r.method})",
                    "attempt_count": 1,
                    "duration_ms": r.duration_ms,
                    "error": r.error_json,
                    "created_at": ensure_utc(r.created_at).isoformat(),
                    "updated_at": ensure_utc(r.updated_at).isoformat(),
                }
                for r in rows
            ]
        else:
            stmt = select(BodyRecord)
            if status:
                stmt = stmt.where(BodyRecord.status == status)
            total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
            rows = db.scalars(
                stmt.order_by(BodyRecord.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            items = [
                {
                    "id": r.body_id,
                    "kind": "body",
                    "body_id": r.body_id,
                    "status": r.status,
                    "source": r.source,
                    "method": f"{r.kind} / {r.method}",
                    "attempt_count": 1,
                    "duration_ms": None,
                    "error": {"code": r.error_code} if r.error_code else None,
                    "created_at": ensure_utc(r.created_at).isoformat(),
                    "updated_at": ensure_utc(r.updated_at).isoformat(),
                }
                for r in rows
            ]

        return SuccessResponse(
            data={
                "items": items,
                "total": total,
                "page": page,
                "page_size": page_size,
                "kind": kind,
            }
        )


@router.get("/users/{user_id}/summary")
def admin_user_summary(
    user_id: str,
    request: Request,
    _: UserRecord = Depends(require_permission("users.read")),
    _sensitive: UserRecord = Depends(require_permission("users.sensitive")),
    _orders: UserRecord = Depends(require_permission("orders.read")),
):
    with request.app.state.sessions() as db:
        target = db.get(UserRecord, user_id)
        if target is None:
            raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")

        orders = db.scalars(
            select(OrderRecord)
            .where(OrderRecord.user_id == user_id)
            .order_by(OrderRecord.created_at.desc())
        ).all()
        addresses = db.scalars(
            select(UserAddressRecord)
            .where(UserAddressRecord.user_id == user_id)
            .order_by(UserAddressRecord.is_default.desc(), UserAddressRecord.created_at.desc())
        ).all()
        user_reviews = db.execute(
            select(ProductReviewRecord, ProductRecord, OrderRecord)
            .join(ProductRecord, ProductRecord.id == ProductReviewRecord.product_id)
            .join(OrderRecord, OrderRecord.id == ProductReviewRecord.order_id)
            .where(ProductReviewRecord.user_id == user_id)
            .order_by(ProductReviewRecord.created_at.desc())
            .limit(10)
        ).all()

        total_spent = sum(int(o.total_amount) for o in orders if o.payment_status == "paid")
        return SuccessResponse(
            data={
                "id": target.id,
                "email": target.email,
                "name": target.full_name,
                "role": target.role,
                "provider": target.provider,
                "is_verified": target.is_verified,
                "is_active": target.is_active,
                "body_profile": target.body_profile_json,
                "created_at": ensure_utc(target.created_at).isoformat(),
                "last_login_at": ensure_utc(target.last_login_at).isoformat() if target.last_login_at else None,
                "orders_count": len(orders),
                "total_spent": money_string(total_spent),
                "recent_orders": [
                    {
                        "id": o.id,
                        "order_number": o.order_number,
                        "order_status": o.order_status,
                        "payment_status": o.payment_status,
                        "total_amount": money_string(o.total_amount),
                        "created_at": ensure_utc(o.created_at).isoformat(),
                    }
                    for o in orders[:5]
                ],
                "addresses": [
                    {
                        "id": a.id,
                        "recipient_name": a.recipient_name,
                        "phone": a.phone,
                        "full_address": f"{a.address_detail}, {a.ward}, {a.district}, {a.province}",
                        "is_default": a.is_default,
                    }
                    for a in addresses
                ],
                "reviews": [
                    {
                        "id": rev.id,
                        "product_id": rev.product_id,
                        "product_name": prod.name,
                        "order_number": ord_rec.order_number,
                        "rating": rev.rating,
                        "comment": rev.comment,
                        "is_hidden": rev.is_hidden,
                        "created_at": ensure_utc(rev.created_at).isoformat(),
                    }
                    for rev, prod, ord_rec in user_reviews
                ],
            }
        )


@router.post("/products/upload-image", status_code=201)
async def admin_upload_product_image(
    request: Request,
    file: UploadFile = File(...),
    admin: UserRecord = Depends(require_permission("catalog.write")),
):
    content = await file.read(MAX_UPLOAD_IMAGE_BYTES + 1)
    if not content:
        raise AppException(400, "EMPTY_IMAGE", "File ảnh trống.")
    if len(content) > MAX_UPLOAD_IMAGE_BYTES:
        raise AppException(413, "IMAGE_TOO_LARGE", "Ảnh sản phẩm vượt quá giới hạn 5 MB.")

    try:
        with Image.open(BytesIO(content)) as probe:
            fmt = (probe.format or "").upper()
            width, height = probe.size
            if width <= 0 or height <= 0 or (width * height) > MAX_UPLOAD_IMAGE_PIXELS:
                raise AppException(
                    422,
                    "IMAGE_TOO_LARGE_DIMENSIONS",
                    "Độ phân giải ảnh vượt quá giới hạn cho phép (tối đa 25 triệu điểm ảnh).",
                )
            probe.verify()
    except AppException:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise AppException(400, "INVALID_IMAGE", "File tải lên không phải ảnh hợp lệ (PNG/JPG/WEBP).") from exc

    ext = ALLOWED_IMAGE_FORMATS.get(fmt)
    if not ext:
        raise AppException(415, "UNSUPPORTED_IMAGE_FORMAT", "Chỉ hỗ trợ định dạng PNG, JPEG hoặc WEBP.")

    resized = False
    out_bytes = content
    final_width, final_height = width, height
    if width > MAX_UPLOAD_IMAGE_DIM or height > MAX_UPLOAD_IMAGE_DIM:
        with Image.open(BytesIO(content)) as img:
            img.thumbnail((MAX_UPLOAD_IMAGE_DIM, MAX_UPLOAD_IMAGE_DIM), Image.Resampling.LANCZOS)
            final_width, final_height = img.size
            buf = BytesIO()
            if fmt == "JPEG":
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                img.save(buf, format="JPEG", quality=88, optimize=True)
            elif fmt == "WEBP":
                img.save(buf, format="WEBP", quality=88)
            else:
                img.save(buf, format="PNG", optimize=True)
            out_bytes = buf.getvalue()
            resized = True

    upload_dir: Path = request.app.state.settings.managed_asset_dir / "product_images"
    upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    (upload_dir / filename).write_bytes(out_bytes)

    with request.app.state.sessions.begin() as db:
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_product_image_uploaded",
                success=True,
                detail=f"filename={filename},bytes={len(out_bytes)},resized={resized}",
            )
        )

    return SuccessResponse(
        data={
            "filename": filename,
            "image_url": f"/api/v1/products/images/{filename}",
            "byte_size": len(out_bytes),
            "width": final_width,
            "height": final_height,
            "resized": resized,
        }
    )


@router.get("/storage")
def admin_storage_summary(
    request: Request,
    _: UserRecord = Depends(require_permission("jobs.read")),
):
    def _dir_stats(target: Path) -> dict[str, Any]:
        if not target.exists():
            return {"path": str(target), "file_count": 0, "total_bytes": 0, "total_mb": 0.0}
        file_count = 0
        total_bytes = 0
        for item in target.rglob("*"):
            if item.is_file():
                try:
                    total_bytes += item.stat().st_size
                    file_count += 1
                except OSError:
                    continue
        return {
            "path": str(target.relative_to(PROJECT_ROOT)) if target.is_relative_to(PROJECT_ROOT) else str(target),
            "file_count": file_count,
            "total_bytes": total_bytes,
            "total_mb": round(total_bytes / (1024 * 1024), 2),
        }

    outputs_dir = PROJECT_ROOT / "data" / "outputs"
    assets_dir = request.app.state.settings.managed_asset_dir
    outputs_stat = _dir_stats(outputs_dir)
    assets_stat = _dir_stats(assets_dir)
    return SuccessResponse(
        data={
            "outputs": outputs_stat,
            "assets": assets_stat,
            "total_mb": round(outputs_stat["total_mb"] + assets_stat["total_mb"], 2),
        }
    )


@router.post("/jobs/image_tryon/{job_id}/retry")
def admin_retry_image_tryon_job(
    job_id: str,
    request: Request,
    admin: UserRecord = Depends(require_permission("jobs.write")),
):
    with request.app.state.sessions.begin() as db:
        job = db.get(ImageTryOnRecord, job_id)
        if job is None:
            raise AppException(404, "JOB_NOT_FOUND", "Không tìm thấy job.")
        if job.status != "failed":
            raise AppException(409, "JOB_NOT_FAILED", "Chỉ có thể thử lại job đang ở trạng thái failed.")
        job.status = "pending"
        job.error_json = None
        job.leased_until = None
        job.updated_at = utc_now()
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_job_retried",
                success=True,
                detail=f"image_tryon_job={job.job_id}",
            )
        )
        return SuccessResponse(data={"job_id": job.job_id, "status": job.status})


@router.post("/jobs/image_tryon/{job_id}/cancel")
def admin_cancel_image_tryon_job(
    job_id: str,
    request: Request,
    admin: UserRecord = Depends(require_permission("jobs.write")),
):
    with request.app.state.sessions.begin() as db:
        job = db.get(ImageTryOnRecord, job_id)
        if job is None:
            raise AppException(404, "JOB_NOT_FOUND", "Không tìm thấy job.")
        if job.status not in ("pending", "running"):
            raise AppException(409, "JOB_NOT_CANCELLABLE", "Chỉ có thể hủy job đang pending hoặc running.")
        job.status = "failed"
        job.leased_until = None
        job.error_json = {"code": "ADMIN_CANCELLED", "message": f"Hủy bởi quản trị viên ({admin.email})."}
        job.updated_at = utc_now()
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=admin.id,
                email=admin.email,
                event_type="admin_job_cancelled",
                success=True,
                detail=f"image_tryon_job={job.job_id}",
            )
        )
        return SuccessResponse(data={"job_id": job.job_id, "status": job.status})


@router.post("/users", status_code=201)
def admin_create_user(
    payload: AdminCreateUserInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("users.write")),
):
    if payload.role == "admin" and "roles.write" not in permissions_for_role(admin.role):
        raise AppException(403, "FORBIDDEN", "Bạn không có quyền cấp vai trò quản trị.")
    pw_error = validate_password_strength(payload.password)
    if pw_error:
        raise AppException(422, "WEAK_PASSWORD", pw_error)

    normalized_email = str(payload.email).strip().lower()
    with request.app.state.sessions.begin() as db:
        actor = lock_and_recheck_admin(db, admin.id)
        if "users.write" not in permissions_for_role(actor.role) or (
            payload.role == "admin" and "roles.write" not in permissions_for_role(actor.role)
        ):
            raise AppException(403, "FORBIDDEN", "Quyền quản trị không còn hợp lệ.")
        existing = db.scalar(select(UserRecord).where(UserRecord.email == normalized_email))
        if existing is not None:
            raise AppException(409, "EMAIL_EXISTS", "Email này đã tồn tại trong hệ thống.")

        user = UserRecord(
            id=str(uuid4()),
            email=normalized_email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=payload.role,
            provider="local",
            is_verified=payload.is_verified,
            is_active=True,
        )
        db.add(user)
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=user.id,
                email=user.email,
                event_type="admin_user_created",
                success=True,
                detail=f"role={user.role} by {admin.id}",
            )
        )
        result_data = {
            "id": user.id,
            "email": user.email,
            "name": user.full_name,
            "role": user.role,
            "is_verified": user.is_verified,
            "is_active": user.is_active,
        }
    if getattr(request.app.state, "cache_service", None) is not None:
        request.app.state.cache_service.delete_prefix("vfit:auth:admin:")
    return SuccessResponse(data=result_data)


@router.patch("/users/{user_id}/role")
def admin_update_user_role(
    user_id: str,
    payload: AdminUserRoleInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("roles.write")),
):
    if user_id == admin.id and payload.role != "admin":
        raise AppException(400, "SELF_DEMOTION_FORBIDDEN", "Không thể tự hạ quyền quản trị của chính mình.")

    with request.app.state.sessions.begin() as db:
        actor = lock_and_recheck_admin(db, admin.id)
        if "roles.write" not in permissions_for_role(actor.role):
            raise AppException(403, "FORBIDDEN", "Quyền quản trị không còn hợp lệ.")
        target = db.get(UserRecord, user_id)
        if target is None:
            raise AppException(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.")

        if target.role == "admin" and payload.role != "admin":
            other_admins = int(
                db.scalar(
                    select(func.count(UserRecord.id)).where(
                        UserRecord.role == "admin",
                        UserRecord.is_active.is_(True),
                        UserRecord.id != target.id,
                    )
                )
                or 0
            )
            if other_admins == 0:
                raise AppException(400, "LAST_ADMIN_FORBIDDEN", "Hệ thống phải giữ lại ít nhất một quản trị viên đang hoạt động.")

        old_role = target.role
        target.role = payload.role
        target.updated_at = utc_now()
        db.flush()
        db.add(
            AuthAuditLogRecord(
                user_id=target.id,
                email=target.email,
                event_type="admin_user_role_changed",
                success=True,
                detail=f"role={old_role}->{payload.role} by {admin.id}",
            )
        )
        result_data = {
            "id": target.id,
            "email": target.email,
            "name": target.full_name,
            "role": target.role,
        }
    if getattr(request.app.state, "cache_service", None) is not None:
        request.app.state.cache_service.delete_prefix("vfit:auth:admin:")
    return SuccessResponse(data=result_data)
