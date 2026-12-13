"""Train the Fashion Fit classifiers on reproducible synthetic scenarios."""
import json
from collections import Counter

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.feature_extraction import DictVectorizer
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, mean_absolute_error, mean_squared_error

from body.fit_measurements import body_measurements_for_chart, extend_body_parameters
from fit.demo_data import FABRICS, complete_demo_chart, demo_fabric
from fit.engine_v2 import evaluate_regions
from fit.hybrid import ARTIFACT, VERSION, extra_regions, features
from fit.measurement_contract import FabricProperties, Measurement

SEED = 24117
CATEGORIES = ('tshirt', 'shirt', 'jacket', 'pants')
LABELS = ('Too Tight', 'Good', 'Too Loose')


def synthetic_split(rng, count, brands):
    bodies, products = [], []
    for _ in range(max(450, count // 8)):
        height = float(np.clip(rng.normal(170, 10), 145, 200))
        bmi = float(np.clip(rng.normal(23, 3.4), 17, 35))
        waist = .48 * height + 2.1 * (bmi - 23) + rng.normal(0, 4)
        bodies.append(extend_body_parameters(dict(height_cm=height, weight_kg=bmi*(height/100)**2,
            gender=str(rng.choice(('male', 'female', 'neutral'))), measurements_cm=dict(
                chest_cm=waist + rng.uniform(7, 23), waist_cm=waist, hip_cm=waist + rng.uniform(10, 26),
                shoulder_width_cm=.24 * height + rng.normal(0, 2.5), inseam_cm=.46 * height + rng.normal(0, 2)),
            proportions={key: float(rng.uniform(.25, .75)) for key in
                         ('hips', 'leg_length', 'belly', 'buttocks', 'shoulder_width', 'chest', 'waist', 'arm_length')})))
    for _ in range(max(80, count // 50)):
        category = str(rng.choice(CATEGORIES))
        fabric = FabricProperties.model_validate(demo_fabric(str(rng.choice(list(FABRICS)))))
        products.append((category, str(rng.choice(brands)), fabric,
                         rng.normal(0, (3.0, 1.4, 3.0)), rng.uniform(.85, 1.15),
                         str(rng.choice(('natural_waist', 'waistband_low_rise', 'waistband_mid_rise', 'waistband_high_rise')))))
    rows, labels, scores = [], [], []
    for _ in range(count):
        parameters = bodies[rng.integers(len(bodies))]
        category, brand, fabric, cut, grades, waist_position = products[rng.integers(len(products))]
        body = parameters['measurements_cm']
        preference = str(rng.choice(('regular', 'slim', 'oversized')))
        shift = float(rng.choice((-1, 0, 1), p=(.31, .38, .31)))
        if category == 'pants':
            waist_key = waist_position.replace('waistband_', '') + '_waist_cm' if waist_position != 'natural_waist' else 'natural_waist_cm'
            waist_base = 90 + cut[0]
            hip_base = 103 + cut[2]
            ideal_grade = ((body[waist_key] + 4 - waist_base) + (body['hip_cm'] + 5 - hip_base)) / (12 * grades)
            size_id = int(np.clip(round(ideal_grade + 2 + shift), 0, 5))
            grade = (size_id - 2) * grades
            selected = {'waist': (waist_base + 6 * grade, waist_position),
                        'hip': (hip_base + 6 * grade, 'full_hip')}
        else:
            ease = {'tshirt': 6, 'shirt': 9, 'jacket': 14}[category]
            bust_base, waist_base = 99 + ease + cut[0], 82 + ease + cut[2]
            ideal_grade = ((body['bust_cm'] + ease - bust_base) +
                           (body['natural_waist_cm'] + ease - waist_base)) / (12 * grades)
            size_id = int(np.clip(round(ideal_grade + 2 + shift), 0, 5))
            grade = (size_id - 2) * grades
            selected = {'bust': (bust_base + 6 * grade, 'full_bust'),
                        'shoulder': (42 + cut[1] + 1.5 * grade, 'across_shoulder'),
                        'waist': (waist_base + 6 * grade, 'natural_waist')}
        size = ('XS', 'S', 'M', 'L', 'XL', 'XXL')[size_id]
        raw = {key: dict(value=float(value), unit='cm', position=position, method='synthetic_demo',
                         provenance='demo_synthetic', kind='linear_length' if key == 'shoulder' else 'circumference')
               for key, (value, position) in selected.items()}
        raw = complete_demo_chart(category, raw)
        for key in raw.keys() - selected.keys():
            raw[key]['value'] *= grades
        chart = {key: Measurement.model_validate(value) for key, value in raw.items()}
        measurements = body_measurements_for_chart(parameters, chart)
        row = features(measurements, chart, parameters, category, brand, size, preference, fabric)
        geometry = evaluate_regions(measurements, chart, category, preference, fabric)
        extra = extra_regions(row)
        extra_score = np.mean([region['score'] for region in extra.values()]) if extra else 100
        comfort = (fabric.drape_coefficient - fabric.stiffness) * 3 + fabric.stretch_vertical * 5
        score = float(np.clip(.78 * geometry['fit_score'] + .22 * extra_score + comfort, 0, 100))
        label = geometry['fit_class']
        if any(region['critical'] for region in extra.values()):
            label = 'Too Tight'
        elif label == 'Good' and extra_score < 76:
            label = min(extra.values(), key=lambda region: region['score'])['label']
        rows.append(row)
        labels.append(label)
        scores.append(score)
    return rows, labels, scores


def main():
    rng = np.random.default_rng(SEED)
    dataset = json.loads((ARTIFACT.parent / 'dataset.json').read_text(encoding='utf-8'))
    brands = sorted({product['brand'] for product in dataset['products']})
    train, validation, test = [synthetic_split(rng, n, brands) for n in (12000, 2000, 2000)]
    preprocessing = DictVectorizer()
    x = preprocessing.fit_transform(train[0])
    classifier = RandomForestClassifier(n_estimators=64, max_depth=16, min_samples_leaf=3, n_jobs=1, random_state=SEED)
    regressor = RandomForestRegressor(n_estimators=64, max_depth=17, min_samples_leaf=3, n_jobs=1, random_state=SEED)
    classifier.fit(x, train[1])
    regressor.fit(x, train[2])
    metrics = dict(version=VERSION, seed=SEED, sklearn=sklearn.__version__, training_kind='synthetic',
                   split={name: len(split[0]) for name, split in zip(('train', 'validation', 'test'), (train, validation, test))},
                   training_labels=dict(Counter(train[1])))
    for name, split in [('validation', validation), ('test', test)]:
        encoded = preprocessing.transform(split[0])
        category = classifier.predict(encoded)
        score = regressor.predict(encoded)
        metrics[name] = dict(accuracy=accuracy_score(split[1], category),
                             classification=classification_report(split[1], category, labels=LABELS, output_dict=True),
                             confusion_matrix=confusion_matrix(split[1], category, labels=LABELS).tolist(),
                             mae=mean_absolute_error(split[2], score), rmse=mean_squared_error(split[2], score)**.5)
    metrics['labels'] = LABELS
    metrics['feature_schema'] = list(preprocessing.get_feature_names_out())
    metrics['regressor_importance'] = dict(zip(metrics['feature_schema'], regressor.feature_importances_.tolist()))
    pending = ARTIFACT.with_suffix('.pending.joblib')
    joblib.dump(dict(version=VERSION, preprocessing=preprocessing, classifier=classifier, regressor=regressor),
                pending, compress=3)
    pending.replace(ARTIFACT)
    ARTIFACT.with_suffix('.metrics.json').write_text(json.dumps(metrics, indent=2), encoding='utf-8')
    print(json.dumps({key: metrics['test'][key] for key in ('accuracy', 'mae', 'rmse')}))


if __name__ == '__main__':
    main()
