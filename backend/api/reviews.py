"""Product reviews API for customers, product pages, and admin moderation."""
import math
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select

from backend.api.dependencies import get_current_user, require_admin
from backend.core.errors import AppException
from backend.db.models import (
    OrderItemRecord,
    OrderRecord,
    ProductRecord,
    ProductReviewRecord,
    ProductVariantRecord,
    UserRecord,
    utc_now,
)
from backend.schemas.common import SuccessResponse

router = APIRouter(tags=["reviews"])


class CreateReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    product_id: str = Field(min_length=1, max_length=36)
    order_id: str = Field(min_length=1, max_length=36)
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=1500)


class AdminToggleReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_hidden: bool


@router.get("/products/{product_id}/reviews")
def list_product_reviews(
    product_id: str,
    request: Request,
    rating: int | None = Query(default=None, ge=1, le=5),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=5, ge=1, le=50),
):
    with request.app.state.sessions() as db:
        base_filter = [
            ProductReviewRecord.product_id == product_id,
            ProductReviewRecord.is_hidden.is_(False),
        ]

        # Overall rating summary across all non-hidden reviews of this product
        summary_rows = db.execute(
            select(ProductReviewRecord.rating, func.count(ProductReviewRecord.id))
            .where(*base_filter)
            .group_by(ProductReviewRecord.rating)
        ).all()
        rating_counts = {str(star): 0 for star in range(1, 6)}
        total_all = 0
        rating_sum = 0
        for star, cnt in summary_rows:
            rating_counts[str(star)] = int(cnt)
            total_all += int(cnt)
            rating_sum += int(star) * int(cnt)
        avg_rating = round(rating_sum / total_all, 1) if total_all > 0 else 0.0

        stmt = (
            select(ProductReviewRecord, UserRecord)
            .join(UserRecord, UserRecord.id == ProductReviewRecord.user_id)
            .where(*base_filter)
        )
        if rating is not None:
            stmt = stmt.where(ProductReviewRecord.rating == rating)

        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        total_pages = max(1, math.ceil(total / page_size))
        rows = db.execute(
            stmt.order_by(ProductReviewRecord.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        items = [
            {
                "id": rev.id,
                "product_id": rev.product_id,
                "order_id": rev.order_id,
                "user_id": rev.user_id,
                "user_name": u.full_name,
                "user_avatar": u.avatar_url,
                "rating": rev.rating,
                "comment": rev.comment,
                "created_at": rev.created_at,
                "updated_at": rev.updated_at,
            }
            for rev, u in rows
        ]

        return SuccessResponse(
            data={
                "items": items,
                "total": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
                "average_rating": avg_rating,
                "total_reviews": total_all,
                "rating_counts": rating_counts,
            }
        )


@router.post("/reviews", status_code=201)
def create_review(
    payload: CreateReviewInput,
    request: Request,
    user: UserRecord = Depends(get_current_user),
):
    with request.app.state.sessions.begin() as db:
        order = db.scalar(
            select(OrderRecord).where(
                OrderRecord.id == payload.order_id,
                OrderRecord.user_id == user.id,
            )
        )
        if order is None:
            raise AppException(404, "ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.")
        if order.order_status != "delivered":
            raise AppException(
                409,
                "ORDER_NOT_DELIVERED",
                "Chỉ có thể đánh giá sản phẩm sau khi đơn hàng đã giao thành công.",
            )

        matched_item = db.scalar(
            select(OrderItemRecord.id)
            .join(ProductVariantRecord, ProductVariantRecord.id == OrderItemRecord.variant_id)
            .where(
                OrderItemRecord.order_id == order.id,
                ProductVariantRecord.product_id == payload.product_id,
            )
        )
        if matched_item is None:
            raise AppException(
                404,
                "PRODUCT_NOT_IN_ORDER",
                "Sản phẩm này không nằm trong đơn hàng đã chọn.",
            )

        existing = db.scalar(
            select(ProductReviewRecord).where(
                ProductReviewRecord.user_id == user.id,
                ProductReviewRecord.product_id == payload.product_id,
                ProductReviewRecord.order_id == payload.order_id,
            )
        )
        now = utc_now()
        if existing is not None:
            existing.rating = payload.rating
            existing.comment = payload.comment
            existing.updated_at = now
            review = existing
        else:
            review = ProductReviewRecord(
                id=str(uuid4()),
                user_id=user.id,
                product_id=payload.product_id,
                order_id=payload.order_id,
                rating=payload.rating,
                comment=payload.comment,
                is_hidden=False,
                created_at=now,
                updated_at=now,
            )
            db.add(review)
        db.flush()

        return SuccessResponse(
            data={
                "id": review.id,
                "product_id": review.product_id,
                "order_id": review.order_id,
                "rating": review.rating,
                "comment": review.comment,
                "created_at": review.created_at,
                "updated_at": review.updated_at,
            }
        )


@router.get("/reviews/me")
def list_my_reviews(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    user: UserRecord = Depends(get_current_user),
):
    with request.app.state.sessions() as db:
        stmt = (
            select(ProductReviewRecord, ProductRecord, OrderRecord)
            .join(ProductRecord, ProductRecord.id == ProductReviewRecord.product_id)
            .join(OrderRecord, OrderRecord.id == ProductReviewRecord.order_id)
            .where(ProductReviewRecord.user_id == user.id)
        )
        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        total_pages = max(1, math.ceil(total / page_size))
        rows = db.execute(
            stmt.order_by(ProductReviewRecord.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        return SuccessResponse(
            data={
                "items": [
                    {
                        "id": rev.id,
                        "product_id": rev.product_id,
                        "product_name": prod.name,
                        "product_image": prod.image_url,
                        "order_id": rev.order_id,
                        "order_number": ord_rec.order_number,
                        "rating": rev.rating,
                        "comment": rev.comment,
                        "is_hidden": rev.is_hidden,
                        "created_at": rev.created_at,
                        "updated_at": rev.updated_at,
                    }
                    for rev, prod, ord_rec in rows
                ],
                "total": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
            }
        )


@router.get("/admin/reviews")
def admin_list_reviews(
    request: Request,
    search: str | None = Query(default=None),
    rating: int | None = Query(default=None, ge=1, le=5),
    product_id: str | None = Query(default=None),
    user_id: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _: UserRecord = Depends(require_admin),
):
    with request.app.state.sessions() as db:
        stmt = (
            select(ProductReviewRecord, UserRecord, ProductRecord, OrderRecord)
            .join(UserRecord, UserRecord.id == ProductReviewRecord.user_id)
            .join(ProductRecord, ProductRecord.id == ProductReviewRecord.product_id)
            .join(OrderRecord, OrderRecord.id == ProductReviewRecord.order_id)
        )
        if rating is not None:
            stmt = stmt.where(ProductReviewRecord.rating == rating)
        if product_id:
            stmt = stmt.where(ProductReviewRecord.product_id == product_id)
        if user_id:
            stmt = stmt.where(ProductReviewRecord.user_id == user_id)
        if search and search.strip():
            pattern = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    ProductRecord.name.ilike(pattern),
                    UserRecord.full_name.ilike(pattern),
                    UserRecord.email.ilike(pattern),
                    ProductReviewRecord.comment.ilike(pattern),
                    OrderRecord.order_number.ilike(pattern),
                )
            )

        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        total_pages = max(1, math.ceil(total / page_size))
        rows = db.execute(
            stmt.order_by(ProductReviewRecord.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        return SuccessResponse(
            data={
                "items": [
                    {
                        "id": rev.id,
                        "product_id": rev.product_id,
                        "product_name": prod.name,
                        "product_image": prod.image_url,
                        "user_id": rev.user_id,
                        "user_name": u.full_name,
                        "user_email": u.email,
                        "order_id": rev.order_id,
                        "order_number": ord_rec.order_number,
                        "rating": rev.rating,
                        "comment": rev.comment,
                        "is_hidden": rev.is_hidden,
                        "created_at": rev.created_at,
                        "updated_at": rev.updated_at,
                    }
                    for rev, u, prod, ord_rec in rows
                ],
                "total": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
            }
        )


@router.patch("/admin/reviews/{review_id}")
def admin_update_review(
    review_id: str,
    payload: AdminToggleReviewInput,
    request: Request,
    _: UserRecord = Depends(require_admin),
):
    with request.app.state.sessions.begin() as db:
        review = db.scalar(select(ProductReviewRecord).where(ProductReviewRecord.id == review_id))
        if review is None:
            raise AppException(404, "REVIEW_NOT_FOUND", "Không tìm thấy đánh giá.")
        review.is_hidden = payload.is_hidden
        review.updated_at = utc_now()
        db.flush()
        return SuccessResponse(data={"id": review.id, "is_hidden": review.is_hidden})


@router.delete("/admin/reviews/{review_id}")
def admin_delete_review(
    review_id: str,
    request: Request,
    _: UserRecord = Depends(require_admin),
):
    with request.app.state.sessions.begin() as db:
        review = db.scalar(select(ProductReviewRecord).where(ProductReviewRecord.id == review_id))
        if review is None:
            raise AppException(404, "REVIEW_NOT_FOUND", "Không tìm thấy đánh giá.")
        db.delete(review)
        db.flush()
        return SuccessResponse(data={"deleted": True, "id": review_id})
