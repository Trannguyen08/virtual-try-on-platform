"""Unit Test Suite cho Products API và Seed Data trong PostgreSQL."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.db.seed_products import SEED_PRODUCTS_CATALOG

client = TestClient(app)


@pytest.mark.fast
def test_list_products_endpoint():
    """Kiểm tra API lấy danh sách sản phẩm thời trang từ Database."""
    response = client.get("/api/v1/products")
    assert response.status_code == 200
    data = response.json()
    assert "data" in data
    products = data["data"]
    assert len(products) >= len(SEED_PRODUCTS_CATALOG)

    # Kiểm tra sản phẩm có đầy đủ Brand, Price, Size Chart
    first = products[0]
    assert "id" in first
    assert "brand" in first
    assert "size_chart" in first
    assert "stretch_factor" in first
    assert isinstance(first["size_chart"], dict)


@pytest.mark.fast
def test_filter_products_by_brand_and_category():
    """Kiểm tra lọc sản phẩm theo thương hiệu và danh mục."""
    # Lọc thương hiệu Coolmate
    res_coolmate = client.get("/api/v1/products?brand=Coolmate")
    assert res_coolmate.status_code == 200
    items = res_coolmate.json()["data"]
    assert len(items) >= 2
    for item in items:
        assert item["brand"] == "Coolmate"

    # Lọc danh mục Quần (pants)
    res_pants = client.get("/api/v1/products?category=pants")
    assert res_pants.status_code == 200
    pants_items = res_pants.json()["data"]
    for item in pants_items:
        assert item["category"] == "pants"


@pytest.mark.fast
def test_get_single_product_detail():
    """Kiểm tra API lấy chi tiết sản phẩm và bảng size chuẩn."""
    res = client.get("/api/v1/products/coolmate-compact-tee")
    assert res.status_code == 200
    p = res.json()["data"]
    assert p["id"] == "coolmate-compact-tee"
    assert p["brand"] == "Coolmate"
    assert p["stretch_factor"] == 1.25
    assert "M" in p["size_chart"]
    assert p["size_chart"]["M"]["bust"] == 98.0
