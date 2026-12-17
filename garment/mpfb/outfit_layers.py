"""Local clearance between an untucked outer top and a fitted pair of trousers."""

from math import atan2, hypot, pi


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

    # Level the torso opening before solving overlap. A later vertical move
    # could push the newly cleared hem back through the waistband.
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
    shifts = smooth_layer_envelope(upper, shifts, waistband, center_x, center_y)
    shifts = [shift if i in radial else 0.0 for i, shift in enumerate(shifts)]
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
