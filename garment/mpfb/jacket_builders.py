"""Dedicated structural 3D builders for all 6 Studio Outerwear jackets (jackets-v6).

Each jacket receives authentic silhouette loft, true structural geometry (hood,
notched blazer lapels & deep V-opening, ribbed MA-1 collar/cuffs/waistband,
Type III denim yoke & pockets, hip-length knit cardigan collar/placket, snug
high windbreaker stand collar), KDTree-transferred skin weights, and zero-penetration
enforcement. T-shirts, Shirts, Pants, Fit AI, and Heatmap remain untouched.
"""
from __future__ import annotations

from math import atan2, cos, pi, sin


JACKET_PRODUCT_IDS = {
    'studio-jacket-hoodie',
    'studio-jacket-bomber',
    'studio-jacket-denim',
    'studio-jacket-blazer',
    'studio-jacket-cardigan',
    'studio-jacket-windbreaker',
}


def _s(value: float) -> float:
    t = max(0.0, min(1.0, value))
    return t * t * (3.0 - 2.0 * t)


def _new_material(name: str, rgba: tuple[float, float, float, float], *,
                  roughness: float = 0.82, metallic: float = 0.0, sheen: float = 0.0):
    import bpy

    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf is not None:
        bsdf.inputs['Base Color'].default_value = rgba
        bsdf.inputs['Roughness'].default_value = max(roughness, 0.72) if metallic < 0.1 else roughness
        bsdf.inputs['Metallic'].default_value = metallic
        # CRITICAL for Three.js glTF KHR_materials_sheen: NEVER leave Sheen Tint at default pure white (1,1,1),
        # which causes blinding silver-white plastic glare on dark fabrics in WebGL!
        if 'Sheen Weight' in bsdf.inputs:
            bsdf.inputs['Sheen Weight'].default_value = 0.0
        if 'Sheen Tint' in bsdf.inputs:
            bsdf.inputs['Sheen Tint'].default_value = (rgba[0] * 0.25, rgba[1] * 0.25, rgba[2] * 0.25, 1.0)
        if 'Sheen Roughness' in bsdf.inputs:
            bsdf.inputs['Sheen Roughness'].default_value = 0.90
        if 'Specular IOR Level' in bsdf.inputs and metallic < 0.1:
            bsdf.inputs['Specular IOR Level'].default_value = 0.18
    return mat


def _srgb_to_linear(hex_str: str, scale: float = 1.0) -> tuple[float, float, float, float]:
    vals = []
    for i in (1, 3, 5):
        c = max(0.0, min(1.0, (int(hex_str[i:i + 2], 16) / 255.0) * scale))
        lin = ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92
        vals.append(lin)
    return (vals[0], vals[1], vals[2], 1.0)


def _smooth_sleeve_axis(coords, arm_thresh: float = 0.21):
    """Build a C1-smooth continuous (y(x), z(x)) centerline along each sleeve (zero elbow kinks!)."""
    step = 0.025
    result = {}
    for side in (-1, 1):
        xs_side = [abs(p.x) for p in coords if side * p.x >= arm_thresh - 0.02]
        if not xs_side:
            continue
        x_max = max(xs_side)
        nbins = max(4, int((x_max - (arm_thresh - 0.02)) / step) + 2)
        ys = [None] * nbins
        zs = [None] * nbins
        for b in range(nbins):
            x0 = (arm_thresh - 0.02) + b * step
            x1 = x0 + step
            pts = [p for p in coords if side * p.x >= x0 and side * p.x < x1]
            if pts:
                ys[b] = sum(p.y for p in pts) / len(pts)
                zs[b] = sum(p.z for p in pts) / len(pts)
        # Fill empty bins by nearest neighbor then apply 5 Laplacian passes for silky smooth centerline
        last_y, last_z = 0.0, 1.32
        for b in range(nbins):
            if ys[b] is not None:
                last_y, last_z = ys[b], zs[b]
            else:
                ys[b], zs[b] = last_y, last_z
        for _ in range(5):
            ys = [0.25 * ys[max(0, i - 1)] + 0.50 * ys[i] + 0.25 * ys[min(nbins - 1, i + 1)] for i in range(nbins)]
            zs = [0.25 * zs[max(0, i - 1)] + 0.50 * zs[i] + 0.25 * zs[min(nbins - 1, i + 1)] for i in range(nbins)]
        result[side] = (arm_thresh - 0.02, step, ys, zs)
    return result


def _sample_sleeve_center(axis_map, side: int, abs_x: float):
    info = axis_map.get(side)
    if info is None:
        return None
    x_start, step, ys, zs = info
    pos = max(0.0, min(len(ys) - 1.0001, (abs_x - x_start) / step))
    lo = int(pos)
    hi = min(len(ys) - 1, lo + 1)
    t = pos - lo
    return (ys[lo] * (1.0 - t) + ys[hi] * t, zs[lo] * (1.0 - t) + zs[hi] * t)


def _smooth_shoulder_and_sleeves(clothes, *, passes: int = 2, factor: float = 0.35, min_x: float = 0.14):
    """Apply gentle Laplacian smoothing across shoulder caps and sleeves to remove corners and kinks."""
    from mathutils import Vector

    verts = clothes.data.vertices
    n = len(verts)
    if n == 0:
        return
    neighbors: list[list[int]] = [[] for _ in range(n)]
    for e in clothes.data.edges:
        a, b = e.vertices
        neighbors[a].append(b)
        neighbors[b].append(a)
    max_abs_x = max((abs(v.co.x) for v in verts), default=0.50)
    for _ in range(passes):
        snap = [v.co.copy() for v in verts]
        for i, v in enumerate(verts):
            ax = abs(snap[i].x)
            if ax < min_x or ax > max_abs_x - 0.028 or not neighbors[i]:
                continue
            w = _s((ax - min_x) / 0.07) * (1.0 - _s((ax - (max_abs_x - 0.055)) / 0.027)) * factor
            if w <= 1e-4:
                continue
            avg = Vector((0.0, 0.0, 0.0))
            for nb in neighbors[i]:
                avg += snap[nb]
            avg /= len(neighbors[i])
            v.co = snap[i].lerp(avg, w)
    clothes.data.update()


