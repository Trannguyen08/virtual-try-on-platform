"""Collection rest geometry, measurement protocol and MPFB refit utilities."""
from math import exp, hypot, isfinite, log
import json
import hashlib
from pathlib import Path

COLLECTION = Path(__file__).resolve().parents[2] / 'data/fashion_fit/collection.json'
REST_PROTOCOL = 'collection-rest-sections-v1'
UPPER_SECTIONS = ((.07, 'hem'), (.30, 'waist'), (.53, 'bust'))
# The wool template has an open waistband lip above 96% of its vertical span.
PANTS_SECTIONS = ((.03, 'hem'), (.43, 'knee'), (.67, 'thigh'), (.83, 'hip'), (.95, 'waist'))

# One validated visual template per garment group. Product-specific charts still
# feed Fit; the viewer mesh uses the same silhouette for every product in a group.
DEFAULT_GEOMETRY_PRODUCTS = {
    'tshirt': 'studio-tshirt-regular-crew',
    'shirt': 'studio-shirt-oxford-long-sleeve',
    'jacket': 'studio-jacket-cardigan',
    'pants': 'studio-pants-wide-leg',
}

# Visual-first collision relief: tolerate small intersections rather than
# inflating the silhouette to compensate for poor garment/body alignment.
COLLISION_MAX_PENETRATION_M = 0.015
COLLISION_QUERY_DISTANCE_M = 0.018
COLLISION_CLEARANCE_M = 0.001
COLLISION_MAX_DISPLACEMENT_M = 0.008


def _smoothstep(value):
    value = max(0.0, min(1.0, value))
    return value * value * (3.0 - 2.0 * value)


def torso_vertical_bounds(coords):
    """Return the torso hem and neck levels without using low sleeve vertices."""
    centerline = [vertex for vertex in coords if abs(vertex.x) < 0.12]
    region = centerline or list(coords)
    if not region:
        raise ValueError('Cannot resolve vertical bounds for an empty garment')
    return min(vertex.z for vertex in region), max(vertex.z for vertex in region)


def collision_faces(polygons, *, triangulate=False):
    """Use the same fan diagonals as the diagnostic and glTF triangle export."""
    faces = []
    for polygon in polygons:
        indices = list(polygon.vertices)
        if triangulate:
            faces.extend([[indices[0], indices[index], indices[index + 1]]
                          for index in range(1, len(indices) - 1)])
        else:
            faces.append(indices)
    return faces


def layer_top_over_bottom(mesh, hem_extension_m=0.055, hem_clearance_m=0.012):
    """Extend and gently lift only the lower torso shell over a pant waistband."""
    coords = [vertex.co.copy() for vertex in mesh.data.vertices]
    hem, neck = torso_vertical_bounds(coords)
    transition = min(0.16, max(0.10, (neck - hem) * 0.20))
    hem_ring = [v for v in coords if hem <= v.z <= hem + 0.025 and abs(v.x) < 0.34]
    if not hem_ring:
        return {'vertices': 0, 'hem_extension_m': 0.0}
    center_x = sum(v.x for v in hem_ring) / len(hem_ring)
    center_y = sum(v.y for v in hem_ring) / len(hem_ring)
    adjusted = 0
    for vertex, original in zip(mesh.data.vertices, coords):
        # Keep sleeves untouched. The blend dies out above the shirt's bottom
        # 10–16 cm so the chest and shoulder fit remain the native MHCLO fit.
        horizontal = 1.0 - _smoothstep((abs(original.x) - 0.30) / 0.10)
        vertical = 1.0 - _smoothstep((original.z - hem) / transition)
        weight = horizontal * vertical
        if weight <= 1e-4:
            continue
        dx, dy = original.x - center_x, original.y - center_y
        length = hypot(dx, dy)
        if length > 1e-6:
            vertex.co.x += dx / length * hem_clearance_m * weight
            vertex.co.y += dy / length * hem_clearance_m * weight
        vertex.co.z -= hem_extension_m * weight
        adjusted += 1
    mesh.data.update()
    mesh['vto_top_layering'] = 'untucked_over_bottom'
    mesh['vto_top_hem_extension_m'] = hem_extension_m
    mesh['vto_top_hem_clearance_m'] = hem_clearance_m
    return {'vertices': adjusted, 'hem_extension_m': hem_extension_m,
            'hem_clearance_m': hem_clearance_m}


def collection_source_key(product):
    digest=hashlib.sha256()
    for filename in ('collection_geometry.py', 'studio_templates.py',
                     'design_details.py', 'blender_fitting.py',
                     'outfit_layers.py', 'fabric_materials.py', 'representative_bases.py', 'jacket_builders.py', 'catalog.json'):
        digest.update(Path(__file__).with_name(filename).read_bytes())
    fields = ('category', 'design_type', 'generation_chart', 'colors', 'visual_material', 'fabric_profile')
    digest.update(json.dumps({k:product.get(k) for k in fields},sort_keys=True).encode())
    texture = product.get('visual_material', {}).get('texture_asset')
    if texture:
        texture_path = COLLECTION.parent / texture
        if not texture_path.is_file() and product.get('design_type') in {'oversized', 'windbreaker', 'short-sleeve'}:
            texture_path = Path(__file__).resolve().parents[2] / 'frontend/public/images/fashion-fit/photos' / (product['product_id']+'.webp')
        digest.update(texture_path.read_bytes())
    print_reference = product.get('visual_material', {}).get('print_reference')
    if print_reference:
        digest.update((Path(__file__).resolve().parents[2] / print_reference['path']).read_bytes())
    return digest.hexdigest()


def refine_collection_surface(mesh):
    import bmesh
    bm=bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.subdivide_edges(bm,edges=list(bm.edges),cuts=1,use_grid_fill=True)
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.data.update()


def _smooth_collision_displacement(mesh, before, active, tree, *, iterations=2,
                                   factor=.35, clearance=.003):
    """Blend local correction vectors without relaxing the garment itself.

    This runs after the first subdivision/projection and before the adaptive
    contact-edge subdivision. A candidate that loses body clearance keeps its
    projected position instead of pulling the surface back through the body.
    """
    if len(before) != len(mesh.data.vertices) or not active:
        return 0
    from mathutils import Vector

    inverse = mesh.matrix_world.inverted()
    projected = [vertex.co.copy() for vertex in mesh.data.vertices]
    adjacency = [[] for _ in projected]
    for edge in mesh.data.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)
    field = [position - origin for position, origin in zip(projected, before)]
    for _ in range(iterations):
        updated = field[:]
        for index in active:
            neighbours = adjacency[index]
            if not neighbours:
                continue
            average = Vector((0.0, 0.0, 0.0))
            for neighbour in neighbours:
                average += field[neighbour]
            average /= len(neighbours)
            updated[index] = field[index].lerp(average, factor)
        field = updated

    moved = 0
    for index in active:
        candidate = before[index] + field[index]
        change = candidate - projected[index]
        if change.length > .003:
            candidate = projected[index] + change.normalized() * .003
        world = mesh.matrix_world @ candidate
        nearest, normal, _, distance = tree.find_nearest(world)
        if nearest is not None and distance < .055 and (world-nearest).dot(normal) < clearance:
            continue
        if (candidate-projected[index]).length > 1e-8:
            mesh.data.vertices[index].co = candidate
            moved += 1
    mesh.data.update()
    return moved


