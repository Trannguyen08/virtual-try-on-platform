import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

out_dir = r"D:\Năm 4 - Kỳ 1\Project\virtual-tryon\virtual-try-on-platform\frontend\public\models"
os.makedirs(out_dir, exist_ok=True)

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, color, roughness=0.4, metalness=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs['Base Color'].default_value = color
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metalness
    return mat

# ==============================================================================
# 1. PROCESS THE PHOTOREALISTIC SHOPIFY/KHRONOS SNEAKER INTO SNEAKER_PAIR.GLB
# ==============================================================================
reset_scene()
raw_shoe_path = r"D:\Năm 4 - Kỳ 1\Project\virtual-tryon\virtual-try-on-platform\data\temp\MaterialsVariantsShoe.glb"
bpy.ops.import_scene.gltf(filepath=raw_shoe_path)

shoe_mesh = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]

# 1. Apply parent scale (0.1489)
mesh_data = shoe_mesh.data
scale_factor = 0.1489
mesh_data.transform(Matrix.Scale(scale_factor, 4))

# 2. Rotate so Toe points to -Y in Blender (which maps to glTF +Z FORWARD when exported with export_yup=True)
# In raw mesh: Toe is at +X, Heel at -X, Inner big toe is at +Y.
# Rotating -90 deg around Z:
# (+X) -> (-Y): Toe points to -Y (glTF +Z Forward!)
# (+Y) -> (+X): Inner big toe points to +X (glTF +X Inner!)
mesh_data.transform(Matrix.Rotation(math.radians(-90.0), 4, 'Z'))

# 3. Center width (X) and length (Y), place sole bottom at Z = 0
verts = [v.co for v in mesh_data.vertices]
min_x, max_x = min(v.x for v in verts), max(v.x for v in verts)
min_y, max_y = min(v.y for v in verts), max(v.y for v in verts)
min_z, max_z = min(v.z for v in verts), max(v.z for v in verts)

center_x = (min_x + max_x) * 0.5
center_y = (min_y + max_y) * 0.5
mesh_data.transform(Matrix.Translation(Vector((-center_x, -center_y, -min_z))))

# 4. Widen in X (scale by 1.15) to ensure generous 13.0cm width (zero toe clipping)
mesh_data.transform(Matrix.Scale(1.15, 4, Vector((1, 0, 0))))

# Clean up parent empties
bpy.context.view_layer.objects.active = shoe_mesh
bpy.ops.object.parent_clear(type='CLEAR')
for o in [obj for obj in bpy.context.scene.objects if obj.type == 'EMPTY']:
    bpy.data.objects.remove(o)

shoe_mesh.location = (0, 0, 0)
shoe_mesh.rotation_euler = (0, 0, 0)
shoe_mesh.scale = (1, 1, 1)

# In Three.js:
# Right foot is at X < 0, inner side is +X (towards X=0).
# Since this mesh has big toe at +X, this is Sneaker_R!
shoe_mesh.name = "Sneaker_R"

# Create the LEFT SHOE:
left_mesh_data = mesh_data.copy()
left_mesh_data.name = "shoe_left"
left_mesh_data.transform(Matrix.Scale(-1.0, 4, Vector((1, 0, 0))))

# Flip face normals on mirrored mesh
bm_l = bmesh.new()
bm_l.from_mesh(left_mesh_data)
bmesh.ops.reverse_faces(bm_l, faces=bm_l.faces)
bm_l.to_mesh(left_mesh_data)
bm_l.free()
left_mesh_data.update()

shoe_l = bpy.data.objects.new("Sneaker_L", left_mesh_data)
bpy.context.collection.objects.link(shoe_l)

glb_sneaker_path = os.path.join(out_dir, "sneaker_pair.glb")
bpy.ops.export_scene.gltf(
    filepath=glb_sneaker_path,
    export_format='GLB',
    use_selection=False,
    export_yup=True
)
print("Photorealistic Sneaker pair exported successfully to:", glb_sneaker_path)

# ==============================================================================
# 2. BUILD HIGH-FASHION BASEBALL CAP (ANATOMICALLY FITTED TO MAKEHUMAN HEAD)
# ==============================================================================
reset_scene()

mat_fabric = make_mat("CapFabric", (0.12, 0.14, 0.17, 1.0), roughness=0.88, metalness=0.02)
mat_visor = make_mat("CapVisor", (0.08, 0.09, 0.11, 1.0), roughness=0.82, metalness=0.02)
mat_sweatband = make_mat("CapSweatband", (0.06, 0.07, 0.09, 1.0), roughness=0.95, metalness=0.01)
mat_badge = make_mat("CapEmblem", (0.18, 0.21, 0.26, 1.0), roughness=0.25, metalness=0.85)

# In Blender:
# +Z is UP (maps to glTF +Y)
# -Y is FORWARD (maps to glTF +Z)
# +X is RIGHT (maps to glTF +X)

