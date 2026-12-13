"""Small authored garment details with inherited skin weights for demo designs."""
from math import cos, sin, pi


def add_upper_details(mesh, design, category):
    # Oxford and Denim share the Classic shell. Their added collar/pocket
    # overlays produced detached faces; use the clean shell for this demo.
    if (category, design) in {('shirt', 'oxford-long-sleeve'),
                              ('jacket', 'denim')}:
        return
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
    bottom = min(v.co.z for v in original)
    neck = max(v.co.z for v in original if abs(v.co.x)<.12)
    detail_material = bpy.data.materials.new('Studio fasteners and seams')
    detail_material.diffuse_color = (.12,.14,.16,1)
    mesh.data.materials.append(detail_material)
    dark_index = len(mesh.data.materials)-1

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
        hit,_,_,_ = surface.ray_cast(Vector((x,-2,z)),Vector((0,1,0)))
        if hit is None:
            hit, _, _, _ = surface.find_nearest(Vector((x, -.13, z)))
        return Vector((x,hit.y-offset if hit is not None else -.13,z))

    def patch(points, dark=False):
        verts = [vertex(p) for p in points]
        face = bm.faces.new(verts)
        face.material_index = dark_index if dark else 0

    def strip(points,width=.004,dark=False):
        for a,b in zip(points,points[1:]):
            a,b = Vector(a),Vector(b)
            offset = Vector((width/2,0,0))
            if abs(b.x-a.x)>abs(b.z-a.z):
                offset = Vector((0,0,width/2))
            patch([a-offset,b-offset,b+offset,a+offset],dark)

    def button(x,z):
        center = front(x,z,.012)
        ring = [center+Vector((.005*cos(t*pi/6),-.001,.005*sin(t*pi/6))) for t in range(12)]
        patch(ring,True)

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
                   front(side*.015 if opening else 0,bottom+.025)],.012,zipper)
        if buttons:
            for i in range(6):
                button(.006,neck-.12-i*max(.045,(neck-bottom-.20)/6))

    def pocket(x,z):
        # A stitched outline follows the shirt surface. A free-floating filled
        # quad looked like a rigid paper card and clipped the chest.
        corners = [front(x-.040,z,.003), front(x+.040,z,.003),
                   front(x+.038,z-.065,.003), front(x-.038,z-.065,.003)]
        strip(corners + [corners[0]], .0025, True)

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

    if category=='shirt':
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
                    bm.faces.new((rings[level][a],rings[level][a+1],rings[level+1][a+1],rings[level+1][a]))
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
            collar(mandarin=True)
            front_line(zipper=True)
    elif design=='v-neck':
        apex=neck-.14
        # A V trim preserves the fitted shell until a dedicated V-neck base
        # with a clean open neckline is authored.
        strip([front(-.09,neck-.005,.008),front(0,apex,.008),front(.09,neck-.005,.008)],.009)
    elif design=='raglan':
        for side in (-1,1):
            strip([front(side*.07,neck-.02,.009),front(side*.16,neck-.10,.009),front(side*.26,neck-.24,.009)],.007,True)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.data.update()


def add_pants_details(mesh, design):
    """Keep the clean pants shell; flat cargo pocket cards looked detached."""
    return None
