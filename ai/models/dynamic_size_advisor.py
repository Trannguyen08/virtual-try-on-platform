"""Dynamic Size Advisor & Anthropometric Garment Dimension Estimator (Module M4).

Cung cấp giải pháp khuyến nghị kích cỡ thích ứng động:
1. AnthropometricEstimator: Ước lượng số đo 4 vòng chuẩn nhân trắc học từ Chiều cao (cm) & Cân nặng (kg),
   có cơ chế Fall-forward ưu tiên sử dụng 100% số đo thực tế từ 3D Mesh M1 khi có sẵn.
2. GarmentDimensionPredictor: Tính toán dải thông số trang phục lý tưởng theo phong cách mong muốn
   (Regular Fit, Slim Fit, Oversized/Relaxed).
3. DynamicSizeMatcher: Khớp kích cỡ linh hoạt với bất kỳ bảng size động nào của sản phẩm/shop
   (không cố định nhãn S/M/L, hỗ trợ cả 1/2/3, 38/39/40, v.v.).
4. DynamicSizeAdvisor: Bộ đóng gói cấp cao (Unified Orchestrator) chuẩn bị dữ liệu cho AI Chatbot & 3D Viewer.
"""

from typing import Any, Dict, List, Optional, Tuple, Union
import numpy as np



# ==============================================================================
# HẰNG SỐ NHÂN TRẮC HỌC, LOẠI TRANG PHỤC & ĐẶC TÍNH CO GIÃN CỦA VẢI
# ==============================================================================
FIT_PREFERENCES: List[str] = ["regular", "slim", "oversized"]
GARMENT_CATEGORIES: List[str] = ["tshirt", "shirt", "jacket", "trousers", "pants"]

# Cấu hình độ cử động chuẩn (Ease Allowance cm) phân theo Loại trang phục & Đặc tính co giãn của vải
GARMENT_CATEGORY_EASE: Dict[str, Dict[str, Dict[str, float]]] = {
    "tshirt": {
        "regular": {
            "min_ease": 4.0,
            "optimal_ease": 6.0,
            "max_ease": 9.0,
            "name_vi": "Vừa vặn chuẩn (Áo thun co giãn)",
        },
        "slim": {
            "min_ease": 0.5,
            "optimal_ease": 2.0,
            "max_ease": 3.8,
            "name_vi": "Ôm sát tôn dáng (Áo thun co giãn)",
        },
        "oversized": {
            "min_ease": 9.5,
            "optimal_ease": 14.0,
            "max_ease": 22.0,
            "name_vi": "Rộng rãi thụng (Oversized Streetwear)",
        },
    },
    "shirt": {
        "regular": {
            "min_ease": 6.5,
            "optimal_ease": 8.5,
            "max_ease": 13.0,
            "name_vi": "Vừa vặn chuẩn công sở (Sơ mi không dãn)",
        },
        "slim": {
            "min_ease": 3.5,
            "optimal_ease": 5.0,
            "max_ease": 6.4,
            "name_vi": "Slim Fit công sở (Không bị há cúc)",
        },
        "oversized": {
            "min_ease": 13.5,
            "optimal_ease": 18.0,
            "max_ease": 26.0,
            "name_vi": "Sơ mi thụng / Khoác ngoài",
        },
    },
    "jacket": {
        "regular": {
            "min_ease": 10.0,
            "optimal_ease": 14.0,
            "max_ease": 18.0,
            "name_vi": "Áo khoác vừa vặn (Mặc ngoài)",
        },
        "slim": {
            "min_ease": 7.0,
            "optimal_ease": 10.0,
            "max_ease": 13.0,
            "name_vi": "Áo khoác ôm nhẹ",
        },
        "oversized": {
            "min_ease": 18.5,
            "optimal_ease": 24.0,
            "max_ease": 32.0,
            "name_vi": "Áo khoác Oversized / Bomber",
        },
    },
    "pants": {
        "regular": {
            "min_ease": 2.0,
            "optimal_ease": 4.0,
            "max_ease": 7.0,
            "name_vi": "Quần ống đứng vừa vặn (Regular Fit)",
        },
        "slim": {
            "min_ease": 0.0,
            "optimal_ease": 2.0,
            "max_ease": 3.5,
            "name_vi": "Quần ôm dáng (Slim Fit)",
        },
        "oversized": {
            "min_ease": 7.5,
            "optimal_ease": 11.0,
            "max_ease": 16.0,
            "name_vi": "Quần ống rộng thụng (Wide-leg / Relaxed)",
        },
    },
}

# Tương thích ngược: Mặc định tham chiếu áo thun
EASE_TARGETS: Dict[str, Dict[str, float]] = GARMENT_CATEGORY_EASE["tshirt"]

def get_category_ease_config(garment_category: str = "tshirt", fit_preference: str = "regular") -> Dict[str, float]:
    """Lấy cấu hình độ cử động theo loại trang phục và phong cách."""
    cat = garment_category.lower()
    pref = fit_preference.lower()
    if cat in ["pants", "pant", "trousers", "bottom", "jeans", "shorts"]:
        cat = "pants"
    elif cat in ["tshirt", "t_shirt", "tee"]:
        cat = "tshirt"
    elif cat not in GARMENT_CATEGORY_EASE:
        cat = "tshirt"
    if pref not in GARMENT_CATEGORY_EASE[cat]:
        pref = "regular"
    return GARMENT_CATEGORY_EASE[cat][pref]

