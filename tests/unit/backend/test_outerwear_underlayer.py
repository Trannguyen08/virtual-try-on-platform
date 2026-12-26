"""TC-GAR-25: existing clothing contract supports a validated inner top."""
import pytest

from backend.db.models import ProductRecord
from tests.phase0_helpers import grant


@pytest.mark.parametrize(('outer_category','inner_category','expected'), [
    ('jacket','t_shirt',202), ('jacket','shirt',202),
    ('t_shirt','t_shirt',422), ('jacket','pants',202),
])
def test_inner_layer_contract_tc_gar_25(client, monkeypatch, outer_category, inner_category, expected):
    """TC-GAR-25: only jackets may request an inner shirt; pants remain supported."""
    body_id = 'a'*32
    grant(client,'body',body_id)
    pid = 'studio-test-inner'
    with client.app.state.sessions.begin() as session:
        session.add(ProductRecord(
            id=pid, name='Inner test', brand='Test', category=inner_category,
            image_url='', available_sizes=['M'], size_chart={'M':{}},
            asset_3d_id='mpfb-tshirt', colors=[],
        ))
    # Validated DB fixtures exercise HTTP/auth/ownership. Blender stays mocked.
    import backend.api.body_builder as api
    monkeypatch.setattr(api,'product_geometry',lambda *args: {'source_key':'test'})
    jobs = client.app.state.body_jobs
    captured = {}
    def create(action, params, source_id):
        captured.update(params)
        return {'job_id':'b'*32, 'status':'pending'}
    monkeypatch.setattr(jobs,'create',create)
    monkeypatch.setattr(jobs,'run',lambda *args: None)
    response = client.post('/api/body-builder/clothing',json={
        'body_job_id':body_id, 'garment_id':'studio-jacket-denim',
        'category':outer_category, 'size':'M', 'color_hex':'#123456',
        'underlayer_product_id':pid, 'underlayer_size':'M',
    })
    assert response.status_code == expected, response.text
    if expected == 202:
        assert captured['underlayer']['category'] == inner_category
        assert captured['underlayer']['product_id'] == pid
