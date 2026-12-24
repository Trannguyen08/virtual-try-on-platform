# Phân tích tổng thể Virtual Try-On Platform & E-Commerce

> **Ảnh chụp:** 12/12/2026, `feature/phase-1-ecommerce-core`, HEAD `c42a06e`. Tài liệu là phân tích tĩnh và tổng hợp evidence; không phải xác nhận hệ thống đang vận hành hay đã sẵn sàng production. Không chạy migration, sửa source, deploy hay test trong đợt lập báo cáo.

## 1. Executive Summary

Dự án kết hợp cửa hàng thời trang một bên bán với thử đồ 3D/AR, gợi ý size và trợ lý AI. Các luồng commerce chính có mã nguồn: catalog, biến thể/SKU, kho, giỏ, địa chỉ, preview, tạo đơn COD và admin. Backend tách auth, commerce và job; frontend React có giao diện khách và quản trị. Vai trò lưu trong DB chỉ là `user` và `admin`; khách vãng lai là trạng thái chưa đăng nhập. Chưa thấy seller/tenant/commission trong các model và API commerce đã khảo sát nên **mô hình hiện tại phù hợp single-vendor**, không kết luận loại trừ hoàn toàn mọi thử nghiệm trong repo.

**Không coi là production-ready:** VNPay chưa nối checkout/IPN; chưa có xác nhận currency contract merchant; chưa chứng minh sandbox/staging thật. Dashboard có sự khác biệt giữa GMV và doanh thu đã thu; admin quyền rộng. AI/3D có cả thuật toán/worker thật, adapter ngoài và mock; không được suy từ tên tính năng rằng inference hoặc fitting thật đã hoạt động. Catalog và lịch sử còn dữ liệu/thao tác local hoặc fallback. Xem [báo cáo commerce](bao-cao-hien-trang-thuong-mai-dien-tu.md) và các nguồn bên dưới.

**Nhãn:** IMPLEMENTED = có mã cho phạm vi mô tả; PARTIAL = có một phần; MISSING = chưa tìm thấy triển khai đầu cuối trong phạm vi khảo sát; UNVERIFIED = chưa có bằng chứng chạy phù hợp HEAD/môi trường; BLOCKED = cần điều kiện ngoài chưa có/xác nhận. IMPLEMENTED không có nghĩa đã nghiệm thu.

## 2. Metadata và phạm vi

- Repository `virtual-try-on-platform`, project Python `virtual-try-on-platform` v0.1.0; React/Vite frontend; FastAPI/SQLAlchemy backend; PostgreSQL 16 trong Compose, Redis qua cấu hình, SQLite riêng cho Garment3D. Xem [pyproject](../pyproject.toml), [backend dependencies](../backend/requirements.txt), [frontend package](../frontend/package.json), [Compose](../docker-compose.yml).
- Git: HEAD `c42a06e test(admin): add unit tests TC-ADM-01..08`; nhánh ahead `origin/feature/phase-1-ecommerce-core` **3 commit theo remote-tracking cục bộ**. Không fetch nên trạng thái remote thực tế có thể đã đổi. Trước nhiệm vụ có file chưa track `docs/bao-cao-hien-trang-thuong-mai-dien-tu.md`; không ghi đè.
- Công nghệ: Python >=3.10, FastAPI/Pydantic 2, Uvicorn, SQLAlchemy 2/Alembic, psycopg 3, bcrypt/PyJWT/cryptography, Redis, Pillow; React 18/TypeScript/Vite, Three.js/React Three Fiber/Drei; NumPy/SciPy/trimesh, scikit-learn; Blender/MPFB theo luồng, MediaPipe và CatVTON/GPU theo tính năng, Gemini và Tripo tùy cấu hình. Danh sách phiên bản/giới hạn là dependency khai báo, không chứng minh thư viện/weights/service đều sẵn sàng.
- Khảo sát: đọc các entrypoint, router/service/model, client và docs trọng yếu; quét tĩnh danh mục source/test trên toàn cây. Đây không phải chứng nhận mọi nhánh trong khoảng hàng chục nghìn dòng đã được review thủ công từng dòng. Không hiển thị hoặc ghi secret `.env`; chỉ đối chiếu tự động để kiểm tra báo cáo không chứa giá trị cấu hình nhạy cảm. Không truy vấn dữ liệu user thật.

## 3. Repository và entrypoint

```text
backend/          FastAPI, schemas, services, DB/migrations, workers, garment3d
frontend/src/     React UI, API clients, contexts, pages, viewer, CSS
body/             tiền xử lý ảnh, measurement, ước lượng/Blender body
garment/          size chart, mesh, simulation, reconstruction/providers
fit/              metric penetration/distance/coverage, score, heatmap
ai/               API, dynamic size, chatbot, models, dataset/training/evaluation
shared/           interfaces, schema, constants, mocks, geometry
tests/            unit, integration, security, performance, Redis, E2E/mock
docker/           Dockerfile backend/frontend/Blender
docs/, report/    contract, tài liệu, evidence; có tài liệu lịch sử
scripts/          Blender, asset, benchmark, demo và tiện ích
.github/workflows/ CI/CD
```

