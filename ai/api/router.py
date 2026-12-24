"""FastAPI Router for Module M4: Fit & AI Recommendation Services.

Cung cấp các API RESTful:
- POST /api/v1/ai/recommend-size: Nhận diện và gợi ý size phù hợp từ vóc dáng và bảng size bất kỳ.
- POST /api/v1/ai/chat: Trợ lý ảo may đo tư vấn phong cách, có Guardrail chống spam và LRU Cache.
- POST /api/v1/ai/evaluate-fit: Đánh giá độ vừa vặn và điểm Fit Score giữa cơ thể và trang phục.
- GET  /api/v1/ai/health: Kiểm tra trạng thái hoạt động của hệ thống AI.
"""

import logging
from typing import Any, Dict
from fastapi import APIRouter, HTTPException, status

from ai.api.schemas import (
    AiHealthResponse,
    BodyEstimationRequest,
    BodyEstimationResponse,
    CatalogFitScoresRequest,
    CatalogFitScoresResponse,
    CatalogProductFitSummary,
    ChatStylistRequest,
    ChatStylistResponse,
    CrossGarmentRequest,
    CrossGarmentResponse,
    FitEvaluationRequest,
    FitEvaluationResponse,
    MeasurementFieldDetail,
    RecommendationDetail,
    SizeRecommendationRequest,
    SizeRecommendationResponse,
)
from ai.chatbot.stylist_agent import FitStylistChatbot
from ai.models.dynamic_size_advisor import (
    AnthropometricEstimator,
    CrossGarmentMapper,
    DynamicSizeAdvisor,
)

from fit.score.fit_score import compute_fit_score

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai", tags=["AI & Fit Recommendation"])

# Khởi tạo singleton services
_advisor = DynamicSizeAdvisor()
_chatbot = FitStylistChatbot()


# ==============================================================================
# 1. HEALTH CHECK ENDPOINT
# ==============================================================================
@router.get(
    "/health",
    response_model=AiHealthResponse,
    summary="Kiểm tra trạng thái sẵn sàng của AI Router",
)
async def ai_health_check() -> AiHealthResponse:
    """Trả về trạng thái hoạt động của các phân hệ AI M4."""
    return AiHealthResponse(
        status="healthy",
        module="M4: Fit & AI Intelligence",
        guardrail_active=False,
        cache_capacity=256,
        advisor_ready=True,
        version="1.0.0",
    )


# ==============================================================================
# 2. DYNAMIC SIZE RECOMMENDATION ENDPOINT
# ==============================================================================
@router.post(
    "/recommend-size",
    response_model=SizeRecommendationResponse,
    summary="Khuyến nghị kích cỡ động thích ứng theo vóc dáng và bảng size shop",
)
async def recommend_size(payload: SizeRecommendationRequest) -> SizeRecommendationResponse:
    """Khớp size thông minh với bất kỳ bảng size nào (S/M/L, 1/2/3, 38/39/40).
    
    Hệ thống tự động:
    - Ước lượng 4 vòng từ Chiều cao, Cân nặng, BMI (hoặc ưu tiên số đo 3D từ M1 nếu có).
    - Tính toán độ cử động (Ease) tối ưu theo loại vải (Knit co giãn vs Woven không dãn).
    - Tính điểm tin cậy (Confidence) theo hàm Gauss.
    """
    try:
        result = _advisor.advise(
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            size_chart=payload.size_chart,
            gender=payload.gender,
            body_shape=payload.body_shape or "balanced",
            garment_category=payload.garment_category,
            fit_preference=payload.fit_preference,
            stretch_factor=payload.stretch_factor,
            body_measurements=payload.body_measurements,
        )

        rec = result["recommendation"]
        recommendation_detail = RecommendationDetail(
            recommended_size=rec["recommended_size"],
            fit_score=rec.get("fit_score"),
            fit_class=rec.get("fit_class", "Good"),
            confidence=rec["confidence"],
            actual_bust_ease_cm=rec["actual_bust_ease_cm"],
            reason=rec["reason"],
            region_breakdown=rec.get("region_breakdown"),
            all_sizes_analysis=rec.get("all_sizes_analysis"),
        )

        all_candidates_dict = {
            item["size"]: item for item in rec.get("all_sizes_analysis", [])
        }

        return SizeRecommendationResponse(
            status="success",
            recommendation=recommendation_detail,
            estimated_body_measurements=result.get("body_profile", {}),
            target_dimensions=result.get("target_garment_dimension_range", {}),
            all_candidates=all_candidates_dict,
        )
    except Exception as exc:
        logger.exception("Lỗi khi xử lý khuyến nghị kích cỡ: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi phân tích kích cỡ: {str(exc)}",
        ) from exc


