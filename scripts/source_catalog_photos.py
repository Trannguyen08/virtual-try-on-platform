"""Restore curated licensed photo originals; no broad search or auto-approval.

Existing local originals are reused. Network access is explicitly opt-in.
"""
import argparse
import io
import json
import time
from pathlib import Path

import requests
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]/'data/fashion_fit'


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--download-missing',action='store_true')
    args=parser.parse_args()
    sources=json.loads((ROOT/'images/licensed-photos.json').read_text(encoding='utf8'))
    session=requests.Session()
    session.headers['User-Agent']='VirtualTryOnUniversity/1.0 (educational licensed photo attribution)'
    missing=[]
    for pid,photo in sources.items():
        target=ROOT/'images/licensed'/f'{pid}.jpg'
        if target.exists():continue
        missing.append(pid)
        if not args.download_missing:continue
        assert photo.get('source_url') and photo.get('license'),pid
        time.sleep(3)
        response=session.get(photo['url'],timeout=40)
        if response.status_code==429:
            raise RuntimeError('Source rate-limited the download. Stop and retry after its cooldown; no alternate hosts.')
        response.raise_for_status()
        image=Image.open(io.BytesIO(response.content)).convert('RGB')
        target.parent.mkdir(parents=True,exist_ok=True)
        image.save(target,quality=90)
    remaining=[pid for pid in sources if not (ROOT/'images/licensed'/f'{pid}.jpg').exists()]
    print(json.dumps(dict(curated_sources=len(sources),missing_originals=remaining,restored=len(missing)-len(remaining))))


if __name__=='__main__':main()
