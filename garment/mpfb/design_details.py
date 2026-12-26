"""Small authored garment details with inherited skin weights for demo designs."""
from math import cos, sin, pi


def add_upper_details(mesh, design, category):
    import bpy
    import bmesh
    from mathutils import Vector
    from mathutils.kdtree import KDTree
    from mathutils.bvhtree import BVHTree

    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bm.verts.ensure_lookup_table()
    original = list(bm.verts)
    tree = KDTree(len(original))
    for i,vertex in enumerate(original):
        tree.insert(vertex.co,i)
    tree.balance()
    deform = bm.verts.layers.deform.active
    surface = BVHTree.FromBMesh(bm)
    from .collection_geometry import torso_vertical_bounds
    bottom, _ = torso_vertical_bounds([v.co for v in original])
    neck = max(v.co.z for v in original if abs(v.co.x)<.12)
    detail_material = bpy.data.materials.new('Studio fasteners and seams')
    detail_material.diffuse_color = (.12,.14,.16,1)
    detail_material.use_nodes = True
    d_bsdf = detail_material.node_tree.nodes.get('Principled BSDF')
    if d_bsdf is not None:
        d_bsdf.inputs['Base Color'].default_value = (.12, .14, .16, 1)
        d_bsdf.inputs['Roughness'].default_value = .78 if category == 'jacket' and design == 'bomber' else .48
        d_bsdf.inputs['Metallic'].default_value = 0.0
    mesh.data.materials.append(detail_material)
    dark_index = len(mesh.data.materials)-1
    # Metallic hardware material (zipper teeth, slider, snap buttons)
    metal_material = bpy.data.materials.new('Studio metal hardware')
    metal_material.diffuse_color = (.62, .60, .55, 1)
    metal_material.use_nodes = True
    m_bsdf = metal_material.node_tree.nodes.get('Principled BSDF')
    if m_bsdf is not None:
        m_bsdf.inputs['Base Color'].default_value = (.62, .60, .55, 1)
        m_bsdf.inputs['Metallic'].default_value = .88
        m_bsdf.inputs['Roughness'].default_value = .28
    mesh.data.materials.append(metal_material)
    metal_index = len(mesh.data.materials)-1
    # Trim has a plain cloth color, so generated detail faces never sample the
    # undefined UV origin of a logo or a catalog photograph.
    cloth = bpy.data.materials.new('Studio structural cloth')
    cloth.diffuse_color = mesh.data.materials[0].diffuse_color[:]
    cloth.use_nodes = True
    cloth.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = cloth.diffuse_color
    cloth.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .86 if (category == 'jacket' and design == 'bomber') else .80
    mesh.data.materials.append(cloth)
    cloth_index = len(mesh.data.materials)-1

    def vertex(point, weight_source=None):
        created = bm.verts.new(point)
        if deform:
            if weight_source is None:
                _,index,_ = tree.find(Vector(point))
                weight_source = original[index]
            for group,weight in weight_source[deform].items():
                created[deform][group] = weight
        return created

    def front(x,z,offset=.006):
        hit, hit_normal, _, _ = surface.ray_cast(Vector((x,-2,z)),Vector((0,1,0)))
        if hit is None or hit.y >= 0.0 or (hit_normal is not None and hit_normal.y > -0.15):
            # Reject rays that shoot through the open neck hole and hit the back collar!
            nearest, n_norm, _, dist = surface.find_nearest(Vector((x, -.14, z)), 0.14)
            if nearest is not None and nearest.y < 0.0 and (n_norm is None or n_norm.y <= -0.05):
                hit = nearest
            else:
                return None
        return Vector((x, hit.y - offset, z))

    def patch(points, dark=False, mat_index=None):
        if any(p is None for p in points):
            return
        # Guard against stretched spike quads
        for a, b in zip(points, points[1:] + points[:1]):
            if (b - a).length > 0.060:
                return
        try:
            verts = [vertex(p) for p in points]
            face = bm.faces.new(verts)
            face.material_index = mat_index if mat_index is not None else (dark_index if dark else cloth_index)
        except ValueError:
            pass

    def strip(points,width=.004,dark=False,mat_index=None):
        valid = [p for p in points if p is not None]
        for a,b in zip(valid,valid[1:]):
            a,b = Vector(a),Vector(b)
            offset = Vector((width/2,0,0))
            if abs(b.x-a.x)>abs(b.z-a.z):
                offset = Vector((0,0,width/2))
            # Short surface-following segments prevent long flat plackets
            # spanning empty space across a curved chest or abdomen.
            steps = max(1, int((b-a).length/.012))
            for i in range(steps):
                left = a.lerp(b, i/steps)
                right = a.lerp(b, (i+1)/steps)
                patch([front((left-offset).x,(left-offset).z,.003),
                       front((right-offset).x,(right-offset).z,.003),
                       front((right+offset).x,(right+offset).z,.003),
                       front((left+offset).x,(left+offset).z,.003)],dark,mat_index=mat_index)

    def button(x,z,mat_index=None):
        center = front(x,z,.010)
        if center is None:
            return
        ring = [center+Vector((.005*cos(t*pi/6),-.001,.005*sin(t*pi/6))) for t in range(12)]
        patch(ring,True,mat_index=mat_index)

    def collar(mandarin=False,cuban=False):
        # Short, surface-following trim. The former 12 cm planar flaps floated
        # above the Oxford chest and bent badly when the shoulders moved.
        if mandarin:
            strip([front(x, neck-.035, .004) for x in
                   (-.065, -.035, 0, .035, .065)], .008)
            return
        width = .070 if cuban else .055
        drop = .085 if cuban else .065
        for side in (-1, 1):
            patch([front(side*.015, neck-.025, .004),
                   front(side*width, neck-.035, .004),
                   front(side*(width+.005), neck-drop, .006),
                   front(side*.020, neck-.052, .006)])

    def front_line(buttons=False,zipper=False,opening=False):
        # Keep the continuous base shell. Deleting center faces left large
        # visible tears on moving bodies; the placket/trim is illustrative.
        for side in (-1,1) if opening else (1,):
            strip([front(side*.015 if opening else 0,neck-.06),
                   front(side*.015 if opening else 0,bottom+.025)],
                  .010 if zipper else .012,
                  zipper,
                  mat_index=metal_index if zipper else None)
        if buttons:
            for i in range(6):
                button(.006,neck-.12-i*max(.045,(neck-bottom-.20)/6))

    def pocket(x,z):
        # A stitched outline follows the shirt surface. A free-floating filled
        # quad looked like a rigid paper card and clipped the chest.
        corners = [front(x-.040,z,.003), front(x+.040,z,.003),
                   front(x+.038,z-.065,.003), front(x-.038,z-.065,.003)]
        if all(c is not None for c in corners):
            strip(corners + [corners[0]], .0025, True)

    def bomber_details():
        # Stand ribbed collar band following the real front neckline curve
        collar_pts = [front(x, neck - .042 - .016 * (1 - abs(x) / .085), .004)
                      for x in (-.085, -.060, -.035, -.015, 0.0, .015, .035, .060, .085)]
        strip(collar_pts, .018, True, mat_index=dark_index)
        # Continuous metallic zipper track + dark tape flanking teeth
        z_top = neck - .062
        z_bot = bottom + .024
        z_steps = max(4, int((z_top - z_bot) / 0.012))
        zip_pts = [front(0.0, z_top - (z_top - z_bot) * i / z_steps, .005) for i in range(z_steps + 1)]
        strip([p for p in zip_pts if p is not None], .011, True, mat_index=metal_index)
        for sx in (-.009, .009):
            t_pts = [front(sx, z_top - (z_top - z_bot) * i / z_steps, .003) for i in range(z_steps + 1)]
            strip([p for p in t_pts if p is not None], .005, True, mat_index=dark_index)
            # Slider pull near top of zipper
            pull = front(0.0, neck - .090, .008)
            if pull is not None:
                patch([pull + Vector((-.006, 0, .010)), pull + Vector((.006, 0, .010)),
                       pull + Vector((.004, 0, -.016)), pull + Vector((-.004, 0, -.016))],
                      True, mat_index=metal_index)
        # Two slanted front welt snap-flap pockets
        for side in (-1, 1):
            p_top_in = front(side * .095, bottom + .245, .005)
            p_top_out = front(side * .155, bottom + .210, .005)
            p_bot_out = front(side * .142, bottom + .120, .005)
            p_bot_in = front(side * .082, bottom + .155, .005)
            if all(p is not None for p in (p_top_in, p_top_out, p_bot_out, p_bot_in)):
                strip([p_top_in, p_top_out], .014, True, mat_index=dark_index)
                strip([p_top_out, p_bot_out, p_bot_in, p_top_in], .004, True, mat_index=dark_index)
                button(side * .120, bottom + .208, mat_index=metal_index)
        # Small upper-left sleeve utility zip pocket (signature MA-1 detail)
        sleeve_verts = [v.co for v in original if v.co.x > 0.25 and neck - 0.24 < v.co.z < neck - 0.08]
        if sleeve_verts:
            cx = sum(v.x for v in sleeve_verts) / len(sleeve_verts)
            cz = sum(v.z for v in sleeve_verts) / len(sleeve_verts)
            cy = min(v.y for v in sleeve_verts) - 0.004
            sp = [Vector((cx - .022, cy, cz + .032)), Vector((cx + .022, cy, cz + .032)),
                  Vector((cx + .022, cy, cz - .032)), Vector((cx - .022, cy, cz - .032))]
            for a, b in zip(sp, sp[1:] + sp[:1]):
                patch([a, b, b + Vector((0, -.002, -.003)), a + Vector((0, -.002, -.003))], True, mat_index=dark_index)
            patch([Vector((cx - .004, cy - .003, cz + .028)), Vector((cx + .004, cy - .003, cz + .028)),
                   Vector((cx + .004, cy - .003, cz - .028)), Vector((cx - .004, cy - .003, cz - .028))],
                  True, mat_index=metal_index)
        # Ribbed cuff trim rings at distal sleeve edges + waist hem
        for edge in list(bm.edges):
            if not edge.is_boundary or not all(v in original for v in edge.verts):
                continue
            a, b = (v.co.copy() for v in edge.verts)
            if max(a.z, b.z) < bottom + .035 and max(abs(a.x), abs(b.x)) < 0.32:
                patch([a, b, b + Vector((0, 0, .026)), a + Vector((0, 0, .026))], True, mat_index=dark_index)
                patch([a + Vector((0, 0, .026)), b + Vector((0, 0, .026)), b + Vector((0, 0, .052)), a + Vector((0, 0, .052))], True, mat_index=dark_index)
            elif min(abs(a.x), abs(b.x)) > 0.38:
                dx = -0.036 if a.x > 0 else 0.036
                patch([a, b, b + Vector((dx, 0, .016)), a + Vector((dx, 0, .016))], True, mat_index=dark_index)

    def cuff_bands():
        # Trace existing sleeve/hem boundaries so bands follow the actual cut.
        edges = [edge for edge in bm.edges if edge.is_boundary and all(v in original for v in edge.verts)
                 and (all(v.co.z<bottom+.025 for v in edge.verts)
                      or all(abs(v.co.x)>.30 for v in edge.verts))]
        if edges:
            result = bmesh.ops.extrude_edge_only(bm,edges=edges)
            for item in result['geom']:
                if isinstance(item,bmesh.types.BMVert):
                    if item.co.z<bottom+.03:
                        item.co.z -= .025
                        item.co.x *= 1.01
                    else:
                        item.co.x += .022*(1 if item.co.x>0 else -1)
                        item.co.z -= .012

    def ribbed_boundaries():
        # Narrow bands trace existing openings without extruding or welding
        # native vertices, leaving MHCLO correspondence untouched.
        for edge in list(bm.edges):
            if not edge.is_boundary or not all(v in original for v in edge.verts):
                continue
            a,b = (v.co.copy() for v in edge.verts)
            if max(a.z,b.z) < bottom+.025:
                patch([a, b, b+Vector((0,0,.018)), a+Vector((0,0,.018))], True)

    if category=='pants':
        if design=='jogger':
            # Twin front drawstrings hanging from elastic waistband
            for side in (-1, 1):
                ds_top = front(side * 0.022, neck - 0.032, 0.008)
                ds_mid = front(side * 0.028, neck - 0.115, 0.011)
                ds_bot = front(side * 0.032, neck - 0.195, 0.012)
                if all(p is not None for p in (ds_top, ds_mid, ds_bot)):
                    strip([ds_top, ds_mid, ds_bot], 0.006, True, mat_index=dark_index)
                    # Aglet tip
                    patch([ds_bot + Vector((-.003, -.001, .006)), ds_bot + Vector((.003, -.001, .006)),
                           ds_bot + Vector((.003, -.001, -.010)), ds_bot + Vector((-.003, -.001, -.010))],
                          True, mat_index=metal_index)
                # Slanted side pocket seam lines
                strip([front(side * 0.115, neck - 0.045, 0.004), front(side * 0.155, neck - 0.175, 0.004)], 0.004, True, mat_index=dark_index)
            # Prominent darker ribbed ankle cuff trim band
            cuff_map = {}
            for edge in list(bm.edges):
                if not edge.is_boundary or not all(v in original for v in edge.verts):
                    continue
                v0, v1 = edge.verts
                if max(v0.co.z, v1.co.z) < bottom + 0.030:
                    def _cuff_top(src_v):
                        if src_v.index not in cuff_map:
                            nv = vertex(src_v.co + Vector((0, 0, 0.052)), src_v)
                            cuff_map[src_v.index] = nv
                        return cuff_map[src_v.index]
                    try:
                        f = bm.faces.new((v0, v1, _cuff_top(v1), _cuff_top(v0)))
                        f.material_index = dark_index
                    except ValueError:
                        pass
        elif design=='cargo':
            strip([front(0, neck - 0.035), front(0, neck - 0.19)], 0.006, True, mat_index=dark_index)
            # Subtle surface-locked outer-thigh cargo pocket flaps (no rigid floating cards)
            p_z_top = bottom + (neck - bottom) * 0.62
            p_z_bot = bottom + (neck - bottom) * 0.44
            for side in (-1, 1):
                thigh_verts = [v.co for v in original if side * v.co.x > 0.08 and p_z_bot <= v.co.z <= p_z_top]
                if thigh_verts:
                    ox = max(thigh_verts, key=lambda p: abs(p.x)).x + side * 0.004
                    cy = sum(p.y for p in thigh_verts) / len(thigh_verts)
                    patch([Vector((ox, cy - 0.038, p_z_top)), Vector((ox, cy + 0.038, p_z_top)),
                           Vector((ox, cy + 0.038, p_z_top - 0.045)), Vector((ox, cy - 0.038, p_z_top - 0.045))],
                          True, mat_index=dark_index)
                    patch([Vector((ox - side * 0.001, cy - 0.038, p_z_top - 0.045)), Vector((ox - side * 0.001, cy + 0.038, p_z_top - 0.045)),
                           Vector((ox - side * 0.001, cy + 0.038, p_z_bot)), Vector((ox - side * 0.001, cy - 0.038, p_z_bot))],
                          False, mat_index=cloth_index)
        else:
            strip([front(0,neck-.035),front(0,neck-.20)],.007,True)
            for side in (-1,1):
                strip([front(side*.09,neck-.06),front(side*.16,neck-.16)],.003,True)
    elif category=='shirt':
        if design in {'short-sleeve', 'cuban-collar'}:
            # Crisp center button placket + 5 buttons for authentic button-up summer shirt
            placket_top = neck - 0.095 if design == 'cuban-collar' else neck - 0.068
            strip([front(0.0, placket_top, 0.004), front(0.0, bottom + 0.030, 0.004)], 0.022, False, mat_index=cloth_index)
            for i in range(5):
                bz = placket_top - 0.035 - i * max(0.055, (placket_top - bottom - 0.11) / 4.2)
                button(0.0, bz, mat_index=metal_index)
        else:
            collar(mandarin=design=='mandarin-collar',cuban=design=='cuban-collar')
            front_line(buttons=True)
            if design=='oxford-long-sleeve':
                pocket(-.11,neck-.17)
    elif category=='jacket':
        if design=='hoodie':
            rings = []
            hood_weight_source = min(
                original,
                key=lambda item: abs(item.co.x) + 1.5*abs(item.co.z-(neck-.015)),
            )
            for level in range(13):
                t=level/12
                radius=sin(pi*(.10+.80*t))
                # Back-half hood shell: keep the face opening clear while the
                # wider sides and crown remain visible around the head.
                rings.append([vertex((.18*radius*cos(a*pi/24),-.13+.17*radius*sin(a*pi/24),neck-.02+.31*t),hood_weight_source) for a in range(25)])
            for level in range(12):
                for a in range(24):
                    face = bm.faces.new((rings[level][a],rings[level][a+1],rings[level+1][a+1],rings[level+1][a]))
                    face.material_index = cloth_index
            pocket(-.07,neck-.34)
            pocket(.07,neck-.34)
        elif design=='denim':
            collar()
            front_line(buttons=True)
            pocket(-.12,neck-.16)
            pocket(.12,neck-.16)
        elif design=='blazer':
            front_line(buttons=True,opening=True)
            for side in (-1,1):
                patch([front(side*.025,neck-.02,.018),front(side*.12,neck-.12,.018),
                       front(side*.035,neck-.31,.018),front(side*.065,neck-.13,.018)])
            pocket(-.13,bottom+.18)
        elif design=='cardigan':
            front_line(buttons=True,opening=True)
        elif design=='windbreaker':
            collar(mandarin=True)
            front_line(zipper=True)
            for side in (-1,1):
                strip([front(side*.13,bottom+.12),front(side*.17,bottom+.21)],.007,True)
        elif design=='bomber':
            bomber_details()
        if design=='hoodie':
            ribbed_boundaries()
    elif design=='v-neck':
        apex=neck-.14
        # A V trim preserves the fitted shell until a dedicated V-neck base
        # with a clean open neckline is authored.
        strip([front(-.09,neck-.005,.008),front(0,apex,.008),front(.09,neck-.005,.008)],.009)
    elif design=='raglan':
        for side in (-1,1):
            strip([front(side*.07,neck-.02,.009),front(side*.16,neck-.10,.009),front(side*.26,neck-.24,.009)],.007,True)
    # Remove any newly created stretched/spike detail faces before writing back
    orig_set = set(original)
    bad_faces = [
        f for f in list(bm.faces)
        if not all(v in orig_set for v in f.verts)
        and any(e.calc_length() > 0.065 for e in f.edges)
    ]
    if bad_faces:
        bmesh.ops.delete(bm, geom=bad_faces, context='FACES')
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.data.update()


def add_pants_details(mesh, design):
    """Use the same fitted seam/pocket components rather than flat cargo cards."""
    return add_upper_details(mesh, design, 'pants')