# Bảng quy chuẩn áo thun mặc định (fallback khi shop không cung cấp size chart)
DEFAULT_GARMENT_SIZE_CHART: Dict[str, Dict[str, float]] = {
    "S": {"bust": 90.0, "length": 68.0, "shoulder": 41.0, "waist": 82.0},
    "M": {"bust": 98.0, "length": 70.0, "shoulder": 44.0, "waist": 90.0},
    "L": {"bust": 106.0, "length": 72.0, "shoulder": 47.0, "waist": 98.0},
    "XL": {"bust": 114.0, "length": 74.0, "shoulder": 50.0, "waist": 106.0},
}


# ==============================================================================
# 1. ANTHROPOMETRIC ESTIMATOR (CHIỀU CAO + CÂN NẶNG -> SỐ ĐO CƠ THỂ)
# ==============================================================================
class AnthropometricEstimator:
    """Bộ ước lượng nhân trắc học: Chuyển đổi Chiều cao và Cân nặng thành số đo cơ thể.

    Dựa trên các nghiên cứu nhân trắc học thống kê (TCVN, CAESAR, ANSUR) và chỉ số BMI.
    Hỗ trợ cơ chế Fall-forward: Nếu đã có số đo chính xác từ M1, ưu tiên sử dụng 100%.
    """

    @staticmethod
    def compute_bmi(height_cm: float, weight_kg: float) -> Tuple[float, str]:
        """Tính chỉ số BMI và phân loại thể trạng."""
        if height_cm <= 0 or weight_kg <= 0:
            return 21.5, "Bình thường"

        height_m = height_cm / 100.0
        bmi = round(weight_kg / (height_m * height_m), 1)

        if bmi < 18.5:
            category = "Gầy (Underweight)"
        elif bmi < 23.0:
            category = "Cân đối (Normal / Balanced)"
        elif bmi < 25.0:
            category = "Thừa cân nhẹ (Overweight)"
        else:
            category = "Đậm người / Béo phì (Plus-size)"

        return bmi, category

    @classmethod
    def estimate_measurements(
        cls,
        height_cm: float,
        weight_kg: float,
        gender: str = "unisex",
        body_shape: str = "balanced",
        exact_measurements: Optional[Dict[str, float]] = None,
    ) -> Dict[str, Any]:
        """Ước lượng chi tiết các số đo cơ thể cơ bản (cm).

        Args:
            height_cm: Chiều cao (cm).
            weight_kg: Cân nặng (kg).
            gender: Giới tính ('male', 'female', 'unisex').
            body_shape: Dáng người ('balanced', 'athletic', 'slim', 'plus_size').
            exact_measurements: Số đo thực tế đo từ 3D Mesh M1 (nếu có).

        Returns:
            Dictionary chứa các số đo: bust, waist, hip, shoulder, height, weight, bmi, category.
        """
        h = float(height_cm)
        w = float(weight_kg)
        g = gender.lower()

        # 1. Hồi quy nhân trắc học cơ sở (Base Anthropometric Regression)
        if g == "male":
            est_bust = 0.612 * w + 0.362 * h - 10.5
            est_waist = 0.785 * w + 0.125 * h - 2.0
            est_hip = 0.450 * w + 0.320 * h + 10.0
            est_shoulder = 0.115 * w + 0.185 * h + 3.0
            est_inseam = 0.450 * h - 3.0
        elif g == "female":
            est_bust = 0.585 * w + 0.315 * h - 5.0
            est_waist = 0.620 * w + 0.160 * h - 8.0
            est_hip = 0.680 * w + 0.280 * h + 5.0
            est_shoulder = 0.085 * w + 0.170 * h + 5.0
            est_inseam = 0.440 * h - 2.0
        else:  # unisex
            est_bust = 0.605 * w + 0.345 * h - 8.0
            est_waist = 0.720 * w + 0.135 * h - 3.5
            est_hip = 0.520 * w + 0.310 * h + 8.5
            est_shoulder = 0.105 * w + 0.180 * h + 3.5
            est_inseam = 0.445 * h - 2.5

        # 2. Điều chỉnh theo Dáng người (Body Shape Modifiers)
        shape = (body_shape or "balanced").lower()
        shape_applied = shape not in ["balanced", "average", "standard"]
        if shape in ["athletic", "inverted_triangle"]:  # Vận động viên / Tam giác ngược
            est_bust += 3.5
            est_shoulder += 2.5
            est_waist -= 3.5
        elif shape in ["apple", "plus_size", "potbelly"]:  # Bụng bia / Dáng quả táo
            est_waist += 7.0
            est_bust += 2.0
            est_hip += 2.0
        elif shape == "pear":  # Dáng quả lê (Hông nở, eo nhỏ)
            est_hip += 6.0
            est_waist -= 2.0
            est_bust -= 2.0
        elif shape == "hourglass":  # Đồng hồ cát (Ngực & hông nở, eo thon)
            est_bust += 3.5
            est_hip += 4.5
            est_waist -= 5.0
        elif shape in ["slim", "rectangle"]:  # Mảnh mai / Dáng thước kẻ
            est_bust -= 2.5
            est_waist -= 2.0
            est_hip -= 2.5

        # 3. Xử lý ghi đè số đo thực tế (Exact/Measured Override) và Độ tin cậy (Confidence)
        base_confidence = 75.0 if shape_applied else 65.0
        fields = {
            "bust": est_bust,
            "waist": est_waist,
            "hip": est_hip,
            "shoulder": est_shoulder,
            "inseam": est_inseam,
        }

        exact = exact_measurements or {}
        KEY_MAP = {
            "chest_cm": "bust",
            "chest": "bust",
            "bust_cm": "bust",
            "waist_cm": "waist",
            "hip_cm": "hip",
            "shoulder_width_cm": "shoulder",
            "shoulder_cm": "shoulder",
            "inseam_cm": "inseam",
        }
        norm_exact: Dict[str, float] = {}
        for k, v in exact.items():
            if v is not None:
                clean_k = k.replace("body_", "").lower()
                mapped_k = KEY_MAP.get(clean_k, clean_k.replace("_cm", ""))
                try:
                    norm_exact[mapped_k] = float(v)
                except (ValueError, TypeError):
                    continue

        measured_count = 0
        final_measurements: Dict[str, float] = {}
        measurements_detail: Dict[str, Dict[str, Any]] = {}

        for key, est_val in fields.items():
            if key in norm_exact:
                val = norm_exact[key]
                src = "measured"
                conf = 98.0
                measured_count += 1
            else:
                val = est_val
                src = "estimated"
                conf = base_confidence

            rounded_val = round(float(val), 1)
            final_measurements[key] = rounded_val
            measurements_detail[key] = {
                "value": rounded_val,
                "source": src,
                "confidence": conf,
            }

        # Độ tin cậy tổng thể (Chuẩn hóa: Cao >= 80, Trung bình 50-79, Thấp < 50)
        overall_conf = min(98.0, base_confidence + measured_count * 8.0)
        if overall_conf >= 80.0 or measured_count >= 3:
            overall_level = "high"
        elif overall_conf >= 50.0:
            overall_level = "medium"
        else:
            overall_level = "low"

        bmi, category = cls.compute_bmi(h, w)

        return {
            "bust": final_measurements["bust"],
            "waist": final_measurements["waist"],
            "hip": final_measurements["hip"],
            "shoulder": final_measurements["shoulder"],
            "inseam": final_measurements["inseam"],
            "height": round(h, 1),
            "weight": round(w, 1),
            "bmi": bmi,
            "body_category": category,
            "body_shape": shape,
            "source": "exact_3d_mesh" if measured_count >= 3 else ("hybrid_measured_estimated" if measured_count > 0 else "anthropometric_estimation"),
            "estimated_measurements": final_measurements,
            "measurements_detail": measurements_detail,
            "overall_confidence_score": round(overall_conf, 1),
            "overall_confidence_level": overall_level,
        }


