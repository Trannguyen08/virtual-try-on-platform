"""Three authored base upgrades; native MHCLO binding remains the starting point.

All dimensions are metres in the native body frame. Commercial size is not an
input. Dedicated cuts reuse the stable native tee shell, UVs and skin binding.
"""
from math import atan2, cos, sin, pi

PRODUCTS = {'studio-tshirt-v-neck'}
VERSION = 'representative-bases-v3'


def _smooth(t):
    t = max(0., min(1., t))
    return t*t*(3-2*t)


def build(mesh, human, product):
    import bpy
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree
    from .collection_geometry import torso_vertical_bounds

    identifier = product['product_id']
    if identifier not in PRODUCTS:
        raise ValueError('Unsupported representative base model')
    jacket = identifier == 'studio-jacket-denim'
    tee = identifier == 'studio-tshirt-v-neck'
    coords = [v.co.copy() for v in mesh.data.vertices]
    hem, neck = torso_vertical_bounds(coords)
    armature = human.find_armature()
    if not armature:
        raise ValueError('Representative bases require the native MPFB rig')
    bone_names = set(armature.data.bones.keys())
    groups = {name: mesh.vertex_groups.get(name) or mesh.vertex_groups.new(name=name) for name in bone_names}
    # Use the morphed, unmasked human for weight transfer (same vertex indices).
    masks = [(m,m.show_viewport) for m in human.modifiers if m.type == 'MASK']
    for m,_ in masks:
        m.show_viewport = False
    bpy.context.view_layer.update()
    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    raw = evaluated.to_mesh()
    body_group = human.vertex_groups['body'].index
    skin_indices = {v.index for v in human.data.vertices
                    if any(g.group == body_group and g.weight > .5 for g in v.groups)}
    skin_faces = [tuple(f.vertices) for f in raw.polygons if all(i in skin_indices for i in f.vertices)]
    body_points = [v.co.copy() for v in raw.vertices if v.index in skin_indices]
    if not skin_faces:
        raise ValueError('Full MPFB body surface is unavailable')
    tree = BVHTree.FromPolygons([v.co.copy() for v in raw.vertices],skin_faces)
    weight_rows = []
    kd = KDTree(len(raw.vertices))
    for v in raw.vertices:
        kd.insert(v.co,v.index)
        row = {}
        for g in human.data.vertices[v.index].groups:
            name = human.vertex_groups[g.group].name
            if name in groups and g.weight > 0:
                row[groups[name].index] = g.weight
        weight_rows.append(row)
    kd.balance()
    evaluated.to_mesh_clear()
    for m,visible in masks:
        m.show_viewport = visible
    bpy.context.view_layer.update()

    for v, original in zip(mesh.data.vertices, coords):
        if tee:
            # Crisp V-neck opening with settled neck sides and arm-sleeve clearance.
            front = _smooth((-0.010 - original.y) / 0.050)
            center = max(0.0, 1.0 - abs(original.x) / 0.095) ** 1.15
            upper = _smooth((original.z - (neck - 0.30)) / 0.28)
            v.co.z -= 0.092 * front * center * upper
            # Gently settle the raised shoulders/neck sides so it reads cleanly as a V-neck
            if 0.050 < abs(original.x) < 0.125 and original.z > neck - 0.065:
                side_blend = _smooth((abs(original.x) - 0.050) / 0.030) * (1.0 - _smooth((abs(original.x) - 0.100) / 0.025))
                v.co.z -= 0.010 * side_blend
            # Natural relaxed straight-drape + full torso length (+7.8 cm covering upper hip)
            span_v = max(1e-6, neck - hem)
            hv = max(0.0, min(1.0, (original.z - hem) / span_v))
            arm_v = _smooth((abs(original.x) - 0.19) / 0.08)
            torso_v = 1.0 - arm_v
            below_chest = 1.0 - _smooth((hv - 0.56) / 0.22)
            v.co.x += (0.022 if original.x >= 0 else -0.022) * torso_v * (0.45 + 0.55 * below_chest)
            v.co.y += (0.020 if original.y >= 0 else -0.020) * torso_v * (0.45 + 0.55 * below_chest)
            v.co.z -= 0.135 * (1.0 - _smooth((hv - 0.04) / 0.66)) * torso_v
            # Expand short-sleeve ease around upper arms to prevent skin poke-through
            if abs(original.x) > 0.20:
                sleeve_pad = 0.009 * _smooth((abs(original.x) - 0.20) / 0.08)
                v.co.y += sleeve_pad if original.y >= 0 else -sleeve_pad
        else:
            torso = 1-_smooth((abs(original.x)-.19)/.09)
            lower = 1-_smooth((original.z-hem)/.38)
            v.co.z -= (.065 if jacket else .115)*lower*torso
            ease = (.024 if jacket else .012)*torso*(1-_smooth((original.z-(neck-.18))/.12))
            v.co.y += (1 if original.y > 0 else -1)*ease
            v.co.x *= 1+(.10 if jacket else .045)*torso*(1-_smooth((original.z-(neck-.20))/.17))
    mesh.data.update()
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    deform = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.active
    for _ in range(4):
        bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],
                              factor=.35,use_axis_x=True,use_axis_y=True,use_axis_z=True)

    if not tee:
        # A dedicated template must remain a connected shell. Reject loose
        # decorative fragments before constructing its integrated details.
        seen = set()
        for first in list(bm.verts):
            if first in seen:
                continue
            todo = [first]; part = set()
            while todo:
                vertex = todo.pop()
                if vertex in part:
                    continue
                part.add(vertex)
                todo.extend(e.other_vert(vertex) for e in vertex.link_edges)
            seen.update(part)
            if len(part)<1000:
                bmesh.ops.delete(bm,geom=list(part),context='VERTS')

    def weight(vertex):
        _,index,_ = kd.find(vertex.co)
        row = weight_rows[index]
        if not row:
            raise ValueError('Missing body skin weights for authored sleeve')
        total = sum(row.values())
        for group,value in row.items():
            vertex[deform][group] = value/total

    def ordered_boundary(component):
        first = next(iter(component)); ring = [first]; previous = None
        while True:
            choices = [e.other_vert(ring[-1]) for e in ring[-1].link_edges
                       if e.is_boundary and e.other_vert(ring[-1]) in component and e.other_vert(ring[-1]) != previous]
            if not choices:
                raise ValueError('Broken garment opening')
            nxt = choices[0]
            if nxt == first:
                return ring
            previous = ring[-1]; ring.append(nxt)
            if len(ring)>len(component):
                raise ValueError('Non-simple garment opening')

    # Replace the source's folded-over neck rib/collar with a clean opening.
    # Oxford and Denim grow a connected stand and folded collar from this rim.
    neck_edges = [e for e in bm.edges if e.is_boundary and
                  all(abs(v.co.x)<.15 and v.co.z>neck-.18 for v in e.verts)]
    neck_vertices = {v for e in neck_edges for v in e.verts}
    if neck_vertices:
        for _ in range(3):
            faces = {f for v in neck_vertices for f in v.link_faces}
            bmesh.ops.delete(bm,geom=list(faces),context='FACES')
            neck_vertices = {v for e in bm.edges if e.is_boundary for v in e.verts
                             if abs(v.co.x)<.17 and v.co.z>neck-.24}
        neck_vertices = {v for e in bm.edges if e.is_boundary for v in e.verts
                         if abs(v.co.x)<.17 and v.co.z>neck-.24}
        ring = ordered_boundary(neck_vertices)
    if not tee and neck_vertices:
        for expansion,lift in ((.008,.020),(.030,-.012)):
            new = []
            for vertex in ring:
                radial = Vector((vertex.co.x,vertex.co.y,0)).normalized()
                nv = bm.verts.new(vertex.co+radial*expansion+Vector((0,0,lift)))
                for group,value in vertex[deform].items():
                    nv[deform][group] = value
                new.append(nv)
            for j in range(len(ring)):
                k = (j+1)%len(ring)
                face = bm.faces.new((ring[j],ring[k],new[k],new[j]))
                if uv:
                    for loop,coord in zip(face.loops,((j/len(ring),0),((j+1)/len(ring),0),
                                                      ((j+1)/len(ring),1),(j/len(ring),1))):
                        loop[uv].uv = coord
            ring = new

    original_cuffs = {}
    for side in (-1,1):
        edges = [e for e in bm.edges if e.is_boundary and all(v.co.x*side>.20 for v in e.verts)]
        vertices = {v for e in edges for v in e.verts}
        if not vertices:
            raise ValueError('Missing native sleeve opening')
        original_cuffs[side] = sum((v.co for v in vertices),Vector())/len(vertices)
        for _ in range(2):
            faces = {f for v in vertices for f in v.link_faces}
            bmesh.ops.delete(bm,geom=list(faces),context='FACES')
            vertices = {v for e in bm.edges if e.is_boundary and all(v.co.x*side>.18 for v in e.verts)
                        for v in e.verts}
        if tee:
            center = sum((v.co for v in vertices),Vector())/len(vertices)
            offset = original_cuffs[side]-center
            for vertex in vertices:
                vertex.co += offset

    if not tee:
        # Extrude the real short-sleeve opening into a continuous long sleeve.
        # Every new ring shares edges with the preceding one and receives UVs.
        seen = set()
        boundaries = []
        for edge in list(bm.edges):
            if not edge.is_boundary or edge in seen:
                continue
            todo = [edge]; component = set()
            while todo:
                current = todo.pop()
                if current in seen:
                    continue
                seen.add(current); component.update(current.verts)
                todo.extend(e for v in current.verts for e in v.link_edges if e.is_boundary and e not in seen)
            if component and all(abs(v.co.x) > .18 for v in component):
                boundaries.append(component)
        if len(boundaries) != 2:
            raise ValueError('Native shell must have two usable sleeve openings')
        inv = human.matrix_world.inverted() @ armature.matrix_world
        for component in boundaries:
            first = next(iter(component)); ring = [first]; previous = None
            while True:
                choices = [e.other_vert(ring[-1]) for e in ring[-1].link_edges
                           if e.is_boundary and e.other_vert(ring[-1]) in component and e.other_vert(ring[-1]) != previous]
                if not choices:
                    raise ValueError('Broken sleeve boundary')
                nxt = choices[0]
                if nxt == first:
                    break
                previous = ring[-1]; ring.append(nxt)
                if len(ring) > len(component):
                    raise ValueError('Non-simple sleeve boundary')
            side = 'l' if first.co.x > 0 else 'r'
            elbow = inv @ armature.data.bones['lowerarm_'+side].head_local
            wrist = inv @ armature.data.bones['lowerarm_'+side].tail_local
            start = sum((v.co for v in ring),Vector())/len(ring)
            levels = 16
            initial_axis = (elbow-start).normalized()
            u0 = Vector((0,1,0)); u0 = (u0-initial_axis*u0.dot(initial_axis)).normalized()
            v0 = initial_axis.cross(u0).normalized()
            angles = [atan2((v.co-start).dot(v0),(v.co-start).dot(u0)) for v in ring]
            winding = 1 if sum(sin(angles[(i+1)%len(angles)]-angles[i]) for i in range(len(angles)))>0 else -1
            angles = [angles[0]+winding*2*pi*i/len(ring) for i in range(len(ring))]
            stations = [start.copy()]
            control = elbow*2-(start+wrist)*.5
            for level in range(1,levels+1):
                t = level/levels
                center = (1-t)**2*start+2*(1-t)*t*control+t*t*wrist
                center.x = start.x*(1-t)+wrist.x*t
                nearby = [p for p in body_points if abs(p.x-center.x)<.008
                          and (p-center).length<.18 and p.z>hem-.25]
                if nearby:
                    center.y = (min(p.y for p in nearby)+max(p.y for p in nearby))*.5
                    center.z = (min(p.z for p in nearby)+max(p.z for p in nearby))*.5
                stations.append(center)
            for _ in range(3):
                stations = [stations[0]]+[(stations[i-1]+stations[i]*2+stations[i+1])*.25
                                          for i in range(1,levels)]+[stations[-1]]
            # Continue the fitted forearm direction to the wrist instead of
            # following the asymmetric thumb/palm bulge in terminal slices.
            forearm_step = (stations[12]-stations[8])/4
            for level in range(13,17):
                stations[level] = stations[12]+forearm_step*(level-12)
            for level in range(1,levels+1):
                t = level/levels
                center = stations[level]
                tangent = (stations[min(levels,level+1)]-stations[level-1]).normalized()
                axis = tangent
                u = Vector((0,1,0)); u = (u-axis*u.dot(axis)).normalized()
                vv = axis.cross(u).normalized()
                new = []
                for angle in angles:
                    direction = u*cos(angle)+vv*sin(angle)
                    hit,normal,_,distance = tree.ray_cast(center,direction,.16)
                    radius = (distance if hit is not None and normal.dot(direction)>0 and distance < .065
                              else .037*(1-t)+.026*t)
                    radius += .014 if jacket else .011
                    if t > .88:
                        radius += .002  # cuff band remains part of the sleeve
                    vertex = bm.verts.new(center+direction*radius)
                    weight(vertex); new.append(vertex)
                for j in range(len(ring)):
                    k = (j+1)%len(ring)
                    face = bm.faces.new((ring[j],ring[k],new[k],new[j]))
                    if uv:
                        for loop,coord in zip(face.loops,[(j/len(ring),(level-1)/levels),((j+1)/len(ring),(level-1)/levels),
                                                       ((j+1)/len(ring),level/levels),(j/len(ring),level/levels)]):
                            loop[uv].uv = coord
                ring = new
    # One regular refinement preserves native UVs/weights and avoids the
    # adaptive body-projection topology used by the old collection correction.
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)
    def orient_outward():
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        front = [f for f in bm.faces if abs(f.calc_center_median().x)<.18
                 and hem+.06<f.calc_center_median().z<neck-.15 and f.calc_center_median().y<-.05]
        if front and sum(f.normal.y for f in front)>0:
            bmesh.ops.reverse_faces(bm,faces=list(bm.faces))
        bm.normal_update()
    orient_outward()
    bm.to_mesh(mesh.data); bm.free()
    mesh.data.update()
    # Local nearest-skin clearance. Never move neck/hem rows vertically or
    # collapse the cut onto body girths; the authored volume stays intact.
    moved = set()
    for _ in range(1):
        for v in mesh.data.vertices:
            # A continuous radial section avoids a front/back sign split at
            # side seams (which can put triangle centres inside the hips).
            if abs(v.co.x)<(.22 if tee else .24) and hem-.15 < v.co.z < neck+.01:
                origin = Vector((0,.01,v.co.z))
                radial = v.co-origin
                if radial.length>1e-6:
                    direction = radial.normalized()
                    surface,normal,_,distance = tree.ray_cast(origin,direction,.35)
                    if surface is not None and normal.dot(direction)>0 and distance+.015>radial.length:
                        v.co += direction*(distance+.015-radial.length)
                        moved.add(v.index)
            hit,normal,_,distance = tree.find_nearest(v.co,.02)
            if hit is not None:
                signed = (v.co-hit).dot(normal)
                required = .004-signed if signed<0 else 0
                if required>0:
                    v.co += normal*min(.012,required)
                    moved.add(v.index)
    mesh.data.update()
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    roles = bm.faces.layers.int.new('vto_detail_role')
    if not tee:
        bm.normal_update()

        def front_faces(x0,x1,z0,z1):
            return [f for f in bm.faces if f.normal.y < -.35 and
                    x0 < f.calc_center_median().x < x1 and z0 < f.calc_center_median().z < z1
                    and f.calc_center_median().y < -.045]

        def raised_region(faces, amount, role=0):
            if not faces:
                return
            result = bmesh.ops.extrude_face_region(bm,geom=faces,use_keep_orig=False)
            verts = [v for v in result['geom'] if isinstance(v,bmesh.types.BMVert)]
            for v in verts:
                v.co.y -= amount
            for f in result['geom']:
                if isinstance(f,bmesh.types.BMFace):
                    f[roles] = role
            # Delete the buried original caps, leaving connected side walls.
            bmesh.ops.delete(bm,geom=faces,context='FACES_ONLY')
        new_hem = min(v.co.z for v in bm.verts if abs(v.co.x)<.10)
        raised_region(front_faces(-.010,.010,new_hem+.025,neck-.13),.002,1)
        for side in ((-1,1) if jacket else (-1,)):
            x0,x1 = sorted((side*.045,side*.135))
            raised_region(front_faces(x0,x1,neck-.32,neck-.19),.003,0)
            if jacket:
                raised_region(front_faces(x0,x1,neck-.215,neck-.19),.002,1)
        for i in range(6):
            z = neck-.17-i*(neck-new_hem-.22)/6
            candidates = front_faces(-.018,.018,z-.018,z+.018)
            if candidates:
                f = min(candidates,key=lambda f:abs(f.calc_center_median().x)+abs(f.calc_center_median().z-z))
                bmesh.ops.inset_individual(bm,faces=[f],thickness=.004,depth=0,use_even_offset=True)
                raised_region([f],.002,2)
    orient_outward()
    bm.to_mesh(mesh.data); bm.free()
    mesh.data.update()
    mesh['vto_base_model'] = identifier
    mesh['vto_base_version'] = VERSION
    return dict(base_model=identifier, version=VERSION, clearance_vertices=len(moved),
                vertices=len(mesh.data.vertices), source='toigo_basic_tucked_t-shirt',
                family='v_neck' if tee else 'denim_jacket' if jacket else 'oxford_shirt')


def finish_materials(mesh, product):
    """Apply roles assigned to the integrated placket/buttons, not loose cards."""
    base = mesh.data.materials[0]
    for name,factor,metal in [('placket',.85,0.),('buttons',.25,.25)]:
        material = base.copy()
        material.name = product['product_id']+' '+name
        shader = material.node_tree.nodes.get('Principled BSDF')
        for socket in ('Base Color','Normal'):
            for link in list(shader.inputs[socket].links):
                material.node_tree.links.remove(link)
        color = tuple(c*factor for c in base.diffuse_color[:3])+(1.,)
        shader.inputs['Base Color'].default_value = color
        shader.inputs['Metallic'].default_value = metal
        mesh.data.materials.append(material)
    roles = mesh.data.attributes.get('vto_detail_role')
    for polygon in mesh.data.polygons:
        polygon.material_index = roles.data[polygon.index].value if roles else 0
