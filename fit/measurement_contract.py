"""Shared measurement vocabulary for manually supplied, measured or published inputs."""
from math import isfinite
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DIMENSIONS = frozenset(
    "bust shoulder waist hip armhole bicep sleeve_length garment_length hem thigh knee rise front_rise back_rise inseam outseam".split()
)
CIRCUMFERENCES = frozenset("bust waist hip armhole bicep hem thigh knee".split())
PROVENANCE = Literal["user_entered", "body_builder_target", "body_builder_estimated",
                     "mesh_derived", "image_estimated", "mock",
                     "garment_measured", "retailer_published", "demo_synthetic"]
UNIT_TO_CM = {"cm": 1.0, "mm": 0.1, "in": 2.54, "m": 100.0}


class Measurement(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, strict=True)
    value: float = Field(gt=0)
    unit: Literal["cm", "mm", "in", "m"]
    kind: Literal["circumference", "flat_width", "linear_length", "curved_length"]
    position: str = Field(min_length=1, max_length=100)
    method: str = Field(min_length=1, max_length=200)
    provenance: PROVENANCE
    flat_conversion_confirmed: bool = False


class FabricProperties(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, strict=True)
    fiber_composition: dict[str, float] | None = None
    composition_source: Literal["catalog", "demo_synthetic"] | None = None
    construction: str | None = None
    stretch_horizontal: float | None = Field(default=None, ge=0, le=1)
    stretch_vertical: float | None = Field(default=None, ge=0, le=1)
    elastic_recovery: float | None = Field(default=None, ge=0, le=1)
    thickness_mm: float | None = Field(default=None, gt=0)
    gsm: float | None = Field(default=None, gt=0)
    stiffness: float | None = Field(default=None, gt=0)
    stiffness_unit: str | None = None
    drape_coefficient: float | None = Field(default=None, ge=0, le=1)
    measurement_load_n: float | None = Field(default=None, gt=0)
    measurement_method: str | None = None
    source_reference: str | None = None
    fabric_zone: str | None = None
    verification_status: Literal["verified", "unverified", "estimated", "demo_synthetic"] = "unverified"


def normalize_measurement(dimension: str, measurement: Measurement, *, body: bool) -> tuple[float, str]:
    if dimension not in DIMENSIONS:
        raise ValueError(f"Unsupported dimension: {dimension}")
    permitted = {"user_entered", "body_builder_target", "body_builder_estimated",
                 "mesh_derived", "image_estimated"} if body else {
        "user_entered", "garment_measured", "retailer_published", "demo_synthetic",
    }
    if measurement.provenance not in permitted:
        raise ValueError(f"{dimension}: incompatible measurement provenance")
    if not measurement.position.strip() or not measurement.method.strip():
        raise ValueError(f"{dimension}: measurement position and method are required")
    factor = UNIT_TO_CM[measurement.unit]
    kind = measurement.kind
    if kind == "flat_width":
        if body or dimension not in CIRCUMFERENCES or not measurement.flat_conversion_confirmed:
            raise ValueError(f"{dimension}: flat width conversion is unconfirmed")
        factor *= 2
        kind = "circumference"
    if dimension in CIRCUMFERENCES and kind != "circumference":
        raise ValueError(f"{dimension}: circumference required")
    if dimension not in CIRCUMFERENCES and kind not in {"linear_length", "curved_length"}:
        raise ValueError(f"{dimension}: length required")
    if dimension == "shoulder" and kind != "linear_length":
        raise ValueError("shoulder: linear length required")
    value_cm = measurement.value * factor
    if not isfinite(value_cm) or value_cm <= 0:
        raise ValueError(f"{dimension}: normalized value must be positive and finite")
    return value_cm, kind
