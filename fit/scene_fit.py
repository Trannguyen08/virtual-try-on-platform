"""Evaluate exported garment primitives in world coordinates."""
import numpy as np
import trimesh
from fit.evaluator import GeometryFitEvaluator


def evaluate_scene(body_path, scene_path, garment_id, size):
    body_scene = trimesh.load(body_path, force="scene", process=False)
    scene = trimesh.load(scene_path, force="scene", process=False)
    body = body_scene.to_geometry()
    meshes = []
    primitives = []
    offset = 0
    for node in scene.graph.nodes_geometry:
        transform, geometry_name = scene.graph[node]
        if not node.startswith("VTO_GARMENT_"):
            continue
        mesh = scene.geometry[geometry_name].copy()
        mesh.apply_transform(transform)
        primitives.append({"node": node, "offset": offset, "vertex_count": len(mesh.vertices)})
        offset += len(mesh.vertices)
        meshes.append(mesh)
    if not meshes:
        raise ValueError("Garment primitive identity missing. Generate this outfit again.")
    garment = trimesh.util.concatenate(meshes)
    for mesh in (body, garment):
        if not len(mesh.vertices) or not len(mesh.faces) or not np.isfinite(mesh.vertices).all():
            raise ValueError("Mesh is empty or contains invalid coordinates")
    if not 1.2 <= body.extents[1] <= 2.3:
        raise ValueError("Body must use metres and Y-up coordinates")
    if len(garment.vertices) > 150000:
        raise ValueError("Garment exceeds the supported evaluation vertex budget")
    result = GeometryFitEvaluator(garment_id, size).evaluate(body, garment)
    # Mesh-only evaluation has no product chart or trained-model evidence.
    result.pop("specs_comparison", None)
    result.pop("ai_insights", None)
    result["heatmap"]["primitives"] = primitives
    result["method"] = "exported_mesh_geometry"
    result["notes"] = ["Đánh giá hình học ở tư thế xuất model. Chưa xác nhận lực căng vải và độ chính xác bảng size."]
    return result
