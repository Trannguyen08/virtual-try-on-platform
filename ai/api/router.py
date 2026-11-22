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
@router.post(
    "/evaluate-fit",
    response_model=FitEvaluationResponse,
    summary="Đánh giá độ vừa vặn và điểm Fit Score giữa cơ thể và trang phục",
)
async def evaluate_fit(payload: FitEvaluationRequest) -> FitEvaluationResponse:
    """Đánh giá chênh lệch kích thước và xếp loại độ vừa (Too Tight, Good, Too Loose)."""
    try:
        body = payload.body_measurements
        garment = payload.garment_specs
        cat = payload.garment_category.lower()

        # Tính độ cử động từng vùng
        bust_ease = garment.get("bust", 0.0) - body.get("bust", 0.0) if ("bust" in garment and "bust" in body) else 0.0
        waist_ease = garment.get("waist", 0.0) - body.get("waist", 0.0) if ("waist" in garment and "waist" in body) else 0.0
        shoulder_ease = garment.get("shoulder", 0.0) - body.get("shoulder", 0.0) if ("shoulder" in garment and "shoulder" in body) else 0.0
        hip_ease = garment.get("hip", 0.0) - body.get("hip", 0.0) if ("hip" in garment and "hip" in body) else 0.0

        # Phân lớp từng vùng
        def classify_ease(ease: float, min_ok: float, max_ok: float) -> str:
            if ease < min_ok:
                return "Too Tight"
            elif ease > max_ok:
                return "Too Loose"
            return "Good"

        is_pants = cat in ["pants", "pant", "trousers", "bottom", "jeans", "shorts"]
        is_knit = cat in ["tshirt", "t_shirt"]

        if is_pants:
            # Quần tập trung vào Vòng eo và Vòng hông
            region_evals = {
                "waist": classify_ease(waist_ease, 1.0, 8.0),
                "hip": classify_ease(hip_ease, 2.0, 10.0),
            }
            # Giữ trường chest nếu client yêu cầu đồng nhất
            region_evals["chest"] = "Good"

            primary_ease = min(waist_ease, hip_ease) if ("hip" in garment and "hip" in body) else waist_ease
            pen_score = 100.0 if primary_ease >= 1.0 else max(0.0, 100.0 - abs(1.0 - primary_ease) * 15.0)
            dist_score = max(0.0, 100.0 - abs(primary_ease - 4.0) * 8.0)
            cov_score = 92.0
        else:
            min_bust = 2.0 if is_knit else 4.0
            max_bust = 14.0 if is_knit else 12.0

            region_evals = {
                "chest": classify_ease(bust_ease, min_bust, max_bust),
                "waist": classify_ease(waist_ease, 2.0, 16.0),
                "shoulder": classify_ease(shoulder_ease, -1.0, 4.0),
            }
            if "hip" in garment and "hip" in body:
                region_evals["hip"] = classify_ease(hip_ease, 2.0, 12.0)

            pen_score = 100.0 if bust_ease >= min_bust else max(0.0, 100.0 - abs(min_bust - bust_ease) * 15.0)
            dist_score = max(0.0, 100.0 - abs(bust_ease - (min_bust + 3.0)) * 6.0)
            cov_score = 92.0

        overall_score = compute_fit_score(pen_score, dist_score, cov_score)

        if overall_score >= 80.0 and all(v == "Good" for v in region_evals.values()):
            fit_class = "Good"
        elif any(v == "Too Tight" for v in region_evals.values()) or (bust_ease < 0 and not is_pants) or (is_pants and waist_ease < 0):
            fit_class = "Too Tight"
        else:
            fit_class = "Too Loose"

        diagnostics_dict = {
            "bust_ease_cm": round(bust_ease, 2),
            "waist_ease_cm": round(waist_ease, 2),
            "shoulder_ease_cm": round(shoulder_ease, 2),
        }
        if "hip" in garment and "hip" in body:
            diagnostics_dict["hip_ease_cm"] = round(hip_ease, 2)

        return FitEvaluationResponse(
            status="success",
            fit_score=overall_score,
            fit_class=fit_class,
            region_evaluations=region_evals,
            diagnostics=diagnostics_dict,
        )
    except Exception as exc:
        logger.exception("Lỗi khi đánh giá độ vừa vặn: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi tính toán độ vừa vặn: {str(exc)}",
        ) from exc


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
    summary="Đánh giá chi tiết độ vừa vặn giữa số đo cơ thể và trang phục đang thử",
)
async def evaluate_fit(payload: FitEvaluationRequest) -> FitEvaluationResponse:
    """Đánh giá chi tiết Fit Score và phân loại căng chật / vừa vặn / rộng rãi từng vùng giải phẫu."""
    try:
        single_chart = {"current": payload.garment_specs}
        res = _advisor.matcher.match_size_chart(
            body_measurements=payload.body_measurements,
            size_chart=single_chart,
            fit_preference=payload.fit_preference,
            garment_category=payload.garment_category,
            stretch_factor=payload.stretch_factor,
        )
        rec = res["recommendation"]
        all_analysis = rec.get("all_sizes_analysis", [])
        target_item = all_analysis[0] if all_analysis else {}

        fit_score = target_item.get("fit_score", rec.get("fit_score", 92.0))
        fit_class = target_item.get("fit_class", rec.get("fit_class", "Good"))
        raw_regions = target_item.get("region_breakdown", {})

        region_evaluations: Dict[str, str] = {}
        diagnostics: Dict[str, float] = {}

        for r_name, r_info in raw_regions.items():
            if isinstance(r_info, dict):
                region_evaluations[r_name] = r_info.get("status", "Good")
                if "diff_cm" in r_info:
                    diagnostics[f"{r_name}_ease_cm"] = r_info["diff_cm"]

        if "bust_ease_cm" not in diagnostics and "chest_ease_cm" in diagnostics:
            diagnostics["bust_ease_cm"] = diagnostics["chest_ease_cm"]

        return FitEvaluationResponse(
            status="success",
            fit_score=round(float(fit_score), 1),
            fit_class=fit_class,
            region_evaluations=region_evaluations,
            diagnostics=diagnostics,
            reason=rec.get("reason", target_item.get("fit_category", "Vừa vặn")),
        )
    except Exception as exc:
        logger.exception("Lỗi khi đánh giá độ vừa: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lỗi đánh giá độ vừa: {str(exc)}",
        ) from exc


