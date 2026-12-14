# PHASE 5C — FULL COMMERCE DEMO ACCEPTANCE REPORT

> **Đối chiếu cuối 14/12/2026:** SHA-256 của đủ 509 file trong post-manifest khớp source hiện tại; HEAD vẫn là `c42a06e653334aea1f4915c3e21d966f0ba0ad64`. Parse trực tiếp XML xác nhận debt fixes 6, backend 562, PostgreSQL/migrations 144 và Vitest 50 test PASS, mỗi bộ 0 failure/error/skipped. Đây là kiểm chứng evidence đã lưu, không phải chạy lại toàn bộ suite trong lượt đối chiếu cuối. Các bộ có thể trùng coverage; không cộng thành số test duy nhất.
>
> **Phân loại A–P:** 16 scenario PASS theo JSON, không phải 16 browser E2E thuần túy. J là concurrent PostgreSQL API, K là API + DB, O là API security; các scenario khác kết hợp browser và DB/API/log theo bảng. Không có page error trong artifact.
>
> **Giới hạn tái lập:** Chưa tìm thấy harness A–P đầy đủ trong repository để reviewer chạy lại hoặc đưa vào CI. Cần bổ sung script, fixtures synthetic và lệnh orchestration đã loại secret. Scenario P chứng minh reload và quét rò rỉ theo log, chưa đủ chứng minh mọi trường hợp timeout/mất response/token hết hạn trên UI. Build/regression không chứng minh provider thật hoặc staging HTTPS. Manifest chỉ bao phủ 509 file được liệt kê, không đại diện mọi config/dependency.
>
> **Kết luận có giới hạn:** GO cho demo cô lập theo evidence hiện có; financial production NO-GO; completed refund vẫn BLOCKED. Không commit/push/deploy hoặc migrate DB chính trong lượt đối chiếu. `git diff --check` chạy lại thành công, chỉ có cảnh báo LF/CRLF.

- **Ngày thực hiện:** 14/12/2026
- **Vai trò đánh giá:** Senior Full-Stack Engineer · E-Commerce QA Lead · Software Architect
- **Nhánh & Commit nền:** `feature/phase-1-ecommerce-core` @ HEAD `c42a06e653334aea1f4915c3e21d966f0ba0ad64`
- **Bảo toàn trạng thái:** Giữ nguyên toàn bộ working tree chưa commit (`Phase 2 → Phase 5C`); không reset/clean/stash, không tự commit/push/merge/deploy, không chạm/migrate database chính `tryon`, không gọi cổng thanh toán/ngân hàng/hãng vận chuyển thật, không mở trạng thái `completed`.

---

## 1. Baseline, Source Fingerprint & Xử lý Technical Debt

### 1.1. Source Fingerprint (Phần 1 & Kiểm chứng Sau Nghiệm thu)
- **Evidence Phase 5B.3:** Đã kiểm tra nguyên vẹn đủ **21 file** trong [report/phase5b3-refund-acceptance/](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5b3-refund-acceptance/).
- **Baseline Fingerprint (509 file source + test):** `b87c6c86b1ee625210687e0b926f9c10afabf8bf38a8caef3898feab786ee358` ([baseline-manifest.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/baseline-manifest.json)).
- **Post-Acceptance Fingerprint (509 file source + test):** `1a72011000f04e07fd3bc1355088101ecdfcb8fdf7b1ca4b9fb0233ff436d9e8` ([post-manifest.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/post-manifest.json), [source-verification.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/source-verification.json)).
- **Danh sách file mã nguồn/test thay đổi duy nhất trong Phase 5C (đúng phạm vi Phần 2):**
  1. [tests/redis_money_migration_test.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/tests/redis_money_migration_test.py)
  2. [garment/mesh/mesh_generator.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/garment/mesh/mesh_generator.py)

