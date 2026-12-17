# Phân Tích Hiện Trạng & Thiếu Sót Hệ Thống (E-Commerce + Core Virtual Try-On)

> **Ngày đánh giá:** 2026-12-10  
> **Phạm vi rà soát:** Toàn bộ codebase (M1 `body/`, M2 `garment/`, M3 `backend/`, M4 `fit/` & `ai/`, M5 `frontend/`, `shared/`, `tests/`, `docs/`).  
> **Định hướng mục tiêu:** Xây dựng **Nền tảng Thương mại Điện tử thời trang** với tính năng cốt lõi là **Mặc đồ Online (Virtual Try-On & AI Fit)**.  
> **Phương pháp:** Đọc tĩnh mã nguồn, schema DB, API router, UI và bộ kiểm thử hiện có.

---

## 1. Tóm tắt điều hành (Executive Summary)

Ở thời điểm hiện tại, dự án đã vượt xa mốc "Mock MVP" được mô tả trong [README.md](../README.md) và [project-overview.md](./project-overview.md) (hai tài liệu này đã lỗi thời so với mã nguồn thực tế). Tuy nhiên, xét đúng theo định hướng **Sàn Thương mại Điện tử + Mặc đồ Online**, hệ thống hiện là một **Prototype kỹ thuật trình diễn thử đồ 3D/AR/AI kèm hệ thống xác thực người dùng tốt**, chứ chưa hoàn chỉnh về cả lõi giao dịch thương mại lẫn sự liền mạch của lõi thử đồ.

### Bảng ma trận hiện trạng theo phân hệ

| Phân hệ | Đã có (Chạy thật) | Đang là Xấp xỉ / Heuristic | Vẫn Mock / Thiếu / Bị ngắt kết nối |
| :--- | :--- | :--- | :--- |
| **Auth & Security** | Đăng ký OTP SMTP, Login + khóa tài khoản lũy tiến, JWT + Refresh token rotation, Google OAuth 2.0, Profile, Admin quản lý user & audit log (`backend/api/auth.py`). | Rate limit lưu RAM cục bộ; Redis chỉ cache 30 giây cho thống kê Admin. | Chưa có vai trò `seller`/`merchant`; toàn bộ API Try-On/Body/Asset chưa gắn `user_id` hay kiểm tra quyền sở hữu. |
| **E-Commerce** | 21 sản phẩm thương mại seed trong PostgreSQL (`backend/db/seed_products.py`), API liệt kê/chi tiết sản phẩm, giao diện Home/Catalog/Modal chi tiết, gợi ý phối đồ phía client. | Tìm kiếm, lọc, sắp xếp và phối đồ xử lý phía Frontend; `size_chart` & màu/size lưu JSON phẳng. | **Thiếu toàn bộ lõi giao dịch:** Giỏ hàng thật, Checkout, Địa chỉ giao hàng, Thanh toán, Đơn hàng, SKU/Tồn kho, Đánh giá thật, Admin CMS sản phẩm/đơn hàng. |
| **M1 — Body 3D** | Dựng body 3D bằng Blender MPFB2 từ thông số người dùng nhập tay (`body/estimation/blender_body.py`). | Ánh xạ 5 số đo cm sang MPFB morph bằng công thức nội suy tuyến tính ước lượng. | **Chưa có dựng body từ ảnh thật** (không có MediaPipe/SMPL-X; `body/preprocessing/` và `body/measurement/` là file rỗng 0 byte). |
| **M2 — Garment & Try-On** | Refit MakeHuman (`mhclo`), dựng vỏ 2.5D từ ảnh (`garment/reconstruction/local_pipeline.py`), ghép tĩnh tối đa 2 món (`compose_tryon.py`), AR webcam 2.5D + CatVTON local (`ar_vton_service.py`). | Ghép vỏ ảnh phẳng co giãn theo chu vi ngang (khoảng hở cố định 1 cm); catalog MPFB chỉ có duy nhất size `"M"`. | **Không có Cloth Simulation trên luồng live** (`--simulate-cloth` bị chặn); `/api/tryon/fit` vẫn 100% Mock; luồng Image Try-On bị ngắt khỏi UI chính. |
| **M4 — Fit & AI** | API tư vấn size động, tính Fit Score hàng loạt, ánh xạ size chéo, AI Stylist chatbot (Gemini) (`ai/api/router.py`). | Toàn bộ API live chạy công thức giải tích/heuristic (`DynamicSizeAdvisor`), chưa dùng model học máy. | Engine hình học 3D (`fit/`) và các model ML/Random Forest (`ai/models/`) **chưa nối vào luồng thử đồ live**; chưa có dataset/weights đã huấn luyện trong repo. |
| **M5 — Frontend** | React 18 + TypeScript + Three.js (`OutfitViewer`, `Garment360Viewer`, `ArLiveTryOnPage`), luồng Auth/Profile/Admin. | Heatmap 3D tự trừ số đo bảng size trên client; lịch sử thử đồ lưu `sessionStorage` 5 phút. | Không dùng thư viện router/state cache, 0 test tự động, bundle lớn (> 500 kB), nhiều trang/nút bị mồ côi hoặc có bug hiển thị. |

