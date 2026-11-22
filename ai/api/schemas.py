"""Pydantic Schemas for AI & Fit Recommendation API (Module M4).

Cung cấp các cấu trúc dữ liệu chuẩn hóa, type-safe cho:
1. Yêu cầu & Kết quả Khuyến nghị Kích cỡ Động (Size Recommendation).
2. Yêu cầu & Kết quả Trợ lý Ảo Stylist (Fit Stylist Chatbot).
3. Đánh giá Độ vừa vặn & Báo cáo Chẩn đoán (Fit Evaluation).
4. Kiểm tra Tình trạng Hệ thống AI (AI Health Check).
"""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# ==============================================================================
# 1. SCHEMAS CHO BỘ KHUYẾN NGHỊ KÍCH CỠ ĐỘNG (DYNAMIC SIZE ADVISOR)
# ==============================================================================
class SizeRecommendationRequest(BaseModel):
    """Payload gửi lên từ Frontend để nhận diện kích cỡ phù hợp nhất."""
    height_cm: float = Field(..., ge=120.0, le=230.0, description="Chiều cao người dùng (cm)", examples=[170.0])
    weight_kg: float = Field(..., ge=30.0, le=200.0, description="Cân nặng người dùng (kg)", examples=[65.0])
    gender: str = Field(default="male", description="Giới tính ('male', 'female', 'neutral')", examples=["male"])
    body_shape: Optional[str] = Field(default="balanced", description="Dáng người ('balanced', 'athletic', 'apple', 'pear', 'hourglass', 'slim')")
    garment_category: str = Field(
        default="tshirt",
        description="Loại trang phục ('tshirt', 'shirt', 'jacket', 'pants', 'trousers')",
        examples=["tshirt"]
    )
    fit_preference: str = Field(
        default="regular",
        description="Gu mặc ('regular', 'slim', 'oversized')",
        examples=["regular"]
    )
    stretch_factor: float = Field(
        default=1.0,
        ge=0.8,
        le=2.0,
        description="Hệ số co giãn của vải (1.0 = không dãn, 1.2 = dãn 20%)",
        examples=[1.0]
    )
    size_chart: Dict[str, Dict[str, float]] = Field(
        ...,
        description="Bảng size động từ shop (hỗ trợ S/M/L, 1/2/3, 38/39/40)",
        examples=[{
            "S": {"bust": 90.0, "length": 68.0, "shoulder": 41.0, "waist": 82.0},
            "M": {"bust": 98.0, "length": 70.0, "shoulder": 44.0, "waist": 90.0},
            "L": {"bust": 106.0, "length": 72.0, "shoulder": 47.0, "waist": 98.0},
            "XL": {"bust": 114.0, "length": 74.0, "shoulder": 50.0, "waist": 106.0},
        }]
    )
    body_measurements: Optional[Dict[str, float]] = Field(
        default=None,
        description="Số đo 3 vòng thực tế từ M1 hoặc đo tay (nếu có: bust, waist, hip, shoulder)",
        examples=[{"bust": 92.0, "waist": 74.0, "hip": 96.0, "shoulder": 42.0}]
    )


class RecommendationDetail(BaseModel):
    """Thông tin chi tiết về size được AI đề xuất."""
    recommended_size: str = Field(..., description="Tên size tối ưu nhất", examples=["M"])
    fit_score: Optional[float] = Field(default=None, description="Điểm Fit Score tổng thể [0.0 - 100.0]", examples=[94.5])
    fit_class: Optional[str] = Field(default="Good", description="Phân loại ('Good', 'Too Tight', 'Too Loose')")
    confidence: float = Field(..., description="Độ tin cậy theo phân phối Gauss [0.0 - 1.0]", examples=[0.88])
    actual_bust_ease_cm: float = Field(..., description="Độ cử động thực tế vùng chính (cm)", examples=[6.0])
    reason: str = Field(..., description="Giải thích chi tiết lý do chọn size bằng tiếng Việt")
    region_breakdown: Optional[Dict[str, Any]] = Field(default=None, description="Đánh giá chi tiết từng phân vùng")
    all_sizes_analysis: Optional[List[Dict[str, Any]]] = Field(default=None, description="Phân tích điểm số chi tiết từng size")


