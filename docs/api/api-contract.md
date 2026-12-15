# API contract — M3 mock MVP v0.1

> Cập nhật bảo mật Phase 0 (2026-12-10): các route tạo/đọc/sửa body,
> try-on jobs, image jobs, Garment3D generation/artifact và asset riêng tư yêu cầu
> user đăng nhập và sở hữu tài nguyên. API JSON/ghi dùng `Authorization: Bearer`.
> GET asset binary có thể dùng HttpOnly cookie `vfit_asset_access` được cấp cùng
> access token khi login/refresh; cookie này không xác thực API ghi hoặc JSON cá nhân.
> Chưa đăng nhập trả 401; tài nguyên khác chủ hoặc dữ liệu cũ chưa có chủ trả 404.
> Catalog, health, refit catalog và fixture GLB allowlist vẫn public.
> Quyền được lưu bền vững trong `resource_owners`; không tự gán dữ liệu cũ.
> `POST /api/ar-vton/tryon` dùng auth, rate limit, validate ảnh và khóa GPU liên process;
> busy/OOM trả 503, timeout trả 504 và giữ khóa đến khi inference kết thúc.
> Cả hai prefix AI chỉ còn một implementation evaluate-fit.
> Xem [báo cáo và giới hạn triển khai](../report/phase0-security-stability.md).

Quyết định tích hợp do M3 chốt cho giai đoạn này (2026-09-28). M1, M2, M4,
M5 triển khai theo contract này, không cần chờ xác nhận để dùng mock. API hiện
không gọi MediaPipe, SMPL-X, Blender hoặc model AI. `/openapi.json` và `/docs`
được sinh từ schema thật trong `backend/schemas/`.

## 1. Quy ước chung

- Base URL local: `http://localhost:8000`. JSON UTF-8, tên trường snake_case.
- Thành công: `{"data": <payload>, "error": null}`. Lỗi HTTP:
  `{"data": null, "error": {"code": "...", "message": "...", "details": []}}`.
  Ngoại lệ: `/health` giữ nguyên `{"status":"healthy"}`; asset trả binary GLB.
- Trường nullable luôn có mặt với `null`; không dùng `0` thay cho dữ liệu chưa có.
  Request JSON fit không nhận field lạ. ID là chuỗi opaque, phân biệt hoa/thường;
  client chỉ lưu/truyền lại, không tự tạo hay parse ID.
- Body, garment, job, fit, recommendation và từng asset có `source`, `method`,
  `notes`. `source` nhận `mock | module | mixed`: fixture; module thật; hoặc kết quả
  tổng hợp còn chứa thành phần mock. `module` không đồng nghĩa với AI: `method`
  phải mô tả phương pháp thực tế. Adapter sau này giữ nguyên schema và khai báo
  provenance đúng ở từng thành phần; không được đổi mock thành module chỉ vì đổi provider.
- `confidence`: số hữu hạn trong [0,1] hoặc `null`; `score`: số hữu hạn trong
  [0,100] hoặc `null`, là điểm fit chứ không phải xác suất. Mock luôn trả cả hai
  là `null`. Module thật chỉ điền confidence khi có ý nghĩa và phương pháp đánh giá.
- M5 phải hiển thị nhãn demo khi `source=mock/mixed`, hiển thị “chưa có” cho null.
  Mock không phải số đo, khuyến nghị mua hàng hoặc đánh giá độ vừa của người dùng.

## 2. Số đo, mesh và tài sản

**Số đo JSON là cm**. `height_cm` là chiều cao đứng; `chest_cm`, `waist_cm`,
`hip_cm` là chu vi; `shoulder_width_cm` là chiều rộng giữa hai vai. Catalog áo dùng
chu vi ngực/eo/gấu `chest_cm`, `waist_cm`, `hem_cm`, chiều rộng vai và chiều dài
áo từ vai xuống gấu `length_cm`; không phải chiều ngang áo trải phẳng.

**Quyết định mesh MVP bắt buộc cho tích hợp M1/M2** (chưa có module thật để đối chiếu):