---

## 2. Kiến trúc hiện tại & Tình trạng phân mảnh

Một vấn đề kiến trúc lớn hiện nay là hệ thống phát triển thêm nhiều nhánh thử nghiệm mà chưa hợp nhất, dẫn tới **5 pipeline thử đồ song song**, **3 nơi lưu trữ trạng thái** (PostgreSQL + SQLite `garment3d.sqlite3` + RAM `BlenderBodyJobs`) và **các trang bị ngắt kết nối với nhau**:

```mermaid
flowchart LR
    UI["Frontend (React + Three.js)"]

    UI -->|"/api/auth/*"| AUTH["Auth & Admin Security\n(PostgreSQL + Redis Cache)"]
    UI -->|"/api/v1/products"| PROD["Products Catalog (Read-only)\n21 sản phẩm seed lại mỗi startup"]
    UI -->|"/api/v1/ai/*"| AI["M4 Heuristic Size Advisor\n& Gemini Stylist Chat"]

    UI -->|"/api/body-builder/*"| P2["Luồng 2: Blender MPFB2\n(Job trong RAM, size M only)"]
    UI -->|"/api/ar-vton/*"| P5["Luồng 5: AR Webcam + CatVTON\n(Sync GPU, 5 áo + 3 quần hardcode)"]
    UI -.->|"Không có link trên Navbar"| P4["Luồng 4: /garment3d Studio\n(SQLite riêng)"]

    P1["Luồng 1: /api/tryon/*\n(100% Mock Provider)"]
    P3["Luồng 3: /api/tryon/image-jobs\n(Queue PG + Worker thật,\nnhưng ImageTryOnPage bị mồ côi)"]

    FIT["M4 3D Fit Engine (fit/)\n& ML/RF Models\n(Chỉ chạy trong Unit Test)"]
```

---

## 3. Phân tích thiếu sót Mảng 1: Thương mại Điện tử (E-Commerce)

Nếu định hướng sản phẩm là **nền tảng thương mại điện tử**, mảng này hiện mới dừng ở tầng **trưng bày danh mục (Showcase)** (~15–20% mức tối thiểu của một sàn TMĐT).

### 3.1. Thiếu toàn bộ lõi giao dịch mua bán (Checkout Funnel)
- **Giỏ hàng (Cart) chưa tồn tại thật:**
  - Nút *"Thêm vào giỏ"* trong `frontend/src/components/catalog/ProductDetailModal.tsx` chỉ đổi trạng thái cục bộ (`addedToCart`) và bật thông báo toast; `toggleCart()` trong `historyStorage.ts` không được dùng.
  - Backend chưa có bảng `carts`, `cart_items` hay API quản lý giỏ hàng (kể cả gộp giỏ khách vãng lai sau khi đăng nhập).
