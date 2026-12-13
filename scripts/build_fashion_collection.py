"""Build deterministic synthetic collection specifications before asset production.

Nothing is published until the rendered assets have passed acceptance.
"""
import json
from pathlib import Path

from fit.demo_data import demo_fabric


ROOT = Path(__file__).resolve().parents[1] / 'data' / 'fashion_fit'
DESIGNS = {
    'tshirt': ['slim-fit', 'regular-crew', 'oversized-drop-shoulder', 'v-neck', 'raglan', 'longline'],
    'shirt': ['oxford-long-sleeve', 'slim-fit', 'short-sleeve', 'cuban-collar', 'mandarin-collar', 'oversized'],
    'jacket': ['bomber', 'denim', 'hoodie', 'blazer', 'cardigan', 'windbreaker'],
    'pants': ['skinny', 'straight', 'wide-leg', 'tapered', 'cargo', 'jogger'],
}
COLORS = ['#324b63', '#e5ddd0', '#697d65', '#a45d4a', '#434453', '#ac884e']
SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']


def specifications(category, design, index):
    """Authored rest-garment dimensions in cm, shared with future mesh generation."""
    if category == 'pants':
        thighs = [55, 62, 74, 66, 70, 65]
        knees = [35, 44, 64, 43, 51, 44]
        openings = [28, 43, 66, 32, 46, 25]
        return dict(waist=82, hip=[96, 101, 110, 105, 108, 104][index],
                    thigh=thighs[index], knee=knees[index], hem=openings[index],
                    inseam=[77, 78, 79, 76, 78, 73][index],
                    outseam=[103, 105, 108, 103, 106, 101][index],
                    front_rise=27 + index * .5, back_rise=37 + index * .5)
    ease = [0, 6, 20, 8, 10, 14][index]
    base = 102 if category == 'tshirt' else 108 if category == 'shirt' else 116
    sleeve = [21, 23, 27, 22, 24, 25][index] if category == 'tshirt' else (
        [61, 62, 25, 27, 60, 64][index] if category == 'shirt' else [62, 61, 64, 63, 62, 65][index])
    return dict(bust=base + ease, waist=base + ease - (10 if index == 0 else 4),
                shoulder=[43, 45, 55, 46, 47, 49][index], bicep=35 + index * 2,
                sleeve_length=sleeve, garment_length=(80 if design == 'longline' else 67 + index),
                hem=base + ease - 2)


def build():
    products = []
    for category, designs in DESIGNS.items():
        for index, design in enumerate(designs):
            identifier = f'studio-{category}-{design}'
            base = specifications(category, design, index)
            chart = {}
            for size_index, size in enumerate(SIZES):
                steps = size_index - 2
                chart[size] = {key: round(value + steps * (
                    4 if key in {'bust', 'waist', 'hip', 'hem'} else
                    2 if key in {'thigh', 'knee', 'bicep'} else 1), 2)
                    for key, value in base.items()}
            group = 'denim' if category == 'pants' else 'jacket' if category == 'jacket' else 'woven' if category == 'shirt' else 'knit'
            products.append(dict(
                product_id=identifier, internal_sku=f'STUDIO-{category}-{design}'.upper(),
                brand='VTO Studio', name={'tshirt':'T-shirt','shirt':'Shirt','jacket':'Jacket','pants':'Pants'}[category]+' '+design.replace('-', ' ').title(), category=category,
                design_index=index, generation_chart=chart,
                gender='unisex', design_type=design,
                fit_style='slim' if design in {'skinny', 'slim-fit'} else 'oversized' if 'oversized' in design else 'regular',
                provenance='demo_synthetic', colors=[dict(name='Studio color', hex=COLORS[index])],
                size_chart=chart, available_sizes=SIZES,
                geometry_spec=dict(unit='cm', measurement_state='unworn',
                                   waist_position='waistband_mid_rise' if category == 'pants' else 'natural_waist',
                                   authored_dimensions=base, design=design),
                fabric_profile=demo_fabric(group),
                visual_material=dict(roughness=.85 if group == 'denim' else .7, metallic=0),
                garment_asset=None, image_asset=None, acceptance_status='awaiting_geometry',
            ))
    target = ROOT / 'collection.json'
    target.write_text(json.dumps(dict(provenance='demo_synthetic', products=products),
                                 ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'{len(products)} designs / {sum(len(p["size_chart"]) for p in products)} sizes; assets pending')


if __name__ == '__main__':
    build()
