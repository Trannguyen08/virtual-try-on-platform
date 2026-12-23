"""Admin Warehouse APIs: batch import/export receipts, Excel import, ledger & cashflow."""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from backend.api.dependencies import require_permission
from backend.db.models import UserRecord
from backend.schemas.common import SuccessResponse
from backend.services.warehouse import (
    MAX_EXCEL_BYTES,
    create_warehouse_receipt,
    generate_import_excel_template,
    get_warehouse_cashflow,
    get_warehouse_receipt,
    list_warehouse_ledger,
    list_warehouse_receipts,
    mark_receipt_paid,
    preview_import_excel,
    update_warehouse_receipt,
)

router = APIRouter(prefix="/admin/warehouse", tags=["admin-warehouse"])


class ReceiptItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    variant_id: str | None = Field(default=None, max_length=64)
    product_id: str | None = Field(default=None, max_length=100)
    product_name: str | None = Field(default=None, max_length=255)
    size: str | None = Field(default=None, max_length=32)
    color: str | None = Field(default=None, max_length=120)
    sku: str | None = Field(default=None, max_length=100)
    quantity: int = Field(gt=0, le=2_000_000_000)
    unit_cost: int | None = Field(default=None, ge=0)


class ProductTemplateSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    product_id: str = Field(min_length=1, max_length=100)
    sizes: list[str] = Field(min_length=1, max_length=30)
    colors: list[str] = Field(min_length=1, max_length=30)


class ImportTemplateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["import", "export"] = "import"
    selections: list[ProductTemplateSelection] | None = Field(default=None, max_length=100)
    include_existing: bool = True
    include_new: bool = False
    new_sku_count: int = Field(default=0, ge=0, le=200)
    product_ids: list[str] | None = Field(default=None, max_length=200)
    sizes: list[str] | None = Field(default=None, max_length=50)
    colors: list[str] | None = Field(default=None, max_length=50)
    receipt_date: date | None = None
    supplier_name: str | None = Field(default=None, max_length=200)
    recipient_phone: str | None = Field(default=None, max_length=32)
    recipient_email: str | None = Field(default=None, max_length=255)
    recipient_address: str | None = Field(default=None, max_length=500)
    note: str | None = Field(default=None, max_length=500)


class UpdateReceiptItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=36)
    unit_cost: int = Field(ge=0)


class UpdateReceiptInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    supplier_name: str | None = Field(default=None, min_length=1, max_length=200)
    recipient_phone: str | None = Field(default=None, max_length=32)
    recipient_email: str | None = Field(default=None, max_length=255)
    recipient_address: str | None = Field(default=None, max_length=500)
    receipt_date: date | None = None
    payment_status: Literal["paid", "unpaid"] | None = None
    note: str | None = Field(default=None, max_length=500)
    items: list[UpdateReceiptItemInput] | None = Field(default=None, max_length=500)


class CreateReceiptInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["import", "export"]
    supplier_name: str = Field(min_length=1, max_length=200)
    recipient_phone: str | None = Field(default=None, max_length=32)
    recipient_email: str | None = Field(default=None, max_length=255)
    recipient_address: str | None = Field(default=None, max_length=500)
    receipt_date: date | None = None
    payment_status: Literal["paid", "unpaid"] = "paid"
    note: str | None = Field(default=None, max_length=500)
    items: list[ReceiptItemInput] = Field(min_length=1, max_length=500)


@router.post("/receipts", status_code=201)
def admin_create_receipt(
    payload: CreateReceiptInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("inventory.write")),
):
    data = create_warehouse_receipt(
        request.app.state.sessions,
        admin.id,
        kind=payload.kind,
        supplier_name=payload.supplier_name,
        recipient_phone=payload.recipient_phone,
        recipient_email=payload.recipient_email,
        recipient_address=payload.recipient_address,
        receipt_date=payload.receipt_date,
        payment_status=payload.payment_status,
        note=payload.note,
        items=[it.model_dump() for it in payload.items],
    )
    return SuccessResponse(data=data)


