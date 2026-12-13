"""Body Builder measurement targets and demo anthropometric estimates, in cm."""
from math import isfinite


def extend_body_parameters(parameters, *, refresh_estimates=False):
    if not parameters:
        return parameters
    values = dict(parameters.get("measurements_cm") or {})
    sources = dict(parameters.get("measurement_source") or {})

    def add(key, value):
        if value is not None and (values.get(key) is None or (
                refresh_estimates and sources.get(key) == "estimated")):
            values[key] = round(value, 2)
            sources[key] = "estimated"
        elif values.get(key) is not None:
            sources.setdefault(key, "estimated")

    if height := parameters.get("height_cm"):
        weight = parameters.get("weight_kg")
        bmi = weight / (height / 100) ** 2 if weight else 22
        adjustment = 1.6 * (min(36, max(15, bmi)) - 22)
        defaults = {"chest_cm": .53 * height + adjustment, "waist_cm": .45 * height + adjustment,
                    "hip_cm": .55 * height + adjustment, "shoulder_width_cm": .24 * height,
                    "inseam_cm": .46 * height}
        for key, value in defaults.items():
            if values.get(key) is None:
                add(key, value)

    add("bust_cm", values.get("chest_cm"))
    add("natural_waist_cm", values.get("waist_cm"))
    if values.get("bust_cm") is not None:
        values["chest_cm"] = values["bust_cm"]
    if values.get("natural_waist_cm") is not None:
        values["waist_cm"] = values["natural_waist_cm"]
    for key in ("shoulder_width_cm", "hip_cm", "inseam_cm"):
        add(key, None)
    waist, hip = values.get("natural_waist_cm"), values.get("hip_cm")
    if waist and hip:
        # Interpolate circumference through the waist-to-full-hip segment.
        for rise, fraction in (("high", .15), ("mid", .40), ("low", .65)):
            add(f"{rise}_rise_waist_cm", waist + fraction * (hip - waist))
        add("thigh_cm", .53 * hip + .06 * waist)
    if height := parameters.get("height_cm"):
        add("torso_length_cm", .35 * height)
        add("arm_length_cm", .34 * height)
        add("leg_length_cm", .60 * height)
    if bust := values.get("bust_cm"):
        add("upper_arm_cm", .29 * bust)
    return dict(parameters, measurements_cm=values, measurement_source=sources)


BODY_LANDMARKS = {
    "bust": ("bust_cm", "full_bust", "circumference"),
    "shoulder": ("shoulder_width_cm", "across_shoulder", "linear_length"),
    "waist": ("natural_waist_cm", "natural_waist", "circumference"),
    "hip": ("hip_cm", "full_hip", "circumference"),
    "thigh": ("thigh_cm", "full_thigh", "circumference"),
    "inseam": ("inseam_cm", "crotch_to_ankle", "linear_length"),
    "outseam": ("leg_length_cm", "waist_to_ankle", "linear_length"),
    "garment_length": ("torso_length_cm", "shoulder_to_waist", "linear_length"),
    "sleeve_length": ("arm_length_cm", "shoulder_to_wrist", "linear_length"),
    "bicep": ("upper_arm_cm", "full_upper_arm", "circumference"),
}
WAIST_LANDMARKS = {f"waistband_{rise}_rise": f"{rise}_rise_waist_cm"
                   for rise in ("low", "mid", "high")}


def body_measurements_for_chart(parameters, chart):
    from fit.measurement_contract import Measurement

    parameters = extend_body_parameters(parameters) or {}
    values = parameters.get("measurements_cm", {})
    sources = parameters.get("measurement_source", {})
    landmarks = dict(BODY_LANDMARKS)
    if "waist" in chart and chart["waist"].position in WAIST_LANDMARKS:
        position = chart["waist"].position
        landmarks["waist"] = WAIST_LANDMARKS[position], position, "circumference"
    output = {}
    for dimension, (key, position, kind) in landmarks.items():
        value = values.get(key)
        if dimension not in chart or not isinstance(value, (int, float)) or not isfinite(value) or value <= 0:
            continue
        source = sources.get(key, "estimated")
        output[dimension] = Measurement(value=value, position=position, kind=kind, unit="cm",
                                        method=f"body_builder_{source}", provenance={
                                            "manual": "user_entered",
                                            "mesh_measured": "mesh_derived",
                                            "estimated": "body_builder_estimated",
                                        }.get(source, "body_builder_target"))
    return output
