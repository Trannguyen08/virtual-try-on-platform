"""Unit Test Suite cho Mô hình Khuyến nghị Kích cỡ Động (DynamicSizeAdvisor).

Kiểm tra toàn diện 4 trụ cột của Dynamic Size Advisor:
1. AnthropometricEstimator: Chuyển đổi Chiều cao/Cân nặng -> Số đo 4 vòng, tính BMI, và Fall-forward khi có số đo 3D M1.
2. GarmentDimensionPredictor: Dự đoán dải thông số trang phục lý tưởng theo phong cách (Regular, Slim, Oversized).
3. DynamicSizeMatcher: Khớp kích cỡ linh hoạt với bất kỳ bảng size nào (kể cả bảng size số 1, 2, 3 của Local Brand).
4. DynamicSizeAdvisor: Luồng tích hợp End-to-End toàn diện.
"""

import pytest
import numpy as np

from ai.models.dynamic_size_advisor import (
    AnthropometricEstimator,
    GarmentDimensionPredictor,
    DynamicSizeMatcher,
    DynamicSizeAdvisor,
    DEFAULT_GARMENT_SIZE_CHART,
)


# ==============================================================================
# 1. ANTHROPOMETRIC ESTIMATOR TESTS
# ==============================================================================
@pytest.mark.fast
def test_anthropometric_estimator_bmi_calculation():
    """Kiểm tra tính toán chỉ số BMI và phân loại thể trạng."""
    bmi_normal, cat_normal = AnthropometricEstimator.compute_bmi(height_cm=170.0, weight_kg=65.0)
    assert 22.0 <= bmi_normal <= 23.0
    assert "Cân đối" in cat_normal or "Normal" in cat_normal

    bmi_thin, cat_thin = AnthropometricEstimator.compute_bmi(height_cm=175.0, weight_kg=50.0)
    assert bmi_thin < 18.5
    assert "Gầy" in cat_thin

    bmi_over, cat_over = AnthropometricEstimator.compute_bmi(height_cm=165.0, weight_kg=80.0)
    assert bmi_over > 25.0
    assert "Plus-size" in cat_over or "Đậm người" in cat_over


@pytest.mark.fast
def test_anthropometric_estimator_gender_differences():
    """Kiểm tra ước lượng số đo có sự phân hóa theo giới tính."""
    male_profile = AnthropometricEstimator.estimate_measurements(
        height_cm=170.0,
        weight_kg=65.0,
        gender="male",
    )
    female_profile = AnthropometricEstimator.estimate_measurements(
        height_cm=170.0,
        weight_kg=65.0,
        gender="female",
    )

    # Nam giới thường có vai và ngực rộng hơn ở cùng chiều cao/cân nặng
    assert male_profile["shoulder"] > female_profile["shoulder"]
    # Nữ giới có tỷ lệ hông trên eo lớn hơn
    female_hip_waist_ratio = female_profile["hip"] / female_profile["waist"]
    male_hip_waist_ratio = male_profile["hip"] / male_profile["waist"]
    assert female_hip_waist_ratio > male_hip_waist_ratio


@pytest.mark.fast
def test_anthropometric_estimator_fall_forward_exact_mesh():
    """Kiểm tra cơ chế Fall-forward: Số đo từ 3D Mesh M1 ghi đè hoàn toàn công thức ước lượng."""
    exact_3d = {
        "bust": 95.0,
        "waist": 78.0,
        "hip": 100.0,
        "shoulder": 43.5,
    }

    profile = AnthropometricEstimator.estimate_measurements(
        height_cm=170.0,
        weight_kg=65.0,
        exact_measurements=exact_3d,
    )

    assert profile["source"] == "exact_3d_mesh"
    assert profile["bust"] == 95.0
    assert profile["waist"] == 78.0
    assert profile["hip"] == 100.0
    assert profile["shoulder"] == 43.5


# ==============================================================================
# 2. GARMENT DIMENSION PREDICTOR TESTS
# ==============================================================================
@pytest.mark.fast
def test_garment_dimension_predictor_regular_fit():
    """Kiểm tra dải thông số áo lý tưởng cho phong cách Regular Fit."""
    body = {"bust": 92.0, "waist": 74.0, "shoulder": 42.0, "height": 170.0}
    target = GarmentDimensionPredictor.predict_target_range(body, fit_preference="regular")

    assert target["fit_preference"] == "regular"
    # Dải ngực áo: 92 + [4.0, 9.0] -> [96.0, 101.0], tối ưu 98.0
    assert target["target_bust_range_cm"]["min"] == pytest.approx(96.0, abs=0.2)
    assert target["target_bust_range_cm"]["optimal"] == pytest.approx(98.0, abs=0.2)
    assert target["target_bust_range_cm"]["max"] == pytest.approx(101.0, abs=0.2)
    assert target["recommended_ease_cm"] == 6.0


