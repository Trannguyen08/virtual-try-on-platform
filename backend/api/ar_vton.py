"""FastAPI routes for local RTX 3060 AI Virtual Try-On (CatVTON)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, File, Form, UploadFile

from backend.api.ownership import private_user
from backend.core.rate_limit import enforce_rate_limit
from backend.db.models import UserRecord
from backend.services.gpu_guard import run_guarded
from backend.services.safe_image import read_gpu_image

from backend.schemas.common import SuccessResponse
from backend.services.ar_vton_service import ar_vton_service

router = APIRouter(prefix="/ar-vton", tags=["ar-ai-vton"])


@router.get("/status", response_model=SuccessResponse[dict])
def get_ar_vton_status() -> SuccessResponse[dict]:
    """Return local RTX 3060 GPU + CatVTON readiness diagnostics."""
    return SuccessResponse(data=ar_vton_service.get_status())


@router.post("/tryon", response_model=SuccessResponse[dict])
async def run_ar_ai_tryon(
    person_image: Annotated[UploadFile, File()],
    request: Request,
    user: Annotated[UserRecord, Depends(private_user)],
    garment_id: Annotated[str | None, Form()] = None,
    garment_image: Annotated[UploadFile | None, File()] = None,
    cloth_mask: Annotated[UploadFile | None, File()] = None,
    num_steps: Annotated[int, Form(ge=12, le=40)] = 24,
    seed: Annotated[int, Form()] = 42,
) -> SuccessResponse[dict]:
    """Run local CatVTON AI virtual try-on from a webcam snapshot on RTX 3060."""
    settings = request.app.state.settings
    enforce_rate_limit(request, "gpu", identifier=user.id, max_requests=3, window_seconds=60)
    person_bytes = await read_gpu_image(person_image, settings)
    garment_bytes = await read_gpu_image(garment_image, settings) if garment_image else None
    mask_bytes = await read_gpu_image(cloth_mask, settings) if cloth_mask else None

    result = await run_guarded(
        settings, ar_vton_service.run_tryon_sync,
        person_bytes=person_bytes,
        garment_id=garment_id,
        garment_bytes=garment_bytes,
        mask_bytes=mask_bytes,
        num_steps=num_steps,
        seed=seed,
    )
    return SuccessResponse(data=result)