- GLB 2.0, đơn vị **mét**, hệ tọa độ tay phải; +Y lên trên, +Z phía trước cơ thể,
  +X về bên trái giải phẫu của người mẫu (bên phải màn hình khi nhìn chính diện).
- Gốc ở sàn, chính giữa hai bàn chân; đáy chân Y=0. T-pose: đứng thẳng, chân song
  song, tay duỗi ngang theo ±X, đầu nhìn +Z. Mesh garment/draped dùng cùng khung
  tọa độ với body, không tự căn giữa từng mesh trong viewer.
- Chuyển cm sang m bằng chia 100 đúng một lần tại adapter xuất mesh. M2 chuyển
  tọa độ native Blender sang khung này khi export; M5 dùng Y-up, không tự xoay lại.
- Fixture là các khối hộp ghép thành người T-pose và áo, **không** tái dựng người,
  không mô phỏng vải, không khớp số đo/size. Chiều cao hình khối cố định 1.72m.
- `Asset = {source, method, notes, format: "glb", url: "/api/assets/<name>.glb"}`.
  `Body.mesh`, `Garment.mesh`, `FitResult.assets.body_mesh/garment_mesh/tryon_mesh`
  đều là `Asset | null`. `tryon_mesh` là scene tổng hợp body + áo; M5 chọn scene
  này **hoặc** hai mesh riêng, không tải cả ba chồng nhau.
- URL tương đối tính từ **backend origin**, ví dụ
  `new URL(asset.url, API_BASE_URL).href`, không tính từ frontend origin.
- Backend chỉ phát URL khi file tồn tại và nằm trong thư mục asset cho phép.
  Hiện chỉ đăng ký `mock-body.glb`, `mock-tshirt.glb`, `mock-tryon.glb`, không có
  file ngoài hay texture từ Internet. Thiếu file => field `null`, GET asset => 404.
  Module thật phải đăng ký asset do backend quản lý trước khi phát URL.
- Tái tạo byte-for-byte: `python scripts/generate_mock_glb.py` (stdlib).
  Fixture đi kèm code; không cần chạy generator để khởi động server.

## 3. Endpoint

| Method/path | Input | Thành công |
| --- | --- | --- |
| `GET /health` | Không | 200, `{"status":"healthy"}` |
| `GET /api/garments` | Không | 200, `data: Garment[]` |
| `POST /api/tryon/analyze` | multipart `image`, `height_cm` | 200, `data: Body` |
| `POST /api/tryon/fit` | JSON `body_id`, `garment_id`, `size` | 202, `data: Job` ở pending |
| `GET /api/jobs/{job_id}` | ID nhận từ fit | 200, `data: Job` |
| `GET /api/assets/{asset_name}` | Tên GLB được đăng ký | 200, `model/gltf-binary` |

### Catalog

Một `demo-tshirt`, `category=t_shirt`, tên `Demo T-shirt (synthetic fixture)`.
`sizes` là danh sách object, không phải danh sách chuỗi; `mesh` là preview chung.

| size | chest_cm | waist_cm | hem_cm | shoulder_width_cm | length_cm |
| --- | ---: | ---: | ---: | ---: | ---: |
| S | 92 | 88 | 92 | 42 | 66 |
| M | 100 | 96 | 100 | 44 | 69 |
| L | 108 | 104 | 108 | 46 | 72 |
| XL | 116 | 112 | 116 | 48 | 75 |

Đây là chart demo, không lấy từ nhà sản xuất. File M2
`garment/size_chart/charts/shirt.json` hiện còn rỗng; mock dùng
`backend/fixtures/catalog.json` để không giả định M2 đã triển khai.

### Analyze

`Content-Type: multipart/form-data`. Field `image` là file PNG/JPEG hợp lệ có
MIME tương ứng `image/png`/`image/jpeg`, không quá 5 MiB (5×1024×1024 bytes),
không quá 16 triệu pixel. Backend kiểm tra định dạng thật, verify và decode;
không tin extension hay MIME đơn thuần. `height_cm` là số hữu hạn từ **140 đến 210**
(bao gồm hai đầu), chọn theo dải chiều cao trong tài liệu kiểm thử hiện có.
Không kiểm tra có người/toàn thân/tư thế, không sinh `NO_PERSON` trong mock.
Ảnh không được lưu xuống disk bởi ứng dụng hoặc giữ lại trong body/job store.
Multipart parser có thể dùng file tạm và giới hạn kích thước được kiểm tra sau
khi parse; deployment sau này cần giới hạn request tại proxy nếu mở ra Internet.

