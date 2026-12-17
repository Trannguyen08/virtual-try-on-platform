"""Reprocess staged garment charts using measurement quality, with stable internal identity."""
import argparse
import json
import re
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from backend.core.config import Settings
from backend.db import fashion_fit as t
from backend.db.import_fashion_fit import key
from backend.db.models import ProductRecord
from backend.db.publish_fit_chart import publish_chart
from backend.db.session import make_engine
from fit.measurement_contract import Measurement, normalize_measurement


def publish_manifest(session, manifest, *, demo_fabric_properties=None):
    """Bind an explicit measurement protocol to matching staged measurements atomically."""
    with session.begin_nested():
        catalog_id = manifest['catalog_id']
        catalog = session.execute(select(t.catalog).where(t.catalog.c.id == catalog_id)).mappings().one()
        product = catalog['payload']
        if manifest['category'] != product['category']:
            raise ValueError('Manifest category differs from staged product')
        staged = session.execute(select(t.charts).where(t.charts.c.fit_ready.is_(False))).mappings().all()
        for size, specs in manifest['sizes'].items():
            matches = [r for r in staged if r['payload'].get('product_id') == catalog_id
                       and r['size'] == size and r['measurement_kind'] in ('garment', 'garment_flat')
                       and r['payload'].get('source_url') == manifest['source_url']]
            if len(matches) != 1:
                raise ValueError(f'{size}: one matching staged garment chart required')
            values = matches[0]['payload']['measurements']
            for dimension, raw in specs.items():
                value, _ = normalize_measurement(dimension, Measurement.model_validate(raw), body=False)
                if dimension not in values or abs(value - values[dimension]) > 0.011:
                    raise ValueError(f'{size}: {dimension} differs from staging')
        product_id = catalog['product_id'] or 'fit-' + key(catalog_id)[:24]
        item = session.get(ProductRecord, product_id)
        if item is None:
            item = ProductRecord(id=product_id, name=product['name'], brand=product['brand'],
                                 category=product['category'], gender=product.get('gender') or 'unisex',
                                 material='Composition recorded in fit_product_materials',
                                 image_url=product.get('image_url') or '', size_chart={},
                                 available_sizes=list(manifest['sizes']), colors=[],
                                 description='Published garment chart; manual body measurements supported')
            session.add(item)
            session.flush()
        item.available_sizes = list(dict.fromkeys(item.available_sizes + list(manifest['sizes'])))
        publish_payload = dict(manifest, product_id=product_id,
                               validation_mode='automated_measurement_quality')
        if demo_fabric_properties is not None:
            from fit.demo_data import complete_demo_chart, extend_alpha_sizes
            from fit.engine_v2 import ALIASES

            category = ALIASES.get(item.category, item.category)
            generated = extend_alpha_sizes(manifest['sizes'])
            expanded = {**manifest['sizes'], **generated}
            item.available_sizes = list(dict.fromkeys([*item.available_sizes, *generated]))
            session.flush()
            publish_payload.update(fabric_properties=demo_fabric_properties,
                                   synthetic_sizes=list(generated), sizes={
                size: complete_demo_chart(category, specs) for size, specs in expanded.items()
            })
        count = publish_chart(session, publish_payload)
        for size in session.execute(select(t.sizes).where(t.sizes.c.catalog_products_id == catalog_id)).mappings():
            payload = dict(size['payload'], internal_sku=internal_sku(product['brand'], product['category'],
                                                                     catalog_id, size['size']),
                           manufacturer_sku=product.get('source_sku'), external_sku=product.get('external_sku'))
            session.execute(update(t.sizes).where(t.sizes.c.id == size['id']).values(payload=payload))
        return dict(product_id=product_id, catalog_id=catalog_id, published_sizes=count)


def internal_sku(brand, category, product, size):
    def token(value):
        return re.sub('[^A-Z0-9]+', '_', str(value).upper()).strip('_') or 'UNKNOWN'
    # Hash suffix distinguishes punctuation, case and truncated catalog identifiers.
    return '-'.join([token(brand)[:24], token(category)[:16],
                     token(product)[:40] + '_' + key(product)[:12],
                     token(size)[:20] + '_' + key(size)[:8]])


