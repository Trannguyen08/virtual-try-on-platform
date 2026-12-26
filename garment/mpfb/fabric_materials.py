"""PBR fabric materials shared by collection export and native outfit refit."""

from math import cos, pi, sin, sqrt
from pathlib import Path

# roughness, sheen weight, sheen roughness, normal strength, weave frequency
FABRICS = {
    'cotton_knit': (.78, .28, .66, .24, 34),
    'cotton_woven': (.70, .18, .60, .22, 42),
    'denim': (.84, .22, .72, .42, 36),
    'stonewash_denim': (.86, .20, .74, .52, 40),
    'polyester': (.54, .24, .42, .16, 54),
    'wool_blend': (.86, .44, .76, .34, 28),
    'worsted_wool': (.72, .22, .58, .22, 52),
    'washed_fleece': (.92, .42, .78, .24, 30),
    'ribbed_knit': (.88, .40, .74, .38, 40),
}


def fabric_family(product):
    design = product.get('design_type')
    if design == 'hoodie':
        return 'washed_fleece'
    if design == 'denim':
        return 'stonewash_denim'
    if design == 'blazer':
        return 'worsted_wool'
    if design == 'cardigan':
        return 'ribbed_knit'
    if design in {'windbreaker', 'bomber'}:
        return 'polyester'
    if (design in {'skinny', 'straight'}
            and product['fabric_profile'].get('construction') == 'twill'):
        return 'denim'
    profile = product['fabric_profile']
    fibers = profile.get('fiber_composition', {})
    if fibers.get('wool', 0) >= 30:
        return 'wool_blend'
    if fibers.get('polyester', 0) >= 50:
        return 'polyester'
    return 'cotton_knit' if profile.get('construction') == 'knit' else 'cotton_woven'


def weave_height(family, u, v):
    n = FABRICS[family][-1]
    x, y = 2*pi*n*u, 2*pi*n*v
    if family == 'denim':
        return .58*sin(x-y) + .24*cos(x) + .18*cos(2*y)
    if family == 'cotton_knit':
        return .55*cos(x + .45*sin(y)) + .30*cos(2*y) + .15*cos(x+y)
    if family == 'wool_blend':
        return .45*cos(x+.38*sin(2*y)) + .35*sin(y+.52*cos(x)) + .20*cos(2*x-y)
    return .55*cos(x)*cos(y) + .30*cos(x) + .15*cos(y)


