# Tổng Hợp Toàn Bộ Lệnh Chạy & Demo Báo Cáo (CMD)

> Chạy trực tiếp trong **Command Prompt (`cmd.exe`)** tại thư mục gốc repository. Copy và dán từng khối để chạy ngay.

---

## 1. Khởi Động Hệ Thống

Mở **4 cửa sổ CMD** tại thư mục gốc dự án:

**Cửa sổ 1 — PostgreSQL, Redis & Migration:**
```bat
docker compose up -d postgres
docker start tryon-test-redis
.venv\Scripts\python.exe -m alembic upgrade head
```

**Cửa sổ 2 — Backend FastAPI (`http://127.0.0.1:8000`):**
```bat
.venv\Scripts\python.exe -m uvicorn backend.main:app --env-file .env --host 127.0.0.1 --port 8000
```

**Cửa sổ 3 — Image Try-On Worker (xử lý job 3D / Blender):**
```bat
.venv\Scripts\python.exe -m backend.workers.image_tryon
```

**Cửa sổ 4 — Frontend Vite (`http://127.0.0.1:5173`):**
```bat
cd frontend && call npm run dev -- --host 127.0.0.1 --port 5173
```

**Mở nhanh giao diện Web & Swagger API:**
```bat
start "" http://127.0.0.1:5173/
start "" http://127.0.0.1:8000/docs
```

---

## 2. Chạy Unit Test

**Backend (392/392 PASS, 0 skipped — bao gồm contract JMeter):**
```bat
set DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test
set TEST_FIT_POSTGRES=1
.venv\Scripts\python.exe -m pytest tests/unit -v
```

**Frontend (Vitest + Build):**
```bat
pushd frontend & (call npm run test:run && call npm run build) & popd
```

---

## 3. Chạy Integration Test (IT)

```bat
set DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test
set ORDERS_TEST_DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test
set SHOPPING_TEST_DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase2_it_shop
set REDIS_URL=redis://127.0.0.1:6379/0
set TEST_REDIS_URL=redis://127.0.0.1:6379/0
set TEST_FIT_POSTGRES=1
.venv\Scripts\python.exe -m pytest tests/redis tests/integration tests/security tests/redis_money_migration_test.py -v
```

---

## 4. Mở Báo Cáo Độ Phủ (Code Coverage)

**Mở ngay 2 báo cáo độ phủ đã xuất sẵn (Backend + Frontend):**
```bat
start "" htmlcov\index.html
start "" frontend\coverage\index.html
```

**Chạy lại để cập nhật độ phủ Backend (`>= 90%`, xuất `htmlcov\index.html` & `coverage.xml`):**
```bat
set DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test
set ORDERS_TEST_DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase3_it_test
set SHOPPING_TEST_DATABASE_URL=postgresql+psycopg://tryon:tryon@127.0.0.1:5432/phase2_it_shop
set REDIS_URL=redis://127.0.0.1:6379/0
set TEST_REDIS_URL=redis://127.0.0.1:6379/0
set TEST_FIT_POSTGRES=1
.venv\Scripts\python.exe -m pytest tests/unit tests/redis tests/integration tests/security tests/redis_money_migration_test.py tests/e2e/mock --cov --cov-fail-under=90 --cov-report=term --cov-report=html:htmlcov --cov-report=xml:coverage.xml
start "" htmlcov\index.html
```

**Chạy lại để cập nhật độ phủ Frontend (`frontend\coverage\index.html`):**
```bat
pushd frontend & (call npx vitest run --coverage && start "" coverage\index.html) & popd
```

---

## 5. Chạy API Test (Newman CLI / Postman)

> Yêu cầu **Backend đang chạy** ở cổng `8000`.

```bat
if not exist postman\reports mkdir postman\reports
call newman run postman\virtual-try-on-api.postman_collection.json -e postman\virtual-try-on-local.postman_environment.json -r cli,htmlextra --reporter-htmlextra-export postman\reports\api-report.html
start "" postman\reports\api-report.html
```

