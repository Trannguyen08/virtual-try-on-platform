# Chạy Unit, Integration và frontend tests trên `fix/project`

Hướng dẫn này dùng PowerShell trên Windows, Python 3.11, Node.js và Docker Desktop. Chạy mọi lệnh từ thư mục gốc repository, trừ khối lệnh frontend. Các bài test chỉ dùng database `phase3_it_test` và `phase2_it_shop`; **không đặt `DATABASE_URL` tới database `tryon` khi chạy test**. Một số test có thể tạo, sửa hoặc xóa dữ liệu trong hai database test này.

## 1. Cài dependency từ checkout sạch

```powershell
git switch fix/project
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
cd frontend
npm ci
cd ..
```

Chỉ chạy `npm ci` khi Vite đang dừng vì Windows có thể khóa `node_modules\@esbuild\win32-x64\esbuild.exe`.

## 2. Bật PostgreSQL và Redis cho test

```powershell
docker compose up -d postgres
docker compose ps postgres

# Redis test riêng; nếu container đã tồn tại và đang dừng, dùng docker start tryon-test-redis.
docker run -d --name tryon-test-redis -p 127.0.0.1:6379:6379 redis:7

# Chỉ cần tạo database một lần trên máy mới.
docker compose exec -T postgres psql -U tryon -d postgres -c 'CREATE DATABASE phase3_it_test OWNER tryon;'
docker compose exec -T postgres psql -U tryon -d postgres -c 'CREATE DATABASE phase2_it_shop OWNER tryon;'
```

Nếu Redis hoặc một database test đã tồn tại, dùng lại tài nguyên đó và bỏ qua lệnh tạo tương ứng. Không chạy `alembic upgrade head` với `.env` mặc định để chuẩn bị test: lệnh đó trỏ đến database ứng dụng `tryon`.

## 3. Cấu hình PowerShell cho tiến trình test

```powershell
$dbUrl = ((Get-Content .env | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1) -replace '^DATABASE_URL=', '').Trim('"', "'")
if (!$dbUrl -or $dbUrl -notmatch '/tryon$') { throw 'Kiểm tra DATABASE_URL trong .env trước khi chạy test.' }
$env:DATABASE_URL = $dbUrl -replace '/tryon$', '/phase3_it_test'
$env:ORDERS_TEST_DATABASE_URL = $env:DATABASE_URL
$env:SHOPPING_TEST_DATABASE_URL = $dbUrl -replace '/tryon$', '/phase2_it_shop'
$env:REDIS_URL = 'redis://127.0.0.1:6379/0'
$env:TEST_REDIS_URL = $env:REDIS_URL
$env:TEST_FIT_POSTGRES = '1'
$runDir = Join-Path $env:TEMP 'vfit-fix-project-tests'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
```

Nếu Redis test ở cổng khác, sửa `REDIS_URL` và `TEST_REDIS_URL` cho đúng cổng. Giữ nguyên các biến môi trường này trong cùng cửa sổ PowerShell khi chạy bước 4.

## 4. Chạy test và lưu kết quả

```powershell
.\.venv\Scripts\python.exe -m pytest tests/unit -v --junitxml "$runDir\unit.xml"
.\.venv\Scripts\python.exe -m pytest tests/redis tests/integration tests/security tests/redis_money_migration_test.py -v --junitxml "$runDir\integration.xml"

cd frontend
npm run test:run
npm run build
cd ..
```

Mỗi lệnh cần kết thúc với exit code `0` và báo cáo không có `FAILED`. File JUnit của backend nằm trong `$runDir`. `npm run build` bao gồm TypeScript typecheck. Không đánh dấu PASS trong workbook `TestCase` chỉ vì kịch bản hoặc code test đã tồn tại; ghi PASS khi có kết quả chạy tương ứng trên commit đang nộp.

## 5. Chạy ứng dụng để demo

Mở hai cửa sổ PowerShell mới tại gốc repository. Dùng database phát triển đã được phép dùng, không dùng database test vừa chạy ở trên:

```powershell
docker compose up -d postgres
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Truy cập `http://127.0.0.1:5173/` và `http://127.0.0.1:8000/health`. Cấu hình Redis/Auth và các provider ngoài cần theo `.env.example`; AI/3D có thể chạy mock tùy cấu hình.

## Trạng thái cần kiểm tra trước khi tuyên bố PASS

Trên working tree sau sửa, Unit `388/388 PASS`, Integration trên PostgreSQL/Redis `235/235 PASS` (bao gồm Redis `4/4 PASS`), Vitest `64/64 PASS` và frontend build PASS. JUnit tương ứng nằm trong thư mục Temp của máy chạy. Kết quả lịch sử hoặc một test đơn lẻ không chứng minh mọi test case thủ công của checkout hiện tại PASS.

Ba workbook trong `TestCase/` có sheet `CURRENT_HEAD` ghi rõ kết quả tự động của checkout này. Các ca API thủ công vẫn mang kết quả lịch sử `202 Passed / 5 Failed / 3 Blocked`; các ca màn hình là `102 Passed / 2 Failed / 7 Blocked`. Những ca này cần chạy lại và xử lý lỗi hoặc dependency thực tế. Không đổi trạng thái thành Passed chỉ để đạt tỷ lệ 100%.