# ==============================================================================
# 3. AI FIT STYLIST CHAT ENDPOINT
# ==============================================================================
@router.post(
    "/chat",
    response_model=ChatStylistResponse,
    summary="Trợ lý ảo Stylist tư vấn trang phục & kích cỡ (Bất đồng bộ & An toàn)",
)
async def chat_stylist(payload: ChatStylistRequest) -> ChatStylistResponse:
    """Trả lời câu hỏi chung qua Gemini; tư vấn size khi có dữ liệu thử đồ."""
    try:
        response = await _chatbot.ask_async(
            user_query=payload.query,
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            body_measurements=payload.body_measurements,
            size_chart=payload.size_chart,
            current_trial_specs=payload.current_trial_specs,
            fit_diagnostics=payload.fit_diagnostics,
            garment_category=payload.garment_category,
            fit_preference=payload.fit_preference,
            character_name=payload.character_name,
        )

        return ChatStylistResponse(
            status="success",
            reply=response["reply"],
            source=response["source"],
            is_refusal=response["is_refusal"],
        )
    except Exception as exc:
        logger.exception("Lỗi trong xử lý AI Stylist Chat: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi xử lý tư vấn: {str(exc)}",
        ) from exc


# ==============================================================================
# 4. FIT EVALUATION ENDPOINT
# ==============================================================================
# ==============================================================================
# 5. MINIMAL BODY ESTIMATION ENDPOINT (SPRINT 1)
# ==============================================================================
@router.post(
    "/estimate-body",
    response_model=BodyEstimationResponse,
    summary="Ước lượng số đo cơ thể chuẩn nhân trắc học từ Chiều cao, Cân nặng và Dáng người (Sprint 1)",
)
async def estimate_body_profile(payload: BodyEstimationRequest) -> BodyEstimationResponse:
    """Chuyển đổi thông tin cơ bản (Chiều cao, Cân nặng, Dáng người) thành số đo 4 vòng kèm độ tin cậy."""
    try:
        profile = AnthropometricEstimator.estimate_measurements(
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            gender=payload.gender,
            body_shape=payload.body_shape,
            exact_measurements=payload.user_measurements,
        )

        detail_map = {}
        for k, v in profile.get("measurements_detail", {}).items():
            detail_map[k] = MeasurementFieldDetail(
                value=v["value"],
                source=v["source"],
                confidence=v["confidence"],
            )

        return BodyEstimationResponse(
            status="success",
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            gender=payload.gender,
            body_shape=profile.get("body_shape", payload.body_shape),
            bmi=profile.get("bmi", 21.5),
            body_category=profile.get("body_category", "Cân đối"),
            estimated_measurements=profile.get("estimated_measurements", {}),
            measurements_detail=detail_map,
            overall_confidence_score=profile.get("overall_confidence_score", 65.0),
            overall_confidence_level=profile.get("overall_confidence_level", "medium"),
        )
    except Exception as exc:
        logger.exception("Lỗi khi ước lượng số đo nhân trắc học: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi tính toán số đo cơ thể: {str(exc)}",
        ) from exc


