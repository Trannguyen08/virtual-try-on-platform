"""Relational catalog and measurement provenance for Fit v2."""
from sqlalchemy import (Boolean, CheckConstraint, Column, Float, ForeignKey, Integer, JSON,
                        String, Table, Text, UniqueConstraint)

from backend.db.models import Base


def reference(target, *, nullable=False):
    return Column(target.split(".")[0].removeprefix("fit_") + "_id", ForeignKey(target), nullable=nullable)


def name_table(name):
    return Table("fit_" + name, Base.metadata, Column("id", String(200), primary_key=True),
                 Column("name", String(200), nullable=False))


brands = name_table("brands")
categories = name_table("categories")
materials = name_table("materials")
sources = Table("fit_data_sources", Base.metadata, Column("id", String(200), primary_key=True),
                Column("url", Text, unique=True, nullable=False), Column("dataset", String(100), nullable=False))
catalog = Table(
    "fit_catalog_products", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_brands.id"), reference("fit_categories.id"), reference("fit_data_sources.id"),
    Column("product_id", ForeignKey("products.id"), unique=True),
    Column("market", String(32)), Column("gender", String(40)), Column("design_fit", String(40)),
    Column("payload", JSON, nullable=False),
)
sizes = Table(
    "fit_product_sizes", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_catalog_products.id"), reference("fit_data_sources.id"),
    Column("size", String(50), nullable=False), Column("size_system", String(40)),
    Column("payload", JSON, nullable=False), UniqueConstraint("catalog_products_id", "size", "size_system"),
)
charts = Table(
    "fit_garment_charts", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_brands.id"), reference("fit_categories.id"), reference("fit_data_sources.id"),
    reference("fit_product_sizes.id", nullable=True),
    Column("scope", String(40), nullable=False), Column("measurement_kind", String(40), nullable=False),
    Column("size", String(50), nullable=False), Column("size_system", String(40)),
    Column("market", String(32)), Column("gender", String(40)),
    Column("verification", String(60), nullable=False), Column("fit_ready", Boolean, nullable=False),
    Column("payload", JSON, nullable=False),
    CheckConstraint("NOT fit_ready OR (product_sizes_id IS NOT NULL AND verification = 'verified' "
                    "AND scope = 'product' AND measurement_kind = 'garment')", name="ck_fit_chart_gated"),
)
protocols = Table(
    "fit_measurement_protocols", Base.metadata, Column("id", String(200), primary_key=True),
    Column("dimension", String(40), nullable=False), Column("kind", String(40), nullable=False),
    Column("position", String(100)), Column("method", Text),
    Column("flat_conversion_confirmed", Boolean, nullable=False),
)
measurements = Table(
    "fit_garment_measurements", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_garment_charts.id"), reference("fit_measurement_protocols.id"),
    Column("raw_value", Float, nullable=False), Column("raw_unit", String(20), nullable=False),
    Column("normalized_cm", Float), Column("conversion_factor", Float),
    Column("raw_high", Float), Column("payload", JSON, nullable=False, default=dict, server_default="{}"),
    UniqueConstraint("garment_charts_id", "measurement_protocols_id"),
)
components = Table(
    "fit_product_materials", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_catalog_products.id"), reference("fit_materials.id"), reference("fit_data_sources.id"),
    Column("component", String(100)), Column("percentage", Float), Column("payload", JSON, nullable=False),
)
fabric = Table(
    "fit_fabric_properties", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_catalog_products.id"), reference("fit_data_sources.id"),
    Column("payload", JSON, nullable=False),
)
profiles = Table(
    "fit_profiles", Base.metadata, Column("id", String(200), primary_key=True),
    Column("payload", JSON, nullable=False),
)
observations = Table(
    "fit_observations", Base.metadata, Column("id", String(200), primary_key=True),
    reference("fit_product_sizes.id"), reference("fit_data_sources.id"),
    Column("assessment_id", ForeignKey("fit_assessments.assessment_id")),
    Column("wearer_code", String(100), nullable=False), Column("overall_label", String(20), nullable=False),
    Column("payload", JSON, nullable=False),
    CheckConstraint("overall_label IN ('Too Tight', 'Good', 'Too Loose')", name="ck_fit_observation_label"),
)
TABLES = (brands, categories, materials, sources, catalog, sizes, protocols,
          charts, measurements, components, fabric, profiles, observations)
