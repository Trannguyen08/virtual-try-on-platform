"""Validate generated collection prototypes without publishing unaccepted assets."""
import json
import struct
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1] / 'data/fashion_fit'


def validate():
    results = []
    collection = json.loads((ROOT/'collection.json').read_text(encoding='utf8'))
    published = {p['product_id'] for p in collection['products'] if p.get('acceptance_status')=='published_demo'}
    names = ['skinny', 'straight', 'wide-leg', 'tapered', 'cargo', 'jogger']
    sheet = Image.new('RGB', (512*6, 680*3), '#e8e8e8')
    draw = ImageDraw.Draw(sheet)
    for column, name in enumerate(names):
        for row, size in enumerate(['S', 'M', 'XL']):
            folder = ROOT / 'assets' / f'studio-pants-{name}'
            if size != 'M':
                folder = folder / size
            report = json.loads((folder / 'prototype.json').read_text(encoding='utf8'))
            data = (folder / f'{size}.glb').read_bytes()
            magic, version, length = struct.unpack_from('<4sII', data)
            chunk_length, chunk_type = struct.unpack_from('<II', data, 12)
            gltf = json.loads(data[20:20+chunk_length])
            primitives = [primitive for mesh in gltf['meshes'] for primitive in mesh['primitives']]
            rigged = bool(gltf.get('skins')) and all(
                'JOINTS_0' in primitive['attributes'] and 'WEIGHTS_0' in primitive['attributes']
                for primitive in primitives)
            errors = [abs(value['error_cm']) for regions in report['measurements'] for value in regions.values()]
            results.append(dict(product=f'studio-pants-{name}', size=size,
                glb_valid=magic == b'glTF' and version == 2 and length == len(data),
                skin_attributes=rigged, max_section_error_cm=max(errors),
                collision_max_m=report['stages']['collision_max_m'],
                accepted=f'studio-pants-{name}' in published and rigged,
                calibration_status='synthetic_demo', pending=[]))
            image = Image.open(folder / 'on-body.png').convert('RGBA')
            sheet.paste(image, (column*512, row*680+32), image)
            draw.text((column*512+16, row*680+10), f'{name} / {size}', fill='black')
    sheet.save(ROOT / 'assets/pants-contact-sheet.png')
    (ROOT / 'assets/validation.json').write_text(json.dumps(results, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(assets=len(results), valid_glb=sum(r['glb_valid'] for r in results),
                         skin_attributes=sum(r['skin_attributes'] for r in results), accepted=sum(r['accepted'] for r in results))))


if __name__ == '__main__':
    validate()
