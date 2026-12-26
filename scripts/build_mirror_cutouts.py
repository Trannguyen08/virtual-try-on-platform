"""Canonical Smart Mirror 2.5D AR Cutout Renderer & Auto-Calibrator (Option A Hybrid).

- Strictly leaves `frontend/public/images/fashion-fit/photos/*.webp` (Catalog) UNTOUCHED.
- Renders 16 canonical orthographic RGBA 1024x1024 cutouts into:
    `frontend/public/images/fashion-fit/ar-cutouts/{product_id}.webp`
  using the live Studio 3D pipeline (`tops-v4-jackets-v9`) with balanced neutral studio lighting
  (no blown-out whiteout on shirts).
- Auto-calibrates exact UV anchors for:
    * All 16 canonical Blender AR cutouts (hybrid 3D projection + alpha-contour verification)
    * All 4 clean real flat-lay photos (`v-neck`, `cargo`, `jogger`, `tapered`)
- Outputs:
    * `frontend/src/utils/ar/generatedCutoutAnchors.json`
    * Visual verification contact sheet (6x4 grid, all 24 AR sources with landmarks overlaid)

Usage:
    # Step 1 (Blender headless):
    D:\\Blender\\blender.exe --background --python scripts/build_mirror_cutouts.py -- --mode render

    # Step 2 (Project .venv Python with PIL + numpy + cv2):
    .\\.venv\\Scripts\\python.exe scripts/build_mirror_cutouts.py --mode calibrate
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

PHOTOS_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "photos"
AR_CUTOUTS_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "ar-cutouts"
SCRATCH_DIR = Path(
    r"C:\Users\nsbni\.gemini\antigravity\brain\eb9cf047-9056-4f88-8f67-b6e5aeffd356\scratch\ar_cutouts"
)
META_JSON = SCRATCH_DIR / "blender_cutout_meta.json"
OUT_ANCHORS_JSON = REPO / "frontend" / "src" / "utils" / "ar" / "generatedCutoutAnchors.json"
AUDIT_SHEET_PATH = Path(
    r"C:\Users\nsbni\.gemini\antigravity\brain\eb9cf047-9056-4f88-8f67-b6e5aeffd356\audit_ar_anchors_24.png"
)

# Option A (Hybrid) Product Allocation
LEGACY_REAL_IDS = (
    "studio-tshirt-regular-crew",
    "studio-tshirt-slim-fit",
    "studio-jacket-denim",
    "studio-pants-wide-leg",
)

CLEAN_FLATLAY_IDS = (
    "studio-tshirt-v-neck",
    "studio-pants-cargo",
    "studio-pants-jogger",
    "studio-pants-tapered",
)

BLENDER_AR_CUTOUT_IDS = (
    # 3 T-shirts
    "studio-tshirt-oversized-drop-shoulder",
    "studio-tshirt-raglan",
    "studio-tshirt-longline",
    # 6 Shirts
    "studio-shirt-oxford-long-sleeve",
    "studio-shirt-slim-fit",
    "studio-shirt-short-sleeve",
    "studio-shirt-cuban-collar",
    "studio-shirt-mandarin-collar",
    "studio-shirt-oversized",
    # 5 Jackets
    "studio-jacket-bomber",
    "studio-jacket-hoodie",
    "studio-jacket-blazer",
    "studio-jacket-cardigan",
    "studio-jacket-windbreaker",
    # 2 Pants
    "studio-pants-straight",
    "studio-pants-skinny",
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

PANTS_STYLE_PARAMS: dict[str, dict[str, float]] = {
    "studio-pants-cargo": {"widthScale": 1.10, "topOffset": 0.06},
    "studio-pants-jogger": {"widthScale": 1.06, "topOffset": 0.06},
    "studio-pants-tapered": {"widthScale": 1.05, "topOffset": 0.06},
    "studio-pants-straight": {"widthScale": 1.06, "topOffset": 0.06},
    "studio-pants-skinny": {"widthScale": 1.02, "topOffset": 0.06},
}

TOP_STYLE_PARAMS: dict[str, dict[str, Any]] = {
    "studio-tshirt-v-neck": {
        "pitDepth": 0.31, "chestHalf": 0.545, "hemDrop": 1.38, "shoulderRise": 0.055,
        "drape": {"waist": 0.036, "flare": 0.028, "sleeve": 0.98, "lift": 0.048, "roundness": 0.072},
    },
    "studio-tshirt-oversized-drop-shoulder": {
        "pitDepth": 0.35, "chestHalf": 0.60, "hemDrop": 1.44, "shoulderRise": 0.042,
        "drape": {"waist": 0.015, "flare": 0.042, "sleeve": 1.08, "lift": 0.040, "roundness": 0.058},
    },
    "studio-tshirt-raglan": {
        "pitDepth": 0.32, "chestHalf": 0.555, "hemDrop": 1.38, "shoulderRise": 0.052,
        "drape": {"waist": 0.030, "flare": 0.034, "sleeve": 1.00, "lift": 0.048, "roundness": 0.065},
    },
    "studio-tshirt-longline": {
        "pitDepth": 0.34, "chestHalf": 0.57, "hemDrop": 1.54, "shoulderRise": 0.046,
        "drape": {"waist": 0.018, "flare": 0.036, "sleeve": 1.02, "lift": 0.042, "roundness": 0.060},
    },
    "studio-shirt-oxford-long-sleeve": {
        "pitDepth": 0.34, "chestHalf": 0.56, "hemDrop": 1.38, "shoulderRise": 0.030,
        "drape": {"waist": 0.028, "flare": 0.018, "sleeve": 1.01, "lift": 0.030, "roundness": 0.048},
    },
    "studio-shirt-slim-fit": {
        "pitDepth": 0.32, "chestHalf": 0.535, "hemDrop": 1.36, "shoulderRise": 0.032,
        "drape": {"waist": 0.048, "flare": 0.010, "sleeve": 0.96, "lift": 0.030, "roundness": 0.055},
    },
    "studio-shirt-short-sleeve": {
        "pitDepth": 0.33, "chestHalf": 0.565, "hemDrop": 1.40, "shoulderRise": 0.036,
        "drape": {"waist": 0.025, "flare": 0.025, "sleeve": 1.02, "lift": 0.036, "roundness": 0.052},
    },
    "studio-shirt-cuban-collar": {
        "pitDepth": 0.33, "chestHalf": 0.575, "hemDrop": 1.38, "shoulderRise": 0.034,
        "drape": {"waist": 0.020, "flare": 0.028, "sleeve": 1.04, "lift": 0.034, "roundness": 0.050},
    },
    "studio-shirt-mandarin-collar": {
        "pitDepth": 0.34, "chestHalf": 0.555, "hemDrop": 1.38, "shoulderRise": 0.030,
        "drape": {"waist": 0.030, "flare": 0.016, "sleeve": 1.00, "lift": 0.030, "roundness": 0.048},
    },
    "studio-shirt-oversized": {
        "pitDepth": 0.36, "chestHalf": 0.60, "hemDrop": 1.46, "shoulderRise": 0.028,
        "drape": {"waist": 0.012, "flare": 0.030, "sleeve": 1.06, "lift": 0.032, "roundness": 0.046},
    },
    "studio-jacket-bomber": {
        "pitDepth": 0.36, "chestHalf": 0.61, "hemDrop": 1.26, "shoulderRise": 0.024,
        "drape": {"waist": 0.012, "flare": 0.010, "sleeve": 1.06, "lift": 0.028, "roundness": 0.052},
    },
    "studio-jacket-hoodie": {
        "pitDepth": 0.37, "chestHalf": 0.62, "hemDrop": 1.38, "shoulderRise": 0.026,
        "drape": {"waist": 0.010, "flare": 0.018, "sleeve": 1.06, "lift": 0.030, "roundness": 0.052},
    },
    "studio-jacket-blazer": {
        "pitDepth": 0.35, "chestHalf": 0.59, "hemDrop": 1.42, "shoulderRise": 0.024,
        "drape": {"waist": 0.024, "flare": 0.016, "sleeve": 1.03, "lift": 0.026, "roundness": 0.046},
    },
    "studio-jacket-cardigan": {
        "pitDepth": 0.36, "chestHalf": 0.585, "hemDrop": 1.44, "shoulderRise": 0.024,
        "drape": {"waist": 0.018, "flare": 0.016, "sleeve": 1.03, "lift": 0.028, "roundness": 0.048},
    },
    "studio-jacket-windbreaker": {
        "pitDepth": 0.36, "chestHalf": 0.60, "hemDrop": 1.34, "shoulderRise": 0.024,
        "drape": {"waist": 0.014, "flare": 0.016, "sleeve": 1.05, "lift": 0.028, "roundness": 0.048},
    },
}

DEFAULT_NEUTRAL_BODY_PARAMS = {
    "gender": "male",
    "age": 26,
    "height_cm": 173.0,
    "weight_kg": 66.0,
    "skin_tone": "#d6a98a",
    "proportions": {
        "shoulder_width": 0.5,
        "chest": 0.5,
        "waist": 0.5,
        "hips": 0.5,
        "belly": 0.5,
        "leg_length": 0.5,
        "arm_length": 0.5,
        "buttocks": 0.5,
        "muscle_tone": 0.45,
    },
    "measurements_cm": {
        "chest_cm": 96.0,
        "waist_cm": 80.0,
        "hip_cm": 96.0,
        "shoulder_width_cm": 44.0,
        "inseam_cm": 80.0,
    },
}


# ---------------------------------------------------------------------------
# PART A — Blender headless orthographic renderer (balanced neutral lighting)
# ---------------------------------------------------------------------------
def _blender_project_uv(x: float, z: float, cx: float, cz: float, ortho_scale: float) -> list[float]:
    return [
        round(0.5 + (x - cx) / ortho_scale, 4),
        round(0.5 - (z - cz) / ortho_scale, 4),
    ]


def _extract_blender_meta(garment_objs: list, human: Any, cx: float, cy: float, cz: float, ortho_scale: float) -> dict[str, Any]:
    """Extract exact 3D->2D projected geometric landmarks from fitted garment + neutral body."""
    from mathutils import Vector  # type: ignore

    # Gather evaluated garment vertices in world space
    front_collar_candidates = []
    all_u = []
    all_v = []
    min_y = 999.0
    max_y = -999.0
    for obj in garment_objs:
        if obj.type != "MESH":
            continue
        mw = obj.matrix_world
        for vert in obj.data.vertices:
            w = mw @ vert.co
            u = 0.5 + (w.x - cx) / ortho_scale
            v = 0.5 - (w.z - cz) / ortho_scale
            all_u.append(u)
            all_v.append(v)
            if w.y < min_y:
                min_y = w.y
            if w.y > max_y:
                max_y = w.y
            # Front-center band candidates for true neckline dip
            if abs(u - 0.5) <= 0.042 and w.y < cy - 0.015:
                front_collar_candidates.append(v)

    front_collar_dip_v = None
    if front_collar_candidates:
        # Lowest neckline opening along the front center (smallest v = highest point on garment front)
        front_collar_candidates.sort()
        front_collar_dip_v = round(float(front_collar_candidates[min(3, len(front_collar_candidates) - 1)]), 4)

    # Extract body reference points in Z-up world coordinates
    hmw = human.matrix_world
    hb = [hmw @ Vector(c) for c in human.bound_box]
    body_z_min = min(v.z for v in hb)
    body_z_max = max(v.z for v in hb)
    body_h = max(0.5, body_z_max - body_z_min)

    # Sample body torso width around shoulder/chest/waist for cross-check
    body_pts = [hmw @ v.co for v in human.data.vertices]
    # Body shoulder height ≈ 81.5% of total height from feet
    sh_z = body_z_min + 0.818 * body_h
    sh_band = [p.x for p in body_pts if abs(p.z - sh_z) < 0.025 and abs(p.y - cy) < 0.14]
    if sh_band:
        # MPFB torso+arms band at shoulder line; clamp to realistic shoulder span (±0.23m)
        torso_sh = [x for x in sh_band if abs(x - cx) <= 0.24]
        body_sh_l = min(torso_sh) if torso_sh else cx - 0.19
        body_sh_r = max(torso_sh) if torso_sh else cx + 0.19
    else:
        body_sh_l, body_sh_r = cx - 0.19, cx + 0.19

    # Project body shoulder reference points into UV
    return {
        "cx": round(cx, 5),
        "cy": round(cy, 5),
        "cz": round(cz, 5),
        "ortho_scale": round(ortho_scale, 5),
        "front_collar_dip_v": front_collar_dip_v,
        "body_shoulder_l_uv": _blender_project_uv(body_sh_l, sh_z, cx, cz, ortho_scale),
        "body_shoulder_r_uv": _blender_project_uv(body_sh_r, sh_z, cx, cz, ortho_scale),
    }


def _configure_ortho_camera_and_render(garment_objs: list, human: Any, out_png: Path, resolution: int = 1024) -> dict[str, Any]:
    import bpy  # type: ignore
    from mathutils import Vector  # type: ignore

    for obj in list(bpy.context.scene.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    corners = []
    for obj in garment_objs:
        for c in obj.bound_box:
            corners.append(obj.matrix_world @ Vector(c))
    min_x = min(v.x for v in corners)
    max_x = max(v.x for v in corners)
    min_y = min(v.y for v in corners)
    max_y = max(v.y for v in corners)
    min_z = min(v.z for v in corners)
    max_z = max(v.z for v in corners)

    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)
    cz = 0.5 * (min_z + max_z)
    span_x = max(0.2, max_x - min_x)
    span_z = max(0.2, max_z - min_z)
    ortho_scale = max(span_x, span_z) * 1.14

    meta = _extract_blender_meta(garment_objs, human, cx, cy, cz, ortho_scale)

    cam_data = bpy.data.cameras.new("MirrorCutoutCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("MirrorCutoutCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (cx, min_y - 2.2, cz)
    cam_obj.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    bpy.context.scene.camera = cam_obj

    # Balanced neutral studio 3-point lighting — prevents blown-out white shirts/tees
    light_specs = (
        ("KeyLight", (cx + 1.1, min_y - 2.3, cz + 0.9), 42.0, 2.0, (1.0, 0.99, 0.97)),
        ("FillLight", (cx - 1.3, min_y - 2.1, cz + 0.5), 24.0, 2.6, (0.95, 0.97, 1.0)),
        ("RimLight", (cx, max_y + 1.9, cz + 1.2), 18.0, 2.2, (0.98, 0.99, 1.0)),
    )
    for name, loc, energy, size, color in light_specs:
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((cx, cy, cz)) - lobj.location
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    scene = bpy.context.scene
    # Soft neutral ambient world bounce so shadowed collar interiors aren't pitch black
    if scene.world is None:
        scene.world = bpy.data.worlds.new("MirrorCutoutWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs[0].default_value = (0.35, 0.36, 0.38, 1.0)
        bg.inputs[1].default_value = 0.45

    engines = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.film_transparent = True
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    vt_items = [item.identifier for item in scene.view_settings.bl_rna.properties["view_transform"].enum_items]
    if "AgX" in vt_items:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.exposure = -0.15
    else:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.exposure = -0.35

    out_png.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    return meta


def run_blender_render(products: list[str], size: str, resolution: int) -> int:
    import bpy  # type: ignore

    from body.estimation.blender_body import material, mpfb_body
    from garment.mpfb.blender_fitting import fit_native_garments
    from garment.mpfb.catalog import resolve_catalog_entry
    from garment.mpfb.collection_geometry import collection_product

    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    skin = material("NeutralSkin", DEFAULT_NEUTRAL_BODY_PARAMS["skin_tone"])
    human, services = mpfb_body(DEFAULT_NEUTRAL_BODY_PARAMS, skin, preserve=True)
    human["vto_native_body"] = True
    bpy.context.scene["vto_native_version"] = 1
    bpy.context.scene["vto_body_parameters"] = json.dumps(DEFAULT_NEUTRAL_BODY_PARAMS, sort_keys=True)
    human.hide_render = True

    meta_all: dict[str, Any] = {}
    if META_JSON.is_file():
        try:
            meta_all = json.loads(META_JSON.read_text(encoding="utf-8"))
        except Exception:
            meta_all = {}

    rendered = 0
    for pid in products:
        entry = resolve_catalog_entry(pid)
        if entry is None:
            print(f"[SKIP] Product not in MPFB catalog: {pid}")
            continue
        prod = collection_product(pid) or {}
        colors = prod.get("colors") or []
        color_hex = (
            colors[0]["hex"]
            if colors and isinstance(colors[0], dict) and colors[0].get("hex")
            else "#2563eb"
        )
        params = {
            "product_id": pid,
            "garment_id": pid,
            "category": entry.get("category", "shirt"),
            "size": size,
            "template_size": size,
            "color_hex": color_hex,
            "geometry_spec": {
                "collection_product": pid,
                "size": size,
            },
        }
        before = set(bpy.context.scene.objects)
        try:
            fit_native_garments(human, services, entry, params)
        except Exception as exc:
            print(f"[FAIL] Live MPFB fit failed for {pid}: {exc}")
            continue

        bpy.context.view_layer.update()
        created = [o for o in bpy.context.scene.objects if o not in before]
        garment_objs = [o for o in created if o.type == "MESH"]
        if not garment_objs:
            print(f"[SKIP] No garment mesh produced for {pid}")
            continue

        png_out = SCRATCH_DIR / f"{pid}.png"
        try:
            meta = _configure_ortho_camera_and_render(garment_objs, human, png_out, resolution=resolution)
            meta["category"] = entry.get("category", "shirt")
            meta["size"] = size
            meta_all[pid] = meta
            rendered += 1
            print(f"[OK] Rendered {pid} -> {png_out}")
        finally:
            for obj in created:
                if obj.name in bpy.data.objects:
                    bpy.data.objects.remove(obj, do_unlink=True)

    META_JSON.write_text(json.dumps(meta_all, indent=2), encoding="utf-8")
    print(f"Blender render complete: {rendered}/{len(products)} cutouts saved to {SCRATCH_DIR}")
    return 0


# ---------------------------------------------------------------------------
# PART B — Alpha-contour auto-calibration + contact sheet (project .venv)
# ---------------------------------------------------------------------------
def _r4(v: float) -> float:
    return round(float(max(0.0, min(1.0, v))), 4)


def _clean_alpha_mask(alpha: "Any") -> "Any":
    import cv2
    import numpy as np

    mask = (alpha > 45).astype(np.uint8)
    # Remove isolated noise specks by keeping the main connected component (plus big parts like detached sleeves)
    num, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if num <= 1:
        return mask
    areas = stats[1:, cv2.CC_STAT_AREA]
    max_area = float(areas.max())
    keep = np.zeros_like(mask)
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] >= max(200, max_area * 0.04):
            keep[labels == i] = 1
    return keep


def _opaque_runs(row: "Any", min_width: int = 8) -> list[tuple[int, int]]:
    import numpy as np

    idx = np.flatnonzero(row)
    if idx.size == 0:
        return []
    breaks = np.where(np.diff(idx) > 1)[0]
    starts = np.r_[idx[0], idx[breaks + 1]]
    ends = np.r_[idx[breaks], idx[-1]]
    return [(int(s), int(e)) for s, e in zip(starts, ends) if (e - s + 1) >= min_width]


def _calibrate_top(mask: "Any", pid: str, meta: dict[str, Any] | None = None) -> dict[str, Any]:
    import numpy as np

    h, w = mask.shape
    ys, xs = np.nonzero(mask)
    y_top = int(ys.min())
    y_bot = int(ys.max())
    gh = max(1, y_bot - y_top)
    cx_norm = 0.5
    # Estimate symmetry center from middle torso slice
    mid_runs = _opaque_runs(mask[int(y_top + 0.62 * gh)], min_width=15)
    if mid_runs:
        main = max(mid_runs, key=lambda r: r[1] - r[0])
        cx_norm = ((main[0] + main[1]) * 0.5) / w

    cx = int(round(cx_norm * w))
    is_long = pid in LONG_SLEEVE_IDS

    # Top V (top edge of garment)
    top_v = _r4(max(0.01, (y_top / h)))

    # Collar dip (front neckline): prefer 3D projected front vertex if available & valid
    collar_v = None
    if meta and meta.get("front_collar_dip_v") is not None:
        mv = float(meta["front_collar_dip_v"])
        if (y_top / h) - 0.01 <= mv <= (y_top + 0.42 * gh) / h:
            collar_v = mv
    if collar_v is None:
        # Scan down center band for first solid row (works for open-neck flat-lays like V-neck)
        band = mask[y_top : int(y_top + 0.45 * gh), max(0, cx - int(w * 0.02)) : min(w, cx + int(w * 0.02))]
        frac = band.mean(axis=1)
        solid = np.flatnonzero(frac > 0.65)
        if solid.size > 0:
            collar_v = (y_top + int(solid[0])) / h
        else:
            collar_v = (y_top + 0.14 * gh) / h

    # Armpit & torso seam detection: find the highest row below shoulder where 3 runs exist (L sleeve | torso | R sleeve)
    armpit_y_px = None
    torso_l_px = None
    torso_r_px = None
    scan_start = int(y_top + 0.18 * gh)
    scan_end = int(y_top + 0.72 * gh)
    for y in range(scan_start, scan_end):
        runs = _opaque_runs(mask[y], min_width=max(10, int(w * 0.018)))
        if len(runs) >= 3:
            # Find run containing center cx
            center_idx = None
            for i, (s, e) in enumerate(runs):
                if s <= cx <= e:
                    center_idx = i
                    break
            if center_idx is not None and 0 < center_idx < len(runs) - 1:
                tl, tr = runs[center_idx]
                l_gap = tl - runs[center_idx - 1][1]
                r_gap = runs[center_idx + 1][0] - tr
                if l_gap >= 4 and r_gap >= 4:
                    armpit_y_px = y
                    torso_l_px = tl
                    torso_r_px = tr
                    break

    # Fallback torso edges from waist row (68% down garment) if sleeves touch torso tightly
    if armpit_y_px is None or torso_l_px is None or torso_r_px is None:
        waist_y = int(y_top + 0.68 * gh)
        runs = _opaque_runs(mask[waist_y], min_width=20)
        if runs:
            main = max(runs, key=lambda r: r[1] - r[0])
            torso_l_px, torso_r_px = main[0], main[1]
        else:
            torso_l_px, torso_r_px = int(w * 0.25), int(w * 0.75)
        armpit_y_px = int(y_top + (0.34 if is_long else 0.36) * gh)

    # Stabilize torsoLeftX / torsoRightX with median width over torso body just below armpit
    tl_samples, tr_samples = [], []
    for y in range(armpit_y_px + int(0.03 * gh), min(y_bot, armpit_y_px + int(0.24 * gh)), 3):
        runs = _opaque_runs(mask[y], min_width=20)
        for s, e in runs:
            if s <= cx <= e:
                tl_samples.append(s)
                tr_samples.append(e)
                break
    if tl_samples and tr_samples:
        torso_l_px = int(np.median(tl_samples))
        torso_r_px = int(np.median(tr_samples))

    # Hem detection inside the torso horizontal band
    hem_band_l = max(0, torso_l_px - int(w * 0.05))
    hem_band_r = min(w, torso_r_px + int(w * 0.05))
    torso_ys = np.nonzero(mask[:, hem_band_l:hem_band_r])[0]
    hem_y_px = int(np.percentile(torso_ys, 99.2)) if torso_ys.size > 0 else y_bot
    hem_check_y = max(y_top, hem_y_px - int(0.04 * gh))
    hem_runs = _opaque_runs(mask[hem_check_y], min_width=20)
    hem_l_px, hem_r_px = torso_l_px, torso_r_px
    for s, e in hem_runs:
        if s <= cx <= e:
            hem_l_px, hem_r_px = s, e
            break

    # Shoulder left/right: use body projected shoulders clamped cleanly inside silhouette, or silhouette contour
    sh_y_px = int(y_top + 0.12 * gh)
    if meta and meta.get("body_shoulder_l_uv") and meta.get("body_shoulder_r_uv"):
        b_sl = meta["body_shoulder_l_uv"]
        b_sr = meta["body_shoulder_r_uv"]
        sh_y_px = int(round(np.clip(0.5 * (b_sl[1] + b_sr[1]) * h, y_top + 0.05 * gh, armpit_y_px - 0.08 * gh)))
        sh_l_px = int(round(np.clip(b_sl[0] * w, torso_l_px - 0.09 * w, torso_l_px + 0.03 * w)))
        sh_r_px = int(round(np.clip(b_sr[0] * w, torso_r_px - 0.03 * w, torso_r_px + 0.09 * w)))
    else:
        # Flat-lay shoulder corner sits roughly 0.08..0.14 down from top_v, slightly outside torso width
        sh_l_px = max(int(xs.min()), torso_l_px - int(0.02 * w))
        sh_r_px = min(int(xs.max()), torso_r_px + int(0.02 * w))
        sh_y_px = int(y_top + 0.09 * gh)
        # Snap sh_y_px up if top edge at shoulder X is higher
        col_l = np.nonzero(mask[:, max(0, sh_l_px)])[0]
        col_r = np.nonzero(mask[:, min(w - 1, sh_r_px)])[0]
        if col_l.size and col_r.size:
            sh_y_px = int(round(0.5 * (col_l.min() + col_r.min()))) + int(0.015 * gh)

    # Ensure strictly monotonic ordering: top_v <= sh_y < armpit_y < hem_y
    sh_y_px = max(y_top + 4, min(sh_y_px, armpit_y_px - 12))
    # Clamp collarDip inside shoulder span & keep realistic offset
    collar_v = float(np.clip(collar_v, (y_top / h), (armpit_y_px / h) - 0.03))
    sh_l_u = _r4(sh_l_px / w)
    sh_r_u = _r4(sh_r_px / w)
    cx_u = _r4(np.clip(cx_norm, sh_l_u + 0.08, sh_r_u - 0.08))
    sh_v = _r4(sh_y_px / h)
    pit_v = _r4(armpit_y_px / h)
    hem_v = _r4(hem_y_px / h)

    # Sleeve section extractor using strictly non-torso opaque pixels belonging to each arm
    def extract_sleeve_sections(side: int) -> tuple[list[float], list[float] | None, list[float] | None]:
        # side = -1 (left), +1 (right)
        sx0 = sh_l_px if side < 0 else sh_r_px
        sy0 = sh_y_px
        # Build a strict mask excluding the entire tapered torso polygon (+ safety margin)
        # so flared hems never leak into biceps/elbows/cuffs.
        ys_grid = np.arange(h, dtype=np.float64)
        denom = max(1.0, float(hem_y_px - armpit_y_px))
        t_torso = np.clip((ys_grid - armpit_y_px) / denom, 0.0, 1.0)
        if side < 0:
            edge_x = torso_l_px * (1.0 - t_torso) + hem_l_px * t_torso - 6.0
            # Above armpit, cut strictly outside shoulder line slope
            edge_x[ys_grid < armpit_y_px] = np.minimum(
                edge_x[ys_grid < armpit_y_px],
                sx0 - 4.0,
            )
            max_arm_y = y_bot if is_long else min(y_bot, int(armpit_y_px + 0.14 * gh))
            cand = np.zeros_like(mask)
            ys_c, xs_c = np.nonzero(mask[: max_arm_y + 1, :])
            keep = xs_c < edge_x[ys_c]
            cand[ys_c[keep], xs_c[keep]] = 1
        else:
            edge_x = torso_r_px * (1.0 - t_torso) + hem_r_px * t_torso + 6.0
            edge_x[ys_grid < armpit_y_px] = np.maximum(
                edge_x[ys_grid < armpit_y_px],
                sx0 + 4.0,
            )
            max_arm_y = y_bot if is_long else min(y_bot, int(armpit_y_px + 0.14 * gh))
            cand = np.zeros_like(mask)
            ys_c, xs_c = np.nonzero(mask[: max_arm_y + 1, :])
            keep = xs_c > edge_x[ys_c]
            cand[ys_c[keep], xs_c[keep]] = 1

        # Keep only the upper connected component closest to the shoulder origin (drops stray hem slivers)
        import cv2
        num_cc, labels_cc, stats_cc, _ = cv2.connectedComponentsWithStats(cand, connectivity=8)
        best_cc = -1
        best_score = -1.0
        for cid in range(1, num_cc):
            area = float(stats_cc[cid, cv2.CC_STAT_AREA])
            if area < 40:
                continue
            top_c = float(stats_cc[cid, cv2.CC_STAT_TOP])
            # Prefer big component starting near shoulder height
            score = area * (1.0 if top_c <= armpit_y_px + 0.08 * gh else 0.1)
            if score > best_score:
                best_score = score
                best_cc = cid

        if best_cc > 0:
            arm_ys, arm_xs = np.nonzero(labels_cc == best_cc)
        else:
            arm_ys, arm_xs = np.nonzero(cand)

        if arm_xs.size < 40:
            # Safe symmetric fallback for super-tight short sleeves (e.g., v-neck / longline)
            sign = side
            tip_x = sx0 + sign * int((0.20 if is_long else 0.08) * w)
            tip_y = sy0 + int((0.42 if is_long else 0.17) * gh)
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

        # Find distal tip = median of furthest 6% of sleeve pixels from shoulder origin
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

        def slice_at(frac: float, band: float = 0.055) -> list[float]:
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
            p_out = float(np.percentile(p_vals, 98.0))
            p_in = float(np.percentile(p_vals, 2.0))
            c_along = float(np.median(along[sel]))
            out_pt = np.array([sx0, sy0]) + u_dir * c_along + n_dir * p_out
            in_pt = np.array([sx0, sy0]) + u_dir * c_along + n_dir * p_in
            return [_r4(out_pt[0] / w), _r4(out_pt[1] / h), _r4(in_pt[0] / w), _r4(in_pt[1] / h)]

        cuff = slice_at(0.95 if is_long else 0.90, band=0.06)
        if not is_long:
            return cuff, None, None
        bicep = slice_at(0.32, band=0.06)
        elbow = slice_at(0.58, band=0.06)
        return cuff, bicep, elbow

    cuff_l, bic_l, elb_l = extract_sleeve_sections(-1)
    cuff_r, bic_r, elb_r = extract_sleeve_sections(1)

    style = TOP_STYLE_PARAMS[pid]
    pattern: dict[str, Any] = {
        "topV": top_v,
        "hem": [_r4(hem_l_px / w), _r4(hem_r_px / w), hem_v],
        "cuffs": [cuff_l, cuff_r],
        "openNeck": True,
        "useShaderNeckCutout": False,
        "pitDepth": style["pitDepth"],
        "chestHalf": style["chestHalf"],
        "hemDrop": style["hemDrop"],
        "shoulderRise": style["shoulderRise"],
        "drape": style["drape"],
    }
    if is_long and bic_l and bic_r and elb_l and elb_r:
        pattern["biceps"] = [bic_l, bic_r]
        pattern["elbows"] = [elb_l, elb_r]

    entry: dict[str, Any] = {
        "collarDip": [cx_u, _r4(collar_v)],
        "shoulderLeft": [sh_l_u, sh_v],
        "shoulderRight": [sh_r_u, sh_v],
        "torsoLeftX": _r4(torso_l_px / w),
        "torsoRightX": _r4(torso_r_px / w),
        "armpitY": pit_v,
        "pattern": pattern,
    }
    if is_long:
        entry["longSleeve"] = True
    return entry


def _calibrate_pants(mask: "Any", pid: str) -> dict[str, Any]:
    import numpy as np

    h, w = mask.shape
    ys, _ = np.nonzero(mask)
    y_top = int(ys.min())
    y_bot = int(ys.max())
    gh = max(1, y_bot - y_top)

    def leg_span(frac: float, fallback_l: float, fallback_r: float) -> tuple[float, float]:
        y = min(h - 1, int(y_top + frac * gh))
        runs = _opaque_runs(mask[y], min_width=max(8, int(w * 0.015)))
        if len(runs) >= 2:
            # Sort left-to-right, pick the two widest runs
            top2 = sorted(sorted(runs, key=lambda r: r[1] - r[0], reverse=True)[:2], key=lambda r: r[0])
            return ((top2[0][0] + top2[0][1]) * 0.5) / w, ((top2[1][0] + top2[1][1]) * 0.5) / w
        return fallback_l, fallback_r

    waist_y = min(h - 1, int(y_top + 0.05 * gh))
    waist_runs = _opaque_runs(mask[waist_y], min_width=max(20, int(w * 0.06)))
    if waist_runs:
        main = max(waist_runs, key=lambda r: r[1] - r[0])
        wl, wr = main[0] / w, main[1] / w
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


def _draw_audit_sheet(tops: dict[str, Any], pants: dict[str, Any]) -> None:
    import numpy as np
    from PIL import Image, ImageDraw

    # Merge the 4 legacy hand-calibrated items so the contact sheet shows ALL 24 AR sources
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
    ar_set = set(BLENDER_AR_CUTOUT_IDS)
    cols, rows = 6, 4
    tile = 320
    header_h = 26
    sheet = Image.new("RGB", (cols * tile, rows * (tile + header_h)), (24, 30, 42))
    sd = ImageDraw.Draw(sheet)

    for idx, pid in enumerate(ordered_ids):
        r, c = divmod(idx, cols)
        x0, y0 = c * tile, r * (tile + header_h)
        src_dir = AR_CUTOUTS_DIR if pid in ar_set else PHOTOS_DIR
        img_path = src_dir / f"{pid}.webp"
        # Checkerboard dark-light backdrop so white garments & transparent cutouts read clearly
        bg = Image.new("RGB", (tile, tile), (44, 52, 66))
        if img_path.is_file():
            with Image.open(img_path) as im:
                # Stretch to square tile matching Three.js 0..1 UV mapping
                rgba = im.convert("RGBA").resize((tile, tile), Image.Resampling.LANCZOS)
                comp = Image.alpha_composite(bg.convert("RGBA"), rgba).convert("RGB")
        else:
            comp = bg

        d = ImageDraw.Draw(comp)
        def pt(u: float, v: float) -> tuple[float, float]:
            return (u * tile, v * tile)

        def dot(u: float, v: float, color: tuple[int, int, int], rad: int = 4) -> None:
            px, py = pt(u, v)
            d.ellipse((px - rad, py - rad, px + rad, py + rad), fill=color, outline=(0, 0, 0))

        if pid in all_tops:
            t = all_tops[pid]
            p = t["pattern"]
            # Top V dashed guide line
            if "topV" in p:
                tv = p["topV"] * tile
                d.line([(0, tv), (tile, tv)], fill=(255, 255, 0), width=1)
            # Torso seam lines & armpit line
            pit = t["armpitY"]
            tl, tr = t["torsoLeftX"], t["torsoRightX"]
            hl, hr, hv = p["hem"]
            d.line([pt(tl, pit), pt(hl, hv)], fill=(0, 220, 255), width=2)
            d.line([pt(tr, pit), pt(hr, hv)], fill=(0, 220, 255), width=2)
            d.line([pt(tl, pit), pt(tr, pit)], fill=(0, 220, 255), width=2)
            d.line([pt(hl, hv), pt(hr, hv)], fill=(0, 220, 255), width=2)
            # Shoulders & Collar
            sl, sr, cd = t["shoulderLeft"], t["shoulderRight"], t["collarDip"]
            d.line([pt(sl[0], sl[1]), pt(sr[0], sr[1])], fill=(255, 165, 0), width=2)
            dot(sl[0], sl[1], (255, 140, 0), 5)
            dot(sr[0], sr[1], (255, 140, 0), 5)
            dot(cd[0], cd[1], (255, 50, 80), 5)
            # Biceps, Elbows, Cuffs
            for key, col in (("biceps", (180, 120, 255)), ("elbows", (255, 100, 255)), ("cuffs", (60, 255, 120))):
                if key in p:
                    for seg in p[key]:
                        d.line([pt(seg[0], seg[1]), pt(seg[2], seg[3])], fill=col, width=3)
                        dot(seg[0], seg[1], col, 3)
                        dot(seg[2], seg[3], col, 3)
        elif pid in all_pants:
            pt_data = all_pants[pid]
            cx = pt_data["center"]
            ws = pt_data["waistSpan"]
            d.line([pt(cx - ws * 0.5, 0.08), pt(cx + ws * 0.5, 0.08)], fill=(255, 165, 0), width=3)
            dot(cx, 0.08, (255, 50, 80), 5)
            dot(pt_data["sourceKneeL"], 0.55, (0, 220, 255), 5)
            dot(pt_data["sourceKneeR"], 0.55, (0, 220, 255), 5)
            dot(pt_data["sourceAnkleL"], 0.90, (60, 255, 120), 5)
            dot(pt_data["sourceAnkleR"], 0.90, (60, 255, 120), 5)

        sheet.paste(comp, (x0, y0 + header_h))
        src_tag = "BLD" if pid in ar_set else ("LEG" if pid in LEGACY_REAL_IDS else "FLT")
        short_name = pid.replace("studio-", "")
        label = f"[{src_tag}] {short_name}"
        badge_col = (56, 189, 248) if src_tag == "BLD" else ((52, 211, 153) if src_tag == "LEG" else (251, 191, 36))
        sd.text((x0 + 6, y0 + 6), label, fill=badge_col)

    AUDIT_SHEET_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(AUDIT_SHEET_PATH, format="PNG")
    print(f"[OK] Saved 24-product anchor audit sheet -> {AUDIT_SHEET_PATH}")


def run_calibrate() -> int:
    import numpy as np
    from PIL import Image

    AR_CUTOUTS_DIR.mkdir(parents=True, exist_ok=True)
    meta_all: dict[str, Any] = {}
    if META_JSON.is_file():
        meta_all = json.loads(META_JSON.read_text(encoding="utf-8"))

    # 1. Convert rendered PNGs -> canonical RGBA WebPs in ar-cutouts/
    tops: dict[str, Any] = {}
    pants: dict[str, Any] = {}
    ar_cutout_ids: list[str] = []

    for pid in BLENDER_AR_CUTOUT_IDS:
        png = SCRATCH_DIR / f"{pid}.png"
        webp = AR_CUTOUTS_DIR / f"{pid}.webp"
        if not png.is_file():
            print(f"[WARN] Missing rendered PNG for {pid}: {png}")
            continue
        with Image.open(png) as im:
            rgba = im.convert("RGBA")
            rgba.save(webp, format="WEBP", quality=92, method=5)
            alpha = np.array(rgba)[:, :, 3]
        mask = _clean_alpha_mask(alpha)
        if pid.startswith("studio-pants-"):
            pants[pid] = _calibrate_pants(mask, pid)
        else:
            tops[pid] = _calibrate_top(mask, pid, meta_all.get(pid))
        ar_cutout_ids.append(pid)
        print(f"[OK] Calibrated Blender AR cutout: {pid}")

    # 2. Auto-calibrate the 4 clean real flat-lay photos in photos/ (NEVER modify those files!)
    for pid in CLEAN_FLATLAY_IDS:
        webp = PHOTOS_DIR / f"{pid}.webp"
        if not webp.is_file():
            print(f"[WARN] Missing flat-lay photo: {webp}")
            continue
        with Image.open(webp) as im:
            rgba = im.convert("RGBA")
            alpha = np.array(rgba)[:, :, 3]
        mask = _clean_alpha_mask(alpha)
        if pid.startswith("studio-pants-"):
            pants[pid] = _calibrate_pants(mask, pid)
        else:
            tops[pid] = _calibrate_top(mask, pid, None)
        print(f"[OK] Calibrated clean flat-lay photo: {pid}")

    out_payload = {
        "arCutoutIds": ar_cutout_ids,
        "tops": tops,
        "pants": pants,
    }
    OUT_ANCHORS_JSON.write_text(json.dumps(out_payload, indent=2), encoding="utf-8")
    print(f"[OK] Wrote {OUT_ANCHORS_JSON} (tops={len(tops)}, pants={len(pants)}, arCutouts={len(ar_cutout_ids)})")

    _draw_audit_sheet(tops, pants)
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Build canonical AR Mirror cutouts & calibrated UV anchors")
    parser.add_argument("--mode", choices=("render", "calibrate"), required=True)
    parser.add_argument("--products", nargs="*", default=[], help="Optional subset for render mode")
    parser.add_argument("--size", default="M")
    parser.add_argument("--resolution", type=int, default=1024)
    args = parser.parse_args(argv)

    if args.mode == "render":
        targets = list(args.products) if args.products else list(BLENDER_AR_CUTOUT_IDS)
        return run_blender_render(targets, size=args.size, resolution=args.resolution)
    return run_calibrate()


if __name__ == "__main__":
    raw_argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    raise SystemExit(main(raw_argv))