- **Thiếu hoàn toàn các bước chốt đơn & hậu mãi:**
  - **Địa chỉ giao hàng (`user_addresses`):** quản lý nhiều địa chỉ, chọn mặc định.
  - **Checkout & Vận chuyển:** tính phí ship, áp mã giảm giá / voucher / chương trình khuyến mãi.
  - **Thanh toán (`payments`):** tích hợp COD và ít nhất 1 cổng thanh toán (VNPay / MoMo / Stripe sandbox), xử lý webhook, idempotency và hoàn tiền.
  - **Đơn hàng (`orders`, `order_items`, `order_status_history`):** theo dõi trạng thái (`pending → confirmed → packing → shipping → delivered / cancelled / returned`), hủy đơn, yêu cầu đổi trả size, hóa đơn.

### 3.2. Mô hình Sản phẩm, SKU & Kho hàng còn quá sơ khai
- **Thiếu bảng Biến thể / SKU (`product_variants`):** Bảng `products` (`backend/db/models.py`) hiện chỉ lưu `available_sizes` và `colors` dưới dạng mảng JSON phẳng. Chưa thể quản lý tồn kho, giá bán hoặc ảnh riêng cho từng cặp `(size, màu)`.
- **Không có quản lý tồn kho (Inventory):** Không có `stock_quantity`, không trừ kho khi đặt hàng, không khóa giữ hàng (reservation) khi thanh toán, không cảnh báo hết hàng theo size.
- **Seed dữ liệu ghi đè mỗi lần khởi động:** `backend/main.py` gọi `seed_products()` ở mỗi lần startup và ghi đè lại toàn bộ thuộc tính của 21 sản phẩm mẫu (đặt lại `is_active = True`). Mọi chỉnh sửa trực tiếp trong DB sẽ mất khi restart backend.
- **API tìm kiếm & lọc yếu:** `GET /api/v1/products` (`backend/api/products.py`) mới lọc được `category`, `brand`, `gender` khớp chính xác; chưa có tìm kiếm từ khóa (`q`), lọc khoảng giá, sắp xếp, phân trang (pagination) và quản lý danh mục/bộ sưu tập.

### 3.3. Trải nghiệm mua sắm & dữ liệu người dùng chưa hoàn chỉnh
- **Không có trang chi tiết sản phẩm có URL riêng (`/products/:id`):** Hiện chỉ xem qua Modal, không chia sẻ link sản phẩm hoặc tối ưu SEO được.
- **Đánh giá & lượt bán đang hardcode giả:** `ProductDetailModal.tsx` đang ghi cứng `4.9 • 120 đánh giá thực tế`, `Đã bán 1.2k+`, `FREESHIP` và một số ảnh gallery hardcode URL ngoài. Chưa có bảng `reviews` thật (và **đánh giá độ vừa thực tế** như *"ôm / chuẩn size / rộng"* kèm chiều cao–cân nặng người mua — dữ liệu cực kỳ giá trị cho bài toán TMĐT mặc đồ online).
- **Wishlist & Lịch sử thử đồ không gắn tài khoản:**
  - Danh sách yêu thích chỉ lưu `localStorage` (`vfit_favorites`, seed sẵn 6 ID).
  - Lịch sử thử đồ lưu ở `sessionStorage` với **TTL chỉ 5 phút** (`frontend/src/services/historyStorage.ts`) → đóng tab hoặc quá 5 phút là mất sạch, không đồng bộ đa thiết bị.
- **Lỗi giao diện Catalog ảnh hưởng trực tiếp tới bán hàng:**
  - `CatalogPage.tsx` (dòng 1121–1122) lọc giới tính theo `'male'`/`'female'`, trong khi dữ liệu sản phẩm dùng `'menswear'`/`'womenswear'`.
  - `CatalogPage.tsx` (dòng 946) và `FeaturedProductsSection.tsx` (dòng 139) ẩn giá sản phẩm khi `product.fittingMode` khác rỗng — mà toàn bộ 21 sản phẩm từ `/api/v1/products` đều có `fittingMode = "body_refit"`.

