"""MHCLO fitting against the native basemesh; no size/fit-score claims."""

import hashlib
import importlib
import json
import math
from pathlib import Path

from .catalog import asset_dependencies, asset_root, resolve_assets, validate_choice
from .product_geometry import deform_product


def apply_pants_silhouette(clothes, profile):
    """Apply a small, explicit demo cut variation to a fitted pants template."""
    if profile is None:
        return
    if profile not in {"straight", "tailored", "wide_leg", "barrel"}:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: unsupported pants silhouette")
    vertices = clothes.data.vertices
    if not vertices:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: empty pants mesh")
    z_values = [vertex.co.z for vertex in vertices]
    x_values = [vertex.co.x for vertex in vertices]
    z_min, z_max = min(z_values), max(z_values)
    z_span = z_max - z_min
    if not math.isfinite(z_span) or z_span <= 1e-6:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: pants mesh has no vertical span")
    x_center = (min(x_values) + max(x_values)) / 2

    for vertex in vertices:
        level = (vertex.co.z - z_min) / z_span
        if level >= 0.68:
            continue
        if profile == "barrel":
            fullness = max(0.0, 1.0 - abs(level - 0.32) / 0.27)
            factor = 1.0 + 0.20 * fullness
        elif profile == "wide_leg":
            fullness = min(1.0, max(0.0, (0.68 - level) / 0.16))
            factor = 1.0 + 0.22 * fullness
        elif profile == "tailored":
            fullness = min(1.0, max(0.0, (0.62 - level) / 0.20))
            factor = 1.0 - 0.10 * fullness
        else:
            fullness = min(1.0, max(0.0, (0.62 - level) / 0.18))
            factor = 1.0 + 0.06 * fullness
        vertex.co.x = x_center + (vertex.co.x - x_center) * factor


def apply_jacket_silhouette(clothes, profile):
    """Apply an explicit demo fit variation to the available sweater template."""
    if profile is None:
        return
    if profile not in {"jacket_slim", "jacket_relaxed", "blazer_long"}:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: unsupported jacket silhouette")
    vertices = clothes.data.vertices
    if not vertices:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: empty jacket mesh")
    z_values = [vertex.co.z for vertex in vertices]
    x_values = [vertex.co.x for vertex in vertices]
    z_min, z_max = min(z_values), max(z_values)
    z_span = z_max - z_min
    if not math.isfinite(z_span) or z_span <= 1e-6:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: jacket mesh has no vertical span")
    x_center = (min(x_values) + max(x_values)) / 2

    for vertex in vertices:
        level = (vertex.co.z - z_min) / z_span
        torso = min(1.0, max(0.0, min(level / 0.22, (0.96 - level) / 0.20)))
        if profile == "jacket_slim":
            factor = 1.0 - 0.08 * torso
        elif profile == "jacket_relaxed":
            factor = 1.0 + 0.10 * torso
        else:
            factor = 1.0 + 0.02 * torso
            hem_weight = min(1.0, max(0.0, (0.58 - level) / 0.38))
            vertex.co.z -= 0.08 * hem_weight
        vertex.co.x = x_center + (vertex.co.x - x_center) * factor


def validate_mapping(mapping, body_vertices, garment_vertices=None):
    """Reject incompatible indices instead of MPFB silently skipping vertices."""
    if not mapping.verts or any(index < 0 or index >= body_vertices
                                 for match in mapping.verts.values() for index in match["verts"]):
        raise ValueError("MHCLO_TOPOLOGY_MISMATCH: mapping references missing body vertices")
    for match in mapping.verts.values():
        if any(not math.isfinite(value) for value in (*match["weights"], *match["offsets"])):
            raise ValueError("MHCLO_TOPOLOGY_MISMATCH: non-finite fitting weights or offsets")
    for scaling in (mapping.x_scale, mapping.y_scale, mapping.z_scale):
        if scaling and (min(scaling[:2]) < 0 or max(scaling[:2]) >= body_vertices
                        or not math.isfinite(scaling[2]) or scaling[2] <= 0):
            raise ValueError("MHCLO_TOPOLOGY_MISMATCH: invalid body scale references")
    if garment_vertices is not None and len(mapping.verts) != garment_vertices:
        raise ValueError("MHCLO_TOPOLOGY_MISMATCH: mapping does not cover garment vertices")


