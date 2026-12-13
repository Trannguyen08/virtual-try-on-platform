"""Functional API acceptance using synthetic manual bodies and real scoring rules."""
import json
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from backend.main import app
from backend.api.dependencies import get_db
from backend.db import fashion_fit as t
from backend.db.models import BodyRecord, ProductRecord
from backend.services.fashion_fit import resolve_product
from backend.db.import_fashion_fit import key
from fit.engine_v2 import resolve_fit_profile
from fit.measurement_contract import normalize_measurement


def main():
    results = []
    with app.state.sessions() as session:
        bodies = session.scalars(select(BodyRecord.body_id)).all()
        products = session.scalars(select(ProductRecord).where(ProductRecord.id.like('fit-%'))).all()
    body_id = None
    for candidate in bodies:
        try:
            app.state.storage.mpfb_body_path(candidate)
            body_id = candidate
            break
        except Exception:
            continue
    assert body_id, 'A real registered body asset is required'
    with TestClient(app) as client:
        for product in products:
            with app.state.sessions() as session:
                charts, *_ = resolve_product(session, product.id)
            profile, _ = resolve_fit_profile(product.category, 'regular')
            for size, chart in charts.items():
                for label in ('Good', 'Too Tight', 'Too Loose'):
                    body = {}
                    for dim, spec in chart.items():
                        value, kind = normalize_measurement(dim, spec, body=False)
                        low, target, high, *_ = profile[dim]
                        ease = target if label == 'Good' else low - 5 if label == 'Too Tight' else high + 10
                        body[dim] = dict(value=value-ease, unit='cm', kind=kind, position=spec.position,
                                         method='Synthetic manual-body fixture', provenance='user_entered')
                    request = dict(body_id=body_id, product_id=product.id, size=size, body_measurements=body)
                    response = client.post('/api/fit/v2/evaluate', json=request)
                    assert response.status_code == 200, response.text
                    fit = response.json()['data']
                    assert fit['fit_class'] == label, fit
                    assert fit['material_adjustment'] == 'not_applied'
                    assert len(fit['regions']) == len(profile)
                    assert client.get('/api/fit/assessments/'+fit['assessment_id']).status_code == 200
                    results.append(dict(product_id=product.id, size=size, scenario=label, request=request,
                                        response=fit))
            # A body larger than every published circumference forces no suitable size.
            sample = charts[next(iter(charts))]
            body = {dim: dict(value=max(normalize_measurement(dim, ch[dim], body=False)[0]
                                        for ch in charts.values())+20,
                              unit='cm', kind=normalize_measurement(dim, spec, body=False)[1],
                              position=spec.position, method='Synthetic extreme body', provenance='user_entered')
                    for dim, spec in sample.items()}
            fit = client.post('/api/fit/v2/evaluate', json=dict(body_id=body_id, product_id=product.id,
                              size=next(iter(charts)), body_measurements=body)).json()['data']
            assert fit['recommendation']['status'] == 'no_suitable_size'
        # Fabric fixture lives in a transaction rolled back after testing.
        demo = next(p for p in products if p.name.startswith('[DEMO]'))
        fixture = next(r for r in results if r['product_id']==demo.id and r['scenario']=='Good')
        engine = app.state.sessions.kw['bind']
        with engine.connect() as connection:
            transaction = connection.begin()
            with Session(connection) as session:
                catalog = session.execute(select(t.catalog).where(t.catalog.c.product_id==demo.id)).mappings().one()
                source = catalog['data_sources_id']
                session.execute(t.fabric.insert().values(id=key('demo-fabric-test'),catalog_products_id=catalog['id'],
                    data_sources_id=source,payload=dict(stretch_horizontal=0.2,elastic_recovery=0.95,
                    gsm=180.0,measurement_load_n=10.0,measurement_method='tensile',fabric_zone='main',
                    verification_status='verified',source_reference='https://example.invalid/synthetic-tensile')))
                session.flush()
                def isolated_db():
                    yield session
                app.dependency_overrides[get_db] = isolated_db
                try:
                    request = json.loads(json.dumps(fixture['request']))
                    dim = 'bust' if 'bust' in request['body_measurements'] else 'waist'
                    with app.state.sessions() as actual:
                        charts, *_ = resolve_product(actual, demo.id)
                    garment = normalize_measurement(dim,charts[request['size']][dim],body=False)[0]
                    request['body_measurements'][dim]['value'] = garment - profile_for(demo.category,dim) + 0.5
                    response = client.post('/api/fit/v2/evaluate',json=request)
                    assert response.status_code == 200,response.text
                    fit=response.json()['data']; assert fit['material_adjustment']=='applied',fit
                    results.append(dict(scenario='synthetic_material_applied',response=fit))
                finally:
                    app.dependency_overrides.pop(get_db,None)
            transaction.rollback()
    print(json.dumps(dict(products=len(products),sizes=sum(1 for r in results if r.get('scenario')=='Good'),
                         saved_cases=len(results)-1,material_applied=True,no_suitable_checks=len(products))))


def profile_for(category,dimension):
    return resolve_fit_profile(category,'regular')[0][dimension][0]


if __name__ == '__main__':
    main()