# ==============================================================================
# 5. SPRINT 3: BATCH CATALOG FIT SCORES ENDPOINT
# ==============================================================================
@router.post(
    "/catalog-fit-scores",
    response_model=CatalogFitScoresResponse,
    summary="Tính nhanh Fit Score và gợi ý size hàng loạt cho toàn bộ danh mục sản phẩm",
)
async def catalog_fit_scores(payload: CatalogFitScoresRequest) -> CatalogFitScoresResponse:
    """Tính toán nhanh Fit Score cho danh sách N sản phẩm trong danh mục.
    
    Phục vụ Frontend gắn badge 'Vừa vặn hoàn hảo', 'Vừa vặn' ngay trên Catalog grid view.
    """
    try:
        items = [item.model_dump() for item in payload.catalog_items]
        eval_result = _advisor.batch_evaluate_catalog(
            catalog_items=items,
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            gender=payload.gender,
            body_shape=payload.body_shape,
            fit_preference=payload.fit_preference,
            body_measurements=payload.body_measurements,
        )

        fits_map: Dict[str, CatalogProductFitSummary] = {}
        for pid, data in eval_result["catalog_fits"].items():
            fits_map[pid] = CatalogProductFitSummary(
                product_id=data["product_id"],
                name=data.get("name"),
                recommended_size=data.get("recommended_size"),
                fit_score=data["fit_score"],
                fit_class=data["fit_class"],
                fit_badge=data["fit_badge"],
                badge_text_vi=data["badge_text_vi"],
                is_compatible=data["is_compatible"],
                actual_ease_cm=data["actual_ease_cm"],
                reason=data["reason"],
            )

        return CatalogFitScoresResponse(
            status="success",
            total_evaluated=eval_result["total_evaluated"],
            user_body_profile=eval_result["user_body_profile"],
            catalog_fits=fits_map,
        )
    except Exception as exc:
        logger.exception("Lỗi khi tính Fit Score danh mục: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi tính toán Fit Score danh mục: {str(exc)}",
        ) from exc


# ==============================================================================
# 6. SPRINT 3: CROSS-GARMENT SIZE MAPPING ENDPOINT
# ==============================================================================
@router.post(
    "/cross-garment-size",
    response_model=CrossGarmentResponse,
    summary="Ánh xạ kích cỡ chéo (Gợi ý Quần từ Size Áo hoặc ngược lại)",
)
async def cross_garment_size(payload: CrossGarmentRequest) -> CrossGarmentResponse:
    """Suy diễn kích cỡ chéo khi người dùng chỉ nhớ size của một loại trang phục.
    
    Ví dụ: Khách chọn Áo size M -> Tự động gợi ý Quần size 30-31.
    """
    try:
        res = CrossGarmentMapper.map_size(
            reference_size=payload.reference_size,
            from_category=payload.from_category,
            to_category=payload.to_category,
            fit_preference=payload.fit_preference,
        )

        return CrossGarmentResponse(
            status="success",
            reference_size=res["reference_size"],
            from_category=res["from_category"],
            to_category=res["to_category"],
            recommended_size=res["recommended_size"],
            recommended_letter_size=res.get("recommended_letter_size"),
            all_compatible_sizes=res.get("all_compatible_sizes"),
            estimated_waist_range_cm=res.get("estimated_waist_range_cm"),
            estimated_hip_range_cm=res.get("estimated_hip_range_cm"),
            confidence=res["confidence"],
            advice=res["advice"],
        )
    except Exception as exc:
        logger.exception("Lỗi khi ánh xạ size chéo: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi ánh xạ kích cỡ chéo: {str(exc)}",
        ) from exc


# ==============================================================================
# 7. DIRECT FIT EVALUATION ENDPOINT
# ==============================================================================
@router.post(
    "/evaluate-fit",
    response_model=FitEvaluationResponse,
    summary="Đánh giá độ vừa vặn và điểm Fit Score giữa cơ thể và trang phục",
)
def evaluate_fit(payload: FitEvaluationRequest) -> FitEvaluationResponse:
    from fit.product_fit import evaluate_measurements
    try:
        return FitEvaluationResponse(**evaluate_measurements(
            payload.body_measurements, payload.garment_specs, payload.garment_category,
            payload.fit_preference, payload.stretch_factor,
        ))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ==============================================================================
# 5. SHIMEJI MASCOT SPRITE PROXY & CACHE ENDPOINT
# ==============================================================================
@router.get("/shimeji-sprite")
async def get_shimeji_sprite(slug: str, frame: int = 1):
    from ai.api.sprites import sprite
    return await sprite(slug, frame)
