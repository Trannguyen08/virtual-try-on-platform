"""FastAPI routes for local RTX 3060 AI Virtual Try-On (CatVTON)."""

from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, File, Form, UploadFile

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
    garment_id: Annotated[str | None, Form()] = None,
    garment_image: Annotated[UploadFile | None, File()] = None,
    cloth_mask: Annotated[UploadFile | None, File()] = None,
    num_steps: Annotated[int, Form(ge=10, le=40)] = 18,
    seed: Annotated[int, Form()] = 42,
) -> SuccessResponse[dict]:
    """Run local CatVTON AI virtual try-on from a webcam snapshot on RTX 3060."""
    person_bytes = await person_image.read()
    garment_bytes = await garment_image.read() if garment_image is not None else None
    mask_bytes = await cloth_mask.read() if cloth_mask is not None else None

    result = await asyncio.to_thread(
        ar_vton_service.run_tryon_sync,
        person_bytes=person_bytes,
        garment_id=garment_id,
        garment_bytes=garment_bytes,
        mask_bytes=mask_bytes,
        num_steps=num_steps,
        seed=seed,
    )
    return SuccessResponse(data=result)
