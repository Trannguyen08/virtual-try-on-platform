"""Check real exported position buffers, rest provenance and catalog references."""
import hashlib
import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'data/fashion_fit'


def main():
    collection = json.loads((ROOT/'collection.json').read_text(encoding='utf8'))
    results = []
    for product in collection['products']:
        rows = []
        for size in product['available_sizes']:
            folder = ROOT/'assets'/product['product_id']
            if size != 'M':
                folder = folder/size
            report = json.loads((folder/'prototype.json').read_text(encoding='utf8'))
            rest=report['rest_measurements']
            for dimension,value in rest.items():
                limits=(30,130) if dimension=='garment_length' else (40,140) if dimension=='outseam' else (15,200)
                assert limits[0]<=value<=limits[1], (product['product_id'],size,dimension,value,'source unit regression')
            data = (folder/f'{size}.glb').read_bytes()
            chunk_length = struct.unpack_from('<I',data,12)[0]
            gltf = json.loads(data[20:20+chunk_length])
            binary = data[28+chunk_length:]
            positions = []
            for mesh in gltf['meshes']:
                for primitive in mesh['primitives']:
                    accessor = gltf['accessors'][primitive['attributes']['POSITION']]
                    view = gltf['bufferViews'][accessor['bufferView']]
                    assert accessor['componentType']==5126
                    offset = view.get('byteOffset',0)+accessor.get('byteOffset',0)
                    stride = view.get('byteStride',12)
                    positions.extend(struct.unpack_from('<3f',binary,offset+i*stride)
                                     for i in range(accessor['count']))
            assert positions and all(math.isfinite(v) for point in positions for v in point)
            bounds = [round(max(p[i] for p in positions)-min(p[i] for p in positions),5) for i in range(3)]
            digest = hashlib.sha256(b''.join(struct.pack('<3f',*p) for p in positions)).hexdigest()
            rows.append(dict(size=size,vertices=len(positions),bounds_m=bounds,position_digest=digest,
                rest_source=report['rest_measurement_method'], image_exists=(folder/'front.png').exists()))
        assert len({r['position_digest'] for r in rows})==6, product['product_id']
        results.append(dict(product_id=product['product_id'],sizes=rows))
    reference = [next(row for row in p['sizes'] if row['size']=='M') for p in results]
    assert len({r['position_digest'] for r in reference})==24
    output=dict(products=len(results),assets=sum(len(p['sizes']) for p in results),
                unique_reference_geometry=24,checks=results)
    (ROOT/'assets/geometry-checks.json').write_text(json.dumps(output,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in output.items() if k!='checks'}))


if __name__=='__main__':
    main()