class SizeRecommendationResponse(BaseModel):
    """Kết quả trả về cho Frontend sau khi phân tích kích cỡ."""
    status: str = Field(default="success", examples=["success"])
    recommendation: RecommendationDetail
    estimated_body_measurements: Dict[str, Any] = Field(
        ...,
        description="Số đo 4 vòng cơ thể (thực tế hoặc ước lượng từ Cao/Nặng/BMI)"
    )
    target_dimensions: Dict[str, Any] = Field(
        ...,
        description="Dải kích thước áo tối ưu theo loại vải và gu mặc"
    )
    all_candidates: Dict[str, Dict[str, Any]] = Field(
        ...,
        description="Đánh giá chi tiết của toàn bộ các size trong bảng size"
    )


# ==============================================================================
# 2. SCHEMAS CHO TRỢ LÝ ẢO STYLIST CHATBOT & GUARDRAILS
# ==============================================================================
class ChatStylistRequest(BaseModel):
    """Payload gửi tin nhắn của người dùng tới AI Stylist."""
    query: str = Field(..., min_length=1, description="Câu hỏi của người dùng", examples=["Anh có bụng bia mặc áo thun này size M có bị lộ bụng không?"])
    height_cm: Optional[float] = Field(default=None, ge=120.0, le=230.0, description="Chiều cao (cm), nếu người dùng đã cung cấp")
    weight_kg: Optional[float] = Field(default=None, ge=30.0, le=200.0, description="Cân nặng (kg), nếu người dùng đã cung cấp")
    gender: str = Field(default="male", description="Giới tính")
    garment_category: str = Field(default="tshirt", description="Loại trang phục")
    fit_preference: str = Field(default="regular", description="Gu mặc")
    character_name: Optional[str] = Field(default=None, description="Tên linh vật/trợ lý đang được chọn")
    size_chart: Optional[Dict[str, Dict[str, float]]] = Field(default=None, description="Bảng size áo đang xem")
    body_measurements: Optional[Dict[str, float]] = Field(default=None, description="Số đo cơ thể")
    current_trial_specs: Optional[Dict[str, Any]] = Field(default=None, description="Thông số size áo đang thử trên 3D viewer")
    fit_diagnostics: Optional[Dict[str, Any]] = Field(default=None, description="Chẩn đoán độ vừa từ Mesh 3D")


class ChatStylistResponse(BaseModel):
    """Phản hồi tư vấn từ AI Stylist."""
    status: str = Field(default="success", examples=["success"])
    reply: str = Field(..., description="Câu trả lời may đo chuyên nghiệp từ AI")
    source: str = Field(..., description="Nguồn câu trả lời: gemini_llm, lru_cache, rule_based_fallback hoặc ai_unavailable")
    is_refusal: bool = Field(..., description="Trường tương thích cũ; câu hỏi ngoài thời trang không còn bị chặn")


# ==============================================================================
# 3. SCHEMAS CHO ĐÁNH GIÁ ĐỘ VỪA VẶN 3D & CHẨN ĐOÁN (FIT EVALUATION)
# ==============================================================================
class FitEvaluationRequest(BaseModel):
    """Payload yêu cầu đánh giá độ vừa giữa cơ thể và thông số trang phục."""
    body_measurements: Dict[str, float] = Field(..., description="Số đo cơ thể (ngực, eo, hông, vai)", examples=[{"bust": 92.0, "waist": 78.0, "hip": 96.0, "shoulder": 42.0}])
    garment_specs: Dict[str, float] = Field(..., description="Thông số kích thước trang phục", examples=[{"bust": 98.0, "waist": 90.0, "length": 70.0, "shoulder": 44.0}])
    garment_category: str = Field(default="tshirt", description="Loại trang phục")


class FitEvaluationResponse(BaseModel):
    """Kết quả đánh giá độ vừa vặn và phân vùng."""
    status: str = Field(default="success")
    fit_score: float = Field(..., description="Điểm vừa vặn tổng thể [0.0 - 100.0]", examples=[88.5])
    fit_class: str = Field(..., description="Phân loại ('Too Tight', 'Good', 'Too Loose')", examples=["Good"])
    region_evaluations: Dict[str, str] = Field(..., description="Đánh giá chi tiết từng vùng", examples=[{"chest": "Good", "waist": "Good", "shoulder": "Good"}])
    diagnostics: Optional[Dict[str, Any]] = Field(default=None, description="Báo cáo chẩn đoán chi tiết")


