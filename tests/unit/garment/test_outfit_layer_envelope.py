"""Contact relief should blend into the torso without reducing clearance."""

from types import SimpleNamespace

import pytest

from garment.mpfb.outfit_layers import smooth_layer_envelope


def test_layer_transition_tc_gar_hem_01():
    """TC-GAR-HEM-01: relief fades continuously above the waistband."""
    points = [SimpleNamespace(x=.1, y=.1, z=z)
              for z in (-.05, 0, .09, .18, .20)]
    result = smooth_layer_envelope(points, [.02, 0, 0, 0, 0], 0, 0, 0)
    assert result == pytest.approx([.02, .02, .01, 0, 0])


def test_layer_preserves_clearance_tc_gar_hem_02():
    """TC-GAR-HEM-02: smoothing preserves contacts and the existing shift cap."""
    points = [SimpleNamespace(x=.1, y=y, z=0) for y in (-.1, 0, .1)]
    minimum = [.012, .025, .045]
    result = smooth_layer_envelope(points, minimum, 0, 0, 0)
    assert all(value >= contact for value, contact in zip(result, minimum))
    assert max(result) == pytest.approx(max(minimum))


def test_layer_no_contact_tc_gar_hem_03():
    """TC-GAR-HEM-03: a clear garment receives no artificial panel inflation."""
    points = [SimpleNamespace(x=.1, y=.1, z=0)]
    assert smooth_layer_envelope(points, [0], 0, 0, 0) == pytest.approx([0])
