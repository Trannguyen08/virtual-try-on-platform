"""Exercise local collection products using real native fitting and Hybrid Fit."""
import json
import time
import hashlib
import os
from pathlib import Path

import requests
from garment.mpfb.collection_geometry import collection_product, collection_source_key

BASE = os.environ.get('VTO_API_URL','http://127.0.0.1:8001')
BODY = 'f0390214b61045ba8fbd0fac0617460f'
ROOT = Path(__file__).resolve().parents[1] / 'data/fashion_fit'


def main():
    products = requests.get(BASE+'/api/v1/products',timeout=20).json()['data']
    products = [p for p in products if p['id'].startswith('studio-')]
    evidence = ROOT/'assets/api-acceptance.json'
    results = json.loads(evidence.read_text(encoding='utf8')) if evidence.exists() else []
    for product in products:
        validation_key = hashlib.sha256(
            collection_source_key(collection_product(product['id'])).encode()
            +json.dumps(product['size_chart'],sort_keys=True).encode()).hexdigest()
        previous = next((r for r in results if r['product_id']==product['id']),None)
        if previous and previous.get('validation_key')==validation_key and previous.get('refit',{}).get('status')=='completed':
            continue
        results = [r for r in results if r['product_id']!=product['id']]
        record = dict(product_id=product['id'], validation_key=validation_key, fit={}, refit=None)
        for size in product['available_sizes']:
            response = requests.post(BASE+'/api/fit/v2/evaluate',timeout=30,json=dict(
                body_id=BODY,product_id=product['id'],size=size,use_body_model=True))
            response.raise_for_status()
            fit = response.json()['data']
            record['fit'][size] = dict(status=fit['status'],ml=fit.get('ml'),
                score=fit.get('fit_score'),recommendation=fit.get('recommendation',{}).get('status'))
            assert fit['status']=='success', fit
        response = requests.post(BASE+'/api/body-builder/clothing',timeout=30,json=dict(
            body_job_id=BODY,product_id=product['id'],garment_id=product['asset_3d_id'],
            color_hex=product['colors'][0]['hex'],
            category='t_shirt' if product['category']=='tshirt' else product['category'],size='M'))
        if response.ok:
            job = response.json()['data']
            deadline = time.monotonic()+180
            while job['status'] not in ('completed','failed') and time.monotonic()<deadline:
                time.sleep(1)
                result = requests.get(BASE+'/api/body-builder/jobs/'+job['job_id'],timeout=20)
                result.raise_for_status()
                job = result.json()['data']
            record['refit'] = job
        else:
            record['refit'] = response.json()
        results.append(record)
        (ROOT/'assets/api-acceptance.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf8')
        print(product['id'],record['refit'].get('status',record['refit'].get('error')),flush=True)


if __name__ == '__main__':
    main()