def _sculpt_jacket_loft(
    clothes,
    *,
    pad_x: float = 0.024,
    pad_y: float = 0.018,
    straightness: float = 0.72,
    waist_x_ratio: float = 0.95,
    waist_y_ratio: float = 0.90,
    hem_x_ratio: float = 0.94,
    hem_y_ratio: float = 0.89,
    hem_ext: float = 0.025,
    shoulder_drop: float = 0.010,
    shoulder_lift: float = 0.0,
    sleeve_pad: float = 0.020,
    cuff_cinch_start: float | None = None,
    cuff_cinch_amount: float = 0.0,
    waist_rib_cinch: float = 0.0,
    blouson_overhang: float = 0.0,
    waist_suppress: float = 0.0,
    arm_thresh: float = 0.205,
    smooth_passes: int = 2,
):
    """Sculpt distinct, anatomically monotonic outerwear volume across chest, waist, hem & sleeves.

    Zero under-chest horizontal pinch and zero pregnant belly bulge:
    chest receives full ease, belly/waist follows each jacket's explicit taper/boxy curve
    and never protrudes forward past the chest envelope.
    """
    from mathutils import Vector
    from .collection_geometry import torso_vertical_bounds

    def _pctl(vals, q):
        if not vals:
            return 0.0
        sv = sorted(vals)
        return sv[min(len(sv) - 1, max(0, int((len(sv) - 1) * q)))]

    coords = [v.co.copy() for v in clothes.data.vertices]
    if not coords:
        return
    hem_z, neck_z = torso_vertical_bounds(coords)
    span = max(1e-6, neck_z - hem_z)

    # Sample true chest torso strictly inside armhole (immune to deltoid width!)
    chest_pts = [p for p in coords if 0.56 <= (p.z - hem_z) / span <= 0.74 and abs(p.x) < arm_thresh - 0.025]
    if len(chest_pts) < 8:
        chest_pts = [p for p in coords if 0.48 <= (p.z - hem_z) / span <= 0.74 and abs(p.x) < arm_thresh - 0.01]
    bust_rx = max(0.13, _pctl([abs(p.x) for p in chest_pts], 0.88) or 0.165)
    bust_ry_f = max(0.085, _pctl([-p.y for p in chest_pts if p.y < 0], 0.88) or 0.112)
    bust_ry_b = max(0.085, _pctl([p.y for p in chest_pts if p.y >= 0], 0.88) or 0.108)

    bins = 16
    slice_rx = [bust_rx] * bins
    slice_ry_f = [bust_ry_f] * bins
    slice_ry_b = [bust_ry_b] * bins
    for b in range(bins):
        h0, h1 = b / bins, (b + 1) / bins
        x_lim = arm_thresh - 0.020 if h0 > 0.52 else arm_thresh + 0.010
        pts_b = [p for p in coords if h0 <= (p.z - hem_z) / span < h1 and abs(p.x) < x_lim]
        if len(pts_b) >= 6:
            slice_rx[b] = max(0.09, _pctl([abs(p.x) for p in pts_b], 0.90))
            yf = [-p.y for p in pts_b if p.y < 0]
            yb = [p.y for p in pts_b if p.y >= 0]
            if yf:
                slice_ry_f[b] = max(0.07, _pctl(yf, 0.90))
            if yb:
                slice_ry_b[b] = max(0.07, _pctl(yb, 0.90))
    for _ in range(3):
        slice_rx = [0.25 * slice_rx[max(0, i - 1)] + 0.50 * slice_rx[i] + 0.25 * slice_rx[min(bins - 1, i + 1)] for i in range(bins)]
        slice_ry_f = [0.25 * slice_ry_f[max(0, i - 1)] + 0.50 * slice_ry_f[i] + 0.25 * slice_ry_f[min(bins - 1, i + 1)] for i in range(bins)]
        slice_ry_b = [0.25 * slice_ry_b[max(0, i - 1)] + 0.50 * slice_ry_b[i] + 0.25 * slice_ry_b[min(bins - 1, i + 1)] for i in range(bins)]

    def _interp(arr, h):
        pos = max(0.0, min(bins - 1e-4, h * bins - 0.5))
        lo = int(pos)
        hi = min(bins - 1, lo + 1)
        t = pos - lo
        return arr[lo] * (1.0 - t) + arr[hi] * t

    def _profile_ratio(h, w_rat, h_rat):
        if h >= 0.66:
            return 1.0
        if h >= 0.34:
            t = _s((h - 0.34) / 0.32)
            return w_rat * (1.0 - t) + 1.0 * t
        t = _s(h / 0.34)
        return h_rat * (1.0 - t) + w_rat * t

    sleeve_axis = _smooth_sleeve_axis(coords, arm_thresh=arm_thresh)
    chest_tgt_rx = bust_rx + pad_x
    chest_tgt_ry_f = bust_ry_f + pad_y
    chest_tgt_ry_b = bust_ry_b + pad_y * 0.88

    for v, orig in zip(clothes.data.vertices, coords):
        h = max(0.0, min(1.0, (orig.z - hem_z) / span))
        arm = _s((abs(orig.x) - arm_thresh) / 0.085)
        torso = 1.0 - arm
        neck_protect = 1.0 - _s((h - 0.85) / 0.15) * (1.0 - _s((abs(orig.x) - 0.095) / 0.055))

        cur_rx = _interp(slice_rx, h)
        cur_ry_f = _interp(slice_ry_f, h)
        cur_ry_b = _interp(slice_ry_b, h)

        rib_factor = 1.0
        if waist_rib_cinch > 0.0:
            rib_zone = 1.0 - _s((h - 0.06) / 0.11)
            rib_factor = 1.0 - waist_rib_cinch * rib_zone

        tailor = 1.0
        if waist_suppress > 0.0:
            mid = _s((h - 0.16) / 0.22) * (1.0 - _s((h - 0.44) / 0.22))
            tailor = 1.0 - waist_suppress * mid

        rx_env = chest_tgt_rx * _profile_ratio(h, waist_x_ratio, hem_x_ratio) * rib_factor * tailor
        tgt_rx = (cur_rx * (1.0 - straightness) + max(cur_rx + pad_x * 0.35, rx_env) * straightness) * (1.0 if waist_rib_cinch <= 0 else (0.5 + 0.5 * rib_factor))
        if h < 0.62:
            tgt_rx = min(tgt_rx, chest_tgt_rx * max(waist_x_ratio, hem_x_ratio, 0.99) * rib_factor * tailor)
        scale_x = min(1.36, max(0.92, tgt_rx / max(0.09, cur_rx)))
        new_x = orig.x * (1.0 + (scale_x - 1.0) * torso * neck_protect)

        if orig.y < 0:
            ry_env = chest_tgt_ry_f * _profile_ratio(h, waist_y_ratio, hem_y_ratio) * rib_factor * tailor
            tgt_ry = cur_ry_f * (1.0 - straightness * 0.78) + max(cur_ry_f + pad_y * 0.28, ry_env) * (straightness * 0.78)
            if h < 0.64:
                tgt_ry = min(tgt_ry, chest_tgt_ry_f * max(waist_y_ratio, hem_y_ratio, 0.93) * rib_factor * tailor)
            scale_y = min(1.30, max(0.92, tgt_ry / max(0.07, cur_ry_f)))
        else:
            ry_env = chest_tgt_ry_b * _profile_ratio(h, 0.94 + 0.06 * waist_y_ratio, hem_y_ratio) * rib_factor * tailor
            tgt_ry = cur_ry_b * (1.0 - straightness * 0.75) + max(cur_ry_b + pad_y * 0.28, ry_env) * (straightness * 0.75)
            if h < 0.64:
                tgt_ry = min(tgt_ry, chest_tgt_ry_b * 0.98 * rib_factor * tailor)
            scale_y = min(1.30, max(0.92, tgt_ry / max(0.07, cur_ry_b)))
        new_y = orig.y * (1.0 + (scale_y - 1.0) * torso * neck_protect)

        new_z = orig.z
        side_x = 1.0 if orig.x >= 0 else -1.0

        if shoulder_drop > 0.0:
            sh = _s((abs(orig.x) - 0.12) / 0.14) * _s((h - 0.60) / 0.30)
            new_z -= shoulder_drop * sh
            new_x += side_x * shoulder_drop * 0.28 * sh
        if shoulder_lift > 0.0 and 0.12 < abs(orig.x) < 0.26 and h > 0.74:
            sh_pad = _s((h - 0.74) / 0.18) * (1.0 - _s((abs(orig.x) - 0.21) / 0.055))
            new_z += shoulder_lift * sh_pad
            new_x += side_x * shoulder_lift * 0.75 * sh_pad

        if blouson_overhang > 0.0:
            overhang = _s((h - 0.08) / 0.10) * (1.0 - _s((h - 0.28) / 0.22))
            new_z -= blouson_overhang * overhang * torso

        if hem_ext != 0.0:
            new_z -= hem_ext * (1.0 - _s((h - 0.04) / 0.64)) * torso

        if arm > 0.01:
            side = 1 if orig.x >= 0 else -1
            center = _sample_sleeve_center(sleeve_axis, side, abs(orig.x))
            if center is not None:
                cy, cz = center
                dy, dz = orig.y - cy, orig.z - cz
                rad = max(0.028, (dy * dy + dz * dz) ** 0.5)
                # Smooth longitudinal sleeve puff tapering gently at shoulder and cuff
                local_pad = sleeve_pad * (0.65 + 0.35 * _s((abs(orig.x) - arm_thresh) / 0.10))
                if cuff_cinch_start is not None and abs(orig.x) > cuff_cinch_start:
                    ct = _s((abs(orig.x) - cuff_cinch_start) / 0.075)
                    local_pad = local_pad * (1.0 - ct) - cuff_cinch_amount * ct
                radial_scale = max(0.84, (rad + local_pad * arm) / rad)
                new_y = cy + dy * radial_scale
                new_z = cz + dz * radial_scale
            else:
                new_y += (sleeve_pad if orig.y >= 0 else -sleeve_pad) * arm

        v.co = Vector((new_x, new_y, new_z))
    clothes.data.update()
    if smooth_passes > 0:
        _smooth_shoulder_and_sleeves(clothes, passes=smooth_passes, factor=0.36, min_x=0.14)


def _ordered_loop(verts_set) -> list:
    if not verts_set:
        return []
    first = next(iter(verts_set))
    ring = [first]
    prev = None
    while True:
        choices = [
            e.other_vert(ring[-1])
            for e in ring[-1].link_edges
            if e.is_boundary and e.other_vert(ring[-1]) in verts_set and e.other_vert(ring[-1]) != prev
        ]
        if not choices:
            break
        nxt = choices[0]
        if nxt == first or len(ring) > len(verts_set):
            break
        prev = ring[-1]
        ring.append(nxt)
    return ring


