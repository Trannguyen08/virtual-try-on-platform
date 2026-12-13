"""Local clearance between an untucked outer top and a fitted pair of trousers."""

from math import hypot


def layer_top_over_pants(top, bottom, clearance_m):
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    upper = [top.matrix_world @ vertex.co for vertex in top.data.vertices]
    lower = [bottom.matrix_world @ vertex.co for vertex in bottom.data.vertices]
    waistband = max(point.z for point in lower)
    torso = [point for point in upper if abs(point.x) < .12]
    if not torso:
        return {'adjusted_vertices': 0, 'reason': 'no_torso'}
    hem = min(point.z for point in torso)
    if hem >= waistband:
        return {'adjusted_vertices': 0, 'reason': 'no_layer_overlap'}

    # A large face may cross the waistband even when its corners clear it.
    # Subdivide the covered portion only. BMesh interpolates UVs and deform weights.
    bm = bmesh.new()
    try:
        bm.from_mesh(top.data)
        band_edges = [edge for edge in bm.edges if all(
            (top.matrix_world @ vertex.co).z <= waistband + .08 for vertex in edge.verts
        ) and edge.calc_length() > .012]
        if band_edges:
            bmesh.ops.subdivide_edges(bm, edges=band_edges, cuts=2, use_grid_fill=True)
            bm.to_mesh(top.data)
    finally:
        bm.free()
    upper = [top.matrix_world @ vertex.co for vertex in top.data.vertices]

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
    for i, point in enumerate(upper):
        if not hem-.02 <= point.z <= waistband + .08:
            continue
        direction = Vector((point.x-center_x, point.y-center_y, 0))
        length = direction.length
        if length < .03 or abs(point.x-center_x) > .33:
            continue
        direction /= length
        radial[i] = direction
        # Sample nearby heights too, which leaves room for triangles that span
        # the rim of a sloped waistband. Attenuate the support above the rim.
        outside = 0.0
        for delta in (-.015, 0, .015):
            height = point.z + delta
            if height > waistband:
                continue
            center = Vector((center_x, center_y, height))
            hit, _, _, distance = tree.ray_cast(center + direction*ray_radius, -direction, ray_radius)
            if hit is not None:
                # Account for the chord between neighboring cloth vertices.
                outside = max(outside, ray_radius-distance+clearance_m+.003-length)
        hem_room = max(0.0, min(1.0, (waistband - point.z)/.15))
        limit = .025 + (max_shift-.025)*hem_room
        shifts[i] = min(limit, outside)
        limited += outside > limit

    neighbors = [[] for _ in shifts]
    for edge in top.data.edges:
        a,b = edge.vertices
        if a in radial and b in radial:
            neighbors[a].append(b)
            neighbors[b].append(a)
    # Grow a narrow transition around contact without reducing clearance at a contact vertex.
    minimum = shifts[:]
    for _ in range(3):
        shifts = [max(minimum[i], .55 * shifts[i] + .45 * sum(shifts[n] for n in adjacent) / len(adjacent))
                  if adjacent else shifts[i] for i, adjacent in enumerate(neighbors)]
    inverse = top.matrix_world.inverted()
    for i, direction in radial.items():
        if shifts[i] > 1e-5:
            top.data.vertices[i].co = inverse @ (upper[i] + direction*shifts[i])
    top.data.update()
    top['vto_layering'] = 'untucked_over_selected_pants'
    return {'adjusted_vertices': sum(shift > 1e-5 for shift in shifts),
            'clearance_m': clearance_m, 'max_shift_m': round(max(shifts), 6),
            'shift_limit_m': max_shift, 'limited_vertices': limited}
