"""Publish generated local demo assets through the existing product schema."""
import json
import shutil
import struct
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.config import Settings
from backend.db.models import ProductRecord
from backend.db.session import make_engine
from garment.mpfb.collection_geometry import REST_PROTOCOL, collection_base_id, collection_source_key

REPO = Path(__file__).resolve().parents[1]
ROOT = REPO / 'data/fashion_fit'


def catalog_presentation(product):
    """Use reviewed local photographs without changing the Fit/asset identity."""
    presentation = product.get('catalog_presentation')
    if not presentation or not presentation.get('photo'):
        return None
    photo = presentation['photo']
    if photo.get('media_type') != 'real_product_photo' or not photo.get('license') or not photo.get('source_url'):
        raise ValueError(f"Unlicensed or non-photographic catalog image: {product['product_id']}")
    path = REPO / 'frontend/public' / photo['local_url'].lstrip('/')
    if not path.is_file():
        raise FileNotFoundError(path)
    return presentation


def main(argv=()):
    from argparse import ArgumentParser

    parser = ArgumentParser()
    parser.add_argument('--staged-rest-root', type=Path,
                        help='Publish measured charts from a complete, current rest/worn export batch')
    options = parser.parse_args(argv)
    path = ROOT / 'collection.json'
    collection = json.loads(path.read_text(encoding='utf8'))
    if options.staged_rest_root:
        from scripts.garment_qa_kit.verify_collection_exports import verify_collection_exports

        verify_collection_exports(collection, options.staged_rest_root)
    catalog_path = REPO / 'garment/mpfb/catalog.json'
    catalog = json.loads(catalog_path.read_text(encoding='utf8'))
    entries = {entry['id']:entry for entry in catalog['garments']}
    ready = []
    for product in collection['products']:
        charts = {}
        measured_fields = {}
        for size in product['available_sizes']:
            directory = (options.staged_rest_root or ROOT / 'assets') / product['product_id']
            if size != 'M':
                directory = directory / size
            report_path = directory / 'prototype.json'
            asset = directory / f'{size}.glb'
            if not report_path.exists() or not asset.exists():
                break
            report = json.loads(report_path.read_text(encoding='utf8'))
            if options.staged_rest_root and (report.get('rest_measurement_protocol') != REST_PROTOCOL
                    or report.get('geometry_source_key') != collection_source_key(product)
                    or report.get('size') != size or not (directory / f'{size}.rest.glb').is_file()):
                raise ValueError(f'Stale or incompatible rest asset: {report_path}')
            if not options.staged_rest_root and not (directory/'front.png').exists():
                break
            if not report.get('rest_measurements'):
                break
            data = asset.read_bytes()
            if struct.unpack_from('<4sII',data) != (b'glTF',2,len(data)):
                raise ValueError(f'Invalid GLB {asset}')
            chunk_length = struct.unpack_from('<I',data,12)[0]
            gltf = json.loads(data[20:20+chunk_length])
            if not gltf.get('meshes'):
                raise ValueError(f'Empty GLB {asset}')
            charts[size] = {**product['generation_chart'][size], **report['rest_measurements']}
            measured_fields[size] = list(report['rest_measurements'])
        if len(charts) != len(product['available_sizes']):
            continue
        product['size_chart'] = charts
        product['measurement_metadata'] = dict(
            measured_from='source_obj_before_body_refit',
            measured_fields_by_size=measured_fields,
            synthetic_fields_by_size={size:sorted(set(specs)-set(measured_fields[size])) for size,specs in charts.items()},
            provenance='demo_synthetic')
        if report.get('rest_measurement_protocol'):
            product['measurement_metadata']['protocol'] = report['rest_measurement_protocol']
        product['geometry_spec']['rest_measurements_by_size'] = charts
        category = {'tshirt':'t_shirt'}.get(product['category'],product['category'])
        base_id = collection_base_id(product)
        entry = dict(entries[base_id], id=product['product_id'], name=product['name'],
                     category=category, sizes=product['available_sizes'], strict_assets=True,
                     source='VTO Studio authored synthetic collection', approximation=True)
        entry.pop('silhouette_profile',None)
        entries[product['product_id']] = entry
        presentation = catalog_presentation(product)
        image_dir = REPO / 'frontend/public/images/fashion-fit/collection'
        image_dir.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(ROOT/'assets'/product['product_id']/'front.png',image_dir/f"{product['product_id']}.png")
        product['preview_3d_image'] = f"/images/fashion-fit/collection/{product['product_id']}.png"
        display = product.get('catalog_presentation',{})
        product['image_asset'] = presentation['photo']['local_url'] if presentation else display.get('pending_image_url',product['preview_3d_image'])
        product['garment_asset'] = f"assets/{product['product_id']}/M.glb"
        product['garment_assets'] = {size:f"assets/{product['product_id']}/"+('' if size=='M' else size+'/')+size+'.glb'
                                     for size in product['available_sizes']}
        product['acceptance_status'] = 'published_demo'
        ready.append(product)
    if options.staged_rest_root and len(ready) != len(collection['products']):
        raise ValueError('Incomplete staged collection, publication cancelled')
    engine = make_engine(Settings().database_url)
    if engine.url.host not in ('localhost','127.0.0.1','::1'):
        raise ValueError('Collection publication requires the local PostgreSQL database')
    with Session(engine) as session, session.begin():
        for product in ready:
            row = session.get(ProductRecord,product['product_id'])
            if row is None:
                row = ProductRecord(id=product['product_id'])
                session.add(row)
            presentation = catalog_presentation(product)
            display = product.get('catalog_presentation',{})
            row.name = display.get('name','[DEMO] '+product['name'])
            row.brand = display.get('brand',product['brand'])
            row.category = product['category']
            row.gender = 'unisex'
            row.price = display.get('demo_price_vnd',0)
            row.material = ', '.join(f'{key} {value:g}%' for key,value in product['fabric_profile']['fiber_composition'].items())
            row.size_chart = product['size_chart']
            row.available_sizes = product['available_sizes']
            row.colors = product['colors']
            row.image_url = product['image_asset']
            row.asset_3d_id = product['product_id']
            row.fitting_mode = 'body_refit'
            row.description = display.get('description','Thiết kế thử đồ 3D.') + ' Giá, chất liệu và bảng size là dữ liệu demo tổng hợp, không phải thông số chính thức của thương hiệu. Model 3D mô phỏng đại diện, không phải bản sao sản phẩm trong ảnh.'
            if presentation:
                row.description += ' Nguồn ảnh: '+presentation['photo']['source_url']
            row.is_active = True
        if len(ready)==24:
            for row in session.scalars(select(ProductRecord).where(ProductRecord.category.in_(['pants','tshirt','t_shirt','shirt','jacket']))):
                if row.id not in {product['product_id'] for product in ready}:
                    row.is_active = False
    if options.staged_rest_root:
        from os import replace

        for product in ready:
            for size, relative in product['garment_assets'].items():
                source = options.staged_rest_root / Path(relative).relative_to('assets')
                target = ROOT / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                for filename in (source.name, f'{size}.rest.glb', 'prototype.json'):
                    destination = target.with_name(filename)
                    temporary = destination.with_suffix(destination.suffix + '.staged')
                    shutil.copyfile(source.with_name(filename), temporary)
                    replace(temporary, destination)
    catalog['garments'] = list(entries.values())
    catalog_path.write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    path.write_text(json.dumps(collection,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(published=len(ready), sizes=sum(len(p['size_chart']) for p in ready))))


if __name__ == '__main__':
    import sys

    main(sys.argv[1:])