### 3.4. Thiếu trang Quản trị Thương mại / Người bán (Admin CMS & Seller)
- `frontend/src/pages/admin/AdminPage.tsx` hiện chỉ là bảng điều khiển **quản trị tài khoản & bảo mật** (danh sách user, khóa/mở tài khoản, audit log).
- Chưa có: CRUD sản phẩm/biến thể, upload ảnh & gắn asset 3D/AR cho sản phẩm, quản lý tồn kho, xử lý đơn hàng, thống kê doanh thu và tỷ lệ chuyển đổi từ Try-On → Mua hàng, cũng như phân quyền Seller/Store nếu mở rộng thành sàn nhiều người bán.

---

## 4. Phân tích thiếu sót Mảng 2: Core Mặc đồ Online (Virtual Try-On & AI)

### 4.1. Bảng so sánh 5 luồng Try-On hiện có (sự phân mảnh)

| # | Luồng / Endpoint | Cơ chế thực tế | Hàng đợi / Lưu trữ | Tình trạng trên UI |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `/api/tryon/analyze`, `/api/tryon/fit` | **100% Mock** (`MockProvider`, số đo cố định, GLB hình khối). | PG `tryon_jobs` + `BackgroundTasks`. | Không còn nối từ UI chính. |
| **2** | `/api/body-builder/*` | **Blender MPFB2 thật** dựng body & refit `mhclo`; chỉ hỗ trợ size `"M"`, không cloth sim. | **RAM dict** (mất khi restart, giới hạn 2 job); body GLB lưu PG + đĩa. | Đang là luồng chính của `/model` và `/try-on`. |
| **3** | `/api/tryon/image-jobs` | **Dựng vỏ 2.5D từ ảnh + ghép tĩnh** tối đa 2 món lên body (`compose_tryon.py`). | **Queue bền vững PG** + worker riêng (`backend/workers/image_tryon.py`). | **Bị ngắt khỏi UI:** `ImageTryOnPage.tsx` không có route; `OutfitTryOnPage.tsx` không render khung upload. |
| **4** | `/garment3d/*` | Dựng mô hình trang phục 3D từ 1–4 góc ảnh (local / mock / tripo). | **SQLite riêng** (`data/garment3d.sqlite3`), xử lý lười khi poll. | Chỉ vào được qua URL trực tiếp `/garment-3d` (không có link trên Navbar). |
| **5** | `/api/ar-vton/*` + `/ar-tryon` | Webcam MediaPipe 2.5D warp + **CatVTON local (RTX 3060)**. | **Không có hàng đợi** (chạy sync trong HTTP thread). | Chỉ hardcode **5 áo + 3 quần**, chưa nối danh mục `products`. |

### 4.2. Thiếu sót chi tiết theo từng Module Core

#### Module M1 — Tái tạo hình thể 3D (`body/`)
- **Chưa có pipeline ảnh → dáng người 3D:** Không có code MediaPipe/SMPL-X ước lượng body trong `body/`; ảnh ở `BodyPhotoCapture.tsx` chỉ xem trước tại trình duyệt và không gửi lên backend.
- **Độ chính xác hình thể còn ở mức ước lượng:** 5 số đo nhập tay (`shoulder_width_cm`, `chest_cm`, `waist_cm`, `hip_cm`, `inseam_cm`) được quy đổi tuyến tính vào các morph của MPFB, chưa đo kiểm cắt lớp mesh sau khi dựng.
- **Đứt mạch dữ liệu Profile ↔ Body 3D:** Số đo người dùng lưu ở `ProfilePage` (`UserRecord.body_profile_json`) không tự động điền sang `ModelBuilderPage` hoặc `OutfitTryOnPage`. Endpoint cập nhật body tại chỗ (`PUT /api/body-builder/bodies/{id}`) chưa được nối vào `ModelBuilderPage.tsx`.

