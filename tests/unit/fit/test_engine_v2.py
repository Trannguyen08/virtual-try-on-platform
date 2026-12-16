import json
import os
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from backend.core.config import Settings
from backend.db import fashion_fit as tables
from backend.db.import_fashion_fit import apply, prepare
from backend.db.models import ProductRecord
from backend.db.publish_fit_chart import publish_chart
from backend.db.session import make_engine
from backend.main import create_app
from fit.engine_v2 import evaluate_regions, recommend_sizes
from fit.measurement_contract import FabricProperties, Measurement, normalize_measurement
from tests.phase0_helpers import authenticate, grant

POS = dict(bust="full_bust", shoulder="across_shoulder", waist="natural_waist", hip="full_hip")


def dimensions(values, *, garment=False, positions=None):
    return {k: Measurement(value=v, position=(positions or {}).get(k, POS[k]), unit="cm",
                           kind="linear_length" if k == "shoulder" else "circumference",
                           method="manual_tape", provenance="garment_measured" if garment else "user_entered")
            for k, v in values.items()}


@pytest.mark.parametrize(("category", "body", "garment", "label"), [
    ("tshirt", dict(bust=90, shoulder=42, waist=76), dict(bust=96, shoulder=43, waist=82), "Good"),
    ("tshirt", dict(bust=90, shoulder=42, waist=76), dict(bust=96, shoulder=38, waist=82), "Too Tight"),
    ("pants", dict(waist=80, hip=96), dict(waist=84, hip=92), "Too Tight"),
    ("pants", dict(waist=80, hip=96), dict(waist=60, hip=80), "Too Tight"),
    ("pants", dict(waist=80, hip=96), dict(waist=100, hip=120), "Too Loose"),
    ("pants", dict(waist=80, hip=96), dict(waist=82, hip=104), "Good"),
])
def test_labels_tc_fit_v2_01(category, body, garment, label):
    result = evaluate_regions(dimensions(body), dimensions(garment, garment=True), category)
    assert result["fit_class"] == label
    assert 0 <= result["fit_score"] <= 100
    if all(r["label"] == "Good" for r in result["regions"].values()):
        assert result["fit_score"] == pytest.approx(100)
    assert result["material_adjustment"] == "not_applied"


def test_compatibility_tc_fit_v2_02():
    body = dimensions(dict(waist=80, hip=96))
    specs = dimensions(dict(waist=84, hip=100), garment=True,
                       positions=dict(waist="waistband_mid_rise"))
    result = evaluate_regions(body, specs, "pants")
    assert result["status"] == "insufficient_data" and result["fit_score"] is None
    assert result["missing_data"] == ["waist"]
    result = evaluate_regions(body, {}, "pants")
    assert result["missing_data"] == ["waist", "hip"]
    with pytest.raises(ValueError):
        evaluate_regions(body, specs, "dress")
    with pytest.raises(ValidationError):
        Measurement(value=float("inf"), **specs["waist"].model_dump(exclude={"value"}))
    flat = specs["hip"].model_copy(update=dict(value=20.0, unit="in", kind="flat_width"))
    with pytest.raises(ValueError, match="unconfirmed"):
        normalize_measurement("hip", flat, body=False)
    assert normalize_measurement("hip", flat.model_copy(update={"flat_conversion_confirmed": True}),
                                 body=False)[0] == pytest.approx(101.6)
    bad = specs["hip"].model_copy(update={"provenance": "user_entered", "kind": "linear_length"})
    with pytest.raises(ValueError, match="circumference"):
        normalize_measurement("hip", bad, body=True)


def test_body_builder_targets_tc_fit_v2_05():
    body = {key: value.model_copy(update={
        "provenance": "body_builder_target", "method": "body_builder_target_estimate",
    }) for key, value in dimensions(dict(bust=90, shoulder=42, waist=76)).items()}
    garment = dimensions(dict(bust=96, shoulder=43, waist=82), garment=True)
    result = evaluate_regions(body, garment, "tshirt")
    assert result["status"] == "success"
    assert result["data_quality"]["body_measurement_provenance"] == {
        key: "body_builder_target" for key in body
    }


