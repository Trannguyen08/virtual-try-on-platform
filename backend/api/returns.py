"""Customer returns and staff-controlled decisions and receipts."""
from typing import Literal
from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from backend.api.dependencies import require_permission
from backend.api.orders import order_user
from backend.core.errors import AppException
from backend.db.models import AuthAuditLogRecord, OrderRecord, ReturnRequestRecord, UserRecord, utc_now
from backend.schemas.common import SuccessResponse
from backend.services.returns import request_return, request_return_refund, transition, view, return_policy, cancel_return, inspect_item

router = APIRouter(tags=['returns'])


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


@router.post('/admin/returns/{return_id}/refund')
def refund_return(return_id: str, request: Request, admin: UserRecord = Depends(require_permission('payments.write'))):
    return SuccessResponse(data=request_return_refund(request.app.state.sessions, return_id, admin.id))