#### Module M2 — Trang phục 3D & Mô phỏng mặc đồ (`garment/`)
- **Không thể hiện khác biệt size S/M/L/XL trên mesh 3D:** Toàn bộ 23 mục trong `garment/mpfb/catalog.json` chỉ có `sizes: ["M"]`, `size_chart_verified: False`. Người dùng đổi size trên giao diện nhưng mesh 3D không co giãn theo thông số size thật.
- **Không có mô phỏng vật lý vải trên luồng live:** `compose_tryon.py` chặn cờ `--simulate-cloth` (`SIMULATION_UNAVAILABLE`). Bộ sinh mesh theo size (`garment/mesh/size_scaling.py`) và bộ draping/cloth simulation (`garment/simulation/draping.py`, `blender_cloth_sim.py`) mới chạy độc lập trong test, chưa nối vào API.
- **Hạn chế trực quan ở vỏ 2.5D từ ảnh:** Không có tay áo 3D ôm vòng tay, không có nếp rủ hay tương tác tầng vải giữa áo và quần; khi thiếu ảnh mặt sau chỉ đổ màu trung bình mặt trước.
- **Fallback ngầm gây hiểu nhầm:** Khi `bodyBuilderApi.clothing` lỗi, `OutfitTryOnPage.tsx` (dòng 386–408) âm thầm nạp `/assets/demo-pants.glb` hoặc `/api/assets/mock-tshirt.glb` mà không hiện cảnh báo dữ liệu giả lập rõ ràng.

#### Module M4 — Đánh giá độ vừa & AI (`fit/`, `ai/`)
- **Tách rời giữa Engine 3D (`fit/`) và hệ thống đang chạy:** Toàn bộ phép đo hình học 3D (`Penetration`, `Distance`, `Coverage`, `GeometryFitEvaluator`, `HeatmapGenerator`) chưa hề được gọi trong bất kỳ API thử đồ live nào.
- **Chưa chạy model ML/Random Forest thật ở live:** Dù đã viết class `MLSizeRecommender`, `MLFitPredictor` (Random Forest) và script training trong `ai/training/`, nhưng chưa có dataset `fit_30k` hay weights `.joblib` đã huấn luyện; toàn bộ API `/api/v1/ai/*` đang chạy heuristic (`DynamicSizeAdvisor`).
- **Heatmap & điểm Fit trên UI chưa trung thực:** Heatmap 3D ở `OutfitTryOnPage.tsx` tính hoàn toàn phía client bằng phép trừ số đo bảng size + delta tư thế cố định; khi lưu vào lịch sử lại **ghi cứng `fitScore: 96`**.

#### Khoảng trống chuyển đổi "Thử đồ → Mua hàng" (E-Commerce Conversion Gap)
- Tủ đồ trong `OutfitTryOnPage.tsx` chỉ hiện các món đã bấm "Yêu thích" hoặc đang chọn → khách mới vào rất dễ thấy tủ đồ trống, không duyệt nhanh cả catalog để thử liên tiếp được.
- Thiếu hành động kết thúc luồng thử đồ: **"Thêm size vừa thử vào Giỏ hàng"**, **"Mua ngay cả bộ Outfit đang mặc trên manocanh"**.
- Thiếu tính năng **so sánh độ vừa giữa 2 size liên tiếp** (ví dụ M vs L) và thiếu nút **thử đồ 2D nhanh (CatVTON)** dùng chính ảnh sản phẩm trên trang chi tiết của mọi SKU.
- Một số tính năng UI đã code logic nền nhưng chưa có nút bấm trên giao diện: đổi tư thế (`stand / reach / sit / walk`) và đổi chủ đề ánh sáng studio (`cyber / boutique / daylight / runway`).

---

## 5. Danh mục Lỗi kỹ thuật, Bảo mật, Hạ tầng & Kiểm thử tồn đọng

### 5.1. Lỗi Bảo mật & Ổn định (Cần xử lý trước tiên)