# 1. Crown Dome (Hemisphere tailored to skull dimensions)
# Skull apex is at (0, 0, 0).
# Dome ceiling rests at Z = +0.006m (top of head).
# Dome opening extends down to Z = -0.102m (eyebrow and temple level).
# Center of sphere: (0, -0.005, -0.100), Radius: X=0.096, Y=0.114, Z=0.106
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1.0, location=(0, -0.005, -0.100))
dome = bpy.context.active_object
dome.name = "Cap_Dome"
dome.scale = (0.096, 0.114, 0.106)
bpy.ops.object.transform_apply(scale=True)

# Cut bottom vertices below Z = -0.098m to create natural cap opening
bpy.ops.object.mode_set(mode='EDIT')
bm = bmesh.from_edit_mesh(dome.data)
to_delete = [v for v in bm.verts if v.co.z < -0.098]
bmesh.ops.delete(bm, geom=to_delete, context='VERTS')
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.update_edit_mesh(dome.data)
bpy.ops.object.mode_set(mode='OBJECT')

solid = dome.modifiers.new(name="Solidify", type='SOLIDIFY')
solid.thickness = 0.0024
sub = dome.modifiers.new(name="Subsurf", type='SUBSURF')
sub.levels = 1
for poly in dome.data.polygons:
    poly.use_smooth = True
dome.data.materials.append(mat_fabric)

# 2. Arched 3D Visor at Front Brim (-Y in Blender -> +Z in glTF)
# Front brim is at Y = -0.110m, Z = -0.095m.
# Visor extends forward towards -Y by 0.088m (from -0.110 to -0.198m).
# Slopes downward into -Z by 0.026m (from -0.095 to -0.121m).
bpy.ops.mesh.primitive_grid_add(x_subdivisions=24, y_subdivisions=14, size=1.0, location=(0, 0, 0))
visor = bpy.context.active_object
visor.name = "Cap_Visor"

visor_w = 0.170
visor_l = 0.088
visor.scale = (visor_w, visor_l, 1.0)
bpy.ops.object.transform_apply(scale=True)

bpy.ops.object.mode_set(mode='EDIT')
bm_v = bmesh.from_edit_mesh(visor.data)
for v in bm_v.verts:
    nx = v.co.x / (visor_w * 0.5)
    # v.co.y goes from -visor_l/2 to +visor_l/2
    # In Blender: front is -Y!
    ny_norm = (-v.co.y) / (visor_l * 0.5)  # +1 at front tip, -1 at base
    
    # Arch curvature: sides drop downward
    arch = -0.020 * (nx * nx)
    v.co.z += arch
    
    # Front tip rounding (taper corners at -Y)
    if v.co.y < -visor_l * 0.2:
        factor = (-v.co.y - visor_l * 0.2) / (visor_l * 0.3)
        factor = min(1.0, factor)
        v.co.x *= (1.0 - 0.20 * factor * (nx * nx))

bmesh.update_edit_mesh(visor.data)
bpy.ops.object.mode_set(mode='OBJECT')

# Position visor at front brim and pitch down forward
visor.location = (0, -0.110 - visor_l * 0.5, -0.098)
visor.rotation_euler = (math.radians(-16.0), 0, 0)

solid_v = visor.modifiers.new(name="Solidify", type='SOLIDIFY')
solid_v.thickness = 0.0028
sub_v = visor.modifiers.new(name="Subsurf", type='SUBSURF')
sub_v.levels = 1
for poly in visor.data.polygons:
    poly.use_smooth = True
visor.data.materials.append(mat_visor)

# 3. Top Squatchee Button at apex
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.0075, location=(0, -0.005, 0.007))
btn = bpy.context.active_object
btn.name = "Cap_Button"
btn.scale = (1.0, 1.0, 0.35)
for poly in btn.data.polygons:
    poly.use_smooth = True
btn.data.materials.append(mat_fabric)

# 4. Front Minimalist Emblem Badge
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, -0.112, -0.052))
badge = bpy.context.active_object
badge.name = "Cap_Badge"
badge.scale = (0.036, 0.0025, 0.020)
badge.rotation_euler = (math.radians(-24.0), 0, 0)
for poly in badge.data.polygons:
    poly.use_smooth = True
badge.data.materials.append(mat_badge)

# 5. Sweatband Hem around the brim opening
bpy.ops.mesh.primitive_torus_add(major_radius=0.104, minor_radius=0.0025, major_segments=36, minor_segments=8, location=(0, -0.005, -0.097))
band = bpy.context.active_object
band.name = "Cap_Sweatband"
band.scale = (0.92, 1.08, 1.0)
for poly in band.data.polygons:
    poly.use_smooth = True
band.data.materials.append(mat_sweatband)

glb_cap_path = os.path.join(out_dir, "cap.glb")
bpy.ops.export_scene.gltf(
    filepath=glb_cap_path,
    export_format='GLB',
    use_selection=False,
    export_yup=True
)
print("High-fashion Cap GLB exported successfully to:", glb_cap_path)
