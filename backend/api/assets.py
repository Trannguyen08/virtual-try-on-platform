from fastapi import APIRouter, Request
from fastapi.responses import FileResponse

from backend.api.ownership import require_owner
from backend.api.dependencies import bearer_scheme, get_current_user
from backend.core.errors import AppException
from backend.services.assets import ASSET_NAMES


router = APIRouter(prefix="/assets", tags=["assets"])


@router.get("/{asset_name:path}", response_class=FileResponse, responses={
    200: {"description": "Registered GLB fixture", "content": {"model/gltf-binary": {}}},
})
async def get_asset(asset_name: str, request: Request) -> FileResponse:
    storage = request.app.state.storage
    if asset_name not in ASSET_NAMES:
        # Invoke the same authoritative JWT/revocation check as API dependencies.
        credentials = await bearer_scheme(request)
        with request.app.state.sessions() as db:
            user = get_current_user(request, credentials, db)
        asset = storage.assets.get_by_public_name(asset_name)
        if asset is None:
            raise AppException(404, "ASSET_NOT_FOUND", "Asset not found")
        if asset.body_id:
            require_owner(request, "body", asset.body_id, user.id)
        elif asset.job_id:
            require_owner(request, "fit_job", asset.job_id, user.id)
        else:
            raise AppException(404, "ASSET_NOT_FOUND", "Asset not found")
    path = storage.asset_path(asset_name)
    return FileResponse(path, media_type="model/gltf-binary", headers={
        "Cache-Control": "public, max-age=3600" if asset_name in ASSET_NAMES else "private, no-store",
    })
