# Apache JMeter Performance Test Suite — Virtual Try-On Platform

Bộ kiểm thử hiệu năng bằng **Apache JMeter 5.6+** cho Backend API trên nhánh `fix/project`, tập trung vào nhóm **Public Catalog Read + AI/Fit Engine + Authenticated Read an toàn** (không tạo đơn hàng rác, không trừ tồn kho).

---

## 1. Cấu trúc thư mục

```text
tests/performance/jmeter/
├── vfit-api-test-plan.jmx        # Test Plan chính (4 Thread Groups + Assertions)
├── README.md                     # Tài liệu hướng dẫn chạy và đánh giá SLA
├── profiles/
│   ├── smoke.properties          # Smoke test (2+2+1 VU, 2 loops) — xác nhận 100% PASS
│   ├── load.properties           # Load test (20+10+5 VU, 60s)
│   └── stress.properties         # Stress test (50+25+15 VU, 120s)
├── testdata/
│   ├── products.csv              # 9 sản phẩm seeded thực tế (Coolmate, UNIQLO, Levi's)
│   └── body_profiles.csv         # 8 hồ sơ nhân trắc học cho AI & Fit Engine
└── results/                      # Thư mục kết quả .jtl và HTML report (đã gitignore)
```

---

## 2. Các nhóm kịch bản (Thread Groups)

| Thread Group | Endpoints | Mục đích & Đảm bảo an toàn |
| :--- | :--- | :--- |
| **00 - Setup Auth Token (Optional)** | `POST /api/auth/login` | Chạy đúng **1 lần** khi `enable_auth_flow=true` và chưa truyền `access_token`, tránh chạm rate limit (`10 req / 60s`). |
| **TG1 - Public Catalog & Health (Read Load)** | `GET /health`, `GET /api/v1/ai/health`, `GET /api/auth/google/config`, `GET /api/v1/products`, `GET /api/v1/products?category=&brand=`, `GET /api/v1/products/{id}`, `GET /api/v1/products/{id}/variants`, `GET /api/v1/products/{id}/reviews` | Kiểm thử tải đọc danh mục sản phẩm, biến thể và đánh giá. |
| **TG2 - AI & Fit Engine (Compute Load)** | `POST /api/v1/ai/estimate-body`, `POST /api/v1/ai/recommend-size`, `POST /api/v1/ai/cross-garment-size`, `POST /api/v1/ai/evaluate-fit`, `POST /api/ai/v2/evaluate-fit`, `POST /api/v1/ai/catalog-fit-scores` | Kiểm thử năng lực tính toán nhân trắc học và chấm điểm Fit v1/v2. |
| **TG3 - Authenticated User & Commerce (Read Load)** | `GET /api/auth/me`, `GET /api/auth/permissions`, `GET /api/v1/favorites`, `GET /api/v1/cart`, `GET /api/v1/addresses`, `GET /api/v1/orders` | Kiểm thử luồng đọc sau đăng nhập bằng Bearer JWT (bật qua `-Jenable_auth_flow=true`). |

Mọi request đều được kiểm tra đồng thời bởi:
- **Global Assert HTTP 200** (`ResponseAssertion`)
- **Global SLA Max Response Time** (`DurationAssertion` theo `max_response_ms`)
- **JSONPath Assertion** xác nhận đúng schema trả về của từng endpoint (`$.status == "healthy"|"success"`, `$.data...`).

---

## 3. Chuẩn bị trước khi chạy

1. Cài đặt **Java 11+** và **Apache JMeter 5.6.3** (thêm `jmeter.bat` vào `PATH`, hoặc gọi trực tiếp đường dẫn đầy đủ).
2. Khởi động PostgreSQL và Backend FastAPI theo [docs/TESTING_FIX_PROJECT.md](../../../docs/TESTING_FIX_PROJECT.md):

```powershell
docker compose up -d postgres
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

---

## 4. Lệnh chạy JMeter (PowerShell — Non-GUI Mode)

Chạy từ thư mục gốc repository:

### 4.1. Smoke Test (Public Read + AI/Fit, kiểm tra 100% PASS)

```powershell
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$outDir = "tests/performance/jmeter/results/smoke-$ts"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

jmeter -n `
  -t tests/performance/jmeter/vfit-api-test-plan.jmx `
  -q tests/performance/jmeter/profiles/smoke.properties `
  -l "$outDir/results.jtl" `
  -e -o "$outDir/html-report"
```

### 4.2. Smoke / Load Test kèm Authenticated Read Flow (TG3)

Truyền thông tin tài khoản đã xác thực (hoặc truyền thẳng `-Jaccess_token=<JWT>`):

```powershell
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$outDir = "tests/performance/jmeter/results/load-auth-$ts"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

jmeter -n `
  -t tests/performance/jmeter/vfit-api-test-plan.jmx `
  -q tests/performance/jmeter/profiles/load.properties `
  -Jenable_auth_flow=true `
  -Jtest_email="your-verified-user@example.com" `
  -Jtest_password="YourPassword123!" `
  -l "$outDir/results.jtl" `
  -e -o "$outDir/html-report"
```

### 4.3. Stress Test

```powershell
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$outDir = "tests/performance/jmeter/results/stress-$ts"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

jmeter -n `
  -t tests/performance/jmeter/vfit-api-test-plan.jmx `
  -q tests/performance/jmeter/profiles/stress.properties `
  -l "$outDir/results.jtl" `
  -e -o "$outDir/html-report"
```

Sau khi chạy xong, mở file `$outDir/html-report/index.html` trên trình duyệt để xem biểu đồ Throughput, Response Time Percentiles (p50/p90/p95/p99) và Error Rate.

---

## 5. Tiêu chí nghiệm thu (SLA Targets)

| Profile | Error Rate | p95 Latency (Read) | p95 Latency (AI/Fit) | Điều kiện PASS |
| :--- | :---: | :---: | :---: | :--- |
| **Smoke** | `0.00%` | `<= 500 ms` | `<= 1000 ms` | Toàn bộ assertion PASS 100% |
| **Load** | `0.00%` | `<= 1000 ms` | `<= 2000 ms` | Không 429/500, không timeout |
| **Stress** | `< 1.00%` | `<= 2500 ms` | `<= 4000 ms` | Server phục hồi ổn định, không crash |

---

## 6. Kiểm tra đồng bộ Contract bằng Pytest

```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit/backend/test_jmeter_plan.py -v
```
