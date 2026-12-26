"""Unit tests for garment/external/rig_adapter.py (no Blender dependency)."""

import numpy as np
import pytest

from garment.external.rig_adapter import (
    compute_alignment_transform,
    detect_rigid_detail_weights,
    detect_unit_scale,
    validate_skin_weight_rows,
)

RANDOM_SEED = 42


def test_external_unit_scale_detection_tc_gar_27():
    """
    Test Case ID: TC-GAR-27
    Target: Auto-detect metre, centimetre, and millimetre garment scales.
    Expected: Metres -> 1.0, cm -> 0.01, mm -> 0.001; invalid spans raise ValueError.
    """
    assert detect_unit_scale(0.72) == pytest.approx(1.0, abs=1e-6)
    assert detect_unit_scale(72.0) == pytest.approx(0.01, abs=1e-6)
    assert detect_unit_scale(720.0) == pytest.approx(0.001, abs=1e-6)

    with pytest.raises(ValueError, match="EXTERNAL_MESH_INVALID"):
        detect_unit_scale(0.0)
    with pytest.raises(ValueError, match="EXTERNAL_MESH_INVALID"):
        detect_unit_scale(float("nan"))


def test_external_alignment_transform_tc_gar_28():
    """
    Test Case ID: TC-GAR-28
    Target: Align centimetre-authored jacket bounds onto a 1.75 m MPFB body frame.
    Expected: Scale converts to metres, centers X/Y on body, and anchors top near 85% body height.
    """
    body_bounds = ((-0.28, -0.15, 0.0), (0.28, 0.15, 1.75))
    jacket_bounds_cm = ((-26.0, -14.0, 75.0), (26.0, 14.0, 145.0))  # 70 cm tall

    result = compute_alignment_transform(jacket_bounds_cm, body_bounds, "jacket")

    assert result["unit_scale"] == pytest.approx(0.01, abs=1e-6)
    # Target span = 1.75 * (0.85 - 0.44) = 0.7175 m -> scale = 0.01 * (0.7175 / 0.70)
    assert result["scale"] == pytest.approx(0.01 * (0.7175 / 0.70), abs=1e-5)
    dx, dy, dz = result["translation"]
    assert dx == pytest.approx(0.0, abs=1e-4)
    assert dy == pytest.approx(0.0, abs=1e-4)
    # Transformed top Z should land at body_z0 + 0.85 * 1.75 = 1.4875 m
    transformed_top = jacket_bounds_cm[1][2] * result["scale"] + dz
    assert transformed_top == pytest.approx(1.4875, abs=1e-4)


def test_rigid_detail_zone_protection_tc_gar_29():
    """
    Test Case ID: TC-GAR-29
    Target: Protect collar, front placket, and cuffs on structured shirts/jackets.
    Expected: Collar and front placket receive high protection (> 0.7) while mid-back stays flexible (< 0.2).
    """
    np.random.seed(RANDOM_SEED)
    coords = [
        (0.0, -0.12, 1.44),   # front collar
        (0.0, -0.12, 1.15),   # front center placket
        (0.45, 0.0, 1.05),    # right distal cuff
        (-0.45, 0.0, 1.05),   # left distal cuff (symmetric jacket)
        (0.08, 0.12, 1.12),   # mid-back torso (flexible)
        (0.0, 0.0, 0.80),     # hem anchor
    ]
    weights = detect_rigid_detail_weights(coords, "jacket")

    assert len(weights) == len(coords)
    assert weights[0] > 0.75  # collar protected
    assert weights[1] > 0.70  # placket protected
    assert weights[2] > 0.60  # right cuff protected
    assert weights[3] > 0.60  # left cuff protected
    assert weights[4] < 0.20  # mid-back flexible
    assert detect_rigid_detail_weights([], "jacket") == []


def test_skin_weight_validation_fallback_tc_gar_30():
    """
    Test Case ID: TC-GAR-30
    Target: Zero-crash validation for normalized vs corrupted transferred skin weights.
    Expected: Valid normalized rows pass; empty, negative, NaN, or unnormalized rows raise ValueError.
    """
    validate_skin_weight_rows([{0: 0.7, 1: 0.3}, {2: 1.0}])

    with pytest.raises(ValueError, match="EXTERNAL_SKIN_INVALID"):
        validate_skin_weight_rows([])
    with pytest.raises(ValueError, match="EXTERNAL_SKIN_INVALID"):
        validate_skin_weight_rows([{}])
    with pytest.raises(ValueError, match="EXTERNAL_SKIN_INVALID"):
        validate_skin_weight_rows([{0: 0.5, 1: 0.2}])  # sums to 0.7
    with pytest.raises(ValueError, match="EXTERNAL_SKIN_INVALID"):
        validate_skin_weight_rows([{0: -0.1, 1: 1.1}])
