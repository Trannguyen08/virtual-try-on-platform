"""Database-backed user favorites (wishlist) endpoints."""
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, select

from backend.api.dependencies import get_current_user
from backend.core.errors import AppException
from backend.db.models import ProductRecord, UserFavoriteRecord, UserRecord, utc_now
from backend.schemas.common import SuccessResponse

router = APIRouter(prefix="/favorites", tags=["favorites"])


def _user_favorite_ids(db, user_id: str) -> list[str]:
    rows = db.scalars(
        select(UserFavoriteRecord.product_id)
        .join(ProductRecord, ProductRecord.id == UserFavoriteRecord.product_id)
        .where(UserFavoriteRecord.user_id == user_id)
        .order_by(UserFavoriteRecord.created_at.desc())
    )
    return list(rows)


@router.get("")
def list_favorites(request: Request, user: UserRecord = Depends(get_current_user)):
    with request.app.state.sessions() as db:
        ids = _user_favorite_ids(db, user.id)
        return SuccessResponse(data={"product_ids": ids, "count": len(ids)})


@router.post("/{product_id}")
def add_favorite(product_id: str, request: Request, user: UserRecord = Depends(get_current_user)):
    with request.app.state.sessions.begin() as db:
        product = db.scalar(select(ProductRecord).where(ProductRecord.id == product_id))
        if product is None:
            raise AppException(404, "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm.")
        existing = db.scalar(
            select(UserFavoriteRecord).where(
                UserFavoriteRecord.user_id == user.id,
                UserFavoriteRecord.product_id == product_id,
            )
        )
        if existing is None:
            db.add(
                UserFavoriteRecord(
                    id=str(uuid4()),
                    user_id=user.id,
                    product_id=product_id,
                    created_at=utc_now(),
                )
            )
            db.flush()
        ids = _user_favorite_ids(db, user.id)
        return SuccessResponse(
            data={"product_id": product_id, "is_favorite": True, "product_ids": ids, "count": len(ids)}
        )


@router.delete("/{product_id}")
def remove_favorite(product_id: str, request: Request, user: UserRecord = Depends(get_current_user)):
    with request.app.state.sessions.begin() as db:
        db.execute(
            delete(UserFavoriteRecord).where(
                UserFavoriteRecord.user_id == user.id,
                UserFavoriteRecord.product_id == product_id,
            )
        )
        db.flush()
        ids = _user_favorite_ids(db, user.id)
        return SuccessResponse(
            data={"product_id": product_id, "is_favorite": False, "product_ids": ids, "count": len(ids)}
        )


@router.post("/{product_id}/toggle")
def toggle_favorite(product_id: str, request: Request, user: UserRecord = Depends(get_current_user)):
    with request.app.state.sessions.begin() as db:
        product = db.scalar(select(ProductRecord).where(ProductRecord.id == product_id))
        if product is None:
            raise AppException(404, "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm.")
        existing = db.scalar(
            select(UserFavoriteRecord).where(
                UserFavoriteRecord.user_id == user.id,
                UserFavoriteRecord.product_id == product_id,
            )
        )
        if existing is not None:
            db.delete(existing)
            is_fav = False
        else:
            db.add(
                UserFavoriteRecord(
                    id=str(uuid4()),
                    user_id=user.id,
                    product_id=product_id,
                    created_at=utc_now(),
                )
            )
            is_fav = True
        db.flush()
        ids = _user_favorite_ids(db, user.id)
        return SuccessResponse(
            data={"product_id": product_id, "is_favorite": is_fav, "product_ids": ids, "count": len(ids)}
        )
