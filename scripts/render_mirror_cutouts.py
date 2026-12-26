"""Render transparent orthographic front cutouts for Studio garments using Blender + MPFB2.

Supports two modes automatically:
1. If a static GLB exists at `data/fashion_fit/assets/<product_id>/<size>.glb`, imports & renders it.
2. Otherwise, fits the live MPFB2 MHCLO garment onto a neutral reference body via
   `body.estimation.blender_body.mpfb_body` + `garment.mpfb.blender_fitting.fit_native_garments`,
   hides the body mesh, and renders an orthographic RGBA transparent front cutout.

Run via Blender headless:
    blender --background --python scripts/render_mirror_cutouts.py -- --all-missing
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

ASSETS_DIR = REPO / "data" / "fashion_fit" / "assets"
OUT_DIR = REPO / "frontend" / "public" / "images" / "fashion-fit" / "photos"

MISSING_FRONT_CUTOUTS = (
    "studio-shirt-oxford-long-sleeve",
    "studio-tshirt-raglan",
    "studio-shirt-slim-fit",
    "studio-shirt-cuban-collar",
    "studio-shirt-mandarin-collar",
)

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


def _configure_ortho_camera_and_render(garment_objs: list, out_png: Path, resolution: int = 1024) -> None:
    import bpy  # type: ignore
    from mathutils import Vector  # type: ignore

    # Remove previous helper lights/cameras if reusing a live scene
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
    ortho_scale = max(span_x, span_z) * 1.16

    cam_data = bpy.data.cameras.new("FrontCutoutCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("FrontCutoutCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (cx, min_y - 2.0, cz)
    cam_obj.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    bpy.context.scene.camera = cam_obj

    for name, loc, energy, size in (
        ("KeyLight", (cx + 1.2, min_y - 2.2, cz + 1.1), 115.0, 1.8),
        ("FillLight", (cx - 1.3, min_y - 2.0, cz + 0.6), 80.0, 2.2),
        ("RimLight", (cx, max_y + 1.8, cz + 1.3), 65.0, 2.0),
    ):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((cx, cy, cz)) - lobj.location
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    scene = bpy.context.scene
    engines = [item.identifier for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
    scene.render.film_transparent = True
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"

    out_png.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def _render_from_static_glb(glb_path: Path, out_png: Path, resolution: int = 1024) -> None:
    import bpy  # type: ignore

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))

    garment_objs = []
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        low = obj.name.lower()
        if any(tok in low for tok in ("human", "body", "base", "mannequin", "proxy", "rig")):
            obj.hide_render = True
            obj.hide_viewport = True
        else:
            garment_objs.append(obj)

    if not garment_objs:
        garment_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        for o in garment_objs:
            o.hide_render = False
            o.hide_viewport = False

    if not garment_objs:
        raise RuntimeError(f"No renderable meshes found in {glb_path}")
    _configure_ortho_camera_and_render(garment_objs, out_png, resolution=resolution)


def _render_via_live_mpfb(product_ids: list[str], size: str, resolution: int = 1024) -> int:
    import bpy  # type: ignore

    from body.estimation.blender_body import material, mpfb_body
    from garment.mpfb.blender_fitting import fit_native_garments
    from garment.mpfb.catalog import resolve_catalog_entry
    from garment.mpfb.collection_geometry import collection_product

    import json

    bpy.ops.wm.read_factory_settings(use_empty=True)
    skin = material("NeutralSkin", DEFAULT_NEUTRAL_BODY_PARAMS["skin_tone"])
    human, services = mpfb_body(DEFAULT_NEUTRAL_BODY_PARAMS, skin, preserve=True)
    human["vto_native_body"] = True
    bpy.context.scene["vto_native_version"] = 1
    bpy.context.scene["vto_body_parameters"] = json.dumps(DEFAULT_NEUTRAL_BODY_PARAMS, sort_keys=True)
    human.hide_render = True

    rendered = 0
    for pid in product_ids:
        entry = resolve_catalog_entry(pid)
        if entry is None:
            print(f"[SKIP] Product not in MPFB catalog: {pid}")
            continue
        prod = collection_product(pid) or {}
        colors = prod.get("colors") or []
        color_hex = colors[0]["hex"] if colors and isinstance(colors[0], dict) and colors[0].get("hex") else "#2563eb"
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

        png_out = OUT_DIR / f"{pid}.png"
        webp_out = OUT_DIR / f"{pid}.webp"
        try:
            _configure_ortho_camera_and_render(garment_objs, png_out, resolution=resolution)
            if _convert_png_to_webp(png_out, webp_out):
                png_out.unlink(missing_ok=True)
                print(f"[OK] Rendered via live MPFB2 -> {webp_out.relative_to(REPO)}")
            else:
                print(f"[OK] Rendered via live MPFB2 -> {png_out.relative_to(REPO)}")
            rendered += 1
        finally:
            for obj in created:
                if obj.name in bpy.data.objects:
                    bpy.data.objects.remove(obj, do_unlink=True)

    return rendered


def _convert_png_to_webp(png_path: Path, webp_path: Path) -> bool:
    try:
        from PIL import Image

        with Image.open(png_path) as im:
            im.convert("RGBA").save(webp_path, format="WEBP", quality=92, method=5)
        return True
    except Exception:
        return False


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Render transparent front AR cutouts from Studio garments")
    parser.add_argument("--products", nargs="*", default=[], help="Specific product IDs to render")
    parser.add_argument("--all-missing", action="store_true", help="Render the 5 Studio items missing front .webp cutouts")
    parser.add_argument("--size", default="M", help="Size to render (default: M)")
    parser.add_argument("--resolution", type=int, default=1024, help="Square output resolution")
    args = parser.parse_args(argv)

    targets = list(MISSING_FRONT_CUTOUTS) if args.all_missing or not args.products else list(args.products)
    rendered = 0
    mpfb_fallback: list[str] = []

    for pid in targets:
        glb = ASSETS_DIR / pid / f"{args.size}.glb"
        if glb.is_file():
            png_out = OUT_DIR / f"{pid}.png"
            webp_out = OUT_DIR / f"{pid}.webp"
            _render_from_static_glb(glb, png_out, resolution=args.resolution)
            if _convert_png_to_webp(png_out, webp_out):
                png_out.unlink(missing_ok=True)
                print(f"[OK] Rendered from GLB -> {webp_out.relative_to(REPO)}")
            else:
                print(f"[OK] Rendered from GLB -> {png_out.relative_to(REPO)}")
            rendered += 1
        else:
            mpfb_fallback.append(pid)

    if mpfb_fallback:
        rendered += _render_via_live_mpfb(mpfb_fallback, size=args.size, resolution=args.resolution)

    print(f"Done: rendered {rendered}/{len(targets)} front cutouts.")
    return 0


if __name__ == "__main__":
    cli_args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    raise SystemExit(main(cli_args))