Entrypoint frontend `frontend/src/main.tsx` → [App.tsx](../frontend/src/App.tsx); backend [backend/main.py](../backend/main.py) `app=create_app()`. Frontend gọi `VITE_API_URL`, mặc định localhost:8000 ([config](../frontend/src/api/config.ts)). FastAPI inject DB sessions, auth, storage, orchestrator, email/cache; routers `/api`, một số aliases `/api/v1`, và sub-app `/garment3d`. ORM dùng `DATABASE_URL`; binary/ảnh lưu file managed; Redis phục vụ cache/OAuth state. Startup kiểm tra Alembic head, đăng ký asset fixture, seed product và khởi tạo Garment3D; **startup có thể ghi dữ liệu seed**, không phải thao tác thuần đọc.

## 4. Architecture

```mermaid
flowchart LR
 Browser[React + Three.js] -->|HTTP / cookies / bearer| API[FastAPI]
 API --> DB[(PostgreSQL)]
 API --> Redis[(Redis: OAuth state/cache)]
 API --> Files[Managed files / GLB]
 API --> Garment[Garment3D sub-app]
 Garment --> GDB[(SQLite garment3d_jobs)]
 Garment --> Provider[Local / mock / Tripo]
 API --> Jobs[Image worker / Blender / MPFB]
 API --> AI[Size + fit + chatbot / optional Gemini]
 API -. standalone adapter, not wired .-> VNPay[VNPay sandbox]
```

Main app tạo `TryOnOrchestrator` với `MockProvider` theo mặc định: `/api/tryon/analyze` validate ảnh nhưng dùng số đo demo, `/fit` background task mock. Không gộp nhầm với body-builder MPFB và image try-on worker: các luồng này có pipeline riêng, tùy Blender/assets/worker. Garment3D mount sub-app, SQLite job repository riêng và quyền sở hữu trong DB chính; provider `local`, `mock`, `tripo` tùy cấu hình. Xem [main](../backend/main.py), [orchestrator](../backend/services/orchestrator.py), [mock](../backend/services/mock_provider.py), [Garment3D app](../backend/garment3d/app.py).

## 5. Frontend

- [App.tsx](../frontend/src/App.tsx) tự ánh xạ pathname/`history.pushState` thay vì React Router. Routes: `/`, `/catalog`, `/try-on`, `/ar-tryon`, `/model`, `/history`, `/auth`, `/login`, `/register`, `/verify-otp`, `/forgot-password`, `/profile`, `/admin[/...]`, `/cart`, `/checkout`, `/orders`. `AdminPage`, `OutfitTryOnPage`, `ModelBuilderPage`, AR lazy-load; component page `UploadPage`, `ResultPage`, `ImageTryOnPage`, `TryOnPage` tồn tại nhưng không được suy là route độc lập: kiểm tra import/call sites trước khi thay đổi. `/garment-3d` không được đăng ký ở App hiện tại.
- UI chính: Navbar/Footer, catalog/ProductDetailModal, CommercePage, admin overview/products/inventory/payments/jobs/users/audit, profile/auth, `viewer/` Three.js, try-on outfit, AR live, model builder, chat/Shimeji. [AdminPage](../frontend/src/pages/admin/AdminPage.tsx), [CommercePage](../frontend/src/pages/commerce/CommercePage.tsx).
- AuthContext + ToastContext, hooks và local React state; không thấy Redux. `authService` lưu access token/user trong localStorage, refresh single-flight qua HttpOnly cookie, tự refresh; localStorage token có bề mặt XSS, cần CSP và review. `favoriteStorage` localStorage, `historyStorage` sessionStorage; không phải dữ liệu đồng bộ user. Catalog hook có dữ liệu fallback/mock: phân biệt product DB và custom/fixture khi đánh giá giao diện. Xem [authService](../frontend/src/api/authService.ts), [AuthContext](../frontend/src/context/AuthContext.tsx), [favoriteStorage](../frontend/src/services/favoriteStorage.ts), [historyStorage](../frontend/src/services/historyStorage.ts), [useGarmentProducts](../frontend/src/hooks/useGarmentProducts.ts).
- Clients `authService`, `client/privateClient`, `shoppingApi`, `ordersApi`, `paymentsApi`, `adminApi`, `bodyBuilderApi`, `imageTryOnApi`, `tryonApi`, `aiApi`, `arVtonApi`, `garment3d`. Admin UI kiểm `user.role`; Commerce UI kiểm đăng nhập; **backend là authority**. Cần nghiệm thu UI hiện tại, không xem nút/route tồn tại là flow thành công.
- Customer: xem catalog → chọn variant → giỏ → địa chỉ → preview/snapshot → COD → theo dõi/hủy phù hợp. Admin: dashboard → product/variant/kho → order transition → xác nhận COD hoặc refund request → user/role/audit. AI/3D: thông số body/ảnh, catalog outfit, model/AR; camera, GPU, file assets và model phải xác minh riêng.