---

## 6. Chạy Automation Test E2E (Playwright)

**Demo trực quan có mở trình duyệt Chrome:**
```bat
.venv\Scripts\python.exe -m pytest tests/e2e/playwright -v --browser chromium --browser-channel chrome --headed --slowmo 250
```

**Chạy nhanh không mở cửa sổ (Headless) + Mock E2E:**
```bat
.venv\Scripts\python.exe -m pytest tests/e2e/playwright -v --browser chromium --browser-channel chrome
.venv\Scripts\python.exe -m pytest tests/e2e/mock -v
```

---

## 7. Chạy JMeter

> Yêu cầu **Backend đang chạy** ở cổng `8000`. Tự động xóa thư mục cũ, chạy JMeter và mở ngay HTML Dashboard Report.

**Smoke Test (nhanh ~3 giây, 56 requests, 0% lỗi):**
```bat
if exist tests\performance\jmeter\results\smoke rmdir /s /q tests\performance\jmeter\results\smoke
mkdir tests\performance\jmeter\results\smoke
call apache-jmeter-5.6.3\apache-jmeter-5.6.3\bin\jmeter.bat -n -t tests\performance\jmeter\vfit-api-test-plan.jmx -q tests\performance\jmeter\profiles\smoke.properties -l tests\performance\jmeter\results\smoke\results.jtl -e -o tests\performance\jmeter\results\smoke\html-report
start "" tests\performance\jmeter\results\smoke\html-report\index.html
```

**Load Test (60 giây):**
```bat
if exist tests\performance\jmeter\results\load rmdir /s /q tests\performance\jmeter\results\load
mkdir tests\performance\jmeter\results\load
call apache-jmeter-5.6.3\apache-jmeter-5.6.3\bin\jmeter.bat -n -t tests\performance\jmeter\vfit-api-test-plan.jmx -q tests\performance\jmeter\profiles\load.properties -l tests\performance\jmeter\results\load\results.jtl -e -o tests\performance\jmeter\results\load\html-report
start "" tests\performance\jmeter\results\load\html-report\index.html
```

**Stress Test (120 giây):**
```bat
if exist tests\performance\jmeter\results\stress rmdir /s /q tests\performance\jmeter\results\stress
mkdir tests\performance\jmeter\results\stress
call apache-jmeter-5.6.3\apache-jmeter-5.6.3\bin\jmeter.bat -n -t tests\performance\jmeter\vfit-api-test-plan.jmx -q tests\performance\jmeter\profiles\stress.properties -l tests\performance\jmeter\results\stress\results.jtl -e -o tests\performance\jmeter\results\stress\html-report
start "" tests\performance\jmeter\results\stress\html-report\index.html
```

---

## Mở Nhanh Toàn Bộ Báo Cáo Khi Demo

| Báo cáo | Lệnh mở trong CMD |
| :--- | :--- |
| **Độ phủ Backend (Code Coverage)** | `start "" htmlcov\index.html` |
| **Độ phủ Frontend (Code Coverage)** | `start "" frontend\coverage\index.html` |
| **Allure Report (Tổng hợp Unit / IT / E2E)** | `start "" report\allure-report\index.html` |
| **Newman API Report (Postman)** | `start "" postman\reports\api-report.html` |
| **JMeter Dashboard Report (Hiệu năng)** | `start "" tests\performance\jmeter\results\smoke\html-report\index.html` *(hoặc `smoke-verify\html-report\index.html`)* |

**Mở cùng lúc tất cả báo cáo:**
```bat
start "" htmlcov\index.html
start "" frontend\coverage\index.html
start "" report\allure-report\index.html
start "" postman\reports\api-report.html
if exist tests\performance\jmeter\results\smoke\html-report\index.html (start "" tests\performance\jmeter\results\smoke\html-report\index.html) else (start "" tests\performance\jmeter\results\smoke-verify\html-report\index.html)
```
