"""TC-GAR-04: waist band and silhouette metadata regression checks."""
import numpy as np
import pytest
from garment.mesh.pants_generator import PantsMeshGenerator
from garment.size_chart.garment_loader import SizeMeasurement
from garment.reconstruction.segmentation import GarmentSegmentor


@pytest.mark.parametrize("waist", [68, 80, 100])
def test_waistband_circumference_tc_gar_04(waist):
    """Test Case ID: TC-GAR-04. Every ring inside the 3 cm waistband retains the specified circumference in metres."""
    spec = SizeMeasurement(size="M", waist_cm=waist, hip_cm=waist + 18, length_cm=100, inseam_cm=73)
    mesh = PantsMeshGenerator().generate_pants(spec)
    top = mesh.bounds[1, 1]
    for y in np.unique(mesh.vertices[:, 1]):
        if top - .03 <= y <= top:
            ring = mesh.vertices[np.isclose(mesh.vertices[:, 1], y)][:, [0, 2]]
            angles = np.arctan2(ring[:, 1], ring[:, 0])
            ring = ring[np.argsort(angles)]
            perimeter = np.linalg.norm(np.roll(ring, -1, axis=0) - ring, axis=1).sum()
            assert perimeter == pytest.approx(waist / 100, abs=.0015)


def test_single_colour_mask_not_multi_entity_tc_garment_04():
    """Test Case ID: TC-GARMENT-04. Do not claim isolation when no secondary entity was removed."""
    mask = np.zeros((100, 100), dtype=bool)
    mask[10:90, 20:80] = True
    rgb = np.full((100, 100, 3), 120, dtype=np.uint8)
    cleaned, metadata = GarmentSegmentor.isolate_and_clean_salient_garment(mask, rgb)
    assert cleaned.any()
    assert metadata["discarded_entities_count"] == 0
    assert metadata["multi_entity_detected"] is False
