"""Deterministic supplements for the explicitly seeded Fashion Fit demo."""
from fit.measurement_contract import Measurement, normalize_measurement

ALPHA_SIZES = ('XS', 'S', 'M', 'L', 'XL', 'XXL')


FABRICS = {
    'knit': ('knit', .19, .12, .88, .65, 175, .28, .43, {'cotton': 100}),
    'woven': ('woven', .035, .02, .83, .52, 145, .43, .56, {'cotton': 100}),
    'denim': ('twill', .045, .025, .86, .93, 335, .72, .75, {'cotton': 100}),
    'stretch': ('twill', .23, .12, .94, .78, 240, .48, .54,
                {'cotton': 52, 'polyester': 41, 'spandex': 7}),
    'sport': ('knit', .26, .17, .91, .43, 140, .22, .39, {'polyester': 100}),
    'jacket': ('woven', .06, .035, .85, 1.10, 270, .64, .69, {'wool': 70, 'polyester': 30}),
}


def demo_fabric(group, composition=None, gsm=None):
    construction, horizontal, vertical, recovery, thickness, mass, stiffness, drape, fibers = FABRICS[group]
    return dict(verification_status='demo_synthetic', fabric_zone='main',
                measurement_method='synthetic_demo', source_reference=f'https://example.invalid/fit-demo/fabric/{group}',
                fiber_composition=composition or fibers,
                composition_source='catalog' if composition else 'demo_synthetic', construction=construction,
                stretch_horizontal=horizontal, stretch_vertical=vertical, elastic_recovery=recovery,
                thickness_mm=thickness, gsm=gsm or mass, stiffness=stiffness,
                stiffness_unit='demo_index', drape_coefficient=drape)


def complete_demo_chart(category, specs):
    garment = {key: normalize_measurement(key, Measurement.model_validate(value), body=False)[0]
               for key, value in specs.items()}
    if category == 'pants':
        hip = garment['hip']
        supplements = {'thigh': (.57 * hip + 4, 'full_thigh'),
                       'inseam': (74 + .10 * (hip - 95), 'crotch_to_ankle'),
                       'outseam': (100 + .18 * (hip - 95), 'waist_to_ankle'),
                       'front_rise': (26 + .07 * (hip - 95), 'front_rise'),
                       'back_rise': (36 + .10 * (hip - 95), 'back_rise'),
                       'hem': (.36 * hip + 3, 'leg_opening')}
    else:
        bust = garment['bust']
        supplements = {'garment_length': (66 + .16 * (bust - 95), 'shoulder_to_hem'),
                       'sleeve_length': ((22 if category == 'tshirt' else 60) + .10 * (bust - 95), 'shoulder_to_cuff'),
                       'bicep': (.30 * bust + 5, 'full_upper_arm'),
                       'hem': (max(garment['waist'], .92 * bust), 'garment_hem')}
    return {**specs, **{key: dict(value=round(value, 2), unit='cm', position=position,
                                  kind='circumference' if key in ('thigh', 'bicep', 'hem') else 'linear_length',
                                  provenance='demo_synthetic', method='synthetic_demo_grading_v1')
                         for key, (value, position) in supplements.items() if key not in specs}}


def extend_alpha_sizes(sizes):
    """Grade missing alpha sizes from the nearest supplied size and keep source sizes."""
    ranked = {size: ALPHA_SIZES.index('XXL' if size == '2XL' else size)
              for size in sizes if size in (*ALPHA_SIZES, '2XL')}
    if len(ranked) != len(sizes):
        return {}
    generated = {}
    for index, size in enumerate(ALPHA_SIZES):
        if index in ranked.values():
            continue
        nearest = min(ranked, key=lambda key: abs(ranked[key] - index))
        steps = index - ranked[nearest]
        graded = {}
        for region, raw in sizes[nearest].items():
            normalized, kind = normalize_measurement(region, Measurement.model_validate(raw), body=False)
            increment = {'bust': 5, 'shoulder': 1.2, 'waist': 5, 'hip': 5}.get(region, 1.25)
            graded[region] = dict(value=round(normalized + increment * steps, 2), unit='cm', kind=kind,
                                  position=raw['position'], provenance='demo_synthetic',
                                  method='synthetic_demo_alpha_grading_v1')
        generated[size] = graded
    return generated


def external_demo_chart(category, gender):
    """Illustrative garment chart for uploaded pieces without measured dimensions."""
    male = gender != 'female'
    if category == 'pants':
        base = {'waist': (83 if male else 76, 'waistband_mid_rise'),
                'hip': (104 if male else 100, 'full_hip')}
    else:
        bulk = {'tshirt': 0, 'shirt': 4, 'jacket': 10}[category]
        base = {'bust': ((100 if male else 94) + bulk, 'full_bust'),
                'waist': ((90 if male else 82) + bulk, 'natural_waist'),
                'shoulder': (43 if male else 39, 'across_shoulder')}
    medium = {region: dict(value=float(value), position=position, unit='cm',
                           kind='linear_length' if region == 'shoulder' else 'circumference',
                           method='synthetic_demo_category_v1', provenance='demo_synthetic')
              for region, (value, position) in base.items()}
    sizes = {'M': medium, **extend_alpha_sizes({'M': medium})}
    return {size: {region: Measurement.model_validate(spec)
                   for region, spec in complete_demo_chart(category, specs).items()}
            for size, specs in sizes.items()}