## 6. Backend và danh mục API

Nguồn authority: [backend/main.py](../backend/main.py), [backend/api](../backend/api/), [ai/api/router.py](../ai/api/router.py), [garment3d/router.py](../backend/garment3d/router.py). Ký hiệu **P** public/không có dependency auth trực tiếp; **U** user đăng nhập và kiểm ownership khi áp dụng; **A** `require_admin`; **C** cookie/state/CSRF hoặc rate limit. Với routes public AI, phải xem input và rate-limit riêng; không suy toàn bộ hệ thống đã có global WAF.

### 6.1 Auth — prefix `/api/auth`

| Method + path | Quyền / ý nghĩa |
| --- | --- |
| POST `/register`, `/verify-otp`, `/resend-otp`, `/login`, `/forgot-password`, `/reset-password` | P + rate limit; OTP/email phụ thuộc SMTP. |
| POST `/refresh`, `/logout` | C: refresh cookie, rotation/revocation; logout xử lý session. |
| GET `/google/config`, `/google/login`, `/google/callback`, `/google/challenge`; POST `/google` | P/C: authorization code + state/nonce/PKCE hoặc direct ID token challenge; không nhầm direct endpoint đã bị xóa. |
| GET/PUT `/me`; POST `/change-password` | U. |
| GET `/admin/overview`, `/admin/users`, `/admin/audit-logs`; PUT `/admin/users/{user_id}/status`; POST `/admin/users/{user_id}/unlock` | A. |

JWT access/revocation và trạng thái/role lấy lại từ DB; refresh hash/family, OTP hash, lockout và audit. OAuth xác minh JWKS/RS256, issuer/audience/nonce, state Redis một lần, PKCE, 10 giây dung sai riêng `iat`; không tự liên kết account trùng email. HTTPS/cookie/staging và real login hiện tại UNVERIFIED. [auth service](../backend/services/auth_service.py), [dependencies](../backend/api/dependencies.py), [cache](../backend/services/cache_service.py).

### 6.2 Commerce — prefix `/api/v1`

| Method + path | Quyền / ý nghĩa |
| --- | --- |
| GET `/products`, `/products/{product_id}`, `/products/images/{filename}` | P; product router cũng mount `/api/products`. List lọc category/brand/gender, chưa phân trang server trong route này. |
| GET `/products/{product_id}/variants`, `/variants/{variant_id}` | P. |
| POST `/admin/products/{product_id}/variants`; PUT `/admin/variants/{variant_id}`; POST `/admin/variants/{variant_id}/inventory`; GET `/admin/inventory`, `/admin/variants/{variant_id}/inventory-history` | A. |
| GET/DELETE `/cart`; POST `/cart/items`; PATCH/DELETE `/cart/items/{item_id}` | U, giỏ của user. |
| GET/POST `/addresses`; GET/PUT/DELETE `/addresses/{identifier}`; PATCH `/addresses/{identifier}/default` | U, địa chỉ của user. |
| POST `/checkout/preview`, `/orders`; GET `/orders`, `/orders/by-idempotency-key`, `/orders/{identifier}`, `/orders/{identifier}/history`; POST `/orders/{identifier}/cancel` | U/ownership; create và lookup dùng header `Idempotency-Key`. |
| GET `/admin/orders`, `/admin/orders/{identifier}`, `/admin/orders/{identifier}/history`; PATCH `/admin/orders/{identifier}/status` | A. |
| POST `/orders/{identifier}/payments`; GET `/orders/{identifier}/payments`, `/payments/{payment_id}` | U/ownership; payment attempt core, không chứng minh online checkout hoạt động. |
| POST `/admin/payments/{payment_id}/confirm-cod`, `/admin/payments/{payment_id}/refunds`; GET `/admin/payments/{payment_id}/events`, `/admin/payments/{payment_id}/refunds`, `/admin/payments/reconciliation` | A; refund là request chờ external. |

`/admin` analytics/products/jobs/users endpoints: GET `/admin/analytics`, `/admin/products`, `/admin/jobs`, `/admin/storage`, `/admin/users/{user_id}/summary`; POST `/admin/products`, `/admin/products/upload-image`, `/admin/users`, `/admin/jobs/image_tryon/{job_id}/retry`, `/cancel`; PUT `/admin/products/{product_id}`; PATCH `/admin/products/{product_id}/status`, `/admin/users/{user_id}/role`. Tất cả A theo [admin_dashboard.py](../backend/api/admin_dashboard.py). API auth-admin là nhóm riêng ở `/api/auth/admin`, không phải `/api/v1/admin`.

