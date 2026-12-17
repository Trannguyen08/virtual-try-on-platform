"""Publish a reviewer-approved exact product chart without altering legacy size_chart."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db import fashion_fit as tables
from backend.db.import_fashion_fit import key
from backend.db.models import ProductRecord
from fit.engine_v2 import ALIASES, resolve_fit_profile
from fit.measurement_contract import FabricProperties, Measurement, normalize_measurement


def publish_chart(session, manifest):
    manifest = dict(manifest)
    for optional in ("market", "gender", "size_system"):
        manifest.setdefault(optional, None)
    source_url = manifest["source_url"]
    parts = urlsplit(source_url)
    if parts.scheme != "https" or not parts.hostname:
        raise ValueError("Verified chart requires a source HTTPS URL")
    if not isinstance(manifest.get("catalog_id"), str) or not manifest["catalog_id"].strip():
        raise ValueError("Catalog identity is required")
    item = session.get(ProductRecord, manifest["product_id"])
    catalog_id = manifest["catalog_id"]
    record = session.execute(select(tables.catalog).where(
        tables.catalog.c.id == catalog_id)).mappings().one_or_none()
    if item is None or record is None or item.brand.casefold() != record["payload"]["brand"].casefold():
        raise ValueError("Explicit application product and matching imported brand are required")
    category = manifest.get("category")
    if category is not None and ALIASES.get(category, category) != ALIASES.get(item.category, item.category):
        raise ValueError("Reviewed chart category differs from application product")
    if record["product_id"] not in {None, item.id}:
        raise ValueError("Source product is already bound")
    if (record["market"] and record["market"] != manifest["market"]
            or record["gender"] and record["gender"] != manifest["gender"]):
        raise ValueError("Market or gender differs from the catalog record")
    required, _ = resolve_fit_profile(item.category, "regular")
    approved = manifest["sizes"]
    if not isinstance(approved, dict) or not approved:
        raise ValueError("No sizes to publish")
    source_id = key(source_url)
    if not session.execute(select(tables.sources.c.id).where(tables.sources.c.id == source_id)).scalar_one_or_none():
        session.execute(tables.sources.insert().values(id=source_id, url=source_url, dataset="reviewed"))
    for size, raw_specs in approved.items():
        if size not in item.available_sizes:
            raise ValueError(f"Size {size} is not listed for {item.id}")
        if not required.keys() <= raw_specs.keys():
            raise ValueError(f"Size {size} lacks required regions")
        size_id = key(catalog_id, size, manifest["size_system"])
        if not session.execute(select(tables.sizes.c.id).where(tables.sizes.c.id == size_id)).scalar_one_or_none():
            session.execute(tables.sizes.insert().values(
                id=size_id, catalog_products_id=catalog_id, data_sources_id=source_id,
            size=size, size_system=manifest["size_system"], payload={}))
        chart_id = key("verified", item.id, size)
        chart = dict(id=chart_id, brands_id=record["brands_id"], categories_id=record["categories_id"],
                     data_sources_id=source_id, product_sizes_id=size_id, scope="product",
                     measurement_kind="garment", size=size, size_system=manifest["size_system"],
                     market=manifest["market"], gender=manifest["gender"], verification="verified",
                     fit_ready=True, payload={k:v for k,v in manifest.items()
                                              if k not in {"sizes", "fabric_properties"}})
        # Validation and writes share the caller's transaction. Replace only this reviewed size.
        session.execute(tables.measurements.delete().where(tables.measurements.c.garment_charts_id == chart_id))
        session.execute(tables.charts.delete().where(tables.charts.c.id == chart_id))
        session.execute(tables.charts.insert().values(**chart))
        for dimension, raw in raw_specs.items():
            measurement = Measurement.model_validate(raw)
            normalized, _ = normalize_measurement(dimension, measurement, body=False)
            # Broad sanity limits catch unit/width mistakes without claiming calibration.
            lower, upper = (5, 100) if dimension == "shoulder" else (10, 300)
            if not lower <= normalized <= upper:
                raise ValueError(f"Size {size}: anomalous {dimension} measurement")
            from fit.engine_v2 import CONFIG
            if dimension in required and measurement.position not in CONFIG["position_profiles"][dimension]:
                raise ValueError(f"Size {size} has unsupported position for {dimension}")
            protocol = dict(dimension=dimension, kind=measurement.kind, position=measurement.position,
                            method=measurement.method,
                            flat_conversion_confirmed=measurement.flat_conversion_confirmed)
            protocol_id = key(protocol)
            if not session.execute(select(tables.protocols.c.id).where(
                    tables.protocols.c.id == protocol_id)).scalar_one_or_none():
                session.execute(tables.protocols.insert().values(id=protocol_id, **protocol))
            session.execute(tables.measurements.insert().values(
                id=key(chart_id, dimension), garment_charts_id=chart_id, measurement_protocols_id=protocol_id,
                raw_value=measurement.value, raw_unit=measurement.unit, normalized_cm=normalized,
                conversion_factor=normalized/measurement.value, payload=raw))
    session.execute(tables.catalog.update().where(tables.catalog.c.id == catalog_id).values(
        product_id=item.id, design_fit=manifest.get("design_fit")))
    if manifest.get("fabric_properties") is not None:
        measured = FabricProperties.model_validate(manifest["fabric_properties"])
        fabric_url = urlsplit(measured.source_reference or "")
        if not fabric_url.hostname or fabric_url.scheme != "https":
            raise ValueError("Fabric properties require a separate HTTPS source reference")
        fabric_source = key(measured.source_reference)
        if not session.execute(select(tables.sources.c.id).where(
                tables.sources.c.id == fabric_source)).scalar_one_or_none():
            session.execute(tables.sources.insert().values(
                id=fabric_source, url=measured.source_reference, dataset="reviewed_fabric"))
        fabric_id = key("demo_fabric" if measured.verification_status == "demo_synthetic" else "reviewed", catalog_id)
        obsolete_demo = key("reviewed", catalog_id)
        previous = session.execute(select(tables.fabric.c.payload).where(tables.fabric.c.id == obsolete_demo)).scalar_one_or_none()
        if previous and previous.get("verification_status") == "demo_synthetic":
            session.execute(tables.fabric.delete().where(tables.fabric.c.id == obsolete_demo))
        session.execute(tables.fabric.delete().where(tables.fabric.c.id == fabric_id))
        session.execute(tables.fabric.insert().values(
            id=fabric_id, catalog_products_id=catalog_id, data_sources_id=fabric_source,
            payload=measured.model_dump(mode="json")))
    return len(approved)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    from backend.core.config import Settings
    from backend.db.session import make_engine
    engine = make_engine(Settings().database_url)
    try:
        with Session(engine) as session:
            count = publish_chart(session, json.loads(args.manifest.read_text(encoding="utf-8")))
            if args.apply:
                session.commit()
            else:
                session.rollback()
        print(json.dumps({"approved_sizes": count, "dry_run": not args.apply}))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
