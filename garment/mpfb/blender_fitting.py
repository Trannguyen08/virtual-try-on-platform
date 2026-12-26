"""MHCLO fitting against the native basemesh; no size/fit-score claims."""

import hashlib
import importlib
import json
import math
from pathlib import Path

from .catalog import asset_dependencies, asset_root, resolve_assets, validate_choice
from .product_geometry import deform_product


def apply_pants_silhouette(clothes, profile):
    """Apply a small, explicit demo cut variation to a fitted pants template."""
    if profile is None:
        return
    if profile not in {"straight", "tailored", "wide_leg", "barrel"}:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: unsupported pants silhouette")
    vertices = clothes.data.vertices
    if not vertices:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: empty pants mesh")
    z_values = [vertex.co.z for vertex in vertices]
    x_values = [vertex.co.x for vertex in vertices]
    z_min, z_max = min(z_values), max(z_values)
    z_span = z_max - z_min
    if not math.isfinite(z_span) or z_span <= 1e-6:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: pants mesh has no vertical span")
    x_center = (min(x_values) + max(x_values)) / 2

    for vertex in vertices:
        level = (vertex.co.z - z_min) / z_span
        if level >= 0.68:
            continue
        if profile == "barrel":
            fullness = max(0.0, 1.0 - abs(level - 0.32) / 0.27)
            factor = 1.0 + 0.20 * fullness
        elif profile == "wide_leg":
            fullness = min(1.0, max(0.0, (0.68 - level) / 0.16))
            factor = 1.0 + 0.22 * fullness
        elif profile == "tailored":
            fullness = min(1.0, max(0.0, (0.62 - level) / 0.20))
            factor = 1.0 - 0.10 * fullness
        else:
            fullness = min(1.0, max(0.0, (0.62 - level) / 0.18))
            factor = 1.0 + 0.06 * fullness
        vertex.co.x = x_center + (vertex.co.x - x_center) * factor


def apply_jacket_silhouette(clothes, profile):
    """Apply an explicit demo fit variation to the available sweater template."""
    if profile is None:
        return
    if profile not in {"jacket_slim", "jacket_relaxed", "blazer_long"}:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: unsupported jacket silhouette")
    vertices = clothes.data.vertices
    if not vertices:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: empty jacket mesh")
    z_values = [vertex.co.z for vertex in vertices]
    x_values = [vertex.co.x for vertex in vertices]
    z_min, z_max = min(z_values), max(z_values)
    z_span = z_max - z_min
    if not math.isfinite(z_span) or z_span <= 1e-6:
        raise ValueError("MHCLO_SILHOUETTE_INVALID: jacket mesh has no vertical span")
    x_center = (min(x_values) + max(x_values)) / 2

    for vertex in vertices:
        level = (vertex.co.z - z_min) / z_span
        torso = min(1.0, max(0.0, min(level / 0.22, (0.96 - level) / 0.20)))
        if profile == "jacket_slim":
            factor = 1.0 - 0.08 * torso
        elif profile == "jacket_relaxed":
            factor = 1.0 + 0.10 * torso
        else:
            factor = 1.0 + 0.02 * torso
            hem_weight = min(1.0, max(0.0, (0.58 - level) / 0.38))
            vertex.co.z -= 0.08 * hem_weight
        vertex.co.x = x_center + (vertex.co.x - x_center) * factor


def validate_mapping(mapping, body_vertices, garment_vertices=None):
    """Reject incompatible indices instead of MPFB silently skipping vertices."""
    if not mapping.verts or any(index < 0 or index >= body_vertices
                                 for match in mapping.verts.values() for index in match["verts"]):
        raise ValueError("MHCLO_TOPOLOGY_MISMATCH: mapping references missing body vertices")
    for match in mapping.verts.values():
        if any(not math.isfinite(value) for value in (*match["weights"], *match["offsets"])):
            raise ValueError("MHCLO_TOPOLOGY_MISMATCH: non-finite fitting weights or offsets")
    for scaling in (mapping.x_scale, mapping.y_scale, mapping.z_scale):
        if scaling and (min(scaling[:2]) < 0 or max(scaling[:2]) >= body_vertices
                        or not math.isfinite(scaling[2]) or scaling[2] <= 0):
            raise ValueError("MHCLO_TOPOLOGY_MISMATCH: invalid body scale references")
    if garment_vertices is not None and len(mapping.verts) != garment_vertices:
        raise ValueError("MHCLO_TOPOLOGY_MISMATCH: mapping does not cover garment vertices")


