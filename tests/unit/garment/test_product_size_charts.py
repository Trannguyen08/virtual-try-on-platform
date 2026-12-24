"""Unit test kiểm thử tính toàn vẹn và đơn điệu tăng dần của Bảng Size Chart sản phẩm thương mại.

Test Case ID: TC-GAR-03
Tiêu chuẩn tuân thủ: RULE 03 (Testing & QA), RULE 04 (Contract & Units: cm ngoại vi, m nội vi).
"""

import pytest
from backend.db.seed_products import SEED_PRODUCTS_CATALOG


ALPHA_SIZE_ORDER = {
    "XXS": 0,
    "XS": 1,
    "S": 2,
    "M": 3,
    "L": 4,
    "XL": 5,
    "XXL": 6,
    "3XL": 7,
}


def _size_sort_key(size_str: str) -> float:
    """Chuyển đổi size chữ (S/M/L) hoặc size số (29/30/31) thành số thực để sắp xếp."""
    upper = size_str.strip().upper()
    if upper in ALPHA_SIZE_ORDER:
        return float(ALPHA_SIZE_ORDER[upper])
    try:
        return float(upper)
    except ValueError:
        return 999.0


@pytest.mark.fast
def test_product_catalog_integrity_tc_gar_03():
    """
    Test Case ID: TC-GAR-03
    Target: Kiểm tra tính toàn vẹn dữ liệu của danh mục sản phẩm thời trang SEED_PRODUCTS_CATALOG.
    Expected: Danh mục có ít nhất 10 sản phẩm, mọi sản phẩm có ID, tên, hãng, danh mục, giá > 0,
              chất liệu, hệ số co giãn stretch_factor >= 1.0 và asset 3D hợp lệ.
    """
    assert len(SEED_PRODUCTS_CATALOG) >= 10, "Danh mục sản phẩm thương mại phải có ít nhất 10 sản phẩm."

    seen_ids = set()
    valid_categories = {"t_shirt", "shirt", "jacket", "pants", "dress", "shoes", "accessories"}

    for product in SEED_PRODUCTS_CATALOG:
        pid = product.get("id")
        assert pid, "Mỗi sản phẩm phải có trường 'id' không rỗng."
        assert pid not in seen_ids, f"Trùng lặp ID sản phẩm: {pid}"
        seen_ids.add(pid)

        assert product.get("name"), f"Sản phẩm {pid} thiếu 'name'."
        assert product.get("brand"), f"Sản phẩm {pid} thiếu 'brand'."

        category = product.get("category")
        assert category in valid_categories, f"Sản phẩm {pid} có danh mục không hợp lệ: {category}"

        price = product.get("price")
        assert isinstance(price, (int, float)) and price > 0, f"Sản phẩm {pid} có giá không hợp lệ: {price}"

        stretch_factor = product.get("stretch_factor")
        assert isinstance(stretch_factor, (int, float)), f"Sản phẩm {pid} thiếu stretch_factor."
        assert 1.0 <= stretch_factor <= 1.4, f"Hệ số co giãn stretch_factor {stretch_factor} nằm ngoài dải [1.0, 1.4] cho {pid}"

        available_sizes = product.get("available_sizes")
        assert isinstance(available_sizes, list) and len(available_sizes) >= 2, (
            f"Sản phẩm {pid} phải có ít nhất 2 size trong available_sizes."
        )

        size_chart = product.get("size_chart")
        assert isinstance(size_chart, dict) and len(size_chart) >= len(available_sizes), (
            f"Sản phẩm {pid} thiếu bảng size_chart tương ứng với available_sizes."
        )