| Mức độ | Vấn đề | Vị trí mã nguồn | Ảnh hưởng |
| :---: | :--- | :--- | :--- |
| **Critical** | **Path Traversal, ghi file tùy ý & SSRF** do `slug` không được kiểm tra trước khi tạo thư mục/ghi đĩa và gọi `urllib.request.urlopen` (đồng bộ trong `async def`). | `ai/api/router.py` (L462–522) | Lộ/ghi đè file cục bộ, khai thác SSRF, nghẽn event loop. |
| **Critical** | **Endpoint GPU không có Auth, Rate Limit, kiểm tra ảnh upload hay Concurrency Lock.** | `backend/api/ar_vton.py` (L22–45), `backend/services/ar_vton_service.py` | 2 request đồng thời hoặc ảnh lớn có thể gây CUDA OOM / crash backend. |
| **High** | **Không có Auth & kiểm tra quyền sở hữu (`user_id`)** cho body, job thử đồ và asset GLB. | `backend/api/body_builder.py`, `image_tryon.py`, `assets.py`, `backend/garment3d/router.py` | Bất kỳ ai có ID đều sửa được body (`PUT`) hoặc tải GLB của người khác. |
| **High** | **Fallback `JWT_SECRET_KEY` mặc định** vẫn hợp lệ khi `APP_ENV=production`. | `backend/core/config.py` (L49–52) | Nguy cơ giả mạo JWT nếu quên cấu hình biến môi trường. |
| **High** | **Rate Limiter tin tuyệt đối `X-Forwarded-For`**, chỉ lưu RAM, không dọn key cũ và chưa áp lên endpoint nặng (Blender/GPU/AI). | `backend/core/rate_limit.py` (L51–57) | Dễ bypass bằng giả mạo header; rò rỉ bộ nhớ dần theo thời gian. |

### 5.2. Bug chức năng đã xác nhận trong code

| Mức độ | Vấn đề | Vị trí mã nguồn |
| :---: | :--- | :--- |
| **High** | **Trùng route `POST /evaluate-fit`** — định nghĩa 2 lần ở L170 và L407; FastAPI luôn khớp bản cũ, biến bản mới (`DynamicSizeAdvisor`) thành dead code. | `ai/api/router.py` (L170, L407) |
| **High** | **Sai URL asset khi phục hồi body từ đĩa** — trả `/api/body-builder/jobs/{job_id}/asset` (404 thay vì `/api/body-builder/assets/{job_id}.glb`). | `backend/services/blender_body.py` (L136) |
| **Medium** | **Lỗi log `TypeError` khi startup** — `seed_products()` trả `dict` nhưng định dạng bằng `%d`. | `backend/main.py` (L79) |
| **Medium** | **CSS toàn cục ẩn toàn bộ SVG** (`svg { display: none !important; }`) làm biến mất nhiều icon trên giao diện. | `frontend/src/styles/layout.css` (L37–45) |
| **Medium** | **Lỗi Catalog:** lọc giới tính sai key (`male`/`female` vs `menswear`/`womenswear`); ẩn giá bán khi `fittingMode` tồn tại. | `frontend/src/pages/catalog/CatalogPage.tsx` (L946, L1121–1122) |
| **Medium** | `LoginRequest.remember_me` bị bỏ qua; `/api/auth/google/callback` không bắt `AppException` để redirect lỗi mượt; tìm kiếm Admin tải toàn bộ bảng vào RAM để lọc. | `backend/api/auth.py` (L147, L283), `backend/db/auth_repository.py` (L101–109) |
| **Low** | `ai.router` & `products.router` được mount trùng ở cả `/api` và `/api/v1`; response của `/api/ai/*` và `/garment3d/*` không đồng nhất envelope `{data, error}` và trả `str(exc)` khi lỗi 500. | `backend/main.py` (L140–145), `ai/api/router.py` |

### 5.3. Nợ kỹ thuật Hạ tầng, Frontend & Kiểm thử
- **6 bảng PostgreSQL thiếu Alembic migration:** `products`, `users`, `otp_codes`, `refresh_tokens`, `revoked_access_tokens`, `auth_audit_logs` đang tạo bằng `Base.metadata.create_all(engine)` lúc startup → lệch chuẩn Alembic (làm sai kiểm tra parity migration trong `tests/unit/backend/test_persistence.py`).
- **Lưu trữ cục bộ & khó scale ngang:** Ảnh upload và file GLB lưu trực tiếp trên ổ đĩa local (`data/assets/`, `data/outputs/`), không có Object Storage (MinIO/S3); chưa có broker/worker thống nhất (Celery/RQ + Redis) cho các tác vụ nặng (Blender, CatVTON).
- **Frontend phình to & chưa tối ưu mobile:**
  - Chưa dùng `react-router-dom` (dùng `pushState` thủ công), chưa dùng React Query/Zustand (`useGarmentProducts` tự gọi lại API ở nhiều trang; giao tiếp qua 8+ `window.CustomEvent` không kiểm kiểu).
  - Nhiều file monolithic quá lớn (`OutfitTryOnPage.tsx` ~2.400 dòng, `OutfitViewer.tsx` ~1.900 dòng, `AdminPage.tsx` ~1.400 dòng, `CatalogPage.tsx` ~1.300 dòng), đồng thời gộp cả `three` thuần và `@react-three/fiber` vào bundle chính (> 500 kB, chỉ lazy-load duy nhất `Garment3DPage`).
  - Màn hình `/try-on` khóa `100vw × 100vh` và dùng hover tooltip → trải nghiệm di động kém.
