import pytest
import trimesh
from fastapi import FastAPI
from fastapi.testclient import TestClient
from ai.api.router import router
from fit.product_fit import evaluate_measurements
from fit.scene_fit import evaluate_scene

BODY = {"chest_cm": 90, "waist_cm": 76, "hip_cm": 95, "shoulder_width_cm": 42}


def test_real_dimensions_tc_fit_product_01():
    """TC-FIT-PRODUCT-01. Changing product dimensions changes the backend score."""
    scores = [evaluate_measurements(BODY, {"bust": bust, "waist": 86, "shoulder": 44}, "t_shirt")["fit_score"]
              for bust in (80, 100, 130)]
    assert scores[1] > scores[0]
    assert scores[1] > scores[2]


def test_missing_dimensions_tc_fit_product_02():
    """TC-FIT-PRODUCT-02. Missing dimensions fail explicitly without fixture values."""
    with pytest.raises(ValueError, match="Missing"):
        evaluate_measurements(BODY, {"bust": 100}, "tshirt")


def test_single_route_tc_fit_product_03():
    """TC-FIT-PRODUCT-03. One evaluate-fit route handles incomplete requests with 422."""
    app = FastAPI()
    app.include_router(router)
    assert len([r for r in router.routes if getattr(r, "path", None) == "/ai/evaluate-fit"]) == 1
    response = TestClient(app).post("/ai/evaluate-fit", json={
        "body_measurements": BODY, "garment_specs": {"bust": 100},
    })
    assert response.status_code == 422


def test_world_space_heatmap_tc_fit_product_04(tmp_path):
    """TC-FIT-PRODUCT-04. Exported mesh identity and transforms retain vertex correspondence."""
    body = trimesh.creation.icosphere(subdivisions=1, radius=0.85)
    garment = trimesh.creation.icosphere(subdivisions=1, radius=0.87)
    body_path = tmp_path / "body.glb"
    scene_path = tmp_path / "scene.glb"
    body.export(body_path)
    scene = trimesh.Scene()
    scene.add_geometry(garment, node_name="VTO_GARMENT_test")
    scene.export(scene_path)
    result = evaluate_scene(body_path, scene_path, "test", "M")
    assert result["heatmap"]["vertex_count"] == len(garment.vertices)
    assert result["heatmap"]["primitives"][0]["offset"] == 0
    assert result["metrics"]["avg_distance_m"] == pytest.approx(0.02, abs=0.003)
    scene = trimesh.Scene(garment)
    scene.export(scene_path)
    with pytest.raises(ValueError, match="identity"):
        evaluate_scene(body_path, scene_path, "test", "M")


def test_database_product_tc_fit_product_05(tmp_path):
    """TC-FIT-PRODUCT-05. Main API reads persisted measurements and rejects unavailable sizes."""
    from backend.api.fit import router as product_router
    from backend.core.config import Settings
    from backend.db.models import Base
    from backend.db.session import make_engine, make_session_factory
    from backend.db.repository import BodyRepository, AssetRepository
    from backend.db.seed_products import seed_products
    from backend.services.storage import StorageService
    from backend.core.errors import register_error_handlers
    settings = Settings(database_url="sqlite:///" + (tmp_path / "fit.db").as_posix(),
                        managed_asset_dir=tmp_path / "assets")
    engine = make_engine(settings.database_url)
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)
    storage = StorageService(settings, BodyRepository(sessions), AssetRepository(sessions))
    body_id = "a" * 32
    path = settings.managed_asset_dir / "bodies" / (body_id + ".glb")
    path.parent.mkdir(parents=True)
    trimesh.creation.icosphere(radius=0.85).export(path)
    storage.register_mpfb_body(body_id, path, metadata={"parameters": {"measurements_cm": BODY}})
    with sessions() as db:
        seed_products(db)
    app = FastAPI()
    app.state.storage = storage
    app.state.sessions = sessions
    app.include_router(product_router)
    register_error_handlers(app)
    client = TestClient(app)
    payload = {"body_id": body_id, "product_id": "coolmate-compact-tee", "size": "M"}
    response = client.post("/fit/evaluate", json=payload)
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["body_measurements"]["bust"] == pytest.approx(90)
    assert data["garment_specs"]["bust"] == pytest.approx(98)
    assert data["method"] == "product_measurements"
    saved = client.get("/fit/assessments/" + data["assessment_id"])
    assert saved.status_code == 200
    assert saved.json()["data"]["inputs"]["size_chart"]["M"]["bust"] == pytest.approx(98)
    assert saved.json()["data"]["result"]["fit_score"] == pytest.approx(data["fit_score"])
    payload["size"] = "unavailable"
    assert client.post("/fit/evaluate", json=payload).status_code == 422
    assessment_id = data["assessment_id"]
    second_app = FastAPI()
    second_app.state.sessions = sessions
    second_app.include_router(product_router)
    restarted = TestClient(second_app).get("/fit/assessments/" + assessment_id)
    assert restarted.status_code == 200
    assert restarted.json()["data"]["result"]["fit_score"] == pytest.approx(data["fit_score"])
    engine.dispose()


