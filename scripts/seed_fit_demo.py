"""Explicit local demo seed. Uses separate catalog IDs and labels generated protocols."""
import json
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.orm import Session
from backend.core.config import Settings
from backend.db import fashion_fit as t
from backend.db.import_fashion_fit import prepare, apply
from backend.db.reprocess_fit import publish_manifest
from backend.db.models import ProductRecord
from backend.db.session import make_engine
from garment.mpfb.catalog import load_catalog, resolve_assets
from fit.demo_data import demo_fabric


DEMO_ASSET_OVERRIDES = {
    'v4-offscript-mb0001': 'mh-male-trousers-1',
    'v5-true-sportline-washed-black': 'mh-jeans-bootcut',
    'v5-true-sideburn-brown': 'mh-female-trousers',
    'v5-kotn-memphis-light-wash': 'mh-jeans-straight',
    'demo-v4-docas-sm001-1': 'mh-polo-shirt',
    'demo-v4-docas-jk013-1': 'demo-docas-blazer',
    'demo-v4-aylora-striped-tee': 'demo-aylora-long-sleeve',
    'demo-v4-albino-ksh1017': 'mh-boho-top',
    'demo-v4-propercloth-j0040': 'demo-propercloth-jacket',
    'demo-v4-docas-pl01': 'mh-polo-shirt',
    'demo-v4-serathinan-kl7523403': 'demo-serathinan-blazer',
    'demo-TSZ709': 'mpfb-tshirt',
}

DEMO_COLOR_OVERRIDES = {
    'v4-offscript-mb0001': ('Charcoal Demo', '#343b42'),
    'v5-true-sideburn-brown': ('Brown', '#76563e'),
    'v5-true-sportline-washed-black': ('Washed Black', '#25272b'),
    'v5-kotn-memphis-light-wash': ('Light Wash', '#9db6c8'),
    'demo-v4-docas-sm001-1': ('White', '#f5f5f2'),
    'demo-v4-docas-jk013-1': ('Black', '#20252d'),
    'demo-v4-aylora-striped-tee': ('Brown Stripe', '#46352f'),
    'demo-v4-albino-ksh1017': ('Natural Linen', '#e7ddc8'),
    'demo-v4-propercloth-j0040': ('Grey', '#59616b'),
    'demo-v4-docas-pl01': ('White', '#f5f5f2'),
    'demo-v4-serathinan-kl7523403': ('Dark Taupe', '#554943'),
    'demo-TSZ709': ('Red Graphic', '#df3439'),
}


def seed(engine):
    root = Path('data/fashion_fit')
    dataset = json.loads((root/'dataset.json').read_text(encoding='utf8'))
    manifests = json.loads((root/'manifests.json').read_text(encoding='utf8'))
    rows, report = prepare(dataset, dataset_name='fashion_fit_consolidated')
    assert not report['rejected'], report['rejected']
    print('dry-run', report['prepared'])
    print('import', apply(engine, rows))
    assert not any(apply(engine, rows).values())
    results = []
    catalog_products = {row['product_id']: row for row in dataset['products']}
    material_components = {}
    for component in dataset['product_materials']:
        if component.get('component') not in ('main', 'shell'):
            continue
        material_components.setdefault(component['product_id'], []).append(component)
    garment_catalog = load_catalog()
    with Session(engine) as session, session.begin():
        for manifest in manifests:
            catalog_id = manifest['catalog_id']
            product = catalog_products[catalog_id]
            demo = catalog_id.startswith('demo-')
            category = product['category']
            group = {'pants': 'denim', 'tshirt': 'knit', 'shirt': 'woven', 'jacket': 'jacket'}[category]
            group = {'v4-offscript-mb0001': 'stretch', 'demo-TSZ709': 'sport'}.get(catalog_id, group)
            components = material_components.get(catalog_id, [])
            composition = {component['fiber']: component['percentage'] for component in components}
            fabric = demo_fabric(group, composition, product.get('gsm'))
            result = publish_manifest(session, dict(manifest, **({'data_origin':'demo_synthetic'} if demo else {})),
                                      demo_fabric_properties=fabric)
            item = session.get(ProductRecord, result['product_id'])
            image_url = catalog_products[manifest['catalog_id']].get('image_url')
            if image_url:
                item.image_url = image_url
            if catalog_id in DEMO_COLOR_OVERRIDES:
                color_name, color_hex = DEMO_COLOR_OVERRIDES[catalog_id]
                item.colors = [{'name': color_name, 'hex': color_hex}]
            source_gender = catalog_products[manifest['catalog_id']].get('gender')
            item.gender = {'men': 'menswear', 'women': 'womenswear'}.get(
                source_gender, source_gender or 'unisex')
            if components:
                item.material = ', '.join(
                    f"{component['fiber']} {component['percentage']:g}%"
                    for component in components
                )
            asset_id = DEMO_ASSET_OVERRIDES.get(catalog_id, catalog_products[catalog_id].get('asset_3d_id'))
            if asset_id:
                entry = garment_catalog.get(asset_id)
                if entry is None:
                    raise ValueError(f'Unknown 3D garment asset: {asset_id}')
                resolve_assets(entry)
                item.asset_3d_id = asset_id
                item.fitting_mode = 'body_refit'
            if demo:
                if not item.name.startswith('[DEMO] '): item.name = '[DEMO] ' + item.name
                item.description = ('DEMO/SYNTHETIC: assumed measurement protocols for functional testing. '
                                    '3D garment is a representative MakeHuman template, not this product mesh.')
            elif asset_id:
                item.description = ('Published garment chart; manual body measurements supported. '
                                    '3D garment is a representative MakeHuman template, not this product mesh.')
            results.append(result)
    print(json.dumps(results))
    return results


def main():
    collection_path = Path('data/fashion_fit/collection.json')
    if collection_path.exists():
        collection = json.loads(collection_path.read_text(encoding='utf8'))
        if collection.get('products') and all(p.get('acceptance_status')=='published_demo' for p in collection['products']):
            from scripts.publish_fashion_collection import main as publish_collection
            publish_collection()
            return
    engine = make_engine(Settings().database_url)
    if engine.dialect.name != 'sqlite' and engine.url.host not in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Seed requires a local database')
    seed(engine)


if __name__ == '__main__':
    main()