@pytest.mark.fast
def test_garment_dimension_predictor_styles_comparison():
    """Kiểm tra sự khác biệt giữa các phong cách Slim Fit, Regular và Oversized."""
    body = {"bust": 92.0, "waist": 74.0, "shoulder": 42.0, "height": 170.0}

    slim = GarmentDimensionPredictor.predict_target_range(body, fit_preference="slim")
    regular = GarmentDimensionPredictor.predict_target_range(body, fit_preference="regular")
    oversized = GarmentDimensionPredictor.predict_target_range(body, fit_preference="oversized")

    # Ngực áo Oversized > Regular > Slim
    assert oversized["target_bust_range_cm"]["optimal"] > regular["target_bust_range_cm"]["optimal"]
    assert regular["target_bust_range_cm"]["optimal"] > slim["target_bust_range_cm"]["optimal"]

    # Độ chênh vai áo Oversized cũng rộng hơn đáng kể (vai trễ)
    assert oversized["target_shoulder_range_cm"]["optimal"] > regular["target_shoulder_range_cm"]["optimal"]


# ==============================================================================
# 3. DYNAMIC SIZE MATCHER TESTS
# ==============================================================================
@pytest.mark.fast
def test_dynamic_size_matcher_standard_tshirt_chart():
    """Kiểm tra khớp kích cỡ với bảng size tiêu chuẩn S, M, L, XL."""
    body = {"bust": 92.0, "waist": 74.0, "shoulder": 42.0}

    res = DynamicSizeMatcher.match_size_chart(
        body_measurements=body,
        size_chart=DEFAULT_GARMENT_SIZE_CHART,
        fit_preference="regular",
    )

    # Áo Size M ngực 98cm -> Ease +6.0cm là lựa chọn hoàn hảo
    assert res["recommended_size"] == "M"
    assert res["actual_bust_ease_cm"] == 6.0
    assert res["confidence"] >= 0.90
    assert len(res["all_sizes_analysis"]) == 4

    # Kiểm tra phân tích từng size
    analysis_map = {item["size"]: item for item in res["all_sizes_analysis"]}
    assert analysis_map["S"]["bust_ease_cm"] == -2.0
    assert analysis_map["S"]["is_wearable"] is False  # Chật ngực
    assert analysis_map["M"]["is_recommended"] is True


@pytest.mark.fast
def test_dynamic_size_matcher_non_standard_local_brand_chart():
    """Kiểm tra khớp kích cỡ với bảng size phi tiêu chuẩn (Size 1, Size 2, Size 3 của Local Brand)."""
    local_brand_chart = {
        "Size 1 (Fit gọn)": {"bust": 94.0, "length": 69.0, "shoulder": 43.0},
        "Size 2 (Vừa vặn)": {"bust": 100.0, "length": 72.0, "shoulder": 46.0},
        "Size 3 (Form rộng)": {"bust": 108.0, "length": 75.0, "shoulder": 49.0},
    }

    body = {"bust": 93.0, "waist": 75.0, "shoulder": 42.0}

    # Phong cách Regular (cần ease khoảng +6cm): 93 + 6 = 99 -> Gần Size 2 (ngực 100, ease +7cm) nhất
    res_regular = DynamicSizeMatcher.match_size_chart(
        body_measurements=body,
        size_chart=local_brand_chart,
        fit_preference="regular",
    )
    assert res_regular["recommended_size"] == "Size 2 (Vừa vặn)"
    assert res_regular["actual_bust_ease_cm"] == 7.0

    # Nếu người dùng muốn mặc Streetwear Oversized (cần ease khoảng +14cm): 93 + 14 = 107 -> Chọn Size 3 (108cm)
    res_oversized = DynamicSizeMatcher.match_size_chart(
        body_measurements=body,
        size_chart=local_brand_chart,
        fit_preference="oversized",
    )
    assert res_oversized["recommended_size"] == "Size 3 (Form rộng)"
    assert res_oversized["actual_bust_ease_cm"] == 15.0


