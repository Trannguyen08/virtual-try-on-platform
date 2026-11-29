"""Unit Test Suite cho Bộ Giải Thích Gợi Ý Size AI & 15 Đặc Trưng Nhân Trắc Học (Module M4).

Quy chuẩn kiểm thử:
- Mã định danh: TC-AI-08
- Module: M4 (Fit & AI)
- Nội dung kiểm thử:
  1. Trích xuất đầy đủ 15 đặc trưng nhân trắc học & tương tác (Feature Engineering) không chứa NaN.
  2. Cơ chế giải thích so sánh (Comparative Reasoning) chỉ rõ lý do loại bỏ size chật hơn.
  3. Xử lý an toàn khi chọn size nhỏ nhất (Zero-Crash Fallback).
  4. Phân hóa ngữ cảnh trang phục Áo (vòng ngực) vs Quần (vòng eo).
  5. Trợ lý AI Stylist phân tích cảm giác mặc theo 3 tư thế (Đứng • Ngồi • Vận động) từ Fit Diagnostics.
"""

import pytest
import numpy as np
import pandas as pd

from ai.dataset.preprocessing.feature_engineer import (
    ALL_FEATURE_COLS,
    extract_fit_features,
)
from ai.models.dynamic_size_advisor import DynamicSizeMatcher
from ai.chatbot.stylist_agent import FitStylistChatbot


# ==============================================================================
# TEST CASES: TC-AI-08
# ==============================================================================
@pytest.mark.fast
def test_15_features_extraction_tc_ai_08():
    """TC-AI-08: Xác thực bộ trích xuất 15 đặc trưng hình học & nhân trắc học không chứa NaN."""
    raw_data = pd.DataFrame([
        {
            "body_bust": 92.0,
            "body_height": 175.0,
            "body_hips": 96.0,
            "body_waist": 78.0,
            "garment_bust": 98.0,
            "garment_length": 71.0,
        },
        {
            "body_bust": 84.0,
            "body_height": 160.0,
            "body_hips": 90.0,
            "body_waist": 66.0,
            "garment_bust": 88.0,
            "garment_length": 65.0,
        },
        {
            "body_bust": 105.0,
            "body_height": 182.0,
            "body_hips": 108.0,
            "body_waist": 95.0,
            "garment_bust": 112.0,
            "garment_length": 76.0,
        },
    ])

    feat_df = extract_fit_features(raw_data)

    assert len(ALL_FEATURE_COLS) == 15, "Tổng số đặc trưng chuẩn của M4 phải chính xác là 15"
    for col in ALL_FEATURE_COLS:
        assert col in feat_df.columns, f"Thiếu đặc trưng bắt buộc: {col}"

    assert not feat_df[ALL_FEATURE_COLS].isna().any().any(), "Tồn tại giá trị NaN trong 15 đặc trưng"
    assert not np.isinf(feat_df[ALL_FEATURE_COLS].to_numpy()).any(), "Tồn tại giá trị Inf trong 15 đặc trưng"

    row0 = feat_df.iloc[0]
    assert row0["bust_diff"] == pytest.approx(6.0, abs=0.1)
    assert row0["ease_ratio"] == pytest.approx(98.0 / 92.0, abs=0.01)
    assert row0["length_to_height"] == pytest.approx(71.0 / 175.0, abs=0.01)
    assert row0["abs_optimal_delta"] == pytest.approx(0.0, abs=0.1)
    assert row0["is_negative_ease"] == 0


@pytest.mark.fast
def test_ai_size_explainer_comparative_reasoning_tc_ai_08():
    """TC-AI-08: Kiểm tra cơ chế giải thích so sánh đối chiếu với size nhỏ hơn bị kích chật."""
    body_measurements = {
        "bust": 96.0,
        "waist": 80.0,
        "hip": 98.0,
        "shoulder": 44.0,
        "height": 172.0,
    }

    size_chart = {
        "S": {"bust": 90.0, "length": 66.0, "shoulder": 42.0},
        "M": {"bust": 96.0, "length": 68.0, "shoulder": 43.5},
        "L": {"bust": 102.0, "length": 70.0, "shoulder": 45.0},
        "XL": {"bust": 108.0, "length": 72.0, "shoulder": 46.5},
    }

    result = DynamicSizeMatcher.match_size_chart(
        body_measurements=body_measurements,
        size_chart=size_chart,
        fit_preference="regular",
        garment_category="tshirt",
        stretch_factor=1.0,
    )

    assert result["recommended_size"] == "L"
    reason = result["reason"]
    assert "Size M" in reason
    assert "kích chật" in reason
    assert "Size L" in reason
    assert "+6.0 cm" in reason or "+6.0" in reason


