"""Install the published Studio catalog without obsolete per-size GLB exports.

Run after ``alembic upgrade head``. Existing products and inventory are kept.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.config import Settings
from backend.db.models import ProductRecord, ProductVariantRecord, utc_now
from backend.db.schema import require_current_schema
from backend.db.seed_products import SEED_PRODUCTS_CATALOG
from backend.db.session import make_engine

ROOT = Path(__file__).resolve().parents[1]
COLLECTION = ROOT / "data/fashion_fit/collection.json"
PUBLIC = ROOT / "frontend/public"


def seed_studio_catalog(session: Session, *, hide_legacy: bool = False) -> dict[str, int]:
    products = json.loads(COLLECTION.read_text(encoding="utf-8"))["products"]
    if len(products) != 24 or len({item["product_id"] for item in products}) != 24:
        raise ValueError("Expected 24 distinct Studio products")
    if any(item.get("acceptance_status") != "published_demo" for item in products):
        raise ValueError("Studio collection contains unpublished products")

    inserted = variants = hidden = 0
    for item in products:
        product_id = item["product_id"]
        display = item.get("catalog_presentation") or {}
        photo = display.get("photo") or {}
        image_url = photo.get("local_url") or item.get("image_asset") or ""
        if not image_url.startswith("/") or not (PUBLIC / image_url.lstrip("/")).is_file():
            image_url = f"/images/fashion-fit/originals/{product_id}.jpg"
        if not (PUBLIC / image_url.lstrip("/")).is_file():
            raise FileNotFoundError(f"Missing catalog image for {product_id}: {image_url}")
        if not item.get("size_chart") or not item.get("available_sizes"):
            raise ValueError(f"Missing size chart for {product_id}")

        if session.get(ProductRecord, product_id) is None:
            composition = item.get("fabric_profile", {}).get("fiber_composition", {})
            material = ", ".join(f"{name} {amount:g}%" for name, amount in composition.items()) or "Cotton"
            session.add(ProductRecord(
                id=product_id,
                name=display.get("name") or item["name"],
                brand=display.get("brand") or item["brand"],
                category=item["category"],
                gender=item.get("gender") or "unisex",
                price=display.get("demo_price_vnd", 0),
                material=material,
                size_chart=item["size_chart"],
                available_sizes=item["available_sizes"],
                colors=item["colors"],
                image_url=image_url,
                asset_3d_id=product_id,
                fitting_mode="body_refit",
                description=display.get("description") or "VTO Studio synthetic demo product",
                is_active=True,
            ))
            session.flush()
            inserted += 1

        existing = set(session.execute(
            select(ProductVariantRecord.size, ProductVariantRecord.color).where(
                ProductVariantRecord.product_id == product_id
            )
        ).all())
        for size in item["available_sizes"]:
            for color in item["colors"]:
                name = color["name"]
                if (size, name) in existing:
                    continue
                identifier = str(uuid5(NAMESPACE_URL, repr((product_id, size, name))))
                now = utc_now()
                session.add(ProductVariantRecord(
                    id=identifier, product_id=product_id, sku="LEGACY-" + identifier,
                    size=size, color=name, stock_quantity=0, is_active=True,
                    created_at=now, updated_at=now,
                ))
                variants += 1

    if hide_legacy:
        studio_ids = {item["product_id"] for item in products}
        old_ids = {item["id"] for item in SEED_PRODUCTS_CATALOG if item["category"] in {
            "pants", "tshirt", "t_shirt", "shirt", "jacket",
        }} - studio_ids
        for row in session.scalars(select(ProductRecord).where(ProductRecord.id.in_(old_ids))):
            if row.is_active:
                row.is_active = False
                hidden += 1

    return {"studio_products_added": inserted, "variants_added": variants, "legacy_products_hidden": hidden}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hide-legacy", action="store_true", help="Hide only old seeded MakeHuman demo products")
    args = parser.parse_args()
    engine = make_engine(Settings().database_url)
    try:
        require_current_schema(engine)
        with Session(engine) as session, session.begin():
            result = seed_studio_catalog(session, hide_legacy=args.hide_legacy)
        print(json.dumps(result))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