# ==============================================================================
# 4. UNIFIED DYNAMIC SIZE ADVISOR END-TO-END TESTS
# ==============================================================================
@pytest.mark.fast
def test_dynamic_size_advisor_end_to_end_cold_start():
    """Kiểm tra kịch bản Cold-Start: Người dùng chỉ nhập Chiều cao 170cm và Cân nặng 65kg."""
    advisor = DynamicSizeAdvisor()
    result = advisor.advise(
        height_cm=170.0,
        weight_kg=65.0,
        gender="male",
        fit_preference="regular",
    )

    assert result["status"] == "success"
    # Kiểm tra hồ sơ vóc dáng ước lượng
    profile = result["body_profile"]
    assert profile["source"] == "anthropometric_estimation"
    assert 88.0 <= profile["bust"] <= 95.0

    # Kiểm tra dải kích thước mục tiêu
    target = result["target_garment_dimension_range"]
    assert target["recommended_ease_cm"] == 6.0

    # Kiểm tra đề xuất cuối cùng
    rec = result["recommendation"]
    assert rec["recommended_size"] in ["S", "M", "L"]
    assert rec["confidence"] > 0.70
    assert "Đề xuất" in rec["reason"]


@pytest.mark.fast
def test_dynamic_size_advisor_end_to_end_with_exact_3d_measurements():
    """Kiểm tra kịch bản đã có kết quả đo 3D từ Module M1 (Ngực 92cm, Eo 74cm)."""
    advisor = DynamicSizeAdvisor()
    exact_3d_body = {
        "bust": 92.0,
        "waist": 74.0,
        "hip": 96.0,
        "shoulder": 42.0,
        "height": 170.0,
    }

    result = advisor.advise(
        height_cm=170.0,
        weight_kg=65.0,
        body_measurements=exact_3d_body,
        fit_preference="regular",
    )

    assert result["body_profile"]["source"] == "exact_3d_mesh"
    assert result["body_profile"]["bust"] == 92.0

    # Với ngực 92.0cm, bảng size tiêu chuẩn bắt buộc phải đề xuất Size M
    assert result["recommendation"]["recommended_size"] == "M"
    assert result["recommendation"]["actual_bust_ease_cm"] == 6.0
    assert result["recommendation"]["confidence"] >= 0.95


@pytest.mark.fast
def test_size_recommender_advise_dynamic_bridge():
    """Kiểm tra gọi DynamicSizeAdvisor thông qua wrapper SizeRecommender."""
    from ai.models.size_recommender import SizeRecommender
    recommender = SizeRecommender()
    res = recommender.advise_dynamic(
        height_cm=170.0,
        weight_kg=65.0,
        fit_preference="oversized",
    )
    assert res["status"] == "success"
    assert res["target_garment_dimension_range"]["fit_preference"] == "oversized"
    assert "recommendation" in res


@pytest.mark.fast
def test_garment_category_shirt_vs_tshirt():
    """Kiểm tra sự khác biệt giữa Áo thun (co giãn) và Áo sơ mi (không co giãn)."""
    advisor = DynamicSizeAdvisor()
    body = {"bust": 92.0, "waist": 74.0, "hip": 96.0, "shoulder": 42.0, "height": 170.0}

    shirt_chart = {
        "Size 38 (S)": {"bust": 94.0, "length": 71.0, "shoulder": 42.0},
        "Size 39 (M)": {"bust": 98.0, "length": 72.0, "shoulder": 44.0},
        "Size 40 (L)": {"bust": 102.0, "length": 74.0, "shoulder": 46.0},
        "Size 41 (XL)": {"bust": 108.0, "length": 76.0, "shoulder": 48.0},
    }

    # Với Áo sơ mi: Ease +2.0cm (Size 38) bị coi là Too Tight do vải dệt thoi không co giãn
    res_shirt = advisor.advise(
        body_measurements=body,
        size_chart=shirt_chart,
        fit_preference="regular",
        garment_category="shirt",
    )
    analysis = {item["size"]: item for item in res_shirt["recommendation"]["all_sizes_analysis"]}
    assert analysis["Size 38 (S)"]["is_wearable"] is False
    assert res_shirt["recommendation"]["recommended_size"] in ["Size 39 (M)", "Size 40 (L)"]

    # Với Áo thun: Ease +2.0cm (Size S) là Slim Fit hoàn toàn mặc được
    tshirt_chart = {
        "S": {"bust": 94.0, "length": 68.0, "shoulder": 42.0},
        "M": {"bust": 98.0, "length": 70.0, "shoulder": 44.0},
    }
    res_tshirt = advisor.advise(
        body_measurements=body,
        size_chart=tshirt_chart,
        fit_preference="slim",
        garment_category="tshirt",
    )
    tshirt_analysis = {item["size"]: item for item in res_tshirt["recommendation"]["all_sizes_analysis"]}
    assert tshirt_analysis["S"]["is_wearable"] is True


