"""Illustrative MPFB garment templates, independent of Fit measurements.

The four native MHCLO shells provide body binding and UVs. These bounded
design edits preserve their topology, skin weights and natural fitted volume.
The selected size remains authoritative for Fit AI. Display shape depends on
the family and body binding, and is invariant across sizes.
"""

from math import isfinite


VISUAL_SIZE_GRADE = {
    'XS': .970, 'S': .985, 'M': 1.000,
    'L': 1.015, 'XL': 1.030, 'XXL': 1.045,
}

UPPER_TEMPLATES = {
    'tshirt': {
        'slim-fit': (1.015, 1.035, .055, 1.00),
        'regular-crew': (1.045, 1.070, .060, 1.00),
        'oversized-drop-shoulder': (1.135, 1.165, .080, 1.13),
        'v-neck': (1.045, 1.070, .060, 1.00),
        'raglan': (1.065, 1.085, .065, 1.04),
        'longline': (1.065, 1.160, .155, 1.03),
    },
    'shirt': {
        # The Classic shirt uses the same MPFB source and has clean sleeves.
        'oxford-long-sleeve': (1.025, 1.035, .015, 1.00),
        'slim-fit': (1.025, 1.035, .015, 1.00),
        'short-sleeve': (1.075, 1.085, .025, 1.02),
        'cuban-collar': (1.100, 1.115, .020, 1.04),
        'mandarin-collar': (1.060, 1.075, .035, 1.01),
        'oversized': (1.155, 1.170, .060, 1.10),
    },
    'jacket': {
        # Distal sleeve classification below protects the forearm when these
        # product-specific torso silhouettes are applied.
        'bomber': (1.065, 1.055, .010, 1.06),
        'denim': (1.090, 1.100, .025, 1.04),
        'hoodie': (1.135, 1.145, .055, 1.08),
        'blazer': (1.090, 1.105, .040, 1.03),
        'cardigan': (1.100, 1.120, .065, 1.04),
        'windbreaker': (1.125, 1.130, .030, 1.07),
    },
}

# Waist, hip, thigh, knee and opening widths relative to the fitted pants
# shell. The ends of a leg are deliberately different for each silhouette.
PANTS_TEMPLATES = {
    'skinny': (1.01, 1.01, 1.015, .93, .86),
    'straight': (1.02, 1.04, 1.07, 1.10, 1.12),
    'wide-leg': (1.03, 1.09, 1.20, 1.36, 1.45),
    'tapered': (1.02, 1.10, 1.15, 1.04, .93),
    'cargo': (1.03, 1.12, 1.18, 1.17, 1.15),
    'jogger': (1.02, 1.09, 1.14, 1.02, .80),
}


def template_profile(product, size):
    """Resolve one of the 24 collection designs; never silently use a default."""
    category = product['category']
    design = product['design_type']
    if size not in product['available_sizes'] or size not in VISUAL_SIZE_GRADE:
        raise ValueError(f'Unsupported visual garment size: {size}')
    profiles = PANTS_TEMPLATES if category == 'pants' else UPPER_TEMPLATES.get(category)
    if profiles is None or design not in profiles:
        raise ValueError(f'Unsupported visual garment template: {category}/{design}')
    return {'category': category, 'design': design,
            'size': size, 'grade': 1.0, 'length_grade_m': 0.0,
            'controls': profiles[design], 'mode': 'parametric_family_v2',
            'shape': family_shape(category, design)}


def family_shape(category, design):
    """Stable design controls in metres, applied after native body binding."""
    shapes = {
        'slim-fit': (.002, .000, .97, .00),
        'regular-crew': (.009, .004, 1.00, .00),
        'oversized-drop-shoulder': (.020, .025, 1.12, .00),
        'v-neck': (.009, .004, 1.00, .065),
        'raglan': (.012, .012, 1.04, .00),
        'longline': (.014, .010, 1.03, .00),
        'oxford-long-sleeve': (.012, .004, 1.02, .00),
        'short-sleeve': (.014, .006, .60, .00),
        'cuban-collar': (.020, .015, .56, .025),
        'mandarin-collar': (.013, .004, 1.00, .00),
        'oversized': (.024, .022, 1.08, .00),
        'bomber': (.026, .014, 1.03, .00),
        'denim': (.022, .009, 1.02, .00),
        'hoodie': (.030, .021, 1.08, .00),
        'blazer': (.024, .006, 1.00, .00),
        'cardigan': (.023, .013, 1.02, .00),
        'windbreaker': (.028, .018, 1.06, .00),
    }
    volume, drop, sleeve, neck = shapes.get(design, (0., 0., 1., 0.))
    return dict(volume_m=volume, shoulder_drop_m=drop, sleeve_length=sleeve,
                neckline_drop_m=neck, outer_clearance_m=.008 if category == 'jacket' else 0.)


