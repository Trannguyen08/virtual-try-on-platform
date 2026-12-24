# Phase 0 — Baseline Verification

**Ngày:** 12/12/2026\
**Nhánh:** `feature/phase-1-ecommerce-core`\
**HEAD:** `c42a06e`\
**Trạng thái:** **PARTIAL — chưa nghiệm thu đầy đủ**. Các luồng password login và COD trong test cô lập đạt; lint CI thất bại, Google OAuth/OTP thật và inference thực chưa được kiểm chứng trong lượt này. Không chuyển phase dựa trên giả định rằng các ca chưa kiểm tra đã đạt.

## 1. Phạm vi và bảo toàn dữ liệu

- Đã đọc [PROJECT_COMPREHENSIVE_SUMMARY](../PROJECT_COMPREHENSIVE_SUMMARY.md), [AI_PROJECT_CONTEXT](../AI_PROJECT_CONTEXT.md), active context, cấu hình, source/tests liên quan; đối chiếu branch, HEAD và working tree trước khi chạy.
- Git ban đầu: nhánh ahead remote-tracking 3 commit, có sẵn 3 báo cáo untracked `AI_PROJECT_CONTEXT.md`, `PROJECT_COMPREHENSIVE_SUMMARY.md`, `bao-cao-hien-trang-thuong-mai-dien-tu.md`. Giữ nguyên; không fetch, commit, push hay merge.
- Tạo PostgreSQL 16 và Redis 7 **container test riêng**, bind localhost. Migration `upgrade head` chỉ chạy trên DB test mới `phase3_baseline`; các bài PostgreSQL tạo schema test riêng. Backend browser test dùng DB test, storage tạm và provider Garment3D mock, không ghi vào DB chính. Không chạy migration trên DB chính.
- Hai container test và hai server browser test đã được dừng sau kiểm tra; không xóa container hay dữ liệu test. Không sửa code, dependency hoặc cấu hình ứng dụng; báo cáo và evidence là file mới. Không tải model weights.

## 2. Bảng kết quả

