"""AI Fit Stylist Chatbot Agent for Virtual Try-On Platform (Module M4).

Cung cấp:
Trả lời câu hỏi tổng quát qua Gemini và hỗ trợ tư vấn size khi có dữ liệu thử đồ.
"""

import asyncio
import hashlib
import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, Optional
import urllib.error
import urllib.request
from dotenv import load_dotenv

from ai.chatbot.guardrails import ConcurrencyGovernor, LRUResponseCache
from ai.chatbot.prompt_templates import (
    SYSTEM_INSTRUCTION_STYLIST,
    build_stylist_context_prompt,
)
from ai.models.dynamic_size_advisor import (
    DEFAULT_GARMENT_SIZE_CHART,
    DynamicSizeAdvisor,
)


PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")
logger = logging.getLogger(__name__)

PANTS_STANDARD_CHART = {
    "29": {"waist": 76.0, "hip": 92.0, "inseam": 74.0, "length": 98.0},
    "30": {"waist": 80.0, "hip": 96.0, "inseam": 75.0, "length": 100.0},
    "31": {"waist": 84.0, "hip": 100.0, "inseam": 76.0, "length": 101.0},
    "32": {"waist": 88.0, "hip": 104.0, "inseam": 77.0, "length": 102.0},
    "34": {"waist": 94.0, "hip": 110.0, "inseam": 78.0, "length": 104.0},
}


def extract_height_weight_from_query(query: str) -> tuple[Optional[float], Optional[float]]:
    """Trích xuất chiều cao (cm) và cân nặng (kg) từ văn bản tiếng Việt tự nhiên."""
    h: Optional[float] = None
    w: Optional[float] = None
    q = query.lower()

    # 1m70, 1.70m, 1m7
    m1 = re.search(r"\b1[m\.](\d{1,2})\b", q)
    if m1:
        val = m1.group(1)
        h = 100.0 + (float(val) * 10 if len(val) == 1 else float(val))
    else:
        m2 = re.search(r"(\d{2,3})\s*cm\b", q)
        if m2:
            h = float(m2.group(1))
        else:
            m3 = re.search(r"(?:cao|chiều cao)\s*(\d{2,3})\b", q)
            if m3:
                h = float(m3.group(1))

    m_w = re.search(r"(\d{2,3}(?:\.\d+)?)\s*kg\b", q)
    if m_w:
        w = float(m_w.group(1))
    else:
        m_w2 = re.search(r"(?:nặng|cân nặng)\s*(\d{2,3})\b", q)
        if m_w2:
            w = float(m_w2.group(1))

    return h, w


