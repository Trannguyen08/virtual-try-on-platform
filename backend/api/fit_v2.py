"""Production measurement fit routes. Legacy clients may continue to call v1."""
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.api.dependencies import get_db
from backend.api.fit import save_assessment
from backend.core.errors import AppException
from backend.db.models import ProductRecord
from backend.schemas.common import ContractModel, SuccessResponse
from backend.services.fashion_fit import resolve_product
from fit.engine_v2 import ALIASES, CONFIG, evaluate_regions, recommend_sizes, resolve_fit_profile
from fit.hybrid import apply_hybrid, features
from fit.measurement_contract import Measurement
from fit.demo_data import demo_fabric, external_demo_chart
from fit.measurement_contract import FabricProperties
from body.fit_measurements import body_measurements_for_chart, extend_body_parameters

router = APIRouter(tags=["fit-v2"])
Db = Annotated[Session, Depends(get_db)]
Preference = Literal["regular", "slim", "oversized"]


class DirectFit(ContractModel):
    category: str
    fit_preference: Preference = "regular"
    body_measurements: dict[str, Measurement]
    garment_measurements: dict[str, Measurement]


class SelectedFit(ContractModel):
    body_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    size: str = Field(min_length=1, max_length=50)
    fit_preference: Preference = "regular"
    body_measurements: dict[str, Measurement] = Field(default_factory=dict)
    use_body_model: bool = False


class ProductFit(SelectedFit):
    product_id: str = Field(min_length=1, max_length=100)


class ExternalFit(SelectedFit):
    category: str
    size_chart: dict[str, dict[str, Measurement]] = Field(default_factory=dict)
    chart_product_id: str | None = Field(default=None, min_length=1, max_length=100)
    allow_demo_chart: bool = False
    demo_fabric_group: Literal["knit", "woven", "denim", "stretch", "sport", "jacket"] | None = None


class CompareFit(SelectedFit):
    category: str
    brands: list[str] = Field(default_factory=list, max_length=10)
    size: str = "M"
    use_body_model: bool = True


def profile(category, preference):
    try:
        return resolve_fit_profile(category, preference)[0]
    except ValueError as exc:
        raise AppException(422, "FIT_DATA_INVALID", str(exc)) from exc


@router.post("/ai/v2/evaluate-fit")
def direct(payload: DirectFit):
    profile(payload.category, payload.fit_preference)
    return assess(payload.body_measurements, payload.garment_measurements,
                  payload.category, payload.fit_preference)


def assess(*args, **kwargs):
    try:
        return evaluate_regions(*args, **kwargs)
    except ValueError as exc:
        raise AppException(422, "FIT_DATA_INVALID", str(exc)) from exc


def require_body(request, payload):
    storage = request.app.state.storage
    storage.mpfb_body_path(payload.body_id)
    if any(item.provenance not in {"user_entered", "body_builder_target", "body_builder_estimated"}
           for item in payload.body_measurements.values()):
        raise AppException(422, "FIT_BODY_PROVENANCE", "Only body model targets or manually entered measurements are supported here")
    if payload.use_body_model:
        metadata = storage.bodies.get(payload.body_id).metadata_json
        return extend_body_parameters(metadata.get("parameters") or dict(height_cm=metadata.get("height_cm")))
    return None


def evaluate_candidates(payload, category, charts, sources, material, body_parameters, brand=None, product_id=None):
    from garment.mpfb.collection_geometry import collection_product

    definition = collection_product(product_id) if product_id and product_id.startswith('studio-') else None
    design = definition.get('design_type') if definition else None
    verification = ("demo_synthetic" if any(s.get("source") == "demo_synthetic" for s in sources.values())
                    else "verified" if sources else "user_supplied")
    results, feature_snapshots = {}, {}
    for size, specs in charts.items():
        measurements = body_measurements_for_chart(body_parameters, specs)
        measurements.update(payload.body_measurements)
        result = assess(measurements, specs, category, payload.fit_preference, material, verification, design)
        result['garment_measurement_sources'] = {key: measurement.provenance for key, measurement in specs.items()}
        if payload.use_body_model:
            row = features(measurements, specs, body_parameters, category, brand, size,
                           payload.fit_preference, material)
            feature_snapshots[size] = row
            result = apply_hybrid(result, row)
            for region in result['regions']:
                if f'body_{region}' in row and f'garment_{region}' in row:
                    result['body_measurements'][region] = row[f'body_{region}']
                    result['garment_specs'][region] = row[f'garment_{region}']
        results[size] = result
    return results, feature_snapshots


