"""Build a realistic, naturally contoured and rigged T-shirt model with 3D Ribbed Collar (Mốc 3 + Realism).

Key improvements:
1. Anatomical 11-deg shoulder slope on upper shoulder/sleeves only (keeps torso upright).
2. Snugger higher neckline that covers inner undershirt collars cleanly.
3. Extruded 3D Ribbed Crew-Neck Collar rim with dedicated material slot (`AR_TShirt_Collar`).
4. 7-Bone Skeletal Rig (`spine`, `chest`, `neck`, `shoulder.L/R`, `upper_arm.L/R`).
5. Exported as frontend/public/models/shirt_rigged.glb.
"""

import math
from pathlib import Path
import bpy
import bmesh

REPO_ROOT = Path(__file__).resolve().parents[1]
OBJ_SRC = REPO_ROOT / "data/external/mpfb/shirts01/clothes/elvs_crude_t-shirt_male/crude_male_shirt.obj"
OUTPUT_GLB = REPO_ROOT / "frontend/public/models/shirt_rigged.glb"
OUTPUT_JSON = REPO_ROOT / "frontend/public/models/shirt_rigged.json"


def build_rigged_shirt():
    print("[AR Rigged Build] Resetting Blender scene...")
    bpy.ops.wm.read_factory_settings(use_empty=True)

    if hasattr(bpy.ops.wm, "obj_import"):
        bpy.ops.wm.obj_import(filepath=str(OBJ_SRC))
    elif hasattr(bpy.ops.import_scene, "obj"):
        bpy.ops.import_scene.obj(filepath=str(OBJ_SRC))
    else:
        raise RuntimeError("No OBJ importer found in Blender")

    shirt_obj = next((obj for obj in bpy.context.scene.objects if obj.type == 'MESH'), None)
    if not shirt_obj:
        raise RuntimeError("Failed to import shirt mesh object")

    bpy.context.view_layer.objects.active = shirt_obj
    shirt_obj.select_set(True)
    shirt_obj.name = "Shirt_Mesh"

    # MakeHuman OBJ uses Y-up; rotate 90 deg around X so Blender treats Z as up.
    shirt_obj.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mesh = shirt_obj.data
    verts = [v.co for v in mesh.vertices]

    max_z = max(v.z for v in verts)
    min_z = min(v.z for v in verts)
    height_span = max_z - min_z

    shoulder_z_min = max_z - 0.22 * height_span
    shoulder_z_max = max_z - 0.05 * height_span
    shoulder_verts = [v for v in verts if shoulder_z_min <= v.z <= shoulder_z_max]

    left_shoulders = [v.x for v in shoulder_verts if 0.8 < v.x < 2.5]
    right_shoulders = [v.x for v in shoulder_verts if -2.5 < v.x < -0.8]
    if left_shoulders and right_shoulders:
        shoulder_width = (max(left_shoulders) - min(right_shoulders)) * 0.55
    else:
        shoulder_width = 4.4

    scale_factor = 1.0 / shoulder_width
    mid_chest_z = max_z - 0.16 * height_span
    mid_depth_y = sum(v.y for v in verts) / len(verts)

    slope_rad = math.radians(11.0)
    tan_slope = math.tan(slope_rad)

    for v in mesh.vertices:
        nx = v.co.x * scale_factor
        ny = (v.co.y - mid_depth_y) * scale_factor
        nz = (v.co.z - mid_chest_z) * scale_factor

        abs_x = abs(nx)

        # Gentle anatomical shoulder & sleeve drop only in upper region
        if abs_x > 0.17:
            upper_weight = max(0.0, min(1.0, (nz + 0.25) / 0.35))
            drop = (abs_x - 0.17) * tan_slope * upper_weight
            if abs_x > 0.46:
                drop += (abs_x - 0.46) * 0.28 * upper_weight
            nz -= drop

        # Subtle forward chest curve
        if nz > -0.10 and ny < 0.0:
            ny -= 0.012

        # Snug crew-neck collar contour: slightly higher at front collarbone to hide undershirt
        if abs_x < 0.18 and nz > 0.06:
            if ny < 0.0:
                nz += 0.012
            else:
                nz += 0.018

        v.co.x = nx
        v.co.y = ny
        v.co.z = nz

    mesh.update()

    # Materials setup: slot 0 = body, slot 1 = ribbed crew-neck collar
    mat_body = bpy.data.materials.new(name="AR_TShirt_Body")
    mat_body.use_nodes = True
    bsdf_body = mat_body.node_tree.nodes.get("Principled BSDF")
    if bsdf_body:
        bsdf_body.inputs["Base Color"].default_value = (0.12, 0.16, 0.23, 1.0)
        if "Roughness" in bsdf_body.inputs:
            bsdf_body.inputs["Roughness"].default_value = 0.88

    mat_collar = bpy.data.materials.new(name="AR_TShirt_Collar")
    mat_collar.use_nodes = True
    bsdf_collar = mat_collar.node_tree.nodes.get("Principled BSDF")
    if bsdf_collar:
        bsdf_collar.inputs["Base Color"].default_value = (0.09, 0.13, 0.20, 1.0)
        if "Roughness" in bsdf_collar.inputs:
            bsdf_collar.inputs["Roughness"].default_value = 0.92

    shirt_obj.data.materials.clear()
    shirt_obj.data.materials.append(mat_body)
    shirt_obj.data.materials.append(mat_collar)

    # Extrude 3D Crew-Neck Ribbed Collar Rim using bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    collar_edges = [
        e for e in bm.edges
        if e.is_boundary
        and abs((e.verts[0].co.x + e.verts[1].co.x) * 0.5) < 0.20
        and ((e.verts[0].co.z + e.verts[1].co.z) * 0.5) > 0.03
    ]

    if collar_edges:
        # First outward thickness extrusion for ribbed rim
        ret1 = bmesh.ops.extrude_edge_only(bm, edges=collar_edges)
        geom1 = ret1["geom"]
        verts1 = [ele for ele in geom1 if isinstance(ele, bmesh.types.BMVert)]
        faces1 = [ele for ele in geom1 if isinstance(ele, bmesh.types.BMFace)]
        edges1 = [ele for ele in geom1 if isinstance(ele, bmesh.types.BMEdge) and len(ele.link_faces) == 1]

        neck_center_y = -0.02
        for v in verts1:
            dx = v.co.x
            dy = v.co.y - neck_center_y
            rad = max(0.01, math.hypot(dx, dy))
            # Step upward and slightly inward + outward thickness for prominent crew-neck collar
            v.co.x -= (dx / rad) * 0.012
            v.co.y -= (dy / rad) * 0.012
            v.co.z += 0.022

        for f in faces1:
            f.material_index = 1

        # Second bevel-like fold inward to give ribbed collar real 3D rounded thickness
        if edges1:
            ret2 = bmesh.ops.extrude_edge_only(bm, edges=edges1)
            geom2 = ret2["geom"]
            verts2 = [ele for ele in geom2 if isinstance(ele, bmesh.types.BMVert)]
            faces2 = [ele for ele in geom2 if isinstance(ele, bmesh.types.BMFace)]
            for v in verts2:
                dx = v.co.x
                dy = v.co.y - neck_center_y
                rad = max(0.01, math.hypot(dx, dy))
                v.co.x -= (dx / rad) * 0.014
                v.co.y -= (dy / rad) * 0.014
                v.co.z -= 0.008
            for f in faces2:
                f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    for poly in mesh.polygons:
        poly.use_smooth = True

    # Build 7-Bone Skeletal Armature
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    armature_obj = bpy.context.active_object
    armature_obj.name = "Shirt_Armature"
    arm = armature_obj.data
    arm.name = "Shirt_Rig"

    for b in arm.edit_bones:
        arm.edit_bones.remove(b)

    b_spine = arm.edit_bones.new("spine")
    b_spine.head = (0.0, 0.0, -0.45)
    b_spine.tail = (0.0, 0.0, -0.15)

    b_chest = arm.edit_bones.new("chest")
    b_chest.head = (0.0, 0.0, -0.15)
    b_chest.tail = (0.0, 0.0, 0.10)
    b_chest.parent = b_spine

    b_neck = arm.edit_bones.new("neck")
    b_neck.head = (0.0, 0.0, 0.10)
    b_neck.tail = (0.0, -0.02, 0.22)
    b_neck.parent = b_chest

    b_sh_l = arm.edit_bones.new("shoulder.L")
    b_sh_l.head = (0.05, 0.0, 0.08)
    b_sh_l.tail = (0.35, -0.01, -0.02)
    b_sh_l.parent = b_chest

    b_arm_l = arm.edit_bones.new("upper_arm.L")
    b_arm_l.head = (0.35, -0.01, -0.02)
    b_arm_l.tail = (0.55, -0.03, -0.28)
    b_arm_l.parent = b_sh_l

    b_sh_r = arm.edit_bones.new("shoulder.R")
    b_sh_r.head = (-0.05, 0.0, 0.08)
    b_sh_r.tail = (-0.35, -0.01, -0.02)
    b_sh_r.parent = b_chest

    b_arm_r = arm.edit_bones.new("upper_arm.R")
    b_arm_r.head = (-0.35, -0.01, -0.02)
    b_arm_r.tail = (-0.55, -0.03, -0.28)
    b_arm_r.parent = b_sh_r

    bpy.ops.object.mode_set(mode='OBJECT')

    bone_names = ["spine", "chest", "neck", "shoulder.L", "upper_arm.L", "shoulder.R", "upper_arm.R"]
    vgroups = {name: shirt_obj.vertex_groups.new(name=name) for name in bone_names}

    for v in mesh.vertices:
        x, z = v.co.x, v.co.z
        if x > 0.36:
            arm_w = min(1.0, (x - 0.36) / 0.16)
            vgroups["upper_arm.L"].add([v.index], arm_w, 'REPLACE')
            vgroups["shoulder.L"].add([v.index], 1.0 - arm_w, 'REPLACE')
        elif x > 0.12 and z > -0.15:
            sh_w = (x - 0.12) / 0.24
            vgroups["shoulder.L"].add([v.index], sh_w, 'REPLACE')
            vgroups["chest"].add([v.index], 1.0 - sh_w, 'REPLACE')
        elif x < -0.36:
            arm_w = min(1.0, (-x - 0.36) / 0.16)
            vgroups["upper_arm.R"].add([v.index], arm_w, 'REPLACE')
            vgroups["shoulder.R"].add([v.index], 1.0 - arm_w, 'REPLACE')
        elif x < -0.12 and z > -0.15:
            sh_w = (-x - 0.12) / 0.24
            vgroups["shoulder.R"].add([v.index], sh_w, 'REPLACE')
            vgroups["chest"].add([v.index], 1.0 - sh_w, 'REPLACE')
        elif abs(x) <= 0.18 and z > 0.08:
            n_w = min(1.0, (z - 0.08) / 0.12)
            vgroups["neck"].add([v.index], n_w, 'REPLACE')
            vgroups["chest"].add([v.index], 1.0 - n_w, 'REPLACE')
        elif z < -0.15:
            sp_w = min(1.0, (-z - 0.15) / 0.25)
            vgroups["spine"].add([v.index], sp_w, 'REPLACE')
            vgroups["chest"].add([v.index], 1.0 - sp_w, 'REPLACE')
        else:
            vgroups["chest"].add([v.index], 1.0, 'REPLACE')

    arm_mod = shirt_obj.modifiers.new(name="ArmatureDeform", type='ARMATURE')
    arm_mod.object = armature_obj
    arm_mod.use_vertex_groups = True

    subsurf = shirt_obj.modifiers.new(name="SmoothCloth", type='SUBSURF')
    subsurf.levels = 1
    subsurf.render_levels = 1

    shirt_obj.parent = armature_obj

    bpy.ops.object.select_all(action='DESELECT')
    armature_obj.select_set(True)
    shirt_obj.select_set(True)
    bpy.context.view_layer.objects.active = armature_obj

    OUTPUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_GLB),
        export_format='GLB',
        use_selection=True,
        export_apply=False,
        export_skins=True,
        export_yup=True,
    )
    print(f"[AR Rigged Build] Successfully exported rigged shirt with collar to: {OUTPUT_GLB}")

    json_meta = """{
  "id": "rigged-cotton-tee",
  "name": "Áo Thun AR Cổ Bo Khung Xương (Mốc 3+)",
  "bones": [
    "spine",
    "chest",
    "neck",
    "shoulder.L",
    "upper_arm.L",
    "shoulder.R",
    "upper_arm.R"
  ],
  "has_ribbed_collar": true,
  "has_skinning": true,
  "real_specs_cm": {
    "shoulder_cm": 44.0,
    "chest_cm": 98.0,
    "length_cm": 68.0,
    "sleeve_cm": 20.0
  }
}
"""
    OUTPUT_JSON.write_text(json_meta, encoding="utf-8")


if __name__ == "__main__":
    build_rigged_shirt()