def _find_boundary_loops(bm) -> list[list]:
    visited = set()
    loops = []
    for e in bm.edges:
        if not e.is_boundary:
            continue
        v0 = e.verts[0]
        if v0 in visited:
            continue
        comp = set()
        stack = [v0]
        while stack:
            cur = stack.pop()
            if cur in comp:
                continue
            comp.add(cur)
            for le in cur.link_edges:
                if le.is_boundary:
                    ov = le.other_vert(cur)
                    if ov not in comp:
                        stack.append(ov)
        visited.update(comp)
        ordered = _ordered_loop(comp)
        if len(ordered) >= 6:
            loops.append(ordered)
    return loops


def _setup_bmesh_context(clothes):
    import bmesh
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree

    bm = bmesh.new()
    bm.from_mesh(clothes.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    orig_verts = list(bm.verts)
    orig_set = set(orig_verts)
    kd = KDTree(len(orig_verts))
    for i, v in enumerate(orig_verts):
        kd.insert(v.co, i)
    kd.balance()
    surface = BVHTree.FromBMesh(bm)
    deform = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.active
    return bm, orig_verts, orig_set, kd, surface, deform, uv


def _new_weighted_vert(bm, point, orig_verts, kd, deform, weight_source=None):
    from mathutils import Vector

    nv = bm.verts.new(Vector(point))
    if weight_source is None:
        _, idx, _ = kd.find(nv.co)
        weight_source = orig_verts[idx]
    for grp, w in weight_source[deform].items():
        nv[deform][grp] = w
    return nv


def _surface_front(surface, x: float, z: float, offset: float = 0.005):
    from mathutils import Vector

    hit, hit_norm, _, _ = surface.ray_cast(Vector((x, -2.0, z)), Vector((0.0, 1.0, 0.0)))
    if hit is None or hit.y >= 0.0 or (hit_norm is not None and hit_norm.y > -0.15):
        nearest, n_norm, _, _ = surface.find_nearest(Vector((x, -0.16, z)), 0.14)
        if nearest is not None and nearest.y < 0.0 and (n_norm is None or n_norm.y <= -0.05):
            hit = nearest
        else:
            return None
    return Vector((x, hit.y - offset, z))


def _add_surface_strip(bm, surface, orig_verts, kd, deform, points, width: float, mat_idx: int,
                       offset: float = 0.004, step_m: float = 0.012):
    from mathutils import Vector

    valid = [Vector(p) for p in points if p is not None]
    for a, b in zip(valid, valid[1:]):
        seg = b - a
        length = seg.length
        if length < 1e-5:
            continue
        perp = Vector((width * 0.5, 0.0, 0.0)) if abs(seg.z) >= abs(seg.x) else Vector((0.0, 0.0, width * 0.5))
        steps = max(1, int(length / step_m))
        prev_l = prev_r = None
        for i in range(steps + 1):
            c = a.lerp(b, i / steps)
            pl = _surface_front(surface, (c - perp).x, (c - perp).z, offset)
            pr = _surface_front(surface, (c + perp).x, (c + perp).z, offset)
            if pl is None or pr is None:
                prev_l = prev_r = None
                continue
            vl = _new_weighted_vert(bm, pl, orig_verts, kd, deform)
            vr = _new_weighted_vert(bm, pr, orig_verts, kd, deform)
            if prev_l is not None and prev_r is not None:
                if max((vl.co - prev_l.co).length, (vr.co - prev_r.co).length, (vl.co - vr.co).length) <= 0.055:
                    try:
                        f = bm.faces.new((prev_l, prev_r, vr, vl))
                        f.material_index = mat_idx
                    except ValueError:
                        pass
            prev_l, prev_r = vl, vr


def _add_front_button(bm, surface, orig_verts, kd, deform, x: float, z: float, mat_idx: int,
                      radius: float = 0.0075, offset: float = 0.009):
    from mathutils import Vector

    center = _surface_front(surface, x, z, offset)
    if center is None:
        return
    ring_f = []
    ring_b = []
    n_seg = 10
    for i in range(n_seg):
        ang = 2.0 * pi * i / n_seg
        dx = radius * cos(ang)
        dz = radius * sin(ang)
        ring_f.append(_new_weighted_vert(bm, center + Vector((dx, -0.0025, dz)), orig_verts, kd, deform))
        ring_b.append(_new_weighted_vert(bm, center + Vector((dx * 1.05, 0.003, dz * 1.05)), orig_verts, kd, deform))
    try:
        cap = bm.faces.new(ring_f)
        cap.material_index = mat_idx
        for i in range(n_seg):
            j = (i + 1) % n_seg
            side = bm.faces.new((ring_b[i], ring_b[j], ring_f[j], ring_f[i]))
            side.material_index = mat_idx
    except ValueError:
        pass


def _extrude_connected_band(bm, loop_verts, orig_verts, kd, deform, uv, steps: list[tuple[float, float, float]],
                            mat_idx: int, center_xy=None):
    from mathutils import Vector

    if len(loop_verts) < 6:
        return loop_verts
    if center_xy is None:
        cx = sum(v.co.x for v in loop_verts) / len(loop_verts)
        cy = sum(v.co.y for v in loop_verts) / len(loop_verts)
    else:
        cx, cy = center_xy
    ring = list(loop_verts)
    n = len(ring)
    for radial_exp, dz, pull in steps:
        nxt_ring = []
        for v in ring:
            rad_vec = Vector((v.co.x - cx, v.co.y - cy, 0.0))
            r_len = rad_vec.length
            r_dir = rad_vec / r_len if r_len > 1e-6 else Vector((0.0, 1.0, 0.0))
            new_pt = v.co + r_dir * radial_exp + Vector((0.0, 0.0, dz))
            if pull != 0.0:
                new_pt.x = cx + (new_pt.x - cx) * (1.0 - pull)
                new_pt.y = cy + (new_pt.y - cy) * (1.0 - pull)
            nxt_ring.append(_new_weighted_vert(bm, new_pt, orig_verts, kd, deform, weight_source=v))
        for i in range(n):
            j = (i + 1) % n
            try:
                f = bm.faces.new((ring[i], ring[j], nxt_ring[j], nxt_ring[i]))
                f.material_index = mat_idx
                if uv is not None:
                    for lp, c_uv in zip(f.loops, ((i / n, 0.0), ((i + 1) / n, 0.0), ((i + 1) / n, 1.0), (i / n, 1.0))):
                        lp[uv].uv = c_uv
            except ValueError:
                pass
        ring = nxt_ring
    return ring


def _color_rib_zones(bm, hem_z: float, neck_z: float, rib_mat_idx: int, *,
                     hem_band_m: float = 0.055, cuff_x_thresh: float = 0.455, collar_z_thresh: float | None = None):
    for f in bm.faces:
        c = f.calc_center_median()
        if c.z < hem_z + hem_band_m and abs(c.x) < 0.34:
            f.material_index = rib_mat_idx
        elif abs(c.x) > cuff_x_thresh:
            f.material_index = rib_mat_idx
        elif collar_z_thresh is not None and c.z > collar_z_thresh and abs(c.x) < 0.13:
            f.material_index = rib_mat_idx


def _finalize_bmesh(bm, clothes, orig_set):
    import bmesh

    alive_orig = {v for v in orig_set if v.is_valid}
    bad = [
        f for f in list(bm.faces)
        if not all(v in alive_orig for v in f.verts)
        and any(e.calc_length() > 0.058 for e in f.edges)
    ]
    if bad:
        bmesh.ops.delete(bm, geom=bad, context='FACES')
    for _ in range(3):
        long_e = [e for e in bm.edges if e.calc_length() > 0.052]
        if not long_e:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_e, cuts=1, use_grid_fill=True)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    front = [f for f in bm.faces if abs(f.calc_center_median().x) < 0.16 and f.calc_center_median().y < -0.06]
    if front and sum(f.normal.y for f in front) > 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    # Ensure EVERY face (especially newly constructed collars/lapels/hoods/pockets) is smooth-shaded
    # and carries valid planar UVs so Three.js PBR cloth shaders never render flat plastic facets!
    uv_layer = bm.loops.layers.uv.active
    for f in bm.faces:
        f.smooth = True
        if uv_layer is not None and not all(v in alive_orig for v in f.verts):
            if all(lp[uv_layer].uv.length_squared < 1e-8 for lp in f.loops):
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv_layer].uv = (co.x * 1.4 + 0.5, co.z * 1.4)
    bm.to_mesh(clothes.data)
    bm.free()
    clothes.data.update()


