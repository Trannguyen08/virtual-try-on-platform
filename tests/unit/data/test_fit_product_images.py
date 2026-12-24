from pathlib import Path

import cv2
import numpy as np

from scripts.process_fit_product_images import (
    OUTPUT, ROOT, SOURCE, WHITE_BACKGROUND_IMAGES, remove_white_background,
    segment_kotn_memphis,
)


def _kotn_source_or_fixture(tmp_path: Path) -> Path:
    if SOURCE.is_file():
        return SOURCE
    # Deterministic 800x1200 BGR studio fixture when unlicensed raw photos are omitted from Git.
    canvas = np.full((1200, 800, 3), 235, dtype=np.uint8)
    canvas[40:220, 220:580] = (220, 220, 220)   # neutral shirt top
    canvas[220:950, 230:385] = (210, 175, 130)  # left light-blue denim leg (HSV ~ 103, 97, 210)
    canvas[220:950, 415:570] = (210, 175, 130)  # right light-blue denim leg
    canvas[220:420, 230:570] = (210, 175, 130)  # waist/hip block
    canvas[960:1120, 220:580] = (55, 80, 120)   # brown shoes outside ROI
    fixture = tmp_path / "kotn-memphis-fixture.png"
    ok, buf = cv2.imencode(".png", canvas)
    assert ok
    buf.tofile(str(fixture))
    return fixture


def _studio_jacket_source_or_fixture(tmp_path: Path) -> Path:
    raw_source = ROOT / "data/fashion_fit/images/raw/propercloth-source.jpg"
    if raw_source.is_file():
        return raw_source
    # Deterministic connected near-white studio background surrounding a jacket silhouette (torso + sleeves).
    canvas = np.full((1066, 800, 3), 248, dtype=np.uint8)
    canvas[130:930, 235:565] = (75, 55, 42)  # torso
    canvas[170:520, 100:700] = (75, 55, 42)  # shoulders & sleeves (underarm gaps remain studio white)
    fixture = tmp_path / "propercloth-fixture.png"
    ok, buf = cv2.imencode(".png", canvas)
    assert ok
    buf.tofile(str(fixture))
    return fixture


def test_kotn_product_preview_keeps_only_segmented_denim_tc_data_img_01(tmp_path):
    output = tmp_path / "kotn-cutout.png"
    segment_kotn_memphis(_kotn_source_or_fixture(tmp_path), output)
    image = cv2.imdecode(np.fromfile(str(output), dtype=np.uint8), cv2.IMREAD_UNCHANGED)

    assert image is not None
    assert image.shape == (682, 512, 4)
    assert np.count_nonzero(image[:, :, 3] == 0) > 50_000
    assert np.count_nonzero(image[:, :, 3] == 255) > 100_000

    committed = cv2.imdecode(np.fromfile(str(OUTPUT), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
    assert committed is not None and committed.shape == (682, 512, 4)
    assert np.count_nonzero(committed[:, :, 3] == 0) > 50_000
    assert np.count_nonzero(committed[:, :, 3] == 255) > 100_000


def test_studio_white_background_removal_preserves_product_pixels_tc_data_img_02(tmp_path):
    source = _studio_jacket_source_or_fixture(tmp_path)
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
        if raw.is_dir():
            assert (raw / source_name).is_file()
        image = cv2.imdecode(np.fromfile(str(output / output_name), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
        assert image is not None and image.shape == (682, 512, 4)
        assert np.count_nonzero(image[:, :, 3] == 0) > 100_000