Ví dụ request (CMD hoặc PowerShell, sử dụng `curl.exe`):

```text
curl.exe -X POST http://localhost:8000/api/tryon/analyze -F "image=@C:\images\person.jpg;type=image/jpeg" -F "height_cm=170"
```

Response 200 (ID trong ví dụ chỉ minh họa; dùng ID thực khi gọi fit):

```json
{
  "data": {
    "source": "mock",
    "method": "fixed_demo_measurements",
    "notes": [
      "height_cm is user supplied; other measurements are fixed synthetic fixtures.",
      "No person detection, image-based measurement, or AI inference is performed."
    ],
    "body_id": "body_example",
    "measurements": {"height_cm": 170, "chest_cm": 96, "waist_cm": 80, "hip_cm": 98, "shoulder_width_cm": 44},
    "confidence": null,
    "mesh": {
      "source": "mock", "method": "box_geometry_fixture", "format": "glb",
      "url": "/api/assets/mock-body.glb",
      "notes": [
        "Synthetic boxes for viewer integration only; not a reconstructed or draped mesh.",
        "Geometry is fixed and does not represent measurements or selected size."
      ]
    }
  },
  "error": null
}
```

`height_cm` chỉ echo giá trị do người dùng khai báo. Bốn số đo còn lại cố định cho
mọi ảnh/chiều cao; chúng **không được tính từ ảnh hoặc suy ra từ chiều cao**.
Mỗi analyze thành công tạo body ID mới; metadata body mock được lưu trong PostgreSQL.

### Fit và job

Request JSON:

```json
{"body_id":"body_example","garment_id":"demo-tshirt","size":"M"}
```

Size phân biệt hoa/thường, nhận S/M/L/XL và phải tồn tại trong chart garment.
Body phải được tạo bởi analyze và còn trong PostgreSQL. Sai input không tạo job.
Response 202:

```json
{
  "data": {
    "source": "mock", "method": "in_process_job",
    "notes": ["Job state is persisted; execution uses in-process BackgroundTasks."],
    "job_id": "job_example", "status": "pending",
    "request": {"body_id":"body_example","garment_id":"demo-tshirt","size":"M"},
    "result": null, "error": null
  },
  "error": null
}
```

State machine: `pending -> running -> completed | failed`. Trạng thái, kết quả, lỗi,
thời điểm tạo/bắt đầu/kết thúc và step log được lưu trong PostgreSQL. Job đã hoàn tất
tra cứu được sau restart; tác vụ đang chạy không tự tiếp tục sau khi tiến trình chết.
Không sleep giả,
không retry/cancel/progress phần trăm; POST lặp tạo job mới. `BackgroundTasks`
chạy sau khi trả response. Mock nhanh nên có thể không quan sát được running
khi poll; `pending` trong response tạo job là snapshot không thay đổi.

| Job.status | Job.result | Job.error | HTTP khi GET job |
| --- | --- | --- | --- |
| pending | null | null | 200 |
| running | null | null | 200 |
| completed | FitResult | null | 200 |
| failed | null | Error | 200 |

Running response giữ đủ mọi field như pending, chỉ thay `status` thành `running`.
`request` luôn là input đã chấp nhận. GET thành công có `error` ngoài cùng là null,
kể cả job failed; lỗi xử lý ở `data.error`. Job không tồn tại trả HTTP 404.

`data.result` của completed có cấu trúc đầy đủ như ví dụ sau (nằm trong Job ở trên):

