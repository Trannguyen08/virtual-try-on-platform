# PHASE 5B.3 — REFUND TECHNICAL ACCEPTANCE REPORT

- **Ngày thực hiện:** 14/12/2026
- **Vai trò đánh giá:** Senior QA Engineer · Financial Systems Reviewer · Full-Stack Security Engineer
- **Nhánh & Commit nền:** `feature/phase-1-ecommerce-core` @ HEAD `c42a06e` (bảo toàn 100% working tree chưa commit Phase 2 → 5B.2; không reset/clean/stash, không commit/push/merge/deploy, không chạm DB chính `tryon`).
- **Kết luận tổng hợp:**
  - **Technical Scope Phase 5B (Internal Refund Reservation, COD Manual Workflow, Hashed Evidence, Admin/Customer UI, Dashboard SQL, Migrations `0018`–`0020`):** **TECHNICAL GO (Có điều kiện dọn 1 test harness cũ ngoài `test_*.py`)**
  - **Financial Settlement & Production Rollout:** **STRICT NO-GO**
  - **Chuyển sang Phase 5C:** **CHƯA TỰ ĐỘNG CHUYỂN** (chờ chốt điều kiện ở Mục 9).

---

## 1. Source Fingerprint & Môi trường Kiểm thử Cô lập

### 1.1. Source Fingerprint (Trước và Sau Nghiệm thu)
Manifest SHA-256 chuẩn hóa (`json.dumps(files, sort_keys=True, separators=(',',':'))`) bao phủ toàn bộ **509 file** mã nguồn, cấu hình và test (`alembic.ini`, `pytest.ini`, `pyproject.toml`, `backend/`, `frontend/src/`, `frontend/{package,tsconfig}.json`, `frontend/vite.config.ts`, `shared/`, `body/`, `garment/`, `fit/`, `ai/`, `tests/`):

| Thời điểm | SHA-256 Fingerprint | Số file | Thay đổi so với Baseline |
| --- | --- | :---: | :---: |
| Trước kiểm thử (`baseline-source-manifest.json`) | `b87c6c86b1ee625210687e0b926f9c10afabf8bf38a8caef3898feab786ee358` | 509 | — |
| Phạm vi Commerce (`commerce_scope_fingerprint`) | `fcb22349844e988fd76e3279bfaf51a524d9943b32660b8fd269a59290438186` | 381 | — |
| Sau toàn bộ Phần 1–5 (`source-verification.json`) | `b87c6c86b1ee625210687e0b926f9c10afabf8bf38a8caef3898feab786ee358` | 509 | **`[]` (0 file đổi)** |

### 1.2. Môi trường Thực thi Cô lập
- **OS & Runtime:** Windows 11, Python `3.11.9` (`.venv`), pytest `9.1.1`, Node.js `v24.21.0`, Vite `6.4.6`, Vitest `5.1.2`.
- **PostgreSQL Test Cô lập:** Docker `postgres:16-alpine` → **PostgreSQL 16.15** (`vfit-phase5b3-pg`, cổng `127.0.0.1:55433`), sử dụng các DB dùng một lần `phase3_acceptance_5b3`, `phase2_shopping_5b3`, `phase3_browser_5b3` và schema UUID tự hủy theo từng test.
- **Redis Test Cô lập:** Docker `redis:7-alpine` → **Redis 7.4.12** (`vfit-phase5b3-redis`, cổng `127.0.0.1:6389`).
- **Browser E2E Cô lập:** Microsoft Edge Headless qua Playwright Python, Backend Uvicorn tạm tại `http://127.0.0.1:18083`, Frontend Vite tạm tại `http://127.0.0.1:15175`, Garment3D ở chế độ `mock` trên thư mục tạm, tài khoản/đơn hàng/mã chứng từ hoàn toàn tổng hợp (`@example.com`).
- **Dọn dẹp sau kiểm thử:** Toàn bộ tiến trình Uvicorn/Vite tạm và 2 container `vfit-phase5b3-pg`, `vfit-phase5b3-redis` đã dừng và xóa sạch sau khi thu thập đầy đủ log/XML. Database chính `tryon` (`5432`) không được kết nối hay migrate.

---

## 2. Tổng hợp Kết quả Kiểm thử (PASS / FAIL / SKIP / BLOCKED)

