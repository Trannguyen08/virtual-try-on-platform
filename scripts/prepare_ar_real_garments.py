"""Prepare real photorealistic garment PNGs (transparent background) + anatomical anchor metadata
from fit_30k dataset for 2.5D Deformable Cloth Warping on the AR Mirror.
"""

import json
from pathlib import Path
import cv2
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = REPO_ROOT / "ai/dataset/data/fit_30k/images/cloth"
OUT_DIR = REPO_ROOT / "frontend/public/images/ar-real"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SELECTED_GARMENTS = [
    {
        "id": "real-royal-blue",
        "src": "fit_000005.jpg",
        "name": "Áo Thun Xanh Royal Thật",
        "color": "Xanh Royal",
        "hex": "#066bc3",
        "tag": "Ảnh Thật 100%",
        "collar_lx": 0.340,
        "collar_rx": 0.626,
        "collar_top_y": 0.205,
        "collar_front_y": 0.274,
        "armpit_y": 0.455,
        "rest_sleeve_deg": 20.0,
    },
    {
        "id": "real-crimson",
        "src": "fit_000015.jpg",
        "name": "Áo Kẻ Caro Đỏ Xanh",
        "color": "Caro Đỏ Xanh",
        "hex": "#c0412e",
        "tag": "Nổi Bật",
        "collar_lx": 0.435,
        "collar_rx": 0.573,
        "collar_top_y": 0.312,
        "collar_front_y": 0.376,
        "armpit_y": 0.495,
        "rest_sleeve_deg": 38.0,
    },
    {
        "id": "real-pastel-sky",
        "src": "fit_000028.jpg",
        "name": "Áo Thun Xanh Pastel Gân",
        "color": "Xanh Pastel",
        "hex": "#b8dcf2",
        "tag": "Thanh Lịch",
        "collar_lx": 0.400,
        "collar_rx": 0.582,
        "collar_top_y": 0.296,
        "collar_front_y": 0.332,
        "armpit_y": 0.510,
        "rest_sleeve_deg": 24.0,
    },
    {
        "id": "real-sage-mint",
        "src": "fit_000038.jpg",
        "name": "Áo Thun Xanh Cổ Vịt",
        "color": "Xanh Cổ Vịt",
        "hex": "#045156",
        "tag": "Mới",
        "collar_lx": 0.402,
        "collar_rx": 0.562,
        "collar_top_y": 0.234,
        "collar_front_y": 0.294,
        "armpit_y": 0.455,
        "rest_sleeve_deg": 38.0,
    },
    {
        "id": "real-warm-sand",
        "src": "fit_000058.jpg",
        "name": "Áo Thun Be Kem Ấm",
        "color": "Be Kem",
        "hex": "#f2eadb",
        "tag": "Basic",
        "collar_lx": 0.406,
        "collar_rx": 0.589,
        "collar_top_y": 0.312,
        "collar_front_y": 0.354,
        "armpit_y": 0.505,
        "rest_sleeve_deg": 22.0,
    },
]


