# Hướng Dẫn Chạy Hệ Thống & Demo Báo Cáo — Virtual Try-On & E-Commerce Platform

> **Nhánh hiện tại:** `feature/auth` · **Môi trường:** Windows PowerShell 5.1, Python 3.11 (`.venv`), Node.js / Vite 6, Docker (PostgreSQL 16 + Redis 7), Microsoft Edge (Playwright).
> **Lưu ý an toàn dữ liệu:** Tất cả các lệnh kiểm thử tự động và demo dưới đây đều dùng database tách biệt (`tryon_auth_dev` hoặc `phase3_it_test` / SQLite tạm), **không chạm vào database gốc `tryon`**.

---

## Tài liệu kiểm thử đính kèm (`TestCase/`)

| STT | Tài liệu | Phạm vi bao phủ |
| :---: | :--- | :--- |
| 1 | `TestCase/Test viewpoint.xlsx` | `10` màn hình (`SR_001..SR_010`), **`165` Test Viewpoints** toàn hệ thống (Auth, Admin Security, Trang chủ/Catalog, Giỏ hàng/COD/Voucher, Đơn hàng/Vận đơn/Trả hàng/Hoàn tiền, Admin Kinh doanh, 3D Body/Fit v2, AR Camera & AI Stylist). |
| 2 | `TestCase/Testcase Screen.xlsx` | `10` màn hình (`SR_001..SR_010`), **`111` Screen Test Cases** (`UI`, `Function`, `Validate`) có công thức tổng hợp tại sheet `Report`. |
| 3 | `TestCase/Testcase API.xlsx` | `13` nhóm API (`API001..API013`), **`210` API Test Cases** đã chạy thực tế trên server live PostgreSQL 16 + Redis 7, cập nhật công thức tự động tại sheet `Report bug`. |
| 4 | `postman/virtual-try-on-api.postman_collection.json` | Bộ **Postman Collection v2.1** gồm **`7` thư mục / `53` requests** liên hoàn dùng chạy trực tiếp bằng **Newman CLI** hoặc import vào **Postman Desktop**. |

---

## 1. Khởi Động Hệ Thống

Mở 3 cửa sổ **PowerShell** tại thư mục gốc dự án (`c:\6451071003\Repo GitHub\virtual-try-on-platform`):

### Bước 1.1 — Khởi động Docker PostgreSQL 16 & Redis 7
```powershell
docker start virtual-try-on-platform-postgres-1 virtual-try-on-platform-redis-1
docker exec virtual-try-on-platform-postgres-1 pg_isready -U tryon -d tryon_auth_dev
docker exec virtual-try-on-platform-redis-1 redis-cli ping
```
- Kỳ vọng: PostgreSQL báo `accepting connections`, Redis trả `PONG`.

### Bước 1.2 — Khởi động Backend FastAPI (cổng `8000`)
```powershell
$env:DATABASE_URL = "postgresql+psycopg://tryon:tryon@127.0.0.1:5432/tryon_auth_dev"
$env:REDIS_URL = "redis://127.0.0.1:6379/0"
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
- Kiểm tra sức khỏe API: http://127.0.0.1:8000/health → `{"status":"healthy"}`
- Tài liệu Swagger OpenAPI (131 endpoints): http://127.0.0.1:8000/docs

### Bước 1.3 — Khởi động Frontend Vite (cổng `5173`)
```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```
- Mở ứng dụng web: http://127.0.0.1:5173
- Tài khoản quản trị demo (`tryon_auth_dev`):
  - **Trang đăng nhập:** http://127.0.0.1:5173/login
  - **Email:** `admin@tryon.dev`
  - **Mật khẩu:** `Admin@123456`

---

## 2. Chạy Unit Test

### 2.1 — Backend Unit Tests (Body M1, Garment M2, Backend M3, Fit Engine v2 & AI M4)
```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit -v
```

### 2.2 — Frontend Unit & Component Tests (Vitest — 16 files / 64 tests)
```powershell
cd frontend
npm run test:run
```

### 2.3 — Kiểm tra tĩnh CI Ruff Lint & Production Build (TypeScript + Vite)
```powershell
# Từ thư mục gốc dự án
.\.venv\Scripts\python.exe -m ruff check . --select=E9,F63,F7,F82

