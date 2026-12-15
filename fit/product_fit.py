"""Validated fit assessment from explicitly supplied body and product dimensions."""
import math

from ai.models.dynamic_size_advisor import DynamicSizeMatcher

ALIASES = {
    "bust": ("bust", "chest", "chest_cm"),
    "waist": ("waist", "waist_cm"),
    "hip": ("hip", "hip_cm"),
    "shoulder": ("shoulder", "shoulder_width", "shoulder_width_cm"),
    "length": ("length", "length_cm"),
    "inseam": ("inseam", "inseam_cm"),
}


def normalize_dimensions(values):
    result = {}
    for key, aliases in ALIASES.items():
        try:
            present = [float(values[name]) for name in aliases if name in values]
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid dimension: {key}") from exc
        if not present:
            continue
        if any(not math.isfinite(value) or value <= 0 for value in present):
            raise ValueError(f"Invalid dimension: {key}")
        if max(present) - min(present) > 0.01:
            raise ValueError(f"Conflicting dimensions: {key}")
        result[key] = present[0]
    return result


def evaluate_measurements(body, specs, category, preference="regular", stretch=1.0):
    if preference not in {"regular", "slim", "oversized"}:
        raise ValueError("Unsupported fit preference")
    if not math.isfinite(stretch) or not 0.8 <= stretch <= 2.0:
        raise ValueError("Invalid stretch factor")
    body = normalize_dimensions(body)
    specs = normalize_dimensions(specs)
    category = "tshirt" if category == "t_shirt" else category
    if category not in {"tshirt", "shirt", "jacket", "pants", "trousers"}:
        raise ValueError("This garment category has no validated fit model")
    required = ("waist", "hip") if category in {"pants", "trousers"} else ("bust", "shoulder", "waist")
    for name in required:
        if name not in body or name not in specs:
            raise ValueError(f"Missing body or garment dimension: {name}")
    result = DynamicSizeMatcher().match_size_chart(
        body_measurements=body, size_chart={"current": specs},
        fit_preference=preference, garment_category=category, stretch_factor=stretch,
    )
    candidate = result["all_sizes_analysis"][0]
    regions = candidate["region_breakdown"]
    return {
        "status": "success", "fit_score": round(candidate["fit_score"], 1),
        "fit_class": candidate["fit_class"],
        "region_evaluations": {name: region["status"] for name, region in regions.items()},
        "diagnostics": {f"{name}_ease_cm": region["diff_cm"] for name, region in regions.items()},
        "reason": candidate.get("fit_category"),
        "source": "module", "method": "product_measurements",
        "body_measurements": body, "garment_specs": specs,
        "notes": ["Đánh giá từ số đo body đã nhập và bảng size sản phẩm đã lưu.",
                  "Kích thước mesh theo size và mô phỏng vải chưa được xác nhận."],
    }
