"""Prompts for the Virtual Try-On assistant."""

from typing import Any, Dict, Optional


# Kept for older callers of DomainGuardrail; the chat endpoint no longer uses it.
STANDARD_REFUSAL_MESSAGE = (
    "Dạ em là Trợ lý Tư vấn Kích cỡ của Virtual Try-On Platform. "
    "Em chỉ có thể hỗ trợ anh/chị chọn size, kiểm tra độ vừa vặn và tư vấn form dáng trang phục thôi ạ! "
    "Anh/chị đang quan tâm đến sản phẩm nào để em tư vấn kích cỡ chuẩn nhất ạ?"
)

SYSTEM_INSTRUCTION_STYLIST = """Bạn là Bạn Đồng Hành & Cố Vấn May Đo 3D thông minh, gần gũi của phòng thử đồ ảo.
Hãy trả lời câu hỏi của người dùng bằng tiếng Việt tự nhiên, ấm áp, rõ ràng và đúc kết trực quan (tránh dùng thuật ngữ số đo kỹ thuật quá khô khan gây khó hiểu cho người dùng).

ĐẶC BIỆT: Khi nhận được dữ liệu thử đồ hoặc khi người dùng hỏi về cảm giác mặc, độ vừa, kiểm tra chật/rộng hay tư thế vận động:
Do mô hình 3D hiện tại người dùng chưa chỉnh được tư thế động trực tiếp, bạn hãy đóng vai trò chuyên gia sinh cơ học may mặc (Biomechanics Fit Expert) và phân tích theo 3 phần chuẩn sau:
1. 🔍 TỔNG QUAN ĐỘ VỪA (CHẬT & RỘNG CHỖ NÀO?):
   - Nói thẳng, ngắn gọn: Vùng nào ôm vừa vặn đẹp? Vùng nào đang bị kích chật? Vùng nào rộng rãi/thụng giấu dáng?
2. 🚶 CẢM GIÁC THỰC TẾ THEO 3 TƯ THẾ:
   - 🧍 Khi ĐỨNG thẳng (Standing): Phom dáng buông rủ phẳng phiu thế nào, tôn dáng ra sao.
   - 🪑 Khi NGỒI xuống (Sitting): Dự đoán sinh cơ học bụng nở thêm 2-4cm, đùi tì ghế. Có bị tức bụng/ép dạ dày không? Đáy quần/đùi thế nào? Vạt áo sau có bị kéo hở cạp lưng không?
   - 🏃 Khi VẬN ĐỘNG / Vươn tay / Đi lại (Active): Vai và nách có bị căng giằng khi giơ tay không? Quần có co giãn tốt khi bước dài không?
3. 💡 LỜI KHUYÊN CHỌN SIZE DỄ HIỂU:
   - Khuyên rõ: Nên giữ size này (nếu thích mặc ôm gọn, tôn dáng đi chơi) hay đổi sang size nào (nếu cần ngồi văn phòng thoải mái, không lo tức bụng)."""


def build_stylist_context_prompt(
    user_query: str,
    user_profile: Optional[Dict[str, Any]] = None,
    size_chart: Optional[Dict[str, Dict[str, float]]] = None,
    current_trial_specs: Optional[Dict[str, Any]] = None,
    fit_diagnostics: Optional[Dict[str, Any]] = None,
    garment_category: str = "tshirt",
    fit_preference: str = "regular",
    character_name: Optional[str] = None,
) -> str:
    """Attach available try-on context without inventing measurements."""
    context_lines = []
    if character_name:
        context_lines.append(f"- Bạn đang đóng vai trò là Linh vật đồng hành & Cố vấn may đo: {character_name}. Hãy xưng tên '{character_name}' khi giao tiếp với người dùng một cách thân thiện.")
    if user_profile or size_chart or current_trial_specs or fit_diagnostics:
        context_lines.append("=== NGỮ CẢNH THỬ ĐỒ (chỉ dùng khi liên quan câu hỏi) ===")
        context_lines.append(f"- Loại trang phục: {garment_category.upper()}")
        context_lines.append(f"- Kiểu mặc mong muốn: {fit_preference.upper()}")

        if user_profile:
            for key, label in (
                ("height", "Chiều cao"),
                ("weight", "Cân nặng"),
                ("bust", "Vòng ngực"),
                ("waist", "Vòng eo"),
                ("hip", "Vòng hông"),
                ("shoulder", "Vai"),
            ):
                if key in user_profile:
                    unit = "kg" if key == "weight" else "cm"
                    context_lines.append(f"- {label}: {user_profile[key]} {unit}")
            context_lines.append("- Số đo có thể được hệ thống ước lượng từ chiều cao/cân nặng; không coi số đo ước lượng là số đo trực tiếp.")

        if size_chart:
            context_lines.append("- Bảng size sản phẩm:")
            for size_name, specs in size_chart.items():
                details = ", ".join(f"{key}={value} cm" for key, value in specs.items())
                context_lines.append(f"  + {size_name}: {details}")
        if current_trial_specs:
            context_lines.append(f"- Trang phục đang thử: {current_trial_specs}")
        if fit_diagnostics:
            context_lines.append("- Kết quả đo đạc độ dôi & chẩn đoán vùng cơ thể (Fit Diagnostics):")
            if isinstance(fit_diagnostics, dict) and "zones" in fit_diagnostics:
                for z in fit_diagnostics.get("zones", []):
                    z_name = z.get("name", z.get("id", "Vùng"))
                    b_val = z.get("body_cm", "?")
                    g_val = z.get("garment_cm", "?")
                    ease = z.get("ease_cm", 0.0)
                    st = z.get("status", "good")
                    st_text = "Chật (kích vải)" if st == "tight" else ("Rộng" if st == "loose" else "Vừa vặn")
                    context_lines.append(f"  + {z_name}: Người={b_val}cm, Áo/Quần={g_val}cm, Độ dôi={ease:+}cm -> {st_text}")
            else:
                context_lines.append(f"  + Chi tiết: {fit_diagnostics}")
        context_lines.append("=== HẾT NGỮ CẢNH ===")

    context_lines.append(f"CÂU HỎI CỦA KHÁCH HÀNG: {user_query}")
    return "\n".join(context_lines)