def _smoothstep(value):
    t = max(0.0, min(1.0, value))
    return t * t * (3.0 - 2.0 * t)


def _sleeve_weight(x, torso_height):
    """Keep a lowered distal sleeve separate from the torso deformation."""
    horizontal = _smoothstep((abs(x) - .22) / .12)
    vertical = _smoothstep((torso_height - .28) / .19)
    distal = _smoothstep((abs(x) - .38) / .09)
    return horizontal * max(vertical, distal)


def _blend_levels(controls, height):
    if height <= controls[0][0]:
        return controls[0][1]
    for left, right in zip(controls, controls[1:]):
        if height <= right[0]:
            t = _smoothstep((height-left[0])/(right[0]-left[0]))
            return left[1] + (right[1]-left[1])*t
    return controls[-1][1]


def apply_visual_template(mesh, profile):
    """Shape only the displayed mesh; Fit AI and authored rest chart are separate."""
    coords = [vertex.co.copy() for vertex in mesh.data.vertices]
    if not coords:
        raise ValueError('Empty garment template')
    bottom, top = min(p.z for p in coords), max(p.z for p in coords)
    span = top-bottom
    if span <= 1e-6:
        raise ValueError('Garment template has no usable vertical span')
    grade = profile['grade']
    if profile['category'] == 'pants':
        leg_centers = {}
        for side in (-1, 1):
            ankle = [p.x for p in coords if side*p.x > 0 and p.z < bottom+span*.12]
            leg_centers[side] = (min(ankle)+max(ankle))/2 if ankle else side*.105
        waist, hip, thigh, knee, hem = profile['controls']
        controls = ((.03, hem), (.43, knee), (.67, thigh),
                    (.83, hip), (.95, waist))
        for vertex, original in zip(mesh.data.vertices, coords):
            h = (original.z-bottom)/span
            factor = _blend_levels(controls, h) * grade
            # Below the crotch each leg grows around its own centre. Around
            # the pelvis both legs share one centre, keeping the crotch seam.
            leg_weight = 1.0-_smoothstep((h-.67)/.16)
            center_x = leg_centers[1 if original.x >= 0 else -1] * leg_weight
            vertex.co.x = center_x + (original.x-center_x)*factor
            vertex.co.y = original.y*factor
            vertex.co.z = top-(top-original.z)*(1+(grade-1)*.20)
    else:
        from .collection_geometry import torso_vertical_bounds

        torso_width, hem_width, length_delta, sleeve_width = profile['controls']
        hem, neck = torso_vertical_bounds(coords)
        torso_span = max(1e-6, neck-hem)
        long_sleeve = (profile['category'] in {'shirt', 'jacket'}
                       and profile['design'] not in {'short-sleeve', 'cuban-collar'})
        sleeve_centers = {}
        sleeve_counts = {}
        for point in coords:
            if abs(point.x) < .33 or point.z < hem + torso_span*.25:
                continue
            key = (1 if point.x >= 0 else -1, round(abs(point.x)/.025))
            center = sleeve_centers.setdefault(key, [0.0, 0.0])
            center[0] += point.y
            center[1] += point.z
            sleeve_counts[key] = sleeve_counts.get(key, 0)+1
        for key, center in sleeve_centers.items():
            count = sleeve_counts[key]
            center[0] /= count
            center[1] /= count
        for vertex, original in zip(mesh.data.vertices, coords):
            h = (original.z-hem)/torso_span
            # Distal sleeves hang below the torso's waist level on this MPFB
            # pose. A height-only sleeve mask classified their cuffs as torso,
            # so size grading widened/shifted them into the forearm.
            arm = _sleeve_weight(original.x, h)
            width = _blend_levels(((.05, hem_width), (.34, torso_width),
                                   (.60, torso_width), (.88, 1.0)), h)
            width = 1+(width*grade-1)*(1-arm)
            vertex.co.x = original.x*width
            vertex.co.y = original.y*width
            if arm:
                side = 1 if original.x >= 0 else -1
                anchor = side*.18
                # All long-sleeve shirts/jackets inherit the proven Classic
                # sleeve opening. Product-specific width changes at the cuff
                # caused the Oxford and Denim wrist intersections.
                sleeve_factor = (1.0 if profile['category'] == 'jacket' else
                                 1+(grade-1)*arm if long_sleeve else
                                 1+(sleeve_width*grade-1)*arm)
                length_factor = 1-.06*arm if long_sleeve else 1.0
                vertex.co.x = anchor+(vertex.co.x-anchor)*length_factor
                vertex.co.y *= sleeve_factor
                # Leave a small, gradual air gap around the forearm. The old
                # cuff ring was narrower than the hand on several body morphs.
                cuff = _smoothstep((abs(original.x)-.33)/.22) * arm
                key = (side, round(abs(original.x)/.025))
                center = sleeve_centers.get(key)
                if center is not None and cuff:
                    relief = 1+.050*cuff
                    vertex.co.y = center[0]+(vertex.co.y-center[0])*relief
                    vertex.co.z = center[1]+(original.z-center[1])*relief
            shoulder = (_smoothstep((abs(original.x)-.11)/.09)
                        * (1-_smoothstep((abs(original.x)-.28)/.11))
                        * _smoothstep((h-.67)/.12)
                        * (1-_smoothstep((h-.97)/.05)))
            if shoulder:
                vertex.co.x += (1 if original.x >= 0 else -1)*.002*shoulder
                vertex.co.y += (1 if original.y >= 0 else -1)*.004*shoulder
            drape = (1-_smoothstep((h-.10)/.66))*(1-arm)
            vertex.co.z -= (length_delta+profile['length_grade_m'])*drape
    if profile['category'] != 'pants':
        shape = profile.get('shape', family_shape(profile['category'], profile['design']))
        for vertex, original in zip(mesh.data.vertices, coords):
            h = (original.z-hem)/torso_span
            arm = _sleeve_weight(original.x, h)
            torso = (1-arm) * (1-_smoothstep((h-.85)/.12))
            # Signed depth creates ease instead of copying the body's contours.
            vertex.co.y += (1 if original.y >= 0 else -1) * shape['volume_m'] * torso
            shoulder = _smoothstep((abs(original.x)-.10)/.15) * _smoothstep((h-.65)/.2)
            vertex.co.z -= shape['shoulder_drop_m'] * shoulder
            if arm:
                anchor = .18 if original.x >= 0 else -.18
                length_factor = 1+(shape['sleeve_length']-1)*arm
                vertex.co.x = anchor + (vertex.co.x-anchor) * length_factor
                vertex.co.z = neck-.10 + (vertex.co.z-(neck-.10))*length_factor
            # Deform the existing neck rim; never delete faces to cut an opening.
            front = _smoothstep((-original.y)/.04)
            center = 1-_smoothstep(abs(original.x)/.10)
            vertex.co.z -= shape['neckline_drop_m'] * front * center * _smoothstep((h-.80)/.18)
    if any(not all(isfinite(value) for value in vertex.co)
           for vertex in mesh.data.vertices):
        raise ValueError('Non-finite visual template geometry')
    mesh.data.update()
    mesh['vto_visualization_mode'] = profile['mode']
    mesh['vto_visual_template'] = profile['category'] + '/' + profile['design']
    mesh['vto_visual_size_grade'] = grade