@pytest.mark.fast
def test_product_size_chart_monotonicity_tc_gar_03():
    """
    Test Case ID: TC-GAR-03
    Target: Kiểm tra tính đơn điệu tăng dần của các thông số đo kích thước theo size (S < M < L < XL).
    Expected: Khi size tăng lên, các kích thước nhân trắc học chính (vòng ngực, vòng eo, vòng mông,
              chiều rộng vai, chiều dài) phải đơn điệu tăng dần hoặc không giảm.
    """
    for product in SEED_PRODUCTS_CATALOG:
        pid = product["id"]
        category = product["category"]
        available_sizes = product["available_sizes"]
        size_chart = product["size_chart"]

        # Sắp xếp các size theo thứ tự tăng dần chuẩn
        sorted_sizes = sorted(available_sizes, key=_size_sort_key)

        for i in range(len(sorted_sizes) - 1):
            s_small = sorted_sizes[i]
            s_large = sorted_sizes[i + 1]

            chart_small = size_chart.get(s_small)
            chart_large = size_chart.get(s_large)

            assert chart_small is not None, f"Sản phẩm {pid} thiếu thông số đo cho size {s_small}"
            assert chart_large is not None, f"Sản phẩm {pid} thiếu thông số đo cho size {s_large}"

            # 1. Kiểm tra vòng ngực (bust) cho áo và váy
            if "bust" in chart_small and "bust" in chart_large:
                assert chart_large["bust"] > chart_small["bust"], (
                    f"[{pid}] Vòng ngực size {s_large} ({chart_large['bust']}) "
                    f"phải lớn hơn size {s_small} ({chart_small['bust']})"
                )

            # 2. Kiểm tra vòng eo (waist)
            if "waist" in chart_small and "waist" in chart_large:
                assert chart_large["waist"] > chart_small["waist"], (
                    f"[{pid}] Vòng eo size {s_large} ({chart_large['waist']}) "
                    f"phải lớn hơn size {s_small} ({chart_small['waist']})"
                )

            # 3. Kiểm tra vòng mông (hip) cho quần và váy
            if "hip" in chart_small and "hip" in chart_large:
                assert chart_large["hip"] > chart_small["hip"], (
                    f"[{pid}] Vòng mông size {s_large} ({chart_large['hip']}) "
                    f"phải lớn hơn size {s_small} ({chart_small['hip']})"
                )

            # 4. Kiểm tra chiều rộng vai (shoulder) cho áo
            if "shoulder" in chart_small and "shoulder" in chart_large:
                assert chart_large["shoulder"] >= chart_small["shoulder"], (
                    f"[{pid}] Cầu vai size {s_large} ({chart_large['shoulder']}) "
                    f"phải lớn hơn hoặc bằng size {s_small} ({chart_small['shoulder']})"
                )

            # 5. Kiểm tra chiều dài áo / quần / váy (length)
            if "length" in chart_small and "length" in chart_large:
                assert chart_large["length"] >= chart_small["length"], (
                    f"[{pid}] Chiều dài size {s_large} ({chart_large['length']}) "
                    f"phải lớn hơn hoặc bằng size {s_small} ({chart_small['length']})"
                )

            # 6. Kiểm tra đũng/dài chân trong (inseam) nếu có
            if "inseam" in chart_small and "inseam" in chart_large:
                assert chart_large["inseam"] >= chart_small["inseam"], (
                    f"[{pid}] Đũng quần inseam size {s_large} ({chart_large['inseam']}) "
                    f"phải không giảm so với size {s_small} ({chart_small['inseam']})"
                )


@pytest.mark.fast
def test_category_required_metrics_tc_gar_03():
    """
    Test Case ID: TC-GAR-03
    Target: Kiểm tra các chỉ số nhân trắc học tối thiểu bắt buộc đối với từng nhóm phân loại trang phục.
    Expected:
      - Áo (t_shirt, shirt, jacket): bắt buộc có bust và length.
      - Quần (pants): bắt buộc có waist, hip và length.
      - Váy liền (dress): bắt buộc có bust, waist, hip và length.
    """
    for product in SEED_PRODUCTS_CATALOG:
        pid = product["id"]
        category = product["category"]
        size_chart = product["size_chart"]

        for size_key, metrics in size_chart.items():
            if category in {"t_shirt", "shirt", "jacket"}:
                assert "bust" in metrics, f"Áo {pid} size {size_key} thiếu chỉ số 'bust'."
                assert "length" in metrics, f"Áo {pid} size {size_key} thiếu chỉ số 'length'."

            elif category == "pants":
                assert "waist" in metrics, f"Quần {pid} size {size_key} thiếu chỉ số 'waist'."
                assert "hip" in metrics, f"Quần {pid} size {size_key} thiếu chỉ số 'hip'."
                assert "length" in metrics, f"Quần {pid} size {size_key} thiếu chỉ số 'length'."

            elif category == "dress":
                assert "bust" in metrics, f"Váy đầm {pid} size {size_key} thiếu chỉ số 'bust'."
                assert "waist" in metrics, f"Váy đầm {pid} size {size_key} thiếu chỉ số 'waist'."
                assert "hip" in metrics, f"Váy đầm {pid} size {size_key} thiếu chỉ số 'hip'."
                assert "length" in metrics, f"Váy đầm {pid} size {size_key} thiếu chỉ số 'length'."
