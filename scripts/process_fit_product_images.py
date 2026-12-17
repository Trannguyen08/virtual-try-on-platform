"""Create reproducible, category-isolated previews from approved Fit demo photos.

The current Kotn source image contains jeans, a shirt, and shoes. This pipeline
uses a color/region mask to retain only the light-blue jeans for catalog display.
It is a demo segmentation aid, not a general-purpose garment parser.
"""

from pathlib import Path

import cv2
import numpy as np


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "fashion_fit" / "images" / "raw" / "kotn-memphis-source.jpg"
OUTPUT = ROOT / "frontend" / "public" / "images" / "fashion-fit" / "kotn-memphis-denim-cutout-demo.png"
WHITE_BACKGROUND_IMAGES = {
    "true-sideburn-source.jpg": "true-sideburn-pants.png",
    "true-sportline-source.jpg": "true-sportline-jeans.png",
    "propercloth-source.jpg": "propercloth-hudson-jacket.png",
}


def _save_thumbnail(rgba: np.ndarray, output: Path) -> Path:
    height, width = rgba.shape[:2]
    scale = min(480 / width, 650 / height)
    resized = cv2.resize(rgba, (max(1, round(width * scale)), max(1, round(height * scale))),
                         interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    canvas = np.zeros((682, 512, 4), dtype=np.uint8)
    y = (682 - resized.shape[0]) // 2
    x = (512 - resized.shape[1]) // 2
    canvas[y:y + resized.shape[0], x:x + resized.shape[1]] = resized
    output.parent.mkdir(parents=True, exist_ok=True)
    encoded_ok, encoded = cv2.imencode(".png", canvas)
    if not encoded_ok:
        raise OSError(f"Could not write product preview: {output}")
    encoded.tofile(str(output))
    return output


def segment_kotn_memphis(source: Path = SOURCE, output: Path = OUTPUT) -> Path:
    image_bytes = np.fromfile(str(source), dtype=np.uint8)
    image = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
    if image is None:
        raise FileNotFoundError(f"Cannot read source product image: {source}")
    height, width = image.shape[:2]
    if (width, height) != (800, 1200):
        raise ValueError(f"Unexpected source dimensions: {width}x{height}")

    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    # The denim is blue/cyan; the shirt and studio background are neutral, and
    # the shoes are brown. Keep the source-specific ROI away from the shoes.
    mask = (
        (hsv[:, :, 0] >= 85)
        & (hsv[:, :, 0] <= 112)
        & (hsv[:, :, 1] >= 12)
        & (hsv[:, :, 2] >= 90)
    ).astype(np.uint8) * 255
    mask[:124, :] = 0
    mask[985:, :] = 0
    mask[:, :150] = 0
    mask[:, 670:] = 0

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)
    component_count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    foreground = np.zeros(mask.shape, dtype=np.uint8)
    retained = 0
    for label in range(1, component_count):
        if stats[label, cv2.CC_STAT_AREA] >= 500:
            foreground[labels == label] = 255
            retained += 1
    if retained < 1:
        raise ValueError("Could not isolate the trousers from the source image")

    # Feather only the mask edge. Keep the photo pixels unchanged for fidelity.
    alpha = cv2.GaussianBlur(foreground, (3, 3), 0.6)
    ys, xs = np.where(alpha > 128)
    if not len(xs):
        raise ValueError("Segmentation produced an empty garment mask")
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    rgba = cv2.cvtColor(image[y0:y1, x0:x1], cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = alpha[y0:y1, x0:x1]

    return _save_thumbnail(rgba, output)


def remove_white_background(source: Path, output: Path) -> Path:
    """Remove a connected near-white studio background from an isolated garment photo."""
    image = cv2.imdecode(np.fromfile(str(source), dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise FileNotFoundError(f"Cannot read source product image: {source}")
    bright = image.min(axis=2) >= 208
    neutral = (image.max(axis=2).astype(np.int16) - image.min(axis=2).astype(np.int16)) <= 36
    candidate = (bright & neutral).astype(np.uint8) * 255
    # Flood from the image border so pale fabric highlights remain opaque while
    # the connected white studio background becomes transparent.
    flood_mask = np.zeros((image.shape[0] + 2, image.shape[1] + 2), dtype=np.uint8)
    background = np.zeros(candidate.shape, dtype=np.uint8)
    work = candidate.copy()
    seeds = [(0, 0), (image.shape[1] - 1, 0), (0, image.shape[0] - 1),
             (image.shape[1] - 1, image.shape[0] - 1)]
    for seed in seeds:
        if work[seed[1], seed[0]]:
            cv2.floodFill(work, flood_mask, seed, 0,
                          flags=cv2.FLOODFILL_FIXED_RANGE | cv2.FLOODFILL_MASK_ONLY | (255 << 8))
    background[flood_mask[1:-1, 1:-1] > 0] = 255
    if cv2.countNonZero(background) < candidate.size * 0.05:
        raise ValueError(f"No connected studio background detected in {source.name}")
    foreground = cv2.bitwise_not(background)
    # Keep the garment's interior intact: do not erode its solid mask.
    alpha = cv2.GaussianBlur(foreground, (3, 3), 0.6)
    ys, xs = np.where(alpha > 128)
    if not len(xs):
        raise ValueError(f"Background removal produced an empty garment mask: {source.name}")
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    rgba = cv2.cvtColor(image[y0:y1, x0:x1], cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = alpha[y0:y1, x0:x1]
    return _save_thumbnail(rgba, output)


def segment_true_trousers(source: Path, output: Path) -> Path:
    """Isolate the centered brown/black trousers from True's white-background photos."""
    image = cv2.imdecode(np.fromfile(str(source), dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise FileNotFoundError(f"Cannot read source product image: {source}")
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    height, width = image.shape[:2]
    # Source images are centered front-facing isolated pants, with consistent
    # product bounds. The threshold selects dark/brown fabric and excludes white studio background.
    dark = (hsv[:, :, 2] < 205) & (hsv[:, :, 1] > 18)
    roi = np.zeros((height, width), dtype=np.uint8)
    roi[int(height * 0.05):int(height * 0.99), int(width * 0.12):int(width * 0.9)] = 1
    mask = (dark & roi.astype(bool)).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=2)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    foreground = np.zeros(mask.shape, dtype=np.uint8)
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] > height * width * 0.003:
            foreground[labels == label] = 255
    if cv2.countNonZero(foreground) < height * width * 0.08:
        raise ValueError(f"Could not isolate trousers from {source.name}")
    alpha = cv2.GaussianBlur(foreground, (3, 3), 0.6)
    ys, xs = np.where(alpha > 128)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    rgba = cv2.cvtColor(image[y0:y1, x0:x1], cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = alpha[y0:y1, x0:x1]
    return _save_thumbnail(rgba, output)


if __name__ == "__main__":
    generated = [segment_kotn_memphis()]
    raw_dir = ROOT / "data" / "fashion_fit" / "images" / "raw"
    output_dir = ROOT / "frontend" / "public" / "images" / "fashion-fit"
    for source_name, output_name in WHITE_BACKGROUND_IMAGES.items():
        generated.append(remove_white_background(raw_dir / source_name, output_dir / output_name))
    for path in generated:
        preview = cv2.imdecode(np.fromfile(str(path), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
        transparent = int(np.count_nonzero(preview[:, :, 3] == 0))
        print(f"created={path.relative_to(ROOT).as_posix()} size={preview.shape[1]}x{preview.shape[0]} transparent_pixels={transparent}")