### 6.3 AI, body, jobs và asset

- `GET /health` P. `/api/garments` P; `/api/tryon/analyze`, `/api/tryon/fit`, `/api/jobs/{job_id}` U/ownership; `/api/assets/{asset_name}` public chỉ cho fixture allowlist, asset riêng yêu cầu U/ownership.
- `/api/body-builder/garments` P; POST `/api/body-builder/generate`, `/clothing`; PUT `/bodies/{body_id}`; GET `/jobs/{job_id}`, `/bodies/{body_id}`, `/assets/{job_id}.glb` dưới `/api/body-builder` U/ownership. POST `/api/tryon/image-jobs`, GET cùng `/{job_id}` U/ownership. GET `/api/ar-vton/status` P; POST `/api/ar-vton/tryon` U/GPU rate guard.
- `/api/ai` **và** `/api/v1/ai`: GET `/health`, `/shimeji-sprite`; POST `/recommend-size`, `/chat`, `/estimate-body`, `/catalog-fit-scores`, `/cross-garment-size`, `/evaluate-fit`; không có auth dependency trực tiếp trong router đã đọc. Xem [ai/api/router.py](../ai/api/router.py); kiểm tra bảo vệ ở proxy trước public deployment.
- `/garment3d`: GET `/health`; POST `/generations`; GET `/jobs/{job_id}`, `/generations/{generation_id}`, `/artifacts/{generation_id}/model.glb`, `/thumbnail.png`, `/garment-metadata.json`; private routes dùng auth/ownership; health P. Không nhầm sub-app với trang Studio đã gỡ.
- Payment deadlines [worker](../backend/services/payment_deadlines.py) chạy riêng, dùng PostgreSQL `SKIP LOCKED`, fail-safe reconciliation; [image worker](../backend/workers/image_tryon.py) dùng repository/lease, reconstruct/compose và assets. Không coi có worker file là đang có process chạy.

## 7. Database, quan hệ và ERD

Chính: SQLAlchemy [models.py](../backend/db/models.py), Alembic `backend/db/migrations/versions` 0001→0014, [schema guard](../backend/db/schema.py). SQLite được dùng trong test, **không thay thế** PostgreSQL khi kiểm row lock/concurrency. Garment3D dùng SQLite `garment3d_jobs` tạo bằng `CREATE TABLE IF NOT EXISTS` ở [repository](../backend/garment3d/repository.py), tách Alembic chính. Trạng thái migration DB đang chạy: **UNVERIFIED**, không truy vấn DB trong đợt này.

| Bảng | PK, quan hệ và dữ liệu/constraint đáng chú ý |
| --- | --- |
| `users` | `id`; email và google_sub unique; role `user/admin`, provider `local/google`, active/verified/lockout, profile JSON; index role-active. |
| `otp_codes` | `id`, FK user cascade; email/purpose/hash/salt, expire/consume, attempts; index email-purpose-created. |
| `refresh_tokens` | `id`, FK user cascade; hash và jti unique, family index, expiry/revocation; `revoked_access_tokens` PK jti, user_id index. |
| `auth_audit_logs` | integer id; user_id/email index, event, success, detail/time; index event/time. Các trường danh tính này không đều là FK. |
| `products` | id; name/brand/category/gender, BIGINT price, JSON size_chart/sizes/colors, image/3D asset, active; index category-brand/gender. Category là field, không thấy bảng category riêng. |
| `product_variants` | id, FK product; SKU unique, size/color, giá override, stock >=0; unique product+size+color. |
| `inventory_movements` | id, FK variant, nullable created_by user; quantity !=0, balance_after >=0, reason/time; index variant. |
| `carts`, `cart_items` | cart id FK user, active/closed; partial unique một active cart/user. item FK cart+variant, unique cart+variant, quantity>0, snapshot price/observed stock. |
| `user_addresses` | id FK user, recipient/phone/địa chỉ, `is_default`; partial unique một default/user. |
| `orders` | id, order_number unique, FK user; unique user+idempotency_key; request_hash, số tiền BIGINT/snapshot địa chỉ, status/payment/method và deadline. |
| `order_items` | id, FK order/variant; unique order+variant; snapshot name/SKU/size/color, giá/quantity/subtotal; check tổng. |
| `order_status_history` | id FK order, changed_by nullable FK user; old/new status, note/time. |
| `payments` | id FK order; COD/online, provider/reference/transaction ID, amount VND/status/deadline; unique reference/transaction và order+key; partial unique active và accepted mỗi order. |
| `payment_events` | id FK payment, actor nullable FK user, old/new, event_key unique, reason/time. |
| `payment_refunds` | id FK payment/requested_by user, refund_reference unique, unique payment+key, amount>0/VND, status chỉ `pending_external`. |
| `resource_owners` | PK tổng hợp `(resource_type, resource_id)`, FK user; ánh xạ ownership logic, resource_id không phải FK generic. |
| `bodies` | PK body_id, kind/status/source/method, schema và metadata JSON. |
| `tryon_jobs` | PK job_id, FK body, status/request/result/error/timing/source; index body-status/time. |
| `image_tryon_jobs` | PK job_id, FK body, request/result/error, attempt_count/lease/status; index status-created. |
| `assets` | PK asset_id; optional FK body/job, storage scope/key, unique public_name, media, size/hash/status; index body-kind/job-kind. |
| `job_steps` | integer PK, FK tryon job cascade, step/status/timing/error; index job-started. |
| `garment3d_jobs` | SQLite riêng: id PK, generation_id unique, status/progress/provider, views/provider task, paths/metadata/error/timestamps; liên kết owner qua `resource_owners`, không phải FK xuyên DB. |