# ==============================================================================
# SPRINT 1: BODY SHAPE & CONFIDENCE SCORING TESTS
# ==============================================================================
@pytest.mark.fast
def test_anthropometric_estimator_body_shapes():
    """Kiểm tra sự dịch chuyển số đo theo từng dáng người (Body Shapes)."""
    h, w = 175.0, 75.0
    balanced = AnthropometricEstimator.estimate_measurements(h, w, gender="male", body_shape="balanced")
    athletic = AnthropometricEstimator.estimate_measurements(h, w, gender="male", body_shape="athletic")
    apple = AnthropometricEstimator.estimate_measurements(h, w, gender="male", body_shape="apple")

    # Người có bụng bia (apple/potbelly) có vòng eo lớn hơn hẳn người cân đối
    assert apple["waist"] > balanced["waist"] + 5.0
    # Người tập gym (athletic/inverted_triangle) có vai và ngực rộng hơn, eo gọn hơn
    assert athletic["shoulder"] > balanced["shoulder"]
    assert athletic["bust"] > balanced["bust"]
    assert athletic["waist"] < balanced["waist"]


@pytest.mark.fast
def test_anthropometric_estimator_inseam_and_confidence():
    """Kiểm tra tính năng ước lượng inseam và phân cấp độ tin cậy (Confidence Breakdown)."""
    # 1. Chỉ có Chiều cao + Cân nặng
    res_minimal = AnthropometricEstimator.estimate_measurements(170.0, 65.0, gender="male")
    assert "inseam" in res_minimal
    assert 70.0 <= res_minimal["inseam"] <= 76.0
    assert res_minimal["overall_confidence_score"] == 65.0
    assert res_minimal["overall_confidence_level"] == "medium"
    assert res_minimal["measurements_detail"]["bust"]["source"] == "estimated"

    # 2. Có thêm dáng người (Body Shape) -> Confidence tăng lên 75
    res_shape = AnthropometricEstimator.estimate_measurements(170.0, 65.0, gender="male", body_shape="apple")
    assert res_shape["overall_confidence_score"] == 75.0

    # 3. Khách tự nhập thêm vòng eo thật (Measured Override) -> Confidence vòng eo đạt 98%, điểm tổng tăng
    res_custom = AnthropometricEstimator.estimate_measurements(
        170.0, 65.0, gender="male", body_shape="apple", exact_measurements={"waist": 85.0}
    )
    assert res_custom["overall_confidence_score"] > 75.0
    assert res_custom["measurements_detail"]["waist"]["source"] == "measured"
    assert res_custom["measurements_detail"]["waist"]["confidence"] == 98.0


# ==============================================================================
# SPRINT 2: STRETCH FACTOR, PANTS & FIT SCORE TESTS
# ==============================================================================
@pytest.mark.fast
def test_stretch_factor_impact_on_wearability():
    """Kiểm tra vải co giãn (stretch_factor 1.2) cho phép mặc ôm body hơn vải không dãn (1.0)."""
    advisor = DynamicSizeAdvisor()
    body = {"bust": 95.0, "waist": 78.0, "hip": 98.0, "shoulder": 43.0}
    chart = {
        "S": {"bust": 94.0, "waist": 82.0},  # ease = -1.0 cm
        "M": {"bust": 100.0, "waist": 88.0}, # ease = +5.0 cm
    }

    # 1. Vải không dãn (stretch_factor = 1.0): Size S bị coi là Too Tight do ease < 1.0
    res_rigid = advisor.advise(
        body_measurements=body,
        size_chart=chart,
        garment_category="tshirt",
        stretch_factor=1.0,
    )
    analysis_rigid = {item["size"]: item for item in res_rigid["recommendation"]["all_sizes_analysis"]}
    assert analysis_rigid["S"]["is_wearable"] is False
    assert res_rigid["recommendation"]["recommended_size"] == "M"

    # 2. Vải thun co giãn 20% (stretch_factor = 1.2): Size S co giãn được nên is_wearable = True
    res_stretch = advisor.advise(
        body_measurements=body,
        size_chart=chart,
        garment_category="tshirt",
        stretch_factor=1.2,
    )
    analysis_stretch = {item["size"]: item for item in res_stretch["recommendation"]["all_sizes_analysis"]}
    assert analysis_stretch["S"]["is_wearable"] is True
    assert "fit_score" in res_stretch["recommendation"]
    assert 0.0 <= res_stretch["recommendation"]["fit_score"] <= 100.0