# ==============================================================================
# 1. HOODIE EVERYDAY — Heavyweight boxy pullover + double-walled hood + kangaroo pouch
# ==============================================================================
def _build_hoodie_structure(clothes, product):
    import bmesh
    from mathutils import Vector
    from .collection_geometry import torso_vertical_bounds

    bm0 = bmesh.new()
    bm0.from_mesh(clothes.data)
    bmesh.ops.subdivide_edges(bm0, edges=list(bm0.edges), cuts=1, use_grid_fill=True)
    bm0.to_mesh(clothes.data)
    bm0.free()
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.028, pad_y=0.021, straightness=0.80,
        waist_x_ratio=0.98, waist_y_ratio=0.92, hem_x_ratio=0.90, hem_y_ratio=0.87,
        hem_ext=0.044, shoulder_drop=0.018,
        sleeve_pad=0.024, cuff_cinch_start=0.445, cuff_cinch_amount=0.008,
        waist_rib_cinch=0.07, blouson_overhang=0.010, smooth_passes=3,
    )

    base_hex = product['colors'][0]['hex']
    rib_mat = _new_material('Hoodie Ribbed Trim', _srgb_to_linear(base_hex, 0.80), roughness=0.93, sheen=0.38)
    hood_mat = _new_material('Hoodie Heavy Fleece', _srgb_to_linear(base_hex, 0.96), roughness=0.92, sheen=0.42)
    pouch_edge_mat = _new_material('Hoodie Pouch Trim', _srgb_to_linear(base_hex, 0.86), roughness=0.92, sheen=0.36)
    dark_mat = _new_material('Hoodie Seam Detail', _srgb_to_linear(base_hex, 0.62), roughness=0.92, sheen=0.18)
    clothes.data.materials.append(rib_mat)
    rib_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(hood_mat)
    hood_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(pouch_edge_mat)
    pouch_edge_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(dark_mat)
    dark_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])

    _color_rib_zones(bm, hem_z, neck_z, rib_idx, hem_band_m=0.056, cuff_x_thresh=0.455)

    loops = _find_boundary_loops(bm)
    neck_loop = max(
        (lp for lp in loops if max(abs(v.co.x) for v in lp) < 0.16 and min(v.co.z for v in lp) > neck_z - 0.16),
        key=lambda lp: sum(v.co.z for v in lp) / len(lp),
        default=None,
    )
    if neck_loop is not None:
        # Soft crossover pullover hood neckline with wide natural resting hood fold across shoulders
        collar_ring = _extrude_connected_band(
            bm, neck_loop, orig_verts, kd, deform, uv,
            [(0.010, 0.018, 0.01), (0.008, 0.016, 0.01)],
            hood_idx,
        )
        cx = sum(v.co.x for v in collar_ring) / len(collar_ring)
        cy = sum(v.co.y for v in collar_ring) / len(collar_ring)
        hood_rings = [collar_ring]
        n = len(collar_ring)
        levels = 10
        for lv in range(1, levels + 1):
            t = lv / levels
            nxt = []
            for v0 in collar_ring:
                ang = atan2(v0.co.y - cy, v0.co.x - cx)
                back_w = _s((sin(ang) + 0.42) / 1.20)
                front_w = 1.0 - back_w
                # Wide soft fleece hood resting smoothly across upper shoulder blades + subtle front cowl
                out_y = (0.095 * sin(pi * t * 0.62) + 0.028 * t) * back_w - 0.012 * sin(pi * t) * front_w
                out_x = (0.082 * sin(pi * t * 0.78)) * (1.0 if v0.co.x >= cx else -1.0) * back_w
                arch_z = (0.036 * sin(pi * t * 0.78) - 0.155 * (t ** 1.38)) * back_w + 0.008 * sin(pi * t) * front_w
                pt = v0.co + Vector((out_x, out_y, arch_z))
                if t > 0.62 and back_w > 0.15:
                    crown_t = (t - 0.62) / 0.38
                    pt.x = cx + (pt.x - cx) * (1.0 - 0.32 * crown_t * back_w)
                nxt.append(_new_weighted_vert(bm, pt, orig_verts, kd, deform, weight_source=v0))
            for i in range(n):
                j = (i + 1) % n
                try:
                    f = bm.faces.new((hood_rings[-1][i], hood_rings[-1][j], nxt[j], nxt[i]))
                    f.material_index = hood_idx
                except ValueError:
                    pass
            hood_rings.append(nxt)
        lip = []
        for v_end in hood_rings[-1]:
            inward = Vector(((cx - v_end.co.x) * 0.12, -0.016, -0.012))
            lip.append(_new_weighted_vert(bm, v_end.co + inward, orig_verts, kd, deform, weight_source=v_end))
        for i in range(n):
            j = (i + 1) % n
            try:
                f = bm.faces.new((hood_rings[-1][i], hood_rings[-1][j], lip[j], lip[i]))
                f.material_index = pouch_edge_idx
            except ValueError:
                pass

    # Sleek low-profile soft fleece Kangaroo Pouch (natural 5.5 mm cushion, soft fleece edges!)
    p_bot = hem_z + 0.060
    p_top = hem_z + 0.232
    nx, nz = 12, 6
    grid_front = []
    grid_base = []
    for iz in range(nz + 1):
        vz = iz / nz
        z = p_bot + (p_top - p_bot) * vz
        half_w = 0.155 - 0.048 * _s((vz - 0.22) / 0.78)
        row_f = []
        row_b = []
        for ix in range(nx + 1):
            ux = (ix / nx) * 2.0 - 1.0
            x = ux * half_w
            base_pt = _surface_front(surface, x, z, 0.0014)
            if base_pt is None:
                row_f.append(None)
                row_b.append(None)
                continue
            bulge = 0.0046 * (1.0 - (ux * ux) * 0.55) * (0.18 + 0.82 * sin(pi * vz)) + 0.0012
            row_f.append(_new_weighted_vert(bm, base_pt + Vector((0.0, -bulge, 0.0)), orig_verts, kd, deform))
            row_b.append(_new_weighted_vert(bm, base_pt, orig_verts, kd, deform))
        grid_front.append(row_f)
        grid_base.append(row_b)

    for iz in range(nz):
        for ix in range(nx):
            v00, v10 = grid_front[iz][ix], grid_front[iz][ix + 1]
            v11, v01 = grid_front[iz + 1][ix + 1], grid_front[iz + 1][ix]
            if all(v is not None for v in (v00, v10, v11, v01)):
                try:
                    f = bm.faces.new((v00, v10, v11, v01))
                    f.material_index = hood_idx
                except ValueError:
                    pass
    for ix in range(nx):
        for iz_edge in (0, nz):
            f0, f1 = grid_front[iz_edge][ix], grid_front[iz_edge][ix + 1]
            b0, b1 = grid_base[iz_edge][ix], grid_base[iz_edge][ix + 1]
            if all(v is not None for v in (f0, f1, b0, b1)):
                try:
                    f = bm.faces.new((b0, b1, f1, f0) if iz_edge == 0 else (f0, f1, b1, b0))
                    f.material_index = pouch_edge_idx
                except ValueError:
                    pass
    for iz in range(nz):
        for ix_edge in (0, nx):
            f0, f1 = grid_front[iz][ix_edge], grid_front[iz + 1][ix_edge]
            b0, b1 = grid_base[iz][ix_edge], grid_base[iz + 1][ix_edge]
            if all(v is not None for v in (f0, f1, b0, b1)):
                try:
                    f = bm.faces.new((b0, f0, f1, b1) if ix_edge == 0 else (f0, b0, b1, f1))
                    f.material_index = dark_idx
                except ValueError:
                    pass

    for side in (-1, 1):
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.026, 0.0, neck_z - 0.052), (side * 0.030, 0.0, neck_z - 0.148)],
            0.0042, dark_idx, offset=0.005,
        )

    _finalize_bmesh(bm, clothes, orig_set)