# Build production Frontend
cd frontend
npm run build
```

---

## 3. Chạy Integration Test (IT)

### 3.1 — Chạy nhanh Integration & Security Tests (SQLite cô lập)
```powershell
.\.venv\Scripts\python.exe -m pytest tests/integration tests/security -v
```

### 3.2 — Chạy Full Integration Tests trên PostgreSQL 16 + Redis 7 cô lập (0 skip)
Phủ trọn bộ: Giỏ hàng, Đơn hàng, Voucher, Vận đơn, Trả hàng, Kiểm định, Hoàn tiền & Separation of Duties, Concurrency Race Conditions, Redis Lock/OAuth State, Fit Engine v2 PostgreSQL và Alembic Migration Guards:

```powershell
# Tạo 2 database test cô lập (chỉ cần chạy lần đầu; không chạm DB chính tryon)
docker exec virtual-try-on-platform-postgres-1 psql -U tryon -d postgres -c "CREATE DATABASE phase3_it_test OWNER tryon;"
docker exec virtual-try-on-platform-postgres-1 psql -U tryon -d postgres -c "CREATE DATABASE phase2_it_shop OWNER tryon;"

$env:DATABASE_URL = "postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test"
$env:ORDERS_TEST_DATABASE_URL = "postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test"
$env:SHOPPING_TEST_DATABASE_URL = "postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase2_it_shop"
$env:REDIS_URL = "redis://127.0.0.1:6379/0"
$env:TEST_FIT_POSTGRES = "1"

# Chạy nhóm Integration + Redis + Security + Money Migration
.\.venv\Scripts\python.exe -m pytest tests/redis tests/integration tests/security tests/redis_money_migration_test.py -v
```

### 3.3 — Chạy toàn bộ hồi quy Backend trong 1 tiến trình sạch (624 tests, 0 skip)
```powershell
.\.venv\Scripts\python.exe -m pytest tests tests/redis_money_migration_test.py --ignore=tests/e2e/playwright --ignore=tests/e2e/real
```

---

## 4. Mở Báo Cáo Độ Phủ (Coverage) & Allure Report

### 4.1 — Báo cáo độ phủ Backend (`htmlcov/index.html`)
```powershell
# Cài pytest-cov (chỉ cần chạy 1 lần nếu chưa có)
.\.venv\Scripts\python.exe -m pip install pytest-cov

# Chạy đo độ phủ và sinh HTML report
.\.venv\Scripts\python.exe -m pytest tests/unit tests/integration/auth tests/security `
  --cov=backend --cov=fit --cov=body --cov=garment `
  --cov-report=html:htmlcov --cov-report=term-missing

# Mở báo cáo độ phủ trên trình duyệt
Start-Process ".\htmlcov\index.html"
```

### 4.2 — Báo cáo độ phủ Frontend (Vitest Coverage)
```powershell
cd frontend
npx vitest run --coverage
Start-Process ".\coverage\index.html"
```

### 4.3 — Mở báo cáo Allure HTML tổng hợp
```powershell
Start-Process ".\report\allure-report\index.html"
```

---

## 5. Chạy API Test (Newman CLI / Postman)

Bộ collection đã được dựng sẵn tại **`postman/virtual-try-on-api.postman_collection.json`** (`7` thư mục / `53` requests liên hoàn):
1. `01. System Health, Auth & RBAC` (Health, Admin Login, Permissions, Redis Cache, tạo Customer & Independent Admin #2 động qua API)
2. `02. Catalog, Products, SKU Variants & Inventory` (Public list, RBAC 403, tạo SP/SKU, Restock +15, chặn tồn âm 409)
3. `03. Shopping Cart & Delivery Addresses` (Thêm giỏ hàng, chặn SKU lỗi 409, tạo địa chỉ mặc định tự động)
4. `04. Vouchers, Checkout Preview & COD Orders (Idempotency)` (Voucher 10%, Preview, tạo đơn COD, Replay cùng key, Conflict key 409, Lookup key)
5. `05. Manual Shipments & COD Payment Confirmation` (Tạo vận đơn GHN, chặn thu COD sớm 409, giao hàng thành công, xác nhận thu COD `paid`)
6. `06. Returns, Inspection & Manual Refund Workflow (SoD)` (Chính sách 30 ngày, trả hàng, duyệt/nhận/kiểm định `sellable+damaged`, tạo hoàn tiền `pending_external`, chặn `completed` giả 422, chặn cùng Admin tự ghi chứng từ `403 INDEPENDENT_ACTOR_REQUIRED`, Admin #2 độc lập ghi chứng từ sang `requires_reconciliation` không lộ raw ref/hash)
7. `07. Admin Analytics, Fit Engine v2, AI Stylist & Security Guards` (Doanh thu & hạn mức hoàn giữ SQL, 3D Jobs, Fit v2 `Good`, Recommend Size, AI Chat fallback, chặn Path Traversal/SSRF `400`, AR VTON status)

### 5.1 — Chạy ngay bằng Newman CLI (không cần cài global, dùng `npx`)
*(Đảm bảo Backend đang chạy ở `http://127.0.0.1:8000`)*
```powershell
npx -y newman run .\postman\virtual-try-on-api.postman_collection.json `
  -e .\postman\virtual-try-on-local.postman_environment.json
