"""Prepare reviewed real photographs using pixel-preserving OpenCV masks.

Does not generate or inpaint any garment pixels. Numeric Fit data is untouched.
"""
import hashlib
import base64
import argparse
import html
import json
import re
import struct
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[1]
ROOT = REPO/'data/fashion_fit'
PUBLIC = REPO/'frontend/public/images/fashion-fit'
# Product suffix -> reviewed photo index, matching display color, mask polygon (0..1000).
# Polygons remove hangers, display torsos and unrelated clothing before GrabCut.
PHOTOS = {
 'tshirt-slim-fit': (6,'Xanh olive','#344c20',[(45,230),(285,165),(330,130),(650,130),(690,175),(960,230),(925,395),(790,390),(810,945),(185,945),(190,390),(70,395)]),
 'tshirt-regular-crew': (504,'Trắng','#eeeae5',[(38,172),(360,70),(445,70),(510,85),(640,80),(955,180),(940,370),(790,340),(815,934),(170,925),(180,360),(70,400)]),
 'tshirt-oversized-drop-shoulder': (609,'Trắng','#f1f0eb',[(130,450),(185,300),(260,190),(370,115),(605,115),(750,230),(880,450),(735,530),(735,910),(285,910),(260,520)]),
 'tshirt-v-neck': (14,'Xám than','#4b5053',[(25,240),(260,65),(390,35),(490,145),(575,40),(700,63),(950,185),(895,305),(810,280),(825,710),(170,720),(168,315),(80,340)]),
 'tshirt-longline': (603,'Đen','#222426',[(135,250),(325,224),(420,251),(545,250),(720,284),(800,365),(753,418),(690,404),(735,647),(240,658),(180,478),(30,450),(75,345)]),
 'shirt-oxford-long-sleeve': (361,'Kem ngà','#e8dfbe',[(35,675),(125,485),(205,275),(270,225),(385,195),(425,160),(550,160),(595,190),(680,225),(785,300),(970,675),(825,715),(790,590),(795,765),(665,790),(375,795),(205,765),(190,620),(165,720)]),
 'shirt-short-sleeve': (569,'Phối màu retro','#66868c',[(420,70),(460,140),(510,190),(565,145),(610,130),(640,210),(710,480),(680,560),(655,545),(680,945),(445,985),(345,970),(320,645),(280,620),(265,550),(275,390),(330,200)]),
 'shirt-oversized': (568,'Caro xanh','#65798b',[(360,157),(490,55),(513,52),(550,140),(600,170),(645,100),(767,200),(825,383),(840,550),(810,640),(822,850),(750,858),(763,955),(583,990),(410,958),(385,910),(330,902),(323,667),(333,342)]),
 'jacket-bomber': (57,'Xanh petrol','#455956',[(25,460),(90,270),(340,80),(455,25),(570,45),(780,100),(930,350),(995,670),(975,865),(800,930),(700,970),(365,995),(75,930)]),
 'jacket-denim': (62,'Xanh denim','#527c9c',[(190,155),(450,65),(565,65),(745,150),(820,930),(715,950),(680,830),(295,835),(290,945),(180,925)]),
 'jacket-hoodie': (84,'Đen wash','#292c33',[(135,550),(210,410),(310,350),(330,190),(435,65),(515,55),(655,200),(665,335),(800,390),(860,570),(815,880),(685,955),(360,960),(210,865)]),
 'jacket-blazer': (401,'Xanh navy','#294565',[(245,180),(440,80),(560,90),(730,190),(770,890),(670,900),(655,795),(485,845),(305,820),(290,895),(210,880)]),
 'jacket-cardigan': (389,'Đỏ','#b7272c',[(70,330),(280,155),(375,60),(570,60),(675,160),(950,395),(950,610),(785,930),(200,950),(155,780),(70,450)]),
 'jacket-windbreaker': (139,'Xanh lá','#17795c',[(280,330),(300,170),(440,70),(510,55),(670,140),(710,365),(685,940),(575,925),(570,800),(365,780),(345,950),(195,955),(210,520)]),
 'pants-skinny': (155,'Xanh chàm','#284457',[(175,100),(430,100),(760,20),(815,130),(795,410),(720,940),(535,945),(505,605),(370,930),(210,930),(225,450)]),
 'pants-straight': (556,'Be sáng','#d9c3a1',[(334,142),(460,133),(585,122),(695,97),(720,215),(702,290),(630,370),(616,461),(670,600),(805,822),(640,862),(505,658),(394,882),(200,822),(323,662),(327,571),(364,457),(327,371),(319,260)]),
 'pants-wide-leg': (181,'Kem','#e8e2be',[(290,35),(720,42),(795,300),(820,935),(595,950),(480,525),(385,985),(40,940),(160,450),(240,150)]),
 'pants-tapered': (183,'Be','#b9a36b',[(180,65),(500,35),(775,65),(785,400),(840,950),(550,955),(480,470),(360,960),(175,945),(150,390)]),
 'pants-cargo': (195,'Xanh quân đội','#68714e',[(210,135),(715,135),(785,185),(790,880),(520,910),(480,550),(460,905),(160,890),(150,350)]),
 'pants-jogger': (576,'Xám melange','#aaa9a2',[(300,25),(660,25),(780,110),(810,400),(820,915),(615,955),(510,480),(440,950),(190,925),(195,420),(230,160)]),
}
NAMES = [
 'Áo thun dáng ôm Essential','Áo thun cổ tròn Everyday','Áo thun vai rơi Oversized',
 'Áo thun cổ V Minimal','Áo thun tay raglan Sport','Áo thun dáng dài Longline',
 'Sơ mi Oxford dài tay','Sơ mi dáng ôm Classic','Sơ mi ngắn tay Summer',
 'Sơ mi cổ Cuban Resort','Sơ mi cổ trụ Mandarin','Sơ mi phom rộng Relaxed',
 'Áo khoác bomber Urban','Áo khoác denim Heritage','Hoodie Everyday',
 'Blazer Modern Tailoring','Cardigan dệt kim Classic','Áo khoác gió Colorblock',
 'Quần skinny Essential','Quần ống đứng Classic','Quần ống rộng Relaxed',
 'Quần tapered Smart Casual','Quần cargo Utility','Quần jogger Comfort',
]
PRICES = [229000,199000,279000,219000,259000,269000,449000,429000,359000,399000,429000,469000,
          799000,899000,599000,1199000,649000,699000,549000,499000,579000,529000,649000,499000]