# ==============================================================================
# 2. BOMBER URBAN — Balanced MA-1 blouson + smooth sleeves + contoured pockets
# ==============================================================================
def _build_bomber_structure(clothes, product):
    import bmesh
    from mathutils import Vector
    from .collection_geometry import torso_vertical_bounds

    bm0 = bmesh.new()
    bm0.from_mesh(clothes.data)
    bmesh.ops.subdivide_edges(bm0, edges=list(bm0.edges), cuts=1, use_grid_fill=True)
    bm0.to_mesh(clothes.data)
    bm0.free()
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.036, pad_y=0.026, straightness=0.82,
        waist_x_ratio=0.99, waist_y_ratio=0.94, hem_x_ratio=0.85, hem_y_ratio=0.84,
        hem_ext=0.012, shoulder_drop=0.010,
        sleeve_pad=0.030, cuff_cinch_start=0.440, cuff_cinch_amount=0.010,
        waist_rib_cinch=0.14, blouson_overhang=0.018, smooth_passes=6,
    )

    base_hex = product['colors'][0]['hex']
    rib_mat = _new_material('Bomber Matte Rib', _srgb_to_linear(base_hex, 0.58), roughness=0.92, sheen=0.28)
    metal_mat = _new_material('Bomber Brass Zipper', (0.64, 0.56, 0.36, 1.0), roughness=0.28, metallic=0.88, sheen=0.0)
    orange_mat = _new_material('Bomber Orange Lining', _srgb_to_linear('#e85d1a', 1.0), roughness=0.48, sheen=0.20)
    flap_mat = _new_material('Bomber Pocket Nylon', _srgb_to_linear(base_hex, 0.94), roughness=0.54, sheen=0.24)
    slit_mat = _new_material('Bomber Pocket Slit', _srgb_to_linear(base_hex, 0.48), roughness=0.72, sheen=0.10)
    clothes.data.materials.append(rib_mat)
    rib_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(metal_mat)
    metal_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(orange_mat)
    orange_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(flap_mat)
    flap_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(slit_mat)
    slit_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])

    _color_rib_zones(bm, hem_z, neck_z, rib_idx, hem_band_m=0.056, cuff_x_thresh=0.448)

    loops = _find_boundary_loops(bm)
    neck_loop = max(
        (lp for lp in loops if max(abs(v.co.x) for v in lp) < 0.16 and min(v.co.z for v in lp) > neck_z - 0.16),
        key=lambda lp: sum(v.co.z for v in lp) / len(lp),
        default=None,
    )
    if neck_loop is not None:
        top_collar = _extrude_connected_band(
            bm, neck_loop, orig_verts, kd, deform, uv,
            [(0.004, 0.015, 0.04), (0.001, 0.014, 0.06)],
            rib_idx,
        )
        _extrude_connected_band(
            bm, top_collar, orig_verts, kd, deform, uv,
            [(-0.004, -0.003, 0.02), (-0.002, -0.022, 0.0)],
            orange_idx,
        )

    z_top = neck_z - 0.056
    z_bot = hem_z + 0.014
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(0.0, 0.0, z_top), (0.0, 0.0, z_bot)], 0.0085, metal_idx, offset=0.0038, step_m=0.010)
    for sx in (-0.008, 0.008):
        _add_surface_strip(bm, surface, orig_verts, kd, deform, [(sx, 0.0, z_top), (sx, 0.0, z_bot)], 0.0045, rib_idx, offset=0.0026, step_m=0.012)
    pull = _surface_front(surface, 0.0, z_top - 0.024, 0.0075)
    if pull is not None:
        pverts = [
            _new_weighted_vert(bm, pull + Vector((-0.004, 0.0, 0.008)), orig_verts, kd, deform),
            _new_weighted_vert(bm, pull + Vector((0.004, 0.0, 0.008)), orig_verts, kd, deform),
            _new_weighted_vert(bm, pull + Vector((0.0035, 0.0, -0.014)), orig_verts, kd, deform),
            _new_weighted_vert(bm, pull + Vector((-0.0035, 0.0, -0.014)), orig_verts, kd, deform),
        ]
        try:
            f = bm.faces.new(pverts)
            f.material_index = metal_idx
        except ValueError:
            pass

    # Soft surface-contoured slanted MA-1 flap pockets (flush, non-rigid!)
    for side in (-1, 1):
        x_in, x_out = side * 0.098, side * 0.165
        z_hi, z_lo = hem_z + 0.245, hem_z + 0.140
        _add_surface_strip(bm, surface, orig_verts, kd, deform, [(x_in, 0.0, z_hi), (x_out, 0.0, z_lo)], 0.0045, slit_idx, offset=0.0024)
        p_grid = []
        for r in range(5):
            vr = r / 4.0
            row = []
            for c in range(3):
                vc = c / 2.0
                px = x_in * (1.0 - vr) + x_out * vr + side * (-0.015 * vc)
                pz = z_hi * (1.0 - vr) + z_lo * vr + (0.015 * (1.0 - vc) - 0.012 * vc)
                off = 0.0022 + 0.0020 * vc * sin(pi * vr)
                pt = _surface_front(surface, px, pz, off)
                row.append(_new_weighted_vert(bm, pt, orig_verts, kd, deform) if pt is not None else None)
            p_grid.append(row)
        for r in range(4):
            for c in range(2):
                quad = (p_grid[r][c], p_grid[r][c + 1], p_grid[r + 1][c + 1], p_grid[r + 1][c])
                if all(v is not None for v in quad):
                    try:
                        f = bm.faces.new(quad)
                        f.material_index = flap_idx
                    except ValueError:
                        pass
        _add_front_button(bm, surface, orig_verts, kd, deform, side * 0.124, hem_z + 0.195, metal_idx, radius=0.0045, offset=0.0060)

    # Flush surface-conformed upper-left sleeve utility pocket
    sleeve_faces = [
        f for f in bm.faces
        if all(v in orig_set for v in f.verts)
        and 0.255 < f.calc_center_median().x < 0.345
        and f.calc_center_median().y < -0.02
        and neck_z - 0.24 < f.calc_center_median().z < neck_z - 0.10
        and f.normal.y < -0.25
    ]
    if sleeve_faces:
        res = bmesh.ops.extrude_face_region(bm, geom=sleeve_faces)
        ext_verts = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
        ext_faces = [g for g in res['geom'] if isinstance(g, bmesh.types.BMFace)]
        for v in ext_verts:
            n = v.normal if v.normal.length > 1e-6 else Vector((0.0, -1.0, 0.0))
            v.co += n.normalized() * 0.0032
        for f in ext_faces:
            f.material_index = flap_idx
        bmesh.ops.delete(bm, geom=sleeve_faces, context='FACES_ONLY')

    _finalize_bmesh(bm, clothes, orig_set)