@router.get("/receipts")
def admin_list_receipts(
    request: Request,
    kind: Literal["import", "export"] | None = Query(default=None),
    payment_status: Literal["paid", "unpaid"] | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    return SuccessResponse(
        data=list_warehouse_receipts(
            request.app.state.sessions,
            kind=kind,
            payment_status=payment_status,
            search=search,
            page=page,
            page_size=page_size,
        )
    )


@router.get("/receipts/{receipt_id}")
def admin_get_receipt(
    receipt_id: str,
    request: Request,
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    return SuccessResponse(data=get_warehouse_receipt(request.app.state.sessions, receipt_id))


@router.patch("/receipts/{receipt_id}")
def admin_update_receipt(
    receipt_id: str,
    payload: UpdateReceiptInput,
    request: Request,
    admin: UserRecord = Depends(require_permission("inventory.write")),
):
    return SuccessResponse(
        data=update_warehouse_receipt(
            request.app.state.sessions,
            receipt_id,
            admin.id,
            supplier_name=payload.supplier_name,
            recipient_phone=payload.recipient_phone,
            recipient_address=payload.recipient_address,
            receipt_date=payload.receipt_date,
            payment_status=payload.payment_status,
            note=payload.note,
            items=[it.model_dump() for it in payload.items] if payload.items is not None else None,
        )
    )


@router.patch("/receipts/{receipt_id}/payment")
def admin_mark_receipt_paid(
    receipt_id: str,
    request: Request,
    admin: UserRecord = Depends(require_permission("inventory.write")),
):
    return SuccessResponse(data=mark_receipt_paid(request.app.state.sessions, receipt_id, admin.id))


@router.get("/ledger")
def admin_warehouse_ledger(
    request: Request,
    source: Literal["import", "export", "order_sale", "order_cancel", "return_restock"] | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    return SuccessResponse(
        data=list_warehouse_ledger(
            request.app.state.sessions,
            source=source,
            search=search,
            page=page,
            page_size=page_size,
        )
    )


@router.get("/cashflow")
def admin_warehouse_cashflow(
    request: Request,
    period: Literal["day", "week", "month", "quarter", "year"] = Query(default="week"),
    ref_date: date | None = Query(default=None),
    year: int | None = Query(default=None, ge=2000, le=2100),
    quarter: int | None = Query(default=None, ge=1, le=4),
    month: int | None = Query(default=None, ge=1, le=12),
    sub: str | None = Query(default=None, max_length=16),
    fastest_page: int = Query(default=1, ge=1),
    slowest_page: int = Query(default=1, ge=1),
    profit_page: int = Query(default=1, ge=1),
    table_page_size: int = Query(default=7, ge=1, le=50),
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    return SuccessResponse(
        data=get_warehouse_cashflow(
            request.app.state.sessions,
            period=period,
            ref_date=ref_date,
            year=year,
            quarter=quarter,
            month=month,
            sub=sub,
            fastest_page=fastest_page,
            slowest_page=slowest_page,
            profit_page=profit_page,
            table_page_size=table_page_size,
        )
    )


@router.get("/import-template")
def admin_download_import_template(
    request: Request,
    kind: Literal["import", "export"] = Query(default="import"),
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    content = generate_import_excel_template(request.app.state.sessions, kind=kind)
    fname = "mau-xuat-kho-vfit.xlsx" if kind == "export" else "mau-nhap-kho-vfit.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/import-template")
def admin_download_custom_import_template(
    payload: ImportTemplateRequest,
    request: Request,
    _: UserRecord = Depends(require_permission("inventory.read")),
):
    content = generate_import_excel_template(
        request.app.state.sessions,
        kind=payload.kind,
        selections=[s.model_dump() for s in payload.selections] if payload.selections else None,
        include_existing=payload.include_existing,
        include_new=payload.include_new,
        new_sku_count=payload.new_sku_count,
        product_ids=payload.product_ids or None,
        sizes=payload.sizes or None,
        colors=payload.colors or None,
        receipt_date=payload.receipt_date,
        supplier_name=payload.supplier_name,
        recipient_phone=payload.recipient_phone,
        recipient_email=payload.recipient_email,
        recipient_address=payload.recipient_address,
        note=payload.note,
    )
    fname = "mau-xuat-kho-vfit.xlsx" if payload.kind == "export" else "mau-nhap-kho-vfit.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/import-preview")
async def admin_preview_import_excel(
    request: Request,
    file: UploadFile = File(...),
    kind: Literal["import", "export"] = Query(default="import"),
    _: UserRecord = Depends(require_permission("inventory.write")),
):
    content = await file.read(MAX_EXCEL_BYTES + 1)
    return SuccessResponse(data=preview_import_excel(request.app.state.sessions, content, kind=kind))
