"""PBR fabric materials shared by collection export and native outfit refit."""

from math import cos, pi, sin, sqrt
from pathlib import Path

# roughness, sheen weight, sheen roughness, normal strength, weave frequency
FABRICS = {
    'cotton_knit': (.76, .27, .67, .10, 22),
    'cotton_woven': (.69, .19, .62, .08, 28),
    'denim': (.82, .18, .72, .14, 24),
    'polyester': (.59, .13, .43, .06, 30),
    'wool_blend': (.85, .42, .76, .12, 20),
}


def fabric_family(product):
    if product.get('design_type') in {'windbreaker'}:
        return 'polyester'
    if product.get('design_type') == 'denim' or product['fabric_profile'].get('construction') == 'twill':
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


def tile_image(family, color=None):
    import bpy

    kind = 'normal' if color is None else color
    key = f'VTO fabric {family} {kind} v1'
    cached = bpy.data.images.get(key)
    if cached:
        return cached
    dimension = 96
    image = bpy.data.images.new(key, width=dimension, height=dimension, alpha=True)
    normal = color is None
    image.colorspace_settings.name = 'Non-Color' if normal else 'sRGB'
    base = tuple(int(color[i:i+2], 16) / 255 for i in (1,3,5)) if color else ()
    step = 1/dimension
    pixels = []
    for iy in range(dimension):
        for ix in range(dimension):
            u, v = ix*step, iy*step
            if normal:
                nx = .42*(weave_height(family, u-step, v) - weave_height(family, u+step, v))
                ny = .42*(weave_height(family, u, v-step) - weave_height(family, u, v+step))
                length = sqrt(nx*nx + ny*ny + 1)
                pixels.extend((.5+.5*nx/length, .5+.5*ny/length, .5+.5/length, 1.))
            else:
                brightness = 1 + .012*weave_height(family, u, v)
                pixels.extend((*[min(1., c*brightness) for c in base], 1.))
    image.pixels.foreach_set(pixels)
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


def apply_fabric_material(mesh, product, source_files=()):
    import bpy

    family = fabric_family(product)
    roughness, sheen, sheen_roughness, normal_strength, _ = FABRICS[family]
    material = bpy.data.materials.new(product['product_id'])
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = 0
    shader.inputs['Sheen Weight'].default_value = sheen
    shader.inputs['Sheen Roughness'].default_value = sheen_roughness
    # The glTF sheen extension stores a color factor instead of a separate weight.
    shader.inputs['Sheen Tint'].default_value = (sheen, sheen*.96, sheen*.90, 1)

    texture = nodes.new('ShaderNodeTexImage')
    pattern = product.get('visual_material', {}).get('texture_asset')
    if pattern:
        root = Path(__file__).resolve().parents[2] / 'data/fashion_fit'
        texture.image = bpy.data.images.load(str(root / pattern), check_existing=True)
    else:
        texture.image = tile_image(family, product['colors'][0]['hex'])
    links.new(texture.outputs['Color'], shader.inputs['Base Color'])

    normal = nodes.new('ShaderNodeTexImage')
    native_normal = source_bump_normal(source_files)
    normal.image = native_normal or tile_image(family)
    tiled = nodes.new('ShaderNodeMapping')
    tiled.inputs['Scale'].default_value = (6, 6, 1)
    uv = nodes.new('ShaderNodeTexCoord')
    links.new(uv.outputs['UV'], tiled.inputs['Vector'])
    if not native_normal:
        links.new(tiled.outputs['Vector'], normal.inputs['Vector'])
    if not pattern:
        links.new(tiled.outputs['Vector'], texture.inputs['Vector'])
    normal_map = nodes.new('ShaderNodeNormalMap')
    normal_map.inputs['Strength'].default_value = normal_strength
    links.new(normal.outputs['Color'], normal_map.inputs['Color'])
    links.new(normal_map.outputs['Normal'], shader.inputs['Normal'])

    mesh.data.materials.clear()
    mesh.data.materials.append(material)
    print_reference = product.get('visual_material', {}).get('print_reference')
    if print_reference:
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
                # Isolate light ink against the dark shirt and feather the crop boundary.
                edge = min(x-x0, x1-1-x, y-(height-y1), height-y0-1-y)
                ink = min(1., edge/8) * min(1., max(0., (max(rgb)-.17)/.16)) * source[offset+3]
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
    height = neck-hem
    side = sorted(v.co.y for v in mesh.data.vertices)[len(mesh.data.vertices)//2]
    for polygon in mesh.data.polygons:
        if polygon.center.y >= side or polygon.normal.y >= -.1:
            continue
        polygon.material_index = index
        for loop in polygon.loop_indices:
            point = mesh.data.vertices[mesh.data.loops[loop].vertex_index].co
            uv.uv[loop].vector = (point.x/.29 + .5, (point.z-hem-height*.47)/(height*.37))