Thêm `alembic_version` do Alembic quản lý; migration và indexes là nguồn đầy đủ, bảng trên là tóm tắt không thay thế DDL. Shipping không có bảng/state carrier riêng. Order status `pending/confirmed/packing/shipping/delivered/cancelled`; order payment `unpaid/pending/paid`; payment COD `unpaid/paid/cancelled`, online `created/pending/succeeded/failed/expired/cancelled/requires_reconciliation/late_success_exception`.

```mermaid
erDiagram
 USERS ||--o{ CARTS : owns
 CARTS ||--o{ CART_ITEMS : contains
 PRODUCTS ||--o{ PRODUCT_VARIANTS : has
 PRODUCT_VARIANTS ||--o{ CART_ITEMS : selected
 PRODUCT_VARIANTS ||--o{ INVENTORY_MOVEMENTS : changes
 USERS ||--o{ USER_ADDRESSES : has
 USERS ||--o{ ORDERS : places
 ORDERS ||--o{ ORDER_ITEMS : contains
 PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : snapshot
 ORDERS ||--o{ ORDER_STATUS_HISTORY : records
 ORDERS ||--o{ PAYMENTS : has
 PAYMENTS ||--o{ PAYMENT_EVENTS : records
 PAYMENTS ||--o{ PAYMENT_REFUNDS : requests
 USERS ||--o{ OTP_CODES : receives
 USERS ||--o{ REFRESH_TOKENS : owns
 USERS ||--o{ RESOURCE_OWNERS : owns
 BODIES ||--o{ TRYON_JOBS : uses
 BODIES ||--o{ IMAGE_TRYON_JOBS : uses
 TRYON_JOBS ||--o{ JOB_STEPS : contains
 BODIES o|--o{ ASSETS : produces
 TRYON_JOBS o|--o{ ASSETS : produces
```

## 8. Luồng nghiệp vụ và transaction

1. **Register/login:** Auth UI → authService → register/OTP/email hoặc password login → user/OTP/audit/session. Refresh cookie → rotate refresh token → access token; logout revoke. Google start → Redis state + browser cookie, nonce/PKCE → Google code callback → JWKS verify → user/session; không auto-link theo email. OTP SMTP thật và Google E2E sau đồng bộ giờ UNVERIFIED.
2. **Browse → cart:** Catalog hook lấy products/variant API và có fallback; ProductDetailModal chọn SKU → `/cart/items` → user cart/cart_items. Product/variant đang active, giá và tồn kho từ server; cảnh báo thay đổi; không hiểu giỏ là inventory reservation.
3. **Checkout:** địa chỉ thuộc user → `/checkout/preview` server tính cart snapshot/giá/phí → `/orders` có key và snapshot → user/cart và variant/product locks, so sánh lại, ghi order/item/history/COD payment, trừ stock/movement, đóng giỏ. Key cũ tra cứu/khôi phục; `CART_CHANGED` khi snapshot không khớp; request mới không có snapshot bị từ chối. [orders service](../backend/services/orders.py), [commerce UI](../frontend/src/pages/commerce/CommercePage.tsx).
4. **COD → delivery:** admin chuyển trạng thái trong state machine; delivered + COD unpaid mới xác nhận đã thu, ghi event/audit. Không tích hợp hãng giao nhận ở flow này.
5. **Hủy:** customer chỉ hủy pending theo guard; admin theo phép chuyển; transaction khóa order, xử lý payment/hoàn inventory và history. Đơn paid/online chưa rõ không được tự hủy như đã hoàn tiền; cần workflow điều chỉnh/đối soát.
6. **Online/refund:** endpoint/core có attempt/idempotency và provider evidence nội bộ; checkout thực tạo COD. VNPay provider độc lập chưa đăng ký route/IPN; `payment_refunds` chỉ `pending_external`, không có bằng chứng hoàn tiền thật. Deadline worker giữ reconciliation thay vì tự kết luận thất bại.
7. **Admin:** UI/API tạo/sửa/bật sản phẩm, variant/điều chỉnh stock có audit; xem order, transition, COD, refund request; tạo user, đổi role/trạng thái/unlock và xem audit. `require_admin` ở backend. Cần kiểm chứng UI và race của role guard/worker.
8. **Đặc thù:** body-builder tạo job Blender/MPFB và GLB; ảnh trang phục → image job → worker reconstruction + composition; fit legacy dùng mock; dynamic size/fit/chat là API riêng. Các output ước lượng/đồ họa không mặc định là đo người/fit khoa học được xác thực.