def test_fit_hybrid_uses_mid_rise_and_extra_features_tc_fit_v2_08():
    from body.fit_measurements import body_measurements_for_chart
    from fit.demo_data import complete_demo_chart, demo_fabric
    from fit.hybrid import apply_hybrid, features

    parameters = dict(height_cm=170, weight_kg=65,
                      measurements_cm=dict(waist_cm=76, hip_cm=98, inseam_cm=78))
    raw = {key: measurement.model_dump() for key, measurement in dimensions(
        dict(waist=89, hip=104), garment=True, positions=dict(waist='waistband_mid_rise')).items()}
    chart = {key: Measurement.model_validate(value) for key, value in complete_demo_chart('pants', raw).items()}
    body = body_measurements_for_chart(parameters, chart)
    assert body['waist'].position == 'waistband_mid_rise'
    assert body['waist'].value == pytest.approx(84.8)
    assert body['waist'].provenance == 'body_builder_estimated'
    result = evaluate_regions(body, chart, 'pants')
    row = features(body, chart, parameters, 'pants', 'Kotn', '28', 'regular', None)
    predicted = apply_hybrid(result, row)
    assert predicted['ml']['status'] == 'applied'
    assert 'inseam' in predicted['regions']
    assert 'body_sleeve_length' not in row

    changed = dict(chart, inseam=chart['inseam'].model_copy(update={'value': 93.0}))
    updated = features(body, changed, dict(parameters, weight_kg=77), 'pants', 'Kotn', '28', 'regular',
                       FabricProperties.model_validate(demo_fabric('stretch')))
    comparison = apply_hybrid(evaluate_regions(body, changed, 'pants'), updated)
    assert comparison['ml']['fit_score'] != predicted['ml']['fit_score']
    assert comparison['regions']['inseam']['label'] == 'Too Long'
    short = dict(updated, delta_inseam=-10)
    assert apply_hybrid(evaluate_regions(body, chart, 'pants'), short)['regions']['inseam']['label'] == 'Too Short'
    assert updated['bmi'] > row['bmi']


def test_recommend_and_material_tc_fit_v2_03():
    body = dimensions(dict(waist=80, hip=96))
    def evaluate(waist, hip, material=None):
        return evaluate_regions(body, dimensions(dict(waist=waist, hip=hip), garment=True),
                                "pants", material=material)
    ranked = recommend_sizes({"small": evaluate(80, 94), "right": evaluate(84, 101),
                              "large": evaluate(90, 110)})
    assert ranked["recommended_size"] == "right"
    assert "Good" in ranked["recommendation_reason"]
    assert ranked["alternative_sizes"] == []
    assert ranked["ranked_sizes"][0] == "right"
    assert ranked["closest_available_size"] is None
    no_good = recommend_sizes({"large": evaluate(90, 110)})
    assert no_good["status"] == "no_suitable_size"
    assert no_good["closest_available_size"] == "large"
    assert no_good["closest_size_reasons"]
    assert recommend_sizes({"small": evaluate(80, 94)})["status"] == "no_suitable_size"
    with pytest.raises(ValidationError):
        FabricProperties(stretch_horizontal=10)
    assert evaluate(81, 101, FabricProperties(stretch_horizontal=.2))["fit_class"] == "Too Tight"
    props = FabricProperties(stretch_horizontal=.2, elastic_recovery=.9, measurement_load_n=8,
                             measurement_method="tensile", source_reference="test fixture",
                             verification_status="verified", fabric_zone="main")
    assert evaluate(81, 101, props)["fit_class"] == "Good"
    assert evaluate(81, 101, props)["material_adjustment"] == "applied"


@pytest.fixture(params=["sqlite", "postgresql"])
def migrated_database(request, tmp_path):
    schema = None
    if request.param == "postgresql":
        if os.getenv("TEST_FIT_POSTGRES") != "1":
            pytest.skip("Opt in to isolated PostgreSQL schema with TEST_FIT_POSTGRES=1")
        schema = "fit_v2_test_" + uuid4().hex
        admin = make_engine(Settings().database_url)
        with admin.begin() as conn:
            conn.execute(CreateSchema(schema))
        url = admin.url.update_query_dict({"options": f"-csearch_path={schema}"})
    else:
        url = f"sqlite:///{(tmp_path / 'fit-v2.sqlite3').as_posix()}"
    engine = make_engine(url.render_as_string(hide_password=False) if schema else url)
    try:
        with engine.begin() as conn:
            config = Config("alembic.ini")
            config.attributes["connection"] = conn
            command.upgrade(config, "20261204_0003")
            conn.execute(ProductRecord.__table__.insert().values(
                id="tc-fit-demo", name="Test record", brand="Coolmate", category="t_shirt",
                available_sizes=["S","M"], size_chart={"S":{"bust":96}}, image_url=""))
            command.upgrade(config, "head")
            assert "fit_garment_charts" in inspect(conn).get_table_names()
        yield engine, url, tmp_path
    finally:
        engine.dispose()
        if schema is not None:
            with admin.begin() as conn:
                conn.execute(DropSchema(schema, cascade=True))
            admin.dispose()