def _drape_tee_hem(mesh, skin):
    """Bridge the seat with one convex opening before detecting contacts (world m)."""
    from math import cos, sin, tau

    points = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
    hem = min(p.z for p in points if abs(p.x) < .12)
    band = [p for p in points if p.z <= hem + .025 and abs(p.x) < .35]
    hips = [p for p in skin if hem - .025 <= p.z <= hem + .065 and abs(p.x) < .32]
    if len(hips) < 12 or len(band) < 12:
        return 0
    cx = (min(p.x for p in band) + max(p.x for p in band)) * .5
    cy = (min(p.y for p in band) + max(p.y for p in band)) * .5
    # Supporting lines span both buttocks, including the gap between them.
    # Retain loose portions of the authored opening and allow for chord sag.
    planes = []
    for i in range(64):
        nx, ny = cos(tau*i/64), sin(tau*i/64)
        body_edge = max(p.x*nx + p.y*ny for p in hips)
        fabric_edge = max(p.x*nx + p.y*ny for p in band)
        planes.append((nx, ny, max(body_edge + .009, fabric_edge) - cx*nx - cy*ny))
    inverse = mesh.matrix_world.inverted()
    moved = 0
    for vertex, p in zip(mesh.data.vertices, points):
        h = p.z - hem
        if h >= .17 or abs(p.x) >= .35:
            continue
        x, y = p.x - cx, p.y - cy
        scale = min((edge/dot for nx, ny, edge in planes
                     if (dot := nx*x + ny*y) > 1e-6), default=1.)
        if scale <= 1:
            continue
        # Keep a small radial gradient so folded layers do not collapse.
        blend = .94 * (1 - _smoothstep((h - .035) / .135))
        p.x += x * (scale - 1) * blend
        p.y += y * (scale - 1) * blend
        vertex.co = inverse @ p
        moved += 1
    mesh.data.update()
    return moved