| Phần | Hạng mục kiểm thử | Lệnh thực thi chính | PASS | FAIL | SKIP | BLOCKED |
| --- | --- | --- | :---: | :---: | :---: | :---: |
| **Phần 1A** | PostgreSQL Commerce / Payment / Refund / Shipping / Returns / Voucher / Admin (`15` file `test_*.py`) | `pytest tests/integration/test_{shopping,orders,order_hardening,checkout_consistency,payment_attempts,payment_deadlines,money_boundaries,money_contract,vouchers,shipping,returns,return_management,refund_requests,refund_workflow,admin_rbac_concurrency}.py` | **140** | **0** | **0** | **0** |
| **Phần 1A-ext** | Script standalone kiểm tra downgrade `0008↔0009` cũ (`redis_money_migration_test.py`) | `pytest tests/redis_money_migration_test.py` | **0** | **1** *(Bug #1)* | **0** | **0** |
| **Phần 1B + 1C** | Toàn bộ Backend Pytest Regression (`tests/`, gồm cả `tests/redis` trên cổng cô lập `6389`) | `pytest` + `pytest tests/redis` | **562** | **0** | **0** | **0** |
| **Phần 2** | Concurrency & Financial Invariants chuyên sâu trên PostgreSQL (`TC-5B3-P2-01..05`) | `pytest scratch/test_phase5b3_concurrency_and_migration.py` | **5** | **0** | **0** | **0** |
| **Phần 3** | Clean/Legacy Migration `0001→0020`, `0018→0019→0020`, Downgrade Guards & `compare_metadata` (PG + SQLite) | `pytest scratch/test_phase5b3_concurrency_and_migration.py tests/security/test_phase0_migrations.py` | **4** | **0** | **0** | **0** |
| **Phần 4** | Frontend Vitest toàn bộ + TypeScript / Vite Production Build | `npx vitest run` & `npm run build` | **50** (+ Build PASS) | **0** | **0** | **0** |
| **Phần 5** | Playwright Edge Browser E2E (12 kịch bản đầu-cuối + HTTP Matrix `401/403/404/409/422` + Pagination + DB/Stock/Audit Asserts) | `python scratch/e2e_phase5b3_acceptance.py` | **12** | **0** | **0** | **0** |
| **Ngoài phạm vi** | Hoàn tất chuyển tiền thật (`completed`), đối soát tự động VNPay/Ngân hàng/Carrier thật, Net Revenue đã xác minh | Bị khóa có chủ đích theo thiết kế an toàn tài chính | — | — | — | **BLOCKED** |

> *(Lưu ý: Lượt đầu chạy Phần 1B khi container Redis tạm gắn cổng `56380` có 3 bài `tests/redis/*` báo timeout do test hardcode cổng `127.0.0.1:6389`; sau khi gắn đúng cổng cô lập `6389` ở Phần 1C, toàn bộ `4/4` bài Redis PASS trong `3.49s`, nâng tổng bộ chuẩn `pytest` lên **562/562 PASS, 0 SKIP**).*

---

## 3. Nghiệm thu Chi tiết Từng Phần

### Phần 1 — Backend Regression & Transaction Consistency
- **Toàn bộ 140/140 test tích hợp PostgreSQL** trong nhóm `test_*.py` đều **PASS (0 SKIP)**:
  - Rollback nguyên tử khi ghi `AuthAuditLogRecord` thất bại (`TC-P43-03`, `TC-REFUND5B1-03`, `TC-RETURN5A-07`): không để lọt bản ghi `payment_refunds` hoặc `refund_workflow_events` mồ côi.
  - Nhất quán `orders` ↔ `payments` ↔ `payment_refunds` ↔ `return_requests`: mọi thao tác tạo/chuyển trạng thái hoàn tiền đều khóa tuần tự `OrderRecord` → `PaymentRecord` → `PaymentRefundRecord` bằng `SELECT ... FOR UPDATE`.

### Phần 2 — Concurrency & Financial Invariants (`TC-5B3-P2-01` → `TC-5B3-P2-05`)
1. **Hai yêu cầu hoàn tiền đồng thời (`TC-5B3-P2-01`, `TC-P43-02`, `TC-RETURN-04`):** Đồng bộ bằng `Barrier(2)` trên PostgreSQL khi mỗi request xin hoàn số tiền hợp lệ riêng lẻ nhưng tổng vượt COD đã thu → kết quả chính xác `[201, 409 REFUND_AMOUNT_EXCEEDED]`; tổng reservation không bao giờ vượt `payment.amount`.
2. **Approve đồng thời & Process/Reconcile đồng thời (`TC-5B3-P2-02`, `TC-REFUND5B1-02`):**
   - Hai admin cùng bấm `approved` đồng thời với 2 `operation_key` khác nhau → `[200, 409 INVALID_REFUND_TRANSITION]`, chỉ ghi đúng 1 workflow event.
   - Hai request đồng thời chuyển `approved → processing` → `[200, 409]`.
   - Hai request đồng thời trên refund `processing`: một bên đánh dấu `failed`, một bên gửi `manual-evidence` (`requires_reconciliation`) → `[200, 409]`, chuỗi sự kiện tuần tự không rẽ nhánh kép.
3. **Idempotency trùng key & lệch payload (`TC-5B3-P2-03`):**
   - Cùng `Idempotency-Key` + cùng payload trên `POST /admin/payments/{id}/refunds`, `POST /admin/refunds/{id}/transition`, và `POST /admin/refunds/{id}/manual-evidence` đều trả kết quả cũ idempotent, không tạo bản ghi/event thứ hai.
   - Cùng `Idempotency-Key` + khác payload trả `409 IDEMPOTENCY_CONFLICT` / `409 EVIDENCE_ALREADY_RECORDED`.
4. **Quy tắc giữ và giải phóng hạn mức (`TC-5B3-P2-04`):**
   - Refund `100%` chuyển sang `rejected` giải phóng toàn bộ hạn mức → tạo lại yêu cầu hoàn `100%` thành công (`201`).
   - Refund ở trạng thái `failed` hoặc `requires_reconciliation` **tiếp tục giữ hạn mức** → mọi yêu cầu vượt phần còn lại đều bị chặn `409 REFUND_AMOUNT_EXCEEDED`.
5. **Cô lập Tồn kho & Trạng thái Thanh toán (`TC-5B3-P2-01`, `TC-5B3-P2-04`):**
   - Xuyên suốt tất cả 6 trạng thái hoàn tiền (`pending_external`, `approved`, `rejected`, `processing`, `failed`, `requires_reconciliation`), `ProductVariantRecord.stock_quantity` và số dòng `InventoryMovementRecord` **không thay đổi** (tồn kho chỉ tăng đúng 1 lần cho phần `sellable` ở bước kiểm định hàng trả `inspect_item`).
   - `OrderRecord.payment_status` và `PaymentRecord.status` giữ nguyên `'paid'`, tuyệt đối không bị sửa thành refunded khi chưa quyết toán độc lập.
6. **Separation of Duties & Không rò rỉ chứng từ (`TC-5B3-P2-05`):**
   - Người đã `approve` refund cố ghi `manual-evidence` bị từ chối `403 INDEPENDENT_ACTOR_REQUIRED`; chỉ admin độc lập thứ hai mới ghi nhận được (`200`).
   - Quét toàn bộ response của `POST /manual-evidence`, `GET /admin/refunds`, `GET /admin/refunds/{id}/events`, `GET /admin/payments/{id}/refunds`, `GET /orders/{id}/refunds`, `GET /api/auth/admin/audit-logs` và bảng `auth_audit_logs`: **không xuất hiện** cả chuỗi `reference` gốc lẫn `reference_hash` SHA-256.

### Phần 3 — Migration, Legacy Adoption, Downgrade Guards & Metadata (`TC-5B3-P3-01`, `TC-P0-08`)
- **Clean Upgrade & ORM Metadata Comparison:** Upgrade từ DB rỗng lên `head` (`20261214_0020`) trên cả PostgreSQL 16.15 và SQLite đều PASS; `compare_metadata(MigrationContext.configure(conn), Base.metadata) == []` (0 sai lệch bảng/cột/index/constraint).
- **Legacy Fixture Adoption & Bảo toàn `pending_external`:**
  - Nâng cấp từ schema pre-Alembic (`create_all` + `stamp 20261018_0002` → `head`) giữ nguyên dữ liệu `users`/`products` cũ (`TC-P0-08`).
  - Nâng cấp từ `20261214_0018` có sẵn bản ghi `payment_refunds(status='pending_external')` qua `20261214_0019` lên `20261214_0020`: bản ghi `pending_external` giữ nguyên trạng thái, không bị tự ý chuyển sang `approved` hay `completed`.
- **Downgrade & Guard Verification trên PostgreSQL:**
  - Khi chỉ có `pending_external` (chưa có workflow event hay evidence), `downgrade` `0020 → 0018` và `upgrade` lại lên `head` thành công, bảo toàn dữ liệu và khớp `compare_metadata == []`.
  - Khi đã phát sinh dữ liệu ở `refund_workflow_events` hoặc trạng thái khác `pending_external`, `downgrade` về `0018` bị chặn đúng bởi `RuntimeError('Cannot downgrade while refund workflow data exists')` (kiểm chứng trong `rollback_migration_attempt`, đảm bảo nguyên vẹn schema).
  - Khi đã có bản ghi `refund_evidence`, `downgrade` về `0019` bị chặn đúng bởi `RuntimeError('Cannot downgrade while refund evidence exists')`.

### Phần 4 — Frontend Vitest, Build & HTTP Status Matrix
- `npx vitest run`: **50/50 PASS (11 test files)** trong `2.39s` (`part4-vitest.xml`).
- `npm run build` (`tsc && vite build`): **PASS** (`0` lỗi TypeScript; chỉ còn cảnh báo kích thước chunk Three.js `vendor-three` đã biết).
- Bao phủ đầy đủ:
  - Ma trận mã lỗi `401` (chưa đăng nhập), `403` (user thường hoặc trùng actor duyệt/đối soát; UI xóa nháp an toàn), `404` (IDOR xem đơn người khác / refund không tồn tại), `409` (xung đột trạng thái / idempotency; UI hiện nút `Tải lại & đối chiếu trạng thái` và `Hủy nháp thao tác này`), `422` (từ chối `status='completed'` hoặc `transfer_at` tương lai).
  - Retry cùng `Idempotency-Key` qua `sessionStorage` khi đứt mạng; **không lưu mã chứng từ gốc** vào `sessionStorage`.
  - Phân trang (`page=1`, `page=2` với `page_size=1` trả đúng 2 bản ghi độc lập, `total=2`) và lọc server-side theo mã đơn, trạng thái, ngày trên tab `Yêu cầu hoàn tiền` toàn hệ thống.
  - Không tồn tại nút `completed` / `Hoàn tất`; giao diện khách hàng phân biệt rõ cả 6 trạng thái và không bao giờ báo `"Đã hoàn tiền"`.

### Phần 5 — Browser E2E Đầu-Cuối trên Playwright Microsoft Edge (`ORD-AED5645DE7A44C469361E0AE6742735A`)
Tất cả **12/12 kịch bản** chạy thực trên trình duyệt với đối chiếu trực tiếp vào PostgreSQL sau mỗi bước (`0` `pageerror`):
1. **Customer mua COD (SL = 2, đơn giá `300.000 ₫`, ship `25.000 ₫`, tổng `625.000 ₫`):** DB `orders(pending/unpaid/cod)`, `payments(unpaid, 625000)`, tồn kho giảm `10 → 8`, `inventory_movements` ghi đúng `-2`.
2. **Admin #1 xử lý vận đơn, giao hàng & thu COD:** Tạo vận đơn `GHTK-SYNTHETIC`, chuyển `in_transit → delivered`, đơn `delivered`, xác nhận thu COD `625.000 ₫` → DB `orders(delivered/paid)`, `payments(paid)`, `payment_events(unpaid→paid)`, `shipments(delivered)`, `order_status_history(delivered)`.
3. **Customer kiểm tra chính sách 30 ngày & tạo 2 yêu cầu trả hàng (Partial 1/2 + Remaining 1/2 = Full 2/2):** DB tạo 2 `return_requests(requested)` có `policy_snapshot`, 2 `auth_audit_logs(commerce.return.requested)`, tồn kho giữ nguyên `8`.
4. **Admin #1 duyệt, nhận hàng (`restock=false`) & kiểm định từng dòng:**
   - Đợt trả #1 kiểm định `sellable = 1` → tồn kho tăng `8 → 9`, `inventory_movements` ghi đúng `+1` (`return:<id>:restock`).
   - Đợt trả #2 kiểm định `damaged = 1` → tồn kho giữ nguyên `9` (không nhập kho hàng hỏng).
5. **Tạo 2 Refund Reservations từ 2 Return đã kiểm định:** DB tạo 2 dòng `payment_refunds` (`300.000 ₫` × 2, `pending_external`); tồn kho giữ nguyên `9` (vẫn chỉ có 2 movements `[-2, +1]`), `orders.payment_status` và `payments.status` giữ nguyên `'paid'`.
6. **Admin #1 `approve` → `processing` & kiểm chứng chặn tự ghi chứng từ:** DB ghi 2 `refund_workflow_events` bởi `admin1`; giao diện hiện cảnh báo trùng người duyệt và khi Admin #1 cố bấm gửi chứng từ, backend chặn `403 INDEPENDENT_ACTOR_REQUIRED`, DB `refund_evidence` vẫn bằng `0`.
7. **Admin #2 (độc lập) lọc tab `Yêu cầu hoàn tiền` toàn hệ thống, mở chi tiết sự kiện/liên kết Return & ghi Manual Evidence:** Giao diện hiển thị đúng chuỗi sự kiện + thẻ liên kết Return.
8. **Refund chuyển sang `requires_reconciliation`:** DB lưu `refund_evidence` với `recorded_by = admin2` và `reference_hash = sha256(raw)` (`!= raw`), ghi workflow event thứ 3 `processing → requires_reconciliation` và `auth_audit_logs(commerce.refund.evidence_recorded)`.
9. **Financial Dashboard (`/admin/overview`):** Hiển thị chính xác từ SQL: `Đã ghi nhận thanh toán = 625.000 ₫` (không bị trừ), `Hạn mức hoàn đang giữ (Reserved) = 600.000 ₫`, `Hoàn tiền chờ duyệt ban đầu = 300.000 ₫`, `Hoàn tiền cần đối soát = 1 yêu cầu · 300.000 ₫`.
10. **Customer xem trạng thái hoàn tiền an toàn:** Chi tiết đơn hiển thị `Cần đối soát, chưa xác nhận đã hoàn tiền` và `Yêu cầu hoàn tiền đang chờ xử lý`; không có chữ `"Đã hoàn tiền"`, không lộ email/ID admin.
11. **Quét chống rò rỉ chứng từ toàn diện:** Quét toàn bộ HTML DOM của cả 3 phiên trình duyệt, `sessionStorage`/`localStorage`, bảng `auth_audit_logs` và file `part5-backend.log`: **0 xuất hiện** mã chứng từ gốc lẫn `reference_hash`.
12. **Khóa chặt `completed` khi chưa có xác minh độc lập:** UI không có nút hoàn tất; gọi trực tiếp API `transition` với `status='completed'` bị chặn `422`, trạng thái DB giữ nguyên `requires_reconciliation`.

---

## 4. Danh mục File Evidence (`report/phase5b3-refund-acceptance/`)

- Manifest & Git Hygiene:
  - [baseline-source-manifest.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/baseline-source-manifest.json)
  - [source-verification.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/source-verification.json)
  - [git-status-before.txt](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/git-status-before.txt) · [git-status-after.txt](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/git-status-after.txt)
  - [git-diff-stat-before.txt](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/git-diff-stat-before.txt) · [git-diff-stat-after.txt](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/git-diff-stat-after.txt)
- Phần 1 (Backend Regression & PostgreSQL/Redis Suites):
  - [part1-postgres-commerce.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-postgres-commerce.xml) · [part1-postgres-commerce.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-postgres-commerce.log)
  - [part1-full-regression.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-full-regression.xml) · [part1-full-regression.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-full-regression.log)
  - [part1-redis-6389.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-redis-6389.xml) · [part1-redis-6389.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part1-redis-6389.log)
- Phần 2 & Phần 3 (Concurrency, Financial Invariants & Migrations):
  - [part2-part3-acceptance.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part2-part3-acceptance.xml) · [part2-part3-acceptance.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part2-part3-acceptance.log)
- Phần 4 (Frontend Vitest & Production Build):
  - [part4-vitest.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part4-vitest.xml) · [part4-vitest.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part4-vitest.log) · [part4-build.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part4-build.log)
- Phần 5 (Playwright Edge Browser E2E & Server Logs):
  - [part5-browser-e2e-evidence.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part5-browser-e2e-evidence.json) · [part5-browser-e2e.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part5-browser-e2e.log)
  - [part5-backend.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part5-backend.log) · [part5-frontend.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/part5-frontend.log)

---

## 5. Bugs Xác nhận & Quan sát Kỹ thuật / Bảo mật

1. **Bug #1 — Lỗi Test Harness Lịch sử trong [redis_money_migration_test.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/tests/redis_money_migration_test.py#L29-L41) (Confirmed Test Bug, Severity: Low/Test-Only):**
   - File này đặt tên không theo `test_*.py` nên không chạy trong `pytest` mặc định. Khi gọi trực tiếp trên PostgreSQL, bước `migration('upgrade', '20261210_0008')` dừng schema ở revision `0008`, nhưng dòng 40 lại dùng ORM `OrderRecord(...)` ở HEAD (đã có thêm cột `payment_method`, `payment_deadline`, `promotion_snapshot` từ các migration `0010`–`0015`) khiến câu `INSERT` báo `UndefinedColumn: column "payment_method" of relation "orders" does not exist`.
   - *Hướng xử lý khi được phép sửa test:* Thay `db.add(OrderRecord(...))` ở bước seed revision `0008` bằng raw SQL `INSERT` đúng danh sách cột của revision `0008`.
2. **Bug #2 — Nợ tĩnh ngoài phạm vi commerce ở [mesh_generator.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/garment/mesh/mesh_generator.py) (Known từ Phase 0, Severity: Low):** Thiếu `from typing import Any` gây 2 cảnh báo Ruff `F821`.
3. **Quan sát UX #3 — Làm mới `ReturnPanel` trên đơn đang mở sẵn ở [AdminPayments.tsx](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/frontend/src/pages/admin/AdminPayments.tsx#L964-L972) (Non-blocking):**
   - `ReturnPanel` dùng `key={`return-${selected.id}`}`. Nếu admin đang mở sẵn chi tiết đơn X trong khi khách tạo yêu cầu trả hàng mới ở phiên khác, bấm lại nút `Chi tiết` trên đúng đơn X sẽ làm mới `selected`/`events`/`refunds` nhưng chưa kích hoạt `ReturnPanel` fetch lại cho tới khi admin đổi sang đơn khác/tab khác hoặc tải lại trang.
4. **Giới hạn Kiến trúc Bảo mật đã ghi nhận (Cần xử lý trước Production):**
   - **DB Ledger Immutability:** `refund_workflow_events` và `refund_evidence` chưa có trigger PostgreSQL hoặc tách quyền DB role để cấm `UPDATE`/`DELETE` trực tiếp từ kết nối DB.
   - **Độ mịn RBAC & SoD:** Role thực trong DB mới chỉ có `user` và `admin` (mọi `admin` đều có đủ `refund.approve`, `refund.process`, `refund.reconcile`). Backend đã cưỡng chế `approver != evidence_recorder`, nhưng chưa tách riêng người tạo yêu cầu (`requested_by`) khỏi người duyệt (`approved_by`) và chưa có role nhân viên theo bộ phận.
   - **SHA-256 Unsalted Hash cho `reference_hash`:** Dùng SHA-256 trực tiếp giúp kiểm tra trùng `UNIQUE(reference_hash)`, nhưng nếu mã tham chiếu ngắn/có quy luật đoán được thì người có quyền đọc trực tiếp bảng `refund_evidence` có thể dò ngược; khi lên production nên dùng HMAC-SHA256 với secret key lưu ở KMS/vault.

---

## 6. Business Policy Chưa Được Chốt (Cần Chủ Sản phẩm / Tài chính Phê duyệt)

1. **Chính sách Đổi trả (Phase 5A/5B):** Thời hạn 30 ngày kể từ mốc `delivered`, công thức hoàn tiền theo tỷ lệ integer VND làm tròn xuống khi có voucher, nguyên tắc không hoàn lại lượt voucher / phí vận chuyển, và quy định hàng `damaged` vẫn được hoàn tiền nhưng không nhập kho bán (trong khi `rejected` không hoàn tiền) hiện mới là quy tắc kỹ thuật mặc định.
2. **Tiêu chuẩn Chứng từ & Nguồn Xác minh Độc lập:** Loại bằng chứng nào đủ điều kiện chốt `completed` (sao kê ngân hàng đối soát tự động, webhook/API ngân hàng, biên lai đối soát kế toán ký số, hay IPN/refund query từ cổng thanh toán), thời gian lưu trữ và quy trình xử lý chênh lệch.
3. **Mô hình Phân quyền Vận hành:** Số lượng nhân sự và ma trận tách quyền thực tế giữa CSKH (`return_approver`), Kho (`warehouse_inspector`), Kế toán duyệt chi (`finance_approver`) và Kế toán đối soát ngân hàng (`finance_reconciler`).
4. **Hợp đồng Cổng Thanh toán Online (VNPay):** Quy ước đơn vị tiền tệ (`vnp_Amount` nhân 100), cơ chế IPN, QUERYDR và API hoàn tiền merchant hiện vẫn đang `BLOCKED`.

---

## 7. Quyết định GO / NO-GO

### 7.1. Technical GO / NO-GO (Phạm vi Kỹ thuật Phase 5B hiện có)
- **QUYẾT ĐỊNH: TECHNICAL GO (Có điều kiện sửa nhẹ `tests/redis_money_migration_test.py` khi mở đợt sửa code tiếp theo).**
- **Cơ sở:** Toàn bộ 562 bài pytest chuẩn, 140 bài tích hợp PostgreSQL commerce, 9 bài concurrency/migration chuyên sâu, 50 bài Vitest, bản build TypeScript/Vite và 12 kịch bản Browser E2E kèm kiểm chứng DB/stock/audit đều PASS 100% mà không cần chỉnh sửa bất kỳ dòng nghiệp vụ nào (`0` file thay đổi sau nghiệm thu).

### 7.2. Financial & Production GO / NO-GO
- **QUYẾT ĐỊNH: STRICT NO-GO cho vận hành hoàn tiền thật và triển khai Production.**
- **Cơ sở:** Hệ thống hiện dừng đúng ở bước giữ hạn mức và đối soát nội bộ chưa xác minh (`requires_reconciliation` / `manual_recorded_unverified`). Chưa có xác minh thanh toán độc lập, chưa có bảo vệ bất biến sổ cái ở tầng PostgreSQL trigger/grants, chưa tách role nhân viên chuyên biệt, chưa chốt chính sách tài chính và chưa chạy migration `0015`–`0020` trên DB chính sau quy trình backup chuẩn.

---

## 8. Điều kiện Tiên quyết Để Chuyển Sang Phase 5C

Chỉ được phép mở Phase 5C (hoặc mở trạng thái `completed` / báo cáo `net_revenue`) khi thỏa mãn **đầy đủ 6 điều kiện** sau:
1. **Chốt Business & Finance Policy:** Chủ dự án phê duyệt chính thức chính sách đổi trả/voucher/rounding và quy chuẩn nguồn xác minh hoàn tiền độc lập.
2. **Thiết kế Independent Verification & Immutable Ledger:** Bổ sung cơ chế đối soát độc lập cho bước `requires_reconciliation → completed` kèm PostgreSQL append-only trigger / DB privileges chống `UPDATE`/`DELETE` trên `refund_workflow_events` và `refund_evidence` (và chuyển sang HMAC-SHA256 cho mã tham chiếu).
3. **Granular Staff RBAC & Full Separation of Duties:** Tách role nhân sự thực tế (`cs_staff`, `warehouse_staff`, `finance_approver`, `finance_reconciler`) thay vì dùng chung một role `admin` toàn quyền.
4. **Dọn Test Harness Lịch sử:** Cập nhật `tests/redis_money_migration_test.py` dùng raw SQL tương thích schema `0008` (và import `Any` ở `garment/mesh/mesh_generator.py`).
5. **Chốt Git Checkpoint sạch:** Được user phê duyệt commit các thay đổi đang nằm trên working tree (`Phase 2 → Phase 5B.2`) thành các commit có kiểm soát trên feature branch.
6. **Kế hoạch Backup & Migration DB thực:** Có bản sao lưu được kiểm chứng khôi phục trước khi nâng cấp Alembic từ `0014` lên `0020` cho bất kỳ môi trường chạy thật nào.