def tile_image(family, color=None, map_kind=None):
    """Vectorized 512x512 seamless PBR weave generator (albedo, tangent normal, or roughness)."""
    import bpy
    import numpy as np

    if map_kind is None:
        map_kind = 'normal' if color is None else 'albedo'
    key = f'VTO fabric {family} {map_kind} {color or "map"} v3'
    cached = bpy.data.images.get(key)
    if cached:
        return cached
    dimension = 512
    image = bpy.data.images.new(key, width=dimension, height=dimension, alpha=True)
    is_linear = map_kind in {'normal', 'roughness'}
    image.colorspace_settings.name = 'Non-Color' if is_linear else 'sRGB'
    n = FABRICS[family][-1]
    base_rough = FABRICS[family][0]
    coords = np.linspace(0.0, 1.0, dimension, endpoint=False, dtype=np.float32)
    u, v = np.meshgrid(coords, coords)
    step = 1.0 / dimension

    def _height_grid(uu, vv):
        x = (2.0 * pi * n) * uu
        y = (2.0 * pi * n) * vv
        if family in {'denim', 'stonewash_denim'}:
            twill = 0.62 * np.sin(x - y) + 0.20 * np.sin(2.0 * (x - y))
            slub = 0.16 * np.cos(0.35 * x) * np.sin(y) + 0.12 * np.cos(2.0 * y)
            if family == 'stonewash_denim':
                # Multi-scale stonewash fading & vertical warp streaks
                wash = (0.34 * np.sin(2.0 * pi * 3.0 * uu + 0.8 * np.cos(2.0 * pi * 2.0 * vv))
                        + 0.24 * np.cos(2.0 * pi * 5.0 * uu - 2.0 * pi * 2.0 * vv)
                        + 0.20 * np.sin(2.0 * pi * 11.0 * uu) * np.cos(2.0 * pi * 3.0 * vv))
                return twill + slub + 0.45 * wash
            return twill + slub
        if family == 'washed_fleece':
            # Brushed heavyweight charcoal cotton fleece with subtle acid-wash mottling
            grain = 0.40 * np.cos(x + 0.6 * np.sin(y)) + 0.30 * np.sin(y - 0.5 * np.cos(x))
            mottle = (0.50 * np.sin(2.0 * pi * 3.0 * uu + np.sin(2.0 * pi * 2.0 * vv))
                      + 0.35 * np.cos(2.0 * pi * 4.0 * vv + 0.7 * np.cos(2.0 * pi * 3.0 * uu)))
            return grain + 0.65 * mottle
        if family == 'ribbed_knit':
            # Crisp medium-fine vertical cardigan rib columns readable at studio camera distance
            ribs = 0.76 * np.cos(2.0 * pi * 14.0 * uu) + 0.20 * np.cos(2.0 * pi * 28.0 * uu)
            stitch = 0.14 * np.sin(2.0 * pi * 42.0 * vv) * np.cos(2.0 * pi * 14.0 * uu)
            return ribs + stitch
        if family == 'worsted_wool':
            # Fine crisp diagonal suiting twill
            return 0.55 * np.sin(x - y) + 0.30 * np.cos(x) * np.cos(y) + 0.15 * np.cos(2.0 * y)
        if family == 'cotton_knit':
            return 0.56 * np.cos(x + 0.42 * np.sin(y)) + 0.28 * np.cos(2.0 * y) + 0.16 * np.cos(x + y)
        if family == 'wool_blend':
            return 0.46 * np.cos(x + 0.38 * np.sin(2.0 * y)) + 0.34 * np.sin(y + 0.52 * np.cos(x)) + 0.20 * np.cos(2.0 * x - y)
        if family == 'polyester':
            return 0.45 * np.cos(x) * np.cos(y) + 0.35 * np.cos(2.0 * x) + 0.20 * np.cos(2.0 * y)
        return 0.56 * np.cos(x) * np.cos(y) + 0.28 * np.cos(x) + 0.16 * np.cos(y)

    rgba = np.ones((dimension, dimension, 4), dtype=np.float32)
    h = _height_grid(u, v)
    if map_kind == 'normal':
        gain = 1.15 if family == 'denim' else 0.85
        nx = gain * (_height_grid(u - step, v) - _height_grid(u + step, v))
        ny = gain * (_height_grid(u, v - step) - _height_grid(u, v + step))
        length = np.sqrt(nx * nx + ny * ny + 1.0)
        rgba[..., 0] = 0.5 + 0.5 * (nx / length)
        rgba[..., 1] = 0.5 + 0.5 * (ny / length)
        rgba[..., 2] = 0.5 + 0.5 * (1.0 / length)
    elif map_kind == 'roughness':
        spread = 0.10 if family in {'denim', 'wool_blend'} else 0.075
        rough = np.clip(base_rough - spread * 0.5 * h, 0.35, 0.96)
        rgba[..., 0] = rough
        rgba[..., 1] = rough
        rgba[..., 2] = rough
    else:
        base = np.array([int(color[i:i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)
        contrast_map = {
            'denim': 0.068, 'stonewash_denim': 0.115, 'washed_fleece': 0.125,
            'ribbed_knit': 0.110, 'wool_blend': 0.048, 'worsted_wool': 0.034,
        }
        contrast = contrast_map.get(family, 0.036)
        brightness = 1.0 + contrast * h
        if family == 'stonewash_denim':
            # Slight bright white-indigo stonewash highlight lift on ridges
            lift = np.clip(h * 0.06, 0.0, 0.09)
            rgba[..., :3] = np.clip(base[None, None, :] * brightness[..., None] + lift[..., None], 0.0, 1.0)
        else:
            rgba[..., :3] = np.clip(base[None, None, :] * brightness[..., None], 0.0, 1.0)
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    image.pack()
    return image


def source_bump_normal(files):
    """Bake the template's grayscale bump into a tangent-space normal texture."""
    import bpy

    bumps = sorted(path for path in files if 'bump' in path.stem.lower()
                   and path.suffix.lower() in ('.png', '.webp', '.jpg'))
    if not bumps:
        return None
    path = bumps[0]
    key = f'VTO normal bake {path.as_posix()}'
    cached = bpy.data.images.get(key)
    if cached:
        return cached
    bitmap = bpy.data.images.load(str(path), check_existing=True)
    width, height = bitmap.size
    if min(width, height) < 3:
        return None
    source = bitmap.pixels[:]
    res = min(256, width, height)
    values = []

    def lum(x, y):
        i = 4*(y*width+x)
        return sum(source[i:i+3])/3

    sx, sy = max(1, width//res), max(1, height//res)
    for y in range(res):
        y0 = min(height-1, y*height//res)
        for x in range(res):
            x0 = min(width-1, x*width//res)
            nx = .65*(lum(max(0,x0-sx), y0)-lum(min(width-1,x0+sx), y0))
            ny = .65*(lum(x0, max(0,y0-sy))-lum(x0, min(height-1,y0+sy)))
            magnitude = sqrt(nx*nx+ny*ny+1)
            values.extend((.5+.5*nx/magnitude, .5+.5*ny/magnitude, .5+.5/magnitude, 1.))
    texture = bpy.data.images.new(key, width=res, height=res, alpha=True)
    texture.colorspace_settings.name = 'Non-Color'
    texture.pixels.foreach_set(values)
    texture.update()
    texture.pack()
    return texture




def windbreaker_colorblock_image():
    """Generate a razor-sharp 1024x1024 programmatic colorblock texture matching studio-jacket-windbreaker.webp."""
    import bpy
    import numpy as np

    key = 'VTO windbreaker colorblock 1024 v7'
    cached = bpy.data.images.get(key)
    if cached:
        return cached
    W = H = 1024
    # Base: rich emerald green (#007a5a) + darker elastic hem trim band (#005c43)
    emerald = np.array([0.00, 0.478, 0.353], dtype=np.float32)
    emerald_trim = np.array([0.00, 0.365, 0.268], dtype=np.float32)
    red = np.array([0.898, 0.176, 0.153], dtype=np.float32)
    navy = np.array([0.118, 0.227, 0.541], dtype=np.float32)
    white = np.array([0.96, 0.97, 0.98], dtype=np.float32)

    img = np.ones((H, W, 4), dtype=np.float32)
    img[..., :3] = emerald

    # Front torso maps x in [-0.30, +0.30] -> u in [0.00, 0.50] (continuous across right shoulder -> ZERO jagged edges!)
    # Center zipper x = 0 -> u = 0.25. Wearer right (x < 0) -> u < 0.25, wearer left (x > 0) -> u > 0.25.
    # 1. Right-shoulder / upper-right chest block (u in [0.00, 0.245], v in [0.51, 1.00]):
    img[int(0.51 * H):H, int(0.00 * W):int(0.246 * W), :3] = navy
    # Crisp White pinstripe inside Navy L-border
    img[int(0.542 * H):int(0.560 * H), int(0.00 * W):int(0.222 * W), :3] = white
    img[int(0.542 * H):H, int(0.204 * W):int(0.222 * W), :3] = white
    # Scarlet Red inner upper-right shoulder/chest block
    img[int(0.580 * H):H, int(0.00 * W):int(0.186 * W), :3] = red

    # 2. Lower-left front colorblock panel (u in [0.256, 0.485], v in [0.055, 0.45]):
    # Cleanly terminates on the razor-straight elastic hem trim line at v = 0.055 (ZERO polygon sawtooth!)
    img[int(0.055 * H):int(0.45 * H), int(0.256 * W):int(0.485 * W), :3] = red

    # Razor-straight darker emerald elastic hem band across front & back (v < 0.055)
    img[0:int(0.055 * H), 0:int(0.75 * W), :3] = emerald_trim

    # 3. Upper-left sleeve Navy + White band (mapped into u in [0.76, 0.98], v in [0.50, 0.68]):
    img[int(0.50 * H):int(0.68 * H), int(0.76 * W):int(0.98 * W), :3] = navy
    img[int(0.575 * H):int(0.602 * H), int(0.76 * W):int(0.98 * W), :3] = white

    # Fine crisp ripstop nylon micro-grid texture
    yy, xx = np.meshgrid(np.arange(H), np.arange(W), indexing='ij')
    rip = ((xx % 6 == 0) | (yy % 6 == 0)).astype(np.float32) * 0.022
    img[..., :3] = np.clip(img[..., :3] + rip[..., None], 0.0, 1.0)

    bimg = bpy.data.images.new(key, width=W, height=H, alpha=True)
    bimg.colorspace_settings.name = 'sRGB'
    bimg.pixels.foreach_set(img.ravel())
    bimg.update()
    bimg.pack()
    return bimg


def project_windbreaker_colorblock_uv(mesh):
    """Project continuous distortion-free ColorblockUV onto Windbreaker with zero shoulder sawtooth."""
    from .collection_geometry import torso_vertical_bounds

    coords = [v.co for v in mesh.data.vertices]
    hem_z, neck_z = torso_vertical_bounds(coords)
    span = max(1e-6, neck_z - hem_z)
    uv_layer = mesh.data.uv_layers.get('ColorblockUV') or mesh.data.uv_layers.new(name='ColorblockUV')

    for poly in mesh.data.polygons:
        c = poly.center
        # Keep right shoulder continuous inside front planar UV (x down to -0.30); only switch UV on left sleeve stripe!
        is_left_sleeve = c.x > 0.285
        is_right_sleeve = c.x < -0.295
        is_front = c.y < 0.020 and poly.normal.y <= 0.35
        for loop_i in poly.loop_indices:
            pt = mesh.data.vertices[mesh.data.loops[loop_i].vertex_index].co
            v_coord = max(0.0, min(0.995, (pt.z - hem_z) / span))
            if is_left_sleeve:
                u_coord = 0.87
                v_s = max(0.0, min(0.995, 1.0 - (pt.x - 0.25) / 0.33))
                uv_layer.uv[loop_i].vector = (u_coord, v_s)
            elif is_right_sleeve:
                uv_layer.uv[loop_i].vector = (0.63, v_coord)
            elif is_front:
                # Continuous planar mapping x in [-0.30, +0.30] -> u in [0.005, 0.495]
                u_coord = max(0.005, min(0.495, 0.25 + (pt.x / 0.30) * 0.245))
                uv_layer.uv[loop_i].vector = (u_coord, v_coord)
            else:
                uv_layer.uv[loop_i].vector = (0.62, v_coord)

    mesh.data.uv_layers.active_index = 0
    # Wire ColorblockUV node into Base Color texture on material slot 0
    if mesh.data.materials:
        mat = mesh.data.materials[0]
        if mat and mat.use_nodes:
            nodes, links = mat.node_tree.nodes, mat.node_tree.links
            bsdf = nodes.get('Principled BSDF')
            if bsdf and bsdf.inputs['Base Color'].links:
                tex_node = bsdf.inputs['Base Color'].links[0].from_node
                uv_node = nodes.new('ShaderNodeUVMap')
                uv_node.uv_map = uv_layer.name
                for lk in list(tex_node.inputs['Vector'].links):
                    links.remove(lk)
                links.new(uv_node.outputs['UV'], tex_node.inputs['Vector'])
    mesh.data.update()


def catalog_pattern(product, path):
    """Reuse the catalog preparation recipe when its optional PNG was archived."""
    import bpy
    if path.is_file():
        return bpy.data.images.load(str(path), check_existing=True)
    design = product['design_type']
    if design not in {'oversized', 'windbreaker', 'short-sleeve'}:
        raise FileNotFoundError(path)
    source = Path(__file__).resolve().parents[2] / 'frontend/public/images/fashion-fit/photos' / (product['product_id']+'.webp')
    photo = bpy.data.images.load(str(source), check_existing=True)
    width, height = photo.size
    pixels = photo.pixels[:]
    size = 256 if design == 'short-sleeve' else 128
    image = bpy.data.images.new('Catalog fabric '+product['product_id'], width=size, height=size, alpha=True)
    values = []
    for y in range(size):
        for x in range(size):
            # Same checked-fabric crop as scripts/prepare_real_catalog.py.
            # Color-block jackets use their existing full native UV reference.
            if design == 'oversized':
                sx, sy = 245 + int(x*120/size), height-300+int(y*120/size)
            elif design == 'short-sleeve':
                # Mirror-safe resort pattern crop from center torso (avoids transparent cut borders)
                u = x / size
                v = y / size
                tu = 1.0 - abs(2.0 * u - 1.0)
                tv = 1.0 - abs(2.0 * v - 1.0)
                sx, sy = int((0.36 + tu * 0.28) * width), int((0.26 + tv * 0.42) * height)
            else:
                sx, sy = int((.28+x/size*.44)*width), int((.25+y/size*.48)*height)
            sx, sy = min(width-1,max(0,sx)), min(height-1,max(0,sy))
            index = 4*(sy*width+sx)
            values.extend((*pixels[index:index+3], 1.))
    image.pixels.foreach_set(values)
    image.update()
    image.pack()
    return image


def apply_fabric_material(mesh, product, source_files=()):
    import bpy

    family = fabric_family(product)
    roughness, sheen, sheen_roughness, normal_strength, _ = FABRICS[family]
    material = bpy.data.materials.new(product['product_id'])
    color = product['colors'][0]['hex']
    material.diffuse_color = tuple(((int(color[i:i+2], 16)/255 + .055)/1.055)**2.4
                                  if int(color[i:i+2], 16)/255 > .04045
                                  else int(color[i:i+2], 16)/255/12.92
                                  for i in (1,3,5)) + (1.,)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = 0
    # The glTF sheen extension stores a color factor instead of a separate weight.
    # Tint sheen by the fabric's own linear base color so dark fabrics never get white/silver glare in Three.js!
    base_lin = material.diffuse_color
    shader.inputs['Sheen Weight'].default_value = min(0.28, sheen * 0.65)
    shader.inputs['Sheen Roughness'].default_value = max(0.72, sheen_roughness)
    shader.inputs['Sheen Tint'].default_value = (
        base_lin[0] * (0.45 + 0.35 * sheen),
        base_lin[1] * (0.45 + 0.35 * sheen),
        base_lin[2] * (0.45 + 0.35 * sheen),
        1.0,
    )

    texture = nodes.new('ShaderNodeTexImage')
    pattern = product.get('visual_material', {}).get('texture_asset')
    if product.get('design_type') == 'windbreaker':
        texture.image = windbreaker_colorblock_image()
    elif pattern:
        root = Path(__file__).resolve().parents[2] / 'data/fashion_fit'
        texture.image = catalog_pattern(product, root / pattern)
    else:
        texture.image = tile_image(family, product['colors'][0]['hex'])
    links.new(texture.outputs['Color'], shader.inputs['Base Color'])

    normal = nodes.new('ShaderNodeTexImage')
    native_normal = source_bump_normal(source_files)
    normal.image = native_normal or tile_image(family, map_kind='normal')
    rough_tex = nodes.new('ShaderNodeTexImage')
    rough_tex.image = tile_image(family, map_kind='roughness')
    tiled = nodes.new('ShaderNodeMapping')
    tile_scale = 8 if family in {'ribbed_knit', 'worsted_wool'} else 7
    tiled.inputs['Scale'].default_value = (tile_scale, tile_scale, 1)
    uv = nodes.new('ShaderNodeUVMap')
    if not mesh.data.uv_layers:
        raise ValueError('Garment requires native textile UVs')
    uv.uv_map = mesh.data.uv_layers[0].name
    links.new(uv.outputs['UV'], tiled.inputs['Vector'])
    links.new(tiled.outputs['Vector'], rough_tex.inputs['Vector'])
    links.new(rough_tex.outputs['Color'], shader.inputs['Roughness'])
    if native_normal:
        links.new(uv.outputs['UV'], normal.inputs['Vector'])
    if pattern:
        if product.get('design_type') == 'short-sleeve':
            from math import atan2, pi as _pi
            from .collection_geometry import torso_vertical_bounds
            pat_uv = mesh.data.uv_layers.new(name='CatalogPattern')
            hem_p, _ = torso_vertical_bounds([v.co for v in mesh.data.vertices])
            for poly in mesh.data.polygons:
                for loop_i in poly.loop_indices:
                    pt = mesh.data.vertices[mesh.data.loops[loop_i].vertex_index].co
                    ang = atan2(pt.x, -pt.y)
                    pat_uv.uv[loop_i].vector = ((ang / (2.0 * _pi) + 0.5) * 2.6, (pt.z - hem_p) * 2.2)
            mesh.data.uv_layers.active_index = 0
            pat_node = nodes.new('ShaderNodeUVMap')
            pat_node.uv_map = pat_uv.name
            links.new(pat_node.outputs['UV'], texture.inputs['Vector'])
        else:
            links.new(uv.outputs['UV'], texture.inputs['Vector'])
    if not native_normal:
        links.new(tiled.outputs['Vector'], normal.inputs['Vector'])
    if not pattern:
        links.new(tiled.outputs['Vector'], texture.inputs['Vector'])
    normal_map = nodes.new('ShaderNodeNormalMap')
    normal_map.uv_map = uv.uv_map
    normal_map.inputs['Strength'].default_value = normal_strength
    links.new(normal.outputs['Color'], normal_map.inputs['Color'])
    links.new(normal_map.outputs['Normal'], shader.inputs['Normal'])

    mesh.data.materials.clear()
    mesh.data.materials.append(material)
    print_reference = product.get('visual_material', {}).get('print_reference')
    if print_reference and product.get('product_id') != 'studio-jacket-hoodie':
        apply_front_print(mesh, material, product['colors'][0]['hex'], print_reference)
    return {'family': family, 'normal': 'native_bump_bake' if native_normal else 'tiled_fabric',
            'base_color': pattern or 'tiled_product_color',
            'roughness': roughness, 'sheen': sheen, 'normal_strength': normal_strength,
            'print_reference': print_reference}


def apply_front_print(mesh, base_material, color, reference):
    """Project a cropped licensed print onto the front torso, using a second UV set."""
    import bpy
    from .collection_geometry import torso_vertical_bounds

    root = Path(__file__).resolve().parents[2]
    image_key = f'VTO print {reference["path"]} {color}'
    image = bpy.data.images.get(image_key)
    if image is None:
        photo = bpy.data.images.load(str(root/reference['path']), check_existing=True)
        width, height = photo.size
        source = photo.pixels[:]
        x0,y0,x1,y1 = reference['crop_px']
        if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
            raise ValueError('Catalog print crop exceeds the source image')
        base = tuple(int(color[i:i+2], 16)/255 for i in (1,3,5))
        image = bpy.data.images.new(image_key, width=x1-x0, height=y1-y0, alpha=True)
        pixels = []
        for y in range(height-y1, height-y0):
            for x in range(x0, x1):
                source_x = x0+x1-1-x if reference.get('unmirror') else x
                offset = 4*(y*width+source_x)
                rgb = source[offset:offset+3]
                # Isolate light ink (dark shirt) or dark ink (light shirt) and feather crop boundary.
                edge = min(x-x0, x1-1-x, y-(height-y1), height-y0-1-y)
                if reference.get('ink_mode') == 'dark':
                    ink_val = min(1., max(0., (0.78 - max(rgb)) / 0.35))
                else:
                    thresh = reference.get('ink_threshold', 0.17)
                    ink_val = min(1., max(0., (max(rgb) - thresh) / 0.18))
                ink = min(1., edge/8) * ink_val * source[offset+3]
                pixels.extend((*[cloth+(ink_color-cloth)*ink for cloth,ink_color in zip(base,rgb)], 1.))
        image.pixels.foreach_set(pixels)
        image.update()
        image.pack()

    uv = mesh.data.uv_layers.new(name='CatalogPrint')
    # Normal and base textile retain the original MHCLO UV layer.
    mesh.data.uv_layers.active_index = 0
    mesh.data.update()
    material = base_material.copy()
    material.name += ' · catalog print'
    mesh.data.materials.append(material)
    index = len(mesh.data.materials) - 1
    nodes, links = material.node_tree.nodes, material.node_tree.links
    print_texture = nodes.new('ShaderNodeTexImage')
    print_texture.image = image
    print_texture.extension = 'EXTEND'
    print_uv = nodes.new('ShaderNodeUVMap')
    print_uv.uv_map = uv.name
    links.new(print_uv.outputs['UV'], print_texture.inputs['Vector'])
    links.new(print_texture.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
    hem, neck = torso_vertical_bounds([v.co for v in mesh.data.vertices])
    height = neck - hem
    torso_xs = [v.co.x for v in mesh.data.vertices if hem + height * 0.35 <= v.co.z <= hem + height * 0.80 and abs(v.co.x) < 0.28]
    chest_span = (max(torso_xs) - min(torso_xs)) if torso_xs else 0.40
    print_width = max(0.24, min(0.36, chest_span * 0.72))
    side = sorted(v.co.y for v in mesh.data.vertices)[len(mesh.data.vertices)//2]
    for polygon in mesh.data.polygons:
        if polygon.center.y >= side or polygon.normal.y >= -.1:
            continue
        polygon.material_index = index
        for loop in polygon.loop_indices:
            point = mesh.data.vertices[mesh.data.loops[loop].vertex_index].co
            uv.uv[loop].vector = (point.x / print_width + .5, (point.z-hem-height*.47)/(height*.37))