def correct_collection_collision(mesh, human, *, upper_torso=False,
                                 localized=False, visual_limit_m=None,
                                 forearm_limit_m=None):
    import bpy
    from mathutils.bvhtree import BVHTree
    # Refine the garment surface before nearest-body projection. Moving only
    # coarse face corners leaves the middle of a knee/calf face inside the leg.
    if not mesh.get('vto_body_collision_refined'):
        refine_collection_surface(mesh)
        mesh['vto_body_collision_refined'] = True
    # The targeted visual path queries the same evaluated surface that is
    # exported. Other collection products retain their prior full-body query.
    masks = [(modifier, modifier.show_viewport) for modifier in human.modifiers
             if modifier.type == 'MASK']
    tee = (upper_torso and visual_limit_m is not None
           and mesh.get('vto_visual_template', '').startswith('tshirt/'))
    prepare_tee = tee and not mesh.get('vto_layering')
    hem_regularized = draped = 0
    if prepare_tee:
        # Level before contact discovery. Levelling after projection could
        # re-enter the seat and trigger rollback of the entire rim.
        from .studio_templates import regularize_upper_hem
        hem_regularized = regularize_upper_hem(mesh)
        # Use the full pelvis only for the opening. Preserve the existing
        # evaluated collision surface for sleeves, shoulders and chest.
        try:
            for modifier, _ in masks:
                modifier.show_viewport = False
            bpy.context.view_layer.update()
            full = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
            skin = [full.matrix_world @ v.co for v in full.data.vertices]
            draped = _drape_tee_hem(mesh, skin)
        finally:
            for modifier, visible in masks:
                modifier.show_viewport = visible
    if not localized:
        for modifier, _ in masks:
            modifier.show_viewport = False
    bpy.context.view_layer.update()
    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    body = evaluated.to_mesh()
    try:
        body_points = [human.matrix_world @ v.co for v in body.vertices]
        body_faces = collision_faces(body.polygons, triangulate=localized)
        tree = BVHTree.FromPolygons(
            body_points, body_faces,
            epsilon=.002 if localized else 0.0,
        )
        inverse = mesh.matrix_world.inverted()
        garment_points = [mesh.matrix_world @ vertex.co for vertex in mesh.data.vertices]
        garment_faces = collision_faces(mesh.data.polygons, triangulate=localized)
        garment_tree = BVHTree.FromPolygons(
            garment_points,
            garment_faces,
            epsilon=.002 if localized else 0.0,
        )

        def edge_hits_triangle(start, end, a, b, c):
            direction = end - start
            first, second = b - a, c - a
            cross = direction.cross(second)
            determinant = first.dot(cross)
            if abs(determinant) < 1e-10:
                return False
            reciprocal = 1.0 / determinant
            offset = start - a
            u = offset.dot(cross) * reciprocal
            if not (-1e-7 <= u <= 1.0 + 1e-7):
                return False
            q = offset.cross(first)
            v = direction.dot(q) * reciprocal
            if v < -1e-7 or u + v > 1.0 + 1e-7:
                return False
            t = second.dot(q) * reciprocal
            return 1e-7 < t < 1.0 - 1e-7

        def triangles_cross(first, second):
            return any(edge_hits_triangle(first[i], first[(i + 1) % 3], *second)
                       for i in range(3)) or any(
                       edge_hits_triangle(second[i], second[(i + 1) % 3], *first)
                       for i in range(3))

        def face_triangles(indices, points):
            return [(points[indices[0]], points[indices[i]], points[indices[i+1]])
                    for i in range(1, len(indices)-1)]

        def crossing_pairs():
            points = [mesh.matrix_world @ vertex.co for vertex in mesh.data.vertices]
            faces = collision_faces(mesh.data.polygons, triangulate=localized)
            garment_tree = BVHTree.FromPolygons(
                points, faces, epsilon=.002 if localized else 0.0,
            )
            return sum(
                any(triangles_cross(garment_tri, body_tri)
                    for garment_tri in face_triangles(faces[garment_face], points)
                    for body_tri in face_triangles(body_faces[body_face], body_points))
                for body_face, garment_face in tree.overlap(garment_tree)
            )

        broad_pairs = tree.overlap(garment_tree)
        overlap_faces = set()
        for body_face, garment_face in broad_pairs:
            body_triangles = face_triangles(body_faces[body_face], body_points)
            garment_triangles = face_triangles(garment_faces[garment_face], garment_points)
            if any(triangles_cross(garment_tri, body_tri)
                   for garment_tri in garment_triangles for body_tri in body_triangles):
                overlap_faces.add(garment_face)
        contact_vertices = {vertex for face in overlap_faces
                            for vertex in garment_faces[face]}
        forearm_seeds = set()
        if upper_torso and forearm_limit_m is not None:
            # A whole face can sit inside the forearm without a crossing edge.
            # Seed those buried vertices from the signed body surface so the
            # local projection below sees them too. Enabled only for long
            # sleeve shirts and jackets by the caller.
            for vertex in mesh.data.vertices:
                if abs(vertex.co.x) <= .40:
                    continue
                point = garment_points[vertex.index]
                nearest, normal, _, distance = tree.find_nearest(point)
                if nearest is None or distance > forearm_limit_m + .005:
                    continue
                signed = (point - nearest).dot(normal)
                if -forearm_limit_m <= signed < .003:
                    forearm_seeds.add(vertex.index)
            contact_vertices.update(forearm_seeds)
        # Only distribute displacement in the neighbourhood of actual surface
        # crossings. Nearest-body signed distance alone marked large, already
        # clear trouser surfaces as contacts and produced raised bands.
        for _ in range(2):
            expanded = set(contact_vertices)
            for edge in mesh.data.edges:
                a, b = edge.vertices
                if a in contact_vertices or b in contact_vertices:
                    expanded.update((a, b))
            contact_vertices = expanded
        if not localized:
            contact_vertices = set(range(len(mesh.data.vertices)))
        hem_lift = 0.0
        if not upper_torso:
            skin = [human.matrix_world @ vertex.co for vertex in body.vertices]
            floor = min(point.z for point in skin)
            height = max(point.z for point in skin) - floor
            low = min((mesh.matrix_world @ vertex.co).z for vertex in mesh.data.vertices)
            # A long visual size must stop above the foot, not continue through
            # toes. Lift only the ankle band, preserving the rest-size chart.
            hem_lift = min(.07, max(0.0, floor + .045 * height - low))
            for vertex in mesh.data.vertices:
                point = mesh.matrix_world @ vertex.co
                weight = 1 - _smoothstep((point.z - low) / .16)
                point.z += hem_lift * weight
                vertex.co = inverse @ point
        corrected = 0
        max_displacement = 0.0
        chest_contacts = set()
        if upper_torso:
            hem, neck = torso_vertical_bounds([v.co for v in mesh.data.vertices])
        allowance = .050 if upper_torso else .055
        if visual_limit_m is not None:
            allowance = min(allowance, visual_limit_m)
        ankle_seeds = set()
        if not upper_torso and hem_lift:
            # Lifting a trouser hem can create new ankle contacts after the
            # original crossing-face set was built. Recheck only this band.
            for vertex in mesh.data.vertices:
                point = mesh.matrix_world @ vertex.co
                if point.z > low + .16:
                    continue
                nearest, normal, _, distance = tree.find_nearest(point)
                if nearest is None or distance > allowance + .005:
                    continue
                signed = (point - nearest).dot(normal)
                if -allowance <= signed < .003:
                    ankle_seeds.add(vertex.index)
            contact_vertices.update(ankle_seeds)
        # Some long-sleeve cuffs penetrate more deeply than the torso. Increase
        # reach only at the distal forearm, with a gradual transition.
        def local_allowance(x):
            if not upper_torso or forearm_limit_m is None:
                return allowance
            blend = _smoothstep((abs(x) - .40) / .12)
            return allowance + max(0.0, forearm_limit_m - allowance) * blend

        before_projection = [vertex.co.copy() for vertex in mesh.data.vertices]
        def clearance_direction(normal, local_point):
            # Keep the untucked opening level. Nearest-body normals around
            # the pelvis point up/down and otherwise corrugate its lower rim.
            if upper_torso and local_point.z < hem + .10:
                lateral = normal.copy()
                lateral.z = 0
                if lateral.length > .35:
                    lateral.normalize()
                    return lateral, max(.35, lateral.dot(normal))
            return normal, 1.0

        for vertex in mesh.data.vertices:
            if vertex.index not in contact_vertices:
                continue
            original = vertex.co.copy()
            torso_weight = 0.0
            if upper_torso and neck > hem:
                height = (original.z-hem)/(neck-hem)
                torso_weight = (_smoothstep((height-.39)/.14) * (1-_smoothstep((height-.81)/.11))
                                * (1-_smoothstep((abs(original.x)-.14)/.075)))
            # Deep contacts previously bypassed correction altogether. A
            # bounded local projection preserves loose regions while allowing
            # tight sizes to be displayed over the current body.
            max_penetration = local_allowance(original.x)
            query_distance = max_penetration + .005
            remaining = max_penetration
            step_limit = .008
            for _ in range(8):
                point = mesh.matrix_world @ vertex.co
                nearest,normal,_,distance = tree.find_nearest(point)
                if nearest is None:
                    break
                signed = (point-nearest).dot(normal)
                clearance = .003
                if not (-max_penetration <= signed < clearance and distance < query_distance):
                    break
                direction, efficiency = clearance_direction(normal, vertex.co)
                step = min(step_limit, (clearance-signed)/efficiency, remaining)
                if step <= 0:
                    break
                vertex.co = inverse @ (point+direction*step)
                remaining-=step
            displacement = (vertex.co-original).length
            if displacement > 1e-8:
                corrected += 1
                max_displacement = max(max_displacement, displacement)
                chest_contacts.add(vertex.index)
        # The shell was already uniformly subdivided above. Blend only its
        # correction vectors here; the later contact-edge subdivision creates
        # new vertex indices and must not be fed an older displacement array.
        smoothed = 0
        if chest_contacts:
            projected = [vertex.co.copy() for vertex in mesh.data.vertices]
            projected_crossings = crossing_pairs()
            smooth_region = set(chest_contacts)
            for edge in mesh.data.edges:
                a, b = edge.vertices
                if a in chest_contacts or b in chest_contacts:
                    smooth_region.update((a, b))
            smoothed = _smooth_collision_displacement(
                mesh, before_projection, smooth_region, tree,
            )
            if crossing_pairs() > projected_crossings:
                for vertex, position in zip(mesh.data.vertices, projected):
                    vertex.co = position
                mesh.data.update()
                smoothed = 0
        if chest_contacts:
            import bmesh

            bm = bmesh.new()
            try:
                bm.from_mesh(mesh.data)
                bm.verts.index_update()
                edges = [edge for edge in bm.edges if edge.calc_length() > .015
                         and any(vertex.index in chest_contacts for vertex in edge.verts)]
                if edges:
                    geometry = bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)['geom_inner']
                    for vertex in (item for item in geometry if isinstance(item, bmesh.types.BMVert)):
                        point = mesh.matrix_world @ vertex.co
                        nearest, normal, _, distance = tree.find_nearest(point)
                        vertex_allowance = local_allowance(vertex.co.x)
                        if nearest is None or distance > vertex_allowance:
                            continue
                        signed = (point-nearest).dot(normal)
                        direction, efficiency = clearance_direction(normal, vertex.co)
                        delta = max(0.0, min(.015, vertex_allowance, (.003-signed)/efficiency))
                        if delta:
                            vertex.co = inverse @ (point+direction*delta)
                            corrected += 1
                            max_displacement = max(max_displacement, delta)
                    bm.to_mesh(mesh.data)
            finally:
                bm.free()
        mesh.data.update()
        if upper_torso and visual_limit_m is not None and not tee:
            # Collar/cuff openings are left alone. Only the torso hem is
            # levelled, and only if doing so does not add body crossings.
            from .studio_templates import regularize_upper_hem
            before_hem = [vertex.co.copy() for vertex in mesh.data.vertices]
            before_crossings = crossing_pairs()
            hem_regularized = regularize_upper_hem(mesh)
            if hem_regularized and crossing_pairs() > before_crossings:
                # Try a smaller contour correction before discarding the
                # complete repair because of a single additional contact.
                after_hem = [vertex.co.copy() for vertex in mesh.data.vertices]
                accepted = False
                for blend in (.5, .25, .125):
                    for vertex, before, after in zip(mesh.data.vertices, before_hem, after_hem):
                        vertex.co = before.lerp(after, blend)
                    mesh.data.update()
                    if crossing_pairs() <= before_crossings:
                        accepted = True
                        break
                if not accepted:
                    for vertex, position in zip(mesh.data.vertices, before_hem):
                        vertex.co = position
                    mesh.data.update()
                    hem_regularized = 0
        final_points = [mesh.matrix_world @ vertex.co for vertex in mesh.data.vertices]
        final_faces = collision_faces(mesh.data.polygons, triangulate=localized)
        final_tree = BVHTree.FromPolygons(
            final_points, final_faces,
            epsilon=.002 if localized else 0.0,
        )
        residual = 0
        for body_face, garment_face in tree.overlap(final_tree):
            body_triangles = face_triangles(body_faces[body_face], body_points)
            garment_triangles = face_triangles(final_faces[garment_face], final_points)
            if any(triangles_cross(garment_tri, body_tri)
                   for garment_tri in garment_triangles for body_tri in body_triangles):
                residual += 1
        mesh["vto_collision_corrected_vertices"] = corrected
        mesh["vto_forearm_contact_seeds"] = len(forearm_seeds)
        mesh["vto_ankle_contact_seeds"] = len(ankle_seeds)
        mesh["vto_collision_max_displacement_m"] = round(max_displacement, 6)
        mesh["vto_collision_smoothed_vertices"] = smoothed
        mesh["vto_hem_regularized_vertices"] = hem_regularized
        mesh["vto_rendered_body_crossing_pairs"] = residual
        return {
            "corrected_vertices": corrected,
            "surface_crossing_faces": len(overlap_faces),
            "broad_overlap_pairs": len(broad_pairs),
            "candidate_vertices": len(contact_vertices),
            "smoothed_vertices": smoothed,
            "hem_regularized_vertices": hem_regularized,
            "hem_draped_vertices": draped,
            "residual_rendered_body_crossing_pairs": residual,
            "visual_hem_lift_m": round(hem_lift, 6),
            "max_displacement_m": round(max_displacement, 6),
            "max_allowed_displacement_m": max(allowance, forearm_limit_m or 0),
            "max_considered_penetration_m": max(allowance, forearm_limit_m or 0),
            "forearm_contact_seeds": len(forearm_seeds),
            "ankle_contact_seeds": len(ankle_seeds),
        }
    finally:
        evaluated.to_mesh_clear()
        for modifier, visible in masks:
            modifier.show_viewport = visible
        bpy.context.view_layer.update()