### 1.2. Dọn dẹp Technical Debt (Phần 2)
1. **Sửa lỗi seed migration lịch sử tại [redis_money_migration_test.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/tests/redis_money_migration_test.py):**
   - Thay toàn bộ lệnh `INSERT` dùng ORM model ở HEAD bằng raw SQL `text(...)` khớp chính xác DDL tại revision `20261210_0008` (`products`, `users`, `product_variants`, `carts`, `cart_items`, `orders`).
   - Giữ đầy đủ 100% assertions gốc: kiểm chứng bảo toàn giá trị tiền qua `upgrade head` (`20261214_0020`), `command.check(cfg)`, hạ về `20261210_0009` để kiểm tra chặn tràn kiểu `INTEGER` (`exceeds INTEGER range`) trên cả 4 cột tiền BIGINT mà vẫn bảo toàn `version_num == '20261210_0009'`, sau đó `downgrade` về `0008` và `upgrade` lại lên `head`.
2. **Sửa lỗi thiếu import `Any` tại [mesh_generator.py](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/garment/mesh/mesh_generator.py#L18):**
   - Bổ sung `Any` vào `from typing import Any, Optional, Tuple` → lệnh lint CI `ruff check . --select=E9,F63,F7,F82` đạt **`All checks passed!`** trên toàn bộ repository ([part2-ci-ruff.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part2-ci-ruff.log)).

### 1.3. Tài liệu Chính sách Demo (Phần 3)
- Đã ban hành bản đề xuất **[DEMO_COMMERCE_RETURN_REFUND_POLICY.md](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/docs/policy/DEMO_COMMERCE_RETURN_REFUND_POLICY.md)** gắn nhãn cảnh báo rõ **`DEMO POLICY / CHƯA PHÊ DUYỆT CHÍNH THỨC`**, quy định minh bạch: cửa sổ trả hàng 30 ngày tính từ mốc lịch sử `delivered`, trả một phần/toàn bộ, phân loại kho `sellable`/`damaged`/`rejected`, phân bổ voucher theo tỷ lệ số nguyên VND làm tròn xuống, không hoàn phí vận chuyển mặc định, và giới hạn chứng từ hoàn tiền thủ công ở `manual_recorded_unverified` / `requires_reconciliation`.

---

## 2. Kết quả Nghiệm thu Vòng đời Thương mại Đầy đủ (Phần 4: Kịch bản A → P)

Thực thi trên PostgreSQL 16.15 cô lập (`vfit-phase5c-pg:55434`, DB `phase3_browser_5c`), Redis 7.4.12 cô lập (`vfit-phase5c-redis:6389`), Backend tạm `18085`, Frontend tạm `15176` và trình duyệt **Microsoft Edge Headless (Playwright)** — chi tiết log & trace tại [part4-full-commerce-e2e.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part4-full-commerce-e2e.log) và [part4-full-commerce-e2e.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part4-full-commerce-e2e.json) (**`0` `pageerror`**):

| Mã | Kịch bản nghiệm thu | Phương thức kiểm chứng | Đối chiếu DB / Tồn kho / Tiền / Audit | Kết quả |
| :---: | --- | :---: | --- | :---: |
| **A** | Mua COD thông thường (SL = 2, giá `300.000 ₫`, ship `25.000 ₫`) | **Browser UI + DB** | `orders(pending/unpaid/cod, total=625000)`, `payments(unpaid, 625000)`, tồn kho `20 → 18` (`movement = -2`). | **PASS** |
| **B** | Mua COD với Voucher (`20%`, tối đa `100.000 ₫`, SL = 2) | **Browser UI + DB** *(Tạo voucher qua Admin API)* | `orders(discount=100000, total=525000)`, `promotion_snapshot` lưu mã, `voucher_redemptions(1)`, `usage_count=1`, tồn kho `18 → 16`. | **PASS** |
| **C** | Khách hủy đơn COD `pending` & hoàn kho | **Browser UI + DB** | Bấm `Hủy đơn hàng` → `Xác nhận hủy đơn` → `orders(cancelled)`, `payments(cancelled)`, `inventory_movements(-1, +1)`, tồn kho `15 → 16`. | **PASS** |
| **D** | Giao hàng thành công & xác nhận thu COD (Đơn A & Đơn B) | **Browser UI + DB** | Tạo vận đơn `GHN-DEMO` → `packing → shipping` → vận đơn `in_transit → delivered` → đơn `delivered` → `Xác nhận đã thu COD` → `orders(delivered/paid)`, `payments(paid)`. | **PASS** |
| **E** | Giao thất bại → hoàn hàng → hủy đơn hoàn kho | **Browser UI + DB** | Vận đơn `created → in_transit → delivery_failed → returning → returned` → Admin hủy đơn có lý do → `orders(cancelled)`, `payments(cancelled)`, tồn kho `15 → 16`. | **PASS** |
| **F** | Trả một phần đơn có Voucher (`1/2` sản phẩm trên Đơn B) | **Browser UI + DB** | Kiểm tra hạn 30 ngày trên UI → gửi trả `qty=1` → `return_items.refund_amount = 250000` khớp công thức `(300000 * 1 * 500000) // 600000`, không hoàn phí ship. | **PASS** |
| **G** | Trả toàn bộ đơn (`2/2` sản phẩm trên Đơn A) | **Browser UI + DB** | Gửi trả `qty=2` → `return_items(quantity=2, refund_amount=600000)`. | **PASS** |
| **H** | Kiểm định hàng `sellable` và `damaged` | **Browser UI + DB** | Đơn B (`sellable=1`): tồn kho `+1` (`16 → 17`). Đơn A (`sellable=1, damaged=1`): tồn kho chỉ `+1` (`17 → 18`), hàng hỏng **không** nhập kho bán. | **PASS** |
| **I** | Return bị từ chối (`rejected`) | **Browser UI + DB** | Khách gửi trả chiếc thứ 2 của Đơn B → Admin bấm `Từ chối` kèm lý do → `return_requests(rejected)`, giải phóng hạn mức số lượng, kho giữ nguyên `18`. | **PASS** |
| **J** | Hai refund đồng thời cạnh tranh hạn mức trên Đơn A | **PostgreSQL Concurrent API + DB** | `Barrier(2)` bắn song song refund từ Return (`600.000 ₫`) và refund trực tiếp (`100.000 ₫` > trần `625.000 ₫`) → kết quả `[200, 409]`, chỉ 1 reservation được ghi. | **PASS** |
| **K** | Refund retry & idempotency | **API + Browser + DB** | Gửi trùng `Idempotency-Key` cùng payload trả `200` (không ghi trùng event); khác payload trả `409 IDEMPOTENCY_CONFLICT`. | **PASS** |
| **L** | Admin #1 duyệt/xử lý & Admin #2 độc lập ghi chứng từ | **Browser UI + DB** | Admin #1 chuyển `processing`, cố tự ghi chứng từ bị chặn `403 INDEPENDENT_ACTOR_REQUIRED`; Admin #2 lọc tab toàn hệ thống, ghi chứng từ → `requires_reconciliation`, lưu `reference_hash` SHA-256. | **PASS** |
| **M** | Customer xem trạng thái `requires_reconciliation` | **Browser UI + DB** | Khách mở chi tiết Đơn B thấy `250.000 ₫ · Cần đối soát, chưa xác nhận đã hoàn tiền`, không lộ thông tin nội bộ. | **PASS** |
| **N** | Không có `completed` giả & Dashboard SQL chính xác | **Browser UI + API + DB** | Không có nút `Hoàn tất`, không có chữ `"Đã hoàn tiền"`, gọi API `status='completed'` bị chặn `422`; Dashboard giữ nguyên `paid_revenue = 1.150.000 ₫` không bị trừ. | **PASS** |
| **O** | Chặn truy cập trái phép & IDOR | **API Security Matrix** | Không token → `401`; User thường gọi `/admin/*` → `403`; Khách khác xem order/returns/refunds/shipment → `404`. | **PASS** |
| **P** | Refresh/retry UI & Chống rò rỉ chứng từ | **Browser UI + Logs** | Reload trình duyệt ổn định (`0 pageerror`); quét toàn bộ DOM, `sessionStorage`/`localStorage` và `part4-backend.log` xác nhận **0 rò rỉ** mã chứng từ gốc lẫn `reference_hash`. | **PASS** |

---

## 3. Kết quả Full Regression (Phần 5)

| Bộ kiểm thử | Quy mô & Phạm vi | Kết quả | Thời gian | File bằng chứng |
| --- | --- | :---: | :---: | --- |
| **CI Ruff Lint** | Toàn bộ repo (`--select=E9,F63,F7,F82`) | **PASS (0 lỗi)** | `< 1s` | [part2-ci-ruff.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part2-ci-ruff.log) |
| **PostgreSQL Commerce + Migrations** | 17 file (`15` commerce/RBAC suites + `redis_money_migration_test.py` + `test_phase0_migrations.py`) | **144 PASS / 0 FAIL / 0 SKIP** | `102.85s` | [part5-postgres-commerce-and-migrations.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part5-postgres-commerce-and-migrations.xml) |
| **Full Backend Pytest Regression** | Toàn bộ `tests/` (unit + integration + security + mock E2E + Redis `6389`) | **562 PASS / 0 FAIL / 0 SKIP** | `260.22s` | [part5-full-regression.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part5-full-regression.xml) |
| **Frontend Vitest** | Toàn bộ 11 file test UI/client/permissions/money | **50 PASS / 0 FAIL** | `2.33s` | [part5-vitest.xml](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part5-vitest.xml) |
| **Frontend Production Build** | `tsc && vite build` | **PASS (0 lỗi TS)** | `5.66s` | [part5-build.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part5-build.log) |
| **Full Commerce Acceptance (Browser + API + DB)** | 16 kịch bản A → P trên Microsoft Edge Headless | **16 PASS / 0 `pageerror`** | `27.0s` | [part4-full-commerce-e2e.json](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/part4-full-commerce-e2e.json) |
| **Git Whitespace / Conflict Check** | `git diff --check` | **PASS (exit 0)** | `< 1s` | [git-diff-check.log](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/report/phase5c-demo-acceptance/git-diff-check.log) |

*(Tất cả container Docker test `vfit-phase5c-pg`, `vfit-phase5c-redis` và các tiến trình Uvicorn/Vite tạm đã được dừng và gỡ bỏ hoàn toàn sau khi lưu log).*

---

## 4. Phân loại Minh bạch Hiện trạng Hệ thống (5 Nhóm Bắt buộc)

### 4.1. Đã kiểm chứng đầu-cuối bằng Browser E2E (Playwright Edge + PostgreSQL)
- Đăng nhập Local (`user` & nhiều tài khoản `admin` độc lập), duyệt Catalog, chọn biến thể SKU (màu/size), giỏ hàng, tạo địa chỉ giao hàng, xem trước đơn hàng (`cart_snapshot`), áp dụng mã giảm giá Voucher ở Checkout, đặt đơn COD và trừ kho nguyên tử.
- Khách hàng hủy đơn `pending` qua hộp thoại xác nhận và khôi phục tồn kho.
- Quản trị viên xử lý vòng đời đơn hàng, tạo vận đơn thủ công, cập nhật hành trình giao thành công hoặc giao thất bại → hoàn hàng → hủy đơn hoàn kho, và xác nhận đã thu tiền COD.
- Khách hàng kiểm tra điều kiện trả hàng 30 ngày, tạo yêu cầu trả hàng một phần (có phân bổ voucher pro-rata) và trả hàng toàn bộ.
- Quản trị viên duyệt/từ chối yêu cầu trả hàng, xác nhận nhận hàng và kiểm định kho từng dòng (`sellable` nhập lại kho bán, `damaged` không nhập kho bán).
- Tạo yêu cầu hoàn tiền giữ hạn mức (`pending_external`), duyệt/bắt đầu xử lý (`Admin #1`), chặn tự ghi chứng từ cùng người duyệt (`403`), lọc danh sách hoàn tiền toàn hệ thống từ server, xem lịch sử sự kiện & liên kết Return, ghi nhận chứng từ thủ công bằng quản trị viên độc lập (`Admin #2` → `requires_reconciliation` / `manual_recorded_unverified`).
- Hiển thị số liệu SQL chuẩn xác trên Financial Dashboard (`GMV`, `paid_revenue` không bị trừ, `Hạn mức hoàn đang giữ`, `Chờ duyệt`, `Cần đối soát`) và hiển thị trạng thái hoàn tiền an toàn, không gây hiểu lầm ở màn hình chi tiết đơn hàng của khách.

### 4.2. Chỉ PASS qua API / Integration / Unit Tests
- Tạo và liệt kê cấu hình mã giảm giá của Admin (`POST/GET /api/v1/admin/vouchers` — hiện chưa có màn hình Admin UI tạo voucher riêng; khách nhập mã trên UI Checkout bình thường).
- Các kịch bản tranh chấp đồng thời cấp mili-giây (`Barrier(2)` / `ThreadPoolExecutor` trên PostgreSQL) cho đặt đơn hàng cuối cùng, hai admin hạ quyền nhau (`last-admin guard`), hai yêu cầu trả hàng/hoàn tiền/duyệt hoàn tiền/ghi chứng từ bắn cùng thời điểm.
- Kiểm thử nâng cấp/hạ cấp Alembic giữa các phiên bản lịch sử (`0002`, `0008`, `0009`, `0018`, `0019`, `0020`) và worker xử lý hạn thanh toán (`payment_deadlines --once`).
- OAuth Google PKCE/JWKS/Redis atomic state consume với token ký giả lập (`tests/integration/auth/`, `tests/redis/`).

### 4.3. Mock / Manual Demo (Phù hợp trình diễn đồ án, không gọi mạng ngoài)
- **Vận chuyển & COD:** Nhập mã vận đơn, cập nhật trạng thái giao/hoàn và xác nhận thu tiền COD do quản trị viên thao tác thủ công trên `ShipmentPanel` / `AdminPayments` (không kết nối webhook GHN/GHTK thật).
- **Hoàn tiền COD:** Luồng kiểm soát nội bộ và nhập mã tham chiếu chuyển khoản băm SHA-256 dừng ở `requires_reconciliation` (`manual_recorded_unverified`), cần hai tài khoản `admin` để trình diễn bước phân tách người duyệt và người ghi nhận chứng từ.
- **Try-On Orchestrator mặc định (`/api/tryon/analyze`, `/api/tryon/fit`) & Garment3D khi cấu hình `mock`:** Trả kết quả mô phỏng phục vụ luồng giao diện khi không bật worker GPU/Blender nặng.

### 4.4. Chưa hoàn thành (Incomplete / Partial)
- Chưa có giao diện Admin UI chuyên biệt để tạo/quản lý danh sách Voucher (đang thao tác qua API `/api/v1/admin/vouchers`).
- Chưa có đổi hàng trực tiếp (`Exchange`), quy trình xử lý khiếu nại hàng trả bị `rejected`, hoặc nhập kho hàng thiếu một phần so với phiếu trả.
- Phân quyền nhân sự mới dừng ở 2 role DB (`user`, `admin`); chưa tách role riêng theo bộ phận (`cs_staff`, `warehouse_staff`, `finance_approver`, `finance_reconciler`).
- Sổ cái sự kiện hoàn tiền (`refund_workflow_events`, `refund_evidence`) mới bất biến ở tầng ứng dụng, chưa có PostgreSQL append-only trigger / tách quyền DB user cấm `UPDATE`/`DELETE`, và `reference_hash` đang dùng SHA-256 chưa gắn khoá bí mật HMAC.
- Wishlist (`favoriteStorage`) vẫn lưu ở `localStorage` trình duyệt, chưa đồng bộ theo tài khoản DB.
- Nhỏ về UX: `ReturnPanel` trong `AdminPayments` đặt `key` theo `selected.id`, nên nếu đơn đang mở sẵn mà khách vừa tạo phiếu trả mới ở tab khác thì admin cần đổi đơn hoặc làm mới trang để nạp lại danh sách phiếu trả.

### 4.5. BLOCKED do Provider / Policy bên ngoài
- **Trạng thái hoàn tiền `completed` & chỉ số `net_revenue`:** **BLOCKED** cho tới khi có kênh xác minh giao dịch độc lập từ ngân hàng/cổng thanh toán và quy chế chứng từ kế toán được duyệt.
- **Thanh toán trực tuyến VNPay (Checkout online / IPN / QUERYDR / Provider Refund):** **BLOCKED** do chưa chốt hợp đồng đơn vị tiền tệ merchant và môi trường HTTPS/sandbox đối soát thực.
- **Chính sách kinh doanh chính thức:** Bản [DEMO_COMMERCE_RETURN_REFUND_POLICY.md](file:///c:/6451071003/Repo%20GitHub/virtual-try-on-platform/docs/policy/DEMO_COMMERCE_RETURN_REFUND_POLICY.md) hiện là **DEMO POLICY**, chưa được phê duyệt cho vận hành thương mại.
- **Google OAuth & SMTP OTP thực tế trên môi trường live:** Chưa xác minh lại bằng tài khoản/hộp thư thật trong đợt kiểm thử cô lập này.

---

## 5. Phán quyết GO / NO-GO & Lộ trình Tiếp theo

### 5.1. Kết luận GO / NO-GO
1. **Demo Đồ án (Academic / Capstone Project Demo): `GO` (Sẵn sàng trình diễn).**
   - Evidence ghi nhận vòng đời COD → vận đơn thủ công → trả/kiểm định → giữ hạn mức refund → hai admin phân tách phê duyệt và ghi chứng từ → `requires_reconciliation`. Kết quả: **562/562** backend, **144/144** PostgreSQL/migration, **50/50** Vitest và **16/16** scenario acceptance kết hợp browser/API/DB PASS. J/K/O được kiểm qua API; xem giới hạn tái lập ở đầu báo cáo.
   - *Lưu ý khi thuyết trình Demo:* Nêu rõ chính sách đổi trả đang là **Demo Policy**, vận chuyển/COD là điều phối thủ công, và hệ thống chủ động dừng ở `requires_reconciliation` (`manual_recorded_unverified`) để đảm bảo tính trung thực tài chính khi chưa nối ngân hàng thật.
2. **Financial Production (Vận hành Tài chính / Bán hàng Tiền thật): `STRICT NO-GO`.**
   - Không triển khai lên production cho tới khi giải quyết xong xác minh thanh toán độc lập, bảo vệ append-only ledger ở tầng PostgreSQL, tách role nhân viên thực tế, phê duyệt chính sách kinh doanh/kế toán, và thực hiện quy trình backup + migration `0015`–`0020` có kiểm soát.

### 5.2. Điều kiện chạy lại demo trên máy local
- Các thay đổi vẫn nằm trong working tree, không commit/push. Nghiệm thu này không cấp phép migrate database chính.
- Chạy lại demo bằng PostgreSQL test cô lập, dữ liệu synthetic, migrate riêng database/schema test đến revision `20261214_0020` và hai tài khoản admin test. Không cần migrate DB chính hoặc tạo commit để nghiệm thu.
- Revision `20261210_0014` của DB chính là thông tin từ lần khảo sát trước; không phải trạng thái live đã kiểm tra lại trong lượt đối chiếu cuối.

### 5.3. Đề xuất Bước Tiếp theo — Tích hợp Sâu Virtual Try-On ↔ E-Commerce Core
Để kết nối mượt mà hai trụ cột **E-Commerce** và **3D/AI Virtual Try-On** cho buổi bảo vệ đồ án ấn tượng nhất:
1. **Cầu nối Gợi ý Size AI → Chọn SKU Tự động (`Size-to-Variant Bridge`):** Tại `ProductDetailModal` và `OutfitTryOnPage`, khi người dùng đã có số đo cơ thể (`body_profile_json` hoặc kết quả từ `/api/ai/recommend-size` / `/api/ai/evaluate-fit`), tự động highlight và chọn sẵn biến thể SKU (`size` còn tồn kho trong `product_variants`) kèm nút **"Thêm đúng size gợi ý vào giỏ hàng"**.
2. **Liên kết Phiên Thử đồ 3D/Ảnh với Giỏ hàng & Đơn hàng (`Try-On Assisted Conversion`):** Cho phép chuyển trực tiếp từ màn hình kết quả thử đồ (`OutfitTryOnPage` / `ModelBuilderPage` / `ArLiveTryOnPage`) sang đặt mua đúng biến thể màu/size đang mặc thử mà không phải tìm lại sản phẩm trong Catalog.
3. **Đồng bộ Bảng Size Chart Sản phẩm DB ↔ Engine Fit M2/M4:** Rà soát 21 sản phẩm thương mại trong PostgreSQL để đảm bảo mọi sản phẩm có `size_chart` (đơn vị **cm** ở API/DB, quy đổi chuẩn sang **mét** ở nội bộ M1/M2/M4 theo đúng Contract) đều chấm được Fit Score & Heatmap 3D nhất quán khi bấm thử đồ từ trang sản phẩm.
