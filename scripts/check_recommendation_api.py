"""Persist synthetic body fixtures through M1 and run twelve real Fit API cases."""
import json
import time
import os
from pathlib import Path

import requests
from scripts.check_recommendation_cases import CASES

BASE=os.environ.get('VTO_API_URL','http://127.0.0.1:8001')
ROOT=Path(__file__).resolve().parents[1]/'data/fashion_fit/assets'


def fixture(parameters):
    response=requests.post(BASE+'/api/body-builder/generate',json=parameters,timeout=30)
    response.raise_for_status()
    job=response.json()['data']
    deadline=time.monotonic()+180
    while job['status'] not in ('completed','failed') and time.monotonic()<deadline:
        time.sleep(1)
        response=requests.get(BASE+'/api/body-builder/jobs/'+job['job_id'],timeout=20)
        response.raise_for_status()
        job=response.json()['data']
    assert job['status']=='completed',job
    return job['body_id']


def fit(body_id,product_id,size, measurements=None):
    response=requests.post(BASE+'/api/fit/v2/evaluate',timeout=30,json=dict(
        body_id=body_id,product_id=product_id,size=size,use_body_model=True,
        body_measurements=measurements or {}))
    response.raise_for_status()
    return response.json()['data']


def main():
    source=ROOT/'recommendation-api-cases.json'
    path=Path(os.environ.get('VTO_FIT_EVIDENCE', str(source)))
    path.parent.mkdir(parents=True, exist_ok=True)
    previous = path if path.exists() else source
    evidence=json.loads(previous.read_text(encoding='utf8')) if previous.exists() else {'bodies':{},'categories':[]}
    if 'outside' not in evidence['bodies']:
        evidence['bodies']['outside']=fixture(dict(height_cm=190,weight_kg=120,
            measurements_cm=dict(chest_cm=150,waist_cm=140,hip_cm=160,shoulder_width_cm=60,inseam_cm=94)))
        path.write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf8')
    results=[]
    for category,(identifier,bust,waist,shoulder,hip) in CASES.items():
        if category not in evidence['bodies']:
            values=dict(chest_cm=bust,waist_cm=waist,hip_cm=hip,shoulder_width_cm=shoulder,inseam_cm=78)
            evidence['bodies'][category]=fixture(dict(height_cm=170,weight_kg=65,
                measurements_cm=values,measurement_source={key:'manual' for key in values}))
            path.write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf8')
        # Use an explicit waistband measurement for pants, while preserving the
        # original fixture's natural waist and separate outside-chart body.
        measured = {'waist': {'value': 82, 'unit': 'cm', 'kind': 'circumference',
                              'position': 'waistband_mid_rise', 'method': 'manual',
                              'provenance': 'user_entered'}} if category == 'pants' else None
        initial=fit(evidence['bodies'][category],identifier,'M',measured)
        suggested=initial['recommendation']['recommended_size']
        unsuitable=next((size for size,label in initial['recommendation']['fit_class_by_size'].items() if label!='Good'),None)
        normal=fit(evidence['bodies'][category],identifier,suggested,measured) if suggested else initial
        changed=fit(evidence['bodies'][category],identifier,unsuitable,measured) if unsuitable else initial
        outside=fit(evidence['bodies']['outside'],identifier,'M')
        checks=[normal['fit_class']=='Good',bool(changed['recommendation']['recommended_size'])
                and changed['recommendation']['recommended_size'] != changed['size'] and changed['fit_class']!='Good',
                outside['recommendation']['status']=='no_suitable_size']
        results.append(dict(category=category,product_id=identifier,passed=checks,
                            ordinary=normal,change_size=changed,outside=outside))
        evidence['categories']=results
        path.write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf8')
        print(category,checks,flush=True)
    assert all(all(item['passed']) for item in results), [(item['category'], item['passed']) for item in results]


if __name__=='__main__':
    main()