def test_fit_examples_tc_fit_product_06():
    """TC-FIT-PRODUCT-06. Synthetic examples cover tight, good and loose for tops and pants."""
    import json
    from pathlib import Path
    cases = json.loads((Path(__file__).parents[2] / "fixtures" / "fit_measurement_cases.json").read_text(encoding="utf8"))
    for case in cases["cases"]:
        result = evaluate_measurements(case["body"], case["garment"], case["category"])
        assert result["fit_class"] == case["expected"], case["id"]


def test_external_chart_priority_tc_fit_product_07():
    """TC-FIT-PRODUCT-07. Customer chart wins and category charts retain their provenance."""
    from fit.size_chart_source import resolve_external_chart
    chart = {"M": {"bust": 98, "waist": 90, "shoulder": 44}}
    specs, provenance = resolve_external_chart("tshirt", "M", chart)
    assert specs["bust"] == pytest.approx(98)
    assert provenance["source"] == "customer"
    specs, provenance = resolve_external_chart("tshirt", "M")
    assert specs["chest_cm"] == pytest.approx(100)
    assert provenance["source"] == "category_default"
    assert len(provenance["version"]) == 64
    with pytest.raises(ValueError, match="trống"):
        resolve_external_chart("tshirt", "M", {})
    with pytest.raises(ValueError, match="size"):
        resolve_external_chart("tshirt", "XXL")
    with pytest.raises(ValueError, match="loại trang phục"):
        resolve_external_chart("dress", "M")


def test_external_api_tc_fit_product_08(tmp_path):
    """TC-FIT-PRODUCT-08. External product can use customer or category chart, with missing data rejected."""
    from backend.api.fit import router as fit_router
    from backend.core.config import Settings
    from backend.core.errors import register_error_handlers
    from backend.db.models import Base
    from backend.db.repository import BodyRepository, AssetRepository
    from backend.db.session import make_engine, make_session_factory
    from backend.services.storage import StorageService
    settings = Settings(database_url="sqlite:///" + (tmp_path / "external.db").as_posix(),
                        managed_asset_dir=tmp_path / "assets")
    engine = make_engine(settings.database_url)
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)
    storage = StorageService(settings, BodyRepository(sessions), AssetRepository(sessions))
    body_id = "b" * 32
    path = settings.managed_asset_dir / "bodies" / (body_id + ".glb")
    path.parent.mkdir(parents=True)
    trimesh.creation.icosphere(radius=0.85).export(path)
    storage.register_mpfb_body(body_id, path, metadata={"parameters": {"measurements_cm": BODY}})
    app = FastAPI()
    app.state.storage = storage
    app.state.sessions = sessions
    app.include_router(fit_router)
    register_error_handlers(app)
    client = TestClient(app)
    payload = {"body_id": body_id, "category": "tshirt", "size": "M"}
    result = client.post("/fit/external", json=payload)
    assert result.status_code == 200
    assert result.json()["data"]["chart"]["source"] == "category_default"
    payload["size_chart"] = {"M": {"bust": 98, "waist": 90, "shoulder": 44}}
    result = client.post("/fit/external", json=payload)
    assert result.status_code == 200
    assert result.json()["data"]["chart"]["source"] == "customer"
    stored = client.get("/fit/assessments/" + result.json()["data"]["assessment_id"])
    assert stored.json()["data"]["inputs"]["size_chart"]["M"]["bust"] == pytest.approx(98)
    with sessions() as db:
        from backend.db.seed_products import seed_products
        seed_products(db)
    payload.pop("size_chart")
    payload["chart_product_id"] = "coolmate-compact-tee"
    result = client.post("/fit/external", json=payload)
    assert result.status_code == 200
    assert result.json()["data"]["chart"]["source"] == "product_reference"
    stored = client.get("/fit/assessments/" + result.json()["data"]["assessment_id"])
    assert stored.json()["data"]["inputs"]["size_chart"]["M"]["bust"] == pytest.approx(98)
    payload["category"] = "pants"
    assert client.post("/fit/external", json=payload).status_code == 422
    payload["category"] = "tshirt"
    payload["chart_product_id"] = None
    payload["size_chart"] = {"M": {"bust": 98}}
    assert client.post("/fit/external", json=payload).status_code == 422
    engine.dispose()