```json
{
  "source": "mock", "method": "fixed_demo_fit",
  "notes": ["Labels are scripted by size for UI testing; not an actual fit evaluation."],
  "body_id": "body_example", "garment_id": "demo-tshirt", "size": "M",
  "recommendation": {
    "source": "mock", "method": "fixed_demo_recommendation",
    "notes": ["Always M for the demo; not a personalized recommendation."],
    "size": "M", "confidence": null
  },
  "overall": {
    "source": "mock", "method": "fixed_demo_fit",
    "notes": ["Labels are scripted by size for UI testing; not an actual fit evaluation."],
    "score": null, "label": "good", "confidence": null
  },
  "regions": [
    {"region":"chest","source":"mock","method":"fixed_demo_fit","notes":["Labels are scripted by size for UI testing; not an actual fit evaluation."],"score":null,"label":"good","confidence":null},
    {"region":"waist","source":"mock","method":"fixed_demo_fit","notes":["Labels are scripted by size for UI testing; not an actual fit evaluation."],"score":null,"label":"good","confidence":null},
    {"region":"hip","source":"mock","method":"fixed_demo_fit","notes":["Labels are scripted by size for UI testing; not an actual fit evaluation."],"score":null,"label":"good","confidence":null},
    {"region":"shoulder","source":"mock","method":"fixed_demo_fit","notes":["Labels are scripted by size for UI testing; not an actual fit evaluation."],"score":null,"label":"good","confidence":null}
  ],
  "assets": {
    "body_mesh": {"source":"mock","method":"box_geometry_fixture","notes":["Synthetic boxes for viewer integration only; not a reconstructed or draped mesh.","Geometry is fixed and does not represent measurements or selected size."],"format":"glb","url":"/api/assets/mock-body.glb"},
    "garment_mesh": {"source":"mock","method":"box_geometry_fixture","notes":["Synthetic boxes for viewer integration only; not a reconstructed or draped mesh.","Geometry is fixed and does not represent measurements or selected size."],"format":"glb","url":"/api/assets/mock-tshirt.glb"},
    "tryon_mesh": {"source":"mock","method":"box_geometry_fixture","notes":["Synthetic boxes for viewer integration only; not a reconstructed or draped mesh.","Geometry is fixed and does not represent measurements or selected size."],"format":"glb","url":"/api/assets/mock-tryon.glb"}
  }
}
```

Mock luôn recommend M, size S có label tight, M good, L/XL loose; mọi vùng nhận
cùng label demo. Enum chung `tight | good | loose | unknown`; vùng chuẩn
`chest | waist | hip | shoulder`, client map theo `region`, không theo index.
Module thật trả `unknown`/null nếu không đánh giá được vùng; recommendation.size
có thể null nếu chưa khuyến nghị được. Không có heatmap/per-vertex metric trong MVP;
đây là hạng mục bổ sung sau, không ngụ ý đã đáp ứng FIT-06/AI-07 của tài liệu M4.

Failed response (test thay provider để gây lỗi; không có endpoint cố tình làm job fail):

```json
{
  "data": {
    "source": "mock", "method": "in_process_job",
    "notes": ["Job state is persisted; execution uses in-process BackgroundTasks."],
    "job_id": "job_example", "status": "failed",
    "request": {"body_id":"body_example","garment_id":"demo-tshirt","size":"M"},
    "result": null,
    "error": {"code":"PROCESSING_FAILED","message":"Try-on processing failed","details":[]}
  },
  "error": null
}
```

## 4. Lỗi

| HTTP | code | Điều kiện |
| --- | --- | --- |
| 400 | INVALID_IMAGE | Rỗng, hỏng, giả ảnh hoặc nội dung khác MIME |
| 413 | IMAGE_TOO_LARGE | Quá 5 MiB hoặc quá giới hạn pixel |
| 415 | UNSUPPORTED_IMAGE_TYPE | MIME khác PNG/JPEG |
| 422 | VALIDATION_ERROR | Thiếu field, JSON hỏng, chiều cao ngoài dải, size sai enum, field JSON fit lạ |
| 422 | SIZE_NOT_AVAILABLE | Size thuộc enum nhưng garment không hỗ trợ |
| 404 | BODY_NOT_FOUND / GARMENT_NOT_FOUND / JOB_NOT_FOUND | ID không tồn tại |
| 404 | ASSET_NOT_FOUND | Asset chưa đăng ký, thiếu file hoặc đường dẫn không an toàn |
| 404 | NOT_FOUND | Route không tồn tại |
| 500 | INTERNAL_ERROR | Lỗi API không dự kiến; không lộ nội bộ |
| 200 (job failed) | PROCESSING_FAILED | Lỗi provider trong background, nằm ở data.error |

