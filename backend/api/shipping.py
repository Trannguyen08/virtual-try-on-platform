"""Customer tracking and permission-protected manual shipment management."""
from typing import Literal
from uuid import uuid4
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.api.dependencies import require_permission
from backend.api.orders import order_user
from backend.core.errors import AppException
from backend.core.money import MAX_MONEY
from backend.db.models import AuthAuditLogRecord, CarrierCODReconciliationRecord, OrderRecord, PaymentRecord, ShipmentRecord, UserRecord
from backend.schemas.common import SuccessResponse
from backend.services.shipping import change_status, create_shipment, view

router = APIRouter(tags=["shipping"])


class ShipmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    carrier: str = Field(min_length=1, max_length=120)
    tracking_number: str = Field(min_length=1, max_length=120)
    shipping_fee: str = Field(pattern=r"^(0|[1-9][0-9]*)$", max_length=19)

    @field_validator("shipping_fee")
    @classmethod
    def fee_range(cls, value):
        if int(value) > MAX_MONEY:
            raise ValueError("shipping fee exceeds supported range")
        return value


class ShipmentStatusInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: Literal["in_transit", "delivery_failed", "delivered", "returning", "returned", "voided"]
    note: str | None = Field(default=None, max_length=255)


class CODReconciliationInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    reference: str = Field(min_length=1, max_length=120)
    amount: str = Field(pattern=r"^(0|[1-9][0-9]*)$", max_length=19)


@router.get("/orders/{order_id}/shipment")
def customer_shipment(order_id: str, request: Request, user: UserRecord = Depends(order_user)):
    with request.app.state.sessions() as db:
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id, OrderRecord.user_id == user.id))
        if not order:
            raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        shipment = db.scalar(select(ShipmentRecord).where(ShipmentRecord.order_id == order_id))
        return SuccessResponse(data=view(db, shipment) if shipment else None)


@router.get("/admin/orders/{order_id}/shipment")
def admin_shipment(order_id: str, request: Request, admin: UserRecord = Depends(require_permission("orders.read"))):
    with request.app.state.sessions() as db:
        if not db.get(OrderRecord, order_id):
            raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
        shipment = db.scalar(select(ShipmentRecord).where(ShipmentRecord.order_id == order_id))
        return SuccessResponse(data=view(db, shipment) if shipment else None)


@router.post("/admin/orders/{order_id}/shipment", status_code=201)
def admin_create_shipment(order_id: str, payload: ShipmentInput, request: Request,
                          admin: UserRecord = Depends(require_permission("orders.write"))):
    return SuccessResponse(data=create_shipment(request.app.state.sessions, order_id, admin.id, payload))


@router.post("/admin/shipments/{shipment_id}/events")
def admin_shipment_event(shipment_id: str, payload: ShipmentStatusInput, request: Request,
                         admin: UserRecord = Depends(require_permission("orders.write"))):
    return SuccessResponse(data=change_status(request.app.state.sessions, shipment_id, admin.id, payload.status, payload.note))


@router.post("/admin/shipments/{shipment_id}/cod-reconciliation")
def reconcile_cod(shipment_id: str, payload: CODReconciliationInput, request: Request,
                  admin: UserRecord = Depends(require_permission("payments.write"))):
    """Record an operator's carrier remittance confirmation; no provider call is made."""
    with request.app.state.sessions.begin() as db:
        order_id = db.scalar(select(ShipmentRecord.order_id).where(ShipmentRecord.id == shipment_id))
        if order_id is None:
            raise AppException(404, "SHIPMENT_NOT_FOUND", "Shipment not found")
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        shipment = db.scalar(select(ShipmentRecord).where(ShipmentRecord.id == shipment_id).with_for_update())
        payment = db.scalar(select(PaymentRecord).where(PaymentRecord.order_id == order_id,
            PaymentRecord.payment_method == 'cod').with_for_update())
        if not order or not shipment or not payment or order.order_status != 'delivered' or shipment.status != 'delivered' or payment.status != 'paid':
            raise AppException(409, "COD_NOT_READY", "Delivered and collected COD is required")
        if int(payload.amount) != payment.amount or payment.amount != order.total_amount:
            raise AppException(409, "COD_AMOUNT_MISMATCH", "Carrier amount does not match the order")
        existing = db.scalar(select(CarrierCODReconciliationRecord).where(CarrierCODReconciliationRecord.shipment_id == shipment_id))
        if existing:
            if existing.reference != payload.reference or existing.amount != payment.amount:
                raise AppException(409, "COD_ALREADY_RECONCILED", "Shipment already reconciled with different details")
            return SuccessResponse(data={"id": existing.id, "reference": existing.reference, "amount": str(existing.amount)})
        if db.scalar(select(CarrierCODReconciliationRecord.id).where(CarrierCODReconciliationRecord.reference == payload.reference)):
            raise AppException(409, "COD_REFERENCE_USED", "Carrier reference already used")
        record = CarrierCODReconciliationRecord(id=str(uuid4()), shipment_id=shipment.id, payment_id=payment.id,
            reference=payload.reference, amount=payment.amount, actor_id=admin.id)
        db.add(record)
        db.add(AuthAuditLogRecord(user_id=admin.id, event_type="commerce.cod.carrier_reconciled", success=True,
                                  detail=f"reconciliation={record.id}"))
        try:
            db.flush()
        except IntegrityError as exc:
            if getattr(exc.orig, "sqlstate", None) == "23505" or "UNIQUE constraint failed" in str(exc.orig):
                raise AppException(409, "COD_REFERENCE_USED", "Carrier reference already used") from exc
            raise
        return SuccessResponse(data={"id": record.id, "reference": record.reference, "amount": str(record.amount)})
