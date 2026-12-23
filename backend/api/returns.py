"""Customer returns and staff-controlled decisions and receipts."""
from io import BytesIO
from pathlib import Path
import re
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, File, Header, Query, Request, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.api.dependencies import require_permission
from backend.api.orders import order_user
from backend.core.errors import AppException
from backend.db.models import AuthAuditLogRecord, OrderRecord, ReturnRequestRecord, UserRecord, utc_now
from backend.schemas.common import SuccessResponse
from backend.services.returns import (
    cancel_return,
    confirm_return_refund_received,
    inspect_item,
    mark_return_refunded,
    request_return,
    request_return_refund,
    return_policy,
    transition,
    view,
)

router = APIRouter(tags=['returns'])

ALLOWED_EVIDENCE_FORMATS = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}
MAX_EVIDENCE_BYTES = 5 * 1024 * 1024
MAX_EVIDENCE_DIM = 1400
EVIDENCE_FILENAME_RE = re.compile(r"^[a-f0-9]{32}\.(png|jpg|webp)$")


class ReturnItemInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    order_item_id: str = Field(min_length=1, max_length=36)
    quantity: int = Field(gt=0, le=2_000_000_000, strict=True)


class ReturnInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=255)
    items: list[ReturnItemInput] = Field(min_length=1, max_length=100)
    tracking_carrier: str | None = Field(default=None, max_length=120)
    tracking_number: str | None = Field(default=None, max_length=120)
    evidence_images: list[str] = Field(default_factory=list, max_length=5)
    refund_bank_name: str | None = Field(default=None, max_length=120)
    refund_account_number: str | None = Field(default=None, max_length=64)
    refund_account_holder: str | None = Field(default=None, max_length=120)
    refund_qr_image: str | None = Field(default=None, max_length=500)


class DecisionInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    decision: Literal['approved', 'rejected']
    reason: str = Field(min_length=1, max_length=255)


class ReceiptInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    restock: bool = Field(default=False, strict=True)


class InspectionInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    sellable: int = Field(ge=0, le=2_000_000_000, strict=True)
    damaged: int = Field(ge=0, le=2_000_000_000, strict=True)
    rejected: int = Field(ge=0, le=2_000_000_000, strict=True)
    note: str = Field(min_length=1, max_length=255)


class CancelInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=255)