HTTP error khác do framework dùng `HTTP_ERROR`. CORS preflight do middleware xử
lý riêng, không dùng JSON envelope. `details` là danh sách `{field, message}`,
rỗng với lỗi nghiệp vụ; validation dùng field path như `body.height_cm`.
Client xử lý theo code/status, không so khớp message vốn có thể đổi theo thư viện.

Ví dụ request `{"body_id":"missing","garment_id":"demo-tshirt","size":"M"}`
trả 404:

```json
{"data":null,"error":{"code":"BODY_NOT_FOUND","message":"Body not found; submit analyze again","details":[]}}
```

## 5. Vận hành và bàn giao module

- Một process/worker, không DB/Redis/Celery/tài khoản. Restart hoặc reload làm mất
  toàn bộ body/job; khi nhận 404, M5 chạy analyze rồi fit lại. Store chưa có TTL,
  chỉ phục vụ local MVP, không phù hợp chạy dài hạn hay chia nhiều workers.
- CORS mặc định chỉ localhost/127.0.0.1 cổng 5173 và 3000; không credentials,
  chỉ GET/POST, header Content-Type. Biến môi trường `CORS_ORIGINS` là danh sách
  origin phân tách bằng dấu phẩy; không wildcard. Vite đổi port thì cấu hình lại.
- `TryOnProvider` ở `backend/services/orchestrator.py` định nghĩa ranh giới typed:
  `garments() -> list[GarmentSchema]`, `analyze(image: bytes, height_cm: float) -> BodySchema`,
  `fit(body, garment, request) -> FitResultSchema`. `create_app(provider=...)` là
  seam tích hợp/test. Runtime hiện chỉ dùng MockProvider; chưa có chế độ real khả dụng.
- **M1 nhận:** field số đo, dải chiều cao, byte ảnh đã validate, mesh frame/T-pose;
  trả body ID, measurements, provenance, confidence có ý nghĩa hoặc null và asset đã đăng ký.
- **M2 nhận:** garment ID/chart S–XL, body cùng hệ trục/đơn vị, requested size;
  cung cấp catalog và GLB garment/draped. Không trả đường dẫn disk ra API.
- **M4 nhận:** body/garment, size, mesh đã chuẩn hóa; trả recommendation, overall,
  bốn vùng cùng enum lower-case, score/confidence/provenance. Adapter map nhãn
  TIGHT/GOOD/LOOSE trong tài liệu cũ sang tight/good/loose của API.
- **M5 nhận:** base URL, multipart analyze, envelope, polling state machine,
  URL asset theo backend origin, null/source semantics. Gửi FormData không tự
  đặt Content-Type để browser thêm boundary; dừng poll ở completed/failed,
  có timeout phía UI; server chưa có timeout/cancel job.
- `shared/interfaces/*` vẫn là placeholder của repo. Contract MVP đã thực thi
  tại backend schemas/provider, không coi các interface rỗng là module đã sẵn sàng.
- Type frontend cũ `error?: string` không khớp lỗi object nên chỉ cập nhật
  `frontend/src/api/types.ts` cho envelope; không xây client, hooks hay giao diện.
- Thay từng provider không đổi field/schema frontend. Thay đổi phá vỡ contract
  cần version mới; không lén đổi đơn vị, nghĩa score, hay enum.

## Garment 3D trên backend chính

`backend.main:app` phục vụ thêm các route `/garment3d/...` trên cùng origin với
`/api/...`. Client tạo trang phục gọi `POST /garment3d/generations`, poll
`GET /garment3d/jobs/{job_id}`, rồi lấy generation và asset theo URL trả về.
Garment 3D là sub-app với contract response riêng; envelope `data/error` ở các
route `/api/...` phía trên không áp dụng cho namespace này. Xem
`backend/garment3d/README.md` và Swagger UI tại `/garment3d/docs`.