- **Khoảng trống kiểm thử lớn:**
  - Toàn bộ test M1 (`tests/unit/body/test_body.py`), `tests/unit/shared/test_shared.py`, 6 bộ integration (`tests/integration/INT-02..INT-07`) và `tests/e2e/real/test_real_e2e.py` đang **rỗng 0 byte**.
  - **Frontend có 0 bài test tự động** (`package.json` khai báo `"test": "vitest"` nhưng `vitest` chưa được cài trong `devDependencies`; CI chỉ chạy `npm run build`).
  - Không có dọn dẹp TTL tự động cho các bảng `revoked_access_tokens`, `refresh_tokens`, `otp_codes` và `Garment3DService._locks`.

---

## 6. Lộ trình khắc phục đề xuất (4 Giai đoạn)

### Giai đoạn 0 — Vá lỗi bảo mật, bug chức năng & chuẩn hóa DB (Ưu tiên ngay)
- **Mục tiêu:** Hệ thống sạch lỗi nghiêm trọng, không mất dữ liệu khi restart, chuẩn migration.
- **Hạng mục chính:**
  1. Vá lỗ hổng `GET /api/ai/shimeji-sprite` (allowlist slug + bounds `frame` + async HTTP hoặc bỏ remote proxy).
  2. Thêm auth/rate-limit, validate kích thước/pixel ảnh và `asyncio.Lock` / semaphore cho `POST /api/ar-vton/tryon`.
  3. Xóa route `POST /evaluate-fit` bị trùng; sửa bug log startup (`main.py:79`); sửa URL asset body phục hồi (`blender_body.py:136`).
  4. Sửa bug ẩn giá & lọc giới tính trên Catalog; gỡ rule CSS ẩn toàn bộ SVG (`layout.css`).
  5. Tạo Alembic migration đầy đủ cho 6 bảng mới; chuyển `seed_products` sang chế độ chỉ chèn khi chưa có (hoặc chạy qua CLI riêng), không ghi đè dữ liệu trong DB.
- **Tiêu chí xong (DoD):** Không còn lỗi critical/high ở mục 5.1–5.2; `alembic upgrade head` khớp 100% metadata ORM; Catalog hiện đủ giá và lọc đúng giới tính.

### Giai đoạn 1 — Xây dựng lõi Thương mại Điện tử MVP (E-Commerce Core)
- **Mục tiêu:** Người dùng có thể duyệt, chọn biến thể còn hàng, thêm giỏ, thanh toán và theo dõi đơn hàng hoàn chỉnh.
- **Hạng mục chính:**
  1. **Schema DB mới (qua Alembic):** `product_variants` (product_id, size, color, sku, price_override, stock_qty), `wishlists`, `carts` & `cart_items`, `user_addresses`, `orders` & `order_items`, `payments`, `reviews` (kèm `fit_feedback`: `runs_small / true_to_size / runs_large`).
  2. **API E-Commerce:** tìm kiếm/lọc/phân trang sản phẩm; CRUD Giỏ hàng (kiểm tra tồn kho); Checkout + thanh toán COD & 1 cổng sandbox (VNPay hoặc MoMo); Quản lý đơn hàng; Đánh giá sau mua.
  3. **Frontend E-Commerce:** chuyển sang `react-router-dom`, bổ sung trang `/products/:id`, ngăn kéo/trang Giỏ hàng, Checkout, Đơn hàng của tôi, Wishlist đồng bộ DB, gỡ toàn bộ rating/đã bán hardcode giả.
  4. **Admin CMS:** mở rộng `AdminPage` thêm tab Quản lý Sản phẩm/SKU/Tồn kho, Quản lý Đơn hàng và Thống kê cơ bản.