class TrackingInput(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    carrier: str = Field(min_length=1, max_length=120)
    tracking_number: str = Field(min_length=1, max_length=120)


@router.post('/returns/evidence-image', status_code=201)
async def upload_return_evidence_image(
    request: Request,
    file: UploadFile = File(...),
    user: UserRecord = Depends(order_user),
):
    content = await file.read(MAX_EVIDENCE_BYTES + 1)
    if not content:
        raise AppException(400, "EMPTY_IMAGE", "File ảnh minh chứng trống.")
    if len(content) > MAX_EVIDENCE_BYTES:
        raise AppException(413, "IMAGE_TOO_LARGE", "Ảnh minh chứng vượt quá giới hạn 5 MB.")
    try:
        with Image.open(BytesIO(content)) as probe:
            fmt = (probe.format or "").upper()
            width, height = probe.size
            if width <= 0 or height <= 0:
                raise AppException(422, "INVALID_IMAGE", "Ảnh minh chứng không hợp lệ.")
            probe.verify()
    except AppException:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise AppException(400, "INVALID_IMAGE", "Chỉ hỗ trợ file ảnh hợp lệ (PNG, JPG, WEBP).") from exc

    ext = ALLOWED_EVIDENCE_FORMATS.get(fmt)
    if not ext:
        raise AppException(415, "UNSUPPORTED_IMAGE_FORMAT", "Chỉ hỗ trợ định dạng PNG, JPEG hoặc WEBP.")

    out_bytes = content
    if width > MAX_EVIDENCE_DIM or height > MAX_EVIDENCE_DIM:
        with Image.open(BytesIO(content)) as img:
            img.thumbnail((MAX_EVIDENCE_DIM, MAX_EVIDENCE_DIM), Image.Resampling.LANCZOS)
            buf = BytesIO()
            if fmt == "JPEG":
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                img.save(buf, format="JPEG", quality=86, optimize=True)
            elif fmt == "WEBP":
                img.save(buf, format="WEBP", quality=86)
            else:
                img.save(buf, format="PNG", optimize=True)
            out_bytes = buf.getvalue()

    upload_dir: Path = request.app.state.settings.managed_asset_dir / "return_evidence"
    upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    (upload_dir / filename).write_bytes(out_bytes)
    return SuccessResponse(data={"filename": filename, "image_url": f"/api/v1/returns/evidence-images/{filename}"})


@router.get('/returns/evidence-images/{filename}')
def get_return_evidence_image(filename: str, request: Request):
    if not EVIDENCE_FILENAME_RE.fullmatch(filename):
        raise AppException(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh minh chứng.")
    path: Path = request.app.state.settings.managed_asset_dir / "return_evidence" / filename
    if not path.is_file():
        raise AppException(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh minh chứng.")
    return FileResponse(path)


@router.post('/orders/{order_id}/returns', status_code=201)
def create_return(order_id: str, payload: ReturnInput, request: Request,
                  key: str = Header(alias='Idempotency-Key', min_length=1, max_length=128, pattern=r'^[A-Za-z0-9_.:-]+$'),
                  user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=request_return(request.app.state.sessions, user.id, order_id, key, payload,
                                               request.app.state.settings.return_window_days))


@router.get('/orders/{order_id}/return-policy')
def order_return_policy(order_id: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id, OrderRecord.user_id == user.id))
        if not order:
            raise AppException(404, 'ORDER_NOT_FOUND', 'Order not found')
        return SuccessResponse(data=return_policy(db, order, request.app.state.settings.return_window_days))


@router.post('/returns/{return_id}/cancel')
def customer_cancel_return(return_id: str, payload: CancelInput, request: Request, user: UserRecord = Depends(order_user)):
    return SuccessResponse(data=cancel_return(request.app.state.sessions, return_id, user.id, payload.reason))


@router.get('/orders/{order_id}/returns')
def list_my_returns(order_id: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        if not db.scalar(select(OrderRecord.id).where(OrderRecord.id == order_id, OrderRecord.user_id == user.id)):
            raise AppException(404, 'ORDER_NOT_FOUND', 'Order not found')
        rows = db.scalars(select(ReturnRequestRecord).where(ReturnRequestRecord.order_id == order_id).order_by(ReturnRequestRecord.created_at))
        return SuccessResponse(data=[view(db, row) for row in rows])


@router.patch('/returns/{return_id}/tracking')
def update_tracking(return_id: str, payload: TrackingInput, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions.begin() as db:
        order_id = db.scalar(select(ReturnRequestRecord.order_id).where(ReturnRequestRecord.id == return_id,
                                                                        ReturnRequestRecord.user_id == user.id))
        if not order_id:
            raise AppException(404, 'RETURN_NOT_FOUND', 'Return request not found')
        db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        row = db.scalar(select(ReturnRequestRecord).where(ReturnRequestRecord.id == return_id).with_for_update())
        if row.status not in ('requested', 'approved'):
            raise AppException(409, 'INVALID_RETURN_TRANSITION', 'Return is no longer accepting tracking updates')
        row.tracking_carrier, row.tracking_number = payload.carrier, payload.tracking_number
        row.updated_at = utc_now()
        db.add(AuthAuditLogRecord(user_id=user.id, event_type='commerce.return.tracking', success=True,
                                  detail=f'return={row.id}'))
        db.flush()
        return SuccessResponse(data=view(db, row))


@router.get('/admin/returns')
def list_returns(request: Request, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                 admin: UserRecord = Depends(require_permission('orders.read'))):
    with request.app.state.sessions() as db:
        rows = db.scalars(select(ReturnRequestRecord).order_by(ReturnRequestRecord.created_at.desc(), ReturnRequestRecord.id)
                          .offset((page - 1) * page_size).limit(page_size))
        return SuccessResponse(data=[view(db, row) for row in rows])


@router.get('/admin/orders/{order_id}/returns')
def list_order_returns(order_id: str, request: Request, admin: UserRecord = Depends(require_permission('orders.read'))):
    with request.app.state.sessions() as db:
        if not db.get(OrderRecord, order_id):
            raise AppException(404, 'ORDER_NOT_FOUND', 'Order not found')
        rows = db.scalars(select(ReturnRequestRecord).where(ReturnRequestRecord.order_id == order_id).order_by(ReturnRequestRecord.created_at))
        return SuccessResponse(data=[view(db, row) for row in rows])


@router.post('/admin/returns/{return_id}/decision')
def decide_return(return_id: str, payload: DecisionInput, request: Request,
                  admin: UserRecord = Depends(require_permission('orders.write'))):
    return SuccessResponse(data=transition(request.app.state.sessions, return_id, admin.id, payload.decision, payload.reason))


@router.post('/admin/returns/{return_id}/receive')
def receive_return(return_id: str, payload: ReceiptInput, request: Request,
                   admin: UserRecord = Depends(require_permission('inventory.write'))):
    return SuccessResponse(data=transition(request.app.state.sessions, return_id, admin.id, 'received', restock=payload.restock))


@router.post('/admin/returns/{return_id}/items/{item_id}/inspection')
def inspect_return_item(return_id: str, item_id: str, payload: InspectionInput, request: Request,
                        admin: UserRecord = Depends(require_permission('inventory.write'))):
    return SuccessResponse(data=inspect_item(request.app.state.sessions, return_id, item_id, admin.id, payload))


@router.post('/admin/returns/{return_id}/mark-refunded')
def admin_mark_return_refunded(
    return_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    admin: UserRecord = Depends(require_permission('orders.write')),
):
    result = mark_return_refunded(request.app.state.sessions, return_id, admin.id)
    to_email = result.get('to_email')
    email_svc = getattr(request.app.state, 'email_service', None)
    if to_email and email_svc is not None and result.get('confirm_token'):
        frontend_url = getattr(request.app.state.settings, 'frontend_url', 'http://127.0.0.1:5173').rstrip('/')
        confirm_url = f"{frontend_url}/returns/confirm-refund?token={result['confirm_token']}"
        background_tasks.add_task(
            email_svc.send_refund_transferred_email_background,
            to_email=to_email,
            full_name=result['full_name'],
            order_number=result['order_number'],
            refund_amount=result['refund_amount'],
            bank_info=result['bank_info'],
            confirm_url=confirm_url,
        )
    return SuccessResponse(data=result['data'])


@router.post('/returns/{return_id}/confirm-refund')
def customer_confirm_refund_in_app(
    return_id: str,
    request: Request,
    user: UserRecord = Depends(order_user),
):
    return SuccessResponse(
        data=confirm_return_refund_received(request.app.state.sessions, return_id=return_id, user_id=user.id)
    )


@router.post('/returns/confirm-refund')
@router.get('/returns/confirm-refund')
def customer_confirm_refund_by_token(
    request: Request,
    token: str = Query(..., min_length=10, max_length=128),
):
    return SuccessResponse(data=confirm_return_refund_received(request.app.state.sessions, token=token))


@router.post('/admin/returns/{return_id}/refund')
def refund_return(return_id: str, request: Request, admin: UserRecord = Depends(require_permission('payments.write'))):
    return SuccessResponse(data=request_return_refund(request.app.state.sessions, return_id, admin.id))