def extract_garment_png(src_path: Path, out_path: Path, cfg: dict) -> dict:
    bgr = cv2.imdecode(np.fromfile(str(src_path), dtype=np.uint8), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(f"Missing {src_path}")

    h, w = bgr.shape[:2]

    # 1. Fixed-range FloodFill from corners/edges so pastel & cream garments never leak
    ff_mask = np.zeros((h + 2, w + 2), np.uint8)
    work = bgr.copy()
    seeds = [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3), (w // 2, 2), (w // 2, h - 3)]
    for sx, sy in seeds:
        if np.mean(work[sy, sx]) > 235:
            cv2.floodFill(
                work,
                ff_mask,
                (sx, sy),
                (0, 0, 0),
                loDiff=(5, 5, 5),
                upDiff=(5, 5, 5),
                flags=cv2.FLOODFILL_FIXED_RANGE | cv2.FLOODFILL_MASK_ONLY | (255 << 8),
            )

    bg_mask = ff_mask[1:-1, 1:-1]
    fg_alpha = (bg_mask == 0).astype(np.uint8) * 255

    # Keep only the largest connected foreground component (clean out tiny dust)
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(fg_alpha, connectivity=8)
    if num_labels > 1:
        largest_lbl = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        fg_alpha = np.where(labels == largest_lbl, 255, 0).astype(np.uint8)

    # 2. Carve clean transparent U-shaped neck opening (removes back-of-neck fabric & label, keeps front ribbed collar rim!)
    col_lx = cfg["collar_lx"] * w
    col_rx = cfg["collar_rx"] * w
    col_mid_x = 0.5 * (col_lx + col_rx)
    col_half_w = max(10.0, 0.5 * (col_rx - col_lx) - 0.008 * w)
    col_top_y = cfg["collar_top_y"] * h
    col_front_y = cfg["collar_front_y"] * h

    yy, xx = np.mgrid[0:h, 0:w]
    dx = np.abs(xx - col_mid_x)
    # Elliptical U-neck curve matches real rounded crewneck collars cleanly out to the corners
    t_norm = np.clip(dx / col_half_w, 0.0, 1.0)
    u_curve_y = col_top_y + (col_front_y - col_top_y) * np.sqrt(np.clip(1.0 - t_norm ** 2, 0.0, 1.0))
    inside_collar_x = dx <= col_half_w
    inside_collar_y = yy < u_curve_y
    collar_cutout = inside_collar_x & inside_collar_y
    fg_alpha[collar_cutout] = 0

    # Clean edge & gentle 1.2px anti-aliased feather
    kernel = np.ones((3, 3), np.uint8)
    fg_alpha = cv2.erode(fg_alpha, kernel, iterations=1)
    fg_alpha = cv2.GaussianBlur(fg_alpha, (3, 3), 0.7)

    # 3. Measure anatomical anchors & torso/sleeve boundaries from fg_alpha
    ys, xs = np.where(fg_alpha > 128)
    min_x, max_x = int(xs.min()), int(xs.max())
    min_y, max_y = int(ys.min()), int(ys.max())
    shirt_h = max(1, max_y - min_y)

    # Torso side seams measured at 88% height (cleanly below sleeve cuffs)
    hem_y = min(max_y - 2, min_y + int(shirt_h * 0.88))
    hem_xs = np.where(fg_alpha[hem_y, :] > 128)[0]
    torso_left_x = int(hem_xs.min()) if len(hem_xs) > 10 else int(min_x + (max_x - min_x) * 0.22)
    torso_right_x = int(hem_xs.max()) if len(hem_xs) > 10 else int(max_x - (max_x - min_x) * 0.22)

    # Shoulder pivot joints sit right near torso side seam X & ~14% below top of garment
    sh_y = min(max_y - 1, max(min_y + 1, int(min_y + shirt_h * 0.14)))

    # Resize to 512x682 for crisp, fast WebGL texture upload
    out_w, out_h = 512, 682
    bgra = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
    bgra[:, :, 3] = fg_alpha
    bgra_resized = cv2.resize(bgra, (out_w, out_h), interpolation=cv2.INTER_AREA)
    cv2.imencode(".png", bgra_resized)[1].tofile(str(out_path))

    return {
        "collarDip": [round(col_mid_x / w, 4), round(cfg["collar_front_y"], 4)],
        "shoulderLeft": [round(torso_left_x / w, 4), round(sh_y / h, 4)],
        "shoulderRight": [round(torso_right_x / w, 4), round(sh_y / h, 4)],
        "torsoLeftX": round(torso_left_x / w, 4),
        "torsoRightX": round(torso_right_x / w, 4),
        "armpitY": round(cfg["armpit_y"], 4),
        "restSleeveAngleDeg": cfg["rest_sleeve_deg"],
        "bounds": {
            "minX": round(min_x / w, 4),
            "maxX": round(max_x / w, 4),
            "minY": round(min_y / h, 4),
            "maxY": round(max_y / h, 4),
        },
    }


def main():
    catalog = []
    for item in SELECTED_GARMENTS:
        src = SRC_DIR / item["src"]
        out_name = f"{item['id']}.png"
        out_path = OUT_DIR / out_name
        anchors = extract_garment_png(src, out_path, item)
        catalog.append({
            "id": item["id"],
            "name": item["name"],
            "color": item["color"],
            "hexColor": item["hex"],
            "tag": item["tag"],
            "imageUrl": f"/images/ar-real/{out_name}",
            "anchors": anchors,
        })
        print(f"Prepared {out_name} -> collar={anchors['collarDip']} shL={anchors['shoulderLeft']} shR={anchors['shoulderRight']}")

    (OUT_DIR / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved {len(catalog)} real garment textures to {OUT_DIR}")


if __name__ == "__main__":
    main()
