"""Fit for a registered body and a database product size."""
import logging
from uuid import uuid4
from typing import Annotated
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from backend.api.dependencies import get_db
from backend.core.errors import AppException
from backend.db.models import FitAssessmentRecord, ProductRecord
from backend.schemas.common import SuccessResponse
from fit.product_fit import evaluate_measurements

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/fit", tags=["fit"])


def save_assessment(db: Session, body_id: str, inputs: dict, result: dict,
                    *, algorithm_version: str = "measurement_rules_v1") -> None:
    assessment_id = uuid4().hex
    result["assessment_id"] = assessment_id
    # Geometry can be very large. Keep measurements and chart snapshots in the DB.
    stored_result = {key: value for key, value in result.items() if key != "geometry"}
    record = FitAssessmentRecord(
        assessment_id=assessment_id, body_id=body_id, method=result["method"],
        algorithm_version=algorithm_version, input_json=inputs, result_json=stored_result,
    )
    db.add(record)
    db.commit()


class ProductFitRequest(BaseModel):
    body_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    garment_job_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    product_id: str = Field(min_length=1, max_length=100)
    size: str = Field(min_length=1, max_length=20)


@router.post("/evaluate")
def evaluate(payload: ProductFitRequest, request: Request,
             db: Annotated[Session, Depends(get_db)]) -> SuccessResponse[dict]:
    storage = request.app.state.storage
    storage.mpfb_body_path(payload.body_id)
    record = storage.bodies.get(payload.body_id)
    measurements = (record.metadata_json.get("parameters") or {}).get("measurements_cm")
    product = db.get(ProductRecord, payload.product_id)
    if product is None or not product.is_active:
        raise AppException(422, "FIT_PRODUCT_UNAVAILABLE", "Product has no registered size chart")
    specs = (product.size_chart or {}).get(payload.size)
    if not measurements or not specs:
        raise AppException(422, "FIT_DATA_MISSING", "Body measurements or product size chart missing")
    try:
        result = evaluate_measurements(measurements, specs, product.category,
                                      stretch=product.stretch_factor)
    except ValueError as exc:
        raise AppException(422, "FIT_DATA_INVALID", str(exc)) from exc
    result.update(body_id=payload.body_id, product_id=payload.product_id, size=payload.size,
                  stretch_factor_used=product.stretch_factor,
                  chart={"source": "product", "product_id": payload.product_id,
                         "size": payload.size, "unit": "cm", "measurement_type": "garment",
                         "verified": None})
    result["notes"].append("Số đo cơ thể dựa trên thông số đã lưu, có thể bao gồm giá trị mặc định.")
    result["notes"].append("Bảng size trong database chưa được xác minh nguồn và được coi là số đo thành phẩm.")
    if payload.garment_job_id:
        jobs = request.app.state.body_jobs
        job = jobs.get(payload.garment_job_id)
        if job.get("action") != "clothing" or job.get("source_id") != payload.body_id or job.get("source") != "module":
            raise AppException(422, "FIT_SCENE_MISMATCH", "Garment job does not belong to this body")
        try:
            from fit.scene_fit import evaluate_scene
            result["geometry"] = evaluate_scene(
                storage.mpfb_body_path(payload.body_id), jobs.asset(payload.garment_job_id),
                payload.product_id, payload.size,
            )
        except Exception:
            logger.exception("Geometry evaluation failed for clothing job %s", payload.garment_job_id)
            result["geometry_unavailable"] = "Chưa đánh giá được mesh. Hãy tạo lại lượt mặc đồ."
    save_assessment(db, payload.body_id, {
        "body_measurements": measurements, "product_id": product.id,
        "category": product.category, "size": payload.size, "size_chart": product.size_chart,
        "stretch_factor": product.stretch_factor, "chart": result["chart"],
    }, result)
    return SuccessResponse(data=result)


class ExternalFitRequest(BaseModel):
    body_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    category: str = Field(min_length=1, max_length=30)
    size: str = Field(min_length=1, max_length=20)
    size_chart: dict[str, dict[str, float]] | None = None
    chart_product_id: str | None = Field(default=None, min_length=1, max_length=100)
    stretch_factor: float | None = Field(default=None, ge=0.8, le=2.0)