def _strip_inner_helper_components(clothes):
    """Remove small/dense floating bow/tie/helper components from open-front assets.

    Preserves the main outer garment shell (largest bounding-box diagonal).
    """
    import bmesh
    from mathutils import Vector

    bm = bmesh.new()
    bm.from_mesh(clothes.data)
    bm.verts.ensure_lookup_table()
    seen = set()
    components = []
    for v in bm.verts:
        if v in seen:
            continue
        comp = []
        stack = [v]
        seen.add(v)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for edge in cur.link_edges:
                other = edge.other_vert(cur)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        xs = [p.co.x for p in comp]
        ys = [p.co.y for p in comp]
        zs = [p.co.z for p in comp]
        diag = Vector((max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))).length
        components.append((diag, len(comp), comp))
    if len(components) > 1:
        components.sort(key=lambda item: (item[0], item[1]), reverse=True)
        keep_diag = components[0][0]
        remove_verts = []
        for diag, _, comp in components[1:]:
            if diag < keep_diag * 0.45:
                remove_verts.extend(comp)
        if remove_verts:
            bmesh.ops.delete(bm, geom=remove_verts, context='VERTS')
    bm.to_mesh(clothes.data)
    bm.free()
    clothes.data.update()


def _apply_boxy_drape(clothes, hem_z, neck_z, *, straightness=0.5, pad_x=0.010,
                      pad_y=0.009, waist_x_ratio=0.94, waist_y_ratio=0.90,
                      hem_x_ratio=0.96, hem_y_ratio=0.91, hem_ext=0.0,
                      shoulder_drop=0.0, sleeve_len_mult=1.0, sleeve_pad=0.0,
                      arm_thresh=0.20):
    """Drape torso smoothly from chest to hem with anatomical monotonic profile.

    Prevents both under-chest horizontal pinching and pregnant belly ballooning:
    upper chest receives full smooth ease while mid-torso/belly never protrudes
    beyond the chest envelope.
    """
    from mathutils import Vector

    def _s(val):
        t = max(0.0, min(1.0, val))
        return t * t * (3.0 - 2.0 * t)

    def _pctl(vals, q):
        if not vals:
            return 0.0
        sv = sorted(vals)
        idx = min(len(sv) - 1, max(0, int((len(sv) - 1) * q)))
        return sv[idx]

    coords = [v.co.copy() for v in clothes.data.vertices]
    span = max(1e-6, neck_z - hem_z)
    # Sample true torso chest strictly inside the armhole opening (no deltoid flare!)
    chest_pts = [p for p in coords if 0.56 <= (p.z - hem_z) / span <= 0.72 and abs(p.x) < arm_thresh - 0.025]
    if len(chest_pts) < 8:
        chest_pts = [p for p in coords if 0.48 <= (p.z - hem_z) / span <= 0.74 and abs(p.x) < arm_thresh - 0.01]
    bust_rx = max(0.12, _pctl([abs(p.x) for p in chest_pts], 0.88) or 0.16)
    bust_ry_f = max(0.08, _pctl([-p.y for p in chest_pts if p.y < 0], 0.88) or 0.11)
    bust_ry_b = max(0.08, _pctl([p.y for p in chest_pts if p.y >= 0], 0.88) or 0.11)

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
        if h >= 0.68:
            return 1.0
        if h >= 0.36:
            t = _s((h - 0.36) / 0.32)
            return w_rat * (1.0 - t) + 1.0 * t
        t = _s(h / 0.36)
        return h_rat * (1.0 - t) + w_rat * t

    chest_tgt_rx = bust_rx + pad_x
    chest_tgt_ry_f = bust_ry_f + pad_y
    chest_tgt_ry_b = bust_ry_b + pad_y * 0.85

    # Estimate real arm centerline & downward slope for clean cylindrical sleeve extension (no horizontal wings!)
    sleeve_info = {}
    for side in (-1, 1):
        s_pts = [p for p in coords if side * p.x >= arm_thresh - 0.01]
        if len(s_pts) >= 6:
            xs = sorted(abs(p.x) for p in s_pts)
            x_in, x_out = xs[max(0, len(xs) // 8)], xs[min(len(xs) - 1, (len(xs) * 7) // 8)]
            in_pts = [p for p in s_pts if abs(p.x) <= x_in + 0.025]
            out_pts = [p for p in s_pts if abs(p.x) >= x_out - 0.025]
            y_in = sum(p.y for p in in_pts) / len(in_pts)
            z_in = sum(p.z for p in in_pts) / len(in_pts)
            y_out = sum(p.y for p in out_pts) / len(out_pts)
            z_out = sum(p.z for p in out_pts) / len(out_pts)
            dx_s = max(0.03, x_out - x_in)
            slope_z = max(-1.05, min(-0.55, (z_out - z_in) / dx_s))
            slope_y = max(-0.25, min(0.25, (y_out - y_in) / dx_s))
            sleeve_info[side] = (x_in, y_in, z_in, slope_y, slope_z)

    for v, orig in zip(clothes.data.vertices, coords):
        h = max(0.0, min(1.0, (orig.z - hem_z) / span))
        arm = _s((abs(orig.x) - arm_thresh) / 0.085)
        torso = 1.0 - arm
        neck_protect = 1.0 - _s((h - 0.82) / 0.16) * (1.0 - _s((abs(orig.x) - 0.095) / 0.06))

        cur_rx = _interp(slice_rx, h)
        cur_ry_f = _interp(slice_ry_f, h)
        cur_ry_b = _interp(slice_ry_b, h)

        # Smooth monotonic silhouette target: chest gets full ease, belly never exceeds chest!
        rx_env = chest_tgt_rx * _profile_ratio(h, waist_x_ratio, hem_x_ratio)
        tgt_rx = cur_rx * (1.0 - straightness) + max(cur_rx + pad_x * 0.35, rx_env) * straightness
        if h < 0.60:
            tgt_rx = min(tgt_rx, chest_tgt_rx * (1.0 + 0.02 * straightness))
        scale_x = min(1.30, max(0.98, tgt_rx / max(0.09, cur_rx)))
        new_x = orig.x * (1.0 + (scale_x - 1.0) * torso * neck_protect)

        if orig.y < 0:
            ry_env = chest_tgt_ry_f * _profile_ratio(h, waist_y_ratio, hem_y_ratio)
            tgt_ry = cur_ry_f * (1.0 - straightness * 0.72) + max(cur_ry_f + pad_y * 0.28, ry_env) * (straightness * 0.72)
            if h < 0.62:
                tgt_ry = min(tgt_ry, chest_tgt_ry_f * max(waist_y_ratio, hem_y_ratio, 0.94))
            scale_y = min(1.24, max(0.98, tgt_ry / max(0.07, cur_ry_f)))
        else:
            ry_env = chest_tgt_ry_b * _profile_ratio(h, 0.94 + 0.06 * waist_y_ratio, hem_y_ratio)
            tgt_ry = cur_ry_b * (1.0 - straightness * 0.68) + max(cur_ry_b + pad_y * 0.25, ry_env) * (straightness * 0.68)
            if h < 0.62:
                tgt_ry = min(tgt_ry, chest_tgt_ry_b * 0.98)
            scale_y = min(1.24, max(0.98, tgt_ry / max(0.07, cur_ry_b)))
        new_y = orig.y * (1.0 + (scale_y - 1.0) * torso * neck_protect)

        new_z = orig.z
        side_x = 1.0 if orig.x >= 0 else -1.0
        if shoulder_drop != 0.0:
            sh = _s((abs(orig.x) - 0.11) / 0.14) * _s((h - 0.58) / 0.30)
            new_z -= shoulder_drop * sh
            if shoulder_drop > 0:
                new_x += side_x * shoulder_drop * 0.28 * sh

        if hem_ext != 0.0:
            new_z -= hem_ext * (1.0 - _s((h - 0.04) / 0.64)) * torso

        if arm > 0.01:
            side = 1 if orig.x >= 0 else -1
            sinfo = sleeve_info.get(side)
            anchor_x = side_x * (arm_thresh - 0.015)
            dx_extra = 0.0
            if sleeve_len_mult != 1.0:
                dx_extra = (abs(new_x) - abs(anchor_x)) * (sleeve_len_mult - 1.0) * arm
                if dx_extra > 0.0:
                    new_x += side_x * dx_extra
                    slope_z = sinfo[4] if sinfo is not None else -0.78
                    slope_y = sinfo[3] if sinfo is not None else 0.0
                    new_z += slope_z * dx_extra
                    new_y += slope_y * dx_extra
            if sleeve_pad > 0.0 and sinfo is not None:
                x_in, y_in, z_in, slope_y, slope_z = sinfo
                rel_x = max(0.0, abs(orig.x) - x_in)
                cy = y_in + slope_y * rel_x + (slope_y * dx_extra if dx_extra > 0.0 else 0.0)
                cz = z_in + slope_z * rel_x + (slope_z * dx_extra if dx_extra > 0.0 else 0.0)
                dy = new_y - cy
                dz = new_z - cz
                rad = max(0.030, (dy * dy + dz * dz) ** 0.5)
                radial_scale = (rad + sleeve_pad * arm) / rad
                new_y = cy + dy * radial_scale
                new_z = cz + dz * radial_scale
            elif sleeve_pad > 0.0:
                new_y += (sleeve_pad if orig.y >= 0 else -sleeve_pad) * arm

        v.co = Vector((new_x, new_y, new_z))
    clothes.data.update()

    # Gentle sleeve smoothing (2 passes) so extended drop-shoulder sleeves keep crisp even cuff rims
    if sleeve_len_mult > 1.05 or sleeve_pad >= 0.010:
        verts = clothes.data.vertices
        nbrs = [[] for _ in range(len(verts))]
        for e in clothes.data.edges:
            a, b = e.vertices
            nbrs[a].append(b)
            nbrs[b].append(a)
        for _ in range(2):
            snap = [v.co.copy() for v in verts]
            for i, v in enumerate(verts):
                ax = abs(snap[i].x)
                if ax < arm_thresh - 0.02 or not nbrs[i]:
                    continue
                w = _s((ax - (arm_thresh - 0.02)) / 0.06) * 0.34
                avg = Vector((0.0, 0.0, 0.0))
                for nb in nbrs[i]:
                    avg += snap[nb]
                avg /= len(nbrs[i])
                v.co = snap[i].lerp(avg, w)
        clothes.data.update()


def _smooth_back_curtain_drape(clothes):
    """Bridge lower-back lumbar dip and buttock cleft outward (+Y only) into a smooth cloth curtain.

    Strictly moves back vertices outward away from the body so zero-penetration is mathematically preserved.
    """
    from mathutils import Vector
    from .collection_geometry import torso_vertical_bounds

    def _s(val):
        t = max(0.0, min(1.0, val))
        return t * t * (3.0 - 2.0 * t)

    verts = clothes.data.vertices
    n = len(verts)
    if n == 0:
        return
    coords = [v.co.copy() for v in verts]
    hem_z, neck_z = torso_vertical_bounds(coords)
    span = max(1e-6, neck_z - hem_z)

    # Measure smooth vertical back-surface depth envelope across lower-to-mid back (h in [0.0, 0.62])
    bins = 16
    back_y_max = [0.0] * bins
    for b in range(bins):
        h0, h1 = b / bins, (b + 1) / bins
        ys = sorted(p.y for p in coords if h0 <= (p.z - hem_z) / span < h1 and abs(p.x) < 0.165 and p.y > 0.02)
        if len(ys) >= 4:
            back_y_max[b] = ys[min(len(ys) - 1, int((len(ys) - 1) * 0.96))]
    # Fill any sparse bins and propagate smooth draped envelope downward (real fabric doesn't sink into glute cleft!)
    for b in range(1, bins):
        if back_y_max[b] <= 0.0:
            back_y_max[b] = back_y_max[b - 1]
    for b in range(bins - 2, -1, -1):
        if back_y_max[b] <= 0.0:
            back_y_max[b] = back_y_max[b + 1]
    # Bridge the lumbar dip gently between upper back (h~0.55) and glutes (h~0.15)
    glute_peak = max(back_y_max[:max(1, int(bins * 0.42))], default=0.0)
    for b in range(int(bins * 0.48)):
        h = (b + 0.5) / bins
        bridge_floor = glute_peak * (0.985 - 0.10 * _s((h - 0.18) / 0.30))
        back_y_max[b] = max(back_y_max[b], bridge_floor)
    for _ in range(3):
        back_y_max = [0.25 * back_y_max[max(0, i - 1)] + 0.50 * back_y_max[i] + 0.25 * back_y_max[min(bins - 1, i + 1)] for i in range(bins)]

    def _interp_back(h):
        pos = max(0.0, min(bins - 1e-4, h * bins - 0.5))
        lo = int(pos)
        hi = min(bins - 1, lo + 1)
        t = pos - lo
        return back_y_max[lo] * (1.0 - t) + back_y_max[hi] * t

    for v, orig in zip(verts, coords):
        if orig.y <= 0.025 or abs(orig.x) >= 0.195:
            continue
        h = max(0.0, min(1.0, (orig.z - hem_z) / span))
        if h > 0.56:
            continue
        fade_h = 1.0 - _s((h - 0.34) / 0.22)
        fade_x = 1.0 - _s((abs(orig.x) - 0.115) / 0.080)
        fade_y = _s((orig.y - 0.025) / 0.065)
        w = fade_h * fade_x * fade_y
        if w <= 1e-4:
            continue
        env_y = _interp_back(h)
        # Smooth convex horizontal cloth arch spanning smoothly across both glutes (eliminates cleft imprint!)
        xn = min(1.0, abs(orig.x) / 0.185)
        arch_y = env_y * (1.0 - 0.22 * (xn * xn)) + 0.004
        delta_y = min(0.032, max(0.0, arch_y - orig.y) * w)
        if delta_y > 0.0:
            v.co.y = orig.y + delta_y

    # 3 outward-only (+Y) Laplacian smoothing passes on lower back so transition is 100% seamless
    nbrs = [[] for _ in range(n)]
    for e in clothes.data.edges:
        a, b = e.vertices
        nbrs[a].append(b)
        nbrs[b].append(a)
    for _ in range(3):
        ys_snap = [v.co.y for v in verts]
        for i, v in enumerate(verts):
            if ys_snap[i] <= 0.030 or abs(v.co.x) >= 0.19 or not nbrs[i]:
                continue
            h = max(0.0, min(1.0, (v.co.z - hem_z) / span))
            if h > 0.58:
                continue
            avg_y = sum(ys_snap[nb] for nb in nbrs[i]) / len(nbrs[i])
            if avg_y > ys_snap[i]:
                fade_y = _s((ys_snap[i] - 0.030) / 0.055)
                w = (1.0 - _s((h - 0.36) / 0.22)) * fade_y * 0.50
                v.co.y = ys_snap[i] + (avg_y - ys_snap[i]) * w
    clothes.data.update()


def _sculpt_native_silhouette(clothes, profile, entry_assets):
    """Apply zero-pen-v4 silhouette shaping for T-shirts/Shirts and current Jogger shaping for Pants.

    Studio jackets are handled exclusively by jacket_builders.build_studio_jacket().
    """
    from .collection_geometry import torso_vertical_bounds

    design = profile['design']
    category = profile['category']
    if category == 'jacket':
        return
    coords = [v.co.copy() for v in clothes.data.vertices]
    if not coords:
        return

    def _s(val):
        t = max(0.0, min(1.0, val))
        return t * t * (3.0 - 2.0 * t)

    # Exact zero-pen-v4 gentle silhouette shaping for T-shirts (no _apply_boxy_drape on T-shirts/Shirts)
    if category == 'tshirt' and design in {'oversized-drop-shoulder', 'longline'} and 'elvs_crude_t-shirt_male' in entry_assets:
        hem_z, neck_z = torso_vertical_bounds(coords)
        span = max(1e-6, neck_z - hem_z)
        hem_ext = 0.095 if design == 'longline' else 0.050
        for v, orig in zip(clothes.data.vertices, coords):
            h = max(0.0, min(1.0, (orig.z - hem_z) / span))
            arm = _s((abs(orig.x) - 0.19) / 0.08)
            torso = 1.0 - arm
            neck_protect = 1.0 - _s((h - 0.80) / 0.18) * (1.0 - _s((abs(orig.x) - 0.09) / 0.06))
            box_x = 1.0 + (0.16 if design == 'oversized-drop-shoulder' else 0.09) * torso * neck_protect
            box_y = 1.0 + (0.15 if design == 'oversized-drop-shoulder' else 0.10) * torso * neck_protect
            v.co.x = orig.x * box_x
            v.co.y = orig.y * box_y
            sh_drop = _s((abs(orig.x) - 0.11) / 0.12) * _s((h - 0.60) / 0.25)
            v.co.z = orig.z - (0.022 if design == 'oversized-drop-shoulder' else 0.012) * sh_drop
            if arm > 0.01:
                side = 1.0 if orig.x >= 0 else -1.0
                anchor_x = side * 0.18
                len_mult = 1.25 if design == 'oversized-drop-shoulder' else 1.12
                v.co.x = anchor_x + (v.co.x - anchor_x) * (1.0 + (len_mult - 1.0) * arm)
                v.co.z -= 0.016 * arm
                v.co.y += (0.012 if orig.y >= 0 else -0.012) * arm
            v.co.z -= hem_ext * (1.0 - _s((h - 0.05) / 0.62)) * torso
        clothes.data.update()
        return

    if category == 'pants' and design == 'jogger' and 'toigo_harem_pants' in entry_assets:
        zs = [v.z for v in coords]
        z_min, z_max = min(zs), max(zs)
        z_span = max(1e-6, z_max - z_min)
        leg_centers = {}
        for side in (-1, 1):
            low_pts = [p for p in coords if side * p.x > 0 and p.z < z_min + z_span * 0.18]
            cx = sum(p.x for p in low_pts) / len(low_pts) if low_pts else side * 0.10
            cy = sum(p.y for p in low_pts) / len(low_pts) if low_pts else 0.0
            leg_centers[side] = (cx, cy)
        for v, orig in zip(clothes.data.vertices, coords):
            h = max(0.0, min(1.0, (orig.z - z_min) / z_span))
            if h >= 0.80:
                continue
            side = 1 if orig.x >= 0 else -1
            cx, cy = leg_centers[side]
            if h < 0.085:
                scale_r = 0.74 + 0.06 * _s(h / 0.085)
            elif h < 0.21:
                puff = _s((h - 0.085) / 0.045) * (1.0 - _s((h - 0.14) / 0.07))
                scale_r = 0.80 + 0.27 * puff + 0.12 * _s((h - 0.085) / 0.125)
            else:
                pelvis_fade = 1.0 - _s((h - 0.62) / 0.18)
                scale_r = 1.0 - 0.11 * pelvis_fade
            v.co.x = cx + (orig.x - cx) * scale_r
            v.co.y = cy + (orig.y - cy) * scale_r
        clothes.data.update()

def fit_native_garments(human, services, entry, parameters, *, rest_objects=None):
    import bpy
    from mathutils import Matrix

    template_category = parameters["category"]
    if parameters.get("product_id") == "fit-a0483b7bfbbddf387581fa93" and entry["id"] == "mh-polo-shirt":
        template_category = "shirt"
    template_size = parameters.get("template_size", parameters["size"])
    validate_choice(entry, template_category, template_size)
    paths = resolve_assets(entry)
    mhclo_type = importlib.import_module(
        services.__name__.rsplit(".", 1)[0] + ".entities.clothes.mhclo"
    ).Mhclo
    assets = []
    for path in paths:
        dependencies = asset_dependencies(path, asset_root())
        mapping = mhclo_type()
        mapping.load(str(path))
        count = len(human.data.vertices)
        validate_mapping(mapping, count)
        clothes = None
        try:
            clothes = services.HumanService.add_mhclo_asset(
                str(path), human, asset_type="Clothes", subdiv_levels=0,
                material_type="GAMEENGINE", set_up_rigging=True,
            )
        except Exception as exc:
            print(f"Warning: set_up_rigging=True failed ({exc}), falling back to False")
            clothes = services.HumanService.add_mhclo_asset(
                str(path), human, asset_type="Clothes", subdiv_levels=0,
                material_type="GAMEENGINE", set_up_rigging=False,
            )
        if clothes is None or clothes.type != "MESH" or not clothes.data.vertices:
            raise ValueError("MHCLO_FIT_INVALID: garment contains no mesh")
        if len(clothes.data.vertices) > 30000:
            raise ValueError("MHCLO_FIT_INVALID: garment exceeds 30000 vertices")
        # MHCLO returns coordinates in basemesh local space. Collision queries
        # must use the same morphed body transform as the eventual export.
        clothes.parent = human
        clothes.matrix_parent_inverse = Matrix.Identity(4)
        clothes.location = (0, 0, 0)
        clothes.rotation_euler = (0, 0, 0)
        clothes.scale = (1, 1, 1)
        bpy.context.view_layer.update()
        silhouette = entry.get("silhouette_profile")
        if entry.get("category") == "pants" and not parameters.get("geometry_spec"):
            apply_pants_silhouette(clothes, silhouette)
        elif entry.get("category") == "jacket" and not (parameters.get('geometry_spec') or {}).get('collection_product'):
            apply_jacket_silhouette(clothes, silhouette)
        mapped_vertex_count = len(clothes.data.vertices)
        validate_mapping(mapping, count, mapped_vertex_count)
        geometry = parameters.get('geometry_spec') or {}
        collision_report = None
        measurements = None
        fabric = None
        if geometry.get('collection_product'):
            from .collection_geometry import (
                collection_product, correct_collection_collision,
                size_collection_from_rest,
            )
            from .studio_templates import apply_visual_template, template_profile
            definition = collection_product(geometry['collection_product'])
            if definition is None:
                raise ValueError('Collection product is unavailable')
            profile = template_profile(definition, geometry['size'])
            # QA can still request the authored rest mesh. Runtime visualization
            # no longer transfers its chart deltas to the body-fitted shell.
            if rest_objects is not None:
                obj_path = next(file for file in dependencies if file.suffix.lower() == '.obj')
                probe = clothes.copy()
                probe.data = clothes.data.copy()
                try:
                    measurements, rest = size_collection_from_rest(
                        probe, obj_path, definition, geometry['size'], keep_rest=True,
                    )
                finally:
                    probe_data = probe.data
                    bpy.data.objects.remove(probe)
                    bpy.data.meshes.remove(probe_data)
                rest_objects.append(rest)
            from .representative_bases import PRODUCTS, build, finish_materials
            entry_assets = set(entry.get('assets', []))
            native_structured_assets = {
                'elvs_male_shirt_untucked_bd1',
                'elvs_male_boho_top1',
                'namuhekam_male_polo_shirt',
                'elvs_hooded_sweat_jacket1',
                'mindfront_cardigan_long_open_front',
                'mindfront_knitted_sweater_02',
                'elvs_crude_t-shirt_male',
                'cortu_cargo_pants',
                'punkduck_male_classic_jeans',
                'elvs_jeans_bootcut',
                'mindfront_male_trousers_2',
                'toigo_harem_pants',
                'toigo_wool_pants',
            }
            uses_native_structure = bool(entry_assets & native_structured_assets)
            # Validate MHCLO mapping BEFORE removing extra bow/helper components or subdividing.
            validate_mapping(mapping, count, mapped_vertex_count)
            stripped_helpers = False
            if 'mindfront_cardigan_long_open_front' in entry_assets:
                _strip_inner_helper_components(clothes)
                stripped_helpers = True

            # Authentic silhouette sculpting for reused native shells (never touches Fit AI charts).
            _sculpt_native_silhouette(clothes, profile, entry_assets)

            from .collection_geometry import enforce_zero_penetration
            if definition['category'] == 'jacket':
                min_clear = 0.012
            elif definition['product_id'] in {'studio-tshirt-oversized-drop-shoulder', 'studio-tshirt-longline'}:
                min_clear = 0.011
            elif definition['category'] == 'pants':
                min_clear = 0.009
            elif definition['category'] == 'shirt':
                min_clear = 0.007
            else:
                min_clear = 0.006

            from .jacket_builders import JACKET_PRODUCT_IDS, build_studio_jacket
            used_jacket_builder = definition['product_id'] in JACKET_PRODUCT_IDS
            if used_jacket_builder:
                collision_report, fabric = build_studio_jacket(clothes, human, definition, dependencies)
                stripped_helpers = True
            elif definition['product_id'] in PRODUCTS:
                collision_report = build(clothes, human, definition)
                zero_pen = enforce_zero_penetration(
                    clothes, human, min_clearance_m=min_clear, is_pants=False,
                )
                collision_report['zero_penetration'] = zero_pen
            else:
                if not uses_native_structure:
                    apply_visual_template(clothes, profile)
                    if profile['category'] == 'tshirt' and profile['design'] == 'longline':
                        from .collection_geometry import _restore_worn_crew_shape
                        _restore_worn_crew_shape(
                            clothes, human, definition, 'M',
                        )
                collision_report = correct_collection_collision(
                    clothes, human, upper_torso=definition['category'] != 'pants',
                    localized=True, visual_limit_m=.018,
                    forearm_limit_m=(.034 if profile['category'] == 'jacket'
                                     or (profile['category'] == 'shirt' and profile['design']
                                         not in {'short-sleeve', 'cuban-collar'}) else None),
                )
                zero_pen = enforce_zero_penetration(
                    clothes, human,
                    min_clearance_m=min_clear,
                    is_pants=definition['category'] == 'pants',
                )
                collision_report['zero_penetration'] = zero_pen

            if not used_jacket_builder:
                from .fabric_materials import apply_fabric_material
                fabric = apply_fabric_material(clothes, definition, dependencies)
            if used_jacket_builder:
                pass
            elif definition['product_id'] in PRODUCTS:
                finish_materials(clothes, definition)
            elif not uses_native_structure:
                from .design_details import add_pants_details, add_upper_details
                if definition['category'] == 'pants':
                    add_pants_details(clothes, profile['design'])
                else:
                    add_upper_details(clothes, profile['design'], profile['category'])
            elif profile['category'] == 'pants' and profile['design'] == 'jogger':
                from .design_details import add_pants_details
                add_pants_details(clothes, 'jogger')
                enforce_zero_penetration(clothes, human, min_clearance_m=0.006, is_pants=True)
        else:
            deform_product(clothes, parameters.get("geometry_spec"))
            if entry['id'] == 'mpfb-tshirt' and not parameters.get('product_id'):
                # User-created T-shirts use the same clean visual shell as the
                # collection. Keep their own projected image/texture intact.
                from .collection_geometry import (collection_product,
                                                  correct_collection_collision)
                from .studio_templates import apply_visual_template, template_profile
                definition = collection_product('studio-tshirt-regular-crew')
                profile = template_profile(definition, parameters['size'])
                apply_visual_template(clothes, profile)
                collision_report = correct_collection_collision(
                    clothes, human, upper_torso=True, localized=True,
                    visual_limit_m=.018,
                )
            stripped_helpers = False
        clothes.data.update()
        if not stripped_helpers:
            validate_mapping(mapping, count, mapped_vertex_count)
        # Subdivide ultra-low-poly cortu_cargo_pants AFTER MHCLO mapping validation so legs drape smoothly
        # and no edge exceeds the 65 mm quality gate.
        if 'cortu_cargo_pants' in entry.get('assets', []):
            import bmesh
            from .collection_geometry import enforce_zero_penetration
            bm_sub = bmesh.new()
            bm_sub.from_mesh(clothes.data)
            for _ in range(3):
                long_edges = [e for e in bm_sub.edges if e.calc_length() > 0.055]
                if not long_edges:
                    break
                bmesh.ops.subdivide_edges(bm_sub, edges=long_edges, cuts=1, use_grid_fill=True)
            bmesh.ops.smooth_vert(bm_sub, verts=[v for v in bm_sub.verts if not v.is_boundary], factor=0.18)
            bm_sub.to_mesh(clothes.data)
            bm_sub.free()
            clothes.data.update()
            enforce_zero_penetration(clothes, human, min_clearance_m=0.008, is_pants=True)
        # Apply real physical shell thickness after MHCLO mapping validation for structured tops/jackets
        # so collars, cuffs, lapels, and hems catch rim light like real cloth instead of paper-thin planes.
        # IMPORTANT: use_even_offset=False prevents extreme miter spikes (meters long!) at folded collar seams.
        if (
            (parameters.get('geometry_spec') or {}).get('collection_product')
            and not clothes.get('vto_jacket_builder')
            and parameters.get('category') in {'jacket', 'shirt'}
            and len(clothes.data.vertices) <= 10000
        ):
            is_jacket = parameters.get('category') == 'jacket'
            mod = clothes.modifiers.new(name='VTO_ShellThickness', type='SOLIDIFY')
            mod.thickness = 0.0024 if is_jacket else 0.0014
            mod.offset = 1.0  # extrude outward only so inner clearance never shrinks into the body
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
                print(f'Warning: could not apply shell thickness modifier: {exc}')
                if mod.name in clothes.modifiers:
                    clothes.modifiers.remove(mod)
        # Fitting uses basemesh LOCAL coordinates. Inherit the body's actual
        # height transform exactly once; never scale the garment by size again.
        clothes.parent = human
        clothes.matrix_parent_inverse = Matrix.Identity(4)
        clothes.location = (0, 0, 0)
        clothes.rotation_euler = (0, 0, 0)
        clothes.scale = (1, 1, 1)
        if any(not math.isfinite(value) for vertex in clothes.data.vertices for value in vertex.co):
            raise ValueError("MHCLO_FIT_INVALID: garment contains non-finite coordinates")
        for polygon in clothes.data.polygons:
            polygon.use_smooth = True
        clothes["vto_garment_source"] = "mhclo_body_refit"
        asset_report = {"path": path.relative_to(asset_root()).as_posix(),
                       "mhclo_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                       "files": [{"path": file.relative_to(asset_root()).as_posix(),
                                  "sha256": hashlib.sha256(file.read_bytes()).hexdigest()}
                                 for file in dependencies],
                        "vertices": len(clothes.data.vertices)}
        if collision_report is not None:
            asset_report["collision_correction"] = collision_report
            asset_report["visualization_mode"] = "illustrative_template_v1"
            asset_report["visual_template"] = profile['category'] + '/' + profile['design']
        if measurements is not None:
            asset_report["rest_measurements"] = measurements
        if fabric is not None:
            asset_report["fabric_material"] = fabric
        assets.append(asset_report)
    bpy.context.view_layer.update()
    return {
        "version": 1,
        "garment_id": entry["id"], "mode": "body_refit",
        "method": "blender_mpfb_refit", "source": "module",
        "assets": assets, "asset_license": entry["license"], "asset_source": entry["source"],
        "requested_size": parameters["size"], "size_chart_verified": False,
        "template_size": template_size,
        "product_id": parameters.get("product_id"),
        "geometry_spec": parameters.get("geometry_spec"),
        "silhouette_profile": entry.get("silhouette_profile"),
        "approximation": bool(entry.get("approximation") or parameters.get("geometry_spec")),
        "cloth_simulation": False, "fit_score": None,
        "body_occlusion_masks": True,
        "material_mode": "collection_pbr" if (parameters.get('geometry_spec') or {}).get('collection_product') else "original_gameengine",
        "body_parameters": json.loads(bpy.context.scene["vto_body_parameters"]),
        "blender_version": bpy.app.version_string, "mpfb_services": services.__name__,
        "mpfb_version": bpy.context.scene.get("vto_mpfb_version"),
        "pipeline_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "catalog_entry_sha256": hashlib.sha256(json.dumps(entry, sort_keys=True).encode("utf-8")).hexdigest(),
        "export_frame": "metres,Y-up,+Z-forward",
    }