def cutout(source, polygon):
    image=cv2.imdecode(np.fromfile(str(source),dtype=np.uint8),cv2.IMREAD_COLOR)
    height,width=image.shape[:2]
    points=np.rint(np.array(polygon)*[width/1000,height/1000]).astype(np.int32)
    area=np.zeros((height,width),np.uint8);cv2.fillPoly(area,[points],255)
    mask=np.where(area>0,cv2.GC_PR_FGD,cv2.GC_BGD).astype(np.uint8)
    # Sparse clothing-only seeds let GrabCut remove background inside the rough
    # annotation; never lock a whole eroded polygon (it may include floor/skin).
    seeds=[(500,400),(500,550)]
    if 'pants-' in source.stem:
        seeds=[(400,250),(350,600),(650,600)]
    if 'tshirt-longline' in source.stem:
        seeds=[(500,400),(500,550),(300,350)]
    for x,y in seeds:
        center=(round(x*width/1000),round(y*height/1000))
        if area[center[1],center[0]]:cv2.circle(mask,center,max(2,width//120),cv2.GC_FGD,-1)
    if 'shirt-oversized' in source.stem:
        interior=cv2.erode(area,np.ones((11,11),np.uint8))
        mask[interior>0]=cv2.GC_FGD
    cv2.setRNGSeed(42)
    cv2.grabCut(image,mask,None,np.zeros((1,65),np.float64),np.zeros((1,65),np.float64),4,cv2.GC_INIT_WITH_MASK)
    alpha=np.where((mask==cv2.GC_FGD)|(mask==cv2.GC_PR_FGD),255,0).astype(np.uint8)
    alpha=cv2.bitwise_and(alpha,area)
    if 'tshirt-' in source.stem:
        exterior=alpha.copy()
        cv2.floodFill(exterior,np.zeros((height+2,width+2),np.uint8),(0,0),255)
        alpha=cv2.bitwise_or(alpha,cv2.bitwise_not(exterior))
    # Remove disconnected background specks; retain both disconnected pants legs.
    count,labels,stats,_=cv2.connectedComponentsWithStats(alpha)
    for label in range(1,count):
        if stats[label,cv2.CC_STAT_AREA]<height*width*.001:alpha[labels==label]=0
    ys,xs=np.where(alpha>0)
    if not len(xs):raise ValueError(f'Empty mask: {source}')
    rgba=cv2.cvtColor(image,cv2.COLOR_BGR2RGBA);rgba[:,:,3]=alpha
    result=Image.fromarray(rgba).crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1))
    result.thumbnail((680,850),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',(768,960));canvas.alpha_composite(result,((768-result.width)//2,(960-result.height)//2))
    return canvas


def recolor_glb(path,product_id,color,texture=None):
    """Change only the named garment material, preserving binary/mesh/rig bytes."""
    data=path.read_bytes();length=struct.unpack_from('<I',data,12)[0]
    gltf=json.loads(data[20:20+length]);binary_chunks=data[20+length:]
    rgb=[int(color[i:i+2],16)/255 for i in (1,3,5)]
    rgb=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
    found=False
    for mat in gltf.get('materials',[]):
        if mat.get('name')==product_id:
            mat.setdefault('pbrMetallicRoughness',{})['baseColorFactor']=[*rgb,1]
            if texture:
                images=gltf.setdefault('images',[]);textures=gltf.setdefault('textures',[])
                image_name='photo-fabric-'+product_id
                image_index=next((i for i,v in enumerate(images) if v.get('name')==image_name),len(images))
                value=dict(name=image_name,uri='data:image/png;base64,'+base64.b64encode(texture.read_bytes()).decode())
                if image_index==len(images):images.append(value)
                else:images[image_index]=value
                texture_index=next((i for i,v in enumerate(textures) if v.get('name')==image_name),len(textures))
                value=dict(name=image_name,source=image_index)
                if texture_index==len(textures):textures.append(value)
                else:textures[texture_index]=value
                mat['pbrMetallicRoughness'].update(baseColorTexture=dict(index=texture_index),baseColorFactor=[1,1,1,1])
            found=True
    if not found:raise ValueError(f'Missing garment material in {path}')
    payload=json.dumps(gltf,separators=(',',':')).encode();payload+=b' '*((-len(payload))%4)
    output=struct.pack('<4sII',b'glTF',2,20+len(payload)+len(binary_chunks))+struct.pack('<I4s',len(payload),b'JSON')+payload+binary_chunks
    assert binary_chunks==output[20+len(payload):]
    path.write_bytes(output)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--only',nargs='+',help='Re-mask only selected IDs; reuse other final cutouts.')
    args=parser.parse_args()
    path=ROOT/'collection.json';collection=json.loads(path.read_text(encoding='utf8'))
    manifest=ROOT/'images/licensed-photos.json'
    sources=json.loads(manifest.read_text(encoding='utf8'))
    public=PUBLIC/'photos';public.mkdir(parents=True,exist_ok=True)
    raw=ROOT/'images/licensed';raw.mkdir(parents=True,exist_ok=True)
    placeholder=PUBLIC/'photo-pending.svg'
    placeholder.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="768" height="960" viewBox="0 0 768 960"><rect width="768" height="960" rx="32" fill="#f1f3f5"/><text x="384" y="445" text-anchor="middle" font-family="Arial" font-size="28" fill="#526079">Đang bổ sung ảnh chụp</text><text x="384" y="490" text-anchor="middle" font-family="Arial" font-size="20" fill="#728097">Model 3D vẫn sẵn sàng thử</text></svg>',encoding='utf8')
    credits={};report=[];sheet=Image.new('RGB',(1600,1600),'#f5f4ef');draw=ImageDraw.Draw(sheet)
    for n,product in enumerate(collection['products']):
        pid=product['product_id'];suffix=pid.removeprefix('studio-')
        display=dict(name=NAMES[n],brand='VTO Studio',demo_price_vnd=PRICES[n],
            description=f'{NAMES[n]}. Phối đồ và thử các kích cỡ XS–XXL trong phòng thử 3D.',
            provenance='demo_synthetic',pending_image_url='/images/fashion-fit/photo-pending.svg',
            status='awaiting_matching_licensed_photo')
        if suffix in PHOTOS:
            _,color_name,color,polygon=PHOTOS[suffix];source=sources[pid]
            target=raw/f'{pid}.jpg'
            if not target.exists():raise FileNotFoundError(f'Missing licensed original {target}; restore using scripts.source_catalog_photos --download-missing')
            cutout_path=public/f'{pid}.webp'
            if args.only and pid not in args.only and cutout_path.exists():
                result=Image.open(cutout_path).convert('RGBA')
            else:
                result=cutout(target,polygon);result.save(cutout_path,lossless=True)
            # A cutout inherits the source image license; no endorsement/retail identity implied.
            photo={k:source.get(k) for k in ('title','source_url','license','license_url')}
            photo.update(author=html.unescape(re.sub('<[^>]+>','',source.get('author') or 'The Metropolitan Museum of Art')),
                media_type='real_product_photo',local_url=f'/images/fashion-fit/photos/{pid}.webp',
                original_file=f'images/licensed/{pid}.jpg',original_sha256=hashlib.sha256(target.read_bytes()).hexdigest(),
                modifications='OpenCV foreground mask, crop, resize; original garment RGB retained; no generative fill',
                polygon_normalized=polygon,match='representative_category_and_silhouette',
                match_quality='high' if suffix in ('tshirt-regular-crew','tshirt-v-neck','jacket-denim','jacket-blazer','pants-cargo','pants-jogger') else 'moderate',
                limitations='Prints, weave, small trim and fabric drape are not exact replicas of the source photo.')
            if suffix=='shirt-oxford-long-sleeve':
                photo['view']='back';photo['limitations']='Reference photo shows the back of a long-sleeve shirt; collar front, buttons and Oxford weave are not verified from this photograph.'
                display['description']+=' Ảnh tham khảo mặt sau; cấu trúc vải Oxford trong bản 3D là giả định demo.'
            texture=None
            if suffix=='shirt-oversized':
                texture=ROOT/'images/textures/relaxed-plaid.png';texture.parent.mkdir(exist_ok=True)
                # Crop actual checked fabric; no generated/inpainted photo content.
                patch=Image.open(target).crop((245,180,365,300)).resize((128,128))
                tile=Image.new('RGB',(512,640))
                for tx in range(4):
                    for ty in range(5):tile.paste(patch,(tx*128,ty*128))
                tile.save(texture)
                product['visual_material']['texture_asset']='images/textures/relaxed-plaid.png'
                photo['texture_derivation']='Repeated crop of source checked fabric; illustrative UV texture, not exact garment reconstruction.'
            if suffix=='jacket-windbreaker':
                texture=ROOT/'images/textures/windbreaker-colorblock.png';texture.parent.mkdir(exist_ok=True)
                tile=Image.new('RGB',(256,256),'#17795c');panels=ImageDraw.Draw(tile)
                panels.rectangle((0,0,133,108),fill='#203e86')
                panels.rectangle((0,0,119,94),fill='#ebe6dc')
                panels.rectangle((0,0,109,84),fill='#e23539')
                panels.rectangle((158,150,255,255),fill='#e23539')
                tile.save(texture)
                product['visual_material']['texture_asset']='images/textures/windbreaker-colorblock.png'
                photo['texture_derivation']='Authored UV color blocks using the reference green/red/blue palette. Representative panel placement; not a reconstruction or catalog photograph.'
            display.update(photo=photo,status='real_photo_representative')
            product['colors']=[dict(name=color_name,hex=color)]
            product['visual_material']['color_space']='srgb_photo_reference'
            for asset in product['garment_assets'].values():recolor_glb(ROOT/asset,pid,color,texture)
            # Retained old renders predate this color refresh and are explicitly labeled.
            credits[pid]={**photo,'preview_3d_url':f'/images/fashion-fit/collection/{pid}.png'}
            thumb=result.copy();thumb.thumbnail((230,310));x=n%6*266;y=n//6*400
            sheet.paste(thumb,(x+(266-thumb.width)//2,y+40),thumb)
        else:
            display['missing_reason']='No reviewed licensed photograph of the complete matching design is available locally. Some candidates are drawings, cropped details or have a different neckline/sleeve cut; stock downloads also returned 403. Do not substitute an incorrect garment. Render retained only as secondary preview.'
        product['catalog_presentation']=display
        report.append(dict(product_id=pid,status=display['status'],source=display.get('photo',{}).get('source_url'),
                           missing_reason=display.get('missing_reason')))
        draw.text((n%6*266+8,n//6*400+12),suffix[:31],fill='#223047')
    (PUBLIC/'photo-credits.json').write_text(json.dumps(credits,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    (ROOT/'images/catalog-photo-readiness.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    (ROOT/'assets/catalog-real-photos.jpg').parent.mkdir(exist_ok=True)
    sheet.save(ROOT/'assets/catalog-real-photos.jpg',quality=93)
    path.write_text(json.dumps(collection,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(real_photos=len(credits),pending=len(report)-len(credits),products=len(report))))


if __name__=='__main__':main()
