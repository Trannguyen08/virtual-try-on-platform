"""Live acceptance of photo provenance, product identity, Fit and persistence."""
import io
import json
import os
from pathlib import Path

import requests
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]/'data/fashion_fit'
BASE=os.environ.get('VTO_API_URL','http://127.0.0.1:8000')
WEB=os.environ.get('VTO_WEB_URL','http://127.0.0.1:5173')


def main():
    collection=json.loads((ROOT/'collection.json').read_text(encoding='utf8'))
    expected={p['product_id']:p for p in collection['products']}
    products=requests.get(BASE+'/api/v1/products',timeout=20).json()['data']
    products=[p for p in products if p['id'] in expected]
    assert len(products)==24
    body=json.loads((ROOT/'assets/recommendation-api-cases.json').read_text(encoding='utf8'))['bodies']['tshirt']
    report=dict(products=24,sizes=0,real_photos=0,pending_photos=0,fit_success=0,ml_applied=0,images=[],assessments=[])
    for product in products:
        spec=expected[product['id']]
        assert product['asset_3d_id']==product['id']
        assert product['price']>0 and not product['name'].startswith('[DEMO]')
        assert product['size_chart']==spec['size_chart'] and len(product['available_sizes'])==6
        image=requests.get(WEB+product['image_url'],timeout=20);image.raise_for_status()
        photo=spec['catalog_presentation'].get('photo')
        if photo:
            im=Image.open(io.BytesIO(image.content)).convert('RGBA')
            assert im.size==(768,960) and im.getpixel((0,0))[3]==0
            assert photo['license'] and photo['source_url'] and photo['author']
            assert im.getchannel('A').getextrema()==(0,255)
            report['real_photos']+=1
        else:
            assert b'<svg' in image.content and 'photo-pending' in product['image_url']
            report['pending_photos']+=1
        report['images'].append(dict(product_id=product['id'],http_status=image.status_code,real_photo=bool(photo)))
        for size in product['available_sizes']:
            response=requests.post(BASE+'/api/fit/v2/evaluate',timeout=30,json=dict(
                body_id=body,product_id=product['id'],size=size,use_body_model=True))
            response.raise_for_status();fit=response.json()['data']
            assert fit['status']=='success',fit
            report['sizes']+=1;report['fit_success']+=1
            report['ml_applied']+=fit.get('ml',{}).get('status')=='applied'
            report['assessments'].append(dict(product_id=product['id'],size=size,assessment_id=fit['assessment_id']))
        saved=requests.get(BASE+'/api/fit/assessments/'+fit['assessment_id'],timeout=20)
        saved.raise_for_status()
        assert saved.json()['data']['assessment_id']==fit['assessment_id']
        print(product['id'],'photo' if photo else 'awaiting_photo','6 fits persisted',flush=True)
    report['all_24_real_photos_accepted']=report['real_photos']==24
    geometry=json.loads((ROOT/'assets/geometry-checks.json').read_text(encoding='utf8'))
    report['valid_geometry_assets']=geometry['assets']
    (ROOT/'assets/real-catalog-acceptance.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in report.items() if k not in ('images','assessments')}))


if __name__=='__main__':main()
