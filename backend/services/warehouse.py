"""Warehouse receipt, Excel batch import, unified stock ledger, and cashflow service."""

from __future__ import annotations

import math
import re
import unicodedata
from datetime import date, datetime, timedelta
from io import BytesIO
from typing import Any
from uuid import uuid4

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation
from sqlalchemy import func, or_, select

from backend.core.errors import AppException
from backend.core.money import MAX_MONEY, money_string
from backend.core.security import ensure_utc, utc_now
from backend.db.models import (
    AuthAuditLogRecord,
    InventoryMovementRecord,
    OrderItemRecord,
    OrderRecord,
    ProductRecord,
    ProductVariantRecord,
    UserRecord,
    WarehouseReceiptItemRecord,
    WarehouseReceiptRecord,
)

MAX_EXCEL_BYTES = 5 * 1024 * 1024
MAX_STOCK_LIMIT = 2_000_000_000


def _classify_movement_source(reason: str, receipt_id: str | None) -> str:
    low = (reason or "").lower()
    if receipt_id or low.startswith("receipt:"):
        return "export" if ":export" in low else "import"
    if low.startswith("order:") and ":decrement" in low:
        return "order_sale"
    if low.startswith("order:") and ":restore" in low:
        return "order_cancel"
    if low.startswith("return:") and ":restock" in low:
        return "return_restock"
    return "manual_adjust"


def _vn_today() -> date:
    """Return today's date in Vietnam timezone (UTC+7) so local 'today' is always accepted."""
    return (utc_now() + timedelta(hours=7)).date()


def _validate_receipt_date(raw_date: date | None) -> date:
    d = raw_date or _vn_today()
    if d > _vn_today():
        raise AppException(422, "INVALID_RECEIPT_DATE", "Ngày nhập/xuất không được là ngày trong tương lai.")
    return d


def _next_sequential_codes(db, kind: str, r_date: date) -> tuple[str, str]:
    """Generate sequential, collision-free receipt_code (`PN-YYYYMMDD-001`) and batch_code (`LOT-YYYYMMDD-001`)."""
    prefix = "PN" if kind == "import" else "PX"
    ymd = r_date.strftime("%Y%m%d")
    pattern = f"{prefix}-{ymd}-%"
    existing_codes = set(
        db.scalars(select(WarehouseReceiptRecord.receipt_code).where(WarehouseReceiptRecord.receipt_code.like(pattern)))
    )
    seq = len(existing_codes) + 1
    while f"{prefix}-{ymd}-{seq:03d}" in existing_codes:
        seq += 1
    return f"{prefix}-{ymd}-{seq:03d}", f"LOT-{ymd}-{seq:03d}"


def _serialize_receipt(row: WarehouseReceiptRecord, creator_name: str | None = None, items: list[WarehouseReceiptItemRecord] | None = None) -> dict[str, Any]:
    effective_date = row.receipt_date or ensure_utc(row.created_at).date()
    data: dict[str, Any] = {
        "id": row.id,
        "receipt_code": row.receipt_code,
        "kind": row.kind,
        "supplier_name": row.supplier_name,
        "batch_code": row.batch_code,
        "total_quantity": row.total_quantity,
        "total_cost": money_string(row.total_cost),
        "payment_status": row.payment_status,
        "paid_at": ensure_utc(row.paid_at).isoformat() if row.paid_at else None,
        "receipt_date": effective_date.isoformat(),
        "note": row.note,
        "created_by": row.created_by,
        "created_by_name": creator_name,
        "created_at": ensure_utc(row.created_at).isoformat(),
    }
    if items is not None:
        data["items"] = [
            {
                "id": it.id,
                "variant_id": it.variant_id,
                "sku": it.sku_snapshot,
                "product_name": it.product_name_snapshot,
                "size": it.size_snapshot,
                "color": it.color_snapshot,
                "quantity": it.quantity,
                "unit_cost": money_string(it.unit_cost),
                "subtotal": money_string(it.subtotal),
            }
            for it in items
        ]
    return data


def _slug_code(text: str, max_len: int = 8) -> str:
    norm = unicodedata.normalize("NFKD", text or "")
    ascii_only = "".join(ch for ch in norm if not unicodedata.combining(ch))
    cleaned = re.sub(r"[^A-Za-z0-9]+", "", ascii_only).upper()
    return (cleaned[:max_len] or "ITEM")


def _generate_short_sku(product_id: str, size: str, color: str) -> str:
    p_part = _slug_code(product_id, 8)
    s_part = _slug_code(size, 4)
    c_part = _slug_code(color, 5)
    return f"{p_part}-{s_part}-{c_part}-{uuid4().hex[:4].upper()}"


def _parse_flexible_date(raw: str) -> date:
    s = raw.strip()
    if "/" in s:
        parts = s.split("/")
        if len(parts) == 3:
            dd, mm, yyyy = int(parts[0]), int(parts[1]), int(parts[2])
            return date(yyyy, mm, dd)
        raise ValueError("Invalid dd/mm/yyyy")
    return date.fromisoformat(s[:10])


def _slugify_product_id(name: str) -> str:
    norm = unicodedata.normalize("NFKD", name.replace("đ", "d").replace("Đ", "D"))
    ascii_str = "".join(ch for ch in norm if not unicodedata.combining(ch)).lower()
    clean = re.sub(r"[^a-z0-9]+", "-", ascii_str).strip("-")[:48] or "sp"
    return f"prod-{clean}-{uuid4().hex[:6]}"


