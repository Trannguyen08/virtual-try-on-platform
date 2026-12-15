"""Evaluate measurement rules on independently labelled wearer observations.

Input CSV columns: person_id, product_id, brand, category, size, preference,
stretch_factor, body_bust, body_waist, body_hip, body_shoulder,
garment_bust, garment_waist, garment_hip, garment_shoulder, label.
Labels must be human observations: Too Tight, Good, or Too Loose.
"""
import argparse
import json
from pathlib import Path

import pandas as pd
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score

from fit.product_fit import evaluate_measurements

LABELS = ["Too Tight", "Good", "Too Loose"]
REQUIRED = {
    "person_id", "product_id", "brand", "category", "size", "preference",
    "stretch_factor", "label",
}


def evaluate(frame: pd.DataFrame, model_bundle=None) -> dict:
    missing = REQUIRED - set(frame.columns)
    if missing:
        raise ValueError("Missing columns: " + ", ".join(sorted(missing)))
    if frame.empty:
        raise ValueError("The evaluation dataset is empty")
    for column in REQUIRED:
        if frame[column].isna().any() or frame[column].astype(str).str.strip().eq("").any():
            raise ValueError(f"Missing values in {column}")
    if not frame["label"].isin(LABELS).all():
        raise ValueError("Invalid label; expected Too Tight, Good, or Too Loose")
    predictions = []
    for row_number, row in frame.iterrows():
        body = {}
        garment = {}
        for dimension in ("bust", "waist", "hip", "shoulder"):
            for target, prefix in ((body, "body"), (garment, "garment")):
                column = f"{prefix}_{dimension}"
                if column in row and pd.notna(row[column]):
                    target[dimension] = row[column]
        try:
            prediction = evaluate_measurements(
                body, garment, str(row["category"]),
                preference=str(row["preference"]), stretch=float(row["stretch_factor"]),
            )
        except (ValueError, TypeError) as exc:
            raise ValueError(f"Row {row_number + 2}: {exc}") from exc
        predictions.append(prediction["fit_class"])
    truth = frame["label"].tolist()
    per_category = {}
    for category in sorted(frame["category"].unique()):
        indices = [i for i, value in enumerate(frame["category"]) if value == category]
        actual = [truth[i] for i in indices]
        predicted = [predictions[i] for i in indices]
        per_category[str(category)] = {
            "count": len(indices), "accuracy": accuracy_score(actual, predicted),
            "macro_f1": f1_score(actual, predicted, labels=LABELS, average="macro", zero_division=0),
        }
    report = {
        "method": "measurement_rules_v1", "sample_count": len(frame),
        "unique_people": int(frame["person_id"].nunique()),
        "unique_products": int(frame["product_id"].nunique()),
        "labels": LABELS, "accuracy": accuracy_score(truth, predictions),
        "macro_f1": f1_score(truth, predictions, labels=LABELS, average="macro", zero_division=0),
        "confusion_matrix": confusion_matrix(truth, predictions, labels=LABELS).tolist(),
        "missed_tight_count": sum(a == "Too Tight" and b != "Too Tight" for a, b in zip(truth, predictions)),
        "per_category": per_category,
        "note": "Metrics describe the supplied observations; independence from training data must be established separately.",
    }

    if model_bundle is not None:
        from ai.dataset.preprocessing.feature_engineer import ALL_FEATURE_COLS, extract_fit_features
        raw_columns = ["body_bust", "body_height", "body_hips", "body_waist", "garment_bust", "garment_length"]
        missing_raw = [name for name in raw_columns if name not in frame or frame[name].isna().any()]
        if missing_raw:
            raise ValueError("Random Forest requires complete columns: " + ", ".join(missing_raw))
        if not frame["category"].isin(["tshirt", "t_shirt", "shirt"]).all():
            raise ValueError("Random Forest comparison is limited to shirt observations")
        features = extract_fit_features(frame[raw_columns].copy())
        if model_bundle.get("feature_cols") != ALL_FEATURE_COLS:
            raise ValueError("Random Forest feature contract does not match")
        predicted = model_bundle["classifier"].predict(features[ALL_FEATURE_COLS]).tolist()
        if not set(predicted).issubset(LABELS):
            raise ValueError("Random Forest returned unrecognized labels")
        report["random_forest"] = {
            "accuracy": accuracy_score(truth, predicted),
            "macro_f1": f1_score(truth, predicted, labels=LABELS, average="macro", zero_division=0),
            "confusion_matrix": confusion_matrix(truth, predicted, labels=LABELS).tolist(),
            "missed_tight_count": sum(a == "Too Tight" and b != "Too Tight" for a, b in zip(truth, predicted)),
        }
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--rf", type=Path, help="Trusted local Random Forest joblib bundle")
    args = parser.parse_args()
    model = None
    if args.rf:
        import joblib
        model = joblib.load(args.rf)
    print(json.dumps(evaluate(pd.read_csv(args.csv), model), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