class FitStylistChatbot:
    """Tác nhân AI tư vấn thời trang ảo (Virtual Try-On AI Stylist)."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: Optional[str] = None,
        max_concurrent: int = 10,
        cache_capacity: int = 256,
    ) -> None:
        self.api_key = api_key if api_key is not None else (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
        self.model_name = model_name or os.environ.get("GEMINI_MODEL", "Gemini 2.5 Flash Lite")
        self.cache = LRUResponseCache(capacity=cache_capacity)
        self.governor = ConcurrencyGovernor(max_concurrent_requests=max_concurrent)
        self.advisor = DynamicSizeAdvisor()

    def _generate_rule_based_advice(
        self,
        user_query: str,
        user_profile: Optional[Dict[str, Any]] = None,
        size_chart: Optional[Dict[str, Dict[str, float]]] = None,
        fit_diagnostics: Optional[Dict[str, Any]] = None,
        garment_category: str = "tshirt",
        fit_preference: str = "regular",
    ) -> str:
        """Bộ sinh lời khuyên may đo và thời trang phong phú khi không kết nối LLM API bên ngoài."""
        q_lower = user_query.lower()

        # 1. Câu hỏi về phối đồ (Mix & Match / Styling)
        if any(w in q_lower for w in ["phối", "kết hợp", "mặc với", "outfit", "mix", "kèm"]):
            return (
                "Chào bạn! Dưới đây là các gợi ý phối đồ (Mix & Match) chuẩn phong cách Stylist:\n"
                "1. **Phong cách Năng động / Trẻ trung:** Phối Áo thun (Cotton Compact/Oversize) cùng Quần Jeans ống suông hoặc Quần Cargo, mang sneaker trắng.\n"
                "2. **Phong cách Lịch sự / Smart Casual:** Phối Áo Sơ mi Oxford cùng Quần Kaki / Quần Tây Chinos màu be hoặc xám than, đi kèm giày loafer.\n"
                "3. **Nguyên tắc phối màu tương phản:** Áo sáng màu (Trắng/Pastel) nên đi cùng Quần sẫm màu (Đen/Navy/Chàm) để tôn tỷ lệ chân dài và thon gọn hơn.\n"
                "Bạn có thể chọn thử trực tiếp từng món đồ trên người mẫu 3D ở phòng thử đồ để nhìn thấy hiệu ứng phối màu thực tế nhé!"
            )

        # 2. Câu hỏi về Form dáng / Độ co giãn vải
        if any(w in q_lower for w in ["form", "dáng", "chất liệu", "co giãn", "vải", "rộng"]):
            return (
                "Về form dáng và chất liệu sản phẩm tại nền tảng:\n"
                "- **Regular Fit (Vừa vặn):** Độ cử động ngực dôi +4 đến +7 cm (quần eo dôi +4 cm), ôm vừa vặn tự nhiên, thoải mái vận động hằng ngày.\n"
                "- **Slim Fit (Ôm sát):** Độ cử động dôi +1 đến +3 cm, tôn dáng thon gọn cho người có thể trạng cân đối.\n"
                "- **Oversized (Rộng rãi cá tính):** Độ cử động dôi +8 đến +14 cm, vai trễ phóng khoáng theo phong cách Streetwear.\n"
                "- **Độ co giãn:** Vải dệt kim (Spandex) có độ co giãn 4 chiều (stretch factor 1.15 - 1.25) đàn hồi cao; vải dệt thoi (Oxford/Denim) giữ form đứng lịch sự."
            )

        # 3. Câu hỏi về kích cỡ (Size Advice)
        profile = user_profile
        if not profile:
            h, w = extract_height_weight_from_query(user_query)
            h = h or 170.0
            w = w or 65.0
            profile = self.advisor.estimator.estimate_measurements(height_cm=h, weight_kg=w)

        h_val = profile.get("height", 170.0)
        w_val = profile.get("weight", 65.0)
        b_bust = profile.get("bust", 92.0)
        b_waist = profile.get("waist", 76.0)
        b_hip = profile.get("hip", 95.0)

        is_pants_query = any(w in q_lower for w in ["quần", "jean", "jeans", "pants", "short", "kaki", "trousers"]) or garment_category == "pants"

        if is_pants_query:
            chart = size_chart or PANTS_STANDARD_CHART
            adv_res = self.advisor.advise(
                height_cm=float(h_val),
                weight_kg=float(w_val),
                body_measurements=profile,
                size_chart=chart,
                garment_category="pants",
                fit_preference=fit_preference,
            )
            rec_size = adv_res["recommendation"]["recommended_size"]
            w_ease = adv_res["recommendation"]["actual_bust_ease_cm"]
            return (
                f"Chào bạn! Dựa trên thể trạng của bạn (chiều cao {h_val} cm, cân nặng {w_val} kg, vòng eo ước tính ~{b_waist:.1f} cm, vòng mông ~{b_hip:.1f} cm):\n"
                f"- **Kích cỡ Quần khuyến nghị:** **Size {rec_size}** (vòng eo quần {adv_res['recommendation']['garment_specs_cm'].get('waist', 80.0):.1f} cm).\n"
                f"- **Đánh giá form dáng:** Độ cử động eo {w_ease:+.1f} cm đạt chuẩn vừa vặn thoải mái, dễ chịu khi ngồi và di chuyển.\n"
                f"- **Mẹo chọn size:** Nếu bạn thích mặc ôm gọn ống đứng thì Size {rec_size} là tối ưu, nếu bụng có xu hướng tăng nhẹ sau ăn thì có thể chọn lớn hơn 1 size nhé!"
            )
        else:
            # Tư vấn áo (thun / sơ mi / khoác)
            chart = size_chart or DEFAULT_GARMENT_SIZE_CHART
            adv_res = self.advisor.advise(
                height_cm=float(h_val),
                weight_kg=float(w_val),
                body_measurements=profile,
                size_chart=chart,
                garment_category=garment_category,
                fit_preference=fit_preference,
            )
            rec = adv_res["recommendation"]
            rec_size = rec["recommended_size"]
            specs = rec["garment_specs_cm"]
            ease = rec["actual_bust_ease_cm"]
            cat_name = "áo sơ mi" if garment_category == "shirt" else ("áo khoác" if garment_category == "jacket" else "áo thun")

            return (
                f"Chào bạn! Dựa trên thể trạng của bạn (chiều cao {h_val} cm, cân nặng {w_val} kg, vòng ngực ~{b_bust:.1f} cm, vòng eo ~{b_waist:.1f} cm):\n"
                f"- **Kích cỡ Áo khuyến nghị:** **Size {rec_size}** (Vòng ngực áo {specs.get('bust', 98.0):.1f} cm, dài áo {specs.get('length', 70.0):.1f} cm).\n"
                f"- **Đánh giá form dáng:** Áo mang lại độ cử động {ease:+.1f} cm so với cơ thể, ôm vừa vặn tôn dáng chuẩn Regular Fit.\n"
                f"- **Gợi ý gu mặc:** Nếu bạn thích mặc phong cách rộng rãi (Oversized) hoặc giấu bụng, bạn có thể chọn tăng lên 1 size nhé!"
            )

    def _call_gemini_rest_api(self, prompt: str) -> str:
        """Gọi Google Gemini REST API thông qua thư viện chuẩn urllib (Không phụ thuộc pip bên ngoài)."""
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY chưa được thiết lập.")

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model_name}:generateContent"
        headers = {"Content-Type": "application/json", "x-goog-api-key": self.api_key}

        payload = {
            "contents": [
                {
                    "parts": [{"text": prompt}]
                }
            ],
            "systemInstruction": {
                "parts": [{"text": SYSTEM_INSTRUCTION_STYLIST}]
            },
            "generationConfig": {
                "maxOutputTokens": 1024,
            },
        }
        if self.model_name == "gemini-3.8-flash":
            payload["generationConfig"]["thinkingConfig"] = {"thinkingLevel": "low"}

        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )

        with urllib.request.urlopen(req, timeout=30.0) as response:
            result_data = json.loads(response.read().decode("utf-8"))
            candidates = result_data.get("candidates", [])
            if candidates:
                parts = candidates[0].get("content", {}).get("parts", [])
                reply = "\n".join(
                    str(part.get("text", "")) for part in parts if not part.get("thought")
                ).strip()
                if reply:
                    return reply

        raise RuntimeError("Không nhận được phản hồi hợp lệ từ Gemini API.")

    async def ask_async(
        self,
        user_query: str,
        height_cm: Optional[float] = None,
        weight_kg: Optional[float] = None,
        body_measurements: Optional[Dict[str, float]] = None,
        size_chart: Optional[Dict[str, Dict[str, float]]] = None,
        current_trial_specs: Optional[Dict[str, Any]] = None,
        fit_diagnostics: Optional[Dict[str, Any]] = None,
        garment_category: str = "tshirt",
        fit_preference: str = "regular",
    ) -> Dict[str, Any]:
        """Trả lời câu hỏi bằng Gemini và tư vấn size khi có dữ liệu phù hợp.

        Args:
            user_query: Câu hỏi của người dùng.
            height_cm: Chiều cao (cm).
            weight_kg: Cân nặng (kg).
            body_measurements: Số đo cơ thể (ngực, eo, vai, hông).
            size_chart: Bảng thông số kỹ thuật của sản phẩm.
            current_trial_specs: Thông số chiếc áo cụ thể đang thử trên 3D.
            fit_diagnostics: Kết quả chẩn đoán vùng từ 3D Mesh.
            garment_category: 'tshirt', 'shirt', 'jacket', 'trousers'.
            fit_preference: 'regular', 'slim', 'oversized'.

        Returns:
            Dictionary chứa 'reply', 'is_refusal' và 'source'.
        """
        if not user_query.strip():
            return {"reply": "Vui lòng nhập câu hỏi.", "is_refusal": False, "source": "validation"}

        logger.info("Fashion Stylist AI processing query: '%s' (h=%s, w=%s, cat=%s)", user_query, height_cm, weight_kg, garment_category)

        # Trích xuất chiều cao/cân nặng từ câu hỏi nếu chưa truyền vào
        if height_cm is None or weight_kg is None:
            ext_h, ext_w = extract_height_weight_from_query(user_query)
            height_cm = height_cm or ext_h
            weight_kg = weight_kg or ext_w

        # Only construct body measurements when the caller supplied them.
        if body_measurements:
            height_cm = height_cm or body_measurements.get("height")
            weight_kg = weight_kg or body_measurements.get("weight")
        profile = None
        if height_cm is not None and weight_kg is not None:
            profile = self.advisor.estimator.estimate_measurements(
                height_cm=height_cm,
                weight_kg=weight_kg,
                exact_measurements=body_measurements,
            )

        prompt = build_stylist_context_prompt(
            user_query=user_query,
            user_profile=profile or body_measurements,
            size_chart=size_chart,
            current_trial_specs=current_trial_specs,
            fit_diagnostics=fit_diagnostics,
            garment_category=garment_category,
            fit_preference=fit_preference,
        )
        context_hash = hashlib.sha256(f"{self.model_name}:{prompt}".encode("utf-8")).hexdigest()
        cached_reply = self.cache.get(user_query, context_hash=context_hash)
        if cached_reply:
            return {"reply": cached_reply, "is_refusal": False, "source": "lru_cache"}

        await self.governor.acquire()
        try:
            if self.api_key:
                loop = asyncio.get_event_loop()
                reply = await loop.run_in_executor(None, self._call_gemini_rest_api, prompt)
                source = "gemini_llm"
            else:
                raise RuntimeError("Gemini API key is unavailable")
        except Exception as exc:
            if self.api_key:
                logger.warning("Gemini chat request failed (%s), switching to Rule-Based Stylist", getattr(exc, "code", type(exc).__name__))
            else:
                logger.info("GEMINI_API_KEY chưa cấu hình. Kích hoạt bộ máy Rule-Based Fashion AI Stylist cục bộ.")

            try:
                reply = self._generate_rule_based_advice(
                    user_query=user_query,
                    user_profile=profile,
                    size_chart=size_chart,
                    fit_diagnostics=fit_diagnostics,
                    garment_category=garment_category,
                    fit_preference=fit_preference,
                )
                source = "rule_based_fallback"
            except Exception as inner_exc:
                logger.exception("Rule-based stylist advice failed: %s", inner_exc)
                reply = "Chào bạn! Hiện tại hệ thống đang đồng bộ dữ liệu. Bạn hãy cho mình biết chiều cao và cân nặng để mình tư vấn size chính xác nhé!"
                source = "ai_unavailable"
        finally:
            self.governor.release()

        if source == "gemini_llm":
            self.cache.set(user_query, reply, context_hash=context_hash)

        return {
            "reply": reply,
            "is_refusal": False,
            "source": source,
        }

    def ask(
        self,
        user_query: str,
        height_cm: Optional[float] = None,
        weight_kg: Optional[float] = None,
        body_measurements: Optional[Dict[str, float]] = None,
        size_chart: Optional[Dict[str, Dict[str, float]]] = None,
        current_trial_specs: Optional[Dict[str, Any]] = None,
        fit_diagnostics: Optional[Dict[str, Any]] = None,
        garment_category: str = "tshirt",
        fit_preference: str = "regular",
    ) -> Dict[str, Any]:
        """Tư vấn kích cỡ và form dáng đồng bộ (Synchronous Wrapper)."""
        coro = self.ask_async(
            user_query=user_query,
            height_cm=height_cm,
            weight_kg=weight_kg,
            body_measurements=body_measurements,
            size_chart=size_chart,
            current_trial_specs=current_trial_specs,
            fit_diagnostics=fit_diagnostics,
            garment_category=garment_category,
            fit_preference=fit_preference,
        )

        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None

        if loop and loop.is_running():
            import concurrent.futures
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                return executor.submit(asyncio.run, coro).result()
        else:
            return asyncio.run(coro)