@router.post("/external")
def external_fit(payload: ExternalFitRequest, request: Request,
                 db: Annotated[Session, Depends(get_db)]) -> SuccessResponse[dict]:
    from fit.size_chart_source import resolve_external_chart

    storage = request.app.state.storage
    storage.mpfb_body_path(payload.body_id)
    record = storage.bodies.get(payload.body_id)
    measurements = (record.metadata_json.get("parameters") or {}).get("measurements_cm")
    if not measurements:
        raise AppException(422, "FIT_DATA_MISSING", "Body measurements are missing")
    if payload.chart_product_id and payload.size_chart is not None:
        raise AppException(422, "FIT_CHART_AMBIGUOUS", "Chọn một nguồn bảng size.")
    selected_chart = payload.size_chart
    product = None
    if payload.chart_product_id:
        product = db.get(ProductRecord, payload.chart_product_id)
        if product is None or not product.is_active:
            raise AppException(422, "FIT_PRODUCT_UNAVAILABLE", "Không tìm thấy bảng size sản phẩm.")
        aliases = {"tshirt": "t_shirt", "trousers": "pants"}
        if aliases.get(payload.category, payload.category) != aliases.get(product.category, product.category):
            raise AppException(422, "FIT_CHART_CATEGORY_MISMATCH", "Loại trang phục không khớp bảng size sản phẩm.")
        selected_chart = product.size_chart
    try:
        specs, chart = resolve_external_chart(payload.category, payload.size, selected_chart)
        stretch = payload.stretch_factor if payload.stretch_factor is not None else 1.0
        result = evaluate_measurements(measurements, specs, payload.category, stretch=stretch)
    except ValueError as exc:
        raise AppException(422, "FIT_DATA_INVALID", str(exc)) from exc
    if product:
        chart.update(source="product_reference", product_id=product.id, verified=None)
    result.update(body_id=payload.body_id, size=payload.size, chart=chart, stretch_factor_used=stretch)
    result["notes"] = [
        "Số đo cơ thể dựa trên thông số đã lưu, có thể bao gồm giá trị mặc định.",
        "Đánh giá từ bảng size sản phẩm tham khảo do khách chọn."
        if chart["source"] == "product_reference" else
        "Đánh giá từ số đo cơ thể và bảng size do khách cung cấp."
        if chart["source"] == "customer" else
        "Đánh giá tham khảo từ bảng size chung theo loại trang phục.",
        "Độ co giãn chưa được cung cấp; tính theo giả định không co giãn."
        if payload.stretch_factor is None else
        "Độ co giãn do khách cung cấp.",
        "Kích thước mesh theo size và mô phỏng vải chưa được xác nhận.",
    ]
    save_assessment(db, payload.body_id, {
        "body_measurements": measurements, "category": payload.category, "size": payload.size,
        "size_chart": selected_chart if selected_chart is not None else {payload.size: specs},
        "stretch_factor": payload.stretch_factor, "chart": chart,
    }, result)
    return SuccessResponse(data=result)


@router.get("/assessments/{assessment_id}")
def get_assessment(assessment_id: str, db: Annotated[Session, Depends(get_db)]) -> SuccessResponse[dict]:
    record = db.get(FitAssessmentRecord, assessment_id)
    if record is None:
        raise AppException(404, "FIT_ASSESSMENT_NOT_FOUND", "Fit assessment not found")
    return SuccessResponse(data={
        "assessment_id": record.assessment_id, "body_id": record.body_id,
        "algorithm_version": record.algorithm_version, "inputs": record.input_json,
        "result": record.result_json, "created_at": record.created_at.isoformat(),
    })


class GeometryRequest(BaseModel):
    body_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    asset_name: str = Field(pattern=r"^tryon-itry_[a-f0-9]{32}\.glb$")


@router.post("/geometry")
def geometry(payload: GeometryRequest, request: Request) -> SuccessResponse[dict]:
    storage = request.app.state.storage
    asset = storage.assets.get_by_public_name(payload.asset_name)
    if asset is None or asset.body_id != payload.body_id:
        raise AppException(422, "FIT_SCENE_MISMATCH", "Asset does not belong to body")
    try:
        from fit.scene_fit import evaluate_scene
        result = evaluate_scene(storage.mpfb_body_path(payload.body_id),
                                storage.asset_path(payload.asset_name), payload.asset_name, "unknown")
    except AppException:
        raise
    except Exception as exc:
        logger.exception("Geometry evaluation failed for asset %s", payload.asset_name)
        raise AppException(422, "FIT_GEOMETRY_UNAVAILABLE", "Chưa đánh giá được mesh. Hãy tạo lại lượt mặc đồ.") from exc
    return SuccessResponse(data={
        "status": "success", "source": "module", "method": "exported_mesh_geometry",
        "fit_score": result["fit_score"], "fit_class": result["classification"],
        "body_measurements": {}, "garment_specs": {}, "region_evaluations": {},
        "diagnostics": {}, "notes": result["notes"], "geometry": result,
    })
