"""Manual body visualization API, separate from photo analysis and fit scoring."""

from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Path, Request
from sqlalchemy.orm import Session
from backend.api.dependencies import get_db
from backend.db.models import ProductRecord
from backend.services.fashion_fit import resolve_product
from fit.measurement_contract import normalize_measurement
from garment.mpfb.product_geometry import PRODUCT_TEMPLATES, product_geometry
from fastapi.responses import FileResponse
from pydantic import Field

from backend.api.ownership import own, own_or_verify, require_owner, private_user
from backend.db.models import UserRecord

from backend.schemas.common import ContractModel, SuccessResponse
from backend.services.blender_body import BlenderBodyJobs
from backend.core.errors import AppException
from garment.mpfb.catalog import GarmentConfigError, catalog_status
from body.fit_measurements import extend_body_parameters

router = APIRouter(prefix="/body-builder", tags=["body-builder"])


class Proportions(ContractModel):
    shoulder_width: float = Field(default=0.5, ge=0, le=1)
    waist: float = Field(default=0.5, ge=0, le=1)
    hips: float = Field(default=0.5, ge=0, le=1)
    chest: float = Field(default=0.5, ge=0, le=1)
    leg_length: float = Field(default=0.5, ge=0, le=1)
    arm_length: float = Field(default=0.5, ge=0, le=1)
    muscle_tone: float = Field(default=0.5, ge=0, le=1)
    belly: float = Field(default=0.5, ge=0, le=1)
    buttocks: float = Field(default=0.5, ge=0, le=1)


class BodyMeasurementsCm(ContractModel):
    shoulder_width_cm: float = Field(default=42, ge=30, le=65)
    chest_cm: float = Field(default=90, ge=55, le=160)
    waist_cm: float = Field(default=76, ge=45, le=150)
    hip_cm: float = Field(default=95, ge=60, le=170)
    inseam_cm: float = Field(default=80, ge=50, le=115)
    bust_cm: float | None = Field(default=None, gt=0, le=200)
    natural_waist_cm: float | None = Field(default=None, gt=0, le=200)
    low_rise_waist_cm: float | None = Field(default=None, gt=0, le=220)
    mid_rise_waist_cm: float | None = Field(default=None, gt=0, le=220)
    high_rise_waist_cm: float | None = Field(default=None, gt=0, le=220)
    torso_length_cm: float | None = Field(default=None, gt=0, le=120)
    arm_length_cm: float | None = Field(default=None, gt=0, le=120)
    upper_arm_cm: float | None = Field(default=None, gt=0, le=100)
    thigh_cm: float | None = Field(default=None, gt=0, le=140)
    leg_length_cm: float | None = Field(default=None, gt=0, le=160)


class BodyParameters(ContractModel):
    height_cm: float = Field(default=170, ge=140, le=210)
    weight_kg: float = Field(default=65, ge=35, le=150)
    age: int = Field(default=25, ge=10, le=80)
    gender: Literal["female", "neutral", "male"] = "neutral"
    skin_color: str = Field(default="#b8b8b8", pattern=r"^#[0-9a-fA-F]{6}$")
    proportions: Proportions = Field(default_factory=Proportions)
    measurements_cm: BodyMeasurementsCm = Field(default_factory=BodyMeasurementsCm)
    measurement_source: dict[str, Literal["manual", "estimated"]] = Field(default_factory=dict)


class ClothingParameters(ContractModel):
    body_job_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    garment_id: str = Field(pattern=r"^[a-z0-9_-]{1,64}$")
    category: Literal["t_shirt", "shirt", "dress", "jacket", "pants"]
    color_hex: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    size: str = Field(default="M", max_length=10)
    product_id: str | None = Field(default=None, max_length=100)
    underlayer_product_id: str | None = Field(default=None, max_length=100)
    underlayer_size: str | None = Field(default=None, max_length=10)
    secondary_underlayer_product_id: str | None = Field(default=None, max_length=100)
    secondary_underlayer_size: str | None = Field(default=None, max_length=10)


@router.get("/garments")
def get_refit_garments() -> SuccessResponse[list[dict]]:
    """Return the configured refit catalog without exposing filesystem paths."""
    try:
        return SuccessResponse(data=catalog_status())
    except GarmentConfigError as exc:
        raise AppException(422, exc.code, str(exc)) from exc


@router.post("/generate", status_code=202)
def generate(parameters: BodyParameters, background_tasks: BackgroundTasks,
             request: Request, user: UserRecord = Depends(private_user)) -> SuccessResponse[dict]:
    body_jobs: BlenderBodyJobs = request.app.state.body_jobs
    params = extend_body_parameters(parameters.model_dump(), refresh_estimates=True)
    job = body_jobs.create("body", params)
    own(request, "body", job["job_id"], user.id)
    own(request, "blender_job", job["job_id"], user.id)
    background_tasks.add_task(body_jobs.run, job["job_id"], params)
    return SuccessResponse(data=job)


@router.put("/bodies/{body_id}", status_code=202)
def update_body(body_id: Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")],
                parameters: BodyParameters, background_tasks: BackgroundTasks,
                request: Request, user: UserRecord = Depends(private_user)) -> SuccessResponse[dict]:
    body_jobs: BlenderBodyJobs = request.app.state.body_jobs
    require_owner(request, "body", body_id, user.id)
    params = extend_body_parameters(parameters.model_dump(), refresh_estimates=True)
    job = body_jobs.update_body(body_id, params)
    own(request, "blender_job", job["job_id"], user.id)
    background_tasks.add_task(body_jobs.run, job["job_id"], params)
    return SuccessResponse(data=job)


