"""Validate and import a packaged Fashion Fit dataset. Defaults to dry run."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import urlsplit

from backend.db import fashion_fit as db


def key(*values):
    return hashlib.sha256(json.dumps(values, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def prepare(dataset, *, dataset_name="fashion_fit_consolidated"):
    rows = defaultdict(dict)
    rejected = []
    blocked = []

    def add(table, identity, **values):
        candidate = dict(id=identity, **values)
        existing = rows[table].get(identity)
        if existing is not None and existing != candidate:
            raise ValueError(f"conflicting duplicate in {table.name}: {identity}")
        rows[table][identity] = candidate
        return identity

    def named(table, name):
        if not isinstance(name, str) or not name.strip() or len(name) > 200:
            raise ValueError("invalid name")
        name = name.strip()
        return add(table, key(name.casefold()), name=name)

    def source(url):
        parts = urlsplit(url)
        if parts.scheme not in {"http", "https"} or not parts.hostname:
            raise ValueError("invalid source URL")
        return add(db.sources, key(url), url=url, dataset=dataset_name)

    def linked(row):
        return dict(brands_id=named(db.brands, row["brand"]),
                    categories_id=named(db.categories, row["category"]),
                    data_sources_id=source(row["source_url"]))

    def product(row):
        ident = row["product_id"]
        if not isinstance(ident, str) or not ident.strip() or len(ident) > 200:
            raise ValueError("invalid source product ID")
        add(db.catalog, ident, **linked(row), market=row.get("market"),
            gender=row.get("gender"), payload=row)

    def product_size(row):
        parent = row["product_id"]
        size = row["size_label"]
        if parent not in rows[db.catalog] or not isinstance(size, str) or not size.strip() or len(size)>50:
            raise ValueError("invalid product or size")
        system = row.get("size_system")
        add(db.sizes, key(parent, size, system), catalog_products_id=parent,
            size=size, size_system=system, data_sources_id=source(row["source_url"]), payload=row)

    def component(row):
        parent = row["product_id"]
        value = row.get("percentage")
        if parent not in rows[db.catalog] or (value is not None and not 0 <= value <= 100):
            raise ValueError("invalid product or fiber percentage")
        add(db.components, key(row), catalog_products_id=parent, component=row.get("component"),
            materials_id=named(db.materials, row["fiber"]), percentage=value,
            data_sources_id=source(row["source_url"]), payload=row)

    def number(value):
        if type(value) not in (float, int) or not math.isfinite(value) or value <= 0:
            raise ValueError("invalid measurement value")
        return value

    def chart(row, *, ranges=False):
        scope = row.get("scope", "category")
        size = row["size_label" if ranges else "size"]
        measurement_kind = row["measurement_kind"]
        raw_unit = row["unit"]
        if measurement_kind not in {"body", "garment", "garment_flat"} or raw_unit not in {"cm","in","mm","m","kg"}:
            raise ValueError("invalid measurement type or unit")
        identity = key(scope, row.get("chart_id"), row["brand"], row.get("market"), row["gender"],
                       row["category"], row.get("size_system"), size, measurement_kind,
                       row["source_url"] if ranges else None)
        if ranges:
            dim = row["measurement"]
            low, high = number(row["low"]), number(row["high"])
            if low > high:
                raise ValueError("inverted measurement range")
            dims = [(dim, low, high, low if raw_unit == "cm" else None, None)]
            payload = {k:v for k,v in row.items()
                       if k not in {"low","high","measurement","evidence","is_estimated","unit"}}
        else:
            if not row["measurements"] or set(row["raw"]) != set(row["measurements"]) or set(row["raw"]) != set(row["multipliers"]):
                raise ValueError("incomplete raw/normalized measurements")
            dims = []
            for dim, raw in row["raw"].items():
                normalized, factor = number(row["measurements"][dim]), number(row["multipliers"][dim])
                if abs(number(raw)*factor-normalized) > 0.011:
                    raise ValueError(f"conversion mismatch for {dim}")
                dims.append((dim, raw, None, normalized, factor))
            payload = row
        add(db.charts, identity, **linked(row), scope=scope, size=size, market=row.get("market"),
            gender=row.get("gender"), size_system=row.get("size_system"), measurement_kind=measurement_kind,
            verification=row.get("verification", "unverified"), fit_ready=False, payload=payload)
        for dim, raw, high, normalized, factor in dims:
            kind = "flat_width" if measurement_kind == "garment_flat" else "unconfirmed"
            protocol = add(db.protocols, key(dim, kind), dimension=dim, kind=kind,
                           flat_conversion_confirmed=False)
            add(db.measurements, key(identity, dim), garment_charts_id=identity,
                measurement_protocols_id=protocol, raw_value=raw, raw_high=high, raw_unit=raw_unit,
                normalized_cm=normalized, conversion_factor=factor, payload=row if ranges else {})
        if not ranges:
            blocked.append({"chart_id": row["chart_id"], "size": size,
                            "reason": row.get("verification", "unverified") + ": no approved SKU/protocol binding"})

    tasks = [
        ("brands", lambda r: named(db.brands, r["brand"])),
        ("categories", lambda r: named(db.categories, r["category"])),
        ("products", product), ("product_sizes", product_size), ("product_materials", component),
        ("garment_charts", chart), ("size_measurements", lambda r: chart(r, ranges=True)),
    ]
    for section, handler in tasks:
        for index, row in enumerate(dataset[section], 1):
            try:
                handler(row)
            except (ValueError, TypeError, KeyError) as exc:
                rejected.append({"section": section, "row": index, "reason": str(exc)})
    from fit.engine_v2 import CONFIG
    add(db.profiles, CONFIG["version"], payload=CONFIG)
    return rows, {"prepared": {table.name: len(items) for table, items in rows.items()},
                  "rejected": rejected, "blocked_for_fit": blocked}


def apply(engine, rows):
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert

    inserts = {"postgresql": pg_insert, "sqlite": sqlite_insert}
    inserted = Counter()
    with engine.begin() as connection:
        insert = inserts[connection.dialect.name]
        for table in db.TABLES:
            items = list(rows.get(table, {}).values())
            for start in range(0, len(items), 50):
                batch = items[start:start + 50]
                result = connection.execute(insert(table).values(batch).on_conflict_do_nothing(
                    index_elements=[table.c.id]).returning(table.c.id))
                inserted[table.name] += len(result.scalars().all())
    return dict(inserted)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=Path("data/fashion_fit/dataset.json"))
    parser.add_argument("--dataset-name", help="Provenance label for newly inserted source URLs")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    rows, report = prepare(json.loads(args.dataset.read_text(encoding="utf-8")),
                           dataset_name=args.dataset_name or args.dataset.parent.name or args.dataset.stem)
    if args.apply and not report["rejected"]:
        from backend.core.config import Settings
        from backend.db.session import make_engine
        engine = make_engine(Settings().database_url)
        try:
            report["inserted"] = apply(engine, rows)
        finally:
            engine.dispose()
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return int(bool(report["rejected"]))


if __name__ == "__main__":
    raise SystemExit(main())
