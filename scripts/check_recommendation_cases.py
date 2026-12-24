"""Category regression cases using the collection's actual published charts."""
import json
from pathlib import Path

from sqlalchemy.orm import Session
from backend.core.config import Settings
from backend.db.session import make_engine
from backend.services.fashion_fit import resolve_product
from body.fit_measurements import extend_body_parameters, body_measurements_for_chart
from fit.engine_v2 import evaluate_regions, recommend_sizes
from fit.hybrid import features, apply_hybrid

ROOT=Path(__file__).resolve().parents[1]/'data/fashion_fit'
CASES={
 'tshirt':('studio-tshirt-regular-crew',90,78,40,94),
 'shirt':('studio-shirt-slim-fit',92,80,42,94),
 'jacket':('studio-jacket-bomber',96,84,42,98),
 'pants':('studio-pants-straight',92,70,42,96),
}


def evaluate(charts,category,material,parameters,brand):
    results={}
    for size,garment in charts.items():
        body=body_measurements_for_chart(parameters,garment)
        result=evaluate_regions(body,garment,category,material=material,verification='demo_synthetic')
        geometric_label=result['fit_class']
        result=apply_hybrid(result,features(body,garment,parameters,category,brand,size,'regular',material))
        result['geometric_class']=geometric_label
        results[size]=result
    return results,recommend_sizes(results)


def main():
    engine=make_engine(Settings().database_url)
    report=[]
    with Session(engine) as session:
        for category,(identifier,bust,waist,shoulder,hip) in CASES.items():
            charts,_,material,_=resolve_product(session,identifier)
            parameters=extend_body_parameters(dict(height_cm=170,weight_kg=65,gender='neutral',
                measurements_cm=dict(bust_cm=bust,chest_cm=bust,natural_waist_cm=waist,waist_cm=waist,
                    shoulder_width_cm=shoulder,hip_cm=hip,inseam_cm=78)))
            results,recommendation=evaluate(charts,category,material,parameters,'VTO Studio')
            ordinary=dict(case='ordinary_body',passed=bool(recommendation['recommended_size']),
                recommended_size=recommendation['recommended_size'],
                sizes={s:dict(final=r['fit_class'],geometric=r['geometric_class'],ml=r.get('ml'),
                              reasons=r['reasons']) for s,r in results.items()})
            unsuitable=next((size for size,r in results.items() if r['fit_class']!='Good'),None)
            change=dict(case='change_to_suitable_size',passed=bool(unsuitable and recommendation['recommended_size']),
                        selected_size=unsuitable,recommended_size=recommendation['recommended_size'])
            outside=extend_body_parameters(dict(height_cm=190,weight_kg=120,gender='neutral',
                measurements_cm=dict(chest_cm=150,bust_cm=150,waist_cm=140,natural_waist_cm=140,
                    hip_cm=160,shoulder_width_cm=60,inseam_cm=94)))
            _,out_recommendation=evaluate(charts,category,material,outside,'VTO Studio')
            no_size=dict(case='outside_chart',passed=out_recommendation['status']=='no_suitable_size')
            report.append(dict(category=category,product_id=identifier,body_parameters=parameters,
                               cases=[ordinary,change,no_size]))
    (ROOT/'assets/recommendation-cases.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps({r['category']:[c['passed'] for c in r['cases']] for r in report}))
    assert all(c['passed'] for r in report for c in r['cases']), 'See recommendation-cases.json for causes'


if __name__=='__main__':
    main()
