"""Expanded 24-garment Blender Quality Gate (design-fidelity-v5).

Checks:
  1. Geometry Validity Gate:
     - pen_verts == 0  (signed distance < -0.5 mm vs unmasked body skin)
     - spike_edges == 0 (edge > max(80 mm, 5 * median_edge))
     - max_edge_mm <= 65.0
  2. Mesh Hole Check:
     - small_holes == 0 (unexpected interior tear boundary loops of 3..12 verts
       away from main neck/waist/hem/cuff openings)
  3. Silhouette Differentiation Metrics:
     - Tops: torso_len_cm, chest_w_cm, waist_w_cm, w/c_ratio, sleeve_span_cm
     - Pants: outseam_cm, thigh_w_cm, ankle_w_cm, ankle/thigh ratio
     - Asserts fidelity invariants (v-neck length, oversized boxy vs slim-fit,
       bomber blouson puff vs waist rib, jogger tapered cuff vs thigh)
  4. Optional --multi-body: runs 5 key garments across 3 body morphs
     (slim 165cm/52kg, neutral 173cm/66kg, broad 182cm/88kg).

Usage:
  blender --background --python scripts/verify_24_garments_qa.py
  blender --background --python scripts/verify_24_garments_qa.py -- --multi-body
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

DEFAULT_NEUTRAL_BODY_PARAMS = {
    "gender": "male", "age": 26, "height_cm": 173.0, "weight_kg": 66.0, "skin_tone": "#d6a98a",
    "proportions": {
        "shoulder_width": 0.5, "chest": 0.5, "waist": 0.5, "hips": 0.5,
        "belly": 0.5, "leg_length": 0.5, "arm_length": 0.5, "buttocks": 0.5, "muscle_tone": 0.45,
    },
    "measurements_cm": {"chest_cm": 96.0, "waist_cm": 80.0, "hip_cm": 96.0, "shoulder_width_cm": 44.0, "inseam_cm": 80.0},
}

BODY_MORPHS = {
    "slim": {
        "gender": "male", "age": 22, "height_cm": 165.0, "weight_kg": 52.0, "skin_tone": "#d6a98a",
        "proportions": {
            "shoulder_width": 0.32, "chest": 0.32, "waist": 0.30, "hips": 0.35,
            "belly": 0.25, "leg_length": 0.48, "arm_length": 0.46, "buttocks": 0.35, "muscle_tone": 0.38,
        },
        "measurements_cm": {"chest_cm": 86.0, "waist_cm": 70.0, "hip_cm": 87.0, "shoulder_width_cm": 40.0, "inseam_cm": 76.0},
    },
    "neutral": DEFAULT_NEUTRAL_BODY_PARAMS,
    "broad": {
        "gender": "male", "age": 32, "height_cm": 182.0, "weight_kg": 88.0, "skin_tone": "#c99b7b",
        "proportions": {
            "shoulder_width": 0.72, "chest": 0.74, "waist": 0.68, "hips": 0.68,
            "belly": 0.62, "leg_length": 0.56, "arm_length": 0.56, "buttocks": 0.64, "muscle_tone": 0.60,
        },
        "measurements_cm": {"chest_cm": 108.0, "waist_cm": 94.0, "hip_cm": 106.0, "shoulder_width_cm": 49.0, "inseam_cm": 84.0},
    },
}


def _classify_region(co, is_pants: bool) -> str:
    if is_pants:
        if 0.65 < co.z < 0.90 and abs(co.x) < 0.14:
            return "crotch"
        if co.z >= 0.55:
            return "thigh"
        return "knee_ankle"
    if abs(co.x) > 0.30:
        return "sleeve"
    if co.z > 1.38 and abs(co.x) < 0.16:
        return "collar"
    if abs(co.x) > 0.16 and 1.15 < co.z < 1.38:
        return "armpit"
    if co.y < 0.0:
        return "chest"
    return "back"


def _analyze_garment(clothes, body_tree, is_pants: bool):
    import bpy
    import bmesh

    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = clothes.evaluated_get(depsgraph)
    mesh = eval_obj.to_mesh()
    try:
        world = clothes.matrix_world
        pts = [world @ v.co for v in mesh.vertices]
        edges = [(pts[e.vertices[0]] - pts[e.vertices[1]]).length for e in mesh.edges]
        median_edge = statistics.median(edges) if edges else 0.0
        spike_thresh = max(0.080, 5.0 * median_edge)
        spike_edges = sum(1 for length in edges if length > spike_thresh)
        max_edge_mm = (max(edges) * 1000.0) if edges else 0.0

        # Mesh Hole Check: count boundary loops strictly inside original main shell
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        b_adj = {}
        for e in bm.edges:
            if e.is_boundary:
                a, b = e.verts[0].index, e.verts[1].index
                b_adj.setdefault(a, set()).add(b)
                b_adj.setdefault(b, set()).add(a)
        seen = set()
        small_holes = 0
        for v_i in list(b_adj):
            if v_i in seen:
                continue
            loop = []
            st = [v_i]
            seen.add(v_i)
            while st:
                cur = st.pop()
                loop.append(cur)
                for nxt in b_adj.get(cur, ()):
                    if nxt not in seen:
                        seen.add(nxt)
                        st.append(nxt)
            if 3 <= len(loop) <= 12:
                # Ignore tiny intentional button/aglet/detail patches far from torso interior tears
                zs = [pts[k].z for k in loop]
                xs = [abs(pts[k].x) for k in loop]
                if (max(zs) - min(zs)) > 0.025 and max(xs) < 0.25 and min(zs) > 0.15:
                    small_holes += 1
        bm.free()

        pen_verts = 0
        max_pen_mm = 0.0
        regions = {}
        for v_pt in pts:
            nearest, normal, _, dist = body_tree.find_nearest(v_pt)
            if nearest is None or dist > 0.15:
                continue
            signed = (v_pt - nearest).dot(normal)
            if signed < -0.0005:
                pen_verts += 1
                pen_mm = -signed * 1000.0
                if pen_mm > max_pen_mm:
                    max_pen_mm = pen_mm
                region = _classify_region(v_pt, is_pants)
                regions[region] = regions.get(region, 0) + 1

        # Silhouette Metrics
        if is_pants:
            z_min = min(p.z for p in pts)
            z_max = max(p.z for p in pts)
            span = max(1e-6, z_max - z_min)
            thigh_pts = [p.x for p in pts if 0.58 <= (p.z - z_min) / span <= 0.72 and p.x > 0]
            ankle_pts = [p.x for p in pts if 0.02 <= (p.z - z_min) / span <= 0.10 and p.x > 0]
            thigh_w = (max(thigh_pts) - min(thigh_pts)) * 100.0 if thigh_pts else 0.0
            ankle_w = (max(ankle_pts) - min(ankle_pts)) * 100.0 if ankle_pts else 0.0
            sil = {
                "len_cm": round(span * 100.0, 1),
                "w1_cm": round(thigh_w, 1),
                "w2_cm": round(ankle_w, 1),
                "ratio": round(ankle_w / thigh_w, 2) if thigh_w > 0 else 0.0,
                "span_cm": round((max(p.x for p in pts) - min(p.x for p in pts)) * 100.0, 1),
            }
        else:
            center_pts = [p for p in pts if abs(p.x) < 0.13]
            z_min = min(p.z for p in center_pts) if center_pts else min(p.z for p in pts)
            z_max = max(p.z for p in center_pts) if center_pts else max(p.z for p in pts)
            span = max(1e-6, z_max - z_min)
            chest_pts = [p.x for p in pts if 0.58 <= (p.z - z_min) / span <= 0.76 and abs(p.x) < 0.28]
            waist_pts = [p.x for p in pts if 0.18 <= (p.z - z_min) / span <= 0.34 and abs(p.x) < 0.28]
            rib_pts = [p.x for p in pts if 0.00 <= (p.z - z_min) / span <= 0.08 and abs(p.x) < 0.28]
            chest_w = (max(chest_pts) - min(chest_pts)) * 100.0 if chest_pts else 0.0
            waist_w = (max(waist_pts) - min(waist_pts)) * 100.0 if waist_pts else 0.0
            rib_w = (max(rib_pts) - min(rib_pts)) * 100.0 if rib_pts else 0.0
            sil = {
                "len_cm": round(span * 100.0, 1),
                "w1_cm": round(chest_w, 1),
                "w2_cm": round(waist_w, 1),
                "rib_cm": round(rib_w, 1),
                "ratio": round(waist_w / chest_w, 2) if chest_w > 0 else 0.0,
                "span_cm": round((max(p.x for p in pts) - min(p.x for p in pts)) * 100.0, 1),
            }

        return {
            "verts": len(pts),
            "pen_verts": pen_verts,
            "max_pen_mm": round(max_pen_mm, 2),
            "spike_edges": spike_edges,
            "max_edge_mm": round(max_edge_mm, 2),
            "small_holes": small_holes,
            "regions": regions,
            "sil": sil,
        }
    finally:
        eval_obj.to_mesh_clear()


def _build_body_tree(human):
    import bpy
    from mathutils.bvhtree import BVHTree

    masks = [(m, m.show_viewport) for m in human.modifiers if m.type == "MASK"]
    for m, _ in masks:
        m.show_viewport = False
    bpy.context.view_layer.update()
    eval_h = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    body_mesh = eval_h.to_mesh()
    body_group = human.vertex_groups.get("body")
    if body_group is not None:
        gidx = body_group.index
        skin_verts = {
            v.index for v in human.data.vertices
            if any(g.group == gidx and g.weight > 0.5 for g in v.groups)
        }
        body_faces = [
            list(p.vertices) for p in body_mesh.polygons
            if all(i in skin_verts for i in p.vertices)
        ]
    else:
        body_faces = [list(p.vertices) for p in body_mesh.polygons]
    body_pts = [human.matrix_world @ v.co for v in body_mesh.vertices]
    tree = BVHTree.FromPolygons(body_pts, body_faces, epsilon=0.0)
    eval_h.to_mesh_clear()
    for m, vis in masks:
        m.show_viewport = vis
    bpy.context.view_layer.update()
    return tree


def _run_suite(products, body_params, label):
    import bpy
    from body.estimation.blender_body import material, mpfb_body
    from garment.mpfb.blender_fitting import fit_native_garments
    from garment.mpfb.catalog import resolve_catalog_entry

    bpy.ops.wm.read_factory_settings(use_empty=True)
    skin = material("NeutralSkin", body_params["skin_tone"])
    human, services = mpfb_body(body_params, skin, preserve=True)
    human["vto_native_body"] = True
    bpy.context.scene["vto_native_version"] = 1
    bpy.context.scene["vto_body_parameters"] = json.dumps(body_params, sort_keys=True)

    body_tree = _build_body_tree(human)
    base_objects = set(bpy.data.objects)
    initial_masks = {m.name for m in human.modifiers if m.type == "MASK"}

    print(f"\n=== [{label}] {body_params['height_cm']}cm / {body_params['weight_kg']}kg ===")
    print(f"{'PRODUCT ID':<38} {'VERTS':>6} {'PEN':>4} {'SPK':>3} {'MAXE':>6} {'HOL':>3} {'LEN':>5} {'W1/W2':>11} {'RAT':>5} {'SPAN':>5}  STATUS")
    print("-" * 112)
    by_id = {}
    failed = []
    for product in products:
        pid = product["product_id"]
        cat = product["category"]
        entry = resolve_catalog_entry(pid)
        colors = product.get("colors") or []
        color_hex = colors[0]["hex"] if colors and isinstance(colors[0], dict) and colors[0].get("hex") else "#2563eb"
        params = {
            "category": entry.get("category", cat), "product_id": pid, "garment_id": entry["id"],
            "size": "M", "template_size": "M", "color_hex": color_hex,
            "geometry_spec": {"collection_product": pid, "size": "M"},
        }
        try:
            fit_native_garments(human, services, entry, params)
            bpy.context.view_layer.update()
            clothes = [o for o in bpy.data.objects if o not in base_objects and o.type == "MESH"][0]
            stats = _analyze_garment(clothes, body_tree, is_pants=(cat == "pants"))
            ok = (stats["spike_edges"] == 0 and stats["max_edge_mm"] <= 65.0 and stats["pen_verts"] == 0 and stats["small_holes"] == 0)
            sil = stats["sil"]
            by_id[pid] = stats
            print(
                f"{pid:<38} {stats['verts']:>6} {stats['pen_verts']:>4} {stats['spike_edges']:>3} "
                f"{stats['max_edge_mm']:>5.1f}m {stats['small_holes']:>3} "
                f"{sil['len_cm']:>5.1f} {sil['w1_cm']:>4.1f}/{sil['w2_cm']:<4.1f}  {sil['ratio']:>4.2f} {sil['span_cm']:>5.1f}  "
                f"{'PASS' if ok else 'FAIL'}"
            )
            if not ok:
                failed.append((pid, stats))
        except Exception as exc:
            failed.append((pid, str(exc)))
            print(f"{pid:<38} ERROR: {exc}")
        finally:
            for obj in list(bpy.data.objects):
                if obj not in base_objects:
                    data = obj.data
                    bpy.data.objects.remove(obj, do_unlink=True)
                    if data and data.users == 0 and hasattr(bpy.data, "meshes") and data.name in bpy.data.meshes:
                        bpy.data.meshes.remove(data)
            for m in list(human.modifiers):
                if m.type == "MASK" and m.name not in initial_masks:
                    human.modifiers.remove(m)
            bpy.context.view_layer.update()

    # Silhouette Differentiation Assertions (when full 24 set runs)
    if label == "neutral" and len(by_id) >= 20:
        checks = [
            ("v-neck len >= 58cm", by_id["studio-tshirt-v-neck"]["sil"]["len_cm"] >= 58.0, by_id["studio-tshirt-v-neck"]["sil"]),
            ("oversized wider than slim-fit", by_id["studio-tshirt-oversized-drop-shoulder"]["sil"]["w2_cm"] > by_id["studio-tshirt-slim-fit"]["sil"]["w2_cm"] + 4.0, (by_id["studio-tshirt-oversized-drop-shoulder"]["sil"]["w2_cm"], by_id["studio-tshirt-slim-fit"]["sil"]["w2_cm"])),
            ("oversized longer sleeves than slim-fit", by_id["studio-tshirt-oversized-drop-shoulder"]["sil"]["span_cm"] > by_id["studio-tshirt-slim-fit"]["sil"]["span_cm"] + 6.0, (by_id["studio-tshirt-oversized-drop-shoulder"]["sil"]["span_cm"], by_id["studio-tshirt-slim-fit"]["sil"]["span_cm"])),
            ("bomber blouson wider than waist rib", by_id["studio-jacket-bomber"]["sil"]["w2_cm"] > by_id["studio-jacket-bomber"]["sil"]["rib_cm"] + 1.0, by_id["studio-jacket-bomber"]["sil"]),
            ("cardigan hip-length <= 70cm (not duster coat)", by_id["studio-jacket-cardigan"]["sil"]["len_cm"] <= 70.0, by_id["studio-jacket-cardigan"]["sil"]),
            ("denim trucker cropped <= 65cm", by_id["studio-jacket-denim"]["sil"]["len_cm"] <= 65.0, by_id["studio-jacket-denim"]["sil"]),
            ("blazer distinct geometry from denim", by_id["studio-jacket-blazer"]["verts"] != by_id["studio-jacket-denim"]["verts"], (by_id["studio-jacket-blazer"]["verts"], by_id["studio-jacket-denim"]["verts"])),
            ("jogger ankle narrower than thigh", by_id["studio-pants-jogger"]["sil"]["ratio"] < 0.78, by_id["studio-pants-jogger"]["sil"]),
            ("wide-leg wider ankle than skinny", by_id["studio-pants-wide-leg"]["sil"]["w2_cm"] > by_id["studio-pants-skinny"]["sil"]["w2_cm"] + 3.0, (by_id["studio-pants-wide-leg"]["sil"]["w2_cm"], by_id["studio-pants-skinny"]["sil"]["w2_cm"])),
        ]
        print("\n--- SILHOUETTE FIDELITY INVARIANTS ---")
        for name, ok, val in checks:
            print(f"  [{'PASS' if ok else 'FAIL'}] {name}: {val}")
            if not ok:
                failed.append((f"SIL:{name}", val))

    return failed


def main(argv: list[str]) -> int:
    collection_path = ROOT / "data/fashion_fit/collection.json"
    all_products = json.loads(collection_path.read_text(encoding="utf8"))["products"]
    only_ids = None
    if "--only" in argv:
        idx = argv.index("--only")
        only_ids = {s.strip() for s in argv[idx + 1].split(",") if s.strip()}

    if "--multi-body" in argv:
        key_ids = only_ids if only_ids else {
            "studio-tshirt-v-neck", "studio-tshirt-oversized-drop-shoulder",
            "studio-shirt-short-sleeve", "studio-jacket-bomber", "studio-pants-jogger",
        }
        subset = [p for p in all_products if p["product_id"] in key_ids]
        all_failed = []
        for morph_name, params in BODY_MORPHS.items():
            all_failed.extend(_run_suite(subset, params, f"morph-{morph_name}"))
        total = len(subset) * len(BODY_MORPHS)
        print("-" * 112)
        print(f"MULTI-BODY SUMMARY: {total - len(all_failed)}/{total} PASS, {len(all_failed)} FAIL")
        return 0 if not all_failed else 1

    products = [p for p in all_products if p["product_id"] in only_ids] if only_ids else all_products
    failed = _run_suite(products, DEFAULT_NEUTRAL_BODY_PARAMS, "neutral")
    print("-" * 112)
    print(f"SUMMARY: {len(products) - len([f for f in failed if not f[0].startswith('SIL:')])}/{len(products)} GEOM PASS, {len(failed)} TOTAL ISSUES")
    for pid, info in failed:
        print(f"  ISSUE: {pid} -> {info}")
    return 0 if not failed else 1


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    raise SystemExit(main(argv))