def reprocess(session):
    report = {'published_products': [], 'published_sizes': 0, 'rejected': []}
    staged = session.execute(select(t.charts).where(t.charts.c.fit_ready.is_(False))).mappings().all()
    catalogs = {r['id']: r for r in session.execute(select(t.catalog)).mappings()}
    for row in staged:
        payload = row['payload']
        catalog_id = payload.get('product_id')
        catalog = catalogs.get(catalog_id)
        reason = 'Chart has no documented product scope or measurement protocol'
        if catalog:
            reason = payload.get('note') or 'Required measurement landmarks/method not documented'
        if row['measurement_kind'] == 'body':
            reason = 'Body size chart cannot supply garment dimensions'
        elif catalog and all(term in payload.get('note', '').lower()
                             for term in ('half-width', 'mid-rise', 'waistband', 'widest hip')):
            # This source documents cm, half-width, mid-rise waistband and widest hip.
            if payload.get('source_unit') != 'cm' or payload.get('measurement_kind') != 'garment_flat':
                reason = 'Source unit or half-width evidence is inconsistent'
            else:
                specs = {}
                for dim, position in [('waist', 'waistband_mid_rise'), ('hip', 'full_hip')]:
                    if dim in payload.get('raw', {}):
                        specs[dim] = dict(value=payload['raw'][dim], unit='cm', kind='flat_width',
                                          position=position, method='Retailer documented laid-flat width',
                                          provenance='retailer_published', flat_conversion_confirmed=True)
                product_id = catalog['product_id'] or 'fit-' + key(catalog_id)[:24]
                item = session.get(ProductRecord, product_id)
                if item is None:
                    product = catalog['payload']
                    item = ProductRecord(id=product_id, name=product['name'], brand=product['brand'],
                                         category=product['category'], gender=product.get('gender') or 'unisex',
                                         material='Composition recorded in fit_product_materials',
                                         image_url='', size_chart={}, available_sizes=[], colors=[],
                                         description='Published garment measurements; manual body inputs supported')
                    session.add(item)
                    session.flush()
                item.available_sizes = list(dict.fromkeys(item.available_sizes + [row['size']]))
                manifest = dict(product_id=product_id, catalog_id=catalog_id,
                                category=item.category, market=catalog['market'], gender=catalog['gender'],
                                size_system=row['size_system'], source_url=payload['source_url'],
                                validation_mode='automated_measurement_quality',
                                validation_evidence=payload.get('note'), sizes={row['size']: specs})
                try:
                    with session.begin_nested():
                        publish_chart(session, manifest)
                except ValueError as exc:
                    reason = str(exc)
                else:
                    report['published_sizes'] += 1
                    if product_id not in report['published_products']:
                        report['published_products'].append(product_id)
                    continue
        report['rejected'].append(dict(chart_id=row['id'], catalog_id=catalog_id,
                                       size=row['size'], reason=reason,
                                       source_note=payload.get('note') or payload.get('verification')))
    for size in session.execute(select(t.sizes)).mappings().all():
        catalog = catalogs[size['catalog_products_id']]
        p = catalog['payload']
        payload = dict(size['payload'], internal_sku=internal_sku(p['brand'], p['category'],
                                                               catalog['id'], size['size']),
                       manufacturer_sku=p.get('source_sku'), external_sku=p.get('external_sku'))
        session.execute(update(t.sizes).where(t.sizes.c.id == size['id']).values(payload=payload))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--manifest', type=Path, action='append', default=[])
    args = parser.parse_args()
    engine = make_engine(Settings().database_url)
    with Session(engine) as session:
        if args.manifest:
            report = {'products': [publish_manifest(session, json.loads(p.read_text(encoding='utf8')))
                                   for p in args.manifest]}
        else:
            report = reprocess(session)
        session.commit() if args.apply else session.rollback()
    print(json.dumps({k: v if k != 'rejected' else len(v) for k, v in report.items()}))


if __name__ == '__main__':
    main()
