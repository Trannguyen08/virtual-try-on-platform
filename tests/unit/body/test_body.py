import pytest

from body.fit_measurements import body_measurements_for_chart, extend_body_parameters
from fit.measurement_contract import Measurement, normalize_measurement


def test_mid_rise_body_target_is_derived_automatically_and_labeled_estimated_tc_m1_fit_01():
    """Test Case ID: TC-M1-FIT-01 — Natural waist and hip yield a separate mid-rise estimate."""
    parameters = extend_body_parameters({
        "height_cm": 170,
        "weight_kg": 65,
        "measurements_cm": {"waist_cm": 76, "hip_cm": 96},
        "measurement_source": {"waist_cm": "manual", "hip_cm": "manual"},
    })
    chart = {
        "waist": Measurement(
            value=78,
            unit="cm",
            kind="circumference",
            position="waistband_mid_rise",
            method="demo_chart",
            provenance="demo_synthetic",
        ),
    }

    body = body_measurements_for_chart(parameters, chart)["waist"]

    assert body.value == pytest.approx(84.0)
    assert body.position == "waistband_mid_rise"
    assert body.provenance == "body_builder_estimated"
    assert normalize_measurement("waist", body, body=True)[0] == pytest.approx(84.0)
