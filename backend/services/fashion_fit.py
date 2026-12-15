"""Resolve only explicitly bound and verified product measurements."""
from math import isfinite

from sqlalchemy import select

from backend.db import fashion_fit as db
from backend.db.models import ProductRecord
from fit.demo_data import complete_demo_chart, demo_fabric
from fit.engine_v2 import ALIASES, resolve_fit_profile
from fit.measurement_contract import FabricProperties, Measurement


_LEGACY_DIMENSIONS = {
    "bust": "bust", "chest": "bust", "chest_cm": "bust", "bust_cm": "bust",
    "shoulder": "shoulder", "shoulder_width": "shoulder", "shoulder_width_cm": "shoulder",
    "waist": "waist", "waist_cm": "waist", "hip": "hip", "hip_cm": "hip",
    "thigh": "thigh", "thigh_cm": "thigh", "inseam": "inseam", "inseam_cm": "inseam",
    "outseam": "outseam", "leg_length": "outseam",
    "garment_length": "garment_length", "length_cm": "garment_length",
}


def _legacy_demo_charts(product):
    """Adapt untyped legacy size_chart values for demo Fit without claiming verification."""
    category = ALIASES.get(product.category, product.category)
    required = resolve_fit_profile(category, "regular")[0]
    charts, sources = {}, {}
    for size, raw_specs in (product.size_chart or {}).items():
        if not isinstance(raw_specs, dict):
            continue
        specs = {}
        for raw_dimension, raw_value in raw_specs.items():
            raw_key = str(raw_dimension).casefold()
            dimension = ("outseam" if category == "pants" else "garment_length") if raw_key == "length" else _LEGACY_DIMENSIONS.get(raw_key)
            if dimension is None or isinstance(raw_value, bool):
                continue
            if isinstance(raw_value, dict):
                value = raw_value.get("value")
            else:
                value = raw_value
            if not isinstance(value, (int, float)) or not isfinite(value) or value <= 0:
                continue
            position = {
                "bust": "full_bust", "shoulder": "across_shoulder", "waist":
                "waistband_mid_rise" if category == "pants" else "natural_waist",
                "hip": "full_hip", "thigh": "full_thigh", "inseam": "crotch_to_ankle",
                "outseam": "waist_to_ankle", "garment_length": "shoulder_to_hem",
            }[dimension]
            kind = "linear_length" if dimension in {"shoulder", "inseam", "outseam", "garment_length"} else "circumference"
            specs[dimension] = Measurement(value=float(value), unit="cm", kind=kind,
                position=position, method="legacy_product_size_chart_demo_adapter",
                provenance="demo_synthetic")

        # Old chart records do not identify construction landmarks. Complete only the
        # explicitly demo-only adapter, and keep every generated value labeled synthetic.
        if category == "pants":
            if "waist" not in specs and "hip" in specs:
                value = max(40.0, specs["hip"].value - 24.0)
                specs["waist"] = Measurement(value=value, unit="cm", kind="circumference",
                    position="waistband_mid_rise", method="legacy_demo_estimate_v1", provenance="demo_synthetic")
            if "hip" not in specs and "waist" in specs:
                specs["hip"] = Measurement(value=specs["waist"].value + 24.0, unit="cm", kind="circumference",
                    position="full_hip", method="legacy_demo_estimate_v1", provenance="demo_synthetic")
        else:
            if "bust" not in specs and "waist" in specs:
                specs["bust"] = Measurement(value=specs["waist"].value + 8.0, unit="cm", kind="circumference",
                    position="full_bust", method="legacy_demo_estimate_v1", provenance="demo_synthetic")
            if "waist" not in specs and "bust" in specs:
                specs["waist"] = Measurement(value=specs["bust"].value * 0.92, unit="cm", kind="circumference",
                    position="natural_waist", method="legacy_demo_estimate_v1", provenance="demo_synthetic")
            if "shoulder" not in specs and "bust" in specs:
                specs["shoulder"] = Measurement(value=specs["bust"].value * 0.44, unit="cm", kind="linear_length",
                    position="across_shoulder", method="legacy_demo_estimate_v1", provenance="demo_synthetic")
        if not required.keys() <= specs.keys():
            continue
        try:
            completed_values = complete_demo_chart(category, specs)
        except (KeyError, ValueError):
            completed_values = specs
        completed = {
            dimension: value if isinstance(value, Measurement) else Measurement.model_validate(value)
            for dimension, value in completed_values.items()
        }
        charts[size] = completed
        sources[size] = {"chart_id": f"legacy-demo:{product.id}:{size}", "url": None,
                         "verified": False, "source": "demo_synthetic", "size": size}
    return charts, sources


