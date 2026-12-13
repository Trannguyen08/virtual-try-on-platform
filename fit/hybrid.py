"""Shared training/inference features and the hybrid Fit decision."""
from functools import lru_cache
import logging
from pathlib import Path

from fit.engine_v2 import ALIASES
from fit.measurement_contract import normalize_measurement

ARTIFACT = Path(__file__).resolve().parents[1] / 'data/fashion_fit/hybrid_fit.joblib'
VERSION = 'hybrid-fit-1.0'
TOP = ('bust', 'shoulder', 'waist', 'bicep', 'hem', 'garment_length', 'sleeve_length')
PANTS = ('waist', 'hip', 'thigh', 'inseam', 'outseam', 'front_rise', 'back_rise', 'hem')
FABRIC_FIELDS = ('stretch_horizontal', 'stretch_vertical', 'elastic_recovery', 'gsm', 'thickness_mm',
                 'stiffness', 'drape_coefficient', 'construction')


def features(body, garment, parameters, category, brand, size, preference, fabric):
    category = ALIASES.get(category, category)
    parameters = parameters or {}
    targets = parameters.get('measurements_cm') or {}
    row = dict(category=category, brand=brand or 'unknown', size=size, preference=preference,
               gender=parameters.get('gender') or 'unknown')
    for key in ('height_cm', 'weight_kg'):
        if value := parameters.get(key):
            row[key] = value
    if 'height_cm' in row and 'weight_kg' in row:
        row['bmi'] = row['weight_kg'] / (row['height_cm'] / 100) ** 2
    target_keys = ('hip_cm', 'thigh_cm', 'leg_length_cm', 'inseam_cm', 'low_rise_waist_cm',
                   'mid_rise_waist_cm', 'high_rise_waist_cm') if category == 'pants' else (
                       'torso_length_cm', 'arm_length_cm', 'upper_arm_cm')
    row.update({key: targets[key] for key in (*target_keys, 'natural_waist_cm') if targets.get(key)})
    relevant_proportions = ('hips', 'leg_length', 'belly', 'buttocks') if category == 'pants' else (
        'shoulder_width', 'chest', 'waist', 'arm_length')
    proportions = parameters.get('proportions') or {}
    row.update({f'proportion_{key}': proportions[key] for key in relevant_proportions if key in proportions})
    for key in PANTS if category == 'pants' else TOP:
        try:
            b = normalize_measurement(key, body[key], body=True)[0] if key in body else None
            g = normalize_measurement(key, garment[key], body=False)[0] if key in garment else None
        except ValueError:
            continue
        if b:
            row[f'body_{key}'] = b
        if g:
            row[f'garment_{key}'] = g
        if b and g:
            row[f'delta_{key}'] = g - b
            row[f'ratio_{key}'] = g / b
    if 'waist' in garment:
        row['waist_position'] = garment['waist'].position
    if fabric:
        row.update({key: getattr(fabric, key) for key in FABRIC_FIELDS if getattr(fabric, key) is not None})
        aliases = {'elastane': 'spandex', 'lycra': 'spandex', 'rayon': 'viscose',
                   'recycled cotton': 'cotton', 'australian wool': 'wool'}
        for fiber, fraction in (fabric.fiber_composition or {}).items():
            key = fiber.casefold()
            key = 'fiber_' + aliases.get(key, key)
            row[key] = row.get(key, 0) + fraction
    return row


def extra_regions(row):
    if row['category'] == 'pants':
        ranges = {'thigh': (1, 9), 'inseam': (-4, 5), 'outseam': (-5, 5)}
    else:
        ranges = {'bicep': (1, 10), 'garment_length': (-2, 19),
                  'sleeve_length': (-43, -27) if row['category'] == 'tshirt' else (-6, 6)}
    regions = {}
    for key, (low, high) in ranges.items():
        if f'delta_{key}' not in row:
            continue
        ease = row[f'delta_{key}']
        length = key in ('inseam', 'outseam', 'garment_length', 'sleeve_length')
        below, above = ('Too Short', 'Too Long') if length else ('Too Tight', 'Too Loose')
        label = below if ease < low else above if ease > high else 'Good'
        distance = max(low - ease, ease - high, 0)
        regions[key] = dict(score=round(max(0, 100 - 7 * distance), 2), label=label,
                            ease_cm=round(ease, 2), violation_cm=round(distance, 2),
                            critical=key in ('thigh', 'bicep') and ease < -3,
                            weight=0, material_allowance_cm=0)
    return regions


@lru_cache(maxsize=1)
def load_model(artifact_mtime_ns):
    import joblib

    bundle = joblib.load(ARTIFACT)
    if bundle['version'] != VERSION:
        raise ValueError('Unexpected Fit model version')
    return bundle


def apply_hybrid(result, row):
    result['ml'] = {'status': 'insufficient_data'}
    if result['status'] != 'success':
        return result
    try:
        model = load_model(ARTIFACT.stat().st_mtime_ns)
        vector = model['preprocessing'].transform([row])
        label = str(model['classifier'].predict(vector)[0])
        confidence = float(max(model['classifier'].predict_proba(vector)[0]))
        score = float(model['regressor'].predict(vector)[0])
    except Exception:
        logging.getLogger(__name__).exception('Fit model inference unavailable')
        result['ml'] = {'status': 'fallback', 'reason': 'model_unavailable'}
        return result
    result['ml'] = dict(status='applied', version=VERSION, fit_class=label, fit_score=round(score, 2),
                        class_vote_share=round(confidence, 4))
    result['method'] = 'hybrid_ml_measurements'
    geometric_class = result['fit_class']
    additions = extra_regions(row)
    result['regions'].update(additions)
    tight = any(region['critical'] and region['label'] == 'Too Tight' for region in result['regions'].values())
    result['fit_class'] = 'Too Tight' if tight else geometric_class
    if geometric_class == 'Good' and not tight and confidence >= .72:
        result['fit_class'] = label
    baseline_score = result['fit_score']
    secondary_score = (sum(region['score'] for region in additions.values()) / len(additions)
                       if additions else baseline_score)
    geometric_score = .80 * baseline_score + .20 * secondary_score
    final = .60 * score + .40 * geometric_score
    if tight:
        final = min(final, baseline_score, 79)
    if result['fit_class'] != 'Good':
        final = min(final, 79)
    result['fit_score'] = round(max(0, min(100, final)), 2)
    result['reasons'].extend(f'{key}: {region["label"]}' for key, region in additions.items()
                             if region['label'] != 'Good')
    if label != 'Good' and result['fit_class'] == label:
        result['reasons'].append(f'ML: {label}')
    return result
