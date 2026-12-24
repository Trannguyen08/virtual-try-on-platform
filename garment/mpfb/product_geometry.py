"""Versioned demo geometry controls for MPFB previews, independent of Fit scoring."""

from math import isfinite

VERSION = "product-refit-v1"
PRODUCT_TEMPLATES = {
    "fit-be9eb00e0764ae57d614d32b": "demo-aylora-long-sleeve",
    "coolmate-daily-pants": "mh-male-trouser",
    "levis-501-original-jeans": "mh-jeans-straight",
    "mpfb-pants": "mh-trouser-chain",
    "levis-511-slim-jeans": "mh-wool-pants",
    "uniqlo-smart-ankle-pants": "mh-male-trousers-1",
    "hm-bootcut-flared-jeans": "mh-jeans-bootcut",
    "coolmate-streetwear-fleece-hoodie": "mpfb-aotest-hoodie",
    "uniqlo-ultralight-jacket": "mpfb-aotest-hoodie",
    "uniqlo-souffle-yarn-sweater": "mh-fisherman-sweater",
}
# Width/length multipliers over the refitted base, based on the product's demo cut.
TOPS = {
    "fit-a5f1ac4009f8835d6c236065": (1.06, 1.10, 1.30, .98, 1.02, .96, 1.04),
    "fit-ec95621991b08c7433c7bec6": (1.03, 1.09, 1.00, .98, 1.08, 1.00, 1.07),
    "fit-be9eb00e0764ae57d614d32b": (1.04, .95, .98, .98, 1.02, 1.24, 1.01),
    "fit-c2096d8629231cbca9cb13e7": (1.02, 1.06, .95, .97, 1.00, .91, 1.05),
    "fit-8ddf0afd49a97a69088a4faf": (1.13, 1.05, 1.04, 1.04, 1.11, 1.06, 1.11),
    "fit-a0483b7bfbbddf387581fa93": (1.04, 1.00, .96, 1.03, 1.01, .98, 1.04),
    "fit-8dda388559a8e7f0970d46ab": (1.05, 1.13, 1.02, 1.02, 1.06, 1.02, 1.11),
    "fit-4f85a6e53a61ea78487037b7": (1.08, 1.03, 1.00, 1.07, 1.02, 1.00, 1.04),
    "uniqlo-airism-cotton-tee": (1.14, 1.10, 1.12, 1.1, 1.08, 1.00, 1.13),
    "coolmate-compact-tee": (1.02, 1.00, .98, 1.01, 1.01, 1.00, 1.02),
    "uniqlo-oversized-oxford-shirt": (1.15, 1.13, 1.24, 1.12, 1.12, 1.03, 1.12),
    "coolmate-flannel-shirt": (1.06, 1.08, 1.20, 1.06, 1.03, .98, 1.06),
}
PANTS = {
    "fit-79b749fb6ffaf9af068fc9be": (1.02, 1.11, 1.14, .98, 1.05, .99),
    "fit-3b35e788b3516761669a77e3": (1.00, 1.03, 1.00, 1.01, .97, 1.01),
    "fit-3b5e22e19c62f625206bb6b8": (1.03, 1.09, 1.14, 1.20, 1.02, 1.06),
    "fit-6c3ac80df8996263122da97a": (1.02, 1.05, 1.02, 1.03, 1.00, 1.02),
    "levis-511-slim-jeans": (1.00, 1.00, .99, .97, 1.01, .99),
    "levis-501-original-jeans": (1.02, 1.04, 1.04, 1.05, 1.02, 1.00),
    "zara-tailored-wide-leg": (1.03, 1.12, 1.16, 1.22, 1.00, 1.04),
    "coolmate-daily-pants": (1.02, 1.04, 1.03, 1.02, 1.01, 1.00),
    "mpfb-pants": (1.02, 1.08, 1.07, 1.03, 1.03, 1.00),
    "uniqlo-smart-ankle-pants": (1.01, 1.01, .99, .94, 1.03, .93),
    "hm-bootcut-flared-jeans": (1.01, 1.03, 1.00, 1.21, .98, 1.05),
    "coolmate-french-terry-shorts": (1.06, 1.12, 1.08, 1.07, 1.02, 1.03),
    "coolmate-active-pro-shorts": (1.03, 1.06, 1.03, 1.02, .99, .90),
}


