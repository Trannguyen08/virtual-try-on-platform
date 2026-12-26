"""Export only the three Phase 1.2B acceptance garments on one reference body."""
import json
import subprocess
from pathlib import Path

from backend.api.body_builder import BodyParameters
from backend.services.blender_body import find_blender_executable
from garment.mpfb.product_geometry import product_geometry

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'data/outputs/garment_bases/phase12b'


def run(action, output, params, source=None):
    command = [str(find_blender_executable()), '--background', '--python-exit-code', '1',
               '--python', str(ROOT/'body/estimation/blender_body.py'), '--',
               '--action', action, '--output', str(output), '--params', json.dumps(params)]
    if source:
        command += ['--source', str(source)]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True,
                            encoding='utf8', errors='replace', timeout=240,
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise RuntimeError(result.stdout[-5000:] + result.stderr[-3000:])
    print(output.name + ': exported', flush=True)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    body = OUTPUT/'reference-body.glb'
    if not body.with_suffix('.blend').is_file():
        run('body', body, BodyParameters(height_cm=170, weight_kg=65, gender='neutral').model_dump())
    products = [('studio-tshirt-v-neck','t_shirt'),
                ('studio-shirt-oxford-long-sleeve','shirt'), ('studio-jacket-denim','jacket')]
    for identifier, category in products:
        run('clothing', OUTPUT/(identifier+'.glb'), dict(
            garment_id=identifier, product_id=identifier, category=category,
            size='M', color_hex='#ffffff',
            geometry_spec=product_geometry(identifier, category, 'M', {})), body)


if __name__ == '__main__':
    main()