## 6. Luồng ảnh trang phục + body MPFB (v0.2, cần nghiệm thu thực tế)

Luồng này tách khỏi `/api/tryon/fit` mock. `POST /api/body-builder/generate`
tạo body MPFB; khi job hoàn tất, response có `body_id` và GLB được đăng ký tại
`/api/assets/body-<body_id>.glb`. `GET /api/body-builder/bodies/{body_id}` lấy lại
body đã tạo sau khi API khởi động lại. `PUT /api/body-builder/bodies/{body_id}`
cập nhật thông số và dựng lại asset dưới cùng `body_id`. `parameters` gồm
`measurements_cm` (rộng vai, vòng ngực/eo/mông và dài chân trong, cm) cùng các
thông số hình thể khác. Số đo nhập tay được ánh xạ gần đúng vào morph MPFB;
chúng không phải số đo được suy ra hoặc xác minh từ ảnh.

`POST /api/tryon/image-jobs` nhận multipart:

| Field | Yêu cầu | Ý nghĩa |
| --- | --- | --- |
| `body_id` | bắt buộc | ID của body MPFB đã hoàn tất và còn GLB trong kho quản lý |
| `garments_json` | multipart, tối đa 2 món | Danh sách item `{slot, garment_type, reference_value_cm, fit_mode, ease_cm, garment_measurements_cm}`. Slot: `upper`, `lower`, `onepiece`; outfit ghép áo với quần/váy hoặc dùng một món liền thân |
| `garment_{index}_front` | bắt buộc mỗi món | ảnh mặt trước JPG/PNG/WebP |
| `garment_{index}_back` | tùy chọn mỗi món | ảnh mặt sau JPG/PNG/WebP; giao diện không yêu cầu ảnh trái/phải |
| `simulate_cloth` | mặc định `false` | `true` hiện trả lỗi job `SIMULATION_UNAVAILABLE`; solver chưa hiệu chuẩn |

`fit_mode=auto` (mặc định) dùng số đo body đã lưu và `ease_cm` (0–20, mặc định
4 cm) để co/giãn profile ngang từng vùng áo hoặc quần. `fit_mode=measurements`
nhận số đo vòng quanh trang phục bằng cm trong `garment_measurements_cm`:
áo cần `chest_circumference_cm` (eo/gấu tùy chọn); quần/váy cần
`waist_circumference_cm` và `hip_circumference_cm`. Các giá trị là chu vi thật,
không phải chiều ngang áo trải phẳng. Với shell dựng từ ảnh, M2 dùng xấp xỉ
40% chu vi làm bề rộng dây cung nhìn chính diện rồi chiếu bề mặt ra ngoài body.
Đây là chỉnh hình học tham khảo, không phải rập may hay mô phỏng vải; sai khác
quá lớn bị từ chối thay vì tự scale mạnh.

Mỗi ảnh tối đa 10 MiB và 16 triệu pixel. Backend kiểm tra MIME, định dạng thực,
khả năng giải mã; BMP không được nhận ở endpoint này. Ảnh gốc được lưu dưới
`data/assets/image_tryon/<job_id>/inputs/`, không có URL công khai. Body không
tồn tại hoặc GLB mất trả 404. Ảnh sai định dạng trả 400/415; ảnh quá lớn trả 413.
Chỉ sau khi file ảnh và bản ghi job/asset đã lưu, API mới trả 202.

