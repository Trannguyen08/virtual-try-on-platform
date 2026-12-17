# Kịch bản Load & Performance Testing bằng k6

## 1. Cài đặt k6 trên Windows
```powershell
winget install GrafanaLabs.k6
```
*(Hoặc chạy qua Docker nếu chưa cài local: `docker run --rm -i grafana/k6 run - < tests/load/k6/auth_load.js`)*

## 2. Chạy Backend ở chế độ đo tải (tăng rate limit để đo năng lực thật)
```powershell
$env:DATABASE_URL="sqlite:///./data/tryon_local.db"
$env:AUTH_RATE_LIMIT_MAX_REQUESTS="10000"
$env:GARMENT3D_PROVIDER="mock"
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

## 3. Chạy từng kịch bản k6
```powershell
# 1. Auth (Login + /api/auth/me)
k6 run tests/load/k6/auth_load.js

# 2. Admin API + Redis Cache (Overview, Users 10/trang, Audit Logs tìm không dấu)
k6 run tests/load/k6/admin_cache_load.js

# 3. Garment 2D-to-3D Upload & Polling
k6 run tests/load/k6/garment3d_upload_load.js
```

## 4. Kết quả đầu ra
Mỗi kịch bản tự xuất file JSON tóm tắt vào thư mục `report/` (đã nằm trong `.gitignore`):
- `report/k6-auth-summary.json`
- `report/k6-admin-cache-summary.json`
- `report/k6-garment3d-summary.json`
