from types import SimpleNamespace

import pytest

from backend.services.fashion_fit import _legacy_demo_charts, resolve_product
from body.fit_measurements import body_measurements_for_chart, extend_body_parameters
from fit.engine_v2 import evaluate_regions


def test_legacy_pants_size_chart_is_adapted_with_mid_rise_waist_tc_fit_legacy_01():
    """
    Test Case ID: TC-FIT-LEG-01
    Target: Adapt an old pants products.size_chart row for demo Fit.
    Expected: Waist is explicitly mid-rise, hip is full-hip, and both are labeled synthetic.
    """
    product = SimpleNamespace(
        id="legacy-pants",
        category="pants",
        size_chart={"28": {"waist": 76, "hip": 98, "inseam": 74, "length": 100}},
    )

    charts, sources = _legacy_demo_charts(product)
    body = extend_body_parameters({"height_cm": 170, "weight_kg": 65,
                                   "measurements_cm": {"waist_cm": 76, "hip_cm": 95}})
    body_chart = body_measurements_for_chart(body, charts["28"])
    result = evaluate_regions(body_chart, charts["28"], "pants")

    assert charts["28"]["waist"].position == "waistband_mid_rise"
    assert charts["28"]["waist"].provenance == "demo_synthetic"
    assert body_chart["waist"].position == "waistband_mid_rise"
    assert body_chart["waist"].value == pytest.approx(83.6)
    assert result["status"] == "success"
    assert result["missing_data"] == []
    assert sources["28"]["source"] == "demo_synthetic"
    assert sources["28"]["verified"] is False


def test_legacy_chart_completes_optional_regions_without_losing_provenance_tc_fit_legacy_02():
    """
    Test Case ID: TC-FIT-LEG-02
    Target: Complete optional demo garment dimensions from a legacy chart.
    Expected: Required Fit regions remain evaluable and generated dimensions are labeled synthetic.
    """
    product = SimpleNamespace(
        id="legacy-tee",
        category="t_shirt",
        size_chart={"M": {"bust": 98, "waist": 90}},
    )

    charts, _ = _legacy_demo_charts(product)

    assert set(("bust", "shoulder", "waist")) <= charts["M"].keys()
    assert charts["M"]["shoulder"].provenance == "demo_synthetic"
    assert charts["M"]["shoulder"].position == "across_shoulder"
    assert charts["M"]["garment_length"].provenance == "demo_synthetic"


def test_legacy_chart_ignores_nonfinite_and_nonpositive_values_tc_fit_legacy_03():
    """
    Test Case ID: TC-FIT-LEG-03
    Target: Reject invalid numeric values while adapting a legacy chart.
    Expected: An incomplete row does not become a Fit-ready demo chart.
    """
    product = SimpleNamespace(
        id="invalid-legacy-pants",
        category="pants",
        size_chart={"M": {"waist": float("nan"), "hip": -1}},
    )

    charts, sources = _legacy_demo_charts(product)

    assert charts == {}
    assert sources == {}


def test_product_without_fashion_fit_catalog_binding_uses_legacy_chart_tc_fit_legacy_04():
    """
    Test Case ID: TC-FIT-LEG-04
    Target: Resolve a legacy ProductRecord when no Fashion Fit catalog binding exists.
    Expected: Its saved size chart remains evaluable and is labeled demo synthetic.
    """
    product = SimpleNamespace(
        id="legacy-shirt",
        category="shirt",
        size_chart={"M": {"bust": 98, "waist": 90}},
    )

    class EmptyCatalogResult:
        def mappings(self):
            return self

        def one_or_none(self):
            return None

    class SessionWithoutFitBinding:
        def execute(self, _statement):
            return EmptyCatalogResult()

        def get(self, _model, product_id):
            assert product_id == product.id
            return product

    charts, sources, fabric, design_fit = resolve_product(SessionWithoutFitBinding(), product.id)

    assert set(("bust", "shoulder", "waist")) <= charts["M"].keys()
    assert sources["M"]["source"] == "demo_synthetic"
    assert sources["M"]["verified"] is False
    assert fabric is None
    assert design_fit is None