def regularize_upper_hem(mesh, *, max_shift_m=.020):
    """Even the *skinned* torso rim without changing sleeve openings."""
    import bpy
    from collections import Counter
    from statistics import median
    from mathutils import Vector
    from mathutils.kdtree import KDTree

    bpy.context.view_layer.update()
    evaluated = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    evaluated_mesh = evaluated.to_mesh()
    try:
        coords = [vertex.co.copy() for vertex in evaluated_mesh.vertices]
    finally:
        evaluated.to_mesh_clear()
    if len(coords) != len(mesh.data.vertices):
        # A topology-changing modifier prevents a reliable vertex mapping.
        return 0
    if not coords:
        return 0
    edge_counts = Counter()
    for face in mesh.data.polygons:
        corners = list(face.vertices)
        for a, b in zip(corners, corners[1:]+corners[:1]):
            edge_counts[tuple(sorted((a, b)))] += 1
    boundary = {}
    for (a, b), count in edge_counts.items():
        if count == 1:
            boundary.setdefault(a, set()).add(b)
            boundary.setdefault(b, set()).add(a)
    components = []
    unseen = set(boundary)
    while unseen:
        component = set()
        stack = [unseen.pop()]
        while stack:
            index = stack.pop()
            if index in component:
                continue
            component.add(index)
            adjacent = boundary[index] & unseen
            stack.extend(adjacent)
            unseen.difference_update(adjacent)
        if len(component) >= 16 and max(abs(coords[i].x) for i in component) < .43:
            components.append(component)
    if not components:
        return 0
    rim = min(components, key=lambda component: median(coords[i].z for i in component))
    target = median(coords[index].z for index in rim)
    tree = KDTree(len(rim))
    indices = sorted(rim)
    for slot, index in enumerate(indices):
        point = coords[index]
        tree.insert(Vector((point.x, point.y, 0)), slot)
    tree.balance()
    # Levelling Z alone leaves the collision-created radial teeth in place.
    # Smooth the connected rim in XY, preserving its mean radius so the
    # operation does not tighten the opening around the trousers.
    center = sum((coords[index] for index in rim), Vector()) / len(rim)
    smooth = {index: coords[index].copy() for index in rim}
    radius = sum((point-center).xy.length for point in smooth.values()) / len(rim)
    for _ in range(8):
        updated = {}
        for index in rim:
            adjacent = boundary[index] & rim
            average = sum((smooth[other] for other in adjacent), Vector()) / len(adjacent)
            updated[index] = smooth[index]*.5 + average*.5
        smooth = updated
    smooth_center = sum(smooth.values(), Vector()) / len(rim)
    smooth_radius = sum((point-smooth_center).xy.length for point in smooth.values()) / len(rim)
    scale = radius / max(1e-8, smooth_radius)
    offsets = {}
    for index in rim:
        point = smooth[index]
        wanted = Vector((center.x+(point.x-smooth_center.x)*scale,
                         center.y+(point.y-smooth_center.y)*scale, target))
        delta = wanted-coords[index]
        # The radial smoothing budget must not truncate vertical levelling.
        # Doing so exported a rim with ~2 cm of residual teeth even though
        # the report counted it as regularized. Preserve median hem length.
        horizontal = Vector((delta.x, delta.y, 0))
        if horizontal.length > max_shift_m:
            horizontal *= max_shift_m/horizontal.length
        delta = Vector((horizontal.x, horizontal.y, target-coords[index].z))
        offsets[index] = delta
    adjusted = 0
    for vertex, point in zip(mesh.data.vertices, coords):
        if abs(point.x) >= .43:
            continue
        if vertex.index in rim:
            # A folded hem can have two boundary vertices at the same XY but
            # different heights. KDTree then picks the wrong layer and leaves
            # one edge jagged; the actual rim vertex is authoritative here.
            local_hem = point.z
            delta = offsets[vertex.index]
        else:
            # Blend several rim samples instead of switching abruptly between
            # nearest vertices at the seam between two correction patches.
            samples = tree.find_n(Vector((point.x, point.y, 0)), min(4, len(indices)))
            weights = [(indices[slot], 1/max(.002, distance)**2)
                       for _, slot, distance in samples]
            total = sum(weight for _, weight in weights)
            local_hem = sum(coords[index].z*weight for index, weight in weights)/total
            delta = sum((offsets[index]*weight for index, weight in weights), Vector())/total
        height = point.z-local_hem
        if not -.005 <= height < .100:
            continue
        delta *= 1-_smoothstep(height/.100)
        if delta.length > 1e-6:
            vertex.co += delta
            adjusted += 1
    mesh.data.update()
    return adjusted
