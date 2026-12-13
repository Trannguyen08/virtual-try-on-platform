import cv2
import numpy as np

from scripts.process_fit_product_images import (
    ROOT, SOURCE, WHITE_BACKGROUND_IMAGES, remove_white_background,
    segment_kotn_memphis,
)


def test_kotn_product_preview_keeps_only_segmented_denim_tc_data_img_01(tmp_path):
    output = tmp_path / "kotn-cutout.png"
    segment_kotn_memphis(SOURCE, output)
    image = cv2.imdecode(np.fromfile(str(output), dtype=np.uint8), cv2.IMREAD_UNCHANGED)

    assert image is not None
    assert image.shape[2] == 4
    assert np.count_nonzero(image[:, :, 3] == 0) > 50_000
    assert np.count_nonzero(image[:, :, 3] == 255) > 100_000


def test_studio_white_background_removal_preserves_product_pixels_tc_data_img_02(tmp_path):
    source = ROOT / "data/fashion_fit/images/raw/propercloth-source.jpg"
    output = tmp_path / "jacket-cutout.png"
    remove_white_background(source, output)
    image = cv2.imdecode(np.fromfile(str(output), dtype=np.uint8), cv2.IMREAD_UNCHANGED)

    assert image is not None and image.shape == (682, 512, 4)
    assert np.count_nonzero(image[:, :, 3] == 0) > 100_000
    assert np.count_nonzero(image[:, :, 3] == 255) > 150_000


def test_processed_image_manifest_has_source_for_each_white_background_cutout_tc_data_img_03():
    raw = ROOT / "data/fashion_fit/images/raw"
    output = ROOT / "frontend/public/images/fashion-fit"
    assert len(WHITE_BACKGROUND_IMAGES) == 3
    for source_name, output_name in WHITE_BACKGROUND_IMAGES.items():
        assert (raw / source_name).is_file()
        image = cv2.imdecode(np.fromfile(str(output / output_name), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
        assert image is not None and image.shape == (682, 512, 4)
        assert np.count_nonzero(image[:, :, 3] == 0) > 100_000