## 9. Authorization matrix

| Tài nguyên | Khách | user | admin |
| --- | --- | --- | --- |
| Catalog, sản phẩm public, AI public | Có | Có | Có |
| Cart, địa chỉ, order/payment riêng | Đăng nhập | Có, phạm vi user | Có với phạm vi user khi dùng route user; admin routes riêng |
| Body/job/private asset | Không | Theo owner | Theo owner trên private route; không giả định admin có override |
| Admin dashboard, tồn kho, đơn, user, role, audit, refund request | Không | 403 | Có qua `require_admin` |
| OAuth start/callback | Cookie/state + Google | Như khách | Như khách |

`get_current_user` verify JWT, revoked JTI, user active/lock; `require_admin` đọc role DB. `private_user` áp rate limit đối với POST/PUT tài nguyên nặng; ownership fail-closed 404. UI `isAdmin` chỉ là lớp trải nghiệm. Rủi ro: admin có quyền tạo/nâng admin, xử lý tiền và kho; thiếu role nghiệp vụ/MFA chi tiết; cần test concurrent last-admin guard, toàn bộ IDOR, admin audit, XSS/token localStorage và public AI rate-limit. [dependencies](../backend/api/dependencies.py), [ownership](../backend/api/ownership.py), [admin_dashboard](../backend/api/admin_dashboard.py).

## 10. Feature matrix

| Module / feature | Frontend | Backend | DB/storage | Test/evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Auth password/OTP | auth pages | `/api/auth/*` | users/OTP/tokens | auth tests, lịch sử [audit](../report/functional-audit-2026-12-11/bao-cao-kiem-thu.md) | IMPLEMENTED; SMTP thật UNVERIFIED |
| Google | nút/login redirect | state/nonce/PKCE/JWKS + direct challenge | users/refresh/Redis | OAuth tests; real sau chỉnh giờ chưa xác nhận | PARTIAL / UNVERIFIED |
| Catalog/SKU | catalog/modal | products/variants | products/variants | unit/admin tests | IMPLEMENTED; E2E hiện tại UNVERIFIED |
| Wishlist | favorite UI | chưa thấy wishlist API | localStorage | không có xác nhận sync | PARTIAL |
| Cart/address | CommercePage | shopping | carts/items/addresses | historical PostgreSQL/browser | IMPLEMENTED; browser HEAD UNVERIFIED |
| Checkout/order/COD | CommercePage/admin | orders/payment core | orders/items/history/payments | historical 66 PostgreSQL + browser | IMPLEMENTED COD; current E2E UNVERIFIED |
| VNPay | chưa có checkout online | adapter ký/parse độc lập, chưa IPN | payment core | unit synthetic | BLOCKED / PARTIAL |
| Refund | admin request | refund request | payment_refunds | historical tests | PARTIAL; provider refund MISSING |
| Shipping | state UI | order transition | address snapshot | order tests | PARTIAL; carrier MISSING |
| Admin RBAC | admin UI | admin routes | role + audit | 8 test admin tại HEAD theo lần trước | PARTIAL; granularity/security E2E UNVERIFIED |
| Analytics | dashboard | analytics | orders/items | admin unit | PARTIAL; nhãn doanh thu/GMV chưa nhất quán |
| Promotions/reviews/return/notification | chưa thấy flow hoàn chỉnh | chưa thấy API trọn vẹn | chưa thấy bảng riêng | chưa xác minh | MISSING trong phạm vi đã khảo sát |
| Body/fit 3D | model/try-on viewer | MPFB body + legacy mock fit | body/jobs/assets | evidence cũ + mock | PARTIAL / UNVERIFIED thực tế |
| Garment3D | client còn, route Studio bị gỡ | sub-app local/mock/Tripo | SQLite + files | garment3d tests | PARTIAL / UNVERIFIED provider |
| AR/CatVTON | AR page/camera | status/guarded GPU | local assets/models | evidence cũ camera; GPU inference blocked trước đó | PARTIAL / UNVERIFIED |
| AI stylist/size | chatbot/size UI | AI router + optional Gemini | memory cache/inputs | AI unit tests | PARTIAL; chất lượng/provider thật UNVERIFIED |

## 11. Testing