def resolve_product(session, product_id):
    product = session.get(ProductRecord, product_id)
    if product is None:
        return {}, {}, None, None

    if product.id.startswith('studio-'):
        from garment.mpfb.collection_geometry import collection_product
        definition = collection_product(product.id)
        if definition and definition.get('acceptance_status') == 'published_demo':
            positions = {'bust':'full_bust','shoulder':'across_shoulder',
                'waist':'waistband_mid_rise' if product.category=='pants' else 'natural_waist',
                'hip':'full_hip','thigh':'full_thigh','knee':'knee','hem':'leg_opening' if product.category=='pants' else 'garment_hem',
                'inseam':'crotch_to_ankle','outseam':'waist_to_ankle','front_rise':'front_rise','back_rise':'back_rise',
                'bicep':'full_upper_arm','sleeve_length':'shoulder_to_cuff','garment_length':'shoulder_to_hem'}
            circumferences = {'bust','waist','hip','thigh','knee','bicep','hem'}
            measurement_meta = definition.get('measurement_metadata', {})
            protocol = measurement_meta.get('protocol')
            measured_fields = measurement_meta.get('measured_fields_by_size', {})
            charts = {size:{dimension:Measurement(value=float(value), unit='cm',
                kind='circumference' if dimension in circumferences else 'linear_length',
                position=positions[dimension], method=(
                    protocol if protocol and dimension in measured_fields.get(size, ())
                    else 'authored_synthetic_collection_measurement'),
                provenance='demo_synthetic') for dimension,value in specs.items() if dimension in positions}
                for size,specs in product.size_chart.items()}
            sources = {size:dict(chart_id=f'{product.id}:{size}', source='demo_synthetic',
                                verified=False, url=None, size=size) for size in charts}
            return charts, sources, FabricProperties.model_validate(definition['fabric_profile']), definition['fit_style']

    record = session.execute(select(db.catalog).where(db.catalog.c.product_id == product_id)).mappings().one_or_none()
    if record is None:
        # Legacy catalog products may have a usable products.size_chart but no
        # Fashion Fit catalog binding. Keep these demo charts available instead
        # of returning "no compatible chart" before the legacy adapter can run.
        charts, sources = _legacy_demo_charts(product)
        # A legacy material description has no measured fabric properties, so
        # do not infer stretch or fabricate an adjustment at runtime.
        return charts, sources, None, None
    joined = (db.sizes.join(db.charts, db.charts.c.product_sizes_id == db.sizes.c.id)
              .join(db.sources, db.charts.c.data_sources_id == db.sources.c.id)
              .join(db.measurements, db.measurements.c.garment_charts_id == db.charts.c.id)
              .join(db.protocols, db.protocols.c.id == db.measurements.c.measurement_protocols_id))
    rows = session.execute(select(
        db.sizes.c.size, db.charts.c.id.label("chart_id"), db.sources.c.url,
        db.charts.c.payload.label("chart_payload"),
        db.protocols.c.dimension, db.protocols.c.kind, db.protocols.c.position, db.protocols.c.method,
        db.protocols.c.flat_conversion_confirmed, db.measurements.c.raw_value, db.measurements.c.raw_unit,
        db.measurements.c.payload.label("measurement_payload"),
    ).select_from(joined).where(
        db.sizes.c.catalog_products_id == record["id"], db.charts.c.fit_ready.is_(True),
        db.charts.c.verification == "verified", db.charts.c.scope == "product",
        db.charts.c.measurement_kind == "garment", db.charts.c.size == db.sizes.c.size,
    )).mappings()
    charts, sources, ambiguous = {}, {}, set()
    for row in rows:
        size = row["size"]
        if size in sources and sources[size]["chart_id"] != row["chart_id"]:
            ambiguous.add(size)
            continue
        demo = (row["chart_payload"].get("data_origin") == "demo_synthetic"
                or size in row["chart_payload"].get("synthetic_sizes", []))
        sources[size] = {"chart_id": row["chart_id"], "url": row["url"], "verified": not demo,
                         "source": "demo_synthetic" if demo else "verified_product", "size": size}
        charts.setdefault(size, {})[row["dimension"]] = Measurement(
            value=row["raw_value"], unit=row["raw_unit"], kind=row["kind"],
            position=row["position"], method=row["method"],
            provenance=row["measurement_payload"].get("provenance", "retailer_published"),
            flat_conversion_confirmed=row["flat_conversion_confirmed"],
        )
    for size in ambiguous:
        del charts[size], sources[size]
    legacy_charts, legacy_sources = _legacy_demo_charts(product)
    for size, specs in legacy_charts.items():
        if size not in charts:
            charts[size] = specs
            sources[size] = legacy_sources[size]
    fabric_rows = session.execute(select(db.fabric.c.payload, db.sources.c.url).select_from(
        db.fabric.join(db.sources, db.fabric.c.data_sources_id == db.sources.c.id)
    ).where(db.fabric.c.catalog_products_id == record["id"])).all()
    verified = [FabricProperties.model_validate(dict(payload, source_reference=url))
                for payload, url in fabric_rows if payload.get("verification_status") == "verified"]
    demo = [FabricProperties.model_validate(dict(payload, source_reference=url))
            for payload, url in fabric_rows if payload.get("verification_status") == "demo_synthetic"]
    fabrics = verified or demo
    if len(fabrics) == 1:
        fabric = fabrics[0]
    elif product is not None and charts:
        category = ALIASES.get(product.category, product.category)
        group = {"pants": "denim", "tshirt": "knit", "shirt": "woven",
                 "jacket": "jacket", "dress": "woven"}.get(category)
        fabric = FabricProperties.model_validate(demo_fabric(group)) if group else None
    else:
        fabric = None
    return charts, sources, fabric, record["design_fit"]