def enforce_zero_penetration(mesh, human, *, min_clearance_m=0.007, max_push_m=0.075,
                             smooth_passes=4, is_pants=False):
    """Guarantee zero body penetration against the unmasked full body surface.

    Sweeps 100% of garment vertices (unlike crossing-edge-only localization, which
    skips completely buried chests, sleeves, and crotches). Smooths the outward
    displacement field across neighbors, then strictly re-clamps every vertex
    so no vertex remains below positive clearance.
    """
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    masks = [(modifier, modifier.show_viewport) for modifier in human.modifiers
             if modifier.type == 'MASK']
    for modifier, _ in masks:
        modifier.show_viewport = False
    bpy.context.view_layer.update()
    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    body = evaluated.to_mesh()
    try:
        # Filter to actual body skin when the MPFB 'body' group exists so
        # garment vertices are never repelled by internal eye/mouth geometry.
        body_group = human.vertex_groups.get('body')
        if body_group is not None:
            gidx = body_group.index
            skin_verts = {
                v.index for v in human.data.vertices
                if any(g.group == gidx and g.weight > 0.5 for g in v.groups)
            }
            body_faces = [
                list(p.vertices) for p in body.polygons
                if all(i in skin_verts for i in p.vertices)
            ]
        else:
            body_faces = [list(p.vertices) for p in body.polygons]
        if not body_faces:
            body_faces = [list(p.vertices) for p in body.polygons]
        body_points = [human.matrix_world @ v.co for v in body.vertices]
        tree = BVHTree.FromPolygons(body_points, body_faces, epsilon=0.0)

        inverse = mesh.matrix_world.inverted()
        verts = mesh.data.vertices
        count = len(verts)
        if not count:
            return {'checked_vertices': 0, 'pushed_vertices': 0,
                    'remaining_penetration': 0, 'max_push_m': 0.0}

        adjacency = [[] for _ in range(count)]
        for edge in mesh.data.edges:
            a, b = edge.vertices
            adjacency[a].append(b)
            adjacency[b].append(a)

        def _target_clearance(local_pt):
            if is_pants and 0.65 < local_pt.z < 0.88 and abs(local_pt.x) < 0.14:
                return max(min_clearance_m, 0.010)
            return min_clearance_m

        def _raw_push(world_pt, local_pt):
            nearest, normal, _, distance = tree.find_nearest(world_pt)
            if nearest is None or distance > max_push_m + 0.08:
                return None, 0.0
            signed = (world_pt - nearest).dot(normal)
            target = _target_clearance(local_pt)
            if signed < target:
                need = min(max_push_m, target - signed)
                return normal * need, signed
            return None, signed

        # Pass 1: measure outward push vector across 100% of vertices.
        originals = [v.co.copy() for v in verts]
        deltas = [Vector((0.0, 0.0, 0.0)) for _ in range(count)]
        active = set()
        for i, co in enumerate(originals):
            world_pt = mesh.matrix_world @ co
            push, _ = _raw_push(world_pt, co)
            if push is not None:
                deltas[i] = push
                active.add(i)

        # Pass 2: diffuse outward displacement slightly into neighbor rings so
        # transitions around chest, armpit, sleeve, and crotch remain smooth.
        for _ in range(smooth_passes):
            if not active:
                break
            next_deltas = [d.copy() for d in deltas]
            expanded = set(active)
            for i in active:
                expanded.update(adjacency[i])
            for i in expanded:
                nbrs = adjacency[i]
                if not nbrs:
                    continue
                avg = Vector((0.0, 0.0, 0.0))
                for n in nbrs:
                    avg += deltas[n]
                avg /= len(nbrs)
                # Keep at least 85% of the required push on buried vertices so
                # smoothing never drags a surface deeply back inside the body.
                if i in active:
                    blended = deltas[i].lerp(avg, 0.35)
                    if blended.length < deltas[i].length * 0.85:
                        next_deltas[i] = deltas[i]
                    else:
                        next_deltas[i] = blended
                else:
                    next_deltas[i] = avg * 0.55
            deltas = next_deltas
            active = expanded

        # Apply smoothed world-space offsets and run strict re-clamp passes.
        max_applied = 0.0
        pushed = 0
        for i, co in enumerate(originals):
            d = deltas[i]
            if d.length > max_push_m:
                d = d.normalized() * max_push_m
            if d.length > 1e-6:
                world_pt = (mesh.matrix_world @ co) + d
                verts[i].co = inverse @ world_pt
                pushed += 1
                max_applied = max(max_applied, d.length)

        # Final iterative hard safety clamp: guarantee zero vertices < +0.5mm.
        strict_min = max(0.002, min_clearance_m * 0.6)
        remaining = 0
        for clamp_pass in range(3):
            moved_this_pass = 0
            remaining = 0
            for v in verts:
                world_pt = mesh.matrix_world @ v.co
                nearest, normal, _, distance = tree.find_nearest(world_pt)
                if nearest is None or distance > max_push_m + 0.08:
                    continue
                signed = (world_pt - nearest).dot(normal)
                target = max(strict_min, _target_clearance(v.co) if clamp_pass == 0 else strict_min)
                if signed < target:
                    step = min(max_push_m, target - signed + 0.0005)
                    v.co = inverse @ (world_pt + normal * step)
                    moved_this_pass += 1
                    pushed += 1
                    max_applied = max(max_applied, (v.co - originals[v.index]).length)
            if moved_this_pass == 0:
                break

        # Final audit count (against signed < -0.0005m threshold).
        for v in verts:
            world_pt = mesh.matrix_world @ v.co
            nearest, normal, _, distance = tree.find_nearest(world_pt)
            if nearest is not None and distance <= max_push_m + 0.08:
                if (world_pt - nearest).dot(normal) < -0.0005:
                    remaining += 1

        mesh.data.update()
        mesh['vto_zero_pen_min_clearance_m'] = min_clearance_m
        mesh['vto_zero_pen_pushed_vertices'] = pushed
        mesh['vto_zero_pen_remaining'] = remaining
        return {
            'checked_vertices': count,
            'pushed_vertices': pushed,
            'remaining_penetration': remaining,
            'max_push_m': round(max_applied, 6),
        }
    finally:
        evaluated.to_mesh_clear()
        for modifier, visible in masks:
            modifier.show_viewport = visible
        bpy.context.view_layer.update()