| Hạng mục | Kết quả | Phạm vi / bằng chứng |
| --- | --- | --- |
| PostgreSQL | **PASS** | Container test `postgres:16-alpine`, phiên bản 16.15, `pg_isready` thành công. Không kiểm chứng phiên bản/schema database chính trong lượt này. |
| Alembic | **PASS trên DB test** | `upgrade head`, `current` = `20261210_0014 (head)` và `alembic check` không phát hiện upgrade mới. [upgrade](../../report/phase0-baseline/alembic-upgrade.log), [check](../../report/phase0-baseline/alembic-check.log). |
| Redis | **PASS trên test** | Redis 7.4.12, `PING → PONG`; Redis integration nằm trong suite backend. Không kết luận Redis môi trường triển khai hiện tại đã sẵn sàng. |
| Backend unit/integration/security | **PASS 497/497** | `pytest` toàn suite, 0 fail/skip; dùng DB test và Redis test, không kết luận mọi bài đều chạy trên PostgreSQL hay với provider thật. [XML](../../report/phase0-baseline/backend.xml), [log](../../report/phase0-baseline/backend.log). |
| PostgreSQL checkout/payment | **PASS 66/66** | Checkout snapshot/idempotency, order/COD, payment attempt/deadline/refund và các ca cạnh tranh theo suite. [XML](../../report/phase0-baseline/postgres.xml), [log](../../report/phase0-baseline/postgres.log). |
| Frontend tests | **PASS 25/25** | Vitest. [XML](../../report/phase0-baseline/frontend.xml), [log](../../report/phase0-baseline/frontend.log). |
| Typecheck/build | **PASS** | `npm run build` gồm `tsc && vite build`; còn cảnh báo chunk > 500 kB. [log](../../report/phase0-baseline/frontend-build.log). |
| Python lint theo CI | **FAIL** | `ruff check . --select=E9,F63,F7,F82`: 2 lỗi F821 thiếu import `Any` ở [mesh_generator.py](../../garment/mesh/mesh_generator.py), dòng 53 và 236. File dùng postponed annotations; không suy luận đây là lỗi runtime đã tái hiện. [log](../../report/phase0-baseline/ruff.log). Không sửa source trong lượt baseline. |
| Frontend lint | **NOT TESTED** | `frontend/package.json` không khai báo lệnh lint; build có TypeScript check. |
| Health / password login / admin | **PASS trong test browser** | Backend và Vite test được mở thực; health trả 200, user login thành công, guest bị từ chối admin API 401, user 403, admin login/mở overview và analytics API 200. Tài khoản tổng hợp; [evidence](../../report/phase0-baseline/browser-ui.md). Không bao phủ toàn bộ UI/admin workflow. |
| COD UI browser hiện tại | **NOT TESTED** | COD đã kiểm tra trên PostgreSQL qua API/tests; lượt browser này không chạy toàn bộ catalog → COD → admin. Evidence COD browser lịch sử trước redesign không thay thế E2E HEAD hiện tại. |
| OTP/email thật | **NOT TESTED** | Auth/OTP có test tự động; SMTP bị vô hiệu cho test, không gửi email thực. |
| Google OAuth thật | **BLOCKED / NOT TESTED** | Unit/integration mô phỏng đi qua suite; chưa dùng tài khoản Google thật sau đồng bộ giờ ở HEAD này. Không lấy kết quả giả lập làm xác nhận thực. |
| Payment deadline worker | **PASS smoke** | Process độc lập `--once` trên PostgreSQL test, exit 0, batch rỗng; [log](../../report/phase0-baseline/payment-worker-final.log). Điều này không chứng minh worker chạy liên tục hay xử lý provider thật. |
| Image try-on worker | **PASS smoke, PARTIAL** | Tạo instance worker/repository độc lập và `run_once()` trên queue test rỗng, không claim job; [log](../../report/phase0-baseline/image-worker.log). Chưa chạy process worker dài hạn hoặc job/inference thật. |
| AI / 3D | **PARTIAL / BLOCKED** | GPU RTX 3060 Laptop 6144 MiB được `nvidia-smi` nhận; đường dẫn Blender trong cấu hình trỏ tới file tồn tại. Venv thiếu `torch`, `diffusers`, `accelerate`, `mediapipe`, `rembg`, `google.genai`; không thấy CatVTON `model/pipeline.py` tại đường dẫn mặc định. Chưa kiểm tra addon MPFB/weights/độ chính xác; không tải model. |
| VNPay / staging | **BLOCKED / NOT TESTED** | Adapter chưa nối IPN/checkout; merchant currency callback chưa được xác nhận. Không có giao dịch sandbox hay kiểm chứng HTTPS staging. |

## 3. Lệnh đã chạy

Các URL/credentials test thực được cấp riêng cho container và không đưa vào đây. Thay `<DB_TEST_URL>` bằng URL của **DB test cô lập** và không dùng DB chính. Kết quả logs/XML ở `report/phase0-baseline/`.

```powershell
# Chỉ trỏ vào DB test mới; lệnh này có ghi schema test.
$env:DATABASE_URL = '<DB_TEST_URL>'
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m alembic check

# Regression backend với DB/Redis test; SMTP/Google thực bị vô hiệu trong môi trường test.
.\.venv\Scripts\python.exe -m pytest --junitxml=report/phase0-baseline/backend.xml

# Suite PostgreSQL riêng: ORDERS_TEST_DATABASE_URL trỏ DB test tên bắt đầu phase3_.
$env:ORDERS_TEST_DATABASE_URL = '<DB_TEST_URL>'
.\.venv\Scripts\python.exe -m pytest tests/integration/test_checkout_consistency.py tests/integration/test_order_hardening.py tests/integration/test_orders.py tests/integration/test_payment_attempts.py tests/integration/test_payment_deadlines.py tests/integration/test_refund_requests.py --junitxml=report/phase0-baseline/postgres.xml

.\.venv\Scripts\python.exe -m ruff check . --select=E9,F63,F7,F82
.\.venv\Scripts\python.exe -m backend.services.payment_deadlines --once
```

Trong `frontend/`: `npm run test:run -- --reporter=junit --outputFile=../report/phase0-baseline/frontend.xml` và `npm run build`. Browser test dùng Edge headless, backend/Vite riêng và tài khoản tổng hợp. Image worker được gọi `run_once()` trực tiếp với DB test và hàng đợi rỗng. Lượt PowerShell đầu của payment worker ghi INFO ra stderr nên wrapper PowerShell báo lỗi dù log là INFO; đã chạy lại qua Python `subprocess`, xác nhận exit code thực 0 và giữ cả log đầu lẫn log cuối.