def fit_native_garments(human, services, entry, parameters, *, rest_objects=None):
    import bpy
    from mathutils import Matrix

    template_category = parameters["category"]
    if parameters.get("product_id") == "fit-a0483b7bfbbddf387581fa93" and entry["id"] == "mh-polo-shirt":
        template_category = "shirt"
    template_size = parameters.get("template_size", parameters["size"])
    validate_choice(entry, template_category, template_size)
    paths = resolve_assets(entry)
    mhclo_type = importlib.import_module(
        services.__name__.rsplit(".", 1)[0] + ".entities.clothes.mhclo"
    ).Mhclo
    assets = []
    for path in paths:
        dependencies = asset_dependencies(path, asset_root())
        mapping = mhclo_type()
        mapping.load(str(path))
        count = len(human.data.vertices)
        validate_mapping(mapping, count)
        clothes = None
        try:
            clothes = services.HumanService.add_mhclo_asset(
                str(path), human, asset_type="Clothes", subdiv_levels=0,
                material_type="GAMEENGINE", set_up_rigging=True,
            )
        except Exception as exc:
            print(f"Warning: set_up_rigging=True failed ({exc}), falling back to False")
            clothes = services.HumanService.add_mhclo_asset(
                str(path), human, asset_type="Clothes", subdiv_levels=0,
                material_type="GAMEENGINE", set_up_rigging=False,
            )
        if clothes is None or clothes.type != "MESH" or not clothes.data.vertices:
            raise ValueError("MHCLO_FIT_INVALID: garment contains no mesh")
        if len(clothes.data.vertices) > 30000:
            raise ValueError("MHCLO_FIT_INVALID: garment exceeds 30000 vertices")
        # MHCLO returns coordinates in basemesh local space. Collision queries
        # must use the same morphed body transform as the eventual export.
        clothes.parent = human
        clothes.matrix_parent_inverse = Matrix.Identity(4)
        clothes.location = (0, 0, 0)
        clothes.rotation_euler = (0, 0, 0)
        clothes.scale = (1, 1, 1)
        bpy.context.view_layer.update()
        silhouette = entry.get("silhouette_profile")
        if entry.get("category") == "pants" and not parameters.get("geometry_spec"):
            apply_pants_silhouette(clothes, silhouette)
        elif entry.get("category") == "jacket" and not (parameters.get('geometry_spec') or {}).get('collection_product'):
            apply_jacket_silhouette(clothes, silhouette)
        mapped_vertex_count = len(clothes.data.vertices)
        validate_mapping(mapping, count, mapped_vertex_count)
        geometry = parameters.get('geometry_spec') or {}
        collision_report = None
        measurements = None
        fabric = None
        if geometry.get('collection_product'):
            from .collection_geometry import (
                collection_product, correct_collection_collision,
                size_collection_from_rest,
            )
            from .studio_templates import apply_visual_template, template_profile
            definition = collection_product(geometry['collection_product'])
            if definition is None:
                raise ValueError('Collection product is unavailable')
            profile = template_profile(definition, geometry['size'])
            # QA can still request the authored rest mesh. Runtime visualization
            # no longer transfers its chart deltas to the body-fitted shell.
            if rest_objects is not None:
                obj_path = next(file for file in dependencies if file.suffix.lower() == '.obj')
                probe = clothes.copy()
                probe.data = clothes.data.copy()
                try:
                    measurements, rest = size_collection_from_rest(
                        probe, obj_path, definition, geometry['size'], keep_rest=True,
                    )
                finally:
                    probe_data = probe.data
                    bpy.data.objects.remove(probe)
                    bpy.data.meshes.remove(probe_data)
                rest_objects.append(rest)
            apply_visual_template(clothes, profile)
            if profile['category'] == 'tshirt' and profile['design'] == 'longline':
                from .collection_geometry import _restore_worn_crew_shape
                _restore_worn_crew_shape(
                    clothes, human, definition, geometry['size'],
                )
            collision_report = correct_collection_collision(
                clothes, human, upper_torso=definition['category'] != 'pants',
                localized=True, visual_limit_m=.018,
                forearm_limit_m=(.034 if profile['category'] == 'jacket'
                                 or (profile['category'] == 'shirt' and profile['design']
                                     not in {'short-sleeve', 'cuban-collar'}) else None),
            )
            from .fabric_materials import apply_fabric_material

            fabric = apply_fabric_material(clothes, definition, dependencies)
            from .design_details import add_pants_details, add_upper_details
            if definition['category'] == 'pants':
                add_pants_details(clothes, profile['design'])
            else:
                add_upper_details(clothes, profile['design'], profile['category'])
        else:
            deform_product(clothes, parameters.get("geometry_spec"))
            if entry['id'] == 'mpfb-tshirt' and not parameters.get('product_id'):
                # User-created T-shirts use the same clean visual shell as the
                # collection. Keep their own projected image/texture intact.
                from .collection_geometry import (collection_product,
                                                  correct_collection_collision)
                from .studio_templates import apply_visual_template, template_profile
                definition = collection_product('studio-tshirt-regular-crew')
                profile = template_profile(definition, parameters['size'])
                apply_visual_template(clothes, profile)
                collision_report = correct_collection_collision(
                    clothes, human, upper_torso=True, localized=True,
                    visual_limit_m=.018,
                )
        clothes.data.update()
        validate_mapping(mapping, count, mapped_vertex_count)
        # Fitting uses basemesh LOCAL coordinates. Inherit the body's actual
        # height transform exactly once; never scale the garment by size again.
        clothes.parent = human
        clothes.matrix_parent_inverse = Matrix.Identity(4)
        clothes.location = (0, 0, 0)
        clothes.rotation_euler = (0, 0, 0)
        clothes.scale = (1, 1, 1)
        if any(not math.isfinite(value) for vertex in clothes.data.vertices for value in vertex.co):
            raise ValueError("MHCLO_FIT_INVALID: garment contains non-finite coordinates")
        for polygon in clothes.data.polygons:
            polygon.use_smooth = True
        clothes["vto_garment_source"] = "mhclo_body_refit"
        asset_report = {"path": path.relative_to(asset_root()).as_posix(),
                       "mhclo_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                       "files": [{"path": file.relative_to(asset_root()).as_posix(),
                                  "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}
                                 for file in dependencies],
                        "vertices": len(clothes.data.vertices)}
        if collision_report is not None:
            asset_report["collision_correction"] = collision_report
            asset_report["visualization_mode"] = "illustrative_template_v1"
            asset_report["visual_template"] = profile['category'] + '/' + profile['design']
        if measurements is not None:
            asset_report["rest_measurements"] = measurements
        if fabric is not None:
            asset_report["fabric_material"] = fabric
        assets.append(asset_report)
    bpy.context.view_layer.update()
    return {
        "version": 1,
        "garment_id": entry["id"], "mode": "body_refit",
        "method": "blender_mpfb_refit", "source": "module",
        "assets": assets, "asset_license": entry["license"], "asset_source": entry["source"],
        "requested_size": parameters["size"], "size_chart_verified": False,
        "template_size": template_size,
        "product_id": parameters.get("product_id"),
        "geometry_spec": parameters.get("geometry_spec"),
        "silhouette_profile": entry.get("silhouette_profile"),
        "approximation": bool(entry.get("approximation") or parameters.get("geometry_spec")),
        "cloth_simulation": False, "fit_score": None,
        "body_occlusion_masks": True,
        "material_mode": "collection_pbr" if (parameters.get('geometry_spec') or {}).get('collection_product') else "original_gameengine",
        "body_parameters": json.loads(bpy.context.scene["vto_body_parameters"]),
        "blender_version": bpy.app.version_string, "mpfb_services": services.__name__,
        "mpfb_version": bpy.context.scene.get("vto_mpfb_version"),
        "pipeline_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "catalog_entry_sha256": hashlib.sha256(json.dumps(entry, sort_keys=True).encode("utf-8")).hexdigest(),
        "export_frame": "metres,Y-up,+Z-forward",
    }
