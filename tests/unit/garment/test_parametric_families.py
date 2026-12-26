"""TC-GAR-24: shared topology preserves design and size-independent display."""
import json
from types import SimpleNamespace

import pytest

from garment.mpfb.collection_geometry import COLLECTION, collection_source_key
from garment.mpfb.studio_templates import apply_visual_template, template_profile


class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

    def copy(self):
        return Point(self.x, self.y, self.z)

    def __iter__(self):
        return iter((self.x, self.y, self.z))


class Mesh(dict):
    def __init__(self):
        super().__init__()
        points = [(x,y,z) for z in (.65,.8,1.,1.15,1.35,1.5)
                  for x in (-.24,-.08,.08,.24) for y in (-.10,.10)]
        points += [(x,y,1.15) for x in (-.55,.55) for y in (-.10,.10)]
        points += [(x,-.10,1.5) for x in (-.05,0.,.05)]
        self.data = SimpleNamespace(vertices=[SimpleNamespace(co=Point(*p)) for p in points], update=lambda: None)


def coordinates(mesh):
    return [tuple(v.co) for v in mesh.data.vertices]


def test_designs_distinct_with_same_topology_tc_gar_24():
    """TC-GAR-24: six pants cuts and every upper family change the neutral shell."""
    products = json.loads(COLLECTION.read_text(encoding='utf8'))['products']
    groups = {}
    for product in products:
        mesh = Mesh()
        before = len(mesh.data.vertices)
        apply_visual_template(mesh, template_profile(product, 'M'))
        assert len(mesh.data.vertices) == before
        result = tuple(coordinates(mesh))
        groups.setdefault(product['category'], []).append(result)
        small, large = Mesh(), Mesh()
        apply_visual_template(small, template_profile(product, 'XS'))
        apply_visual_template(large, template_profile(product, 'XXL'))
        assert coordinates(small) == coordinates(large)
    for designs in groups.values():
        assert len(set(designs)) == len(designs)


def test_archived_pattern_uses_existing_catalog_reference_tc_gar_24():
    """TC-GAR-24: missing optional fabric PNG does not break the cache key."""
    products = json.loads(COLLECTION.read_text(encoding='utf8'))['products']
    for product in products:
        assert len(collection_source_key(product)) == 64


def test_size_is_validated_even_for_fixed_display_tc_gar_24():
    """TC-GAR-24: fixed display must not silently accept nonexistent sizes."""
    product = json.loads(COLLECTION.read_text(encoding='utf8'))['products'][0]
    with pytest.raises(ValueError, match='Unsupported'):
        template_profile(product, 'invalid')