@pytest.mark.fast
def test_ai_size_explainer_smallest_size_fallback_tc_ai_08():
    """TC-AI-08: Zero-Crash Fallback khi size được chọn là size nhỏ nhất trong bảng."""
    body_measurements = {
        "bust": 82.0,
        "waist": 68.0,
        "hip": 86.0,
        "shoulder": 40.0,
        "height": 165.0,
    }

    size_chart = {
        "S": {"bust": 88.0, "length": 66.0, "shoulder": 41.0},
        "M": {"bust": 94.0, "length": 68.0, "shoulder": 43.0},
        "L": {"bust": 100.0, "length": 70.0, "shoulder": 45.0},
    }

    result = DynamicSizeMatcher.match_size_chart(
        body_measurements=body_measurements,
        size_chart=size_chart,
        fit_preference="regular",
        garment_category="tshirt",
    )

    assert result["recommended_size"] == "S"
    assert "Đề xuất S" in result["reason"]
    assert "vòng ngực" in result["reason"]


@pytest.mark.fast
def test_ai_size_explainer_pants_comparative_reasoning_tc_ai_08():
    """TC-AI-08: Kiểm tra cơ chế giải thích dành cho Quần (đối chiếu theo vòng eo)."""
    body_measurements = {
        "waist": 80.0,
        "hip": 96.0,
        "height": 175.0,
    }

    size_chart = {
        "S": {"waist": 76.0, "hip": 92.0, "length": 98.0},
        "M": {"waist": 80.0, "hip": 96.0, "length": 100.0},
        "L": {"waist": 84.0, "hip": 100.0, "length": 102.0},
        "XL": {"waist": 88.0, "hip": 104.0, "length": 104.0},
    }

    result = DynamicSizeMatcher.match_size_chart(
        body_measurements=body_measurements,
        size_chart=size_chart,
        fit_preference="regular",
        garment_category="pants",
    )

    assert result["recommended_size"] == "L"
    reason = result["reason"]
    assert "vòng eo" in reason
    assert "Size M" in reason
    assert "kích chật" in reason


@pytest.mark.fast
def test_stylist_movement_and_fit_diagnostics_tc_ai_08():
    """TC-AI-08: Kiểm tra Trợ lý AI Stylist phân tích cảm giác mặc 3 tư thế (Đứng, Ngồi, Vận động) từ Fit Diagnostics."""
    chatbot = FitStylistChatbot()

    fit_diagnostics = {
        "garment_name": "Áo thun Basic Cotton",
        "category": "top",
        "size": "S",
        "overall_score": 92,
        "zones": [
            {"id": "top_chest", "name": "Vòng ngực", "body_cm": 90, "garment_cm": 92, "ease_cm": 2.0, "status": "good"},
            {"id": "top_waist", "name": "Vòng eo", "body_cm": 76, "garment_cm": 88, "ease_cm": 12.0, "status": "loose"},
            {"id": "top_shoulder", "name": "Cầu vai", "body_cm": 42, "garment_cm": 42, "ease_cm": 0.0, "status": "good"},
            {"id": "top_length", "name": "Chiều dài áo", "body_cm": 72, "garment_cm": 70, "ease_cm": -2.0, "status": "tight"},
        ],
    }

    advice = chatbot._generate_rule_based_advice(
        user_query="Phân tích cảm giác mặc khi đứng ngồi vận động",
        fit_diagnostics=fit_diagnostics,
        garment_category="top",
    )

    # 1. Phải đề cập trang phục và size
    assert "Áo thun Basic Cotton" in advice
    assert "Size S" in advice

    # 2. Phải phân tích rõ chật chỗ nào, rộng chỗ nào
    assert "Chiều dài áo" in advice
    assert "Vòng eo" in advice

    # 3. Phải phân tích đầy đủ 3 tư thế sinh cơ học
    assert "Khi ĐỨNG thẳng" in advice
    assert "Khi NGỒI xuống" in advice
    assert "Khi VẬN ĐỘNG" in advice

    # 4. Phải có lời khuyên chọn size dễ hiểu
    assert "Lời khuyên" in advice