def create_warehouse_receipt(
    sessions,
    actor_id: str,
    *,
    kind: str,
    supplier_name: str,
    receipt_date: date | None = None,
    payment_status: str = "paid",
    note: str | None = None,
    items: list[dict[str, Any]],
) -> dict[str, Any]:
    """Create an atomic import (`PN-YYYYMMDD-001`) or export (`PX-YYYYMMDD-001`) warehouse receipt."""
    if kind not in ("import", "export"):
        raise AppException(422, "INVALID_RECEIPT_KIND", "Loại phiếu kho không hợp lệ.")
    if not items:
        raise AppException(422, "EMPTY_RECEIPT_ITEMS", "Phiếu kho phải có ít nhất 1 sản phẩm.")

    valid_date = _validate_receipt_date(receipt_date)
    now = utc_now()
    receipt_id = str(uuid4())

    with sessions.begin() as db:
        receipt_code, auto_batch_code = _next_sequential_codes(db, kind, valid_date)
        resolved_items: list[dict[str, Any]] = []
        seen_vids: set[str] = set()

        # Resolve any new-variant or new-product items (from smart form or Excel import) first
        created_products_by_name: dict[str, ProductRecord] = {}
        for entry in items:
            vid = (entry.get("variant_id") or "").strip()
            if not vid and kind == "import" and entry.get("size") and entry.get("color"):
                pid = (entry.get("product_id") or "").strip()
                pname_in = (entry.get("product_name") or "").strip()
                sz = str(entry["size"]).strip()
                clr = str(entry["color"]).strip()
                prod: ProductRecord | None = None

                if pid:
                    prod = db.get(ProductRecord, pid)
                    if prod is None:
                        raise AppException(404, "PRODUCT_NOT_FOUND", f"Không tìm thấy sản phẩm {pid}.")
                elif pname_in:
                    key_name = pname_in.lower()
                    prod = created_products_by_name.get(key_name)
                    if prod is None:
                        prod = db.scalar(
                            select(ProductRecord).where(func.lower(ProductRecord.name) == key_name)
                        )
                    if prod is None:
                        new_pid = _slugify_product_id(pname_in)
                        base_cost = int(entry.get("unit_cost") or 0)
                        prod = ProductRecord(
                            id=new_pid,
                            name=pname_in,
                            brand=(supplier_name.strip()[:100] or "V-Fit Studio"),
                            category="t_shirt",
                            gender="unisex",
                            price=base_cost,
                            material="Cotton",
                            stretch_factor=1.0,
                            size_chart={},
                            available_sizes=[sz],
                            colors=[{"name": clr, "hex": "#1e293b"}],
                            image_url="/images/fashion-fit/photos/tshirt-classic.webp",
                            is_active=True,
                            created_at=now,
                            updated_at=now,
                        )
                        db.add(prod)
                        db.flush()
                    created_products_by_name[key_name] = prod
                    pid = prod.id

                if prod is not None:
                    # Ensure product's available_sizes & colors stay synced
                    sizes_list = list(prod.available_sizes or [])
                    if sz not in sizes_list:
                        sizes_list.append(sz)
                        prod.available_sizes = sizes_list
                    colors_list = list(prod.colors or [])
                    if not any(isinstance(c, dict) and str(c.get("name", "")).lower() == clr.lower() for c in colors_list):
                        colors_list.append({"name": clr, "hex": "#1e293b"})
                        prod.colors = colors_list

                    existing_var = db.scalar(
                        select(ProductVariantRecord).where(
                            ProductVariantRecord.product_id == pid,
                            ProductVariantRecord.size == sz,
                            ProductVariantRecord.color == clr,
                        )
                    )
                    if existing_var is not None:
                        vid = existing_var.id
                    else:
                        new_vid = str(uuid4())
                        sku_val = (entry.get("sku") or "").strip().upper()
                        if not sku_val or sku_val == "AUTO-NEW" or db.scalar(select(ProductVariantRecord.id).where(ProductVariantRecord.sku == sku_val)):
                            sku_val = _generate_short_sku(pid, sz, clr)
                        db.add(
                            ProductVariantRecord(
                                id=new_vid,
                                product_id=pid,
                                sku=sku_val,
                                size=sz,
                                color=clr,
                                stock_quantity=0,
                                is_active=True,
                                created_at=now,
                                updated_at=now,
                            )
                        )
                        db.flush()
                        vid = new_vid
            if not vid:
                raise AppException(422, "MISSING_VARIANT", "Thiếu thông tin biến thể (SKU) để lập phiếu.")
            if vid in seen_vids:
                raise AppException(422, "DUPLICATE_VARIANT", "Không được chọn trùng cùng một biến thể (SKU) trong 1 phiếu.")
            seen_vids.add(vid)
            resolved_items.append({**entry, "variant_id": vid})

        # Lock variants in sorted order to avoid deadlocks
        variant_map: dict[str, ProductVariantRecord] = {}
        product_map: dict[str, ProductRecord] = {}
        for vid in sorted(seen_vids):
            variant = db.scalar(
                select(ProductVariantRecord).where(ProductVariantRecord.id == vid).with_for_update()
            )
            if variant is None:
                raise AppException(404, "VARIANT_NOT_FOUND", f"Không tìm thấy biến thể {vid}.")
            variant_map[vid] = variant
        for pid in sorted({v.product_id for v in variant_map.values()}):
            prod = db.get(ProductRecord, pid)
            if prod is None:
                raise AppException(404, "PRODUCT_NOT_FOUND", f"Không tìm thấy sản phẩm {pid}.")
            product_map[pid] = prod

        total_quantity = 0
        total_cost = 0
        item_records: list[WarehouseReceiptItemRecord] = []
        movements: list[InventoryMovementRecord] = []

        for entry in resolved_items:
            vid = entry["variant_id"]
            qty = int(entry["quantity"])
            variant = variant_map[vid]
            product = product_map[variant.product_id]
            raw_unit_cost = entry.get("unit_cost")
            unit_cost = int(raw_unit_cost) if raw_unit_cost is not None else int(variant.cost_price or 0)
            if qty <= 0 or unit_cost < 0 or unit_cost > MAX_MONEY:
                raise AppException(422, "INVALID_ITEM_VALUE", "Số lượng hoặc đơn giá nhập không hợp lệ.")
            subtotal = qty * unit_cost
            if total_cost + subtotal > MAX_MONEY:
                raise AppException(422, "AMOUNT_TOO_LARGE", "Tổng giá trị phiếu vượt quá giới hạn.")

            if kind == "import":
                old_stock = variant.stock_quantity
                old_cost = variant.cost_price
                new_stock = old_stock + qty
                if new_stock > MAX_STOCK_LIMIT:
                    raise AppException(409, "INVENTORY_CONFLICT", f"Tồn kho SKU {variant.sku} vượt quá giới hạn.")
                # Weighted average cost price
                if unit_cost > 0:
                    if old_stock > 0 and old_cost is not None and old_cost > 0:
                        variant.cost_price = (old_stock * old_cost + qty * unit_cost) // new_stock
                    else:
                        variant.cost_price = unit_cost
                variant.stock_quantity = new_stock
                delta = qty
            else:
                if variant.stock_quantity < qty:
                    raise AppException(
                        409,
                        "INSUFFICIENT_STOCK",
                        f"SKU {variant.sku} chỉ còn {variant.stock_quantity} sản phẩm, không đủ để xuất {qty}.",
                    )
                variant.stock_quantity -= qty
                delta = -qty

            variant.updated_at = now
            total_quantity += qty
            total_cost += subtotal

            item_records.append(
                WarehouseReceiptItemRecord(
                    id=str(uuid4()),
                    receipt_id=receipt_id,
                    variant_id=variant.id,
                    sku_snapshot=variant.sku,
                    product_name_snapshot=product.name,
                    size_snapshot=variant.size,
                    color_snapshot=variant.color,
                    quantity=qty,
                    unit_cost=unit_cost,
                    subtotal=subtotal,
                )
            )
            movements.append(
                InventoryMovementRecord(
                    id=str(uuid4()),
                    variant_id=variant.id,
                    quantity=delta,
                    balance_after=variant.stock_quantity,
                    reason=f"receipt:{receipt_code}:{kind}",
                    receipt_id=receipt_id,
                    created_by=actor_id,
                    created_at=now,
                )
            )

        effective_payment = "paid" if kind == "export" else payment_status
        receipt = WarehouseReceiptRecord(
            id=receipt_id,
            receipt_code=receipt_code,
            kind=kind,
            supplier_name=supplier_name.strip(),
            batch_code=auto_batch_code,
            total_quantity=total_quantity,
            total_cost=total_cost,
            payment_status=effective_payment,
            paid_at=now if effective_payment == "paid" else None,
            receipt_date=valid_date,
            note=(note.strip() if note else None) or None,
            created_by=actor_id,
            created_at=now,
        )
        db.add(receipt)
        db.flush()
        for rec in item_records:
            db.add(rec)
        for mv in movements:
            db.add(mv)
        db.add(
            AuthAuditLogRecord(
                user_id=actor_id,
                event_type=f"warehouse.receipt.{kind}",
                success=True,
                detail=f"code={receipt_code} qty={total_quantity} cost={total_cost}",
            )
        )
        db.flush()
        creator = db.get(UserRecord, actor_id)
        return _serialize_receipt(receipt, creator_name=creator.full_name if creator else None, items=item_records)


