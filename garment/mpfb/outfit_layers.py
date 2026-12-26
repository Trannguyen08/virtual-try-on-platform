"""Local clearance between an untucked outer top and a fitted pair of trousers."""

from math import atan2, hypot, pi


def layer_outer_over_top(outer, inner, clearance_m):
    """Clear a fitted inner shell locally with triangle-aware smoothed displacement."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    points = [inner.matrix_world @ v.co for v in inner.data.vertices]
    tree = BVHTree.FromPolygons(points, [tuple(f.vertices) for f in inner.data.polygons])
    world_outer = [outer.matrix_world @ v.co for v in outer.data.vertices]
    n_verts = len(world_outer)
    if not n_verts:
        return dict(adjusted_vertices=0, max_shift_m=0.0, clearance_m=clearance_m)

    max_shift = 0.032
    shifts = [0.0] * n_verts
    normals = [Vector((0.0, 0.0, 0.0)) for _ in range(n_verts)]
    query_dist = max(0.045, clearance_m + 0.035)

    from .collection_geometry import torso_vertical_bounds
    _, outer_neck = torso_vertical_bounds([v.co for v in outer.data.vertices])
    is_solid_jacket = bool(outer.get('vto_jacket_builder'))
    inner_xs = [p.x for p in points if abs(p.x) < 0.22]
    inner_ys = [p.y for p in points if abs(p.x) < 0.22]
    inner_cx = (min(inner_xs) + max(inner_xs)) / 2.0 if inner_xs else 0.0
    inner_cy = (min(inner_ys) + max(inner_ys)) / 2.0 if inner_ys else 0.0
    inner_min_z = min((p.z for p in points if abs(p.x) < 0.22), default=0.0)
    for idx, point in enumerate(world_outer):
        # Preserve sculpted jacket collars, hoods, and blazer lapels from inner-tee neckband ripples
        if is_solid_jacket and outer.data.vertices[idx].co.z > outer_neck - 0.095 and abs(outer.data.vertices[idx].co.x) < 0.16:
            continue
        # Below the inner top's bottom hem, a solidified jacket should hang freely without grabbing the tee's rim
        if is_solid_jacket and abs(point.x) < 0.22 and point.z < inner_min_z - 0.012:
            continue
        hit, normal, _, _ = tree.find_nearest(point, query_dist)
        if hit is None:
            continue
        if is_solid_jacket and abs(point.x) < 0.17:
            # Keep displacement strictly horizontal/radial on solidified torso walls so inner/outer walls stay paired
            rad = Vector((point.x - inner_cx, point.y - inner_cy, 0.0))
            if rad.length > 1e-5:
                normal = rad.normalized()
        signed = (point - hit).dot(normal)
        need = min(max_shift, max(0.0, clearance_m - signed))
        if need > 0.0:
            shifts[idx] = need
            normals[idx] = normal.copy()

    # Check triangle centers so coarse outerwear faces cannot slice through inner chest/collar.
    outer.data.calc_loop_triangles()
    face_adjustments = 0
    for tri in outer.data.loop_triangles:
        indices = tri.vertices
        center = (world_outer[indices[0]] + world_outer[indices[1]] + world_outer[indices[2]]) / 3.0
        if is_solid_jacket and abs(center.x) < 0.22 and center.z < inner_min_z - 0.012:
            continue
        hit, normal, _, _ = tree.find_nearest(center, query_dist)
        if hit is None:
            continue
        if is_solid_jacket and abs(center.x) < 0.17:
            rad = Vector((center.x - inner_cx, center.y - inner_cy, 0.0))
            if rad.length > 1e-5:
                normal = rad.normalized()
        signed = (center - hit).dot(normal)
        need = min(max_shift, max(0.0, clearance_m + 0.002 - signed))
        if need > max(shifts[i] for i in indices) + 1e-5:
            face_adjustments += 1
        if need > 0.0:
            for i in indices:
                if is_solid_jacket and outer.data.vertices[i].co.z > outer_neck - 0.095 and abs(outer.data.vertices[i].co.x) < 0.16:
                    continue
                if need > shifts[i]:
                    shifts[i] = need
                    if normals[i].length_squared < 1e-8:
                        normals[i] = normal.copy()

    # For solidified double-wall jackets, smooth shifts across a coarse (angle, height) grid
    # so inner and outer walls move identically without compressing or pinching the 3 mm shell.
    if is_solid_jacket and any(s > 1e-5 for s in shifts):
        grid: dict[tuple[int, int], float] = {}
        keys: list[tuple[int, int] | None] = [None] * n_verts
        for idx, pt in enumerate(world_outer):
            if abs(pt.x) < 0.17:
                ang = int((atan2(pt.y - inner_cy, pt.x - inner_cx) + pi) / (2.0 * pi) * 32) % 32
                zbin = int(round(pt.z / 0.025))
                key = (ang, zbin)
                keys[idx] = key
                if shifts[idx] > grid.get(key, 0.0):
                    grid[key] = shifts[idx]
        for idx, key in enumerate(keys):
            if key is not None and grid.get(key, 0.0) > shifts[idx]:
                shifts[idx] = grid[key]
                rad = Vector((world_outer[idx].x - inner_cx, world_outer[idx].y - inner_cy, 0.0))
                if rad.length > 1e-5:
                    normals[idx] = rad.normalized()

    # Smooth displacement vectors across mesh neighbors while preserving minimum required clearance.
    neighbors: list[list[int]] = [[] for _ in range(n_verts)]
    for edge in outer.data.edges:
        a, b = edge.vertices
        neighbors[a].append(b)
        neighbors[b].append(a)

    # Propagate outward normal to immediate neighbors so smoothing feathers cleanly.
    for idx in range(n_verts):
        if normals[idx].length_squared < 1e-8 and neighbors[idx]:
            acc = Vector((0.0, 0.0, 0.0))
            for nb in neighbors[idx]:
                if normals[nb].length_squared > 1e-8:
                    acc += normals[nb]
            if acc.length_squared > 1e-8:
                normals[idx] = acc.normalized()

    minimum = shifts[:]
    for _ in range(3):
        next_shifts = shifts[:]
        for idx, adj in enumerate(neighbors):
            if not adj:
                continue
            avg = sum(shifts[nb] for nb in adj) / len(adj)
            next_shifts[idx] = min(max_shift, max(minimum[idx], 0.55 * shifts[idx] + 0.45 * avg))
        shifts = next_shifts

    inverse = outer.matrix_world.inverted()
    moved = 0
    maximum = 0.0
    for idx, vertex in enumerate(outer.data.vertices):
        shift = shifts[idx]
        if shift > 1e-5 and normals[idx].length_squared > 1e-8:
            vertex.co = inverse @ (world_outer[idx] + normals[idx].normalized() * shift)
            maximum = max(maximum, shift)
            moved += 1
    outer.data.update()
    return dict(
        adjusted_vertices=moved,
        face_adjustments=face_adjustments,
        max_shift_m=round(maximum, 6),
        clearance_m=clearance_m,
    )


def smooth_layer_envelope(points, shifts, waistband, center_x, center_y):
    """Distribute contact relief over the lower panel instead of a thin ridge."""
    bins = 48
    profile = [0.0] * bins
    slots = []
    for point, shift in zip(points, shifts):
        slot = int((atan2(point.y-center_y, point.x-center_x)+pi)/(2*pi)*bins) % bins
        slots.append(slot)
        profile[slot] = max(profile[slot], shift)
    # Periodic dilation preserves clearance while spreading isolated contacts.
    for _ in range(4):
        profile = [max(value, .85*profile[(i-1) % bins],
                       .85*profile[(i+1) % bins])
                   for i, value in enumerate(profile)]
    result = []
    for point, minimum, slot in zip(points, shifts, slots):
        t = min(1.0, max(0.0, (point.z-waistband)/.18))
        blend = 1-t*t*(3-2*t)
        result.append(max(minimum, profile[slot]*blend))
    return result


def layer_top_over_pants(top, bottom, clearance_m):
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from .studio_templates import regularize_upper_hem

    upper = [top.matrix_world @ vertex.co for vertex in top.data.vertices]
    lower = [bottom.matrix_world @ vertex.co for vertex in bottom.data.vertices]
    waistband = max(point.z for point in lower)
    torso = [point for point in upper if abs(point.x) < .12]
    if not torso:
        return {'adjusted_vertices': 0, 'reason': 'no_torso'}
    hem = min(point.z for point in torso)
    if hem >= waistband:
        return {'adjusted_vertices': 0, 'reason': 'no_layer_overlap'}

    is_solid_jacket = bool(top.get('vto_jacket_builder'))
    # Level the torso opening before solving overlap. A later vertical move
    # could push the newly cleared hem back through the waistband.
    # Solidified structured jackets already have level double-wall hems; skip
    # boundary leveling and band subdivision so inner/outer walls stay paired.
    if is_solid_jacket:
        hem_vertices = 0
    else:
        hem_vertices = regularize_upper_hem(top)

        # A large face may cross the waistband even when its corners clear it.
        # Subdivide the covered portion only. BMesh interpolates UVs and deform weights.
        bm = bmesh.new()
        try:
            bm.from_mesh(top.data)
            band_edges = [edge for edge in bm.edges if not edge.is_boundary and all(
                (top.matrix_world @ vertex.co).z <= waistband + .18 for vertex in edge.verts
            ) and edge.calc_length() > .012]
            if band_edges:
                bmesh.ops.subdivide_edges(bm, edges=band_edges, cuts=2, use_grid_fill=True)
                bm.to_mesh(top.data)
        finally:
            bm.free()
        upper = [top.matrix_world @ vertex.co for vertex in top.data.vertices]
        hem = min(point.z for point in upper if abs(point.x) < .12)

    faces = [tuple(face.vertices) for face in bottom.data.polygons]
    tree = BVHTree.FromPolygons(lower, faces)
    waist_points = [point for point in lower if point.z > waistband - .08]
    center_x = (min(p.x for p in waist_points) + max(p.x for p in waist_points)) / 2
    center_y = (min(p.y for p in waist_points) + max(p.y for p in waist_points)) / 2
    ray_radius = max(hypot(p.x-center_x, p.y-center_y) for p in lower) + .05
    # Use a higher ceiling on the loose hem than near the natural waist.
    # The solve remains local and never translates or scales the entire torso.
    max_shift = .045
    radial = {}
    shifts = [0.0] * len(upper)
    limited = 0
    def required_clearance(point, direction, length):
        outside = 0.0
        for delta in (-.015, 0, .015):
            height = point.z + delta
            if height > waistband:
                continue
            center = Vector((center_x, center_y, height))
            hit, _, _, distance = tree.ray_cast(
                center + direction*ray_radius, -direction, ray_radius,
            )
            if hit is not None:
                outside = max(outside, ray_radius-distance+clearance_m+.003-length)
        hem_room = max(0.0, min(1.0, (waistband - point.z)/.15))
        limit = .025 + (max_shift-.025)*hem_room
        return max(0.0, outside), limit

    for i, point in enumerate(upper):
        if not hem-.02 <= point.z <= waistband + .18:
            continue
        direction = Vector((point.x-center_x, point.y-center_y, 0))
        length = direction.length
        if length < .03 or abs(point.x-center_x) > .33:
            continue
        direction /= length
        radial[i] = direction
        outside, limit = required_clearance(point, direction, length)
        shifts[i] = min(limit, outside)
        limited += outside > limit

    # A triangle can intersect the waistband although every corner clears it.
    # Add its centre requirement to its corners before the local smoothing pass.
    top.data.calc_loop_triangles()
    face_adjustments = 0
    for triangle in top.data.loop_triangles:
        indices = triangle.vertices
        if not all(index in radial for index in indices):
            continue
        center_point = sum((upper[index] for index in indices), Vector()) / 3
        if not hem-.02 <= center_point.z <= waistband + .08:
            continue
        direction = Vector((center_point.x-center_x, center_point.y-center_y, 0))
        length = direction.length
        if length < .03 or abs(center_point.x-center_x) > .33:
            continue
        direction /= length
        outside, limit = required_clearance(center_point, direction, length)
        limited += outside > limit
        needed = min(limit, outside)
        if needed > max(shifts[index] for index in indices) + 1e-5:
            face_adjustments += 1
        for index in indices:
            shifts[index] = max(shifts[index], needed)

    neighbors = [[] for _ in shifts]
    for edge in top.data.edges:
        a,b = edge.vertices
        if a in radial and b in radial:
            neighbors[a].append(b)
            neighbors[b].append(a)
    # Grow a narrow transition around contact without reducing clearance at a contact vertex.
    # A coherent lower-panel offset avoids individual waistband bumps and a
    # hard step where the old eight-centimetre correction band stopped.
    envelope = smooth_layer_envelope(upper, shifts, waistband, center_x, center_y)
    if is_solid_jacket:
        # Solidified double-wall jackets must shift inner and outer walls identically
        # at the same (angle, height) so wall thickness never pinches or inverts.
        shifts = [envelope[i] if i in radial else 0.0 for i in range(len(upper))]
    else:
        shifts = [shift if i in radial else 0.0 for i, shift in enumerate(envelope)]
        minimum = shifts[:]
        for _ in range(3):
            shifts = [max(minimum[i], .55 * shifts[i] + .45 * sum(shifts[n] for n in adjacent) / len(adjacent))
                      if adjacent else shifts[i] for i, adjacent in enumerate(neighbors)]
    inverse = top.matrix_world.inverted()
    for i, direction in radial.items():
        if shifts[i] > 1e-5:
            top.data.vertices[i].co = inverse @ (upper[i] + direction*shifts[i])
    top.data.update()
    # Keep the already prepared hem height. Re-levelling after the radial solve
    # bends the back rim into the trousers and creates a visible wavy band.
    top['vto_layering'] = 'untucked_over_selected_pants'
    return {'adjusted_vertices': sum(shift > 1e-5 for shift in shifts),
            'hem_regularized_vertices': hem_vertices,
            'face_adjustments': face_adjustments,
            'clearance_m': clearance_m, 'max_shift_m': round(max(shifts), 6),
            'shift_limit_m': max_shift, 'limited_vertices': limited}