- **Tiêu chí xong (DoD):** Chạy thông suốt luồng `Xem sản phẩm → Chọn size/màu → Thêm giỏ → Thanh toán → Xem đơn hàng → Admin cập nhật trạng thái đơn` và lưu bền vững trên PostgreSQL.

### Giai đoạn 2 — Hợp nhất Core Mặc đồ Online & Nối thẳng vào chuyển đổi mua hàng
- **Mục tiêu:** Biến tính năng thử đồ từ "demo rời rạc" thành **công cụ chốt đơn trọng tâm** của sàn TMĐT.
- **Hạng mục chính:**
  1. **Thu gọn 5 luồng Try-On về 2 trải nghiệm thống nhất:**
     - **Chế độ 1 — Thử đồ 3D theo dáng người:** Gắn `user_id` vào `bodies`, `image_tryon_jobs` và lịch sử thử đồ (lưu PostgreSQL thay cho `sessionStorage` 5 phút). Tự đồng bộ số đo `Profile → Model → Phòng thử đồ`; bật sửa body tại chỗ (`PUT`). Mở toàn bộ catalog trong tủ đồ thử; thêm nút **"Thêm đúng size đang thử vào Giỏ hàng"** và **"Thêm cả bộ Outfit vào Giỏ hàng"**.
     - **Chế độ 2 — Thử đồ nhanh 2D AI (CatVTON) từ trang sản phẩm:** Kết nối trực tiếp ảnh sản phẩm trong bảng `products` (bỏ hardcode 5 áo/3 quần); đưa tác vụ GPU vào hàng đợi bất đồng bộ (queue + worker) có tiến độ polling rõ ràng.
  2. **Nối Engine `fit/` thật & Minh bạch hóa kết quả:** Tích hợp `GeometryFitEvaluator` (`Penetration / Distance / Coverage`) cho cảnh 3D thay vì ghi cứng `fitScore: 96`; hiển thị rõ trạng thái cảnh tĩnh hay mô phỏng thật; gắn nút chuyển tư thế / so sánh 2 size cạnh nhau.
- **Tiêu chí xong (DoD):** Khách hàng thử đồ 3D hoặc 2D trên sản phẩm thật trong sàn → nhận gợi ý size có cơ sở → bấm 1 nút thêm đúng sản phẩm + size đó vào giỏ hàng; lịch sử thử đồ & body được lưu theo tài khoản.

### Giai đoạn 3 — Nâng cao chất lượng AI/3D & Chuẩn hóa Production
- **Mục tiêu:** Nâng độ chân thực của trải nghiệm mặc đồ và khả năng mở rộng vận hành.
- **Hạng mục chính:**
  1. **M1 (Ảnh → Body 3D thật):** Triển khai MediaPipe Pose + SMPL-X (hoặc ước lượng số đo từ ảnh toàn thân) thay cho chỉ nhập tay.
  2. **M2 (Size & Vải chân thực):** Hỗ trợ nhiều size S/M/L/XL thực tế trên mesh 3D (pre-graded meshes hoặc size scaling theo size chart) và mô phỏng vải (cloth simulation thực hoặc pre-draped cache).
  3. **M4 (AI học từ dữ liệu thật):** Huấn luyện và nạp model ML/Random Forest thật; bổ sung vòng lặp học từ dữ liệu đơn hàng & `fit_feedback` (tỷ lệ đổi trả size).
  4. **Hạ tầng & QA:** Gộp SQLite `garment3d` vào PostgreSQL; chuyển lưu trữ ảnh/GLB sang MinIO/S3; chuẩn hóa queue bằng Redis + Celery/RQ; tách nhỏ component + code-splitting Frontend + tối ưu mobile; viết test cho M1, `INT-02..07`, Frontend (`vitest`) và E2E.