def test_real_observation_metrics_tc_fit_product_09():
    """TC-FIT-PRODUCT-09. Report independent observations with explicit tight errors."""
    import pandas as pd
    from ai.evaluation.evaluate_real_fit import evaluate
    rows = [
        {"person_id": "p1", "product_id": "g1", "brand": "b", "category": "tshirt",
         "size": "M", "preference": "regular", "stretch_factor": 1.0,
         "body_bust": 90, "body_waist": 76, "body_shoulder": 42,
         "garment_bust": 96, "garment_waist": 86, "garment_shoulder": 44, "label": "Too Tight"},
        {"person_id": "p2", "product_id": "g2", "brand": "b", "category": "tshirt",
         "size": "M", "preference": "regular", "stretch_factor": 1.0,
         "body_bust": 90, "body_waist": 76, "body_shoulder": 42,
         "garment_bust": 96, "garment_waist": 86, "garment_shoulder": 44, "label": "Good"},
    ]
    report = evaluate(pd.DataFrame(rows))
    assert report["sample_count"] == 2
    assert report["missed_tight_count"] == 1
    assert report["accuracy"] == pytest.approx(0.5)
    assert report["confusion_matrix"][0][1] == 1
    with pytest.raises(ValueError, match="Invalid label"):
        evaluate(pd.DataFrame([{**rows[0], "label": "unknown"}]))


def test_random_forest_comparison_tc_fit_product_10():
    """TC-FIT-PRODUCT-10. RF comparison requires measured features and reports independent labels."""
    import pandas as pd
    from sklearn.dummy import DummyClassifier
    from ai.dataset.preprocessing.feature_engineer import ALL_FEATURE_COLS, extract_fit_features
    from ai.evaluation.evaluate_real_fit import evaluate
    rows = [
        {"person_id": "p1", "product_id": "g1", "brand": "b", "category": "tshirt",
         "size": "M", "preference": "regular", "stretch_factor": 1.0,
         "body_bust": 90, "body_height": 170, "body_hips": 95, "body_waist": 76,
         "body_shoulder": 42, "garment_bust": 96, "garment_waist": 86,
         "garment_shoulder": 44, "garment_length": 70, "label": "Good"},
    ]
    frame = pd.DataFrame(rows)
    features = extract_fit_features(frame.copy())[ALL_FEATURE_COLS]
    classifier = DummyClassifier(strategy="constant", constant="Good").fit(features, ["Good"])
    bundle = {"feature_cols": ALL_FEATURE_COLS, "classifier": classifier}
    report = evaluate(frame, bundle)
    assert report["random_forest"]["accuracy"] == pytest.approx(1.0)
    with pytest.raises(ValueError, match="complete columns"):
        evaluate(frame.drop(columns=["garment_length"]), bundle)


def test_product_seed_does_not_overwrite_tc_fit_product_11(tmp_path):
    """TC-FIT-PRODUCT-11. Startup seed preserves edited product measurements."""
    from backend.db.models import Base, ProductRecord
    from backend.db.session import make_engine, make_session_factory
    from backend.db.seed_products import seed_products
    engine = make_engine("sqlite:///" + (tmp_path / "products.db").as_posix())
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)
    with sessions() as db:
        seed_products(db)
        product = db.get(ProductRecord, "coolmate-compact-tee")
        product.size_chart = {"M": {"bust": 101, "waist": 92, "shoulder": 44}}
        product.stretch_factor = 1.1
        db.commit()
        seed_products(db, update_existing=False)
        db.refresh(product)
        assert product.size_chart["M"]["bust"] == pytest.approx(101)
        assert product.stretch_factor == pytest.approx(1.1)
    engine.dispose()
