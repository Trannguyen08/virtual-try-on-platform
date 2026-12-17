# Fashion Fit dataset

## Current collection and real catalog photographs (2026-12-10)

The active `collection.json` contains 24 designs / 144 sizes. `scripts.seed_fit_demo`
publishes this collection when present; the older 12-product instructions below
describe the retained historical dataset, not the active catalog.

20 designs have reviewed real photographs under open licenses. Four designs
(Slim, Cuban and Mandarin shirts, and the short-sleeve raglan T-shirt) still await matching downloadable
licensed photos: acceptance of **24 real product photographs is not complete**.
Those cards show an explicit waiting image; Blender renders are secondary previews.
`images/catalog-photo-readiness.json` records each product's status.

- `images/licensed/`: retained source photographs; no generated garment pixels.
- `images/licensed-photos.json`: original source pages, authors, URLs and licenses.
- `collection.json` → `catalog_presentation`: natural display names, demo prices,
  source provenance, foreground polygons, match quality and limitations.
- `frontend/public/images/fashion-fit/photos/`: transparent local WebP cutouts.
- `frontend/public/images/fashion-fit/photo-credits.json`: attribution and licenses
  distributed with each image, including ShareAlike where applicable.

Regenerate masks locally with `python -m scripts.prepare_real_catalog`; publish
using `python -m scripts.publish_fashion_collection` (or `scripts.seed_fit_demo`).
Only `python -m scripts.source_catalog_photos --download-missing` accesses source
URLs if originals are missing; it stops on rate limits rather than bypassing them.

Product brand remains **VTO Studio**. Source-photo brands are not claimed as the
manufacturer of the synthetic size chart, fabric profile or representative mesh.
Photo prints, weave and some trims are not reproduced exactly in the 3D assets.
120 GLBs received material-color changes (six also use a photo-derived plaid texture,
six use authored color blocks based on the windbreaker reference palette); all 144 meshes keep their positions,
rigs and size charts. The retained secondary renders predate this color refresh.
The Oxford reference is explicitly a back-view photograph; it does not verify the
front construction or Oxford weave. It is not represented as an official SKU.
Refit identity includes visual material settings and texture file contents, so a
texture replacement at the same path invalidates the cached worn asset.

## Hybrid Fit demo

Run `python -m scripts.seed_fit_demo` to publish the original charts and generated demo supplements. The seed preserves source measurements, adds missing dimensions under `demo_synthetic`, grades missing alpha sizes when possible, and adds one explicitly synthetic fabric profile per product. Fiber composition and GSM are taken from the dataset when available. Physical fabric properties are demo inputs. Product photo and 3D template metadata remain independent of the Fit measurements.

Run `python -m ai.training.train_hybrid_fit` to reproduce `hybrid_fit.joblib` and `hybrid_fit.metrics.json`. The artifact bundles a dictionary vectorizer and two trained Random Forests. Request `use_body_model: true` to enable stored Body Builder measurements and Hybrid Fit on the existing product and external endpoints. The comparison endpoint is `POST /api/fit/v2/compare`.

`products[].asset_3d_id` links each Fit product to an available MakeHuman garment
template. `asset_3d_status=representative_template` means this is a 3D preview,
not a mesh of the actual product. The 3D catalog currently has only size M;
Fit scores and recommendations still use each product's own size measurements.
The seed synchronizes this link, gender, image URL, and known main/shell fiber
composition to `products` in PostgreSQL. Unknown fields remain unknown.

`dataset.json` là đầu vào staging hợp nhất cho 12 sản phẩm và 62 size. `manifests.json` chứa protocol và số đo để publish từng sản phẩm. Tám sản phẩm có catalog ID bắt đầu `demo-` là dữ liệu synthetic. Script seed gắn nhãn `[DEMO]`, `data_origin=demo_synthetic` và API trả `chart.verified=false` cho nhóm này.

Trên database mới đã chạy Alembic `head`, từ thư mục gốc repository chạy:

```powershell
.venv/Scripts/python.exe -m scripts.seed_fit_demo
```

Script import 12 sản phẩm và 62 size rồi publish cả 12 manifest. Chạy lại giữ nguyên số lượng. Dataset này phục vụ kiểm thử chức năng Fit. Không chứa số liệu hiệu chỉnh thực nghiệm về vải.

`products[].image_url` dùng ảnh riêng cho từng sản phẩm. `image_status=source_product_photo` chỉ ảnh lấy từ trang sản phẩm, còn `illustrative_local_asset` chỉ ảnh minh họa trong thư viện của ứng dụng. Script seed đồng bộ URL ảnh vào bảng `products` khi chạy lại. Ảnh từ trang ngoài cần kết nối mạng khi xem trên trình duyệt.

## Processed product image

`v5-kotn-memphis-light-wash` uses a transparent pants-only preview segmented from the existing Kotn product photo. The source is retained at `data/fashion_fit/images/raw/kotn-memphis-source.jpg`; the original photo URL is stored as `source_image_url`. Regenerate the demo cutout with `.venv/Scripts/python.exe scripts/process_fit_product_images.py`. This uses a source-specific color/region mask, not a general garment-segmentation model. The shirt obscures the top of the waistband in the source, so the preview does not reconstruct hidden pixels and is not suitable as a garment-reconstruction input.

## Processed product previews

The image files in `frontend/public/images/fashion-fit/` are generated once from the source photos retained in `data/fashion_fit/images/raw/`. The two isolated True pants photos and Proper Cloth jacket use transparent PNG cutouts. Kotn's source photo includes a shirt and shoes, so its source-specific color mask creates a pants-only demo cutout; the waistband hidden under the shirt is not reconstructed. DOCAS image URLs could not be fetched from the current environment, and Aylora, Albino, SERATHINAN, and Coolmate source photos show a person or other garments, so their catalog cards use explicitly labeled category-correct SVG illustrations. These SVGs are for catalog display and are not source photos or garment-generation inputs.

Regenerate processed previews with `.venv/Scripts/python.exe scripts/process_fit_product_images.py`. The seed copies the dataset's selected `image_url` and product color to PostgreSQL. It no longer replaces demo product images with MakeHuman template thumbnails. Original source URLs are kept as `source_image_url`; unavailable/mixed sources are documented by `image_status`.
