"""FastAPI Router cho Quản lý Sản phẩm Thời trang Thương mại (Products API).

Cung cấp các endpoint:
- GET /api/v1/products: Lấy danh sách sản phẩm thực tế từ PostgreSQL kèm Size Chart của từng hãng.
- GET /api/v1/products/{id}: Lấy chi tiết thông số sản phẩm, bảng size và độ co giãn vải.
"""

from typing import Annotated, Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.api.dependencies import get_db
from backend.db.models import ProductRecord
from backend.schemas.common import SuccessResponse


router = APIRouter(prefix="/products", tags=["products"])


class ProductResponseSchema(BaseModel):
    """Schema mô tả sản phẩm thời trang thương mại trả về cho Frontend."""
    id: str
    name: str
    brand: str
    category: str
    gender: str
    price: int
    original_price: Optional[int] = None
    material: str
    stretch_factor: float
    size_chart: Dict[str, Dict[str, float]]
    available_sizes: List[str]
    colors: List[Dict[str, str]]
    image_url: str
    asset_3d_id: Optional[str] = None
    fitting_mode: str
    description: Optional[str] = None


@router.get("", response_model=SuccessResponse[List[ProductResponseSchema]])
def list_products(
    db: Annotated[Session, Depends(get_db)],
    category: Optional[str] = Query(None, description="Lọc theo loại: t_shirt, shirt, pants, jacket"),
    brand: Optional[str] = Query(None, description="Lọc theo hãng: Coolmate, UNIQLO, Levi's, MakeHuman"),
    gender: Optional[str] = Query(None, description="Lọc theo giới tính: menswear, womenswear, unisex"),
) -> SuccessResponse[List[ProductResponseSchema]]:
    """Lấy danh sách sản phẩm thời trang từ PostgreSQL."""
    query = db.query(ProductRecord).filter(ProductRecord.is_active.is_(True))

    if category:
        query = query.filter(ProductRecord.category == category)
    if brand:
        query = query.filter(ProductRecord.brand == brand)
    if gender:
        query = query.filter(ProductRecord.gender.in_([gender, "unisex"]))

    records = query.order_by(ProductRecord.created_at.asc()).all()

    results: List[ProductResponseSchema] = [
        ProductResponseSchema(
            id=r.id,
            name=r.name,
            brand=r.brand,
            category=r.category,
            gender=r.gender,
            price=r.price,
            original_price=r.original_price,
            material=r.material,
            stretch_factor=r.stretch_factor,
            size_chart=r.size_chart,
            available_sizes=r.available_sizes,
            colors=r.colors,
            image_url=r.image_url,
            asset_3d_id=r.asset_3d_id,
            fitting_mode=r.fitting_mode,
            description=r.description,
        )
        for r in records
    ]

    return SuccessResponse(data=results)


@router.get("/{product_id}", response_model=SuccessResponse[ProductResponseSchema])
def get_product(
    product_id: str,
    db: Annotated[Session, Depends(get_db)],
) -> SuccessResponse[ProductResponseSchema]:
    """Lấy chi tiết sản phẩm theo ID."""
    record = db.query(ProductRecord).filter(ProductRecord.id == product_id, ProductRecord.is_active.is_(True)).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy sản phẩm có mã '{product_id}'",
        )

    return SuccessResponse(
        data=ProductResponseSchema(
            id=record.id,
            name=record.name,
            brand=record.brand,
            category=record.category,
            gender=record.gender,
            price=record.price,
            original_price=record.original_price,
            material=record.material,
            stretch_factor=record.stretch_factor,
            size_chart=record.size_chart,
            available_sizes=record.available_sizes,
            colors=record.colors,
            image_url=record.image_url,
            asset_3d_id=record.asset_3d_id,
            fitting_mode=record.fitting_mode,
            description=record.description,
        )
    )
