"""TC-GAR-13: local template cuts produce distinct demo pants geometry."""

from types import SimpleNamespace

import pytest

from garment.mpfb.blender_fitting import apply_jacket_silhouette, apply_pants_silhouette
from garment.mpfb.product_geometry import deform_product, product_geometry


def mesh_fixture():
    points = [(-1.0, 0.0), (1.0, 0.0), (-1.0, 0.32), (1.0, 0.32),
              (-1.0, 0.55), (1.0, 0.55), (-0.7, 0.80), (0.7, 0.80)]
    return SimpleNamespace(data=SimpleNamespace(vertices=[
        SimpleNamespace(co=SimpleNamespace(x=x, z=z)) for x, z in points
    ]))


@pytest.mark.parametrize("profile", ["straight", "tailored", "wide_leg", "barrel"])
def test_pants_cut_profile_changes_geometry_tc_gar_13(profile):
    """Test Case ID: TC-GAR-13. Each configured cut modifies leg width."""
    mesh = mesh_fixture()
    before = [vertex.co.x for vertex in mesh.data.vertices]
    apply_pants_silhouette(mesh, profile)
    after = [vertex.co.x for vertex in mesh.data.vertices]
    assert after != before


def test_distinct_pants_profiles_produce_distinct_geometry_tc_gar_13():
    """Test Case ID: TC-GAR-13. Templates sharing one MHCLO are not identical."""
    results = {}
    for profile in ("straight", "tailored", "wide_leg", "barrel"):
        mesh = mesh_fixture()
        apply_pants_silhouette(mesh, profile)
        results[profile] = tuple(vertex.co.x for vertex in mesh.data.vertices)
    assert len(set(results.values())) == len(results)


def test_unknown_pants_profile_is_rejected_tc_gar_13():
    """Test Case ID: TC-GAR-13. Invalid cut metadata cannot silently pass."""
    with pytest.raises(ValueError, match="MHCLO_SILHOUETTE_INVALID"):
        apply_pants_silhouette(mesh_fixture(), "unknown")


@pytest.mark.parametrize("profile", ["jacket_slim", "jacket_relaxed", "blazer_long"])
def test_jacket_proxy_profiles_change_geometry_tc_gar_13(profile):
    """Test Case ID: TC-GAR-13. Jacket proxy profiles alter the fitted mesh."""
    mesh = mesh_fixture()
    before = [(vertex.co.x, vertex.co.z) for vertex in mesh.data.vertices]
    apply_jacket_silhouette(mesh, profile)
    after = [(vertex.co.x, vertex.co.z) for vertex in mesh.data.vertices]
    assert after != before


def test_jacket_proxy_profiles_are_distinct_tc_gar_13():
    """Test Case ID: TC-GAR-13. Same sweater proxy gets product-specific geometry."""
    results = {}
    for profile in ("jacket_slim", "jacket_relaxed", "blazer_long"):
        mesh = mesh_fixture()
        apply_jacket_silhouette(mesh, profile)
        results[profile] = tuple((v.co.x, v.co.z) for v in mesh.data.vertices)
    assert len(set(results.values())) == len(results)


def test_product_refit_changes_hem_width_and_length_with_size_tc_gar_14():
    chart = {"28": {"waist": 74, "hip": 102, "hem": 40, "outseam": 98},
             "38": {"waist": 99, "hip": 119, "hem": 48, "outseam": 106}}
    bounds = []
    for size in chart:
        mesh = mesh_fixture()
        for vertex in mesh.data.vertices:
            vertex.co.y = 0.
        for x in (-.4, .4):
            mesh.data.vertices.append(SimpleNamespace(co=SimpleNamespace(x=x, y=0., z=0.)))
        deform_product(mesh, product_geometry("fit-6c3ac80df8996263122da97a", "pants", size, chart))
        points = [vertex.co for vertex in mesh.data.vertices]
        bounds.append((points[1].x - points[0].x, max(p.z for p in points) - min(p.z for p in points)))
    assert bounds[1][0] > bounds[0][0]
    assert bounds[1][1] > bounds[0][1]