Frameworks: pytest, FastAPI TestClient/httpx, Vitest/Testing Library; Playwright có script E2E riêng; PostgreSQL/Redis integration yêu cầu services test. CI [ci.yml](../.github/workflows/ci.yml) chạy Python unit + mock E2E + một integration Garment3D chọn lọc, bỏ slow/GPU; frontend build, **không chạy toàn bộ integration/Redis/browser hoặc Vitest trong workflow đã đọc**.

- **Đợt này:** không chạy test để giữ yêu cầu chỉ tạo hai file; không tạo evidence mới. Đã kiểm tra source/test và XML/log có sẵn.
- **Lịch sử 11/12:** [functional audit](../report/functional-audit-2026-12-11/bao-cao-kiem-thu.md): 483 backend, 66 PostgreSQL, 25 frontend; suites độc lập, trước 3 commit admin. Browser password login và COD ở môi trường test; COD browser trước redesign/admin hiện tại. [Google skew tests](../report/functional-audit-2026-12-11/google-clock-skew.xml) là token giả lập, không xác nhận Google thật sau sửa.
- **HEAD gần đây:** theo [báo cáo commerce](bao-cao-hien-trang-thuong-mai-dien-tu.md), `tests/unit/backend/test_admin_dashboard.py` 8 pass ngày 12/12, không có log mới trong nhiệm vụ này; không suy toàn bộ regression HEAD pass. Xem `tests/unit/backend/test_admin_dashboard.py`, `tests/integration/auth/`, `tests/integration/test_checkout_consistency.py`, `tests/redis/`, `frontend/src/**/*.test.tsx`.
- Các báo cáo checkpoint có mốc commit, trạng thái branch và một số đoạn bị mất chữ; dùng source/evidence theo thời điểm, không chép trạng thái cũ thành hiện tại. README mô tả thiếu DB/auth là cũ so với [main.py](../backend/main.py) và migrations.

## 12. Development / deployment / dependencies

- Cấu hình theo [`.env.example`](../.env.example) (chỉ tên biến, không đưa giá trị bí mật): `DATABASE_URL`, `REDIS_URL`, `APP_ENV`, `FRONTEND_URL`, `CORS_ORIGINS`, JWT/cookie, SMTP, Google client/redirect/state store, Blender/MPFB, Gemini, GPU, shipping, VNPay placeholder; frontend `VITE_API_URL`. Redis OAuth fail-closed theo cấu hình; memory chỉ development/test một process. Đồng hồ hệ thống cần đồng bộ NTP.
- Compose hiện chỉ bật PostgreSQL/pgAdmin; backend/frontend được comment, và **không khai báo Redis** trong file này. Không suy `docker compose up` sẽ có đủ toàn bộ app hoặc Redis; kiểm tra deployment và `.env` thực tế riêng. Không đưa default development credentials vào production.
- Hướng dẫn local tham khảo: tạo venv và cài `backend/requirements-dev.txt` theo README; cài dependencies frontend bằng npm; dùng PostgreSQL/Redis tách riêng, cấu hình `.env` ở máy, xác minh Alembic head trước khi start; `python -m uvicorn backend.main:app --env-file .env --host 127.0.0.1 --port 8000` và trong `frontend` chạy `npm run dev`. Startup seed có thể ghi DB. Nếu schema chưa đúng, **backup và thống nhất môi trường trước khi operator chạy migration**; nhiệm vụ này không chạy migration. Không dùng DB production để test.
- Worker chạy độc lập khi cần: `python -m backend.workers.image_tryon` và `python -m backend.services.payment_deadlines` theo CLI; xem source về options/config. Chạy Blender/MPFB, CatVTON, Tripo/Gemini đòi hỏi dependency/quyền/hardware/credential và kiểm thử thực tế; không tạo secret hay tải weights theo báo cáo này.
- CD [cd.yml](../.github/workflows/cd.yml) chỉ checkout trên push main, chưa thấy bước deploy. CI/CD thực thi trên GitHub và staging/production, proxy TLS, backups, monitoring, email, webhooks và quyền vận hành **UNVERIFIED**.

## 13. Issues và rủi ro

**Quan sát xác nhận từ source:** (1) `daily_series.revenue` cộng tổng đơn không hủy kể cả chưa trả, UI gọi doanh thu; `paid_revenue` dùng payment_status paid → sai khác ngữ nghĩa có thể gây hiểu nhầm. (2) `favoriteStorage` localStorage, không đồng bộ account. (3) `/products` tải tất cả bản ghi phù hợp, dashboard đọc toàn bộ đơn vào bộ nhớ; cần performance test dữ liệu lớn. (4) AI router có đường trả `str(exc)` trong HTTP 500; cân nhắc lộ chi tiết và kiểm thử error redaction. (5) README mock-only/no DB/auth đã lỗi thời. (6) `vendor-three` build cũ báo chunk lớn. Các quan sát không suy diễn mức độ khai thác hoặc outage.