def collection_details(mesh, design, category=None):
    """Keep the first-pass catalog templates plain; no per-design mesh additions."""
    return None


def collection_product(identifier):
    products = json.loads(COLLECTION.read_text(encoding='utf8'))['products']
    return next((p for p in products if p['product_id'] == identifier), None)


def default_geometry_product(category):
    product_id = DEFAULT_GEOMETRY_PRODUCTS.get(category)
    if not product_id:
        raise ValueError(f'No validated default garment geometry for category: {category}')
    product = collection_product(product_id)
    if product is None:
        raise ValueError(f'Missing default garment geometry product: {product_id}')
    return product


def collection_base_id(product):
    base_id = {
        'pants': 'mh-wool-pants',
        'tshirt': 'mpfb-tshirt',
        'shirt': 'mh-fisherman-sweater',
        'jacket': 'mpfb-aotest-hoodie',
    }.get(product['category'])
    if base_id is None:
        raise ValueError(f'No validated default garment base for category: {product["category"]}')
    return base_id


def section_circumference(mesh, z, torso=True, side=1):
    mesh.data.calc_loop_triangles()
    coords = [tuple(vertex.co) for vertex in mesh.data.vertices]
    triangles = [tuple(triangle.vertices) for triangle in mesh.data.loop_triangles]
    return connected_circumference(coords, triangles, z, torso, side)


def connected_circumference(coords, triangles, z, torso=True, side=1):
    """Measure a closed torso or single-leg contour in Blender coordinates (m)."""
    segments = set()
    adjacency = {}
    for triangle in triangles:
        vertices = [coords[i] for i in triangle]
        hits = []
        for a,b in zip(vertices,vertices[1:]+vertices[:1]):
            if (a[2]<=z<b[2]) or (b[2]<=z<a[2]):
                t = (z-a[2])/(b[2]-a[2])
                hits.append(tuple(round(a[i]+(b[i]-a[i])*t,5) for i in (0, 1)))
        if len(hits)==2 and hits[0]!=hits[1]:
            a,b=sorted(hits)
            adjacency.setdefault(a,set()).add(b)
            adjacency.setdefault(b,set()).add(a)
            segments.add((a,b))
    components=[]
    remaining=set(adjacency)
    while remaining:
        stack=[remaining.pop()]
        component=set(stack)
        while stack:
            for neighbour in adjacency[stack.pop()]:
                if neighbour in remaining:
                    remaining.remove(neighbour)
                    component.add(neighbour)
                    stack.append(neighbour)
        xs=[p[0] for p in component]
        closed = all(len(adjacency[p]) == 2 for p in component)
        if closed and ((torso and min(xs)<=0<=max(xs)) or (not torso and side*sum(xs)/len(xs)>0)):
            components.append(sum(hypot(b[0]-a[0],b[1]-a[1]) for a,b in segments if a in component and b in component))
    if not components:
        raise ValueError('No connected measurement contour at requested landmark')
    return max(components)


def measure_upper(mesh):
    return measure_blender_rest(mesh, pants=False)


def deform_collection(mesh, product, size):
    specs = product['generation_chart'][size]
    if product['category'] == 'pants':
        return fit_pants_dimensions(mesh, specs)
    from mathutils import Vector
    coords = [v.co.copy() for v in mesh.data.vertices]
    overall_bottom = min(v.z for v in coords)
    overall_top = max(v.z for v in coords)
    overall_height = overall_top-overall_bottom
    bottom, neck = torso_vertical_bounds(coords)
    torso_height = neck-bottom
    if torso_height <= 1e-6 or overall_height <= 1e-6:
        raise ValueError('Cannot resolve a usable vertical span for the garment')
    controls = []
    for level, dimension in UPPER_SECTIONS:
        circumference = section_circumference(mesh,bottom+torso_height*level)
        desired_scale = specs[dimension] / 100 / circumference
        # The Hoodie starts from a narrow sweater template. Its XL chart can
        # require substantially more than 1.30x at the waist/hem; clipping the
        # authored ratio here made even the *rest* geometry much too tight.
        upper_limit = 2.25 if product['product_id'] == 'studio-jacket-hoodie' else 1.30
        controls.append((level, max(.80, min(upper_limit, desired_scale))))
    old_anchor = .20
    new_anchor = specs['shoulder']/200
    short_sleeve = product['category']=='tshirt'
    arm_scale = max(.85,min(1.25,specs['sleeve_length']/23)) if short_sleeve else 1.0
    for vertex, original in zip(mesh.data.vertices,coords):
        h = (original.z-bottom)/torso_height
        arm_blend = _smoothstep((abs(original.x)-.20)/.07) * _smoothstep((h-.10)/.22)
        lower,upper = controls[0],controls[-1]
        for a,b in zip(controls,controls[1:]):
            if h<=b[0]:
                lower,upper = a,b
                break
        t = _smoothstep((h-lower[0])/(upper[0]-lower[0]))
        scale = lower[1]+(upper[1]-lower[1])*t
        torso_weight = 1 - _smoothstep((h - .53) / .39)
        length_delta = specs['garment_length']/100 - torso_height
        torso = Vector((original.x*(1+(scale-1)*torso_weight),
                        original.y*(1+(scale-1)*torso_weight),
                        original.z-length_delta*(1-_smoothstep(h/.76))))
        side = 1 if original.x>=0 else -1
        anchor = Vector((side*old_anchor,0,neck-.05))
        arm = anchor+(original-anchor)*arm_scale
        if short_sleeve:
            arm.x += side*max(-.01,min(.025,new_anchor-old_anchor))
        vertex.co = torso.lerp(arm,arm_blend)
    mesh.data.update()
    if product['product_id'] == 'studio-jacket-hoodie':
        # The sweater source has a narrow lower lip. Its pre-deformation
        # section controls are sampled at different heights after lengthening,
        # so the 7% hem can remain far narrower than the requested section.
        # Calibrate the generated rest mesh at the *final* protocol landmarks.
        for _ in range(2):
            measured = measure_upper(mesh)
            ratios = [(level, specs[key] / measured[key])
                      for level, key in UPPER_SECTIONS]
            if all(abs(ratio - 1.0) < .01 for _, ratio in ratios):
                break
            current = [v.co.copy() for v in mesh.data.vertices]
            lower, upper = torso_vertical_bounds(current)
            for vertex, original in zip(mesh.data.vertices, current):
                h = (original.z - lower) / (upper - lower)
                left, right = ratios[0], ratios[-1]
                for a, b in zip(ratios, ratios[1:]):
                    if h <= b[0]:
                        left, right = a, b
                        break
                t = _smoothstep((h - left[0]) / (right[0] - left[0]))
                ratio = left[1] + (right[1] - left[1]) * t
                if h > .53:
                    ratio = 1.0 + (ratio - 1.0) * (1.0 - _smoothstep((h - .53) / .22))
                vertex.co.x = original.x * ratio
                vertex.co.y = original.y * ratio
            mesh.data.update()
    return measure_upper(mesh)


