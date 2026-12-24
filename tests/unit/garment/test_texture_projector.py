"""Unit tests for TemplateTextureProjector (Cách 1: Mượn xác MakeHuman & Chiếu Texture).

Test Case ID: TC-M2-01: Template Texture Projection Pipeline.
"""

from pathlib import Path
import numpy as np
from PIL import Image
import pytest

from garment.reconstruction.texture_projector import TemplateTextureProjector


def test_template_selection_tc_m2_01():
    """Kiểm tra logic lựa chọn template 3D MakeHuman theo loại trang phục và giới tính."""
    projector = TemplateTextureProjector()

    assert projector.select_template("t_shirt", "menswear") == "toigo_basic_tucked_t-shirt"
    assert projector.select_template("t_shirt", "womenswear") == "joepal_crude_t-shirt_female"
    assert projector.select_template("shirt", "menswear") == "namuhekam_male_polo_shirt"
    assert projector.select_template("pants", "menswear") == "cortu_cargo_pants"
    assert projector.select_template("pants", "womenswear") == "toigo_wool_pants"
    assert projector.select_template("jacket", "unisex") == "ladieshoodiedown1"


def test_dominant_color_extraction_tc_m2_01():
    """Kiểm tra trích xuất màu vải chủ đạo từ vùng mask trang phục."""
    projector = TemplateTextureProjector()

    # Tạo ảnh giả lập 100x100: nền trắng (255, 255, 255), áo màu xanh navy (30, 58, 95)
    rgb = np.full((100, 100, 3), 255, dtype=np.uint8)
    mask = np.zeros((100, 100), dtype=bool)

    # Vùng áo ở giữa
    rgb[20:80, 20:80] = [30, 58, 95]
    mask[20:80, 20:80] = True

    dominant = projector.extract_dominant_color(rgb, mask)
    assert dominant == (30, 58, 95)


def test_bake_texture_tc_m2_01(tmp_path: Path):
    """Kiểm tra quy trình nướng texture 1024x1024 vào các UV island."""
    projector = TemplateTextureProjector()

    # Tạo áo thun màu đỏ (220, 20, 60)
    front_rgb = np.full((200, 200, 3), 255, dtype=np.uint8)
    front_mask = np.zeros((200, 200), dtype=bool)
    front_rgb[30:170, 30:170] = [220, 20, 60]
    front_mask[30:170, 30:170] = True

    baked = projector.bake_texture(
        front_rgb=front_rgb,
        front_mask=front_mask,
        template_name="toigo_basic_tucked_t-shirt",
        output_dim=512,
    )

    assert isinstance(baked, Image.Image)
    assert baked.size == (512, 512)

    # Kiểm tra màu nền canvas đã nhận màu đỏ chủ đạo
    baked_array = np.asarray(baked)
    # Góc ngoài cùng của canvas (không bị che bởi cutout) phải có màu chủ đạo
    corner_pixel = baked_array[10, 10]
    assert tuple(corner_pixel) == (220, 20, 60)


def test_process_and_project_e2e_tc_m2_01(tmp_path: Path):
    """Kiểm tra toàn bộ pipeline từ file ảnh PNG đến file texture nướng."""
    projector = TemplateTextureProjector()

    # Tạo file ảnh PNG test có alpha channel
    img_array = np.zeros((150, 150, 4), dtype=np.uint8)
    # Thân áo xanh cyan
    img_array[20:130, 30:120, :3] = [0, 240, 255]
    img_array[20:130, 30:120, 3] = 255

    test_png = tmp_path / "test_tee.png"
    Image.fromarray(img_array, "RGBA").save(test_png)

    out_dir = tmp_path / "output_texture"
    result = projector.process_and_project(
        front_path=test_png,
        garment_type="t_shirt",
        gender="menswear",
        output_dir=out_dir,
    )

    assert result["template_name"] == "toigo_basic_tucked_t-shirt"
    assert result["resolved_garment_type"] == "t_shirt"
    assert result["dominant_color_hex"] == "#00f0ff"
    assert result["texture_path"] is not None
    assert result["texture_path"].is_file()