# ==============================================================================
# 5. SHIMEJI MASCOT SPRITE PROXY & CACHE ENDPOINT
# ==============================================================================
@router.get(
    "/shimeji-sprite",
    summary="Proxy và Cache hình ảnh linh vật Shimeji từ Shimejis.xyz",
)
async def get_shimeji_sprite(slug: str, frame: int = 1):
    """Lấy frame hoạt ảnh Shimeji qua proxy backend với Referer hợp lệ và disk cache."""
    import os
    import urllib.request
    from fastapi.responses import FileResponse, Response

    clean_slug = slug.strip().lower()

    # 1. Ưu tiên phục vụ linh vật 3D Chibi vector bundled nội bộ
    local_map = {
        "naruto": "naruto",
        "bot-neo": "bot-neo",
        "pikachu": "pikachu",
        "anya": "anya",
        "anya-forger": "anya",
    }
    if clean_slug in local_map:
        local_name = local_map[clean_slug]
        local_file = os.path.join(
            os.path.dirname(__file__),
            "..",
            "..",
            "frontend",
            "public",
            "images",
            "mascots",
            local_name,
            f"shime{frame}.svg",
        )
        if os.path.exists(local_file):
            return FileResponse(local_file, media_type="image/svg+xml")

    # 2. Kiểm tra cache trên đĩa
    cache_dir = os.path.join("data", "cache", "shimeji", clean_slug)
    os.makedirs(cache_dir, exist_ok=True)
    cached_path = os.path.join(cache_dir, f"shime{frame}.png")
    if os.path.exists(cached_path):
        return FileResponse(cached_path, media_type="image/png")

    # 3. Tải từ remote với Referer header chống 403 Forbidden
    remote_url = f"https://sprites.shimejis.xyz/directory/{clean_slug}/img/shime{frame}.png"
    try:
        req = urllib.request.Request(
            remote_url,
            headers={
                "Referer": "https://shimejis.xyz/",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
        )
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            data = resp.read()
            with open(cached_path, "wb") as f:
                f.write(data)
            return Response(content=data, media_type="image/png")
    except Exception as exc:
        logger.debug("Không thể tải remote sprite %s (frame %d): %s", clean_slug, frame, exc)
        raise HTTPException(status_code=404, detail=f"Sprite frame {frame} not found for {clean_slug}")



