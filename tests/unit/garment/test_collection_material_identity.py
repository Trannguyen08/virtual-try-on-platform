"""TC-GAR-02: refit identity must reflect the material actually being worn."""
from copy import deepcopy

from garment.mpfb import collection_geometry as geometry


def test_material_change_invalidates_refit_identity_tc_gar_02():
    """TC-GAR-02: a new display color cannot reuse an old colored garment job."""
    product=dict(generation_chart={'M':{'bust':96}},category='shirt',design_type='oversized',
                 colors=[{'hex':'#123456'}],visual_material={'roughness':.7})
    before=geometry.collection_source_key(product)
    assert geometry.collection_source_key(deepcopy(product))==before
    changed=deepcopy(product);changed['colors'][0]['hex']='#654321'
    assert geometry.collection_source_key(changed)!=before
    changed=deepcopy(product);changed['visual_material']['roughness']=.5
    assert geometry.collection_source_key(changed)!=before


def test_texture_bytes_invalidate_refit_identity_tc_gar_02(tmp_path,monkeypatch):
    """TC-GAR-02: replacing a texture at the same URL must refresh the worn GLB."""
    monkeypatch.setattr(geometry,'COLLECTION',tmp_path/'collection.json')
    texture=tmp_path/'cloth.png';texture.write_bytes(b'first licensed fabric crop')
    product=dict(generation_chart={},visual_material={'texture_asset':'cloth.png'})
    before=geometry.collection_source_key(product)
    texture.write_bytes(b'revised licensed fabric crop')
    assert geometry.collection_source_key(product)!=before