# ==============================================================================
# 2. GARMENT DIMENSION PREDICTOR (SỐ ĐO BODY -> DẢI THÔNG SỐ ÁO LÝ TƯỞNG)
# ==============================================================================
class GarmentDimensionPredictor:
    """Bộ dự đoán dải thông số áo tối ưu dựa trên số đo cơ thể và phong cách mong muốn."""

    @classmethod
    def predict_target_range(
        cls,
        body_measurements: Dict[str, float],
        fit_preference: str = "regular",
        garment_category: str = "tshirt",
    ) -> Dict[str, Any]:
        """Tính dải thông số áo lý tưởng (Target Specs Range) theo loại trang phục và form dáng.

        Args:
            body_measurements: Dict chứa số đo bust, waist, shoulder, height.
            fit_preference: 'regular', 'slim', hoặc 'oversized'.
            garment_category: 'tshirt', 'shirt', 'jacket', hoặc 'trousers'.

        Returns:
            Dict chứa khoảng kích thước đề xuất (min, optimal, max) cho từng thông số áo.
        """
        targets = get_category_ease_config(garment_category=garment_category, fit_preference=fit_preference)
        pref = fit_preference.lower()

        b_bust = body_measurements.get("bust", 92.0)
        b_waist = body_measurements.get("waist", 74.0)
        b_shoulder = body_measurements.get("shoulder", 42.0)
        b_height = body_measurements.get("height", 170.0)

        min_bust = round(b_bust + targets["min_ease"], 1)
        opt_bust = round(b_bust + targets["optimal_ease"], 1)
        max_bust = round(b_bust + targets["max_ease"], 1)

        # Chiều dài áo tiêu chuẩn (tỷ lệ 40 - 43% chiều cao, áo khoác/sơ mi dài hơn 1-2cm)
        length_offset = 2.0 if garment_category.lower() in ["shirt", "jacket"] else 0.0
        opt_length = round(b_height * 0.412 + length_offset, 1)
        min_length = round(opt_length - 2.5, 1)
        max_length = round(opt_length + 3.0, 1)

        # Rộng vai áo
        if pref == "oversized":
            min_sh = round(b_shoulder + 3.0, 1)
            opt_sh = round(b_shoulder + 5.5, 1)
            max_sh = round(b_shoulder + 8.5, 1)
        elif pref == "slim":
            min_sh = round(b_shoulder - 0.5, 1)
            opt_sh = round(b_shoulder + 1.0, 1)
            max_sh = round(b_shoulder + 2.0, 1)
        else:  # regular
            min_sh = round(b_shoulder + 1.0, 1)
            opt_sh = round(b_shoulder + 2.0, 1)
            max_sh = round(b_shoulder + 3.5, 1)

        return {
            "fit_preference": pref,
            "garment_category": garment_category,
            "style_name_vi": targets["name_vi"],
            "target_bust_range_cm": {
                "min": min_bust,
                "optimal": opt_bust,
                "max": max_bust,
            },
            "target_length_range_cm": {
                "min": min_length,
                "optimal": opt_length,
                "max": max_length,
            },
            "target_shoulder_range_cm": {
                "min": min_sh,
                "optimal": opt_sh,
                "max": max_sh,
            },
            "recommended_ease_cm": targets["optimal_ease"],
        }