```

### 5.2 — Chạy Newman CLI kèm xuất báo cáo HTML đẹp (`htmlextra`) để demo báo cáo
```powershell
# Cài Newman + reporter htmlextra (chỉ cần chạy 1 lần)
npm install -g newman newman-reporter-htmlextra

# Tạo thư mục reports và chạy test xuất HTML
New-Item -ItemType Directory -Force -Path ".\postman\reports" | Out-Null
newman run .\postman\virtual-try-on-api.postman_collection.json `
  -e .\postman\virtual-try-on-local.postman_environment.json `
  -r cli,htmlextra `
  --reporter-htmlextra-export .\postman\reports\api-report.html

# Mở báo cáo Newman HTML
Start-Process ".\postman\reports\api-report.html"
```

### 5.3 — Import vào Postman Desktop (khuyên dùng kèm file Environment)
1. Mở **Postman Desktop** → chọn **Import** → chọn cả 2 file:
   - `postman\virtual-try-on-api.postman_collection.json` (Collection)
   - `postman\virtual-try-on-local.postman_environment.json` (Environment `Virtual Try-On Local (127.0.0.1:8000)`)
2. Chọn Environment **Virtual Try-On Local (127.0.0.1:8000)** ở góc trên bên phải (hoặc **No Environment** — biến `{{vfitBaseUrl}}` tách biệt hoàn toàn không bị đụng `baseUrl` của project khác như Restful-Booker).
3. Nhấn **Run Collection** để chạy trực quan xanh 100% (bấm **Rerun** nhiều lần vẫn tự sinh mã `runTag` mới, không trùng dữ liệu).

---

## 6. Chạy Automation Test E2E (Playwright)

Suite `tests/e2e/playwright/` tự dựng Backend FastAPI + Vite cô lập (dùng SQLite tạm, không ảnh hưởng dữ liệu thật) và chạy đủ **16 kịch bản trình duyệt thật trên Microsoft Edge**.

### 6.1 — Chạy toàn bộ 16 kịch bản E2E (Headless — ~90 giây)
```powershell
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright -v --browser-channel msedge
```

### 6.2 — Chạy có giao diện trực quan (Headed + SlowMo để thuyết trình)
```powershell
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright -v --browser-channel msedge --headed --slowmo 300
```

### 6.3 — Chạy riêng từng phân hệ khi demo từng phần
```powershell
# 1. Auth, Đăng ký OTP, Khóa tài khoản 423, Hồ sơ & RBAC 403 (4 kịch bản)
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright/test_auth_ui_e2e.py -v --browser-channel msedge --headed --slowmo 300

# 2. Admin Console, Phân trang F5 & Tìm kiếm tiếng Việt không dấu (4 kịch bản)
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright/test_admin_ui_e2e.py -v --browser-channel msedge --headed --slowmo 300

# 3. Admin Commerce: Biểu đồ kỳ, Sản phẩm, Kho SKU, Đơn hàng, 3D Jobs, User Modal (6 kịch bản)
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright/test_admin_commerce_e2e.py -v --browser-channel msedge --headed --slowmo 300

# 4. Garment 2D-to-3D Upload PNG -> Poll Job -> Tải GLB & Chặn file rác (2 kịch bản)
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright/test_garment3d_ui_e2e.py -v --browser-channel msedge --headed --slowmo 300
```

### 6.4 — Chạy Playwright E2E và gom dữ liệu cho Allure Report
```powershell
.\.venv\Scripts\python.exe -m pytest tests/e2e/playwright -v --browser-channel msedge --alluredir=allure-results
```

---

## Tóm tắt nhanh các đường dẫn Demo khi trình bày

| Mục tiêu | Đường dẫn / Lệnh mở |
| :--- | :--- |
| Giao diện Người dùng (Storefront + Try-On) | http://127.0.0.1:5173 |
| Giao diện Quản trị (Admin Console) | http://127.0.0.1:5173/admin/overview (`admin@tryon.dev` / `Admin@123456`) |
| Tài liệu API tương tác (Swagger UI) | http://127.0.0.1:8000/docs |
| Bộ Test Case Excel (`Viewpoint`, `Screen`, `API`) | `TestCase\Test viewpoint.xlsx`, `TestCase\Testcase Screen.xlsx`, `TestCase\Testcase API.xlsx` |
| Postman Collection (Newman CLI) | `postman\virtual-try-on-api.postman_collection.json` |
| Báo cáo Allure HTML | `report\allure-report\index.html` |