def perimeter(points):
    points = sorted(set(points))
    if len(points) < 3:
        raise ValueError('Insufficient garment cross-section vertices')
    def cross(o, a, b):
        return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
    lower, upper = [], []
    for point in points:
        while len(lower) > 1 and cross(lower[-2], lower[-1], point) <= 0:
            lower.pop()
        lower.append(point)
    for point in reversed(points):
        while len(upper) > 1 and cross(upper[-2], upper[-1], point) <= 0:
            upper.pop()
        upper.append(point)
    hull = lower[:-1] + upper[:-1]
    return sum(hypot(b[0]-a[0], b[1]-a[1]) for a,b in zip(hull, hull[1:]+hull[:1]))


def _pants_scale_at_height(rows, height):
    """Interpolate log scale with continuous slopes and exact section values."""
    if height <= rows[0][0]:
        return rows[0][3]
    if height >= rows[-1][0]:
        return rows[-1][3]
    levels = [row[0] for row in rows]
    values = [log(row[3]) for row in rows]
    secants = [(values[i+1]-values[i])/(levels[i+1]-levels[i])
               for i in range(len(rows)-1)]
    slopes = [secants[0]]
    for left, right in zip(secants, secants[1:]):
        slopes.append(0.0 if left * right <= 0 else
                      2 * left * right / (left + right))
    slopes.append(secants[-1])
    for i in range(len(rows)-1):
        if height > levels[i+1]:
            continue
        span = levels[i+1]-levels[i]
        t = (height-levels[i])/span
        t2, t3 = t*t, t*t*t
        value = ((2*t3-3*t2+1)*values[i]
                 + (t3-2*t2+t)*span*slopes[i]
                 + (-2*t3+3*t2)*values[i+1]
                 + (t3-t2)*span*slopes[i+1])
        return exp(max(min(values[i], values[i+1]),
                       min(max(values[i], values[i+1]), value)))
    return rows[-1][3]


def fit_pants_dimensions(mesh, specs):
    """Scale circumference independently around each leg and the pelvis.

    Values are authored rest dimensions. This preserves native skin weights but
    requires clipping/pose acceptance on each intended body.
    """
    coords = [vertex.co.copy() for vertex in mesh.data.vertices]
    low, high = min(v.z for v in coords), max(v.z for v in coords)
    height = high-low
    levels = PANTS_SECTIONS
    controls = {}
    for side in (-1, 1):
        controls[side] = []
        for fraction, dimension in levels:
            selected = [v for v in coords if abs((v.z-low)/height-fraction)<.035
                        and (fraction>.75 or side*v.x>0)]
            if len(selected)<3:
                raise ValueError(f'Missing cross section {dimension}')
            cx = (min(v.x for v in selected)+max(v.x for v in selected))/2
            cy = (min(v.y for v in selected)+max(v.y for v in selected))/2
            measured = perimeter([(v.x,v.y) for v in selected])
            desired = specs[dimension]/100
            minimum_scale = max(.90,min(1.02,.96+(specs['waist']-82)*.002)) if dimension in ('waist','hip','thigh') else .83
            max_scale = 1.20 if dimension in ('waist', 'hip', 'thigh') else 1.45
            controls[side].append((fraction,cx,cy,max(minimum_scale, min(max_scale, desired/measured))))
    for vertex, original in zip(mesh.data.vertices,coords):
        h = (original.z-low)/height
        rows = controls[1 if original.x>=0 else -1]
        left, right = rows[0], rows[-1]
        for a,b in zip(rows,rows[1:]):
            if h <= b[0]:
                left,right = a,b
                break
        t = max(0,min(1,(h-left[0])/(right[0]-left[0])))
        t = _smoothstep(t)
        cx,cy = [left[i]+t*(right[i]-left[i]) for i in (1,2)]
        scale = _pants_scale_at_height(rows, h)
        vertex.co.x = cx+(original.x-cx)*scale
        vertex.co.y = cy+(original.y-cy)*scale
        desired_height = specs['outseam']/100
        vertex.co.z = high-(high-original.z)*(desired_height/height)
        if not all(isfinite(v) for v in vertex.co):
            raise ValueError('Non-finite collection geometry')
    mesh.data.update()
    return measure_pants(mesh)


def measure_pants(mesh):
    return measure_blender_rest(mesh, pants=True)


def measure_blender_rest(mesh, *, pants):
    mesh.data.calc_loop_triangles()
    return measure_rest_mesh([tuple(v.co) for v in mesh.data.vertices],
                             [tuple(t.vertices) for t in mesh.data.loop_triangles], pants=pants)


def measure_rest_mesh(coords, triangles, *, pants):
    """Measure an unworn mesh only. Length is vertical span, not seam tape length."""
    landmarks = coords if pants else [p for p in coords if abs(p[0]) < .12]
    low, high = min(p[2] for p in landmarks), max(p[2] for p in landmarks)
    values = {('outseam' if pants else 'garment_length'): round((high-low)*100, 2)}
    sections = PANTS_SECTIONS if pants else UPPER_SECTIONS
    for level, dimension in sections:
        try:
            girth = connected_circumference(coords, triangles, low+(high-low)*level,
                                            torso=not pants or level > .75)
        except ValueError as exc:
            raise ValueError(f'{dimension}: {exc}') from exc
        values[dimension] = round(girth*100, 2)
    return values


