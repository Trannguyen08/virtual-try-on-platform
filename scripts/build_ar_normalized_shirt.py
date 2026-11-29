"""Build a clean, normalized T-shirt model for AR Virtual Try-On.


Per Mốc 0 specifications:
1. Origin placed at mid-chest (between shoulders).
2. Shoulder width scaled to exactly 1.0 unit.
3. Up axis = Y-up (Three.js standard, glTF exporter handles Z-to-Y conversion).
4. PBR fabric material with soft shading and no missing textures.
5. Exported to frontend/public/models/shirt.glb.
"""

import os
import sys
from pathlib import Path

# Run inside Blender headless: blender -b -P scripts/build_ar_normalized_shirt.py
import bpy

REPO_ROOT = Path(__file__).resolve().parents[1]
OBJ_SRC = REPO_ROOT / "data/external/mpfb/shirts01/clothes/elvs_crude_t-shirt_male/crude_male_shirt.obj"
OUTPUT_GLB = REPO_ROOT / "frontend/public/models/shirt.glb"
OUTPUT_JSON = REPO_ROOT / "frontend/public/models/shirt.json"

def build_normalized_shirt():
    # 1. Reset scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    
    # 2. Import OBJ
    if hasattr(bpy.ops.wm, "obj_import"):
        bpy.ops.wm.obj_import(filepath=str(OBJ_SRC))
    elif hasattr(bpy.ops.import_scene, "obj"):
        bpy.ops.import_scene.obj(filepath=str(OBJ_SRC))
    else:
        raise RuntimeError("No OBJ importer found in Blender")
        
    shirt_obj = None
    for obj in bpy.context.scene.objects:
        if obj.type == 'MESH':
            shirt_obj = obj
            break
            
    if not shirt_obj:
        raise RuntimeError("Failed to import shirt mesh object")
        
    bpy.context.view_layer.objects.active = shirt_obj
    shirt_obj.select_set(True)
    
    # 3. Analyze vertices to find shoulder seam positions
    # In MakeHuman crude_male_shirt:
    # X is left-right, Y is vertical (height), Z is depth.
    mesh = shirt_obj.data
    verts = [v.co for v in mesh.vertices]
    
    max_y = max(v.y for v in verts)
    min_y = min(v.y for v in verts)
    height_span = max_y - min_y
    
    # Shoulder level is near the top 15% of the shirt height
    shoulder_y_min = max_y - 0.22 * height_span
    shoulder_y_max = max_y - 0.05 * height_span
    
    shoulder_verts = [v for v in verts if shoulder_y_min <= v.y <= shoulder_y_max]
    
    # The shoulder seam width is approximately around the neck-to-arm transition
    # Exclude the outer sleeve tips (which extend further in X)
    left_shoulders = [v.x for v in shoulder_verts if v.x > 0.8 and v.x < 2.5]
    right_shoulders = [v.x for v in shoulder_verts if v.x < -0.8 and v.x > -2.5]
    
    if left_shoulders and right_shoulders:
        shoulder_width = (max(left_shoulders) - min(right_shoulders)) * 0.55
    else:
        shoulder_width = 4.4  # fallback MakeHuman shoulder width in dm (~44cm)
        
    print(f"[AR Build] Raw shoulder width estimated at: {shoulder_width:.4f}")
    
    # Target: Shoulder width = 1.0 unit
    scale_factor = 1.0 / shoulder_width
    
    # Mid-chest center anchor:
    # X = 0 (symmetric)
    # Y = mid-chest (slightly below collar, ~0.15 below max_y)
    # Z = mid-depth
    mid_chest_y = max_y - 0.16 * height_span
    mid_depth_z = sum(v.z for v in verts) / len(verts)
    
    # Transform vertices directly to place origin at mid-chest
    for v in mesh.vertices:
        # Translate so mid-chest is at (0, 0, 0)
        v.co.x = (v.co.x - 0.0) * scale_factor
        v.co.y = (v.co.y - mid_chest_y) * scale_factor
        v.co.z = (v.co.z - mid_depth_z) * scale_factor
        
    mesh.update()
    
    # In Blender: Z is up, Y is depth. But Three.js uses Y-up.
    # MakeHuman OBJ has Y as height, Z as depth!
    # Let's rotate -90 deg on X if needed so Blender treats Z as up,
    # then glTF exporter will convert to Three.js Y-up correctly!
    # Check MakeHuman: in OBJ, Y is UP.
    # To make Blender treat Y-up as Z-up: Rotate 90 deg around X.
    shirt_obj.rotation_euler = (1.5707963, 0, 0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    
    # 4. Smooth shading
    for poly in mesh.polygons:
        poly.use_smooth = True
        
    # 5. Add a Subdivision Surface modifier for ultra smooth cloth rendering
    subsurf = shirt_obj.modifiers.new(name="SmoothCloth", type='SUBSURF')
    subsurf.levels = 1
    subsurf.render_levels = 1
    
    # 6. Apply realistic fabric material (Cyber Obsidian / Navy Cotton)
    mat = bpy.data.materials.new(name="AR_TShirt_Fabric")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        # Base color: Premium Midnight Navy Cotton (#1e293b / RGB 0.12, 0.16, 0.23)
        bsdf.inputs["Base Color"].default_value = (0.12, 0.16, 0.23, 1.0)
        # Roughness: High for matte cotton
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = 0.88
        # Sheen for cloth velvet micro-fiber
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = 0.4
        elif "Sheen" in bsdf.inputs:
            bsdf.inputs["Sheen"].default_value = 0.4
            
    shirt_obj.data.materials.clear()
    shirt_obj.data.materials.append(mat)
    
    # 7. Export GLB
    OUTPUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_GLB),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True
    )
    print(f"[AR Build] Successfully exported normalized shirt to: {OUTPUT_GLB}")
    
    # 8. Write shirt.json metadata
    json_content = """{
  "id": "basic-cotton-tee",
  "name": "Áo Thun Cotton Compact AR",
  "category": "tshirt",
  "normalized_shoulder_width": 1.0,
  "real_specs_cm": {
    "shoulder_cm": 44.0,
    "chest_cm": 98.0,
    "length_cm": 68.0,
    "sleeve_cm": 20.0
  },
  "sizes": {
    "S": { "shoulder_cm": 42.0, "chest_cm": 94.0, "length_cm": 66.0 },
    "M": { "shoulder_cm": 44.0, "chest_cm": 98.0, "length_cm": 68.0 },
    "L": { "shoulder_cm": 46.0, "chest_cm": 104.0, "length_cm": 71.0 },
    "XL": { "shoulder_cm": 48.5, "chest_cm": 110.0, "length_cm": 74.0 }
  },
  "ar_anchor": {
    "mid_chest_offset_y": -0.05,
    "scale_multiplier": 1.08,
    "depth_offset_z": -0.02
  }
}
"""
    OUTPUT_JSON.write_text(json_content, encoding="utf-8")
    print(f"[AR Build] Successfully wrote shirt metadata to: {OUTPUT_JSON}")

if __name__ == "__main__":
    build_normalized_shirt()
