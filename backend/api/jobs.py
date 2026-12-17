from typing import Annotated

from fastapi import APIRouter, Depends, Request

from backend.api.dependencies import get_orchestrator
from backend.api.ownership import require_owner, private_user
from backend.db.models import UserRecord
from backend.schemas.common import SuccessResponse
from backend.schemas.job import JobSchema
from backend.services.orchestrator import TryOnOrchestrator

router = APIRouter(prefix='/jobs', tags=['jobs'])


@router.get("/{job_id}", response_model=SuccessResponse[JobSchema])
def get_job(
    request: Request, user: Annotated[UserRecord, Depends(private_user)],
    job_id: str, service: Annotated[TryOnOrchestrator, Depends(get_orchestrator)],
) -> SuccessResponse[JobSchema]:
    require_owner(request, "fit_job", job_id, user.id)
    return SuccessResponse(data=service.jobs.get(job_id))
