from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Request, UploadFile

from backend.api.dependencies import get_orchestrator
from backend.api.ownership import own, require_owner, private_user
from backend.db.models import UserRecord
from backend.schemas.body import BodySchema
from backend.schemas.common import SuccessResponse
from backend.schemas.fit import FitRequest
from backend.schemas.job import JobSchema
from backend.services.orchestrator import TryOnOrchestrator

router = APIRouter(prefix='/tryon', tags=['tryon'])


@router.post("/analyze", response_model=SuccessResponse[BodySchema])
async def analyze(
    image: Annotated[UploadFile, File(description="PNG/JPEG, max 5 MiB; mock does not measure from image")],
    height_cm: Annotated[float, Form(ge=140, le=210, allow_inf_nan=False)],
    service: Annotated[TryOnOrchestrator, Depends(get_orchestrator)],
    http_request: Request,
    user: Annotated[UserRecord, Depends(private_user)],
) -> SuccessResponse[BodySchema]:
    body = await service.analyze(image, height_cm)
    own(http_request, "body", body.body_id, user.id)
    return SuccessResponse(data=body)


@router.post("/fit", status_code=202, response_model=SuccessResponse[JobSchema])
def fit(
    request: FitRequest, background_tasks: BackgroundTasks,
    service: Annotated[TryOnOrchestrator, Depends(get_orchestrator)],
    http_request: Request,
    user: Annotated[UserRecord, Depends(private_user)],
) -> SuccessResponse[JobSchema]:
    require_owner(http_request, "body", request.body_id, user.id)
    body, garment = service.fit_inputs(request)
    job = service.jobs.create(request, service.provider.source)
    own(http_request, "fit_job", job.job_id, user.id)
    background_tasks.add_task(
        service.jobs.run, job.job_id, lambda: service.provider.fit(body, garment, request),
    )
    return SuccessResponse(data=job)