**Chưa xác minh:** toàn bộ guard/IDOR, race admin cuối và job cancel/worker, replay provider thực, Redis outage/multiworker tại staging hiện nay, khôi phục backup, upload file/shared storage, CSP/XSS, hệ số an toàn tài chính, thông số scale, quyền admin thực tế. Không có bằng chứng trong đợt này để gọi các rủi ro này là lỗ hổng đã khai thác.

## 14. Missing features / blockers

- VNPay online checkout, return/IPN, QUERYDR, reconciliation/refund provider và sandbox/staging E2E chưa hoàn chỉnh; xác nhận currency callback merchant là BLOCKED theo user. Không bật auto-settle dựa trên suy đoán.
- Seller/multi-tenant, guest checkout, granular roles, vận đơn/tracking/đối soát COD carrier, chính sách returns/refunds thật, coupon, review verified purchase, notification đơn và wishlist account chưa thấy flow end-to-end.
- Tích hợp AI/3D thực phụ thuộc môi trường; body ảnh → số đo/fit chính xác, CatVTON weights/GPU, webcam alignment và chất lượng mô phỏng không được bảo đảm bởi mock tests.
- OTP SMTP thực, Google thật sau sửa đồng hồ, UX/admin COD browser HEAD, HTTPS/proxy/production, SLA/monitoring và restore chưa được xác nhận.

## 15. Roadmap theo dependency

1. **P0:** chốt scope single-vendor/COD, chạy auth + role/IDOR + concurrent PostgreSQL và browser E2E khách/admin trên môi trường cô lập, kiểm chứng giờ/Google thật; sửa nhãn/chỉ số tài chính và xác định vận hành COD.
2. **P0 phụ thuộc merchant/HTTPS:** xác nhận VNPay currency contract → cấu hình sandbox an toàn → thiết kế và kiểm thử initiation/IPN, signature/amount/currency/idempotency/replay → QUERYDR/refund, reconciliation + vận hành → staging HTTPS thật. Chỉ bật khi nghiệm thu.
3. **P1:** RBAC theo nhiệm vụ, MFA/reauth admin nhạy cảm, last-admin/concurrency và audit; carrier/returns/CSKH, notifications, backup/restore và health/alert workers.
4. **P2:** wishlist account, đánh giá, promotion theo nghiệp vụ; pagination/search/index và analytics aggregation, XSS/CSP, tối ưu assets; nghiệm thu thực nghiệm 3D/AI/hardware và accuracy.

## 16. Key files, danh mục đã đọc và unknowns

- Entry/config: `backend/main.py`, `backend/core/config.py`, `backend/core/errors.py`, `frontend/src/App.tsx`, `frontend/src/api/config.ts`, `pyproject.toml`, `backend/requirements.txt`, `frontend/package.json`, `docker-compose.yml`, `.github/workflows/{ci,cd}.yml`, `pytest.ini`, `.env.example` (không đọc giá trị secret).
- Security/domain: `backend/api/{dependencies,ownership,auth,products,commerce,shopping,orders,admin_dashboard,tryon,body_builder,image_tryon,ar_vton,assets}.py`, `backend/services/{auth_service,cache_service,orders,payments,refunds,vnpay_provider,payment_deadlines,orchestrator,mock_provider,image_tryon}.py`, `backend/db/models.py`, `backend/db/migrations/versions/`, `backend/garment3d/{app,router,settings,repository}.py`.
- UI/AI: `frontend/src/{context/AuthContext.tsx,api/authService.ts,pages/commerce/CommercePage.tsx,pages/admin/AdminPage.tsx,pages/admin/AdminPayments.tsx,pages/catalog/CatalogPage.tsx,services/favoriteStorage.ts,services/historyStorage.ts}`, `ai/api/router.py`, `backend/workers/image_tryon.py`, các cây `body/`, `garment/`, `fit/`, `ai/`, `shared/` (kiểm kê/scan tĩnh, chọn file trọng yếu đọc sâu).
- Test/docs: `tests/unit/backend/test_admin_dashboard.py`, `tests/integration/auth/test_oauth_32b.py`, `tests/integration/test_checkout_consistency.py`, `docs/bao-cao-hien-trang-thuong-mai-dien-tu.md`, `docs/phase-1-ecommerce-report.md`, `report/functional-audit-2026-12-11/bao-cao-kiem-thu.md`, các report/evidence được dẫn. Các thư mục source/test còn lại được quét danh mục, không khẳng định đã review từng dòng.
- **Unknowns cần owner xác nhận:** business policy/currency contract VNPay; tài khoản/role vận hành và MFA; các dịch vụ đang deploy, schema thực, secrets/redirect/cookie/proxy/HTTPS; Google/SMTP thật; worker uptime, carrier/return policies; AI models/weights/hardware, chất lượng dữ liệu và giấy phép; SLA, backup/restore, CI run trên HEAD. Không có bằng chứng để suy các mục này đã PASS.