# ==============================================================================
# 3. DYNAMIC SIZE MATCHER (KHỚP SIZE VỚI BẢNG SIZE BẤT KỲ CỦA SHOP)
# ==============================================================================
class DynamicSizeMatcher:
    """Bộ khớp kích cỡ động: Đối chiếu số đo cơ thể với bảng size của bất kỳ sản phẩm nào.

    Hoạt động độc lập với tên nhãn (S, M, L, XL hoặc 1, 2, 3 hoặc 38, 39, 40).
    """

    @classmethod
    def match_size_chart(
        cls,
        body_measurements: Dict[str, float],
        size_chart: Dict[str, Dict[str, float]],
        fit_preference: str = "regular",
        garment_category: str = "tshirt",
        stretch_factor: float = 1.0,
    ) -> Dict[str, Any]:
        """Khớp kích cỡ tối ưu từ bảng size được cung cấp.

        Args:
            body_measurements: Số đo cơ thể thực tế hoặc ước lượng (cm).
            size_chart: Bảng thông số kỹ thuật của sản phẩm.
            fit_preference: Phong cách ('regular', 'slim', 'oversized').
            garment_category: Loại đồ ('tshirt', 'shirt', 'jacket', 'trousers', 'pants').
            stretch_factor: Hệ số co giãn của vải (1.0 = không dãn, 1.2 = dãn 20%).

        Returns:
            Dict chứa size đề xuất, độ tin cậy, điểm Fit Score, phân tích từng size và giải thích cụ thể.
        """
        cat_lower = garment_category.lower()
        is_pants = cat_lower in ["pants", "pant", "trousers", "bottom", "jeans", "shorts"]
        cat = "pants" if is_pants else ("shirt" if cat_lower == "shirt" else ("jacket" if cat_lower == "jacket" else "tshirt"))
        pref = fit_preference.lower()

        target_cfg = get_category_ease_config(garment_category=cat, fit_preference=pref)
        target_optimal_ease = target_cfg["optimal_ease"]

        # 1. Tính toán ngưỡng chịu co giãn của vải (Stretch Factor Allowance)
        stretch = max(0.8, min(2.0, float(stretch_factor)))
        if is_pants:
            # Quần dệt thoi/kaki không dãn cần ít nhất +1.0cm; quần chun/spandex co giãn chấp nhận tới -2.0cm
            base_min_wearable = 1.0
            stretch_discount = (stretch - 1.0) * 12.0
            min_wearable_ease = max(-2.0, base_min_wearable - stretch_discount)
        else:
            # Áo sơ mi không dãn cần ít nhất +3.5cm; áo thun co giãn (1.2) chấp nhận độ dôi âm tới -2.0cm
            base_min_wearable = 3.5 if cat == "shirt" else (7.0 if cat == "jacket" else 1.0)
            stretch_discount = (stretch - 1.0) * 14.0
            min_wearable_ease = max(-2.0, base_min_wearable - stretch_discount)

        b_bust = float(body_measurements.get("bust", body_measurements.get("chest", body_measurements.get("chest_cm", 92.0))))
        b_waist = float(body_measurements.get("waist", body_measurements.get("waist_cm", 74.0)))
        b_hip = float(body_measurements.get("hip", body_measurements.get("hip_cm", 96.0)))
        b_shoulder = float(body_measurements.get("shoulder", body_measurements.get("shoulder_width_cm", 42.0)))

        size_analysis: List[Dict[str, Any]] = []
        best_size: Optional[str] = None
        best_fit_score: float = -1.0
        min_deviation = float("inf")

        for size_key, specs in size_chart.items():
            g_bust = float(specs.get("bust", specs.get("chest", specs.get("chest_cm", 0.0))))
            g_waist = float(specs.get("waist", specs.get("waist_cm", 0.0)))
            g_hip = float(specs.get("hip", specs.get("hip_cm", 0.0)))
            g_shoulder = float(specs.get("shoulder", specs.get("shoulder_width_cm", 0.0)))
            g_length = float(specs.get("length", specs.get("length_cm", 0.0)))

            # Xác định độ cử động chính yếu
            if is_pants:
                primary_ease = g_waist - b_waist if g_waist > 0 else (g_hip - b_hip if g_hip > 0 else 0.0)
            else:
                primary_ease = g_bust - b_bust

            deviation = abs(primary_ease - target_optimal_ease)

            # Tính Fit Score theo công thức chuẩn TC-FIT-05
            pen_score = 100.0 if primary_ease >= min_wearable_ease else max(0.0, 100.0 - abs(min_wearable_ease - primary_ease) * 16.0)
            dist_score = max(0.0, 100.0 - deviation * 7.0)
            # Dimension suitability uses measured ease, without a fabricated coverage metric.
            size_fit_score = round(0.4 * pen_score + 0.6 * dist_score, 2)

            # Phân loại phong cách mặc thực tế
            is_wearable = primary_ease >= min_wearable_ease
            if not is_wearable:
                fit_category = "Too Tight (Quá chật / Bó căng)"
                fit_class = "Too Tight"
            elif primary_ease < target_cfg["min_ease"]:
                fit_category = "Slim Fit (Ôm vừa)"
                fit_class = "Good"
            elif primary_ease <= target_cfg["max_ease"]:
                fit_category = f"Standard {pref.capitalize()} (Vừa vặn chuẩn)"
                fit_class = "Good"
            else:
                fit_category = "Oversized (Rộng rãi / Thoải mái)"
                fit_class = "Too Loose"

            # Đánh giá phân vùng
            region_eval: Dict[str, Any] = {}
            if is_pants:
                w_diff = round(g_waist - b_waist, 1)
                h_diff = round(g_hip - b_hip, 1) if g_hip > 0 else 0.0
                region_eval["waist"] = {
                    "diff_cm": w_diff,
                    "status": "Too Tight" if w_diff < min_wearable_ease else ("Too Loose" if w_diff > target_cfg["max_ease"] + 4.0 else "Good"),
                    "label": "Vừa eo" if abs(w_diff - target_optimal_ease) <= 3.0 else ("Chật eo" if w_diff < min_wearable_ease else "Rộng eo"),
                }
                if g_hip > 0:
                    region_eval["hip"] = {
                        "diff_cm": h_diff,
                        "status": "Too Tight" if h_diff < 1.0 else ("Too Loose" if h_diff > 12.0 else "Good"),
                        "label": "Vừa hông" if h_diff >= 2.0 else "Ôm hông",
                    }
            else:
                b_diff = round(g_bust - b_bust, 1)
                sh_diff = round(g_shoulder - b_shoulder, 1) if g_shoulder > 0 else 0.0
                w_diff = round(g_waist - b_waist, 1) if g_waist > 0 else 0.0
                region_eval["chest"] = {
                    "diff_cm": b_diff,
                    "status": "Too Tight" if b_diff < min_wearable_ease else ("Too Loose" if b_diff > target_cfg["max_ease"] + 6.0 else "Good"),
                    "label": "Vừa ngực" if abs(b_diff - target_optimal_ease) <= 3.0 else ("Kích ngực" if b_diff < min_wearable_ease else "Rộng ngực"),
                }
                if g_shoulder > 0:
                    region_eval["shoulder"] = {
                        "diff_cm": sh_diff,
                        "status": "Too Tight" if sh_diff < -1.5 else ("Too Loose" if sh_diff > 4.5 else "Good"),
                        "label": "Khớp vai" if abs(sh_diff) <= 1.5 else ("Xuôi vai" if sh_diff > 1.5 else "Kích vai"),
                    }
                if g_waist > 0:
                    region_eval["waist"] = {
                        "diff_cm": w_diff,
                        "status": "Too Tight" if w_diff < -2.0 else "Good",
                        "label": "Vừa eo" if w_diff >= 0.0 else "Ôm eo",
                    }

            # Lựa chọn size tốt nhất
            if is_wearable:
                if size_fit_score > best_fit_score:
                    best_fit_score = size_fit_score
                    best_size = size_key
                    min_deviation = deviation
                elif size_fit_score == best_fit_score and deviation < min_deviation:
                    best_size = size_key
                    min_deviation = deviation

            size_analysis.append({
                "size": size_key,
                "fit_score": size_fit_score,
                "fit_class": fit_class,
                "garment_bust_cm": g_bust,
                "garment_length_cm": g_length,
                "garment_shoulder_cm": g_shoulder,
                "garment_waist_cm": g_waist,
                "bust_ease_cm": round(g_bust - b_bust, 1) if g_bust > 0 else 0.0,
                "waist_ease_cm": round(g_waist - b_waist, 1) if g_waist > 0 else 0.0,
                "shoulder_diff_cm": round(g_shoulder - b_shoulder, 1) if g_shoulder > 0 else 0.0,
                "fit_category": fit_category,
                "is_wearable": is_wearable,
                "deviation_from_optimal_cm": round(deviation, 1),
                "region_breakdown": region_eval,
            })

        # Nếu không có size nào wearable, chọn size có điểm cao nhất
        if best_size is None:
            best_size = max(size_analysis, key=lambda x: x["fit_score"])["size"]
            best_specs = size_chart[best_size]
            best_fit_score = next(s["fit_score"] for s in size_analysis if s["size"] == best_size)
            min_deviation = next(s["deviation_from_optimal_cm"] for s in size_analysis if s["size"] == best_size)
        else:
            best_specs = size_chart[best_size]

        # Đánh dấu is_recommended trong danh sách
        best_analysis = next(s for s in size_analysis if s["size"] == best_size)
        for item in size_analysis:
            item["is_recommended"] = (item["size"] == best_size)

        best_ease = best_analysis["waist_ease_cm"] if is_pants else best_analysis["bust_ease_cm"]
        best_primary_val = float(best_specs.get("waist", 0.0)) if is_pants else float(best_specs.get("bust", 0.0))
        target_name = "vòng eo" if is_pants else "vòng ngực"
        body_val = b_waist if is_pants else b_bust

        confidence = float(np.clip(np.exp(-min_deviation / 8.0), 0.50, 0.98))

        # Phân tích so sánh với kích cỡ nhỏ hơn liền kề (Comparative Reasoning)
        rec_idx = next(i for i, s in enumerate(size_analysis) if s["size"] == best_size)
        smaller_analysis = size_analysis[rec_idx - 1] if rec_idx > 0 else None
        smaller_ease = (
            (smaller_analysis["waist_ease_cm"] if is_pants else smaller_analysis["bust_ease_cm"])
            if smaller_analysis
            else None
        )

        if smaller_analysis and smaller_ease is not None and smaller_ease <= 1.5:
            reason = (
                f"Đề xuất Size {best_size} vì số đo {target_name} {body_val:.1f} cm sẽ bị kích chật ở Size {smaller_analysis['size']} "
                f"(độ dôi chỉ {smaller_ease:+.1f} cm), trong khi Size {best_size} ({target_name} {best_primary_val:.1f} cm) "
                f"mang lại độ dôi {best_ease:+.1f} cm đạt chuẩn {target_cfg['name_vi']} "
                f"(Fit Score: {best_fit_score:.1f}/100, chuẩn lý tưởng: +{target_optimal_ease:.1f} cm)."
            )
        else:
            reason = (
                f"Đề xuất {best_size} vì trang phục có {target_name} {best_primary_val:.1f} cm, mang lại độ cử động {best_ease:+.1f} cm "
                f"so với {target_name} {body_val:.1f} cm của bạn, đạt tiêu chuẩn {target_cfg['name_vi']} "
                f"(Fit Score: {best_fit_score:.1f}/100, chuẩn lý tưởng: +{target_optimal_ease:.1f} cm)."
            )

        return {
            "recommended_size": best_size,
            "fit_score": best_fit_score,
            "fit_class": best_analysis["fit_class"],
            "confidence": round(confidence, 2),
            "fit_preference": pref,
            "garment_category": cat,
            "stretch_factor": stretch,
            "garment_specs_cm": best_specs,
            "actual_bust_ease_cm": best_ease,
            "region_breakdown": best_analysis["region_breakdown"],
            "reason": reason,
            "all_sizes_analysis": size_analysis,
        }


