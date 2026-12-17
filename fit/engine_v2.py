"""Versioned measurement scoring. Parameters require independent calibration."""
import json
from pathlib import Path

from fit.measurement_contract import DIMENSIONS, FabricProperties, Measurement, normalize_measurement

CONFIG = json.loads(Path(__file__).with_name("v2_profiles.json").read_text(encoding="utf-8"))
ALIASES = {"t_shirt": "tshirt", "trousers": "pants"}


def resolve_fit_profile(category, preference):
    category = ALIASES.get(category, category)
    if category not in CONFIG["profiles"] or preference not in CONFIG["preference_shift"]:
        raise ValueError("Unsupported garment category or fit preference")
    return CONFIG["profiles"][category], CONFIG["preference_shift"][preference]


def compatible_pair(region, body, garment):
    b, bk = normalize_measurement(region, body, body=True)
    g, gk = normalize_measurement(region, garment, body=False)
    positions = CONFIG["position_profiles"][region]
    if body.position != garment.position or body.position not in positions or bk != gk:
        raise ValueError(f"{region}: body and garment measurement positions or methods differ")
    return b, g, bk


def material_allowance(region, garment_cm, properties):
    rules = CONFIG["material"]
    demo = (properties is not None and properties.verification_status == "demo_synthetic"
            and properties.measurement_method == "synthetic_demo")
    if (properties is None or region not in rules["scored_regions"]
            or (not demo and (properties.verification_status != "verified"
                              or properties.measurement_method not in rules["eligible_methods"]
                              or properties.measurement_load_n is None))
            or properties.fabric_zone not in rules["eligible_fabric_zones"]
            or not (properties.source_reference or "").strip()
            or not properties.stretch_horizontal
            or properties.elastic_recovery is None
            or properties.elastic_recovery < rules["recovery_min_fraction"]):
        return 0.0
    ceiling = {"woven": 1.0, "twill": .75, "knit": rules["max_allowance_cm"]}.get(
        properties.construction, rules["max_allowance_cm"])
    return min(ceiling, garment_cm * properties.stretch_horizontal
               * rules["max_fraction_used"])


def evaluate_regions(body: dict[str, Measurement], garment: dict[str, Measurement],
                     category: str, preference: str = "regular",
                     material: FabricProperties | None = None,
                     verification: str = "user_supplied", design: str | None = None) -> dict:
    profile, shifts = resolve_fit_profile(category, preference)
    if design in ('raglan', 'oversized-drop-shoulder'):
        # A dropped seam or raglan seam is not an across-shoulder fit landmark.
        profile = {name: rule for name, rule in profile.items() if name != 'shoulder'}
    for dimension in (body.keys() | garment.keys()) - DIMENSIONS:
        raise ValueError(f"Unsupported dimension: {dimension}")
    regions, missing, reasons = {}, [], []
    body_cm, garment_cm = {}, {}
    for region, (low, target, high, falloff, weight, critical) in profile.items():
        if region not in body or region not in garment:
            missing.append(region)
            reasons.append(f"{region}: missing body or garment measurement")
            continue
        try:
            b, g, kind = compatible_pair(region, body[region], garment[region])
        except ValueError as exc:
            missing.append(region)
            reasons.append(str(exc))
            continue
        body_cm[region], garment_cm[region] = b, g
        shift = shifts[kind]
        low, target, high = low + shift, target + shift, high + shift
        allowance = material_allowance(region, g, material)
        ease = g - b
        adjusted = ease + allowance if ease < low else ease
        if ease < low:
            adjusted = min(low, adjusted)
        label = "Too Tight" if adjusted < low else "Too Loose" if adjusted > high else "Good"
        score = max(0.0, 100 - 100 * max(low-adjusted, adjusted-high, 0) / falloff)
        regions[region] = dict(score=score, label=label, ease_cm=round(ease, 4),
                               violation_cm=round(max(low-adjusted, adjusted-high, 0), 4),
                               optimal_ease_cm=target, material_allowance_cm=round(allowance, 4)
                               if ease < low else 0, weight=weight, critical=critical)
        if label != "Good":
            reasons.append(f"{region}: {label}")
    complete = len(regions) == len(profile)
    labels = {row["label"] for row in regions.values()}
    final = None
    if complete:
        base = sum(r["score"] * r["weight"] for r in regions.values()) / sum(
            r["weight"] for r in regions.values())
        penalty = CONFIG["penalty"]
        worst = min(r["score"] for r in regions.values())
        final = round(max(0, min(100, base - penalty["coefficient"] * max(0, penalty["floor"]-worst))), 2)
    used = any(r["material_allowance_cm"] for r in regions.values())
    display = lambda k: "chest" if k == "bust" else k
    return dict(status="success" if complete else "insufficient_data", fit_score=final,
                fit_class=("Too Tight" if "Too Tight" in labels else
                           "Too Loose" if "Too Loose" in labels else "Good") if complete else None,
                regions=regions, reasons=reasons, missing_data=missing,
                region_evaluations={display(k): r["label"] for k, r in regions.items()},
                diagnostics={f"{display(k)}_ease_cm": r["ease_cm"] for k, r in regions.items()},
                body_measurements=body_cm, garment_specs=garment_cm,
                material_adjustment="applied" if used else "not_applied",
                method="multi_region_measurements", source="module", notes=reasons,
                data_quality=dict(measurement_coverage=len(regions)/len(profile),
                                  source_verification=verification, measurement_compatibility=complete,
                                  material_property_availability=material is not None,
                                  body_measurement_provenance={k:v.provenance for k,v in body.items()},
                                  algorithm_version=CONFIG["version"],
                                  calibration_status=CONFIG["calibration_status"]))


def recommend_sizes(results):
    def ranking(size):
        assessment = results[size]
        violation = sum(max(.1, region['weight']) * region.get('violation_cm', 0)
                        * (2 if region['critical'] else 1) for region in assessment['regions'].values())
        return (-(assessment['fit_score'] - violation), violation, size)

    ranked = sorted(
        (size for size, result in results.items() if result["status"] == "success"),
        key=ranking,
    )
    suitable = [size for size in ranked if results[size]['fit_class'] == 'Good'
                and not any(r['critical'] and r['label'] == 'Too Tight' for r in results[size]['regions'].values())]
    best = suitable[0] if suitable else None
    closest = ranked[0] if ranked and best is None else None
    return dict(status="success" if best else "no_suitable_size", recommended_size=best,
                ranked_sizes=suitable + [size for size in ranked if size not in suitable],
                closest_available_size=closest,
                closest_size_reasons=results[closest]["reasons"] if closest else [],
                recommendation_reason=("Best final Fit score after weighted regional violations among sizes with Good fit" if best else
                                       "No evaluated size has a Good overall fit"),
                alternative_sizes=suitable[1:],
                score_by_size={k:v["fit_score"] for k,v in results.items()},
                fit_class_by_size={k:v["fit_class"] for k,v in results.items()},
                region_evaluations={k:v["regions"] for k,v in results.items()},
                reasons={k:v["reasons"] for k,v in results.items()},
                missing_data={k:v["missing_data"] for k,v in results.items()})