## 4. Cấu hình và dependency

- Backend cần `DATABASE_URL` trỏ DB phù hợp; schema phải tương thích Alembic head. JWT cần secret hợp lệ; production yêu cầu secret riêng đủ mạnh, không dùng default development. `.env` hiện không khai báo `JWT_SECRET_KEY`, nhưng không khẳng định biến môi trường tiến trình khác cũng thiếu. Không ghi giá trị secret vào evidence.
- OAuth thật cần Google client ID/secret, redirect URI đúng, Redis shared state và frontend origin phù hợp; SMTP thật cần cấu hình host/tài khoản gửi hợp lệ. Chỉ xác nhận các tên cấu hình Google/Redis/SMTP có giá trị trong file local, không xác minh credential hợp lệ hay gửi dữ liệu thật.
- Frontend cần `VITE_API_URL` phù hợp backend/CORS; local có thể dùng default. Staging/production cần HTTPS, cookie Secure, origin rõ ràng, shared Redis và proxy log an toàn.
- Blender/MPFB, GPU/CUDA và package/model phụ thuộc từng pipeline; file Blender tồn tại không chứng minh addon hay mô phỏng hoạt động. Không coi `MockProvider` hoặc Garment3D mock là inference thực. `backend/main.py` inject `MockProvider` cho legacy analyze/fit; image worker và CatVTON là luồng khác.

## 5. Phát hiện, rủi ro và khác biệt so với báo cáo cũ

1. **FAIL lint CI:** `garment/mesh/mesh_generator.py` dùng `Any` trong annotation nhưng không import. Hướng xử lý nhỏ đề xuất: bổ sung import và chạy lại lint/test M2 ở phase được giao; chưa áp dụng trong baseline.
2. **Google thật chưa xác nhận sau lỗi đồng hồ:** cần hoàn tất đăng nhập thật trong môi trường cho phép và kiểm tra logout/reload. Các test giả lập không đủ kết luận P0 đăng nhập Google thực đã giải quyết.
3. **COD browser tại HEAD chưa nghiệm thu:** 66 test PostgreSQL PASS cho API/transaction, nhưng cần browser E2E đầy đủ sau redesign/admin mới trước khi coi hành trình COD đã xác nhận đầu cuối.
4. **Cảnh báo build:** chunk frontend lớn; không làm build thất bại nhưng cần đo tải thực tế.
5. **Khác tài liệu cũ:** regression backend hiện 497 PASS ở HEAD `c42a06e`, so với 483 trong lượt trước admin; các lần chạy khác nhau và không cộng số. Trang admin hiện đã có nút chuyển trạng thái đơn; evidence COD browser cũ dùng API chuyển trạng thái không chứng minh UI mới.
6. **Dashboard:** source [admin_dashboard.py](../../backend/api/admin_dashboard.py) tính chuỗi biểu đồ từ đơn chưa hủy, gồm đơn chưa thanh toán, trong khi `paid_revenue` theo trạng thái paid. Đây là rủi ro nhãn/số liệu đã được ghi nhận, chưa sửa trong phase này.

## 6. Hướng khắc phục, rollback và phase tiếp theo

- Ưu tiên sửa lỗi lint nhỏ và chạy lại Ruff; kiểm thử Google OAuth thực/SMTP trong môi trường được phép và COD browser E2E trên DB test. Kiểm tra role/IDOR và các worker với job giả lập an toàn trước khi kết luận workflow hoàn chỉnh.
- Nếu xác định lỗi P0 ảnh hưởng đăng nhập hoặc COD, sửa và nghiệm thu lại trước khi chuyển Phase 1. Hiện password login browser và COD API PostgreSQL đạt; Google thật và COD browser tại HEAD vẫn **chưa được xác minh**, không tuyên bố toàn bộ P0 PASS.
- Không có thay đổi source/API/schema chính để rollback. Các file báo cáo/evidence mới và container test có thể được người vận hành dọn sau khi đã lưu evidence; không xóa dữ liệu hay các tài liệu untracked có sẵn. Nếu cần tái chạy, tạo DB/container test riêng và không dùng dữ liệu thật.
- Phase tiếp theo: chờ chỉ định sau khi các lỗi P0 xác định được xử lý; VNPay currency contract, sandbox và staging giữ BLOCKED theo yêu cầu trước.