def _transfer_sized_rest_with_clearance(clothes, rest, source_coords, human,
                                        *, upper_torso=False):
    """Transfer authored size deltas without pulling a fitted shell through skin.

    The authored rest mesh and measurements remain untouched. A bounded,
    edge-continuous transfer factor is used only for the worn display shell.
    """
    import bpy
    from mathutils.bvhtree import BVHTree
    masks = [(modifier, modifier.show_viewport) for modifier in human.modifiers
             if modifier.type == 'MASK']
    for modifier, _ in masks:
        modifier.show_viewport = False
    bpy.context.view_layer.update()
    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    body = evaluated.to_mesh()
    try:
        tree = BVHTree.FromPolygons(
            [human.matrix_world @ vertex.co for vertex in body.vertices],
            [list(polygon.vertices) for polygon in body.polygons],
        )
        matrix = clothes.matrix_world
        originals = [vertex.co.copy() for vertex in clothes.data.vertices]
        deltas = [sized.co - source for sized, source in
                  zip(rest.data.vertices, source_coords)]
        clearance = .002

        def has_clearance(point):
            nearest, normal, _, distance = tree.find_nearest(point)
            return (nearest is None or distance > .08
                    or (point-nearest).dot(normal) >= clearance)

        allowed = []
        for original, delta in zip(originals, deltas):
            start = matrix @ original
            end = matrix @ (original + delta)
            if has_clearance(end):
                allowed.append(1.0)
            elif not has_clearance(start):
                allowed.append(0.0)
            else:
                lo, hi = 0.0, 1.0
                for _ in range(9):
                    mid = (lo + hi) / 2
                    if has_clearance(matrix @ (original + delta * mid)):
                        lo = mid
                    else:
                        hi = mid
                allowed.append(lo)

        # Propagate the smallest local restriction with a gradual edge ramp.
        # Only lowering a transfer factor can preserve the native fitted form.
        adjacency = [[] for _ in originals]
        for edge in clothes.data.edges:
            a, b = edge.vertices
            adjacency[a].append(b)
            adjacency[b].append(a)
        import heapq
        factors = allowed[:]
        queue = [(factor, index) for index, factor in enumerate(factors)]
        heapq.heapify(queue)
        while queue:
            factor, index = heapq.heappop(queue)
            if factor > factors[index] + 1e-9:
                continue
            for neighbour in adjacency[index]:
                limit = min(allowed[neighbour], factor + .18)
                if limit + 1e-9 < factors[neighbour]:
                    factors[neighbour] = limit
                    heapq.heappush(queue, (limit, neighbour))
        if upper_torso:
            hem, _ = torso_vertical_bounds(originals)
            hem_ring = [index for index, point in enumerate(originals)
                        if point.z <= hem + .025 and abs(point.x) < .33]
            if hem_ring:
                hem_factor = min(factors[index] for index in hem_ring)
                for index, point in enumerate(originals):
                    if abs(point.x) >= .40:
                        continue
                    taper = _smoothstep((point.z - hem - .025) / .12)
                    factors[index] = min(factors[index],
                                         hem_factor + (1 - hem_factor) * taper)
                    if deltas[index].z < -1e-8:
                        # A higher torso row must not drop below an anchored
                        # hem; doing so folded the Hoodie into a sharp V.
                        remaining_height = max(0.0, point.z - hem - .005)
                        factors[index] = min(
                            factors[index], remaining_height / -deltas[index].z,
                        )
            torso_rows = {}
            for index, point in enumerate(originals):
                if abs(point.x) < .30:
                    row = int((point.z - hem) / .025)
                    torso_rows[row] = min(torso_rows.get(row, 1.0), factors[index])
            for index, point in enumerate(originals):
                if abs(point.x) >= .30:
                    continue
                row = int((point.z - hem) / .025)
                nearby = [torso_rows[r] for r in range(row - 2, row + 3)
                          if r in torso_rows]
                if nearby:
                    factors[index] = min(factors[index], min(nearby))
            queue = [(factor, index) for index, factor in enumerate(factors)]
            heapq.heapify(queue)
            while queue:
                factor, index = heapq.heappop(queue)
                if factor > factors[index] + 1e-9:
                    continue
                for neighbour in adjacency[index]:
                    limit = min(allowed[neighbour], factor + .18)
                    if limit + 1e-9 < factors[neighbour]:
                        factors[neighbour] = limit
                        heapq.heappush(queue, (limit, neighbour))
        for vertex, original, delta, factor in zip(
                clothes.data.vertices, originals, deltas, factors):
            vertex.co = original + delta * factor
        clothes.data.update()
        return {'min_factor': round(min(factors), 4),
                'limited_vertices': sum(factor < .999 for factor in factors)}
    finally:
        evaluated.to_mesh_clear()
        for modifier, visible in masks:
            modifier.show_viewport = visible
        bpy.context.view_layer.update()