def test_import_and_api_tc_fit_v2_04(migrated_database):
    engine, url, tmp_path = migrated_database
    dataset = json.loads(Path("data/fashion_fit/dataset.json").read_text(encoding="utf-8"))
    rows, report = prepare(dataset)
    assert not report["rejected"]
    assert len(report["blocked_for_fit"]) == len(dataset["garment_charts"])
    assert apply(engine, rows)["fit_catalog_products"] == len(dataset["products"])
    assert not any(apply(engine, rows).values())
    assert all(not row["fit_ready"] for row in rows[tables.charts].values())
    app = create_app(Settings(database_url=engine.url.render_as_string(hide_password=False),
                              managed_asset_dir=tmp_path, enable_mock_tryon=False))
    storage = app.state.storage
    body_id = "a" * 32
    body_path = tmp_path / "bodies" / (body_id + ".glb")
    body_path.parent.mkdir()
    body_path.write_bytes(b"fixture asset")
    storage.register_mpfb_body(body_id, body_path, metadata={"parameters":{"measurements_cm":{"waist_cm":76}}})
    body = {k:v.model_dump() for k,v in dimensions(dict(bust=90, shoulder=42, waist=76)).items()}
    payload = dict(body_id=body_id, size="M", product_id="tc-fit-demo", body_measurements=body)
    specs = {k:v.model_dump() for k,v in dimensions(dict(bust=96, shoulder=43, waist=82), garment=True).items()}
    client = TestClient(app)
    assert client.post("/api/tryon/fit", json={"body_id":"x","garment_id":"demo-tshirt","size":"M"}).status_code == 401
    authenticate(client)
    grant(client, "body", body_id)
    assert client.post("/api/tryon/fit", json={"body_id":body_id,"garment_id":"demo-tshirt","size":"M"}).status_code == 403
    assert client.post("/api/fit/v2/evaluate", json=payload).json()["data"]["status"] == "insufficient_data"
    assert client.post("/api/ai/v2/evaluate-fit", json=dict(
        category="tshirt", body_measurements=body, garment_measurements=specs)).json()["fit_class"] == "Good"
    external = client.post("/api/fit/v2/external", json=dict(
        body_id=body_id, category="tshirt", size="M", body_measurements=body,
        size_chart={"M":{k:dict(v, provenance="user_entered") for k,v in specs.items()}}))
    assert external.json()["data"]["recommendation"]["recommended_size"] == "M"
    manifest = dict(product_id="tc-fit-demo", catalog_id="demo-TSZ709", source_sku="synthetic",
                    source_url="https://example.invalid/fixture", reviewed_by="test",
                    verification_evidence="synthetic test", market="VN", gender="men",
                    size_system="alpha", sizes={"M":specs})
    with Session(engine) as session, pytest.raises(ValueError, match="category differs"):
        publish_chart(session, dict(manifest, category="shirt"))
    with Session(engine) as session, session.begin():
        # Synthetic promotion exercises the workflow. It is not a source verification.
        publish_chart(session, dict(manifest, category="tshirt"))
    response = client.post("/api/tryon/fit/v2", json=payload)
    assert response.status_code == 200
    fit = response.json()["data"]
    print("TC-FIT-V2-04", json.dumps({"request": payload, "response": fit}))
    assert fit["fit_class"] == "Good" and fit["recommendation"]["recommended_size"] == "M"
    assert fit["chart"]["verified"] is True
    assert fit["data_quality"]["measurement_coverage"] == 1
    target_body = {key: dict(value, provenance="body_builder_target",
                             method="body_builder_target_estimate")
                   for key, value in body.items()}
    target_fit = client.post("/api/fit/v2/evaluate", json=dict(
        payload, body_measurements=target_body))
    assert target_fit.status_code == 200
    assert target_fit.json()["data"]["data_quality"]["body_measurement_provenance"] == {
        key: "body_builder_target" for key in target_body
    }
    assessment = client.get("/api/fit/assessments/" + fit["assessment_id"]).json()["data"]
    assert assessment["algorithm_version"] == "measurement_rules_v2.1"
    assert assessment["inputs"]["garment_chart"]["M"]["bust"]["provenance"] == "garment_measured"
    assert client.post("/api/fit/v2/evaluate", json=dict(payload, size="L")).json()["data"]["status"] == "insufficient_data"
    with Session(engine) as session:
        assert session.scalar(select(ProductRecord).where(
            ProductRecord.id == "tc-fit-demo")).size_chart == {"S":{"bust":96}}
    app.state.sessions.kw["bind"].dispose()