# ==============================================================================
# 4. UNIFIED DYNAMIC SIZE ADVISOR (BỘ ĐIỀU PHỐI ĐA TẦNG CHO M4)
# ==============================================================================
class DynamicSizeAdvisor:
    """Bộ điều phối tư vấn kích cỡ thích ứng động toàn diện cho Module M4.

    Hỗ trợ mọi trường hợp đầu vào:
    - Người dùng chỉ có Chiều cao & Cân nặng -> Tự động ước lượng nhân trắc học.
    - Người dùng đã có số đo 3D chính xác từ M1 -> Ưu tiên dùng số đo chuẩn.
    - Cung cấp bất kỳ bảng size nào từ shop -> Tự động khớp và đưa ra khuyến nghị.
    """

    def __init__(self) -> None:
        self.estimator = AnthropometricEstimator()
        self.dimension_predictor = GarmentDimensionPredictor()
        self.matcher = DynamicSizeMatcher()

    def advise(
        self,
        height_cm: float = 170.0,
        weight_kg: float = 65.0,
        gender: str = "unisex",
        body_shape: str = "balanced",
        body_measurements: Optional[Dict[str, float]] = None,
        size_chart: Optional[Dict[str, Dict[str, float]]] = None,
        fit_preference: str = "regular",
        garment_category: str = "tshirt",
        stretch_factor: float = 1.0,
    ) -> Dict[str, Any]:
        """Tư vấn kích cỡ trang phục toàn diện.

        Args:
            height_cm: Chiều cao (cm).
            weight_kg: Cân nặng (kg).
            gender: 'male', 'female', hoặc 'unisex'.
            body_shape: 'balanced', 'athletic', 'apple', 'pear', 'hourglass', 'slim'.
            body_measurements: Số đo thực tế từ M1 hoặc đo tay (nếu có).
            size_chart: Bảng thông số đo của sản phẩm (nếu None, dùng bảng chuẩn).
            fit_preference: 'regular', 'slim', 'oversized'.
            garment_category: 'tshirt', 'shirt', 'jacket', 'trousers', 'pants'.
            stretch_factor: Hệ số co giãn của vải (1.0 = không dãn, 1.2 = dãn 20%).

        Returns:
            Dictionary tư vấn kích cỡ chi tiết, bao gồm cả số đo cơ thể, dải thông số lý tưởng,
            size đề xuất và phân tích toàn bộ bảng size.
        """
        # Bước 1: Ước lượng hoặc tiếp nhận số đo cơ thể
        body = self.estimator.estimate_measurements(
            height_cm=height_cm,
            weight_kg=weight_kg,
            gender=gender,
            body_shape=body_shape,
            exact_measurements=body_measurements,
        )

        # Bước 2: Dự đoán dải kích thước áo lý tưởng
        target_range = self.dimension_predictor.predict_target_range(
            body_measurements=body,
            fit_preference=fit_preference,
            garment_category=garment_category,
        )

        # Bước 3: Khớp size với bảng size động
        chart = size_chart or DEFAULT_GARMENT_SIZE_CHART
        matching_result = self.matcher.match_size_chart(
            body_measurements=body,
            size_chart=chart,
            fit_preference=fit_preference,
            garment_category=garment_category,
            stretch_factor=stretch_factor,
        )

        return {
            "status": "success",
            "body_profile": body,
            "target_garment_dimension_range": target_range,
            "recommendation": matching_result,
        }

    def batch_evaluate_catalog(
        self,
        catalog_items: List[Dict[str, Any]],
        height_cm: Optional[float] = None,
        weight_kg: Optional[float] = None,
        gender: str = "unisex",
        body_shape: str = "balanced",
        fit_preference: str = "regular",
        body_measurements: Optional[Dict[str, float]] = None,
    ) -> Dict[str, Any]:
        """Tính toán nhanh Fit Score và gợi ý size cho toàn bộ danh mục sản phẩm.

        Phục vụ gắn huy hiệu (Badges) như 'Vừa vặn hoàn hảo', 'Vừa vặn' trên trang danh mục.
        """
        # Xác định số đo cơ thể người dùng
        if body_measurements:
            body = dict(body_measurements)
        elif height_cm and weight_kg:
            body = self.estimator.estimate_measurements(
                height_cm=height_cm,
                weight_kg=weight_kg,
                gender=gender,
                body_shape=body_shape,
            )
        else:
            # Fallback số đo trung bình người Việt Nam
            body = {"bust": 92.0, "waist": 76.0, "hip": 94.0, "shoulder": 42.0}

        results: Dict[str, Any] = {}
        for item in catalog_items:
            prod_id = str(item.get("product_id") or item.get("id", "unknown"))
            cat = str(item.get("garment_category") or "tshirt")
            chart = item.get("size_chart") or DEFAULT_GARMENT_SIZE_CHART
            stretch = float(item.get("stretch_factor", 1.0))

            match_res = self.matcher.match_size_chart(
                body_measurements=body,
                size_chart=chart,
                fit_preference=fit_preference,
                garment_category=cat,
                stretch_factor=stretch,
            )

            score = float(match_res.get("fit_score", 70.0))
            fit_class = match_res.get("fit_class", "Good")

            if score >= 90.0:
                badge = "perfect"
                badge_vi = "Vừa vặn hoàn hảo"
            elif score >= 80.0:
                badge = "good"
                badge_vi = "Vừa vặn chuẩn"
            elif score >= 65.0:
                badge = "wearable"
                badge_vi = "Mặc vừa vặn nhẹ"
            else:
                badge = "tight"
                badge_vi = "Chật / Không tối ưu"

            is_comp = score >= 65.0 and fit_class != "Too Tight"

            results[prod_id] = {
                "product_id": prod_id,
                "name": item.get("name"),
                "recommended_size": match_res.get("recommended_size"),
                "fit_score": score,
                "fit_class": fit_class,
                "fit_badge": badge,
                "badge_text_vi": badge_vi,
                "is_compatible": is_comp,
                "actual_ease_cm": match_res.get("actual_bust_ease_cm", 0.0),
                "reason": match_res.get("reason", ""),
            }

        return {
            "status": "success",
            "total_evaluated": len(catalog_items),
            "user_body_profile": body,
            "catalog_fits": results,
        }