# ==============================================================================
# 3. DENIM HERITAGE — True Levi's Type III Trucker (native buttons stripped!)
# ==============================================================================
def _strip_native_shirt_buttons(clothes):
    """Remove disconnected native dress-shirt placket & collar-tip buttons from elvs_male_shirt_untucked_bd1."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(clothes.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    to_delete = []
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        comp = []
        while stack:
            cur = stack.pop()
            if cur.index in visited:
                continue
            visited.add(cur.index)
            comp.append(cur)
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in visited:
                    stack.append(o)
        if len(comp) <= 110:
            avg_x = sum(p.co.x for p in comp) / len(comp)
            # Strip center placket buttons/buttonholes & collar-tip buttons; keep wrist cuff buttons (|x| > 0.38)
            if abs(avg_x) < 0.12:
                to_delete.extend(comp)
    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context='VERTS')
    bm.to_mesh(clothes.data)
    bm.free()
    clothes.data.update()


def _build_denim_structure(clothes, product):
    from .collection_geometry import torso_vertical_bounds

    _strip_native_shirt_buttons(clothes)

    coords = [v.co.copy() for v in clothes.data.vertices]
    hem_z, neck_z = torso_vertical_bounds(coords)
    target_hem = hem_z + 0.072  # crops curved 84.5 cm shirt tail cleanly to 91.7 cm straight trucker waist
    upper_back_pts = [p.y for p in coords if abs(p.x) < 0.16 and target_hem + 0.12 <= p.z <= target_hem + 0.28 and p.y > 0.0]
    back_y_cap = (max(upper_back_pts) + 0.006) if upper_back_pts else 0.130
    for v, orig in zip(clothes.data.vertices, coords):
        if abs(orig.x) < 0.26 and orig.z < target_hem + 0.12:
            if orig.z < target_hem:
                v.co.z = target_hem + (orig.z - hem_z) * 0.08
                blend = 1.0
            else:
                t = (orig.z - target_hem) / 0.12
                v.co.z = target_hem + 0.006 * (1.0 - t) + (orig.z - target_hem) * 0.95
                blend = (1.0 - t) ** 1.4
            if orig.y > back_y_cap:
                v.co.y = orig.y - (orig.y - back_y_cap) * 0.88 * blend
        # Relax spread collar slightly at front throat so collar lies crisp like a Type III trucker
        if orig.z > neck_z - 0.10 and orig.y < -0.02 and abs(orig.x) < 0.10:
            ct = _s((orig.z - (neck_z - 0.10)) / 0.10)
            v.co.y -= 0.004 * ct
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.022, pad_y=0.017, straightness=0.78,
        waist_x_ratio=0.95, waist_y_ratio=0.90, hem_x_ratio=0.95, hem_y_ratio=0.89,
        hem_ext=0.0, shoulder_drop=0.003,
        sleeve_pad=0.018, cuff_cinch_start=0.455, cuff_cinch_amount=0.005,
        arm_thresh=0.21, smooth_passes=2,
    )

    base_hex = product['colors'][0]['hex']
    stitch_mat = _new_material('Denim Hairline Topstitch', _srgb_to_linear('#9a7c58', 1.0), roughness=0.90, sheen=0.08)
    bronze_mat = _new_material('Denim Antique Bronze Button', (0.48, 0.36, 0.22, 1.0), roughness=0.34, metallic=0.82, sheen=0.0)
    pocket_mat = _new_material('Denim Pocket Panel', _srgb_to_linear(base_hex, 0.94), roughness=0.86, sheen=0.18)
    slit_mat = _new_material('Denim Welt Slit', _srgb_to_linear(base_hex, 0.65), roughness=0.88, sheen=0.10)
    clothes.data.materials.append(stitch_mat)
    stitch_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(bronze_mat)
    bronze_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(pocket_mat)
    pocket_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(slit_mat)
    slit_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])

    yoke_z = neck_z - 0.165
    # Subtle hairline topstitching (flush 1.6 mm, width 1.4 mm — NOT thick raised wires!)
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(-0.188, 0.0, yoke_z), (0.188, 0.0, yoke_z)], 0.0014, stitch_idx, offset=0.0016)
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(-0.192, 0.0, hem_z + 0.042), (0.192, 0.0, hem_z + 0.042)], 0.0015, stitch_idx, offset=0.0016)

    for side in (-1, 1):
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.068, 0.0, yoke_z), (side * 0.054, 0.0, hem_z + 0.042)],
            0.0013, stitch_idx, offset=0.0016,
        )
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.138, 0.0, yoke_z), (side * 0.110, 0.0, hem_z + 0.042)],
            0.0013, stitch_idx, offset=0.0016,
        )
        # Flat, crisp Type III pointed-flap chest pockets (flush 2.4 mm — zero puffiness!)
        cx = side * 0.102
        pw = 0.048
        ptop = yoke_z - 0.004
        pbot = yoke_z - 0.112
        flap_tip = yoke_z - 0.046
        pg = []
        for iz in range(4):
            z = ptop - (ptop - pbot) * (iz / 3.0)
            row = []
            for ix in range(4):
                x = cx - pw + (2.0 * pw) * (ix / 3.0)
                pt = _surface_front(surface, x, z, 0.0024)
                row.append(_new_weighted_vert(bm, pt, orig_verts, kd, deform) if pt is not None else None)
            pg.append(row)
        for iz in range(3):
            for ix in range(3):
                q = (pg[iz][ix], pg[iz][ix + 1], pg[iz + 1][ix + 1], pg[iz + 1][ix])
                if all(v is not None for v in q):
                    try:
                        f = bm.faces.new(q)
                        f.material_index = pocket_idx
                    except ValueError:
                        pass
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(cx - pw, 0.0, ptop), (cx + pw, 0.0, ptop), (cx + pw, 0.0, ptop - 0.024),
             (cx, 0.0, flap_tip), (cx - pw, 0.0, ptop - 0.024), (cx - pw, 0.0, ptop)],
            0.0014, stitch_idx, offset=0.0036,
        )
        _add_front_button(bm, surface, orig_verts, kd, deform, cx, ptop - 0.027, bronze_idx, radius=0.0055, offset=0.0058)
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.142, 0.0, hem_z + 0.188), (side * 0.152, 0.0, hem_z + 0.075)],
            0.0028, slit_idx, offset=0.0020,
        )

    for i in range(5):
        bz = neck_z - 0.145 - i * max(0.068, (neck_z - hem_z - 0.21) / 4.2)
        _add_front_button(bm, surface, orig_verts, kd, deform, 0.0, bz, bronze_idx, radius=0.0068, offset=0.0062)

    _finalize_bmesh(bm, clothes, orig_set)


# ==============================================================================
# 4. BLAZER MODERN TAILORING — True Connected 3D Suit Collar + Gorge + Notched Lapels
# ==============================================================================
def _build_blazer_structure(clothes, product):
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from .collection_geometry import torso_vertical_bounds

    bm0 = bmesh.new()
    bm0.from_mesh(clothes.data)
    bmesh.ops.subdivide_edges(bm0, edges=list(bm0.edges), cuts=1, use_grid_fill=True)
    bm0.to_mesh(clothes.data)
    bm0.free()
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.028, pad_y=0.020, straightness=0.78,
        waist_x_ratio=0.95, waist_y_ratio=0.91, hem_x_ratio=0.97, hem_y_ratio=0.91,
        hem_ext=0.082, shoulder_drop=0.0, shoulder_lift=0.013,
        sleeve_pad=0.018, waist_suppress=0.025, smooth_passes=3,
    )

    base_hex = product['colors'][0]['hex']
    # Reuse the actual textured worsted_wool suit material (slot 0) on collar, lapels, and pocket flaps
    # so Three.js renders uniform matte navy wool with ZERO plastic sheen mismatch!
    lapel_idx = 0
    lapel_under_mat = _new_material('Blazer Lapel Shadow', _srgb_to_linear(base_hex, 0.72), roughness=0.86, sheen=0.0)
    welt_mat = _new_material('Blazer Pocket Trim', _srgb_to_linear(base_hex, 0.84), roughness=0.84, sheen=0.0)
    horn_mat = _new_material('Blazer Horn Button', (0.08, 0.07, 0.06, 1.0), roughness=0.32, metallic=0.04, sheen=0.0)
    clothes.data.materials.append(lapel_under_mat)
    under_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(welt_mat)
    welt_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(horn_mat)
    horn_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])
    span = max(1e-6, neck_z - hem_z)
    button_z = hem_z + span * 0.50
    gorge_z = neck_z - 0.125

    def _v_half_width(z: float) -> float:
        t = max(0.0, min(1.0, (z - button_z) / max(1e-6, neck_z - 0.02 - button_z)))
        return 0.005 + 0.066 * (t ** 0.92)

    v_cut_faces = [
        f for f in list(bm.faces)
        if f.calc_center_median().y < -0.02
        and f.calc_center_median().z > button_z
        and abs(f.calc_center_median().x) < _v_half_width(f.calc_center_median().z)
    ]
    if v_cut_faces:
        bmesh.ops.delete(bm, geom=v_cut_faces, context='FACES')
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    from mathutils.kdtree import KDTree as _KDT
    orig_verts = list(bm.verts)
    orig_set = set(orig_verts)
    kd = _KDT(len(orig_verts))
    for _i, _v in enumerate(orig_verts):
        kd.insert(_v.co, _i)
    kd.balance()

    loops = _find_boundary_loops(bm)
    v_neck_loop = max(
        (lp for lp in loops if max(v.co.z for v in lp) > neck_z - 0.12 and max(abs(v.co.x) for v in lp) < 0.18),
        key=lambda lp: len(lp),
        default=None,
    )
    if v_neck_loop is not None:
        for v in v_neck_loop:
            if v.co.y < -0.02 and button_z - 0.010 < v.co.z < neck_z - 0.03:
                side = 1.0 if v.co.x >= 0 else -1.0
                target_x = side * _v_half_width(v.co.z)
                v.co.x = v.co.x * 0.18 + target_x * 0.82

    surface = BVHTree.FromBMesh(bm)

    # 1. Clean low-profile folded back suit collar (strictly behind shoulder line so zero Z-fighting with front lapels!)
    if v_neck_loop is not None:
        n = len(v_neck_loop)
        stand_ring = []
        fold_ring = []
        for v in v_neck_loop:
            if v.co.y >= -0.020 and v.co.z > neck_z - 0.105:
                rad = Vector((v.co.x, v.co.y, 0.0))
                rdir = rad.normalized() if rad.length > 1e-6 else Vector((0.0, 1.0, 0.0))
                s_pt = v.co + rdir * 0.004 + Vector((0.0, 0.0, 0.022))
                f_pt = s_pt + rdir * 0.020 + Vector((0.0, 0.0, -0.020))
                stand_ring.append(_new_weighted_vert(bm, s_pt, orig_verts, kd, deform, weight_source=v))
                fold_ring.append(_new_weighted_vert(bm, f_pt, orig_verts, kd, deform, weight_source=v))
            else:
                stand_ring.append(None)
                fold_ring.append(None)
        for i in range(n):
            j = (i + 1) % n
            if stand_ring[i] is not None and stand_ring[j] is not None:
                try:
                    f1 = bm.faces.new((v_neck_loop[i], v_neck_loop[j], stand_ring[j], stand_ring[i]))
                    f1.material_index = lapel_idx
                    f2 = bm.faces.new((stand_ring[i], stand_ring[j], fold_ring[j], fold_ring[i]))
                    f2.material_index = lapel_idx
                except ValueError:
                    pass

    # 2. Smooth-shaded textured wool 3D Notched Lapels (same suit wool fabric, sleek 4.5 mm tailored roll, zero plastic glare!)
    for side in (-1, 1):
        # Upper collar leaf (gorge_z + 0.010 .. neck_z - 0.030)
        u_steps = 6
        u_in, u_mid, u_out, u_ret = [], [], [], []
        for i in range(u_steps + 1):
            t = i / u_steps
            z = (gorge_z + 0.010) + (neck_z - 0.030 - (gorge_z + 0.010)) * t
            ix = side * _v_half_width(z)
            lw = 0.044 * (1.0 - 0.34 * t)
            mx = ix + side * (lw * 0.48)
            ox = ix + side * lw
            p_in = _surface_front(surface, ix, z, 0.0022)
            p_mid = _surface_front(surface, mx, z, 0.0052)
            p_out = _surface_front(surface, ox, z, 0.0040)
            p_ret = _surface_front(surface, ox + side * 0.001, z, 0.0010)
            for arr, pt in ((u_in, p_in), (u_mid, p_mid), (u_out, p_out), (u_ret, p_ret)):
                arr.append(_new_weighted_vert(bm, pt, orig_verts, kd, deform) if pt is not None else None)
        for i in range(u_steps):
            for a0, a1, b0, b1, midx in (
                (u_in[i], u_in[i + 1], u_mid[i], u_mid[i + 1], lapel_idx),
                (u_mid[i], u_mid[i + 1], u_out[i], u_out[i + 1], lapel_idx),
                (u_out[i], u_out[i + 1], u_ret[i], u_ret[i + 1], under_idx),
            ):
                if all(v is not None for v in (a0, a1, b0, b1)):
                    try:
                        quad = (a0, b0, b1, a1) if side > 0 else (a0, a1, b1, b0)
                        f = bm.faces.new(quad)
                        f.material_index = midx
                    except ValueError:
                        pass
        if all(v is not None for v in (u_in[0], u_mid[0], u_out[0], u_ret[0])):
            try:
                f = bm.faces.new((u_in[0], u_ret[0], u_out[0], u_mid[0]) if side > 0 else (u_in[0], u_mid[0], u_out[0], u_ret[0]))
                f.material_index = under_idx
            except ValueError:
                pass

        # Main lower Notched Lapel wing (button_z -> sharp tailored notch peak at gorge_z)
        l_steps = 16
        l_in, l_roll, l_out, l_ret = [], [], [], []
        for i in range(l_steps + 1):
            t = i / l_steps
            z = button_z + (gorge_z + 0.001 - button_z) * t
            ix = side * _v_half_width(z)
            if t <= 0.88:
                u = t / 0.88
                lw = 0.006 + 0.058 * (u ** 0.72)
            else:
                u = (t - 0.88) / 0.12
                lw = 0.064 * (1.0 - 0.62 * u)
            rx = ix + side * (lw * 0.38)
            ox = ix + side * lw
            roll_h = 0.0018 + 0.0044 * _s(t / 0.24)
            edge_h = 0.0015 + 0.0034 * _s(t / 0.24)
            p_in = _surface_front(surface, ix, z, 0.0018)
            p_roll = _surface_front(surface, rx, z, roll_h)
            p_out = _surface_front(surface, ox, z, edge_h)
            p_ret = _surface_front(surface, ox + side * 0.001, z, 0.0009)
            for arr, pt in ((l_in, p_in), (l_roll, p_roll), (l_out, p_out), (l_ret, p_ret)):
                arr.append(_new_weighted_vert(bm, pt, orig_verts, kd, deform) if pt is not None else None)
        for i in range(l_steps):
            for a0, a1, b0, b1, midx in (
                (l_in[i], l_in[i + 1], l_roll[i], l_roll[i + 1], lapel_idx),
                (l_roll[i], l_roll[i + 1], l_out[i], l_out[i + 1], lapel_idx),
                (l_out[i], l_out[i + 1], l_ret[i], l_ret[i + 1], under_idx),
            ):
                if all(v is not None for v in (a0, a1, b0, b1)):
                    try:
                        quad = (a0, b0, b1, a1) if side > 0 else (a0, a1, b1, b0)
                        f = bm.faces.new(quad)
                        f.material_index = midx
                    except ValueError:
                        pass
        if all(v is not None for v in (l_in[-1], l_roll[-1], l_out[-1], l_ret[-1])):
            try:
                f = bm.faces.new((l_in[-1], l_roll[-1], l_out[-1], l_ret[-1]))
                f.material_index = under_idx
            except ValueError:
                pass

    # Subtle single-breasted center overlap line from top button to hem
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(-0.010, 0.0, button_z), (-0.010, 0.0, hem_z + 0.010)], 0.0020, under_idx, offset=0.0018)

    _add_front_button(bm, surface, orig_verts, kd, deform, 0.0, button_z - 0.012, horn_idx, radius=0.0080, offset=0.0048)
    _add_front_button(bm, surface, orig_verts, kd, deform, 0.0, button_z - 0.100, horn_idx, radius=0.0080, offset=0.0048)

    # Flush angled left-chest barchetta welt pocket + 2 tailored wool hip flap pockets
    _add_surface_strip(
        bm, surface, orig_verts, kd, deform,
        [(0.072, 0.0, neck_z - 0.200), (0.142, 0.0, neck_z - 0.188)],
        0.009, welt_idx, offset=0.0022,
    )
    for side in (-1, 1):
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.068, 0.0, hem_z + 0.182), (side * 0.162, 0.0, hem_z + 0.182)],
            0.0028, under_idx, offset=0.0018,
        )
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.068, 0.0, hem_z + 0.168), (side * 0.162, 0.0, hem_z + 0.168)],
            0.024, lapel_idx, offset=0.0024,
        )

    _finalize_bmesh(bm, clothes, orig_set)


# ==============================================================================
# 5. CARDIGAN CLASSIC — Soft draped hip-length ribbed knit + continuous collar-to-placket
# ==============================================================================
def _build_cardigan_structure(clothes, product):
    import bmesh
    from mathutils.bvhtree import BVHTree
    from .collection_geometry import torso_vertical_bounds

    bm0 = bmesh.new()
    bm0.from_mesh(clothes.data)
    bmesh.ops.subdivide_edges(bm0, edges=list(bm0.edges), cuts=1, use_grid_fill=True)
    bm0.to_mesh(clothes.data)
    bm0.free()
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.015, pad_y=0.012, straightness=0.58,
        waist_x_ratio=0.94, waist_y_ratio=0.89, hem_x_ratio=0.92, hem_y_ratio=0.88,
        hem_ext=0.042, shoulder_drop=0.006,
        sleeve_pad=0.013, cuff_cinch_start=0.455, cuff_cinch_amount=0.005,
        waist_rib_cinch=0.04, smooth_passes=2,
    )

    base_hex = product['colors'][0]['hex']
    rib_mat = _new_material('Cardigan Rib Trim', _srgb_to_linear(base_hex, 0.88), roughness=0.88, sheen=0.40)
    placket_mat = _new_material('Cardigan Placket Knit', _srgb_to_linear(base_hex, 0.94), roughness=0.86, sheen=0.38)
    seam_mat = _new_material('Cardigan Placket Seam', _srgb_to_linear(base_hex, 0.72), roughness=0.88, sheen=0.25)
    btn_mat = _new_material('Cardigan Glossy Red Button', _srgb_to_linear(base_hex, 0.64), roughness=0.22, metallic=0.04, sheen=0.0)
    clothes.data.materials.append(rib_mat)
    rib_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(placket_mat)
    placket_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(seam_mat)
    seam_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(btn_mat)
    btn_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])

    _color_rib_zones(bm, hem_z, neck_z, rib_idx, hem_band_m=0.044, cuff_x_thresh=0.455)

    for v in orig_verts:
        if v.co.y < -0.02 and abs(v.co.x) < 0.080 and v.co.z > neck_z - 0.13:
            front = _s((-0.02 - v.co.y) / 0.05)
            center = max(0.0, 1.0 - abs(v.co.x) / 0.080)
            v.co.z -= 0.028 * front * center

    surface = BVHTree.FromBMesh(bm)

    # Slim flat-lying folded polo knit collar flowing directly into the continuous button placket
    loops = _find_boundary_loops(bm)
    neck_loop = max(
        (lp for lp in loops if max(abs(v.co.x) for v in lp) < 0.16 and min(v.co.z for v in lp) > neck_z - 0.18),
        key=lambda lp: sum(v.co.z for v in lp) / len(lp),
        default=None,
    )
    if neck_loop is not None:
        _extrude_connected_band(
            bm, neck_loop, orig_verts, kd, deform, uv,
            [(0.005, 0.017, 0.01), (0.024, -0.020, 0.0)],
            placket_idx,
        )

    # Continuous center button placket starting cleanly right at collar throat down to hem!
    p_top = neck_z - 0.056
    p_bot = hem_z + 0.008
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(0.0, 0.0, p_top), (0.0, 0.0, p_bot)], 0.025, placket_idx, offset=0.0022, step_m=0.010)
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(-0.0125, 0.0, p_top), (-0.0125, 0.0, p_bot)], 0.0016, seam_idx, offset=0.0026)
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(0.0125, 0.0, p_top), (0.0125, 0.0, p_bot)], 0.0016, seam_idx, offset=0.0026)
    for i in range(6):
        bz = p_top - 0.032 - i * max(0.068, (p_top - p_bot - 0.065) / 5.1)
        _add_front_button(bm, surface, orig_verts, kd, deform, 0.0, bz, btn_idx, radius=0.0072, offset=0.0055)

    _finalize_bmesh(bm, clothes, orig_set)


# ==============================================================================
# 6. WINDBREAKER COLORBLOCK — Sleek athletic nylon shell + razor-sharp hem & collar
# ==============================================================================
def _build_windbreaker_structure(clothes, product):
    import bmesh
    from .collection_geometry import torso_vertical_bounds

    bm0 = bmesh.new()
    bm0.from_mesh(clothes.data)
    bmesh.ops.subdivide_edges(bm0, edges=list(bm0.edges), cuts=1, use_grid_fill=True)
    bm0.to_mesh(clothes.data)
    bm0.free()
    clothes.data.update()

    _sculpt_jacket_loft(
        clothes,
        pad_x=0.025, pad_y=0.018, straightness=0.78,
        waist_x_ratio=0.96, waist_y_ratio=0.91, hem_x_ratio=0.90, hem_y_ratio=0.86,
        hem_ext=0.038, shoulder_drop=0.010,
        sleeve_pad=0.022, cuff_cinch_start=0.448, cuff_cinch_amount=0.011,
        waist_rib_cinch=0.08, blouson_overhang=0.008, smooth_passes=2,
    )

    emerald_trim = _new_material('Windbreaker Emerald Trim', _srgb_to_linear('#005c43', 1.0), roughness=0.54, sheen=0.22)
    zip_mat = _new_material('Windbreaker Metal Zipper', (0.76, 0.78, 0.80, 1.0), roughness=0.24, metallic=0.88, sheen=0.0)
    dark_welt = _new_material('Windbreaker Pocket Welt', _srgb_to_linear('#004732', 1.0), roughness=0.58, sheen=0.14)
    clothes.data.materials.append(emerald_trim)
    trim_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(zip_mat)
    zip_idx = len(clothes.data.materials) - 1
    clothes.data.materials.append(dark_welt)
    welt_idx = len(clothes.data.materials) - 1

    bm, orig_verts, orig_set, kd, surface, deform, uv = _setup_bmesh_context(clothes)
    hem_z, neck_z = torso_vertical_bounds([v.co for v in orig_verts])

    # Only assign trim_idx to elastic wrist cuffs (hem trim band is baked razor-straight in 1024x1024 texture!)
    for f in bm.faces:
        if abs(f.calc_center_median().x) > 0.454:
            f.material_index = trim_idx

    loops = _find_boundary_loops(bm)
    neck_loop = max(
        (lp for lp in loops if max(abs(v.co.x) for v in lp) < 0.16 and min(v.co.z for v in lp) > neck_z - 0.16),
        key=lambda lp: sum(v.co.z for v in lp) / len(lp),
        default=None,
    )
    if neck_loop is not None:
        _extrude_connected_band(
            bm, neck_loop, orig_verts, kd, deform, uv,
            [(0.003, 0.021, 0.06), (0.001, 0.023, 0.08)],
            trim_idx,
        )

    z_top = neck_z + 0.010
    z_bot = hem_z + 0.010
    _add_surface_strip(bm, surface, orig_verts, kd, deform, [(0.0, 0.0, z_top), (0.0, 0.0, z_bot)], 0.0075, zip_idx, offset=0.0036, step_m=0.010)
    for side in (-1, 1):
        _add_surface_strip(
            bm, surface, orig_verts, kd, deform,
            [(side * 0.105, 0.0, hem_z + 0.220), (side * 0.158, 0.0, hem_z + 0.115)],
            0.0085, welt_idx, offset=0.0030,
        )

    _finalize_bmesh(bm, clothes, orig_set)


def build_studio_jacket(clothes, human, product, dependencies=()):
    """Build dedicated structural geometry + PBR materials + zero-penetration for any of the 6 Studio jackets."""
    import bpy
    from .collection_geometry import enforce_zero_penetration
    from .fabric_materials import apply_fabric_material

    pid = product['product_id']
    fabric = apply_fabric_material(clothes, product, dependencies)

    if pid == 'studio-jacket-hoodie':
        _build_hoodie_structure(clothes, product)
    elif pid == 'studio-jacket-bomber':
        _build_bomber_structure(clothes, product)
    elif pid == 'studio-jacket-denim':
        _build_denim_structure(clothes, product)
    elif pid == 'studio-jacket-blazer':
        _build_blazer_structure(clothes, product)
    elif pid == 'studio-jacket-cardigan':
        _build_cardigan_structure(clothes, product)
    elif pid == 'studio-jacket-windbreaker':
        _build_windbreaker_structure(clothes, product)
    else:
        raise ValueError(f'Unsupported jacket builder product: {pid}')

    print_ref = product.get('visual_material', {}).get('print_reference')
    if print_ref:
        from .fabric_materials import apply_front_print
        apply_front_print(clothes, clothes.data.materials[0], product['colors'][0]['hex'], print_ref)

    if pid == 'studio-jacket-windbreaker':
        from .fabric_materials import project_windbreaker_colorblock_uv
        project_windbreaker_colorblock_uv(clothes)

    zero_pen = enforce_zero_penetration(clothes, human, min_clearance_m=0.013, max_push_m=0.075, smooth_passes=4, is_pants=False)

    if len(clothes.data.vertices) <= 18000:
        thickness_map = {
            'studio-jacket-bomber': 0.0028,
            'studio-jacket-hoodie': 0.0026,
            'studio-jacket-denim': 0.0024,
            'studio-jacket-blazer': 0.0022,
            'studio-jacket-cardigan': 0.0018,
            'studio-jacket-windbreaker': 0.0020,
        }
        mod = clothes.modifiers.new(name='VTO_ShellThickness', type='SOLIDIFY')
        mod.thickness = thickness_map.get(pid, 0.0028)
        mod.offset = 1.0
        mod.use_rim = True
        mod.use_even_offset = False
        mod.use_quality_normals = False
        bpy.ops.object.select_all(action='DESELECT')
        clothes.select_set(True)
        bpy.context.view_layer.objects.active = clothes
        try:
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        except Exception:
            pass
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as exc:
            print(f'Warning: jacket shell thickness apply failed ({exc})')
            if mod.name in clothes.modifiers:
                clothes.modifiers.remove(mod)

    zero_pen_final = enforce_zero_penetration(clothes, human, min_clearance_m=0.009, max_push_m=0.060, smooth_passes=3, is_pants=False)
    import bmesh as _bm2
    _b2 = _bm2.new()
    _b2.from_mesh(clothes.data)
    for _ in range(2):
        _le2 = [e for e in _b2.edges if e.calc_length() > 0.054]
        if not _le2:
            break
        _bm2.ops.subdivide_edges(_b2, edges=_le2, cuts=1, use_grid_fill=True)
    _b2.to_mesh(clothes.data)
    _b2.free()
    clothes.data.update()
    zero_pen_final = enforce_zero_penetration(clothes, human, min_clearance_m=0.006, max_push_m=0.015, smooth_passes=1, is_pants=False)
    clothes['vto_jacket_builder'] = 'jackets-v6'
    return {
        'builder': 'jackets-v6',
        'product_id': pid,
        'vertices': len(clothes.data.vertices),
        'zero_penetration': zero_pen,
        'post_solidify_zero_penetration': zero_pen_final,
    }, fabric