@router.post("/clothing", status_code=202)
def clothing(parameters: ClothingParameters, background_tasks: BackgroundTasks,
             request: Request,
             db: Annotated[Session, Depends(get_db)],
             user: UserRecord = Depends(private_user)) -> SuccessResponse[dict]:
    body_jobs: BlenderBodyJobs = request.app.state.body_jobs
    require_owner(request, "body", parameters.body_job_id, user.id)
    params = parameters.model_dump()
    if parameters.product_id:
        product = db.get(ProductRecord, parameters.product_id)
        if not product or not product.is_active or parameters.size not in product.available_sizes:
            raise AppException(422, "GARMENT_PRODUCT_SIZE_UNAVAILABLE", "Product or size is unavailable")
        category = {"tshirt": "t_shirt"}.get(product.category, product.category)
        if category != parameters.category:
            raise AppException(422, "GARMENT_PRODUCT_CATEGORY_MISMATCH", "Product category does not match")
        template = PRODUCT_TEMPLATES.get(product.id, product.asset_3d_id)
        if template:
            params["garment_id"] = template
        charts, _, _, _ = resolve_product(db, product.id)
        normalized = {}
        for size, specs in charts.items():
            normalized[size] = {}
            for region, measurement in specs.items():
                try:
                    normalized[size][region] = normalize_measurement(region, measurement, body=False)[0]
                except ValueError:
                    continue
        params["geometry_spec"] = product_geometry(
            product.id, category, parameters.size, normalized or product.size_chart,
        )
    if parameters.underlayer_product_id or parameters.underlayer_size:
        bottom = db.get(ProductRecord, parameters.underlayer_product_id) if parameters.underlayer_product_id else None
        if (parameters.category not in ('t_shirt', 'shirt', 'jacket') or not bottom or not bottom.is_active
                or not (bottom.category == 'pants' or (parameters.category == 'jacket'
                        and bottom.category in ('tshirt', 't_shirt', 'shirt')))
                or parameters.underlayer_size not in bottom.available_sizes
                or not bottom.asset_3d_id or not bottom.id.startswith('studio-')):
            raise AppException(422, 'GARMENT_UNDERLAYER_INVALID', 'Select an available Studio inner top or trousers')
        under_garment_id = PRODUCT_TEMPLATES.get(bottom.id, bottom.asset_3d_id)
        params['underlayer'] = dict(
            product_id=bottom.id, garment_id=under_garment_id,
            category={'tshirt': 't_shirt'}.get(bottom.category, bottom.category),
            size=parameters.underlayer_size,
            geometry_spec=product_geometry(bottom.id, bottom.category, parameters.underlayer_size, bottom.size_chart),
        )
    if parameters.secondary_underlayer_product_id or parameters.secondary_underlayer_size:
        pants = db.get(ProductRecord, parameters.secondary_underlayer_product_id) if parameters.secondary_underlayer_product_id else None
        if (parameters.category != 'jacket' or not pants or not pants.is_active
                or pants.category != 'pants'
                or parameters.secondary_underlayer_size not in pants.available_sizes
                or not pants.asset_3d_id or not pants.id.startswith('studio-')):
            raise AppException(422, 'GARMENT_UNDERLAYER_INVALID', 'Select available Studio trousers as secondary underlayer')
        pants_garment_id = PRODUCT_TEMPLATES.get(pants.id, pants.asset_3d_id)
        params['secondary_underlayer'] = dict(
            product_id=pants.id, garment_id=pants_garment_id,
            category='pants',
            size=parameters.secondary_underlayer_size,
            geometry_spec=product_geometry(pants.id, pants.category, parameters.secondary_underlayer_size, pants.size_chart),
        )
    job = body_jobs.create("clothing", params, parameters.body_job_id)
    if job["status"] == "completed":
        own_or_verify(request, "blender_job", job["job_id"], user.id)
    else:
        own(request, "blender_job", job["job_id"], user.id)
        background_tasks.add_task(body_jobs.run, job["job_id"], params)
    return SuccessResponse(data=job)


@router.get("/jobs/{job_id}")
def get_job(job_id: Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")],
            request: Request, user: UserRecord = Depends(private_user)) -> SuccessResponse[dict]:
    body_jobs: BlenderBodyJobs = request.app.state.body_jobs
    require_owner(request, "blender_job", job_id, user.id)
    return SuccessResponse(data=body_jobs.get(job_id))


@router.get("/bodies/{body_id}")
def get_body(body_id: Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")],
             request: Request, user: UserRecord = Depends(private_user)) -> SuccessResponse[dict]:
    require_owner(request, "body", body_id, user.id)
    storage = request.app.state.storage
    storage.mpfb_body_path(body_id)
    metadata = storage.bodies.get(body_id).metadata_json
    parameters = metadata.get("parameters") or dict(height_cm=metadata.get("height_cm"))
    return SuccessResponse(data={
        "body_id": body_id, "job_id": body_id, "action": "body",
        "status": "completed", "source_id": None,
        "asset_url": f"/api/assets/body-{body_id}.glb", "error": None,
        "method": "blender_mpfb", "source": "module",
        "parameters": extend_body_parameters(parameters),
    })


@router.get("/assets/{job_id}.glb", response_class=FileResponse)
def get_asset(job_id: Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")],
              request: Request, user: UserRecord = Depends(private_user)) -> FileResponse:
    body_jobs: BlenderBodyJobs = request.app.state.body_jobs
    require_owner(request, "blender_job", job_id, user.id)
    return FileResponse(body_jobs.asset(job_id), media_type="model/gltf-binary",
                        filename=f"body-{job_id}.glb", headers={"Cache-Control": "private, no-store"})
