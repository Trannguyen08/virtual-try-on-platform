"""Manual shipment tracking; no carrier integration or COD settlement is implied."""
from typing import Protocol
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.core.errors import AppException
from backend.db.models import AuthAuditLogRecord, OrderRecord, ShipmentRecord, ShipmentEventRecord, utc_now


class ShippingProvider(Protocol):
    """Contract for a future real carrier adapter; not registered or invoked."""
    def tracking_events(self, tracking_number: str) -> list[dict]: ...


TRANSITIONS = {
    "created": {"in_transit", "voided"},
    "in_transit": {"delivery_failed", "delivered", "returning"},
    "delivery_failed": {"in_transit", "returning"},
    "delivered": {"returning"},
    "returning": {"returned"},
}


def view(db, shipment):
    events = db.scalars(select(ShipmentEventRecord).where(
        ShipmentEventRecord.shipment_id == shipment.id).order_by(ShipmentEventRecord.created_at, ShipmentEventRecord.id))
    return {"id": shipment.id, "order_id": shipment.order_id, "carrier": shipment.carrier,
            "tracking_number": shipment.tracking_number, "shipping_fee": str(shipment.shipping_fee),
            "status": shipment.status, "created_at": shipment.created_at, "updated_at": shipment.updated_at,
            "events": [{"status": event.status, "note": event.note, "created_at": event.created_at} for event in events]}


def create_shipment(sessions, order_id, actor_id, payload):
    try:
        with sessions.begin() as db:
            order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
            if not order:
                raise AppException(404, "ORDER_NOT_FOUND", "Order not found")
            if order.order_status not in ("confirmed", "packing", "shipping"):
                raise AppException(409, "SHIPMENT_ORDER_STATE", "Order is not ready for a shipment")
            if db.scalar(select(ShipmentRecord.id).where(ShipmentRecord.order_id == order_id)):
                raise AppException(409, "SHIPMENT_EXISTS", "Order already has a shipment")
            shipment = ShipmentRecord(id=str(uuid4()), order_id=order_id, carrier=payload.carrier,
                tracking_number=payload.tracking_number, shipping_fee=int(payload.shipping_fee), status="created")
            db.add(shipment)
            db.flush()  # Insert the parent before its event; no ORM relationship orders them.
            db.add(ShipmentEventRecord(id=str(uuid4()), shipment_id=shipment.id, status="created", actor_id=actor_id))
            db.add(AuthAuditLogRecord(user_id=actor_id, event_type="commerce.shipment.created", success=True,
                detail=f"shipment={shipment.id}"))
            db.flush()
            return view(db, shipment)
    except IntegrityError as exc:
        if getattr(exc.orig, "sqlstate", None) == "23505" or "UNIQUE constraint failed" in str(exc.orig):
            raise AppException(409, "SHIPMENT_CONFLICT", "Shipment or tracking number already exists") from exc
        raise


def change_status(sessions, shipment_id, actor_id, target, note):
    with sessions.begin() as db:
        order_id = db.scalar(select(ShipmentRecord.order_id).where(ShipmentRecord.id == shipment_id))
        if order_id is None:
            raise AppException(404, "SHIPMENT_NOT_FOUND", "Shipment not found")
        order = db.scalar(select(OrderRecord).where(OrderRecord.id == order_id).with_for_update())
        shipment = db.scalar(select(ShipmentRecord).where(ShipmentRecord.id == shipment_id).with_for_update())
        if not order or not shipment:
            raise AppException(404, "SHIPMENT_NOT_FOUND", "Shipment not found")
        if order.order_status == "cancelled" or target not in TRANSITIONS.get(shipment.status, set()):
            raise AppException(409, "INVALID_SHIPMENT_TRANSITION", "Shipment transition is not permitted")
        if target == "voided" and order.order_status == "shipping":
            raise AppException(409, "INVALID_SHIPMENT_TRANSITION", "Cannot void a shipment after order dispatch")
        previous = shipment.status
        shipment.status, shipment.updated_at = target, utc_now()
        db.add(ShipmentEventRecord(id=str(uuid4()), shipment_id=shipment.id, status=target, note=note, actor_id=actor_id))
        db.add(AuthAuditLogRecord(user_id=actor_id, event_type="commerce.shipment.transition", success=True,
            detail=f"shipment={shipment.id} {previous}->{target}"))
        db.flush()
        return view(db, shipment)