Response dùng envelope `data/error` chung. `data` là `ImageTryOnJob` với
`job_id`, `status`, `attempt_count`, `request`, `result`, `error`. `request` không
chứa đường dẫn file nội bộ. `GET /api/tryon/image-jobs/{job_id}` cho polling:
`pending → running → completed | failed`. Kết quả completed có `source`,
`method`, `notes`, `body_id`, `garment_type`, `garments`, `tryon_mesh`,
`simulation_ran`, `penetration_fraction`, `placement`, `warnings`,
`reconstruction`. `garments` mô tả từng món; `reconstruction.garments` chứa
thông tin dựng hình và chế độ căn của từng món. `auto` dùng số đo body cùng độ
dư; `measurements` dùng chu vi trang phục người dùng nhập. Tỷ lệ dây cung là
xấp xỉ trên shell 2D/ảnh. Loại trang phục do người dùng chọn, chưa có
bộ phân loại tự động. `tryon_mesh`
là một `Asset` GLB tại `/api/assets/tryon-<job_id>.glb` và là asset duy nhất
viewer cần tải cho cảnh kết quả. Phép ghép là tĩnh, chưa chạy solver mô phỏng vải.
Job failed giữ `result=null`, `error` có
`code/message/details`; không phát URL GLB khi chưa có file hợp lệ.

Worker riêng dùng bảng PostgreSQL `image_tryon_jobs` như hàng đợi bền vững,
claim có lease 15 phút và tối đa 2 lần sau khi worker mất giữa chừng. Nó dùng
pipeline local parametric hiện có của M2, yêu cầu `fit_ready=true` với kích thước
thật, sau đó Blender căn profile ngang theo chu vi body/trang phục và ghép trong
hệ mét, Y-up, +Z forward. Mesh được chiếu ra ngoài body với khoảng hở 1 cm; căn
quá mức hoặc xuyên mesh nghiêm trọng làm job fail. Đây là cảnh thử tĩnh, chưa
có rập may, rig động, mô phỏng vải, điểm fit hay gợi ý size.
Texture và material phải có mặt trong GLB cuối; mất chúng làm job fail. File GLB
và metadata job còn truy xuất được sau khi API khởi động lại nếu PostgreSQL và
`data/assets/` vẫn được giữ. Người vận hành phải chạy worker riêng:

```powershell
# Sau khi PostgreSQL hoạt động, migration đã chạy và BLENDER_PATH trỏ tới Blender có MPFB2:
python -m backend.workers.image_tryon
```

Luồng này chưa được xác nhận bằng Blender/PostgreSQL thật trong đợt sửa mã này.

## Body-builder: mốc A, native MPFB refit

Phạm vi bổ sung: `/api/body-builder`, không đổi contract `/api/tryon` mock.
Các thay đổi dưới đã có code; chưa chạy acceptance với Blender/assets thật.

- `GET /api/body-builder/garments`: envelope `data: list`, `error: null`;
  mỗi item có `id`, `name`, `category`, `sizes`, `assets`, `license`, `source`,
  `available`, `error_code`, `mode`, `size_chart_verified`; không trả đường dẫn disk.
- Body mới xuất GLB và lưu thêm scene `.blend` MPFB gốc phía server trước bake/mask.
  Scene không được cung cấp qua URL.
- Clothing dùng catalog MHCLO sẽ refit theo body MPFB; hàng reference GLTF chỉ
  căn chỉnh theo tư thế tham chiếu. `color_hex` không tint chất liệu gốc.
- Size M trong catalog là nhãn thử nghiệm, chưa có size chart đã xác thực hoặc
  mô phỏng vải/đánh giá độ vừa. `source` mô tả provenance của pipeline, không
  chứng minh chất lượng hoặc độ vừa.
- Job body-builder vẫn lưu trong RAM; restart backend làm mất trạng thái job.
  Scene/report trên disk không có nghĩa job được phục hồi.

Chi tiết catalog, cài asset và quy trình vận hành:
[mpfb-refit-milestone-a.md](../development/mpfb-refit-milestone-a.md).


## Tích hợp fit sản phẩm — 2026-12-04