# ==============================================================================
# 4. SCHEMAS KIỂM TRA TRẠNG THÁI SẴN SÀNG (AI HEALTH CHECK)
# ==============================================================================
class AiHealthResponse(BaseModel):
    status: str = Field(default="healthy")
    module: str = Field(default="M4: Fit & AI Intelligence")
    guardrail_active: bool = Field(default=False)
    cache_capacity: int = Field(default=256)
    advisor_ready: bool = Field(default=True)
    version: str = Field(default="1.0.0")


# ==============================================================================
# 5. SCHEMAS CHO BỘ ƯỚC LƯỢNG SỐ ĐO NHÂN TRẮC HỌC TỐI GIẢN (SPRINT 1)
# ==============================================================================
class BodyEstimationRequest(BaseModel):
    """Payload gửi lên từ Frontend để ước lượng số đo 4 vòng từ Cao + Nặng + Dáng người."""
    height_cm: float = Field(..., ge=120.0, le=230.0, description="Chiều cao người dùng (cm)", examples=[172.0])
    weight_kg: float = Field(..., ge=30.0, le=200.0, description="Cân nặng người dùng (kg)", examples=[68.0])
    gender: str = Field(default="male", description="Giới tính ('male', 'female', 'unisex')", examples=["male"])
    body_shape: str = Field(
        default="balanced",
        description="Dáng người ('balanced', 'athletic', 'inverted_triangle', 'apple', 'pear', 'hourglass', 'slim')",
        examples=["balanced"]
    )
    user_measurements: Optional[Dict[str, float]] = Field(
        default=None,
        description="Số đo thực tế khách tự nhập thêm (nếu có: bust, waist, hip, shoulder, inseam)",
        examples=[{"waist": 82.0}]
    )


class MeasurementFieldDetail(BaseModel):
    """Chi tiết từng chỉ số đo và nguồn gốc."""
    value: float = Field(..., description="Giá trị số đo (cm)")
    source: str = Field(..., description="Nguồn dữ liệu ('measured' | 'estimated')")
    confidence: float = Field(..., description="Độ tin cậy [0.0 - 100.0]")


class BodyEstimationResponse(BaseModel):
    """Kết quả ước lượng số đo cơ thể chuẩn nhân trắc học kèm độ tin cậy."""
    status: str = Field(default="success")
    height_cm: float
    weight_kg: float
    gender: str
    body_shape: str
    bmi: float
    body_category: str
    estimated_measurements: Dict[str, float]
    measurements_detail: Dict[str, MeasurementFieldDetail]
    overall_confidence_score: float
    overall_confidence_level: str


# ==============================================================================
# 5. SCHEMAS CHO SPRINT 3: CATALOG FIT & CROSS-GARMENT MAPPING
# ==============================================================================
class CatalogProductItem(BaseModel):
    """Mô tả một sản phẩm trong danh mục cần đánh giá Fit Score."""
    product_id: str = Field(..., description="ID định danh sản phẩm", examples=["prod_tshirt_01"])
    name: Optional[str] = Field(default=None, description="Tên sản phẩm", examples=["Áo Thun Cotton Compact"])
    garment_category: str = Field(default="tshirt", description="Loại đồ ('tshirt', 'pants', 'shirt', 'jacket')", examples=["tshirt"])
    size_chart: Dict[str, Dict[str, float]] = Field(..., description="Bảng size của sản phẩm")
    stretch_factor: float = Field(default=1.0, ge=0.8, le=2.0, description="Hệ số co giãn vải (1.0 = không dãn, 1.2 = dãn 20%)")


class CatalogFitScoresRequest(BaseModel):
    """Request tính Fit Score hàng loạt cho toàn bộ danh mục sản phẩm."""
    catalog_items: List[CatalogProductItem] = Field(..., min_length=1, description="Danh sách các sản phẩm cần khớp size")
    height_cm: Optional[float] = Field(default=None, ge=120.0, le=220.0, description="Chiều cao (cm)", examples=[172.0])
    weight_kg: Optional[float] = Field(default=None, ge=30.0, le=180.0, description="Cân nặng (kg)", examples=[68.0])
    gender: str = Field(default="unisex", description="Giới tính ('male', 'female', 'unisex')")
    body_shape: str = Field(default="balanced", description="Dáng người ('balanced', 'athletic', 'apple', 'slim')")
    fit_preference: str = Field(default="regular", description="Gu mặc ('regular', 'slim', 'oversized')")
    body_measurements: Optional[Dict[str, float]] = Field(default=None, description="Số đo thực tế nếu đã có")