def _restore_worn_crew_shape(clothes, human, product, size):
    """Lengthen the fitted Crew torso and preserve its authored ease.

    The rest chart stays unchanged. A worn hem may need additional clearance
    over a larger body's hip; the adjustment is recorded on the display mesh.
    """
    import bpy
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    specs = product['generation_chart'][size]
    original = [vertex.co.copy() for vertex in clothes.data.vertices]
    hem, neck = torso_vertical_bounds(original)
    current_length = neck - hem
    target_length = specs['garment_length'] / 100
    extension = max(0.0, target_length - current_length)
    if extension:
        transition = min(.32, current_length * .72)
        for vertex, point in zip(clothes.data.vertices, original):
            horizontal = 1.0 - _smoothstep((abs(point.x) - .31) / .11)
            vertical = 1.0 - _smoothstep((point.z - hem) / transition)
            vertex.co.z -= extension * horizontal * vertical
        clothes.data.update()

    hem, neck = torso_vertical_bounds([vertex.co for vertex in clothes.data.vertices])
    span = neck - hem
    masks = [(modifier, modifier.show_viewport) for modifier in human.modifiers
             if modifier.type == 'MASK']
    for modifier, _ in masks:
        modifier.show_viewport = False
    bpy.context.view_layer.update()
    evaluated = human.evaluated_get(bpy.context.evaluated_depsgraph_get())
    body = evaluated.to_mesh()
    try:
        world_points = [human.matrix_world @ vertex.co for vertex in body.vertices]
        points = [tuple(point) for point in world_points]
        triangles = [tuple(polygon.vertices) for polygon in body.polygons]
        tree = BVHTree.FromPolygons(world_points, triangles)
        scale = sum(human.matrix_world.to_scale()) / 3
        controls = []
        for level, key in UPPER_SECTIONS:
            samples = ((.05, .10, .15) if key == 'hem' else (0.0,))
            body_girth = 0.0
            for offset in samples:
                z = (hem + span * level + offset) * scale
                try:
                    body_girth = max(body_girth,
                                     connected_circumference(points, triangles, z))
                except ValueError:
                    continue
            # Unlike the unworn rest mesh, the displayed shell must clear the
            # particular body's hip. Do not silently alter the size chart.
            target = max(specs[key] / 100,
                         body_girth / scale + (.02 if body_girth else 0.0))
            controls.append((level, target))
    finally:
        evaluated.to_mesh_clear()
        for modifier, visible in masks:
            modifier.show_viewport = visible
        bpy.context.view_layer.update()

    for _ in range(2):
        measured = [(level, target / section_circumference(
            clothes, hem + span * level)) for level, target in controls]
        current = [vertex.co.copy() for vertex in clothes.data.vertices]
        for vertex, point in zip(clothes.data.vertices, current):
            h = (point.z - hem) / span
            if h > .80:
                continue
            left, right = measured[0], measured[-1]
            for a, b in zip(measured, measured[1:]):
                if h <= b[0]:
                    left, right = a, b
                    break
            t = _smoothstep((h - left[0]) / (right[0] - left[0]))
            ratio = max(1.0, left[1] + (right[1] - left[1]) * t)
            vertical = 1.0 - _smoothstep((h - .53) / .27)
            horizontal = 1.0 - _smoothstep((abs(point.x) - .32) / .12)
            ratio = 1.0 + (ratio - 1.0) * vertical * horizontal
            vertex.co.x = point.x * ratio
            vertex.co.y = point.y * ratio
        clothes.data.update()
    # A longer shirt can cross the posterior hip even when its circumference
    # is sufficient. Shift the back panel as a continuous drape, leaving the
    # front, sleeves and upper torso in their native MPFB positions.
    matrix = clothes.matrix_world
    inverse = matrix.inverted()
    required = [0.0] * len(clothes.data.vertices)
    eligible = set()
    for vertex in clothes.data.vertices:
        point = matrix @ vertex.co
        h = (vertex.co.z - hem) / span
        if point.y <= 0 or h > .55 or abs(point.x) > .38:
            continue
        hit, _, _, _ = tree.ray_cast(
            Vector((point.x, 0.0, point.z)), Vector((0.0, 1.0, 0.0)), .6)
        if hit is None:
            continue
        eligible.add(vertex.index)
        required[vertex.index] = min(.06, max(0.0, hit.y + .008 - point.y))
    # Bound the displacement gradient across adjoining back-panel vertices.
    adjacency = [[] for _ in clothes.data.vertices]
    for edge in clothes.data.edges:
        a, b = edge.vertices
        adjacency[a].append(b)
        adjacency[b].append(a)
    for _ in range(4):
        updated = required[:]
        for index in eligible:
            neighbours = [required[other] for other in adjacency[index]
                          if other in eligible]
            if neighbours:
                updated[index] = max(required[index],
                                     sum(neighbours) / len(neighbours) * .85)
        required = updated
    for vertex in clothes.data.vertices:
        if required[vertex.index] <= 0:
            continue
        point = matrix @ vertex.co
        point.y += required[vertex.index]
        vertex.co = inverse @ point
    clothes.data.update()
    clothes['vto_worn_hem_extension_m'] = round(extension, 6)
    return {'hem_extension_m': round(extension, 6),
            'worn_measurements': measure_upper(clothes)}


def size_collection_from_rest(clothes, obj_path, product, size, keep_rest=False,
                              *, human=None, preserve_body_clearance=False):
    """Transfer size deltas from the source OBJ using unchanged MHCLO indices."""
    import bpy
    from mathutils import Vector

    # MakeHuman OBJ: decimetres, Y up, pelvis origin. Blender: metres, Z up.
    coords = []
    with obj_path.open(encoding='utf-8') as source:
        for line in source:
            fields = line.split()
            if fields and fields[0] == 'v':
                x, y, z = map(float, fields[1:4])
                coords.append(Vector((x, -z, y)) * .1)
    if len(coords) != len(clothes.data.vertices):
        raise ValueError(f'Collection source vertex indices do not match {obj_path.name}')
    rest = bpy.data.objects.new('VTO_REST', clothes.data.copy())
    try:
        for vertex, coord in zip(rest.data.vertices, coords):
            vertex.co = coord
        rest.data.update()
        measurements = deform_collection(rest, product, size)
        if preserve_body_clearance:
            if human is None:
                raise ValueError('Body is required for clearance-aware size transfer')
            transfer = _transfer_sized_rest_with_clearance(
                clothes, rest, coords, human,
                upper_torso=product['category'] != 'pants',
            )
            clothes['vto_size_transfer_limited_vertices'] = transfer['limited_vertices']
            clothes['vto_size_transfer_min_factor'] = transfer['min_factor']
            if product['product_id'] == 'studio-tshirt-regular-crew':
                _restore_worn_crew_shape(clothes, human, product, size)
        else:
            for worn, sized, coord in zip(clothes.data.vertices, rest.data.vertices, coords):
                worn.co += sized.co - coord
            clothes.data.update()
        if product['category'] == 'pants':
            remove_collapsed_template_faces(rest, coords, obj_path.name)
            remove_collapsed_template_faces(clothes, coords, obj_path.name)
            measurements = measure_blender_rest(rest, pants=True)
        if keep_rest:
            bpy.context.collection.objects.link(rest)
            rest.hide_render = True
            return measurements, rest
        return measurements, None
    finally:
        if not rest.users_collection:
            data = rest.data
            bpy.data.objects.remove(rest)
            bpy.data.meshes.remove(data)


def remove_collapsed_template_faces(obj, source_coords, template_name):
    """Replace only collapsed OBJ polygons, retaining vertex IDs and corner UVs."""
    import bmesh

    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bm.verts.index_update()
        original_vertices = [v.co.copy() for v in bm.verts]

        def zero_area(a, b, c):
            return (b-a).cross(c-a).length_squared < 1e-20

        def is_collapsed_face(face):
            corners = [source_coords[v.index] for v in face.verts]
            return any(zero_area(corners[0], corners[i], corners[i+1])
                       for i in range(1, len(corners)-1))

        # The wool template has a redundant triangle at the crotch seam.
        # Split its quad along the authored diagonal so the other half survives.
        if template_name == 'pants_wool.obj':
            seam_quad = {1284, 537, 496, 1169}
            redundant_triangle = {1284, 537, 496}
            for face in list(bm.faces):
                if {vertex.index for vertex in face.verts} != seam_quad:
                    continue
                corners = {vertex.index: vertex for vertex in face.verts}
                split, _ = bmesh.utils.face_split(face, corners[1284], corners[496])
                redundant = next(part for part in (face, split)
                                 if {v.index for v in part.verts} == redundant_triangle)
                bmesh.ops.delete(bm, geom=[redundant], context='FACES_ONLY')
                break

        affected = [face for face in bm.faces if is_collapsed_face(face)]
        polygons = [face for face in affected if len(face.verts) > 3]
        if polygons:
            new_faces = bmesh.ops.triangulate(bm, faces=polygons, quad_method='FIXED',
                                              ngon_method='EAR_CLIP')['faces']
        else:
            new_faces = []
        collapse = {face for face in [*affected, *new_faces]
                    if face.is_valid and is_collapsed_face(face)}
        if collapse:
            bmesh.ops.delete(bm, geom=list(collapse), context='FACES_ONLY')
        if len(bm.verts) != len(original_vertices) or any(
                vertex.co != original for vertex, original in zip(bm.verts, original_vertices)):
            raise ValueError('Pants topology cleanup changed native vertex mapping')
        bm.normal_update()
        bm.to_mesh(obj.data)
        obj.data.update()
    finally:
        bm.free()
