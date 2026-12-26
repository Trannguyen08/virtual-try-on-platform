"""External 3D garment normalization, rigid-zone protection, and MPFB rig adapter.

All internal geometric computations use metres (m) in the native MPFB Blender
frame (Z-up during fitting, exported to Y-up glTF by blender_body.py).
Commercial garment size is NEVER an input to visual geometry adaptation.
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any, Sequence


ADAPTER_VERSION = "external-rig-adapter-v1"
SUPPORTED_EXTENSIONS = {".glb", ".gltf", ".obj"}
MAX_VERTICES = 60000


def detect_unit_scale(span_z: float) -> float:
    """Infer scale factor to convert raw external mesh units to metres."""
    if not math.isfinite(span_z) or span_z <= 1e-6:
        raise ValueError("EXTERNAL_MESH_INVALID: garment vertical span must be finite and positive")
    if span_z > 500.0:
        return 0.001  # millimetres -> metres
    if span_z > 4.0:
        return 0.01   # centimetres -> metres
    return 1.0


def compute_alignment_transform(
    garment_bounds: tuple[tuple[float, float, float], tuple[float, float, float]],
    body_bounds: tuple[tuple[float, float, float], tuple[float, float, float]],
    category: str,
    *,
    offset_m: Sequence[float] = (0.0, 0.0, 0.0),
    scale_override: float | None = None,
) -> dict[str, Any]:
    """Compute uniform scale + translation aligning external garment to MPFB body frame.

    Returns dict with `scale`, `translation` (dx, dy, dz) in metres, and `unit_scale`.
    """
    (gx0, gy0, gz0), (gx1, gy1, gz1) = garment_bounds
    (bx0, by0, bz0), (bx1, by1, bz1) = body_bounds
    g_span_z = gz1 - gz0
    b_span_z = bz1 - bz0
    if not (math.isfinite(g_span_z) and g_span_z > 1e-6 and math.isfinite(b_span_z) and b_span_z > 0.5):
        raise ValueError("EXTERNAL_ALIGNMENT_INVALID: invalid garment or body vertical bounds")

    unit_scale = detect_unit_scale(g_span_z)
    g_height_m = g_span_z * unit_scale

    # Target anatomical vertical span ratios relative to full body height (Z-up).
    if category == "pants":
        target_bottom_ratio, target_top_ratio = 0.04, 0.60
    elif category == "dress":
        target_bottom_ratio, target_top_ratio = 0.28, 0.84
    elif category == "jacket":
        target_bottom_ratio, target_top_ratio = 0.44, 0.85
    else:  # t_shirt, shirt
        target_bottom_ratio, target_top_ratio = 0.46, 0.84

    target_span_m = b_span_z * (target_top_ratio - target_bottom_ratio)
    if scale_override is not None:
        if not math.isfinite(scale_override) or scale_override <= 0:
            raise ValueError("EXTERNAL_ALIGNMENT_INVALID: scale_override must be positive")
        scale = unit_scale * float(scale_override)
    else:
        raw_fit_scale = target_span_m / g_height_m
        # Keep uniform scale bounded so authored proportions never collapse or explode.
        scale = unit_scale * max(0.65, min(1.55, raw_fit_scale))

    gcx = 0.5 * (gx0 + gx1) * scale
    gcy = 0.5 * (gy0 + gy1) * scale
    g_top = gz1 * scale

    bcx = 0.5 * (bx0 + bx1)
    bcy = 0.5 * (by0 + by1)
    target_top_z = bz0 + b_span_z * target_top_ratio

    ox, oy, oz = (float(offset_m[i]) if i < len(offset_m) else 0.0 for i in range(3))
    if not all(math.isfinite(v) and abs(v) <= 2.0 for v in (ox, oy, oz)):
        raise ValueError("EXTERNAL_ALIGNMENT_INVALID: offset_m out of range")

    return {
        "unit_scale": unit_scale,
        "scale": scale,
        "translation": (bcx - gcx + ox, bcy - gcy + oy, target_top_z - g_top + oz),
    }


def _smoothstep(value: float) -> float:
    t = max(0.0, min(1.0, value))
    return t * t * (3.0 - 2.0 * t)


def detect_rigid_detail_weights(
    coords: Sequence[tuple[float, float, float]],
    category: str,
) -> list[float]:
    """Return per-vertex protection factor in [0, 1] for structured tailoring zones.

    Protects collars, front plackets/zippers, cuffs, and waistbands from excessive
    vertex displacement during localized collision resolution.
    """
    if not coords:
        return []
    xs = [p[0] for p in coords]
    ys = [p[1] for p in coords]
    zs = [p[2] for p in coords]
    z_min, z_max = min(zs), max(zs)
    span_z = max(1e-6, z_max - z_min)
    x_center = 0.5 * (min(xs) + max(xs))
    y_front = min(ys)
    span_y = max(1e-6, max(ys) - y_front)
    half_x = max(1e-6, 0.5 * (max(xs) - min(xs)))

    weights: list[float] = []
    for x, y, z in coords:
        h = (z - z_min) / span_z
        dx = abs(x - x_center)
        front_weight = 1.0 - _smoothstep((y - y_front) / (span_y * 0.45))

        if category == "pants":
            waistband = _smoothstep((h - 0.88) / 0.10)
            cuff = 1.0 - _smoothstep(h / 0.06)
            fly = front_weight * (1.0 - _smoothstep(dx / 0.045)) * _smoothstep((h - 0.68) / 0.12)
            w = max(waistband * 0.90, cuff * 0.65, fly * 0.75)
        else:
            collar = _smoothstep((h - 0.84) / 0.12) * (1.0 - _smoothstep((dx - 0.10) / 0.08))
            placket = (
                front_weight
                * (1.0 - _smoothstep((dx - 0.025) / 0.035))
                * _smoothstep((h - 0.08) / 0.10)
                if category in {"shirt", "jacket"}
                else 0.0
            )
            cuff = _smoothstep((dx / half_x - 0.86) / 0.12) if category in {"shirt", "jacket"} else 0.0
            hem = 1.0 - _smoothstep(h / 0.05)
            w = max(collar * 0.95, placket * 0.80, cuff * 0.70, hem * 0.45)

        weights.append(max(0.0, min(1.0, w)))
    return weights


def validate_skin_weight_rows(rows: Sequence[dict[int, float]]) -> None:
    """Validate that transferred skin weights are finite, non-negative, and normalized."""
    if not rows:
        raise ValueError("EXTERNAL_SKIN_INVALID: empty skin weight table")
    for idx, row in enumerate(rows):
        if not row:
            raise ValueError(f"EXTERNAL_SKIN_INVALID: vertex {idx} has no skin weights")
        total = 0.0
        for bone_idx, weight in row.items():
            if not isinstance(bone_idx, int) or bone_idx < 0:
                raise ValueError(f"EXTERNAL_SKIN_INVALID: invalid bone index {bone_idx}")
            if not math.isfinite(weight) or weight < 0.0:
                raise ValueError(f"EXTERNAL_SKIN_INVALID: non-finite or negative weight on vertex {idx}")
            total += weight
        if not math.isfinite(total) or abs(total - 1.0) > 1e-3:
            raise ValueError(f"EXTERNAL_SKIN_INVALID: vertex {idx} weights sum to {total}, expected 1.0")


def inspect_external_mesh(mesh_obj: Any) -> dict[str, Any]:
    """Inspect a Blender MESH object and return topology/UV/bounds diagnostics."""
    import bmesh
    from mathutils import Vector

    verts = mesh_obj.data.vertices
    if not verts:
        raise ValueError("EXTERNAL_MESH_INVALID: empty garment mesh")
    if len(verts) > MAX_VERTICES:
        raise ValueError(f"EXTERNAL_MESH_INVALID: vertex count {len(verts)} exceeds limit {MAX_VERTICES}")

    world_coords = [mesh_obj.matrix_world @ v.co for v in verts]
    if any(not (math.isfinite(p.x) and math.isfinite(p.y) and math.isfinite(p.z)) for p in world_coords):
        raise ValueError("EXTERNAL_MESH_INVALID: non-finite vertex coordinates")

    xs = [p.x for p in world_coords]
    ys = [p.y for p in world_coords]
    zs = [p.z for p in world_coords]

    bm = bmesh.new()
    try:
        bm.from_mesh(mesh_obj.data)
        non_manifold = sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        boundary_edges = sum(1 for e in bm.edges if e.is_boundary)
        degenerate_faces = sum(1 for f in bm.faces if f.calc_area() < 1e-10)
    finally:
        bm.free()

    return {
        "name": mesh_obj.name,
        "vertices": len(verts),
        "polygons": len(mesh_obj.data.polygons),
        "uv_layers": [uv.name for uv in mesh_obj.data.uv_layers],
        "materials": [m.name for m in mesh_obj.data.materials if m is not None],
        "bounds_m": {
            "min": [round(min(xs), 4), round(min(ys), 4), round(min(zs), 4)],
            "max": [round(max(xs), 4), round(max(ys), 4), round(max(zs), 4)],
            "size": [round(max(xs) - min(xs), 4), round(max(ys) - min(ys), 4), round(max(zs) - min(zs), 4)],
        },
        "non_manifold_edges": non_manifold,
        "boundary_edges": boundary_edges,
        "degenerate_faces": degenerate_faces,
        "inferred_unit_scale": detect_unit_scale(max(zs) - min(zs)),
    }


def transfer_mpfb_skin_weights(
    mesh_obj: Any,
    human: Any,
    *,
    k_neighbors: int = 4,
    smooth_iterations: int = 3,
    smooth_factor: float = 0.35,
) -> dict[str, Any]:
    """Transfer bone weights from the unmasked morphed MPFB human onto an external mesh."""
    import bpy
    from mathutils.kdtree import KDTree

    armature = human.find_armature()
    if armature is None:
        raise ValueError("EXTERNAL_SKIN_INVALID: MPFB human is missing native armature")

    bone_names = set(armature.data.bones.keys())
    mesh_obj.vertex_groups.clear()
    groups = {name: mesh_obj.vertex_groups.new(name=name) for name in sorted(bone_names)}

    masks = [(m, m.show_viewport) for m in human.modifiers if m.type == "MASK"]
    for mod, _ in masks:
        mod.show_viewport = False
    bpy.context.view_layer.update()

    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    raw = evaluated.to_mesh()
    try:
        kd = KDTree(len(raw.vertices))
        body_weight_rows: list[dict[int, float]] = []
        for v in raw.vertices:
            world_pt = human.matrix_world @ v.co
            kd.insert(world_pt, v.index)
            row: dict[int, float] = {}
            for g in human.data.vertices[v.index].groups:
                gname = human.vertex_groups[g.group].name
                if gname in groups and g.weight > 1e-5:
                    row[groups[gname].index] = float(g.weight)
            body_weight_rows.append(row)
        kd.balance()
    finally:
        evaluated.to_mesh_clear()
        for mod, visible in masks:
            mod.show_viewport = visible
        bpy.context.view_layer.update()

    n_verts = len(mesh_obj.data.vertices)
    rows: list[dict[int, float]] = []
    for v in mesh_obj.data.vertices:
        world_pt = mesh_obj.matrix_world @ v.co
        samples = kd.find_n(world_pt, k_neighbors)
        blended: dict[int, float] = {}
        for _, idx, dist in samples:
            src_row = body_weight_rows[idx]
            if not src_row:
                continue
            inv_d = 1.0 / (max(1e-4, dist) ** 2)
            for bone_idx, w in src_row.items():
                blended[bone_idx] = blended.get(bone_idx, 0.0) + w * inv_d
        if not blended:
            _, idx, _ = kd.find(world_pt)
            blended = dict(body_weight_rows[idx])
        total = sum(blended.values())
        if total <= 0:
            raise ValueError(f"EXTERNAL_SKIN_INVALID: failed to resolve bone weights for vertex {v.index}")
        rows.append({k: val / total for k, val in blended.items()})

    # Laplacian weight smoothing across mesh topology to eliminate shoulder/armpit creases.
    adjacency: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in mesh_obj.data.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)

    for _ in range(smooth_iterations):
        next_rows: list[dict[int, float]] = []
        for idx, row in enumerate(rows):
            neighbors = adjacency[idx]
            if not neighbors:
                next_rows.append(row)
                continue
            acc: dict[int, float] = {k: v * (1.0 - smooth_factor) for k, v in row.items()}
            share = smooth_factor / len(neighbors)
            for nb in neighbors:
                for k, v in rows[nb].items():
                    acc[k] = acc.get(k, 0.0) + v * share
            # Keep top-4 bone influences per vertex (glTF JOINTS_0 / WEIGHTS_0 limit).
            top4 = sorted(acc.items(), key=lambda item: item[1], reverse=True)[:4]
            total = sum(v for _, v in top4)
            next_rows.append({k: v / total for k, v in top4} if total > 0 else row)
        rows = next_rows

    validate_skin_weight_rows(rows)
    for v_idx, row in enumerate(rows):
        for group_idx, w in row.items():
            mesh_obj.vertex_groups[group_idx].add([v_idx], w, "REPLACE")

    # Attach clean Armature modifier bound to MPFB human's rig.
    for mod in list(mesh_obj.modifiers):
        if mod.type == "ARMATURE":
            mesh_obj.modifiers.remove(mod)
    arm_mod = mesh_obj.modifiers.new(name="MPFB_Armature", type="ARMATURE")
    arm_mod.object = armature
    mesh_obj.parent = human
    mesh_obj.matrix_parent_inverse = human.matrix_world.inverted()
    bpy.context.view_layer.update()

    return {
        "vertices_weighted": n_verts,
        "bones_available": len(bone_names),
        "smooth_iterations": smooth_iterations,
    }


def adapt_external_garment(
    human: Any,
    asset_paths: Sequence[Path],
    entry: dict[str, Any],
    parameters: dict[str, Any],
) -> tuple[list[Any], dict[str, Any]]:
    """Import, normalize, rig-bind, and collision-adjust external GLB/OBJ garments."""
    import bpy
    from mathutils import Matrix, Vector
    from garment.mpfb.collection_geometry import correct_collection_collision

    category = parameters["category"]
    body_verts = [human.matrix_world @ v.co for v in human.data.vertices]
    if not body_verts:
        raise ValueError("EXTERNAL_ALIGNMENT_INVALID: empty human mesh")
    body_bounds = (
        (min(p.x for p in body_verts), min(p.y for p in body_verts), min(p.z for p in body_verts)),
        (max(p.x for p in body_verts), max(p.y for p in body_verts), max(p.z for p in body_verts)),
    )

    adapted_meshes: list[Any] = []
    file_reports: list[dict[str, Any]] = []
    offset_m = entry.get("offset_m", (0.0, 0.0, 0.0))
    yaw_deg = float(entry.get("yaw_degrees", 0.0))
    scale_override = entry.get("scale_override")

    for path in asset_paths:
        path = Path(path)
        ext = path.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            raise ValueError(f"EXTERNAL_ASSET_UNSUPPORTED: {path.name}")

        before = set(bpy.context.scene.objects)
        if ext in {".glb", ".gltf"}:
            bpy.ops.import_scene.gltf(filepath=str(path))
        else:
            bpy.ops.wm.obj_import(filepath=str(path))
        bpy.context.view_layer.update()

        imported = set(bpy.context.scene.objects) - before
        meshes = [obj for obj in imported if obj.type == "MESH" and len(obj.data.vertices) > 0]
        if not meshes:
            raise ValueError(f"EXTERNAL_MESH_INVALID: {path.name} contains no mesh geometry")

        # Remove foreign armatures, empties, lights, and cameras before binding to MPFB rig.
        for obj in list(imported):
            if obj.type != "MESH":
                bpy.data.objects.remove(obj, do_unlink=True)

        # Bake world transforms into vertices so combined bounds are exact.
        all_pts: list[Vector] = []
        for obj in meshes:
            world = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = Matrix.Identity(4)
            obj.data.transform(world)
            obj.data.update()
            all_pts.extend(v.co.copy() for v in obj.data.vertices)

        garment_bounds = (
            (min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)),
            (max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)),
        )
        alignment = compute_alignment_transform(
            garment_bounds,
            body_bounds,
            category,
            offset_m=offset_m,
            scale_override=scale_override,
        )
        s = alignment["scale"]
        tx, ty, tz = alignment["translation"]
        rot = Matrix.Rotation(math.radians(yaw_deg), 4, "Z")
        align_matrix = Matrix.Translation((tx, ty, tz)) @ rot @ Matrix.Scale(s, 4)

        for obj in meshes:
            obj.data.transform(align_matrix)
            obj.data.update()
            coords = [(v.co.x, v.co.y, v.co.z) for v in obj.data.vertices]
            rigid_weights = detect_rigid_detail_weights(coords, category)
            before_collision = [v.co.copy() for v in obj.data.vertices]

            skin_report = transfer_mpfb_skin_weights(obj, human)
            collision_report = correct_collection_collision(
                obj,
                human,
                upper_torso=category != "pants",
                localized=True,
                visual_limit_m=0.018,
                forearm_limit_m=0.034 if category in {"jacket", "shirt"} else None,
            )

            # Blend back rigid tailoring zones (collars/plackets/cuffs) to preserve authored form.
            if len(before_collision) == len(obj.data.vertices) and len(rigid_weights) == len(obj.data.vertices):
                for v, orig, rw in zip(obj.data.vertices, before_collision, rigid_weights):
                    if rw > 0.15:
                        keep = 0.65 * rw
                        v.co = v.co.lerp(orig, keep)
                obj.data.update()

            inspection = inspect_external_mesh(obj)
            obj["vto_garment_source"] = ADAPTER_VERSION
            adapted_meshes.append(obj)
            file_reports.append({
                "file": path.name,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "alignment": alignment,
                "inspection": inspection,
                "skin": skin_report,
                "collision": collision_report,
            })

    return adapted_meshes, {
        "version": ADAPTER_VERSION,
        "garment_id": entry.get("id"),
        "method": "external_rig_adapter",
        "material_mode": "preserved_source_pbr",
        "cloth_simulation": False,
        "files": file_reports,
    }


def _cli_inspect(asset_path: str) -> int:
    """Blender headless CLI helper: inspect a raw external GLB/OBJ before integration."""
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = Path(asset_path).resolve()
    ext = path.suffix.lower()
    if ext in {".glb", ".gltf"}:
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=str(path))
    else:
        raise ValueError(f"Unsupported extension: {ext}")

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    report = {
        "file": str(path),
        "mesh_count": len(meshes),
        "armatures": [obj.name for obj in bpy.context.scene.objects if obj.type == "ARMATURE"],
        "meshes": [inspect_external_mesh(m) for m in meshes],
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    if not argv:
        print("Usage: blender --background --python garment/external/rig_adapter.py -- <path_to_glb_or_obj>")
        raise SystemExit(2)
    raise SystemExit(_cli_inspect(argv[0]))