def list_warehouse_receipts(
    sessions,
    *,
    kind: str | None = None,
    payment_status: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 10,
) -> dict[str, Any]:
    with sessions() as db:
        stmt = select(WarehouseReceiptRecord, UserRecord.full_name).outerjoin(
            UserRecord, UserRecord.id == WarehouseReceiptRecord.created_by
        )
        if kind in ("import", "export"):
            stmt = stmt.where(WarehouseReceiptRecord.kind == kind)
        if payment_status in ("paid", "unpaid"):
            stmt = stmt.where(WarehouseReceiptRecord.payment_status == payment_status)
        if search and search.strip():
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    WarehouseReceiptRecord.receipt_code.ilike(term),
                    WarehouseReceiptRecord.supplier_name.ilike(term),
                    WarehouseReceiptRecord.batch_code.ilike(term),
                )
            )
        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.execute(
            stmt.order_by(WarehouseReceiptRecord.created_at.desc(), WarehouseReceiptRecord.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return {
            "items": [_serialize_receipt(rec, creator_name=cname) for rec, cname in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": max(1, math.ceil(total / page_size)),
        }


def get_warehouse_receipt(sessions, receipt_id: str) -> dict[str, Any]:
    with sessions() as db:
        rec = db.get(WarehouseReceiptRecord, receipt_id)
        if rec is None:
            raise AppException(404, "RECEIPT_NOT_FOUND", "Không tìm thấy phiếu kho.")
        items = list(
            db.scalars(
                select(WarehouseReceiptItemRecord)
                .where(WarehouseReceiptItemRecord.receipt_id == receipt_id)
                .order_by(WarehouseReceiptItemRecord.sku_snapshot)
            )
        )
        creator = db.get(UserRecord, rec.created_by)
        return _serialize_receipt(rec, creator_name=creator.full_name if creator else None, items=items)


def mark_receipt_paid(sessions, receipt_id: str, actor_id: str) -> dict[str, Any]:
    with sessions.begin() as db:
        rec = db.scalar(
            select(WarehouseReceiptRecord).where(WarehouseReceiptRecord.id == receipt_id).with_for_update()
        )
        if rec is None:
            raise AppException(404, "RECEIPT_NOT_FOUND", "Không tìm thấy phiếu kho.")
        if rec.payment_status == "paid":
            creator = db.get(UserRecord, rec.created_by)
            return _serialize_receipt(rec, creator_name=creator.full_name if creator else None)
        rec.payment_status = "paid"
        rec.paid_at = utc_now()
        db.add(
            AuthAuditLogRecord(
                user_id=actor_id,
                event_type="warehouse.receipt.paid",
                success=True,
                detail=f"code={rec.receipt_code} cost={rec.total_cost}",
            )
        )
        db.flush()
        creator = db.get(UserRecord, rec.created_by)
        return _serialize_receipt(rec, creator_name=creator.full_name if creator else None)


def update_warehouse_receipt(
    sessions,
    receipt_id: str,
    actor_id: str,
    *,
    supplier_name: str | None = None,
    receipt_date: date | None = None,
    payment_status: str | None = None,
    note: str | None = None,
    items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Edit receipt metadata (excluding auto-generated batch_code) and per-item unit_cost."""
    if receipt_date is not None:
        _validate_receipt_date(receipt_date)
    with sessions.begin() as db:
        rec = db.scalar(
            select(WarehouseReceiptRecord).where(WarehouseReceiptRecord.id == receipt_id).with_for_update()
        )
        if rec is None:
            raise AppException(404, "RECEIPT_NOT_FOUND", "Không tìm thấy phiếu kho.")

        if supplier_name is not None and supplier_name.strip():
            rec.supplier_name = supplier_name.strip()
        if receipt_date is not None:
            rec.receipt_date = receipt_date
        if note is not None:
            rec.note = note.strip() or None
        if payment_status in ("paid", "unpaid") and rec.kind == "import":
            rec.payment_status = payment_status
            rec.paid_at = utc_now() if payment_status == "paid" else None

        db_items = list(
            db.scalars(
                select(WarehouseReceiptItemRecord)
                .where(WarehouseReceiptItemRecord.receipt_id == receipt_id)
                .order_by(WarehouseReceiptItemRecord.sku_snapshot)
            )
        )
        if items:
            cost_by_id = {str(entry["id"]): int(entry["unit_cost"]) for entry in items}
            new_total_cost = 0
            for it in db_items:
                if it.id in cost_by_id:
                    uc = cost_by_id[it.id]
                    if uc < 0 or uc > MAX_MONEY:
                        raise AppException(422, "INVALID_ITEM_VALUE", "Đơn giá vốn không hợp lệ.")
                    it.unit_cost = uc
                    it.subtotal = it.quantity * uc
                    if rec.kind == "import" and uc > 0:
                        var = db.get(ProductVariantRecord, it.variant_id)
                        if var is not None:
                            var.cost_price = uc
                new_total_cost += it.subtotal
            if new_total_cost > MAX_MONEY:
                raise AppException(422, "AMOUNT_TOO_LARGE", "Tổng giá trị phiếu vượt quá giới hạn.")
            rec.total_cost = new_total_cost

        db.add(
            AuthAuditLogRecord(
                user_id=actor_id,
                event_type="warehouse.receipt.updated",
                success=True,
                detail=f"code={rec.receipt_code} cost={rec.total_cost}",
            )
        )
        db.flush()
        creator = db.get(UserRecord, rec.created_by)
        return _serialize_receipt(rec, creator_name=creator.full_name if creator else None, items=db_items)


def list_warehouse_ledger(
    sessions,
    *,
    source: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 10,
) -> dict[str, Any]:
    with sessions() as db:
        stmt = (
            select(
                InventoryMovementRecord,
                ProductVariantRecord.sku,
                ProductVariantRecord.size,
                ProductVariantRecord.color,
                ProductRecord.name,
                UserRecord.full_name,
            )
            .join(ProductVariantRecord, ProductVariantRecord.id == InventoryMovementRecord.variant_id)
            .join(ProductRecord, ProductRecord.id == ProductVariantRecord.product_id)
            .outerjoin(UserRecord, UserRecord.id == InventoryMovementRecord.created_by)
        )
        if search and search.strip():
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    ProductVariantRecord.sku.ilike(term),
                    ProductRecord.name.ilike(term),
                    InventoryMovementRecord.reason.ilike(term),
                )
            )
        if source == "import":
            stmt = stmt.where(InventoryMovementRecord.reason.ilike("receipt:%:import"))
        elif source == "export":
            stmt = stmt.where(InventoryMovementRecord.reason.ilike("receipt:%:export"))
        elif source == "order_sale":
            stmt = stmt.where(InventoryMovementRecord.reason.ilike("order:%:decrement"))
        elif source == "order_cancel":
            stmt = stmt.where(InventoryMovementRecord.reason.ilike("order:%:restore"))
        elif source == "return_restock":
            stmt = stmt.where(InventoryMovementRecord.reason.ilike("return:%:restock"))

        total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = db.execute(
            stmt.order_by(InventoryMovementRecord.created_at.desc(), InventoryMovementRecord.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return {
            "items": [
                {
                    "id": mv.id,
                    "variant_id": mv.variant_id,
                    "sku": sku,
                    "product_name": pname,
                    "size": size,
                    "color": color,
                    "quantity": mv.quantity,
                    "balance_after": mv.balance_after,
                    "reason": mv.reason,
                    "source": _classify_movement_source(mv.reason, mv.receipt_id),
                    "receipt_id": mv.receipt_id,
                    "actor_name": actor_name or "Hệ thống",
                    "created_at": ensure_utc(mv.created_at).isoformat(),
                }
                for mv, sku, size, color, pname, actor_name in rows
            ],
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": max(1, math.ceil(total / page_size)),
        }


def get_warehouse_cashflow(sessions, *, period: str = "month") -> dict[str, Any]:
    now = utc_now()
    buckets: dict[str, dict[str, Any]] = {}
    if period == "day":
        start_dt = (now - timedelta(days=13)).replace(hour=0, minute=0, second=0, microsecond=0)
        for offset in range(14):
            dt = start_dt + timedelta(days=offset)
            k = dt.strftime("%Y-%m-%d")
            buckets[k] = {"label": dt.strftime("%d/%m"), "date": k, "inflow": 0, "outflow": 0}
    elif period == "week":
        monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        start_dt = monday - timedelta(weeks=7)
        for w in range(8):
            ws = start_dt + timedelta(weeks=w)
            k = ws.strftime("%Y-%m-%d")
            buckets[k] = {"label": f"T{w + 1} ({ws.strftime('%d/%m')})", "date": k, "inflow": 0, "outflow": 0}
    elif period == "year":
        start_year = now.year - 4
        start_dt = now.replace(year=start_year, month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        for yr in range(start_year, now.year + 1):
            k = f"{yr:04d}"
            buckets[k] = {"label": k, "date": k, "inflow": 0, "outflow": 0}
    else:
        period = "month"
        cur_y, cur_m = now.year, now.month
        months_list = []
        for m_off in range(11, -1, -1):
            total_m = cur_y * 12 + (cur_m - 1) - m_off
            months_list.append((total_m // 12, (total_m % 12) + 1))
        first_y, first_m = months_list[0]
        start_dt = now.replace(year=first_y, month=first_m, day=1, hour=0, minute=0, second=0, microsecond=0)
        for yr, mo in months_list:
            k = f"{yr:04d}-{mo:02d}"
            buckets[k] = {"label": f"{mo:02d}/{yr}", "date": k, "inflow": 0, "outflow": 0}

    def _bucket_key(dt_val) -> str:
        dt_utc = ensure_utc(dt_val)
        if period == "day":
            return dt_utc.strftime("%Y-%m-%d")
        if period == "week":
            wk_monday = (dt_utc - timedelta(days=dt_utc.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
            return wk_monday.strftime("%Y-%m-%d")
        if period == "year":
            return dt_utc.strftime("%Y")
        return dt_utc.strftime("%Y-%m")

    with sessions() as db:
        # Inflow: paid non-cancelled orders
        order_rows = db.execute(
            select(OrderRecord.created_at, OrderRecord.total_amount)
            .where(
                OrderRecord.order_status != "cancelled",
                OrderRecord.payment_status == "paid",
                OrderRecord.created_at >= start_dt,
            )
        ).all()
        revenue_inflow = 0
        for created_at, amt in order_rows:
            val = int(amt or 0)
            revenue_inflow += val
            bk = _bucket_key(created_at)
            if bk in buckets:
                buckets[bk]["inflow"] += val

        # Outflow & payables from warehouse receipts
        receipt_rows = db.execute(
            select(
                WarehouseReceiptRecord.kind,
                WarehouseReceiptRecord.payment_status,
                WarehouseReceiptRecord.total_cost,
                WarehouseReceiptRecord.created_at,
            ).where(WarehouseReceiptRecord.created_at >= start_dt)
        ).all()
        import_outflow_paid = 0
        import_payable_unpaid = 0
        export_loss_cost = 0
        for rkind, pstatus, rcost, created_at in receipt_rows:
            val = int(rcost or 0)
            if rkind == "import":
                if pstatus == "paid":
                    import_outflow_paid += val
                    bk = _bucket_key(created_at)
                    if bk in buckets:
                        buckets[bk]["outflow"] += val
                else:
                    import_payable_unpaid += val
            else:
                export_loss_cost += val

        # Current inventory valuation & total units
        inv_rows = db.execute(
            select(ProductVariantRecord.stock_quantity, ProductVariantRecord.cost_price).where(
                ProductVariantRecord.is_active.is_(True)
            )
        ).all()
        inventory_valuation = sum(int(q or 0) * int(c or 0) for q, c in inv_rows)
        total_units_in_stock = sum(int(q or 0) for q, _ in inv_rows)

        # Estimated COGS on paid orders in period
        cogs_rows = db.execute(
            select(OrderItemRecord.quantity, ProductVariantRecord.cost_price)
            .join(OrderRecord, OrderRecord.id == OrderItemRecord.order_id)
            .join(ProductVariantRecord, ProductVariantRecord.id == OrderItemRecord.variant_id)
            .where(
                OrderRecord.order_status != "cancelled",
                OrderRecord.payment_status == "paid",
                OrderRecord.created_at >= start_dt,
            )
        ).all()
        estimated_cogs = sum(int(q or 0) * int(c or 0) for q, c in cogs_rows)

    return {
        "period": period,
        "revenue_inflow": money_string(revenue_inflow),
        "import_outflow_paid": money_string(import_outflow_paid),
        "import_payable_unpaid": money_string(import_payable_unpaid),
        "export_loss_cost": money_string(export_loss_cost),
        "net_cashflow": money_string(max(0, revenue_inflow - import_outflow_paid))
        if revenue_inflow >= import_outflow_paid
        else f"-{money_string(import_outflow_paid - revenue_inflow)}",
        "inventory_valuation": money_string(inventory_valuation),
        "total_units_in_stock": total_units_in_stock,
        "estimated_cogs": money_string(estimated_cogs),
        "estimated_gross_profit": money_string(max(0, revenue_inflow - estimated_cogs))
        if revenue_inflow >= estimated_cogs
        else f"-{money_string(estimated_cogs - revenue_inflow)}",
        "series": [
            {
                "label": b["label"],
                "date": b["date"],
                "inflow": money_string(b["inflow"]),
                "outflow": money_string(b["outflow"]),
            }
            for b in buckets.values()
        ],
    }


def generate_import_excel_template(
    sessions,
    *,
    selections: list[dict[str, Any]] | None = None,
    include_existing: bool = True,
    include_new: bool = False,
    new_sku_count: int = 0,
    product_ids: list[str] | None = None,
    sizes: list[str] | None = None,
    colors: list[str] | None = None,
    receipt_date: date | None = None,
    supplier_name: str | None = None,
    note: str | None = None,
) -> bytes:
    """Generate a pre-populated .xlsx batch import template with Ngay_Nhap, Nguon_Nhap, Ghi_Chu & unique SKUs."""
    valid_date = _validate_receipt_date(receipt_date)
    wb = Workbook()
    ws = wb.active
    ws.title = "Nhap_Kho"

    headers = [
        "Ngay_Nhap",
        "SKU",
        "Product_ID",
        "Ten_San_Pham",
        "Size",
        "Mau_Sac",
        "Ton_Hien_Tai",
        "Gia_Von_Gan_Nhat",
        "So_Luong_Nhap",
        "Gia_Von_Nhap",
        "Nguon_Nhap",
        "Ghi_Chu",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    edit_header_fill = PatternFill(start_color="1D4ED8", end_color="1D4ED8", fill_type="solid")
    edit_cell_fill = PatternFill(start_color="FEF9C3", end_color="FEF9C3", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)

    editable_cols = {1, 9, 10, 11, 12}
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = header_font
        cell.fill = edit_header_fill if col_idx in editable_cols else header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")

    default_date_str = valid_date.strftime("%d/%m/%Y")
    default_supplier = (supplier_name or "").strip()
    default_note = (note or "").strip()

    rows: list[tuple[str, str, str, str, str, int, int]] = []
    used_skus: set[str] = set()

    def _unique_sku(pid: str, sz: str, clr: str) -> str:
        for _ in range(20):
            cand = _generate_short_sku(pid, sz, clr)
            if cand not in used_skus:
                used_skus.add(cand)
                return cand
        fallback = f"SKU-{uuid4().hex[:8].upper()}"
        used_skus.add(fallback)
        return fallback

    with sessions() as db:
        existing_skus_db = set(db.scalars(select(ProductVariantRecord.sku)))
        used_skus.update(existing_skus_db)

        if include_existing:
            # Per-product selections take precedence (each product has its own sizes & colors!)
            if selections:
                sel_pids = [str(s["product_id"]).strip() for s in selections if s.get("product_id")]
                prods = {
                    p.id: p
                    for p in db.scalars(select(ProductRecord).where(ProductRecord.id.in_(sel_pids)))
                }
                vars_by_combo = {
                    (v.product_id, v.size.lower(), v.color.lower()): v
                    for v in db.scalars(
                        select(ProductVariantRecord).where(ProductVariantRecord.product_id.in_(sel_pids))
                    )
                }
                seen_combos: set[tuple[str, str, str]] = set()
                for sel in selections:
                    pid = str(sel.get("product_id") or "").strip()
                    prod = prods.get(pid)
                    if not prod:
                        continue
                    sel_sizes = [str(x).strip() for x in (sel.get("sizes") or []) if str(x).strip()]
                    sel_colors = [str(x).strip() for x in (sel.get("colors") or []) if str(x).strip()]
                    if not sel_sizes:
                        sel_sizes = list(prod.available_sizes or ["M"])
                    if not sel_colors:
                        prod_colors = [c.get("name") for c in (prod.colors or []) if isinstance(c, dict) and c.get("name")]
                        sel_colors = prod_colors or ["Đen"]
                    for sz in sel_sizes:
                        for clr in sel_colors:
                            ck = (pid, sz.lower(), clr.lower())
                            if ck in seen_combos:
                                continue
                            seen_combos.add(ck)
                            existing_v = vars_by_combo.get(ck)
                            if existing_v:
                                rows.append((existing_v.sku, prod.id, prod.name, existing_v.size, existing_v.color, int(existing_v.stock_quantity), int(existing_v.cost_price or 0)))
                            else:
                                rows.append((_unique_sku(prod.id, sz, clr), prod.id, prod.name, sz, clr, 0, 0))
            else:
                stmt = (
                    select(
                        ProductVariantRecord.sku,
                        ProductRecord.id,
                        ProductRecord.name,
                        ProductVariantRecord.size,
                        ProductVariantRecord.color,
                        ProductVariantRecord.stock_quantity,
                        ProductVariantRecord.cost_price,
                    )
                    .join(ProductRecord, ProductRecord.id == ProductVariantRecord.product_id)
                    .where(ProductVariantRecord.is_active.is_(True), ProductRecord.is_active.is_(True))
                )
                if product_ids:
                    stmt = stmt.where(ProductRecord.id.in_(product_ids))
                if sizes:
                    stmt = stmt.where(ProductVariantRecord.size.in_(sizes))
                if colors:
                    stmt = stmt.where(ProductVariantRecord.color.in_(colors))
                rows = list(db.execute(stmt.order_by(ProductRecord.name, ProductVariantRecord.size, ProductVariantRecord.color)).all())

                if product_ids and (sizes or colors):
                    existing_combos = {(pid, sz.lower(), clr.lower()) for _, pid, _, sz, clr, _, _ in rows}
                    selected_products = list(db.scalars(select(ProductRecord).where(ProductRecord.id.in_(product_ids))))
                    for prod in selected_products:
                        target_sizes = sizes or list(prod.available_sizes or ["M"])
                        prod_colors = [c.get("name") for c in (prod.colors or []) if isinstance(c, dict) and c.get("name")]
                        target_colors = colors or prod_colors or ["Đen"]
                        for sz in target_sizes:
                            for clr in target_colors:
                                if (prod.id, sz.lower(), clr.lower()) not in existing_combos:
                                    rows.append((_unique_sku(prod.id, sz, clr), prod.id, prod.name, sz, clr, 0, 0))
                                    existing_combos.add((prod.id, sz.lower(), clr.lower()))

        if include_new and new_sku_count > 0:
            for idx in range(1, min(new_sku_count, 200) + 1):
                new_sku = _unique_sku("NEW", f"S{idx}", "CLR")
                rows.append((new_sku, "", "", "", "", 0, 0))

    for r_idx, (sku, pid, pname, size, color, stock, cost_price) in enumerate(rows, start=2):
        ws.append([
            default_date_str,
            sku,
            pid,
            pname,
            size,
            color,
            int(stock),
            int(cost_price or 0),
            "",
            int(cost_price or 0) if cost_price else "",
            default_supplier,
            default_note,
        ])
        ws.cell(row=r_idx, column=7).number_format = "#,##0"
        ws.cell(row=r_idx, column=8).number_format = "#,##0"
        ws.cell(row=r_idx, column=9).number_format = "#,##0"
        ws.cell(row=r_idx, column=10).number_format = "#,##0"
        for col in editable_cols:
            ws.cell(row=r_idx, column=col).fill = edit_cell_fill

    max_data_row = max(2, len(rows) + 1)
    dv_int = DataValidation(type="whole", operator="greaterThanOrEqual", formula1="0", allow_blank=True)
    dv_int.error = "Chỉ được nhập số nguyên không âm (>= 0)."
    dv_int.errorTitle = "Giá trị không hợp lệ"
    ws.add_data_validation(dv_int)
    dv_int.add(f"I2:J{max_data_row + 50}")

    widths = [18, 22, 22, 34, 9, 16, 13, 16, 15, 16, 22, 24]
    for idx, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + idx)].width = width

    guide = wb.create_sheet("Huong_Dan")
    guide.append(["HƯỚNG DẪN NHẬP KHO BẰNG EXCEL"])
    guide.append(["1. Cột So_Phieu giúp gom và kiểm soát số lượng SKU cho từng phiếu nhập."])
    guide.append(["2. Hệ thống tự điền sẵn SKU. Với tổ hợp Màu/Size mới (SKU = AUTO-NEW), hệ thống sẽ tự sinh mã SKU mới khi nhập kho."])
    guide.append(["3. Chỉ điền số nguyên dương vào So_Luong_Nhap và đơn giá nhập (VNĐ) vào Gia_Von_Nhap. Dòng để trống hoặc = 0 sẽ tự bỏ qua."])
    guide.append(["4. Cột Nguon_Nhap và Ghi_Chu sẽ tự động điền vào thông tin Phiếu Nhập khi tải file lên."])

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _parse_clean_int(raw: Any) -> int:
    if isinstance(raw, bool):
        raise ValueError("bool")
    if isinstance(raw, (int, float)):
        f = float(raw)
        if not f.is_integer():
            raise ValueError("non-integer")
        return int(f)
    s = str(raw).strip().replace(".", "").replace(",", "").replace(" ", "")
    if not s or not re.fullmatch(r"-?[0-9]+", s):
        raise ValueError("invalid")
    return int(s)


def preview_import_excel(sessions, content: bytes) -> dict[str, Any]:
    """Parse and validate an uploaded .xlsx import file without mutating DB."""
    if not content:
        raise AppException(400, "EMPTY_FILE", "File Excel trống.")
    if len(content) > MAX_EXCEL_BYTES:
        raise AppException(413, "FILE_TOO_LARGE", "File Excel vượt quá giới hạn 5 MB.")

    try:
        wb = load_workbook(BytesIO(content), data_only=True, read_only=True)
    except Exception as exc:
        raise AppException(400, "INVALID_EXCEL", "File tải lên không phải định dạng Excel (.xlsx) hợp lệ.") from exc

    ws = wb["Nhap_Kho"] if "Nhap_Kho" in wb.sheetnames else wb.active
    raw_rows = list(ws.iter_rows(values_only=True))
    wb.close()

    if len(raw_rows) < 2:
        raise AppException(400, "NO_DATA_ROWS", "File Excel không có dòng dữ liệu nào.")

    header_row = [str(c).strip().lower() if c is not None else "" for c in raw_rows[0]]
    try:
        sku_idx = header_row.index("sku")
        qty_idx = header_row.index("so_luong_nhap")
        cost_idx = header_row.index("gia_von_nhap")
    except ValueError as exc:
        raise AppException(
            422,
            "MISSING_COLUMNS",
            "File Excel thiếu cột bắt buộc: SKU, So_Luong_Nhap, Gia_Von_Nhap. Vui lòng tải file mẫu mới nhất.",
        ) from exc

    def _opt_col(name: str) -> int | None:
        return header_row.index(name) if name in header_row else None

    pid_idx = _opt_col("product_id")
    pname_idx = _opt_col("ten_san_pham")
    size_idx = _opt_col("size")
    color_idx = _opt_col("mau_sac")
    receipt_date_idx = _opt_col("ngay_nhap")
    supplier_idx = _opt_col("nguon_nhap")
    note_idx = _opt_col("ghi_chu")

    def _cell(r, idx: int | None) -> str:
        if idx is None or idx >= len(r) or r[idx] is None:
            return ""
        v = r[idx]
        if isinstance(v, datetime):
            return v.date().isoformat()
        if isinstance(v, date):
            return v.isoformat()
        return str(v).strip()

    parsed_candidates: list[dict[str, Any]] = []
    suggested_receipt_date = ""
    suggested_supplier = ""
    suggested_note = ""

    for row_num, r in enumerate(raw_rows[1:], start=2):
        qty_raw = r[qty_idx] if qty_idx < len(r) else None
        if qty_raw is None or str(qty_raw).strip() == "" or str(qty_raw).strip() == "0":
            continue
        cost_raw = r[cost_idx] if cost_idx < len(r) else None
        rdate_str = _cell(r, receipt_date_idx)
        sup = _cell(r, supplier_idx)
        nt = _cell(r, note_idx)
        if rdate_str and not suggested_receipt_date:
            suggested_receipt_date = rdate_str
        if sup and not suggested_supplier:
            suggested_supplier = sup
        if nt and not suggested_note:
            suggested_note = nt
        parsed_candidates.append({
            "row": row_num,
            "sku": _cell(r, sku_idx),
            "product_id": _cell(r, pid_idx),
            "product_name": _cell(r, pname_idx),
            "size": _cell(r, size_idx),
            "color": _cell(r, color_idx),
            "ngay_nhap": rdate_str,
            "qty_raw": qty_raw,
            "cost_raw": cost_raw,
        })

    if not parsed_candidates:
        raise AppException(422, "NO_IMPORT_ROWS", "Chưa có dòng nào được điền So_Luong_Nhap > 0.")

    with sessions() as db:
        all_variants_rows = db.execute(
            select(ProductVariantRecord, ProductRecord.name)
            .join(ProductRecord, ProductRecord.id == ProductVariantRecord.product_id)
        ).all()
        all_products = list(db.scalars(select(ProductRecord)))

    sku_map = {v.sku: (v, pname) for v, pname in all_variants_rows}
    combo_map = {(v.product_id, v.size.lower(), v.color.lower()): (v, pname) for v, pname in all_variants_rows}
    prod_by_id = {p.id: p for p in all_products}
    prod_by_name = {p.name.strip().lower(): p for p in all_products}

    valid_items: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    total_qty = 0
    total_cost = 0

    for c in parsed_candidates:
        row_num = c["row"]
        sku_str = c["sku"]
        variant = None
        pname = c["product_name"]
        is_new_variant = False
        resolved_pid = c["product_id"]
        resolved_size = c["size"]
        resolved_color = c["color"]

        if sku_str and sku_str.upper() != "AUTO-NEW" and sku_str in sku_map:
            variant, pname = sku_map[sku_str]
            dedup_key = f"vid:{variant.id}"
        else:
            # Auto-lookup by product + size + color; allow creating new unique SKU if product exists
            prod = prod_by_id.get(resolved_pid) or prod_by_name.get(pname.lower())
            if not prod or not resolved_size or not resolved_color:
                msg = (
                    f"Mã SKU '{sku_str}' không tồn tại trong hệ thống."
                    if sku_str and sku_str.upper() != "AUTO-NEW"
                    else "Thiếu mã SKU hoặc thông tin Sản phẩm / Size / Màu để tự tra SKU."
                )
                errors.append({"row": row_num, "sku": sku_str, "message": msg})
                continue
            found = combo_map.get((prod.id, resolved_size.lower(), resolved_color.lower()))
            if found:
                variant, pname = found
                dedup_key = f"vid:{variant.id}"
            else:
                is_new_variant = True
                resolved_pid = prod.id
                pname = prod.name
                dedup_key = f"new:{prod.id}:{resolved_size.lower()}:{resolved_color.lower()}"

        if c["ngay_nhap"]:
            try:
                parsed_d = _parse_flexible_date(c["ngay_nhap"])
                if parsed_d > _vn_today():
                    errors.append({"row": row_num, "sku": sku_str, "message": "Ngay_Nhap không được là ngày trong tương lai."})
                    continue
                if not suggested_receipt_date or suggested_receipt_date == c["ngay_nhap"]:
                    suggested_receipt_date = parsed_d.isoformat()
            except ValueError:
                errors.append({"row": row_num, "sku": sku_str, "message": "Ngay_Nhap phải đúng định dạng dd/mm/yyyy (VD: 23/12/2026)."})
                continue

        if dedup_key in seen_keys:
            errors.append({"row": row_num, "sku": sku_str or dedup_key, "message": f"Biến thể bị lặp trong file Excel."})
            continue
        seen_keys.add(dedup_key)

        try:
            qty_int = _parse_clean_int(c["qty_raw"])
            if qty_int <= 0:
                raise ValueError()
        except ValueError:
            errors.append({"row": row_num, "sku": sku_str, "message": "So_Luong_Nhap phải là số nguyên dương (> 0)."})
            continue

        if c["cost_raw"] is None or str(c["cost_raw"]).strip() == "":
            cost_int = int(variant.cost_price or 0) if variant else 0
        else:
            try:
                cost_int = _parse_clean_int(c["cost_raw"])
                if cost_int < 0 or cost_int > MAX_MONEY:
                    raise ValueError()
            except ValueError:
                errors.append({"row": row_num, "sku": sku_str, "message": "Gia_Von_Nhap phải là số nguyên không âm (>= 0)."})
                continue

        subtotal = qty_int * cost_int
        total_qty += qty_int
        total_cost += subtotal
        valid_items.append(
            {
                "row": row_num,
                "variant_id": variant.id if variant else "",
                "is_new_variant": is_new_variant,
                "product_id": variant.product_id if variant else resolved_pid,
                "sku": variant.sku if variant else (sku_str or "AUTO-NEW"),
                "product_name": pname,
                "size": variant.size if variant else resolved_size,
                "color": variant.color if variant else resolved_color,
                "current_stock": variant.stock_quantity if variant else 0,
                "quantity": qty_int,
                "unit_cost": money_string(cost_int),
                "subtotal": money_string(subtotal),
            }
        )

    return {
        "valid_items": valid_items,
        "errors": errors,
        "valid_count": len(valid_items),
        "error_count": len(errors),
        "total_quantity": total_qty,
        "total_cost": money_string(total_cost),
        "suggested_receipt_date": suggested_receipt_date[:10] if suggested_receipt_date else _vn_today().isoformat(),
        "suggested_supplier": suggested_supplier,
        "suggested_note": suggested_note,
        "can_import": len(errors) == 0 and len(valid_items) > 0,
    }
