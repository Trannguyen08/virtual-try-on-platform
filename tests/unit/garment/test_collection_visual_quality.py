"""Visual garment safeguards for shallow collision correction and smooth shaping."""

import json
import pytest
from types import SimpleNamespace

from garment.mpfb import collection_geometry
from garment.mpfb.design_details import add_upper_details
from garment.mpfb.studio_templates import _sleeve_weight, template_profile


def test_collision_relief_is_local_and_bounded_tc_gar_15():
    """
    Test Case ID: TC-GAR-15
    Target: Prevent collision relief from inflating garment silhouettes.
    Expected: Only shallow intersections are considered and per-vertex motion stays below 1 cm.
    """
    assert collection_geometry.COLLISION_MAX_PENETRATION_M == pytest.approx(0.015)
    assert collection_geometry.COLLISION_QUERY_DISTANCE_M == pytest.approx(0.018)
    assert collection_geometry.COLLISION_MAX_DISPLACEMENT_M == pytest.approx(0.008)
    assert collection_geometry.COLLISION_CLEARANCE_M < collection_geometry.COLLISION_MAX_DISPLACEMENT_M


def test_deformation_transition_uses_smoothstep_tc_gar_16():
    """
    Test Case ID: TC-GAR-16
    Target: Keep the shoulder-to-sleeve deformation transition continuous.
    Expected: Smoothstep is bounded, monotonic, and has zero-slope endpoints.
    """
    assert collection_geometry._smoothstep(0.0) == pytest.approx(0.0)
    assert collection_geometry._smoothstep(0.5) == pytest.approx(0.5)
    assert collection_geometry._smoothstep(1.0) == pytest.approx(1.0)
    assert collection_geometry._smoothstep(-1.0) == pytest.approx(0.0)
    assert collection_geometry._smoothstep(2.0) == pytest.approx(1.0)
    assert collection_geometry._smoothstep(0.2) < collection_geometry._smoothstep(0.8)


def test_torso_length_ignores_extended_sleeve_hem_tc_gar_17():
    """
    Test Case ID: TC-GAR-17
    Target: Resolve garment length from the torso centerline.
    Expected: A low sleeve edge does not shorten the measured torso length.
    """
    coords = [
        SimpleNamespace(x=0.0, z=1.60),
        SimpleNamespace(x=0.0, z=0.82),
        SimpleNamespace(x=0.42, z=0.58),
        SimpleNamespace(x=-0.42, z=0.58),
    ]
    assert collection_geometry.torso_vertical_bounds(coords) == pytest.approx((0.82, 1.60))


def test_collision_faces_match_exported_quad_diagonal_tc_gar_18():
    """Test Case ID: TC-GAR-18. Blender BVH and exported QA must compare identical triangles."""
    polygons = [SimpleNamespace(vertices=(0, 1, 2, 3))]
    assert collection_geometry.collision_faces(polygons, triangulate=True) == [
        [0, 1, 2], [0, 2, 3],
    ]
    assert collection_geometry.collision_faces(polygons) == [[0, 1, 2, 3]]


def test_pants_scale_transition_keeps_section_sizes_tc_gar_19():
    """Test Case ID: TC-GAR-19. Smooth leg transitions retain authored scale anchors."""
    rows = [(0.03, 0, 0, 1.40), (0.43, 0, 0, 1.12),
            (0.67, 0, 0, 1.02), (0.83, 0, 0, 1.08),
            (0.95, 0, 0, 1.04)]
    for height, _, _, scale in rows:
        assert collection_geometry._pants_scale_at_height(rows, height) == pytest.approx(scale)
    for left, right in zip(rows, rows[1:]):
        midpoint = (left[0] + right[0]) / 2
        value = collection_geometry._pants_scale_at_height(rows, midpoint)
        assert min(left[3], right[3]) <= value <= max(left[3], right[3])
    knee = rows[1][0]
    below = collection_geometry._pants_scale_at_height(rows, knee - 1e-4)
    above = collection_geometry._pants_scale_at_height(rows, knee + 1e-4)
    assert abs(below - above) < 1e-3


def test_all_collection_visual_templates_resolve_tc_gar_20():
    """Test Case ID: TC-GAR-20. All 24 designs and 144 sizes have visual templates."""
    products = json.loads(collection_geometry.COLLECTION.read_text(encoding='utf8'))['products']
    profiles = [template_profile(product, size)
                for product in products for size in product['available_sizes']]
    assert len(products) == 24
    assert len(profiles) == 144
    assert len({(profile['category'], profile['design']) for profile in profiles}) == 24
    for product in products:
        small = template_profile(product, 'S')
        large = template_profile(product, 'XL')
        assert small['grade'] < large['grade']
        assert small['controls'] == large['controls']
        if product['category'] != 'pants':
            assert small['length_grade_m'] < large['length_grade_m']


def test_oxford_reuses_classic_shell_without_detached_details_tc_gar_21():
    """Test Case ID: TC-GAR-21. Oxford and Denim skip unstable collar/pocket overlays."""
    products = {product['product_id']: product for product in
                json.loads(collection_geometry.COLLECTION.read_text(encoding='utf8'))['products']}
    oxford = template_profile(products['studio-shirt-oxford-long-sleeve'], 'M')
    classic = template_profile(products['studio-shirt-slim-fit'], 'M')
    assert oxford['controls'] == classic['controls']
    assert add_upper_details(None, 'oxford-long-sleeve', 'shirt') is None
    assert add_upper_details(None, 'denim', 'jacket') is None


def test_lowered_cuff_remains_sleeve_across_sizes_tc_gar_22():
    """Test Case ID: TC-GAR-22. Low cuffs must not receive torso size grading."""
    assert _sleeve_weight(.56, .18) == pytest.approx(1.0)
    assert _sleeve_weight(-.56, .18) == pytest.approx(1.0)
    assert _sleeve_weight(.10, .18) == pytest.approx(0.0)
    products = {product['product_id']: product for product in
                json.loads(collection_geometry.COLLECTION.read_text(encoding='utf8'))['products']}
    bomber = template_profile(products['studio-jacket-bomber'], 'M')
    hoodie = template_profile(products['studio-jacket-hoodie'], 'M')
    assert bomber['controls'] != hoodie['controls']
