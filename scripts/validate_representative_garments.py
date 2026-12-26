"""Blender-only technical inspection of the three exported GLBs, without renders."""
import json
import math
from pathlib import Path

import bpy
import bmesh
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_ray_tri

ROOT = Path(__file__).resolve().parents[1]/'data/outputs/garment_bases/phase12b'
rows = []
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
bpy.ops.import_scene.gltf(filepath=str(ROOT/'reference-body.glb'))
bpy.context.view_layer.update()
reference = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name == 'Human')
evaluated = reference.evaluated_get(bpy.context.evaluated_depsgraph_get())
data = evaluated.to_mesh()
tree = BVHTree.FromPolygons([evaluated.matrix_world@v.co for v in data.vertices],
                           [tuple(f.vertices) for f in data.polygons])
reference_body_vertices = len(data.vertices)
evaluated.to_mesh_clear()
for path in sorted(ROOT.glob('studio-*.glb')):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name == 'Human')
    garments = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('VTO_GARMENT')]
    if len(garments)!=1:
        raise ValueError(f'{path.name}: expected one connected garment object')
    row = dict(product=path.stem, file=path.name, vertices=0, triangles=0, boundary_edges=0,
               body_vertices=len(body.data.vertices), reference_body_vertices=reference_body_vertices,
               nonmanifold_edges=0, degenerate_faces=0, inside_samples=0, max_inside_m=0.,
               skinning=True, uv=True, finite=True, components=0, deepest_samples=[],
               invalid_weight_vertices=0, proper_self_intersections=0, intersection_regions={}, parts=[], intersection_samples=[],
               boundary_loops=0, invalid_boundary_vertices=0, finite_normals=True)
    for obj in garments:
        row['skinning'] &= obj.find_armature() is not None and bool(obj.vertex_groups)
        row['uv'] &= bool(obj.data.uv_layers)
        for v in obj.data.vertices:
            total = sum(g.weight for g in v.groups)
            row['invalid_weight_vertices'] += not (.999 <= total <= 1.001)
        ev = obj.evaluated_get(deps); mesh = ev.to_mesh()
        row['vertices'] += len(mesh.vertices)
        mesh.calc_loop_triangles()
        row['triangles'] += len(mesh.loop_triangles)
        row['finite'] &= all(math.isfinite(c) for v in mesh.vertices for c in v.co)
        row['finite_normals'] &= all(math.isfinite(c) and v.normal.length>.9 for v in mesh.vertices for c in v.normal)
        samples = [ev.matrix_world@v.co for v in mesh.vertices]
        samples += [ev.matrix_world@f.center for f in mesh.polygons]
        for p in samples:
            hit,normal,_,distance = tree.find_nearest(p)
            if hit is not None and (p-hit).dot(normal)<-.001:
                row['inside_samples'] += 1
                row['max_inside_m'] = max(row['max_inside_m'],distance)
                row['deepest_samples'].append([round(distance,6),*[round(c,5) for c in p]])
        bm = bmesh.new(); bm.from_mesh(mesh)
        # glTF duplicates vertices at UV/material seams. Weld only this temporary
        # inspection copy so those seams are not mistaken for holes.
        bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
        row['boundary_edges'] += sum(e.is_boundary for e in bm.edges)
        row['nonmanifold_edges'] += sum(len(e.link_faces)>2 for e in bm.edges)
        row['degenerate_faces'] += sum(f.calc_area()<1e-10 for f in bm.faces)
        boundary = {v for e in bm.edges if e.is_boundary for v in e.verts}
        row['invalid_boundary_vertices'] += sum(sum(e.is_boundary for e in v.link_edges)!=2 for v in boundary)
        remaining = set(boundary)
        while remaining:
            row['boundary_loops'] += 1
            todo = [remaining.pop()]
            while todo:
                vertex = todo.pop()
                neighbors = {e.other_vert(vertex) for e in vertex.link_edges if e.is_boundary} & remaining
                remaining.difference_update(neighbors)
                todo.extend(neighbors)
        bmesh.ops.triangulate(bm,faces=list(bm.faces))
        bm.verts.ensure_lookup_table(); bm.verts.index_update()
        triangles = [tuple(v.index for v in f.verts) for f in bm.faces]
        coords = [v.co.copy() for v in bm.verts]
        surface = BVHTree.FromPolygons(coords,triangles,all_triangles=True)
        for a,b in surface.overlap(surface):
            if a >= b or set(triangles[a]) & set(triangles[b]):
                continue
            hit = False
            for first,second in ((triangles[a],triangles[b]),(triangles[b],triangles[a])):
                for x,y in zip(first,first[1:]+first[:1]):
                    origin,end = coords[x],coords[y]
                    direction = end-origin
                    point = intersect_ray_tri(*(coords[i] for i in second),direction,origin,True)
                    if (point is not None and direction.dot(point-origin)>0
                            and .0005 < (point-origin).length < direction.length-.0005):
                        hit = True; break
                if hit: break
            row['proper_self_intersections'] += hit
            if hit:
                center = ev.matrix_world @ (sum((coords[i] for i in triangles[a]),coords[triangles[a][0]]*0)/3)
                region = 'sleeve' if abs(center.x)>.23 else 'neck' if center.z>1.30 else 'hem' if center.z<.95 else 'torso'
                row['intersection_regions'][region] = row['intersection_regions'].get(region,0)+1
                if len(row['intersection_samples'])<8:
                    row['intersection_samples'].append([round(c,5) for c in center])
        seen=set()
        for v in bm.verts:
            if v in seen: continue
            row['components'] += 1; todo=[v]; part=[]
            while todo:
                current=todo.pop()
                if current in seen: continue
                seen.add(current)
                part.append(current.co.copy())
                todo.extend(e.other_vert(current) for e in current.link_edges if e.other_vert(current) not in seen)
            row['parts'].append(dict(vertices=len(part),bounds=[[round(fn(p[i] for p in part),4) for i in range(3)] for fn in (min,max)]))
        bm.free(); ev.to_mesh_clear()
    row['max_inside_m'] = round(row['max_inside_m'],6)
    row['deepest_samples'] = sorted(row['deepest_samples'],reverse=True)[:4]
    row['technical_pass'] = (row['skinning'] and row['uv'] and row['finite'] and row['finite_normals']
                             and row['components']==1 and row['boundary_loops']==4
                             and not any(row[key] for key in ('inside_samples','proper_self_intersections',
                                         'nonmanifold_edges','degenerate_faces','invalid_weight_vertices','invalid_boundary_vertices')))
    rows.append(row)
print('ASSET_VALIDATION '+json.dumps(rows))
(ROOT/'validation.json').write_text(json.dumps(rows,indent=2)+'\n',encoding='utf8')
if not all(row['technical_pass'] for row in rows) or len(rows)!=3:
    raise RuntimeError('Representative GLB technical validation failed; inspect validation.json')
