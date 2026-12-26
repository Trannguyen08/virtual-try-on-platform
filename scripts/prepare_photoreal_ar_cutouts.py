"""Photorealistic Smart Mirror 2.5D Asset Pipeline (Boss Option 2).

- Processes 10 newly generated Nano Banana e-commerce studio flat-lay photos:
    * Edge-aware white/neutral-shadow background removal (protects white cotton shirts!)
    * Edge color decontamination against background color (zero white halo in dim rooms)
    * Centers into 1024x1024 RGBA with ~6% margin
    * Syncs to BOTH `frontend/public/images/fashion-fit/ar-cutouts/{pid}.webp`
      AND `frontend/public/images/fashion-fit/photos/{pid}.webp` (Boss Option 2)
- Cleans 4 existing real photographs deterministically (Group B):
    * `studio-jacket-hoodie` -> clean centered RGBA in `ar-cutouts/`
    * `studio-jacket-blazer` -> removes hanger hook & dark bar, syncs to BOTH dirs
    * `studio-jacket-cardigan` -> clean centered RGBA in `ar-cutouts/`
    * `studio-pants-skinny` -> removes white/grey trapped thigh wedge, syncs to BOTH dirs
- Keeps 2 existing clean canonical cutouts temporarily due to HTTP 429 image-gen quota (Group C):
    * `studio-jacket-windbreaker`, `studio-pants-straight` (do NOT overwrite their `photos/`)
- Auto-calibrates exact outer-shoulder UV anchors for all 16 + 4 clean flat-lays
  (`v-neck`, `cargo`, `jogger`, `tapered`) and keeps 4 legacy HEAD templates intact.
- Writes `frontend/src/utils/ar/generatedCutoutAnchors.json` and renders
  `audit_photoreal_24.png` for mandatory visual inspection.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[1]
PHOTOS_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "photos"
AR_CUTOUTS_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "ar-cutouts"
OUT_ANCHORS_JSON = REPO / "frontend" / "src" / "utils" / "ar" / "generatedCutoutAnchors.json"
ART_DIR = Path(r"C:\Users\nsbni\.gemini\antigravity\brain\eb9cf047-9056-4f88-8f67-b6e5aeffd356")
AUDIT_SHEET_PATH = ART_DIR / "audit_anchors_v2.png"
FIDELITY_SHEET_PATH = ART_DIR / "audit_fidelity_v2.png"
ORIGINALS_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "originals"

# Group A: 15 studio flat-lays generated via Nano Banana from originals/
# (10 initial + 5 V2 replacements/fixes: hoodie, blazer, cardigan, windbreaker,
#  pants-straight, plus corrected shirt-oversized & shirt-mandarin-collar = 15 total!)
NANO_BANANA_SOURCES: dict[str, Path] = {
    # Initial 8 kept (oversized-drop-shoulder, raglan, longline, oxford, slim-fit, short-sleeve, cuban, bomber)
    "studio-tshirt-oversized-drop-shoulder": ART_DIR / "studio_tshirt_oversized_drop_shoulder_flatlay_1798213640792.jpg",
    "studio-tshirt-raglan": ART_DIR / "studio_tshirt_raglan_flatlay_clean_1798213658731.jpg",
    "studio-tshirt-longline": ART_DIR / "studio_tshirt_longline_flatlay_1798213707334.jpg",
    "studio-shirt-oxford-long-sleeve": ART_DIR / "cream_oxford_shirt_front_flatlay_1798213641835.jpg",
    "studio-shirt-slim-fit": ART_DIR / "studio_shirt_slim_fit_flatlay_1798213695595.jpg",
    "studio-shirt-short-sleeve": ART_DIR / "studio_shirt_short_sleeve_flatlay_1798213773352.jpg",
    "studio-shirt-cuban-collar": ART_DIR / "studio_shirt_cuban_collar_flatlay_1798213728872.jpg",
    "studio-jacket-bomber": ART_DIR / "studio_jacket_bomber_flatlay_1798213831530.jpg",
    # V2 replacements & fidelity fixes (7 new flat-lays generated 2026-12-26)
    "studio-shirt-mandarin-collar": ART_DIR / "studio_shirt_mandarin_collar_flatlay_v2_1798251853471.jpg",
    "studio-shirt-oversized": ART_DIR / "studio_shirt_oversized_flatlay_1798251829061.jpg",
    "studio-jacket-hoodie": ART_DIR / "studio_jacket_hoodie_flatlay_1798251813538.jpg",
    "studio-jacket-blazer": ART_DIR / "studio_jacket_blazer_flatlay_v2_1798251838304.jpg",
    "studio-jacket-cardigan": ART_DIR / "studio_jacket_cardigan_flatlay_v2_1798251830017.jpg",
    "studio-jacket-windbreaker": ART_DIR / "flatlay_studio_jacket_windbreaker_v3_1798251878662.jpg",
    "studio-pants-straight": ART_DIR / "studio_pants_straight_flatlay_v2_1798251837065.jpg",
}

# Group B: Real photographs cleaned/straightened deterministically
REAL_CLEAN_SYNC_BOTH = {"studio-pants-skinny", "studio-pants-cargo"}
REAL_CLEAN_AR_ONLY = {"studio-pants-wide-leg", "studio-pants-jogger", "studio-pants-tapered"}

# Group C: 0 temporary Blender cutouts remaining!
TEMP_CANONICAL_AR: set[str] = set()

# Group D: Clean real flat-lays in photos/ (untouched)
CLEAN_FLATLAY_IDS = (
    "studio-tshirt-v-neck",
)

LEGACY_REAL_IDS = (
    "studio-tshirt-regular-crew",
    "studio-tshirt-slim-fit",
    "studio-jacket-denim",
)

LONG_SLEEVE_IDS = {
    "studio-shirt-oxford-long-sleeve",
    "studio-shirt-slim-fit",
    "studio-shirt-mandarin-collar",
    "studio-shirt-oversized",
    "studio-jacket-denim",
    "studio-jacket-bomber",
    "studio-jacket-hoodie",
    "studio-jacket-blazer",
    "studio-jacket-cardigan",
    "studio-jacket-windbreaker",
}

# Pure white garments need slightly tighter edge-stopping so white cotton isn't eaten
WHITE_GARMENT_IDS = {
    "studio-tshirt-oversized-drop-shoulder",
    "studio-shirt-slim-fit",
    "studio-shirt-oxford-long-sleeve",
    "studio-tshirt-raglan",
}

PANTS_STYLE_PARAMS: dict[str, dict[str, float]] = {
    "studio-pants-wide-leg": {"widthScale": 1.12, "topOffset": 0.07},
    "studio-pants-cargo": {"widthScale": 1.10, "topOffset": 0.06},
    "studio-pants-jogger": {"widthScale": 1.06, "topOffset": 0.06},
    "studio-pants-tapered": {"widthScale": 1.05, "topOffset": 0.06},
    "studio-pants-straight": {"widthScale": 1.06, "topOffset": 0.06},
    "studio-pants-skinny": {"widthScale": 1.02, "topOffset": 0.06},
}

TOP_STYLE_PARAMS: dict[str, dict[str, Any]] = {
    "studio-tshirt-v-neck": {
        "pitDepth": 0.31, "chestHalf": 0.545, "hemDrop": 1.38, "shoulderRise": 0.048,
        "useShaderNeckCutout": True, "collarHalfW": 0.095,
        "drape": {"waist": 0.036, "flare": 0.028, "sleeve": 0.98, "lift": 0.048, "roundness": 0.072},
    },
    "studio-tshirt-oversized-drop-shoulder": {
        "pitDepth": 0.34, "chestHalf": 0.59, "hemDrop": 1.44, "shoulderRise": 0.036,
        "topLiftScale": 0.85, "useShaderNeckCutout": True, "collarHalfW": 0.092,
        "drape": {"waist": 0.014, "flare": 0.038, "sleeve": 1.06, "lift": 0.040, "roundness": 0.058},
    },
    "studio-tshirt-raglan": {
        "pitDepth": 0.32, "chestHalf": 0.555, "hemDrop": 1.38, "shoulderRise": 0.042,
        "topLiftScale": 0.90, "useShaderNeckCutout": True, "collarHalfW": 0.088,
        "drape": {"waist": 0.028, "flare": 0.032, "sleeve": 1.00, "lift": 0.046, "roundness": 0.065},
    },
    "studio-tshirt-longline": {
        "pitDepth": 0.33, "chestHalf": 0.57, "hemDrop": 1.54, "shoulderRise": 0.038,
        "topLiftScale": 0.90, "useShaderNeckCutout": True, "collarHalfW": 0.088,
        "drape": {"waist": 0.018, "flare": 0.036, "sleeve": 1.02, "lift": 0.042, "roundness": 0.060},
    },
    "studio-shirt-oxford-long-sleeve": {
        "pitDepth": 0.33, "chestHalf": 0.56, "hemDrop": 1.38, "shoulderRise": 0.026,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.056,
        "drape": {"waist": 0.026, "flare": 0.016, "sleeve": 1.00, "lift": 0.030, "roundness": 0.048},
    },
    "studio-shirt-slim-fit": {
        "pitDepth": 0.32, "chestHalf": 0.54, "hemDrop": 1.36, "shoulderRise": 0.028,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.056,
        "drape": {"waist": 0.042, "flare": 0.012, "sleeve": 0.96, "lift": 0.030, "roundness": 0.055},
    },
    "studio-shirt-short-sleeve": {
        "pitDepth": 0.33, "chestHalf": 0.565, "hemDrop": 1.40, "shoulderRise": 0.032,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.060,
        "drape": {"waist": 0.022, "flare": 0.024, "sleeve": 1.02, "lift": 0.036, "roundness": 0.052},
    },
    "studio-shirt-cuban-collar": {
        "pitDepth": 0.33, "chestHalf": 0.575, "hemDrop": 1.38, "shoulderRise": 0.030,
        "topLiftScale": 0.95, "useShaderNeckCutout": False,
        "drape": {"waist": 0.018, "flare": 0.026, "sleeve": 1.03, "lift": 0.034, "roundness": 0.050},
    },
    "studio-shirt-mandarin-collar": {
        "pitDepth": 0.33, "chestHalf": 0.555, "hemDrop": 1.38, "shoulderRise": 0.026,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.054,
        "drape": {"waist": 0.028, "flare": 0.016, "sleeve": 1.00, "lift": 0.030, "roundness": 0.048},
    },
    "studio-shirt-oversized": {
        "pitDepth": 0.35, "chestHalf": 0.595, "hemDrop": 1.44, "shoulderRise": 0.026,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.056,
        "drape": {"waist": 0.012, "flare": 0.026, "sleeve": 1.04, "lift": 0.032, "roundness": 0.046},
    },
    "studio-jacket-bomber": {
        "pitDepth": 0.36, "chestHalf": 0.61, "hemDrop": 1.28, "shoulderRise": 0.022,
        "topLiftScale": 0.95, "useShaderNeckCutout": True, "collarHalfW": 0.056,
        "drape": {"waist": 0.012, "flare": 0.010, "sleeve": 1.06, "lift": 0.028, "roundness": 0.052},
    },
    "studio-jacket-hoodie": {
        "pitDepth": 0.36, "chestHalf": 0.61, "hemDrop": 1.38, "shoulderRise": 0.024,
        "topLiftScale": 0.72, "useShaderNeckCutout": True, "collarHalfW": 0.062,
        "drape": {"waist": 0.010, "flare": 0.016, "sleeve": 1.05, "lift": 0.028, "roundness": 0.050},
    },
    "studio-jacket-blazer": {
        "pitDepth": 0.35, "chestHalf": 0.59, "hemDrop": 1.42, "shoulderRise": 0.022,
        "topLiftScale": 0.90, "useShaderNeckCutout": False,
        "drape": {"waist": 0.022, "flare": 0.016, "sleeve": 1.02, "lift": 0.026, "roundness": 0.046},
    },
    "studio-jacket-cardigan": {
        "pitDepth": 0.35, "chestHalf": 0.585, "hemDrop": 1.44, "shoulderRise": 0.022,
        "topLiftScale": 0.85, "useShaderNeckCutout": False,
        "drape": {"waist": 0.018, "flare": 0.016, "sleeve": 1.03, "lift": 0.028, "roundness": 0.048},
    },
    "studio-jacket-windbreaker": {
        "pitDepth": 0.35, "chestHalf": 0.60, "hemDrop": 1.34, "shoulderRise": 0.022,
        "topLiftScale": 0.90, "useShaderNeckCutout": True, "collarHalfW": 0.056,
        "drape": {"waist": 0.014, "flare": 0.016, "sleeve": 1.05, "lift": 0.028, "roundness": 0.048},
    },
}


def _r4(v: float) -> float:
    return round(float(max(0.0, min(1.0, v))), 4)


def _center_rgba_square(rgba: Image.Image, out_size: int = 1024, margin_ratio: float = 0.06) -> Image.Image:
    """Crop tightly to alpha bounding box and center cleanly in a square RGBA canvas."""
    arr = np.array(rgba)
    alpha = arr[:, :, 3]
    ys, xs = np.nonzero(alpha > 30)
    if xs.size == 0 or ys.size == 0:
        return rgba.resize((out_size, out_size), Image.Resampling.LANCZOS)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    cropped = rgba.crop((x0, y0, x1, y1))
    target = int(round(out_size * (1.0 - 2.0 * margin_ratio)))
    cropped.thumbnail((target, target), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (out_size, out_size), (0, 0, 0, 0))
    ox = (out_size - cropped.width) // 2
    oy = (out_size - cropped.height) // 2
    canvas.paste(cropped, (ox, oy))
    return canvas


def _remove_studio_white_bg(src_path: Path, is_white_garment: bool) -> Image.Image:
    """Edge-aware background matting for pure/near-white studio flat-lays.

    Preserves pure white cotton shirts while cleanly removing outer white background
    AND faint neutral floor shadows directly beneath cuffs/waistbands.
    """
    rgb = np.array(Image.open(src_path).convert("RGB"))
    h, w, _ = rgb.shape
    rgb_f = rgb.astype(np.float32)

    # Sample actual border background color (e.g., #FFFFFF or #F4F5F7)
    border = np.concatenate([rgb[0:12, :].reshape(-1, 3), rgb[-12:, :].reshape(-1, 3),
                             rgb[:, 0:12].reshape(-1, 3), rgb[:, -12:].reshape(-1, 3)], axis=0)
    bg_rgb = np.median(border, axis=0).astype(np.float32)

    diff = np.linalg.norm(rgb_f - bg_rgb[None, None, :], axis=2)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.hypot(gx, gy)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    sat = hsv[:, :, 1].astype(np.float32)
    val = hsv[:, :, 2].astype(np.float32)

    # For white garments, keep strict outer-edge protection so white cotton isn't eaten.
    # For colored/dark garments (and short-sleeve collage), protect colorful/textured print
    # while cleanly clearing faint neutral studio drop shadows.
    if is_white_garment:
        bg_cand = ((diff < 13.0) & (grad < 18.0)) | ((val > 250) & (sat < 8) & (grad < 16.0))
    else:
        bg_cand = ((diff < 34.0) & (sat < 20.0) & (grad < 24.0)) | ((val > 224) & (sat < 14.0) & (grad < 20.0))

    # Flood-fill from ALL 4 border pixels (plus any neutral bright gap connected to edges)
    bg_cand_u8 = (bg_cand.astype(np.uint8)) * 255
    num, labels, stats, _ = cv2.connectedComponentsWithStats(bg_cand_u8, connectivity=4)
    edge_labels = set(np.unique(labels[0, :]).tolist())
    edge_labels.update(np.unique(labels[-1, :]).tolist())
    edge_labels.update(np.unique(labels[:, 0]).tolist())
    edge_labels.update(np.unique(labels[:, -1]).tolist())
    edge_labels.discard(0)

    is_bg = np.isin(labels, list(edge_labels))

    # Also clear trapped neutral-white/shadow gaps inside armpits/sleeves
    if is_white_garment:
        # Very strict: only pure #F8F8F8..#FFFFFF uniform enclosed pockets (e.g. armpit gap)
        for lid in range(1, num):
            if lid in edge_labels:
                continue
            area = int(stats[lid, cv2.CC_STAT_AREA])
            if area >= 60:
                comp = labels == lid
                cx_c = float(stats[lid, cv2.CC_STAT_LEFT] + stats[lid, cv2.CC_STAT_WIDTH] * 0.5) / w
                if abs(cx_c - 0.5) > 0.16 and float(val[comp].mean()) > 249.0 and float(sat[comp].mean()) < 4.0:
                    is_bg[comp] = True
    else:
        # Aggressive ONLY on outer-side neutral shadow triangles (NOT inside central shirt prints!)
        for lid in range(1, num):
            if lid in edge_labels:
                continue
            area = int(stats[lid, cv2.CC_STAT_AREA])
            if area >= 80:
                comp = labels == lid
                cx_c = float(stats[lid, cv2.CC_STAT_LEFT] + stats[lid, cv2.CC_STAT_WIDTH] * 0.5) / w
                cy_c = float(stats[lid, cv2.CC_STAT_TOP] + stats[lid, cv2.CC_STAT_HEIGHT] * 0.5) / h
                if abs(cx_c - 0.5) > 0.14 and cy_c > 0.25 and float(val[comp].mean()) > 192.0 and float(sat[comp].mean()) < 22.0:
                    is_bg[comp] = True

    # Secondary sweep for trapped neutral armpit shadow strips (e.g. Bomber & Mandarin Collar):
    # Pixels strictly outside the center torso (|x - w/2| > 0.18*w) and below armpits (y > 0.28*h)
    # that are very bright neutral grey/white (val > 208, sat < 18) with no strong color.
    if not is_white_garment and src_path.stem not in ("studio_shirt_short_sleeve_flatlay_1798213773352",):
        pass
    fg_prelim = (~is_bg).astype(np.uint8)
    # Find garment width for safe outer-gap shadow sweep (ONLY on dark/colored solids: bomber, mandarin, longline, raglan)
    if any(k in src_path.name for k in ("bomber", "mandarin", "longline")):
        yy, xx = np.nonzero(fg_prelim)
        if xx.size > 0:
            gx0, gx1 = int(xx.min()), int(xx.max())
            gy0, gy1 = int(yy.min()), int(yy.max())
            gw, gh = max(1, gx1 - gx0), max(1, gy1 - gy0)
            y_lo = gy0 + int(0.14 * gh)
            y_hi = gy1 - int(0.01 * gh)
            gap_mask = (
                (val[y_lo:y_hi, :] > 168.0)
                & (sat[y_lo:y_hi, :] < 34.0)
                & fg_prelim[y_lo:y_hi, :].astype(bool)
            )
            # Clear both outer shadow fringe and sleeve-torso armpit corridors (away from center zip/buttons/prints)
            xs_row = np.arange(w)[None, :]
            in_left_corridor = xs_row <= gx0 + int(0.32 * gw)
            in_right_corridor = xs_row >= gx1 - int(0.32 * gw)
            is_bg[y_lo:y_hi, :] |= (gap_mask & (in_left_corridor | in_right_corridor))

    fg_mask = (~is_bg).astype(np.uint8)

    # Keep only significant garment connected component(s) to drop tiny dust specks
    n_fg, lbl_fg, st_fg, _ = cv2.connectedComponentsWithStats(fg_mask, connectivity=8)
    if n_fg > 1:
        max_area = float(st_fg[1:, cv2.CC_STAT_AREA].max())
        clean_fg = np.zeros_like(fg_mask)
        for i in range(1, n_fg):
            if st_fg[i, cv2.CC_STAT_AREA] >= max(300, max_area * 0.05):
                clean_fg[lbl_fg == i] = 1
        fg_mask = clean_fg

    # Smooth 1px anti-aliased edge
    alpha = (fg_mask * 255).astype(np.uint8)
    # Remove any isolated 1px fringe on colored garments
    if not is_white_garment:
        kernel = np.ones((3, 3), np.uint8)
        alpha = cv2.erode(alpha, kernel, iterations=1)
        alpha = cv2.GaussianBlur(alpha, (3, 3), 0.7)
    else:
        alpha = cv2.GaussianBlur(alpha, (3, 3), 0.55)

    # Edge RGB decontamination against measured background color so dark rooms show zero white halo
    a_norm = alpha.astype(np.float32) / 255.0
    out_rgb = rgb_f.copy()
    edge = (alpha > 8) & (alpha < 248)
    if np.any(edge):
        ae = np.clip(a_norm[edge, None], 0.25, 1.0)
        decontam = (out_rgb[edge] - bg_rgb[None, :] * (1.0 - ae)) / ae
        out_rgb[edge] = np.clip(decontam, 0.0, 255.0)
    # Subtle darkening of semi-transparent edge pixels on dark/colored tops to avoid glowing rim
    if not is_white_garment:
        soft = (alpha > 5) & (alpha < 210)
        out_rgb[soft] *= 0.88

    rgba = np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), alpha])
    return _center_rgba_square(Image.fromarray(rgba, mode="RGBA"), out_size=1024, margin_ratio=0.06)


def _clean_blazer_hanger(rgba: Image.Image) -> Image.Image:
    """Remove top hanger hook & dark hanger bar from the real blazer photograph."""
    arr = np.array(rgba).copy()
    h, w, _ = arr.shape
    alpha = arr[:, :, 3]
    ys, xs = np.nonzero(alpha > 30)
    if xs.size == 0:
        return rgba
    y_top, y_bot = int(ys.min()), int(ys.max())
    gh = max(1, y_bot - y_top)
    cx = int(round(0.5 * (xs.min() + xs.max())))

    # Inspect HSV in upper-center collar cavity (top 22% of garment)
    hsv = cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2HSV)
    y_end = min(h, int(y_top + 0.22 * gh))
    x0 = max(0, int(cx - 0.16 * (xs.max() - xs.min())))
    x1 = min(w, int(cx + 0.16 * (xs.max() - xs.min())))

    roi_v = hsv[y_top:y_end, x0:x1, 2]
    roi_s = hsv[y_top:y_end, x0:x1, 1]
    roi_a = alpha[y_top:y_end, x0:x1]
    # Hanger hook/bar is very dark low-saturation grey/black inside collar opening (blue blazer has high saturation!)
    hanger = (roi_a > 0) & (roi_s < 55) & (roi_v < 78)
    # Also remove very thin metal hook sticking strictly above the main shoulder collar curve
    roi_hanger_zone = np.zeros_like(roi_a, dtype=bool)
    roi_hanger_zone[: int(0.06 * gh), :] = roi_s[: int(0.06 * gh), :] < 70
    erase = hanger | roi_hanger_zone
    arr[y_top:y_end, x0:x1, 3][erase] = 0
    return _center_rgba_square(Image.fromarray(arr, mode="RGBA"), out_size=1024, margin_ratio=0.06)


def _reextract_cargo_from_original(src_path: Path) -> Image.Image:
    """Cleanly extract olive-green cargo pants from originals/studio-pants-cargo.jpg,
    preserving the full right cargo pocket and removing the top black hanger clips."""
    rgb = np.array(Image.open(src_path).convert("RGB"))
    h, w, _ = rgb.shape
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    hue = hsv[:, :, 0]
    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]

    # Olive-green cargo fabric has strong saturation & warm-green hue (~22..68 in OpenCV 0..179).
    olive = (hue >= 18) & (hue <= 72) & (sat >= 36) & (val >= 28) & (val <= 205)
    # Remove very dark hanger bar/clips in the top 14% of the frame unless surrounded by olive
    mask = olive.astype(np.uint8) * 255
    # Fill interior tiny holes (buttons/zipper/stitching)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=2)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1)

    # Keep only the largest connected component (the cargo pants themselves)
    num, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if num > 1:
        best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        mask = ((labels == best).astype(np.uint8)) * 255

    # Fill only tiny enclosed internal holes (< 2500 px: zipper/snaps) without filling bright floor gaps
    flood = mask.copy()
    ff_mask = np.zeros((h + 2, w + 2), dtype=np.uint8)
    cv2.floodFill(flood, ff_mask, (0, 0), 255)
    holes = cv2.bitwise_not(flood)
    n_h, lbl_h, st_h, _ = cv2.connectedComponentsWithStats(holes, connectivity=8)
    for hid in range(1, n_h):
        if st_h[hid, cv2.CC_STAT_AREA] <= 2500:
            mask[lbl_h == hid] = 255

    # Drop any residual pale white floor shadow along the bottom 8% rim
    bot_y = int(h * 0.90)
    pale_bot = (val[bot_y:, :] > 185) & (sat[bot_y:, :] < 32)
    mask[bot_y:, :][pale_bot] = 0

    alpha = cv2.GaussianBlur(mask, (3, 3), 0.6)
    rgba = np.dstack([rgb, alpha])
    return _center_rgba_square(Image.fromarray(rgba, mode="RGBA"), out_size=1024, margin_ratio=0.06)


def _straighten_pants_rgba(rgba: Image.Image) -> Image.Image:
    """Gently rotate tilted pants (clamped ±8 deg) so legs hang vertically symmetrical."""
    arr = np.array(rgba)
    alpha = arr[:, :, 3]
    mask = (alpha > 45).astype(np.uint8)
    ys, xs = np.nonzero(mask)
    if xs.size == 0:
        return rgba
    y_top, y_bot = int(ys.min()), int(ys.max())
    gh = max(1, y_bot - y_top)

    def mid_at(frac: float) -> float | None:
        yy = min(mask.shape[0] - 1, int(y_top + frac * gh))
        band = mask[max(0, yy - 8) : min(mask.shape[0], yy + 8), :].max(axis=0)
        idx = np.flatnonzero(band)
        if idx.size < 10:
            return None
        return float(0.5 * (idx.min() + idx.max()))

    mx_top = mid_at(0.10)
    mx_bot = mid_at(0.88)
    if mx_top is None or mx_bot is None:
        return _center_rgba_square(rgba, out_size=1024, margin_ratio=0.06)

    dy = (0.88 - 0.10) * gh
    dx = mx_bot - mx_top
    angle_deg = float(np.degrees(np.arctan2(dx, max(1.0, dy))))
    angle_deg = float(np.clip(angle_deg, -8.0, 8.0))
    if abs(angle_deg) < 0.8:
        return _center_rgba_square(rgba, out_size=1024, margin_ratio=0.06)

    # PIL rotate(+deg) is counter-clockwise (moves bottom rightward when bottom is shifted left).
    # So when dx = mx_bot - mx_top < 0, we need -angle_deg > 0 (CCW) to pull the bottom back to center!
    rotated = rgba.rotate(-angle_deg, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(0, 0, 0, 0))
    return _center_rgba_square(rotated, out_size=1024, margin_ratio=0.06)


def _clean_skinny_thigh_wedge(rgba: Image.Image) -> Image.Image:
    """Remove trapped bright neutral background wedge between thighs on studio-pants-skinny."""
    arr = np.array(rgba).copy()
    h, w, _ = arr.shape
    hsv = cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2HSV)
    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]
    alpha = arr[:, :, 3]
    y0, y1 = int(h * 0.30), int(h * 0.85)
    x0, x1 = int(w * 0.36), int(w * 0.64)
    wedge = (alpha[y0:y1, x0:x1] > 0) & (val[y0:y1, x0:x1] > 155) & (sat[y0:y1, x0:x1] < 38)
    arr[y0:y1, x0:x1, 3][wedge] = 0
    return _center_rgba_square(Image.fromarray(arr, mode="RGBA"), out_size=1024, margin_ratio=0.06)


def _opaque_runs(row: np.ndarray, min_width: int = 8) -> list[tuple[int, int]]:
    idx = np.flatnonzero(row)
    if idx.size == 0:
        return []
    breaks = np.where(np.diff(idx) > 1)[0]
    starts = np.r_[idx[0], idx[breaks + 1]]
    ends = np.r_[idx[breaks], idx[-1]]
    return [(int(s), int(e)) for s, e in zip(starts, ends) if (e - s + 1) >= min_width]


def _clean_alpha_mask(alpha: np.ndarray) -> np.ndarray:
    mask = (alpha > 45).astype(np.uint8)
    num, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if num <= 1:
        return mask
    max_area = float(stats[1:, cv2.CC_STAT_AREA].max())
    keep = np.zeros_like(mask)
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] >= max(200, max_area * 0.04):
            keep[labels == i] = 1
    return keep


def _calibrate_top(mask: np.ndarray, pid: str) -> dict[str, Any]:
    h, w = mask.shape
    ys, xs = np.nonzero(mask)
    y_top = int(ys.min())
    y_bot = int(ys.max())
    gh = max(1, y_bot - y_top)
    is_long = pid in LONG_SLEEVE_IDS

    # Symmetry axis from upper-chest / neck-to-waist bounding midpoint (avoids drifting right on jackets!)
    sym_samples = []
    for frac in (0.28, 0.40, 0.55, 0.68):
        runs = _opaque_runs(mask[int(y_top + frac * gh)], min_width=max(20, int(w * 0.18)))
        if runs:
            main = max(runs, key=lambda r: r[1] - r[0])
            sym_samples.append(((main[0] + main[1]) * 0.5) / w)
    cx_norm = float(np.median(sym_samples)) if sym_samples else 0.5
    cx = int(round(cx_norm * w))

    # Top edge
    top_v = _r4(max(0.01, y_top / h))

    # Armpit & torso seam detection: find highest row below shoulder where 3 runs exist (L sleeve | torso | R sleeve)
    armpit_y_px = None
    torso_l_px = None
    torso_r_px = None
    scan_start = int(y_top + (0.28 if pid == "studio-jacket-hoodie" else 0.16) * gh)
    scan_end = int(y_top + (0.58 if is_long else 0.50) * gh)
    for y in range(scan_start, scan_end):
        runs = _opaque_runs(mask[y], min_width=max(10, int(w * 0.018)))
        if len(runs) >= 3:
            center_idx = next((i for i, (s, e) in enumerate(runs) if s <= cx <= e), None)
            if center_idx is not None and 0 < center_idx < len(runs) - 1:
                tl, tr = runs[center_idx]
                if (tl - runs[center_idx - 1][1]) >= 4 and (runs[center_idx + 1][0] - tr) >= 4:
                    armpit_y_px, torso_l_px, torso_r_px = y, tl, tr
                    break

    # Sanity guard: if armpit detection drifted way too low (past chest/mid-torso), anchor to realistic garment proportions
    if pid == "studio-jacket-blazer":
        armpit_y_px = min(armpit_y_px or h, int(y_top + 0.36 * gh))
    if armpit_y_px is None or torso_l_px is None or torso_r_px is None or armpit_y_px > int(y_top + 0.52 * gh):
        waist_y = int(y_top + 0.68 * gh)
        runs = _opaque_runs(mask[waist_y], min_width=20)
        if runs:
            main = max(runs, key=lambda r: r[1] - r[0])
            torso_l_px, torso_r_px = main[0], main[1]
        else:
            torso_l_px, torso_r_px = int(w * 0.25), int(w * 0.75)
        armpit_y_px = int(y_top + (0.34 if is_long else 0.36) * gh)

    # Stabilize torsoLeftX / torsoRightX via median over a clean torso strip below armpit
    tl_samples, tr_samples = [], []
    # Clamp upward for white/tight garments whose gap opens slightly lower
    stat_y0 = max(armpit_y_px + int(0.03 * gh), int(y_top + 0.42 * gh))
    stat_y1 = min(y_bot - int(0.08 * gh), int(y_top + 0.72 * gh))
    for y in range(stat_y0, max(stat_y0 + 4, stat_y1), 3):
        runs = _opaque_runs(mask[y], min_width=20)
        if len(runs) >= 3:
            for s, e in runs:
                if s <= cx <= e:
                    tl_samples.append(s)
                    tr_samples.append(e)
                    break
    if tl_samples and tr_samples:
        torso_l_px = int(np.median(tl_samples))
        torso_r_px = int(np.median(tr_samples))
    else:
        # Narrowest waist/chest width when sleeves hug tightly
        best_w = w
        for y in range(int(y_top + 0.45 * gh), int(y_top + 0.78 * gh), 4):
            for s, e in _opaque_runs(mask[y], min_width=int(w * 0.22)):
                if s <= cx <= e and (e - s) < best_w:
                    best_w = e - s
                    torso_l_px, torso_r_px = s, e

    # Hem detection inside torso horizontal band
    hem_band_l = max(0, torso_l_px - int(w * 0.05))
    hem_band_r = min(w, torso_r_px + int(w * 0.05))
    torso_ys = np.nonzero(mask[:, hem_band_l:hem_band_r])[0]
    hem_y_px = int(np.percentile(torso_ys, 99.2)) if torso_ys.size > 0 else y_bot
    hem_check_y = max(y_top, hem_y_px - int(0.05 * gh))
    hem_l_px, hem_r_px = torso_l_px, torso_r_px
    for s, e in _opaque_runs(mask[hem_check_y], min_width=20):
        if s <= cx <= e:
            hem_l_px = int(np.clip(s, torso_l_px - int(0.04 * w), torso_l_px + int(0.04 * w)))
            hem_r_px = int(np.clip(e, torso_r_px - int(0.04 * w), torso_r_px + int(0.04 * w)))
            break

    # Collar dip (front neckline): scan down center band for solid transition or sensible flat-lay dip
    band_l = max(0, cx - int(w * 0.02))
    band_r = min(w, cx + int(w * 0.02))
    band_frac = mask[y_top : int(y_top + 0.45 * gh), band_l:band_r].mean(axis=1)
    solid = np.flatnonzero(band_frac > 0.65)
    if pid == "studio-jacket-hoodie":
        collar_v = (y_top + 0.215 * gh) / h
    elif pid in ("studio-jacket-blazer", "studio-jacket-cardigan"):
        collar_v = (y_top + 0.16 * gh) / h
    elif solid.size > 0 and solid[0] > int(0.03 * gh):
        collar_v = (y_top + int(solid[0])) / h
    else:
        collar_v = (y_top + (0.09 if is_long else 0.11) * gh) / h
    collar_v = float(np.clip(collar_v, y_top / h + 0.01, armpit_y_px / h - 0.04))

    # TRUE OUTER-SHOULDER landmarks (aligned squarely with garment contour, never floating outside!)
    if pid == "studio-jacket-hoodie":
        sh_y_px = int(y_top + 0.23 * gh)
    elif pid in ("studio-jacket-blazer", "studio-jacket-cardigan"):
        sh_y_px = int(y_top + 0.125 * gh)
    elif pid == "studio-tshirt-v-neck":
        sh_y_px = int(y_top + 0.095 * gh)
    else:
        sh_y_px = int(y_top + (0.115 if is_long else 0.105) * gh)

    # Measure symmetric outer shoulder half-width directly inside torso bounds (tightly clamped to contour)
    sh_half = min(cx - torso_l_px, torso_r_px - cx)
    sh_half = max(int(0.14 * w), min(sh_half + int(0.01 * w), int(0.32 * w)))
    sh_l_px = max(int(xs.min()) + 6, cx - sh_half)
    sh_r_px = min(int(xs.max()) - 6, cx + sh_half)

    # Pull shoulder Y smoothly down/up to sit right on the outer shoulder contour curve
    col_l = np.nonzero(mask[:, sh_l_px])[0]
    col_r = np.nonzero(mask[:, sh_r_px])[0]
    if col_l.size and col_r.size:
        contour_y = int(round(0.5 * (int(col_l.min()) + int(col_r.min()))))
        if pid != "studio-jacket-hoodie":
            sh_y_px = max(y_top + int(0.03 * gh), contour_y + int(0.012 * gh))
        else:
            sh_y_px = max(y_top + int(0.16 * gh), contour_y + int(0.018 * gh))
    sh_y_px = max(y_top + 8, min(sh_y_px, armpit_y_px - 18))

    # Ensure collar center sits symmetrically near the real neckline midpoint at collar_v
    collar_row = _opaque_runs(mask[int(round(collar_v * h))], min_width=max(20, int(w * 0.16)))
    if collar_row:
        cmain = max(collar_row, key=lambda r: r[1] - r[0])
        collar_cx = float(0.5 * (cmain[0] + cmain[1])) / w
        cx_norm = float(np.clip(0.5 * (cx_norm + collar_cx), (sh_l_px / w) + 0.08, (sh_r_px / w) - 0.08))

    # Sleeve section extractor (strictly excludes tapered torso polygon so hems never leak!)
    def extract_sleeve_sections(side: int) -> tuple[list[float], list[float] | None, list[float] | None]:
        sx0 = sh_l_px if side < 0 else sh_r_px
        sy0 = sh_y_px
        ys_grid = np.arange(h, dtype=np.float64)
        denom = max(1.0, float(hem_y_px - armpit_y_px))
        t_torso = np.clip((ys_grid - armpit_y_px) / denom, 0.0, 1.0)
        cand = np.zeros_like(mask)
        max_arm_y = y_bot if is_long else min(y_bot, int(armpit_y_px + 0.14 * gh))
        ys_c, xs_c = np.nonzero(mask[: max_arm_y + 1, :])
        if side < 0:
            edge_x = torso_l_px * (1.0 - t_torso) + hem_l_px * t_torso - 6.0
            edge_x[ys_grid < armpit_y_px] = np.minimum(edge_x[ys_grid < armpit_y_px], sx0 - 4.0)
            keep = xs_c < edge_x[ys_c]
        else:
            edge_x = torso_r_px * (1.0 - t_torso) + hem_r_px * t_torso + 6.0
            edge_x[ys_grid < armpit_y_px] = np.maximum(edge_x[ys_grid < armpit_y_px], sx0 + 4.0)
            keep = xs_c > edge_x[ys_c]
        cand[ys_c[keep], xs_c[keep]] = 1

        num_cc, labels_cc, stats_cc, _ = cv2.connectedComponentsWithStats(cand, connectivity=8)
        best_cc, best_score = -1, -1.0
        for cid in range(1, num_cc):
            area = float(stats_cc[cid, cv2.CC_STAT_AREA])
            if area < 40:
                continue
            top_c = float(stats_cc[cid, cv2.CC_STAT_TOP])
            score = area * (1.0 if top_c <= armpit_y_px + 0.12 * gh else 0.1)
            if score > best_score:
                best_score, best_cc = score, cid
        arm_ys, arm_xs = np.nonzero(labels_cc == best_cc) if best_cc > 0 else np.nonzero(cand)

        if arm_xs.size < 40:
            sign = side
            tip_x = sx0 + sign * int((0.18 if is_long else 0.08) * w)
            tip_y = sy0 + int((0.46 if is_long else 0.16) * gh)
            half_cw = int((0.032 if is_long else 0.025) * w)
            cuff = [
                _r4((tip_x + sign * half_cw) / w), _r4(tip_y / h),
                _r4((tip_x - sign * half_cw) / w), _r4((tip_y + int(0.03 * gh)) / h),
            ]
            if not is_long:
                return cuff, None, None
            bic = [_r4((0.70 * sx0 + 0.30 * tip_x + sign * 28) / w), _r4((0.70 * sy0 + 0.30 * tip_y) / h),
                   _r4((0.70 * sx0 + 0.30 * tip_x - sign * 28) / w), _r4((0.70 * sy0 + 0.30 * tip_y) / h)]
            elb = [_r4((0.44 * sx0 + 0.56 * tip_x + sign * 24) / w), _r4((0.44 * sy0 + 0.56 * tip_y) / h),
                   _r4((0.44 * sx0 + 0.56 * tip_x - sign * 24) / w), _r4((0.44 * sy0 + 0.56 * tip_y) / h)]
            return cuff, bic, elb

        # Clean horizontal row slices for all real long-sleeve shirts & jackets
        if is_long and pid != "studio-jacket-windbreaker":
            ay_min = int(arm_ys.min())
            ay_max = int(arm_ys.max())
            span_y = max(1, ay_max - ay_min)

            def row_slice(frac: float) -> list[float]:
                yy = min(ay_max, max(ay_min, int(ay_min + frac * span_y)))
                band = arm_xs[np.abs(arm_ys - yy) <= max(6, int(0.025 * span_y))]
                if band.size < 4:
                    return [_r4(sx0 / w), _r4(yy / h), _r4(sx0 / w), _r4(yy / h)]
                x_lo = float(np.percentile(band, 2.0))
                x_hi = float(np.percentile(band, 98.0))
                if side < 0:
                    return [_r4(x_lo / w), _r4(yy / h), _r4(x_hi / w), _r4(yy / h)]
                return [_r4(x_hi / w), _r4(yy / h), _r4(x_lo / w), _r4(yy / h)]

            return row_slice(0.92), row_slice(0.32), row_slice(0.58)

        # Standard straight-sleeve principal axis slicing
        dists = np.hypot(arm_xs - sx0, arm_ys - sy0)
        d_thresh = float(np.percentile(dists, 98.0))
        tip_pts = dists >= float(np.percentile(dists, 94.0))
        tip_x = float(np.median(arm_xs[tip_pts]))
        tip_y = float(np.median(arm_ys[tip_pts]))

        axis = np.array([tip_x - sx0, tip_y - sy0], dtype=np.float64)
        axis_len = float(np.linalg.norm(axis))
        if axis_len < 15.0:
            axis = np.array([side * 0.5, 1.0], dtype=np.float64)
            axis_len = float(np.linalg.norm(axis))
        u_dir = axis / axis_len
        n_dir = np.array([-u_dir[1], u_dir[0]], dtype=np.float64)
        if n_dir[0] * side < 0:
            n_dir = -n_dir
        rel = np.stack([arm_xs - sx0, arm_ys - sy0], axis=1)
        along = rel @ u_dir
        perp = rel @ n_dir

        def slice_at(frac: float, band: float = 0.06) -> list[float]:
            target = frac * d_thresh
            sel = np.abs(along - target) <= max(6.0, band * d_thresh)
            if int(sel.sum()) < 8:
                sel = np.abs(along - target) <= max(14.0, band * 2.0 * d_thresh)
            if int(sel.sum()) < 4:
                cx_p = sx0 + u_dir[0] * target
                cy_p = sy0 + u_dir[1] * target
                return [
                    _r4((cx_p + n_dir[0] * 24.0) / w), _r4((cy_p + n_dir[1] * 24.0) / h),
                    _r4((cx_p - n_dir[0] * 24.0) / w), _r4((cy_p - n_dir[1] * 24.0) / h),
                ]
            p_vals = perp[sel]
            c_along = float(np.median(along[sel]))
            out_pt = np.array([sx0, sy0]) + u_dir * c_along + n_dir * float(np.percentile(p_vals, 98.0))
            in_pt = np.array([sx0, sy0]) + u_dir * c_along + n_dir * float(np.percentile(p_vals, 2.0))
            return [_r4(out_pt[0] / w), _r4(out_pt[1] / h), _r4(in_pt[0] / w), _r4(in_pt[1] / h)]

        cuff = slice_at(0.95 if is_long else 0.90)
        if not is_long:
            return cuff, None, None
        return cuff, slice_at(0.32), slice_at(0.58)

    cuff_l, bic_l, elb_l = extract_sleeve_sections(-1)
    cuff_r, bic_r, elb_r = extract_sleeve_sections(1)

    style = TOP_STYLE_PARAMS[pid]
    use_cutout = bool(style.get("useShaderNeckCutout", False))
    pattern: dict[str, Any] = {
        "topV": top_v,
        "hem": [_r4(hem_l_px / w), _r4(hem_r_px / w), _r4(hem_y_px / h)],
        "cuffs": [cuff_l, cuff_r],
        "openNeck": not use_cutout,
        "useShaderNeckCutout": use_cutout,
        "pitDepth": style["pitDepth"],
        "chestHalf": style["chestHalf"],
        "hemDrop": style["hemDrop"],
        "shoulderRise": style["shoulderRise"],
        "drape": style["drape"],
    }
    if "collarHalfW" in style:
        pattern["collarHalfW"] = style["collarHalfW"]
    if "topLiftScale" in style:
        pattern["topLiftScale"] = style["topLiftScale"]
    if is_long and bic_l and bic_r and elb_l and elb_r:
        pattern["biceps"] = [bic_l, bic_r]
        pattern["elbows"] = [elb_l, elb_r]

    entry: dict[str, Any] = {
        "collarDip": [_r4(np.clip(cx_norm, (sh_l_px / w) + 0.08, (sh_r_px / w) - 0.08)), _r4(collar_v)],
        "shoulderLeft": [_r4(sh_l_px / w), _r4(sh_y_px / h)],
        "shoulderRight": [_r4(sh_r_px / w), _r4(sh_y_px / h)],
        "torsoLeftX": _r4(torso_l_px / w),
        "torsoRightX": _r4(torso_r_px / w),
        "armpitY": _r4(armpit_y_px / h),
        "pattern": pattern,
    }
    if is_long:
        entry["longSleeve"] = True
    return entry


def _calibrate_pants(mask: np.ndarray, pid: str) -> dict[str, Any]:
    h, w = mask.shape
    ys, _ = np.nonzero(mask)
    y_top, y_bot = int(ys.min()), int(ys.max())
    gh = max(1, y_bot - y_top)

    def leg_span(frac: float, fb_l: float, fb_r: float) -> tuple[float, float]:
        y = min(h - 1, int(y_top + frac * gh))
        runs = _opaque_runs(mask[y], min_width=max(8, int(w * 0.015)))
        if len(runs) >= 2:
            top2 = sorted(sorted(runs, key=lambda r: r[1] - r[0], reverse=True)[:2], key=lambda r: r[0])
            return ((top2[0][0] + top2[0][1]) * 0.5) / w, ((top2[1][0] + top2[1][1]) * 0.5) / w
        return fb_l, fb_r

    waist_y = min(h - 1, int(y_top + (0.14 if pid == "studio-pants-skinny" else 0.08) * gh))
    waist_runs = _opaque_runs(mask[waist_y], min_width=max(20, int(w * 0.06)))
    if waist_runs:
        # Merge left/right segments on curved or dipped front waistbands
        wl, wr = waist_runs[0][0] / w, waist_runs[-1][1] / w
    else:
        wl, wr = 0.34, 0.66
    center = 0.5 * (wl + wr)
    waist_span = max(0.18, wr - wl)
    kl, kr = leg_span(0.55, center - 0.09, center + 0.09)
    al, ar = leg_span(0.90, center - 0.10, center + 0.10)
    style = PANTS_STYLE_PARAMS[pid]
    return {
        "center": _r4(center),
        "sourceKneeL": _r4(kl),
        "sourceKneeR": _r4(kr),
        "sourceAnkleL": _r4(al),
        "sourceAnkleR": _r4(ar),
        "waistSpan": _r4(waist_span),
        "widthScale": style["widthScale"],
        "topOffset": style["topOffset"],
    }


def _draw_audit_sheet(tops: dict[str, Any], pants: dict[str, Any], ar_set: set[str]) -> None:
    legacy_tops = {
        "studio-tshirt-regular-crew": {
            "collarDip": [0.487, 0.295], "shoulderLeft": [0.236, 0.270], "shoulderRight": [0.748, 0.270],
            "torsoLeftX": 0.197, "torsoRightX": 0.755, "armpitY": 0.420,
            "pattern": {"topV": 0.14, "hem": [0.172, 0.826, 0.764],
                        "cuffs": [[0.055, 0.297, 0.091, 0.438], [0.945, 0.302, 0.880, 0.421]]},
        },
        "studio-tshirt-slim-fit": {
            "collarDip": [0.497, 0.205], "shoulderLeft": [0.264, 0.221], "shoulderRight": [0.710, 0.221],
            "torsoLeftX": 0.197, "torsoRightX": 0.778, "armpitY": 0.361,
            "pattern": {"topV": 0.14, "hem": [0.190, 0.795, 0.823],
                        "cuffs": [[0.062, 0.259, 0.099, 0.358], [0.937, 0.262, 0.906, 0.357]]},
        },
        "studio-jacket-denim": {
            "collarDip": [0.487, 0.371], "shoulderLeft": [0.230, 0.260], "shoulderRight": [0.733, 0.260],
            "torsoLeftX": 0.256, "torsoRightX": 0.713, "armpitY": 0.424,
            "pattern": {"topV": 0.14, "hem": [0.180, 0.733, 0.770],
                        "cuffs": [[0.119, 0.815, 0.178, 0.812], [0.885, 0.806, 0.784, 0.813]],
                        "biceps": [[0.186, 0.400, 0.252, 0.460], [0.798, 0.397, 0.715, 0.460]],
                        "elbows": [[0.157, 0.519, 0.217, 0.537], [0.832, 0.513, 0.728, 0.540]]},
        },
    }
    legacy_pants = {
        "studio-pants-wide-leg": {
            "center": 0.56, "sourceKneeL": 0.43, "sourceKneeR": 0.67,
            "sourceAnkleL": 0.33, "sourceAnkleR": 0.69, "waistSpan": 0.30,
        }
    }
    all_tops = {**legacy_tops, **tops}
    all_pants = {**legacy_pants, **pants}

    ordered_ids = [
        "studio-tshirt-regular-crew", "studio-tshirt-slim-fit", "studio-tshirt-v-neck",
        "studio-tshirt-oversized-drop-shoulder", "studio-tshirt-raglan", "studio-tshirt-longline",
        "studio-shirt-oxford-long-sleeve", "studio-shirt-slim-fit", "studio-shirt-short-sleeve",
        "studio-shirt-cuban-collar", "studio-shirt-mandarin-collar", "studio-shirt-oversized",
        "studio-jacket-denim", "studio-jacket-bomber", "studio-jacket-hoodie",
        "studio-jacket-blazer", "studio-jacket-cardigan", "studio-jacket-windbreaker",
        "studio-pants-wide-leg", "studio-pants-cargo", "studio-pants-jogger",
        "studio-pants-tapered", "studio-pants-straight", "studio-pants-skinny",
    ]
    cols, rows, tile, hh = 6, 4, 320, 26
    sheet = Image.new("RGB", (cols * tile, rows * (tile + hh)), (24, 30, 42))
    sd = ImageDraw.Draw(sheet)

    for idx, pid in enumerate(ordered_ids):
        r, c = divmod(idx, cols)
        x0, y0 = c * tile, r * (tile + hh)
        img_path = (AR_CUTOUTS_DIR if pid in ar_set else PHOTOS_DIR) / f"{pid}.webp"
        # Dark slate backdrop makes white shirts & edge halos immediately obvious
        bg = Image.new("RGB", (tile, tile), (44, 52, 66))
        if img_path.is_file():
            with Image.open(img_path) as im:
                full_arr = np.array(im.convert("RGBA"))
                fys, fxs = np.nonzero(full_arr[:, :, 3] > 30)
                fg_dim = f"{int(fxs.max()-fxs.min()+1)}x{int(fys.max()-fys.min()+1)}" if fxs.size else "0x0"
                rgba = im.convert("RGBA").resize((tile, tile), Image.Resampling.LANCZOS)
                comp = Image.alpha_composite(bg.convert("RGBA"), rgba).convert("RGB")
        else:
            fg_dim = "missing"
            comp = bg

        d = ImageDraw.Draw(comp)
        def pt(u: float, v: float) -> tuple[float, float]:
            return (u * tile, v * tile)
        def dot(u: float, v: float, col: tuple[int, int, int], rad: int = 4) -> None:
            px, py = pt(u, v)
            d.ellipse((px - rad, py - rad, px + rad, py + rad), fill=col, outline=(0, 0, 0))

        if pid in all_tops:
            t = all_tops[pid]
            p = t["pattern"]
            # Preview deterministic 60 FPS shader neck cutout curve if enabled
            if p.get("useShaderNeckCutout"):
                cd = t["collarDip"]
                hw = float(p.get("collarHalfW", 0.062 if pid in LONG_SLEEVE_IDS else 0.087))
                is_ls = pid in LONG_SLEEVE_IDS
                pts = []
                for step in range(-12, 13):
                    frac = step / 12.0
                    ux = cd[0] + frac * hw
                    if is_ls:
                        vy = cd[1] - 0.097 * (abs(frac) ** 1.18)
                    else:
                        vy = cd[1] - 0.064 * (abs(frac) ** 2.4)
                    pts.append(pt(ux, max(0.0, vy)))
                d.line(pts, fill=(255, 80, 120), width=2)
            if "topV" in p:
                d.line([(0, p["topV"] * tile), (tile, p["topV"] * tile)], fill=(255, 255, 0), width=1)
            pit = t["armpitY"]
            tl, tr = t["torsoLeftX"], t["torsoRightX"]
            hl, hr, hv = p["hem"]
            d.line([pt(tl, pit), pt(hl, hv)], fill=(0, 220, 255), width=2)
            d.line([pt(tr, pit), pt(hr, hv)], fill=(0, 220, 255), width=2)
            d.line([pt(tl, pit), pt(tr, pit)], fill=(0, 220, 255), width=2)
            d.line([pt(hl, hv), pt(hr, hv)], fill=(0, 220, 255), width=2)
            sl, sr, cd = t["shoulderLeft"], t["shoulderRight"], t["collarDip"]
            d.line([pt(sl[0], sl[1]), pt(sr[0], sr[1])], fill=(255, 165, 0), width=2)
            dot(sl[0], sl[1], (255, 140, 0), 5)
            dot(sr[0], sr[1], (255, 140, 0), 5)
            dot(cd[0], cd[1], (255, 50, 80), 5)
            for key, col in (("biceps", (180, 120, 255)), ("elbows", (255, 100, 255)), ("cuffs", (60, 255, 120))):
                if key in p:
                    for seg in p[key]:
                        d.line([pt(seg[0], seg[1]), pt(seg[2], seg[3])], fill=col, width=3)
                        dot(seg[0], seg[1], col, 3)
                        dot(seg[2], seg[3], col, 3)
        elif pid in all_pants:
            pd = all_pants[pid]
            cx_p, ws = pd["center"], pd["waistSpan"]
            d.line([pt(cx_p - ws * 0.5, 0.08), pt(cx_p + ws * 0.5, 0.08)], fill=(255, 165, 0), width=3)
            dot(cx_p, 0.08, (255, 50, 80), 5)
            dot(pd["sourceKneeL"], 0.55, (0, 220, 255), 5)
            dot(pd["sourceKneeR"], 0.55, (0, 220, 255), 5)
            dot(pd["sourceAnkleL"], 0.90, (60, 255, 120), 5)
            dot(pd["sourceAnkleR"], 0.90, (60, 255, 120), 5)

        sheet.paste(comp, (x0, y0 + hh))
        if pid in NANO_BANANA_SOURCES:
            tag, col_t = "NEW", (52, 211, 153)
        elif pid in TEMP_CANONICAL_AR:
            tag, col_t = "TMP", (248, 113, 113)
        elif pid in LEGACY_REAL_IDS:
            tag, col_t = "LEG", (56, 189, 248)
        else:
            tag, col_t = "REAL", (251, 191, 36)
        sd.text((x0 + 6, y0 + 6), f"[{tag}] {pid.replace('studio-', '')} ({fg_dim})", fill=col_t)

    sheet.save(AUDIT_SHEET_PATH, format="PNG")
    print(f"[OK] Saved 24-product photoreal audit sheet -> {AUDIT_SHEET_PATH}")


def _draw_fidelity_sheet(ar_set: set[str]) -> None:
    """Render side-by-side Original vs V2 Standardized comparison for all V2 updated/fixed products."""
    compare_ids = [
        "studio-jacket-hoodie",
        "studio-jacket-blazer",
        "studio-jacket-cardigan",
        "studio-jacket-windbreaker",
        "studio-pants-straight",
        "studio-shirt-oversized",
        "studio-shirt-mandarin-collar",
        "studio-pants-cargo",
        "studio-pants-wide-leg",
        "studio-pants-jogger",
    ]
    cols, cell, hh = 2, 340, 26
    rows = (len(compare_ids) + 1) // 2
    sheet = Image.new("RGB", (cols * 2 * cell, rows * (cell + hh)), (18, 22, 30))
    sd = ImageDraw.Draw(sheet)

    for idx, pid in enumerate(compare_ids):
        r, col_pair = divmod(idx, cols)
        bx = col_pair * 2 * cell
        by = r * (cell + hh)
        orig_path = ORIGINALS_DIR / f"{pid}.jpg"
        new_path = (AR_CUTOUTS_DIR if pid in ar_set else PHOTOS_DIR) / f"{pid}.webp"

        for side, pth, lbl, col_l in (
            (0, orig_path, f"[ORIG] {pid.replace('studio-', '')}", (251, 191, 36)),
            (1, new_path, f"[V2] {pid.replace('studio-', '')}", (52, 211, 153)),
        ):
            bg = Image.new("RGB", (cell, cell), (244, 246, 250) if side == 1 else (30, 34, 42))
            if pth.is_file():
                with Image.open(pth) as im:
                    rgba = im.convert("RGBA")
                    rgba.thumbnail((cell - 8, cell - 8), Image.Resampling.LANCZOS)
                    ox = (cell - rgba.width) // 2
                    oy = (cell - rgba.height) // 2
                    canvas_rgba = bg.convert("RGBA")
                    canvas_rgba.alpha_composite(rgba, (ox, oy))
                    bg = canvas_rgba.convert("RGB")
            sheet.paste(bg, (bx + side * cell, by + hh))
            sd.text((bx + side * cell + 8, by + 6), lbl, fill=col_l)

    sheet.save(FIDELITY_SHEET_PATH, format="PNG")
    print(f"[OK] Saved V2 fidelity sheet -> {FIDELITY_SHEET_PATH}")


def main() -> int:
    AR_CUTOUTS_DIR.mkdir(parents=True, exist_ok=True)
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Process 15 Nano Banana studio flat-lays -> save BOTH ar-cutouts/ & photos/
    for pid, src in NANO_BANANA_SOURCES.items():
        if not src.is_file():
            print(f"[ERROR] Missing generated image for {pid}: {src}")
            return 1
        # Protect bright graphic/collar prints on short-sleeve collage shirt and bright red/white on windbreaker
        if pid in ("studio-shirt-short-sleeve", "studio-jacket-windbreaker"):
            rgba = _remove_studio_white_bg(src, is_white_garment=True)
        else:
            rgba = _remove_studio_white_bg(src, is_white_garment=(pid in WHITE_GARMENT_IDS))
        rgba.save(AR_CUTOUTS_DIR / f"{pid}.webp", format="WEBP", quality=92, method=5)
        rgba.save(PHOTOS_DIR / f"{pid}.webp", format="WEBP", quality=92, method=5)
        print(f"[OK][SYNC BOTH] Matted Nano Banana studio flat-lay: {pid}")

    # 2. Clean & straighten real pants photographs deterministically (Group B)
    for pid in sorted(REAL_CLEAN_SYNC_BOTH | REAL_CLEAN_AR_ONLY):
        if pid == "studio-pants-cargo":
            cleaned = _reextract_cargo_from_original(ORIGINALS_DIR / "studio-pants-cargo.jpg")
        else:
            src_webp = PHOTOS_DIR / f"{pid}.webp"
            with Image.open(src_webp) as im:
                rgba = im.convert("RGBA")
            if pid == "studio-pants-skinny":
                cleaned = _straighten_pants_rgba(_clean_skinny_thigh_wedge(rgba))
            else:
                cleaned = _straighten_pants_rgba(rgba)
        cleaned.save(AR_CUTOUTS_DIR / f"{pid}.webp", format="WEBP", quality=92, method=5)
        if pid in REAL_CLEAN_SYNC_BOTH:
            cleaned.save(PHOTOS_DIR / f"{pid}.webp", format="WEBP", quality=92, method=5)
            print(f"[OK][SYNC BOTH] Cleaned/straightened real photo: {pid}")
        else:
            print(f"[OK][AR ONLY] Straightened real pants cutout: {pid}")

    # 3. Calibrate ALL 20 ar-cutouts/ + 1 clean flat-lay in photos/
    ar_cutout_ids = sorted(
        list(NANO_BANANA_SOURCES.keys()) + list(REAL_CLEAN_SYNC_BOTH) + list(REAL_CLEAN_AR_ONLY) + list(TEMP_CANONICAL_AR)
    )
    ar_set = set(ar_cutout_ids)

    tops: dict[str, Any] = {}
    pants: dict[str, Any] = {}
    for pid in ar_cutout_ids:
        webp = AR_CUTOUTS_DIR / f"{pid}.webp"
        with Image.open(webp) as im:
            alpha = np.array(im.convert("RGBA"))[:, :, 3]
        mask = _clean_alpha_mask(alpha)
        if pid.startswith("studio-pants-"):
            pants[pid] = _calibrate_pants(mask, pid)
        else:
            tops[pid] = _calibrate_top(mask, pid)

    for pid in CLEAN_FLATLAY_IDS:
        webp = PHOTOS_DIR / f"{pid}.webp"
        with Image.open(webp) as im:
            alpha = np.array(im.convert("RGBA"))[:, :, 3]
        mask = _clean_alpha_mask(alpha)
        if pid.startswith("studio-pants-"):
            pants[pid] = _calibrate_pants(mask, pid)
        else:
            tops[pid] = _calibrate_top(mask, pid)

    payload = {"arCutoutIds": ar_cutout_ids, "tops": tops, "pants": pants}
    OUT_ANCHORS_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"[OK] Wrote {OUT_ANCHORS_JSON} (tops={len(tops)}, pants={len(pants)}, arCutouts={len(ar_cutout_ids)})")

    _draw_audit_sheet(tops, pants, ar_set)
    _draw_fidelity_sheet(ar_set)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