def product_geometry(product_id, category, size, chart):
    if product_id.startswith('studio-'):
        from .collection_geometry import collection_product, collection_source_key
        product = collection_product(product_id)
        if product is None or size not in product['available_sizes']:
            raise ValueError('Collection product or size is unavailable')
        return dict(collection_product=product_id, size=size, source_key=collection_source_key(product))
    selected = chart.get(size, {})
    base = chart.get("M") or next(iter(chart.values()), {})

    def ratio(*keys):
        for key in keys:
            a, b = selected.get(key), base.get(key)
            if all(isinstance(v, (float, int)) and isfinite(v) and v > 0 for v in (a, b)):
                return min(1.22, max(.90, a / b))
        return 1.0

    if category == "pants":
        hip, thigh, knee, opening, rise, length = PANTS.get(product_id, (1.,) * 6)
        return dict(version=VERSION, category=category, waist=ratio("waist"), hip=hip*ratio("hip"),
                    thigh=thigh*ratio("thigh", "hip"), knee=knee*ratio("knee", "hip"),
                    opening=opening*ratio("hem", "hip"), rise=rise*ratio("rise", "front_rise"),
                    length=length*ratio("outseam", "inseam", "length"))
    width, length, sleeve, sleeve_width, shoulder, neck, hem = TOPS.get(product_id, (1.,) * 7)
    return dict(version=VERSION, category=category, width=width*ratio("bust", "chest"),
                waist=width*ratio("waist"), length=length*ratio("length", "garment_length"),
                sleeve=sleeve*ratio("sleeve_length"), sleeve_width=sleeve_width*ratio("bicep"),
                shoulder=shoulder*ratio("shoulder"), neck=neck, hem=hem*ratio("hem", "waist"))


def deform_product(clothes, spec):
    if not spec:
        return
    vertices = clothes.data.vertices
    xs, ys, zs = ([getattr(v.co, axis) for v in vertices] for axis in "xyz")
    cx, cy = (min(xs) + max(xs))/2, (min(ys) + max(ys))/2
    half_width = (max(xs) - min(xs))/2
    bottom, top = min(zs), max(zs)
    height = top - bottom
    if min(half_width, height) < 1e-6:
        return
    leg_centers = {}
    if spec["category"] == "pants":
        for level in range(7):
            for side in (-1, 1):
                samples = [(x, y) for x, y, z in zip(xs, ys, zs)
                           if side * (x-cx) > 0 and abs((z-bottom)/height - level*.1) <= .08]
                if samples:
                    sample_x, sample_y = zip(*samples)
                    leg_centers[level, side] = ((min(sample_x) + max(sample_x))/2,
                                                 (min(sample_y) + max(sample_y))/2)
    for vertex in vertices:
        x, y, z = vertex.co.x, vertex.co.y, vertex.co.z
        h = (z - bottom)/height
        lateral = abs(x - cx)/half_width
        if spec["category"] == "pants":
            zones = ((0, "opening"), (.42, "knee"), (.60, "thigh"), (.78, "hip"), (1, "waist"))
            width = spec["waist"]
            for (low, key), (high, next_key) in zip(zones, zones[1:]):
                if h <= high:
                    t = (h - low)/(high - low)
                    width = spec[key]*(1-t) + spec[next_key]*t
                    break
            side = 1 if x >= cx else -1
            leg_x, leg_y = leg_centers.get((min(6, round(h*10)), side), (cx, cy))
            blend = min(1., max(0., (.71-h)/.20))
            anchor_x = cx + (leg_x-cx)*blend
            anchor_y = cy + (leg_y-cy)*blend
            vertex.co.x = anchor_x + (x - anchor_x)*width
            vertex.co.y = anchor_y + (y - anchor_y)*(1 + (width - 1)*.85)
            vertex.co.z = z - (1-h)*height*(spec["length"]-1) + max(0., (h-.70)/.30)*height*.32*(spec["rise"]-1)
        else:
            arm = min(1., max(0., (lateral-.56)/.44)) if h > .21 else 0.
            width = spec["shoulder"] if h > .76 else spec["width"] if h > .48 else spec["waist"]
            if h < .20:
                width += (spec["hem"]-width)*(1-h/.20)
            if h > .84 and lateral < .31:
                width *= 1 + (spec["neck"]-1)*(h-.84)/.16
            vertex.co.x = cx + (x-cx)*(width + arm*(spec["sleeve"]-1))
            vertex.co.y = cy + (y-cy)*(1 + (width-1)*.55 + arm*(spec["sleeve_width"]-1))
            vertex.co.z = z - (1-h)*height*(spec["length"]-1)*(1-arm) - arm*height*.42*(spec["sleeve"]-1)