# ==============================================================================
# 5. CROSS-GARMENT MAPPER (ÁNH XẠ KÍCH CỠ CHÉO: GỢI Ý QUẦN TỪ SIZE ÁO)
# ==============================================================================
class CrossGarmentMapper:
    """Bộ ánh xạ kích cỡ chéo giữa các dòng trang phục (Áo <-> Quần).

    Phục vụ kịch bản người dùng chỉ nhớ size áo (S/M/L/XL) hoặc size quần,
    hệ thống tự động suy diễn size món đồ còn lại dựa trên ma trận nhân trắc học.
    """

    TOP_TO_BOTTOM_MATRIX = {
        "XS": {
            "numeric_sizes": ["27", "28"],
            "letter_size": "XS",
            "estimated_waist_range_cm": [68.0, 73.0],
            "estimated_hip_range_cm": [86.0, 91.0],
            "description": "Thân hình gầy / nhỏ nhắn",
        },
        "S": {
            "numeric_sizes": ["28", "29"],
            "letter_size": "S",
            "estimated_waist_range_cm": [72.0, 77.0],
            "estimated_hip_range_cm": [90.0, 95.0],
            "description": "Thân hình vừa gọn, mảnh mai",
        },
        "M": {
            "numeric_sizes": ["30", "31"],
            "letter_size": "M",
            "estimated_waist_range_cm": [77.0, 82.0],
            "estimated_hip_range_cm": [95.0, 100.0],
            "description": "Thân hình cân đối chuẩn người Việt Nam",
        },
        "L": {
            "numeric_sizes": ["32", "33"],
            "letter_size": "L",
            "estimated_waist_range_cm": [82.0, 87.0],
            "estimated_hip_range_cm": [100.0, 105.0],
            "description": "Thân hình đậm đà, vạm vỡ",
        },
        "XL": {
            "numeric_sizes": ["34", "35"],
            "letter_size": "XL",
            "estimated_waist_range_cm": [88.0, 94.0],
            "estimated_hip_range_cm": [106.0, 112.0],
            "description": "Thân hình to lớn / đô con",
        },
        "XXL": {
            "numeric_sizes": ["36", "38"],
            "letter_size": "2XL",
            "estimated_waist_range_cm": [95.0, 102.0],
            "estimated_hip_range_cm": [112.0, 120.0],
            "description": "Thân hình ngoại cỡ (Plus-size)",
        },
    }

    BOTTOM_NUMERIC_TO_TOP_MATRIX = {
        "27": "XS",
        "28": "S",
        "29": "S",
        "30": "M",
        "31": "M",
        "32": "L",
        "33": "L",
        "34": "XL",
        "35": "XL",
        "36": "XXL",
        "38": "XXL",
    }

    @classmethod
    def map_size(
        cls,
        reference_size: str,
        from_category: str = "top",
        to_category: str = "bottom",
        fit_preference: str = "regular",
    ) -> Dict[str, Any]:
        """Ánh xạ kích cỡ giữa các danh mục sản phẩm."""
        ref_norm = reference_size.strip().upper()
        pref = fit_preference.lower()
        is_top_to_bottom = from_category.lower() in ["top", "shirt", "tshirt", "jacket", "ao"]

        if is_top_to_bottom:
            if ref_norm in ["2XL", "3XL"]:
                top_key = "XXL"
            elif ref_norm not in cls.TOP_TO_BOTTOM_MATRIX:
                top_key = "M"
            else:
                top_key = ref_norm

            spec = cls.TOP_TO_BOTTOM_MATRIX[top_key]
            candidate_numeric = list(spec["numeric_sizes"])
            candidate_letter = spec["letter_size"]

            if pref in ["oversized", "wide", "relaxed"]:
                recommended_numeric = candidate_numeric[-1]
                note = f"Bạn thích mặc rộng/thoải mái nên AI đề xuất chọn size lớn hơn ({recommended_numeric})."
            elif pref in ["slim", "tight"]:
                recommended_numeric = candidate_numeric[0]
                note = f"Bạn thích mặc ôm gọn nên AI đề xuất chọn size nhỏ hơn ({recommended_numeric})."
            else:
                recommended_numeric = candidate_numeric[0]
                note = f"Size phổ thông tương ứng với áo {top_key} là {recommended_numeric} (hoặc {candidate_numeric[1]})."

            return {
                "status": "success",
                "reference_size": reference_size,
                "from_category": "top",
                "to_category": "bottom",
                "recommended_size": recommended_numeric,
                "recommended_letter_size": candidate_letter,
                "all_compatible_sizes": candidate_numeric,
                "estimated_waist_range_cm": spec["estimated_waist_range_cm"],
                "estimated_hip_range_cm": spec["estimated_hip_range_cm"],
                "confidence": 0.85,
                "advice": note,
            }
        else:
            clean_num = "".join(filter(str.isdigit, ref_norm))
            top_rec = cls.BOTTOM_NUMERIC_TO_TOP_MATRIX.get(clean_num, "M")
            if pref in ["oversized", "wide"]:
                shift_map = {"XS": "S", "S": "M", "M": "L", "L": "XL", "XL": "XXL", "XXL": "XXL"}
                top_rec = shift_map.get(top_rec, top_rec)

            return {
                "status": "success",
                "reference_size": reference_size,
                "from_category": "bottom",
                "to_category": "top",
                "recommended_size": top_rec,
                "confidence": 0.82,
                "advice": f"Từ size quần {reference_size}, AI đề xuất size áo {top_rec} (phong cách {fit_preference}).",
            }