class CatalogProductFitSummary(BaseModel):
    """Tóm tắt mức độ vừa vặn của một sản phẩm trong danh mục."""
    product_id: str
    name: Optional[str] = None
    recommended_size: Optional[str] = None
    fit_score: float = Field(..., description="Điểm Fit Score [0.0 - 100.0]")
    fit_class: str = Field(..., description="'Good', 'Too Tight', 'Too Loose'")
    fit_badge: str = Field(..., description="Huy hiệu hiển thị: 'perfect', 'good', 'wearable', 'tight'")
    badge_text_vi: str = Field(..., description="Nội dung huy hiệu tiếng Việt")
    is_compatible: bool = Field(..., description="Có khuyến nghị người dùng mua sản phẩm này hay không")
    actual_ease_cm: float = Field(..., description="Độ cử động thực tế vùng chính (cm)")
    reason: str = Field(..., description="Lý do tóm tắt")


class CatalogFitScoresResponse(BaseModel):
    """Kết quả trả về Fit Score hàng loạt cho Catalog."""
    status: str = Field(default="success")
    total_evaluated: int
    user_body_profile: Dict[str, Any]
    catalog_fits: Dict[str, CatalogProductFitSummary]


class CrossGarmentRequest(BaseModel):
    """Request ánh xạ kích cỡ chéo (Áo <-> Quần)."""
    reference_size: str = Field(..., description="Size gốc (VD: 'M', 'L', '30')", examples=["M"])
    from_category: str = Field(default="top", description="Danh mục gốc ('top' hoặc 'bottom')", examples=["top"])
    to_category: str = Field(default="bottom", description="Danh mục đích ('top' hoặc 'bottom')", examples=["bottom"])
    fit_preference: str = Field(default="regular", description="Gu mặc ('regular', 'slim', 'oversized')", examples=["regular"])


class CrossGarmentResponse(BaseModel):
    """Kết quả suy diễn kích cỡ tương thích chéo."""
    status: str = Field(default="success")
    reference_size: str
    from_category: str
    to_category: str
    recommended_size: str
    recommended_letter_size: Optional[str] = None
    all_compatible_sizes: Optional[List[str]] = None
    estimated_waist_range_cm: Optional[List[float]] = None
    estimated_hip_range_cm: Optional[List[float]] = None
    confidence: float
    advice: str


# ==============================================================================
# 5. SCHEMAS CHO ĐÁNH GIÁ ĐỘ VỪA TRỰC TIẾP (DIRECT FIT EVALUATION)
# ==============================================================================
class FitEvaluationRequest(BaseModel):
    """Payload gửi lên từ Frontend để đánh giá chi tiết độ vừa của trang phục cụ thể."""
    body_measurements: Dict[str, float] = Field(..., description="Số đo cơ thể (bust, waist, hip, shoulder)")
    garment_specs: Dict[str, float] = Field(..., description="Thông số may đo của chiếc áo/quần cụ thể (bust, waist, hip, shoulder, length)")
    garment_category: str = Field(default="tshirt", description="Loại đồ ('tshirt', 'shirt', 'jacket', 'pants', 'trousers')")
    stretch_factor: float = Field(default=1.0, ge=0.8, le=2.0, description="Hệ số co giãn vải")
    fit_preference: str = Field(default="regular", description="Gu mặc mong muốn ('regular', 'slim', 'oversized')")


class FitEvaluationResponse(BaseModel):
    """Kết quả phân tích độ vừa vặn và phân vùng giải phẫu của trang phục đang thử."""
    status: str = Field(default="success")
    fit_score: float = Field(..., description="Điểm Fit Score [0.0 - 100.0]")
    fit_class: str = Field(..., description="'Good', 'Too Tight', hoặc 'Too Loose'")
    region_evaluations: Dict[str, str] = Field(..., description="Đánh giá chi tiết từng vùng: chest, waist, hip, shoulder, length")
    diagnostics: Dict[str, float] = Field(default_factory=dict, description="Độ cử động chênh lệch so với cơ thể (cm)")
    reason: Optional[str] = None

