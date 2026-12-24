"""Template Texture Projector (Cách 1: Mượn xác MakeHuman & Chiếu Texture).

Dự án Virtual Try-On Platform - Module M2 (Garment & Simulation) & M3 (Integration).
Nguyên tắc:
1. Khi người dùng tải ảnh 2D lên, không dùng lưới phẳng 2.5D parametric đùn thô sơ.
2. Hệ thống tự động phân loại category (áo thun, sơ mi, quần, áo khoác...) và chọn template
   3D MakeHuman/MPFB chuẩn giải phẫu (topology sạch, có cổ áo, tay áo, nẹp quần).
3. Tách nền trang phục (GarmentSegmentor), trích xuất màu vải chủ đạo và họa tiết/logo.
4. Nướng (bake) texture map PBR (1024x1024) khớp với UV island của template.
5. Cung cấp texture chất lượng cao cho Blender MPFB refit để quần áo mặc lên người mẫu
   khớp 100% giải phẫu, không xuyên thấu (zero mesh penetration) và giữ trọn màu sắc/họa tiết ảnh gốc.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageFilter

from .segmentation import GarmentSegmentor

logger = logging.getLogger(__name__)

# Ánh xạ danh mục trang phục sang template MakeHuman chất lượng cao
CATEGORY_TO_TEMPLATE: Dict[str, Dict[str, str]] = {
    "t_shirt": {
        "menswear": "toigo_basic_tucked_t-shirt",
        "womenswear": "joepal_crude_t-shirt_female",
        "unisex": "toigo_basic_tucked_t-shirt",
    },
    "shirt": {
        "menswear": "namuhekam_male_polo_shirt",
        "womenswear": "namuhekam_male_polo_shirt",
        "unisex": "namuhekam_male_polo_shirt",
    },
    "pants": {
        "menswear": "cortu_cargo_pants",
        "womenswear": "toigo_wool_pants",
        "unisex": "cortu_cargo_pants",
    },
    "jacket": {
        "menswear": "ladieshoodiedown1",
        "womenswear": "ladieshoodiedown1",
        "unisex": "ladieshoodiedown1",
    },
    "dress": {
        "menswear": "toigo_basic_tucked_t-shirt",
        "womenswear": "joepal_crude_t-shirt_female",
        "unisex": "joepal_crude_t-shirt_female",
    },
}

# Tọa độ vùng UV trọng tâm (Front Torso Bounding Box) cho từng template MakeHuman (Normalized [0, 1])
# Dựa trên UV layout chuẩn MakeHuman community:
# x_min, y_min, x_max, y_max trong không gian UV texture (1024x1024)
TEMPLATE_UV_REGIONS: Dict[str, Dict[str, Tuple[float, float, float, float]]] = {
    "toigo_basic_tucked_t-shirt": {
        # Thân trước áo thun: chiếm phần trung tâm trên của texture
        "front_body": (0.05, 0.05, 0.50, 0.65),
        "back_body": (0.50, 0.05, 0.95, 0.65),
    },
    "namuhekam_male_polo_shirt": {
        "front_body": (0.05, 0.05, 0.50, 0.70),
        "back_body": (0.50, 0.05, 0.95, 0.70),
    },
    "cortu_cargo_pants": {
        "front_body": (0.05, 0.05, 0.50, 0.95),
        "back_body": (0.50, 0.05, 0.95, 0.95),
    },
    "toigo_wool_pants": {
        "front_body": (0.05, 0.05, 0.50, 0.95),
        "back_body": (0.50, 0.05, 0.95, 0.95),
    },
    "ladieshoodiedown1": {
        "front_body": (0.05, 0.05, 0.50, 0.65),
        "back_body": (0.50, 0.05, 0.95, 0.65),
    },
}


class TemplateTextureProjector:
    """Xử lý chiếu ảnh 2D người dùng lên UV map của MakeHuman 3D Garment Template."""

    def __init__(self) -> None:
        self.segmentor = GarmentSegmentor()

    @staticmethod
    def select_template(garment_type: str, gender: str = "menswear") -> str:
        """Chọn ID template MakeHuman phù hợp nhất với loại trang phục và giới tính."""
        cat = garment_type.lower()
        if "pant" in cat or "jean" in cat or "trouser" in cat or "short" in cat:
            cat = "pants"
        elif "shirt" in cat and "t_" not in cat and "tshirt" not in cat:
            cat = "shirt"
        elif "jacket" in cat or "hoodie" in cat or "coat" in cat:
            cat = "jacket"
        elif "dress" in cat or "skirt" in cat:
            cat = "dress"
        else:
            cat = "t_shirt"

        gender_key = gender.lower() if gender.lower() in ("menswear", "womenswear") else "unisex"
        template_map = CATEGORY_TO_TEMPLATE.get(cat, CATEGORY_TO_TEMPLATE["t_shirt"])
        return template_map.get(gender_key, template_map["unisex"])

    @staticmethod
    def extract_dominant_color(rgb: np.ndarray, mask: np.ndarray) -> Tuple[int, int, int]:
        """Trích xuất màu vải chủ đạo từ các pixel thuộc trang phục (loại trừ nền)."""
        valid_pixels = rgb[mask > 0]
        if len(valid_pixels) == 0:
            return (180, 180, 180)  # Màu xám trung tính mặc định

        # Lấy median của các kênh R, G, B để loại trừ nhiễu biên và chữ in/logo
        median_r = int(np.median(valid_pixels[:, 0]))
        median_g = int(np.median(valid_pixels[:, 1]))
        median_b = int(np.median(valid_pixels[:, 2]))
        return (median_r, median_g, median_b)

    def bake_texture(
        self,
        front_rgb: np.ndarray,
        front_mask: np.ndarray,
        back_rgb: Optional[np.ndarray] = None,
        back_mask: Optional[np.ndarray] = None,
        template_name: str = "toigo_basic_tucked_t-shirt",
        output_dim: int = 1024,
    ) -> Image.Image:
        """Nướng bản đồ texture diffuse 1024x1024 khớp với UV layout của template MakeHuman.

        Quy trình:
        1. Tạo nền canvas với màu vải chủ đạo.
        2. Cắt vùng bounding box của áo/quần từ ảnh mặt trước.
        3. Canh chỉnh tỷ lệ và dán vào UV island mặt trước với feathering cạnh viền mềm mại.
        4. Nếu có ảnh mặt sau, dán vào UV island mặt sau; nếu không, phủ màu vải đồng nhất.
        """
        dominant_color = self.extract_dominant_color(front_rgb, front_mask)

        # 1. Canvas nền màu vải
        canvas = Image.new("RGB", (output_dim, output_dim), dominant_color)

        # Lấy thông số UV box của template (nếu chưa có thì dùng box tỷ lệ chuẩn)
        uv_boxes = TEMPLATE_UV_REGIONS.get(
            template_name,
            {"front_body": (0.05, 0.05, 0.50, 0.70), "back_body": (0.50, 0.05, 0.95, 0.70)}
        )
        front_box = uv_boxes["front_body"]
        back_box = uv_boxes["back_body"]

        # 2. Xử lý ảnh mặt trước
        front_cutout = self._extract_cutout(front_rgb, front_mask)
        if front_cutout is not None:
            front_target_w = int((front_box[2] - front_box[0]) * output_dim)
            front_target_h = int((front_box[3] - front_box[1]) * output_dim)
            front_fitted = self._fit_into_box(front_cutout, front_target_w, front_target_h)

            dest_x = int(front_box[0] * output_dim + (front_target_w - front_fitted.width) / 2)
            dest_y = int(front_box[1] * output_dim + (front_target_h - front_fitted.height) / 2)
            canvas.paste(front_fitted, (dest_x, dest_y), front_fitted)

        # 3. Xử lý ảnh mặt sau (nếu có)
        if back_rgb is not None and back_mask is not None:
            back_cutout = self._extract_cutout(back_rgb, back_mask)
            if back_cutout is not None:
                back_target_w = int((back_box[2] - back_box[0]) * output_dim)
                back_target_h = int((back_box[3] - back_box[1]) * output_dim)
                back_fitted = self._fit_into_box(back_cutout, back_target_w, back_target_h)

                dest_x = int(back_box[0] * output_dim + (back_target_w - back_fitted.width) / 2)
                dest_y = int(back_box[1] * output_dim + (back_target_h - back_fitted.height) / 2)
                canvas.paste(back_fitted, (dest_x, dest_y), back_fitted)

        return canvas

    @staticmethod
    def _extract_cutout(rgb: np.ndarray, mask: np.ndarray) -> Optional[Image.Image]:
        """Cắt vùng bounding box của trang phục kèm alpha mask đã làm mịn viền."""
        y_indices, x_indices = np.where(mask > 0)
        if len(y_indices) == 0 or len(x_indices) == 0:
            return None

        y_min, y_max = np.min(y_indices), np.max(y_indices)
        x_min, x_max = np.min(x_indices), np.max(x_indices)

        cropped_rgb = rgb[y_min : y_max + 1, x_min : x_max + 1]
        cropped_mask = (mask[y_min : y_max + 1, x_min : x_max + 1] * 255).astype(np.uint8)

        # Làm mờ nhẹ 1px cạnh mask để chống răng cưa
        blurred_mask = cv2.GaussianBlur(cropped_mask, (3, 3), 0)

        rgba = np.dstack((cropped_rgb, blurred_mask))
        return Image.fromarray(rgba, "RGBA")

    @staticmethod
    def _fit_into_box(image: Image.Image, max_w: int, max_h: int) -> Image.Image:
        """Giữ nguyên tỷ lệ khung hình (aspect ratio) khi đưa vào UV island."""
        orig_w, orig_h = image.size
        scale = min(max_w / orig_w, max_h / orig_h)
        new_w = max(1, int(orig_w * scale))
        new_h = max(1, int(orig_h * scale))
        return image.resize((new_w, new_h), Image.Resampling.LANCZOS)

    def process_and_project(
        self,
        front_path: Path,
        back_path: Optional[Path] = None,
        garment_type: str = "t_shirt",
        gender: str = "menswear",
        output_dir: Optional[Path] = None,
    ) -> Dict[str, Any]:
        """Quy trình toàn diện: Phân tách ảnh, chọn template, nướng texture và xuất file."""
        front_rgb, front_mask, front_meta = self.segmentor.load_and_segment(front_path, garment_type)

        back_rgb, back_mask = None, None
        if back_path and back_path.is_file():
            try:
                back_rgb, back_mask, _ = self.segmentor.load_and_segment(back_path, garment_type)
            except Exception as exc:
                logger.warning("Could not segment back garment image: %s", exc)

        resolved_type = front_meta.get("resolved_garment_type", garment_type)
        template_name = self.select_template(resolved_type, gender)
        dominant_color = self.extract_dominant_color(front_rgb, front_mask)

        baked_texture = self.bake_texture(
            front_rgb=front_rgb,
            front_mask=front_mask,
            back_rgb=back_rgb,
            back_mask=back_mask,
            template_name=template_name,
            output_dim=1024,
        )

        texture_path = None
        if output_dir:
            output_dir.mkdir(parents=True, exist_ok=True)
            texture_path = output_dir / "projected_diffuse.png"
            baked_texture.save(texture_path, "PNG")

        return {
            "template_name": template_name,
            "resolved_garment_type": resolved_type,
            "dominant_color_rgb": dominant_color,
            "dominant_color_hex": f"#{dominant_color[0]:02x}{dominant_color[1]:02x}{dominant_color[2]:02x}",
            "texture_path": texture_path,
            "front_segmentation": front_meta,
        }