def calculate(db, payload, category, charts, sources, material=None, design_fit=None,
              product=None, chart_warning=None, body_parameters=None):
    required = profile(category, payload.fit_preference)
    results, feature_snapshots = evaluate_candidates(payload, category, charts, sources, material,
                                                      body_parameters, product.brand if product else None,
                                                      product.id if product else None)
    result = results.get(payload.size)
    if result is None:
        result = assess(payload.body_measurements, {}, category, payload.fit_preference,
                                  verification="missing")
        result["reasons"].insert(0, chart_warning or "No compatible chart for this product and size")
        result["notes"] = result["reasons"]
        result["missing_data"] = list(required)
    result.update(body_id=payload.body_id, size=payload.size, design_fit=design_fit,
                  chart=sources.get(payload.size), recommendation=recommend_sizes(results),
                  fit_preference=payload.fit_preference,
                  fabric_source=material.verification_status if material else None)
    if product is not None:
        result.update(product_id=product.id, product_name=product.name, brand=product.brand)
    save_assessment(db, payload.body_id, {
        "request": payload.model_dump(mode="json"), "category": category,
        "body_parameters": body_parameters,
        "features_by_size": feature_snapshots,
        "garment_chart": {size: {k:v.model_dump(mode="json") for k,v in specs.items()}
                          for size,specs in charts.items()}, "chart_sources": sources,
        "fabric_properties": material.model_dump(mode="json") if material else None,
    }, result, algorithm_version=result.get("ml", {}).get("version", CONFIG["version"]))
    return SuccessResponse(data=result)


@router.post("/fit/v2/evaluate")
@router.post("/tryon/fit/v2")
def product_fit(payload: ProductFit, request: Request, db: Db):
    body_parameters = require_body(request, payload)
    product = db.get(ProductRecord, payload.product_id)
    if product is None or not product.is_active:
        raise AppException(422, "FIT_PRODUCT_UNAVAILABLE", "Product is unavailable")
    charts, sources, fabric, design = resolve_product(db, product.id)
    return calculate(db, payload, product.category, charts, sources, fabric, design, product,
                     body_parameters=body_parameters)


@router.post("/fit/v2/external")
def external_fit(payload: ExternalFit, request: Request, db: Db):
    body_parameters = require_body(request, payload)
    if payload.chart_product_id:
        if payload.size_chart:
            raise AppException(422, "FIT_CHART_AMBIGUOUS", "Select one chart source")
        product = db.get(ProductRecord, payload.chart_product_id)
        if (product is None or not product.is_active
                or ALIASES.get(product.category, product.category) != ALIASES.get(payload.category, payload.category)):
            raise AppException(422, "FIT_PRODUCT_UNAVAILABLE", "Reference product or category is unavailable")
        charts, sources, _, _ = resolve_product(db, product.id)
        return calculate(db, payload, payload.category, charts, sources,
                         chart_warning="Reference product has no verified chart for this size",
                         body_parameters=body_parameters)
    if any(value.provenance != "user_entered" for size in payload.size_chart.values() for value in size.values()):
        raise AppException(422, "FIT_GARMENT_PROVENANCE", "External charts require manually entered measurements")
    charts, sources = payload.size_chart, {}
    category = ALIASES.get(payload.category, payload.category)
    if not charts and payload.allow_demo_chart and category in CONFIG['profiles']:
        charts = external_demo_chart(category, (body_parameters or {}).get('gender'))
        sources = {size: dict(source='demo_synthetic', verified=False, size=size) for size in charts}
    group = payload.demo_fabric_group
    if group is None and sources:
        group = {'tshirt': 'knit', 'shirt': 'woven', 'jacket': 'jacket', 'pants': 'denim'}[category]
    fabric = FabricProperties.model_validate(demo_fabric(group)) if group else None
    return calculate(db, payload, payload.category, charts, sources, material=fabric,
                     body_parameters=body_parameters)


@router.post("/fit/v2/compare")
def compare_fit(payload: CompareFit, request: Request, db: Db):
    parameters = require_body(request, payload)
    profile(payload.category, payload.fit_preference)
    category = ALIASES.get(payload.category, payload.category)
    categories = [category, *(alias for alias, target in ALIASES.items() if target == category)]
    query = select(ProductRecord).where(ProductRecord.is_active.is_(True), ProductRecord.category.in_(categories))
    if payload.brands:
        query = query.where(func.lower(ProductRecord.brand).in_([brand.casefold() for brand in payload.brands]))
    comparisons = []
    for product in db.scalars(query.order_by(ProductRecord.id)):
        charts, sources, fabric, _ = resolve_product(db, product.id)
        if not charts:
            continue
        results, _ = evaluate_candidates(payload, category, charts, sources, fabric, parameters,
                                         product.brand, product.id)
        recommendation = recommend_sizes(results)
        comparisons.append(dict(product_id=product.id, name=product.name, brand=product.brand,
                                recommendation=recommendation, ml_by_size={
                                    size: result.get('ml') for size, result in results.items()
                                }))
    def best_score(item):
        recommendation = item['recommendation']
        return recommendation['score_by_size'].get(recommendation['recommended_size']) or 0
    comparisons.sort(key=best_score, reverse=True)
    return SuccessResponse(data=comparisons)