- POST /api/fit/evaluate nhận body_id, product_id, size và garment_job_id tùy chọn. Backend đọc body measurements từ bản ghi MPFB và bảng size từ products. Dữ liệu thiếu trả 422, sản phẩm ngoài database chưa được đánh giá theo số đo.
- Response data chứa fit_score, fit_class, body_measurements, garment_specs, region_evaluations, diagnostics, source=module, method=product_measurements và notes. Điểm số đo dùng độ dôi và độ co giãn, không có coverage giả định.
- garment_job_id phải là clothing job thuộc đúng body và source=module. geometry chứa kết quả GeometryFitEvaluator trên các primitive VTO_GARMENT_ đã xuất với transform thế giới. Khi geometry chưa khả dụng, geometry_unavailable giải thích trạng thái và kết quả số đo vẫn được trả.
- POST /api/fit/geometry nhận body_id và asset_name của image try-on đã đăng ký thuộc body đó. Trả đánh giá hình học cảnh xuất cùng heatmap theo đỉnh. Primitive mapping gồm node, offset, vertex_count. Cảnh cũ thiếu định danh cần được tạo lại.
- Body/garment dùng mét, Y-up, +Z forward. Số đo API dùng cm. Đánh giá geometry áp dụng tư thế xuất model. Body-refit chưa xác nhận kích thước thương mại theo size hoặc lực căng vải.
- /api/v1/ai/evaluate-fit chỉ còn một route, dùng chung bộ đánh giá số đo có validation. /api/tryon/analyze và /api/tryon/fit là legacy mock. Phòng thử đồ chính gọi /api/fit.
- Frontend lưu fitMethod và điểm backend vào lịch sử. Điểm cũ thiếu provenance bị loại bỏ khi đọc. Bề mặt heatmap chỉ nhận dữ liệu khoảng cách khớp số đỉnh, pin vùng thể hiện so sánh số đo.


## Fit cho trang phục khách cung cấp — 2026-12-04

- POST /api/fit/external nhận body_id, category, size, size_chart tùy chọn và stretch_factor tùy chọn. Số đo body đọc từ bản ghi body.
- Khi có size_chart dùng đúng chart khách cung cấp và size đã chọn; chart rỗng hoặc thiếu size trả 422. Khi không có chart, dùng file chart của M2 theo category, gồm tshirt/t_shirt, shirt và pants/trousers. Category hoặc size chưa có chart trả 422. API chưa tự nhận diện brand để chọn chart.
- Body áo cần ngực, eo, rộng vai; chart áo cần cùng trường. Body quần và chart quần cần eo, hông. Dữ liệu dùng cm và kích thước thành phẩm. Ưu tiên fit số đo; geometry là kết quả bổ sung nếu asset sẵn sàng.
- Response chart.source là customer, category_default hoặc product. Chart mặc định có SHA-256 trong chart.version. Product verified=null cho biết nguồn chart trong DB chưa được đối chiếu. Khi khách chưa cung cấp stretch_factor, phép tính dùng 1.0 và công bố giả định.
- Trang tạo garment cho phép nhập số đo của size đang chọn hoặc để trống để dùng chart chung. Số đo do khách cung cấp hiện lưu trong dữ liệu garment tại trình duyệt, chưa lưu thành bản ghi trong DB.


## Snapshot kết quả fit

- Các API /api/fit/evaluate và /api/fit/external lưu mỗi lần đánh giá thành công vào fit_assessments. Response có assessment_id. GET /api/fit/assessments/{assessment_id} trả snapshot input và kết quả, cùng version measurement_rules_v1.
- Snapshot gồm số đo body, bảng size đã dùng, category, size, stretch đầu vào và nguồn chart. Geometry/heatmap không lưu trong snapshot.
- /api/fit/external nhận chart_product_id để chọn chart sản phẩm DB làm tham khảo. chart_product_id và size_chart không được gửi cùng lúc; category phải khớp. Source là product_reference và tình trạng xác minh chưa xác định.
- Trang garment hỗ trợ nhập số đo cho nhiều size hoặc chọn sản phẩm catalog. Kết quả theo chart tham khảo không khẳng định ảnh được tải lên chính là sản phẩm đó.
- Database hiện không có cơ chế xác thực người dùng thật, vì vậy quyền truy cập assessment kế thừa mô hình truy cập hiện tại của backend.

- Startup seed thêm sản phẩm chưa có, giữ nguyên dữ liệu sản phẩm đã tồn tại. Lệnh seed trực tiếp vẫn có thể cập nhật bản ghi hiện có.