@pytest.mark.fast
def test_pants_size_recommendation_and_region_breakdown():
    """Kiểm tra gợi ý size cho danh mục Quần (Pants) dựa trên eo và hông."""
    advisor = DynamicSizeAdvisor()
    body = {"waist": 80.0, "hip": 96.0, "bust": 92.0, "shoulder": 42.0}
    pants_chart = {
        "29": {"waist": 76.0, "hip": 92.0},
        "30": {"waist": 80.0, "hip": 96.0},
        "31": {"waist": 84.0, "hip": 100.0},
        "32": {"waist": 88.0, "hip": 104.0},
    }

    res = advisor.advise(
        body_measurements=body,
        size_chart=pants_chart,
        garment_category="pants",
        fit_preference="regular",
        stretch_factor=1.0,
    )
    rec = res["recommendation"]
    # Với gu regular, quần size 31 (eo 84cm, dôi +4cm so với eo 80cm) là chuẩn lý tưởng
    assert rec["recommended_size"] == "31"
    assert rec["fit_score"] >= 88.0
    assert "region_breakdown" in rec
    assert "waist" in rec["region_breakdown"]
    assert rec["region_breakdown"]["waist"]["diff_cm"] == 4.0


# ==============================================================================
# SPRINT 3: CATALOG FIT & CROSS-GARMENT MAPPER TESTS
# ==============================================================================
@pytest.mark.fast
def test_cross_garment_mapper_top_to_bottom_and_reverse():
    """Kiểm tra tính năng suy diễn size Quần từ size Áo và ngược lại."""
    from ai.models.dynamic_size_advisor import CrossGarmentMapper

    # 1. Từ Áo size M -> Quần size 30-31
    res_m = CrossGarmentMapper.map_size("M", from_category="top", to_category="bottom", fit_preference="regular")
    assert res_m["status"] == "success"
    assert res_m["recommended_size"] in ["30", "31"]
    assert res_m["recommended_letter_size"] == "M"
    assert "30" in res_m["all_compatible_sizes"]

    # 2. Người dùng thích mặc quần thụng rộng (Oversized) -> Chọn cận trên
    res_m_oversized = CrossGarmentMapper.map_size("M", from_category="top", to_category="bottom", fit_preference="oversized")
    assert res_m_oversized["recommended_size"] == "31"

    # 3. Ngược lại: Từ Quần size 32 -> Áo size L
    res_bottom = CrossGarmentMapper.map_size("32", from_category="bottom", to_category="top", fit_preference="regular")
    assert res_bottom["status"] == "success"
    assert res_bottom["recommended_size"] == "L"


@pytest.mark.fast
def test_batch_evaluate_catalog_success():
    """Kiểm tra tính toán Fit Score hàng loạt cho danh mục sản phẩm."""
    advisor = DynamicSizeAdvisor()
    catalog = [
        {
            "product_id": "sp_tee_01",
            "name": "Áo Thun Basic",
            "garment_category": "tshirt",
            "stretch_factor": 1.2,
            "size_chart": {
                "S": {"bust": 92.0, "length": 68.0},
                "M": {"bust": 98.0, "length": 70.0},
                "L": {"bust": 104.0, "length": 72.0},
            },
        },
        {
            "product_id": "sp_pants_02",
            "name": "Quần Kaki Ống Đứng",
            "garment_category": "pants",
            "stretch_factor": 1.0,
            "size_chart": {
                "29": {"waist": 76.0, "hip": 92.0},
                "30": {"waist": 80.0, "hip": 96.0},
                "31": {"waist": 84.0, "hip": 100.0},
            },
        },
    ]

    res = advisor.batch_evaluate_catalog(
        catalog_items=catalog,
        height_cm=172.0,
        weight_kg=68.0,
        gender="male",
        fit_preference="regular",
    )

    assert res["status"] == "success"
    assert res["total_evaluated"] == 2
    fits = res["catalog_fits"]
    assert "sp_tee_01" in fits
    assert "sp_pants_02" in fits
    assert fits["sp_tee_01"]["recommended_size"] in ["S", "M"]
    assert fits["sp_tee_01"]["fit_badge"] in ["perfect", "good", "wearable"]
    assert fits["sp_pants_02"]["recommended_size"] in ["29", "30"]
    assert fits["sp_pants_02"]["fit_badge"] in ["perfect", "good"]




