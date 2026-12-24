import bpy
import math
import os
from mathutils import Vector, Matrix

out_dir = r"d:\Năm 4 - Kỳ 1\Project\virtual-tryon\virtual-try-on-platform\frontend\public\models"
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

raw_hat_path = r"d:\Năm 4 - Kỳ 1\Project\virtual-tryon\virtual-try-on-platform\data\temp\test_hat.glb"
if not os.path.exists(raw_hat_path):
    print("Warning: Source hat model not found at:", raw_hat_path)
else:
    bpy.ops.import_scene.gltf(filepath=raw_hat_path)

    # Lấy tất cả mesh trong scene
    hat_meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    print("Hat meshes imported:", [m.name for m in hat_meshes])

    # Scale theo tỷ lệ đầu MakeHuman nới rộng chu vi ôm trọn sọ và gáy sau
    scale_factor_x = 0.955
    scale_factor_y = 0.975  # kéo sâu hơn theo trục trước-sau để bao bọc trọn vẹn gáy sau
    scale_factor_z = 0.955

    for m in hat_meshes:
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        m.scale = (m.scale.x * scale_factor_x, m.scale.y * scale_factor_y, m.scale.z * scale_factor_z)
        bpy.ops.object.transform_apply(scale=True)

    # Tính bounding box tổng của toàn bộ các mesh
    all_verts = []
    for m in hat_meshes:
        mw = m.matrix_world
        for v in m.data.vertices:
            all_verts.append(mw @ v.co)

    min_x = min(v.x for v in all_verts)
    max_x = max(v.x for v in all_verts)
    min_y = min(v.y for v in all_verts)
    max_y = max(v.y for v in all_verts)
    min_z = min(v.z for v in all_verts)
    max_z = max(v.z for v in all_verts)

    print(f"Blender bounds: X=[{min_x:.3f}, {max_x:.3f}], Y=[{min_y:.3f}, {max_y:.3f}], Z=[{min_z:.3f}, {max_z:.3f}]")

    # Trong Blender:
    # Đỉnh nón ở max_z. Đỉnh nón đặt tại Z = +0.004 (ôm sát đỉnh sọ MakeHuman).
    # Đưa tâm X về 0.
    center_x = (min_x + max_x) * 0.5
    dz = 0.004 - max_z

    for m in hat_meshes:
        m.location.x -= center_x
        m.location.z += dz
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.transform_apply(location=True)

    # Export sang glTF
    glb_out = os.path.join(out_dir, "cap.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_out,
        export_format='GLB',
        use_selection=False,
        export_yup=True
    )
    print("Real Commercial PBR Baseball Cap successfully exported to:", glb_out)
