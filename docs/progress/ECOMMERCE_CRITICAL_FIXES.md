# E-Commerce — Critical fixes

Ngày 14/12/2026. Branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e653334aea1f4915c3e21d966f0ba0ad64`. Bảo toàn working tree từ Phase 1–4B; không reset/clean/stash, commit/push/merge/deploy hoặc migrate DB thực.

## 1. BUG-01: void shipment làm order kẹt

**Root cause:** `transition_in_transaction` kiểm shipment khi cancel/delivered nhưng không kiểm khi chuyển sang shipping. Vì vậy confirmed→void shipment→packing→shipping đều thành công; sau đó cancel yêu cầu returned, delivered yêu cầu delivered, trong khi voided terminal và order chỉ có một shipment. Audit trước đã tái hiện; **5 regression cases mới đều FAIL trước sửa** tại [shipping-before.xml](../../report/ecommerce-critical-fixes-20261214/shipping-before.xml).

**Contract được giữ:** một shipment/order, không thêm replacement workflow hoặc schema. Order có shipment `voided`, `returning`, `returned` bị từ chối khi chuyển sang shipping bằng 409 `SHIPMENT_NOT_DISPATCHABLE`. Order không có shipment giữ tương thích cũ. Đơn có vận đơn active tiếp tục bị chặn cancel; vận đơn returned/voided cho phép cancel nếu các guard thanh toán hiện có cho phép. Các row shipping/voided do phiên bản cũ cũng có thể được admin cancel để phục hồi. Không sửa dữ liệu cũ bằng migration.

Order và shipment tiếp tục khóa theo thứ tự order→shipment trong cùng transaction. Nếu void thắng race, shipping bị từ chối; nếu shipping thắng, void bị từ chối theo guard hiện có và vận đơn tiếp tục được giao/hoàn hợp lệ. Cancel vẫn terminal, kho/movement/payment/audit cùng transaction; không thêm lần trừ/hoàn kho ngoài workflow cũ.

**Tests:** TC-CRITICAL-01 (voided/returning/returned), 02 (phục hồi row cũ), 03 (PG race void/dispatch và hủy sau đó), cộng các test cancel/concurrency/COD hiện có.

## 2. BUG-02: refund intent bị đổi key khi retry

**Root cause:** form admin cũ tạo key bằng `Date.now()` mỗi lần gọi. Nếu server đã ghi request mà response bị mất, retry trở thành một request mới. Audit có bằng chứng hai 201 cùng amount/reason nhưng khác key, hai pending reservations; chưa có tiền được chuyển.

**Sửa:** `adminRefundIntent` lưu key UUID, amount dạng chuỗi VND và reason trước khi gửi, trong sessionStorage theo actor/payment. Form khôi phục intent khi mở lại chi tiết sau remount; khóa fields khi kết quả chưa rõ. `useRef` chặn duplicate submit đồng bộ. Retry tra API bằng key: tìm thấy thì hoàn tất phục hồi UI; chỉ khi lookup 404 mới gửi lại payload/key cũ. Lỗi lookup khác giữ intent, không suy là chưa ghi request. Thành công xóa intent và trống form, cho phép tạo một refund hợp lệ khác với key mới. 422 hoặc lỗi vượt hạn mức xác định cho phép sửa form; lỗi mạng/auth/kết quả chưa rõ tiếp tục giữ intent.

**API bổ sung, không đổi schema:** `GET /api/v1/admin/payments/{payment_id}/refunds/by-idempotency-key`, header `Idempotency-Key`, guard `payments.read`, 200 khi tìm được và 404 `REFUND_NOT_FOUND` khi chưa có. Key không đưa lên URL. API tạo refund và giới hạn tổng tiền đã thu giữ nguyên; frontend kiểm amount response bằng `parseMoney`, không qua float.

**Tests:** TC-CRITICAL-WEB-01 response lost→remount→lookup không POST lần hai; WEB-02 timeout→lookup404→POST cùng key/payload, double click, intent mới hợp lệ; WEB-03 lookup403 không tạo request mới; CLIENT-01 header/key/money validation; backend TC-CRITICAL-04 lookup/retry/quyền/scoping và hai intent hợp lệ. Same-key concurrent refund test hiện có tiếp tục chạy.

**Giới hạn:** sessionStorage bảo toàn trong cùng browser tab qua remount/reload; không phải hệ thống chia sẻ refund intent giữa thiết bị hoặc tabs độc lập. Các ý định mới thực sự được phép tạo mới. Clearing storage bằng tay có thể làm mất khả năng phục hồi intent tại UI, cần đối chiếu danh sách request trước khi thao tác. Chưa triển khai tiền hoàn thật; mọi request vẫn `pending_external`.

## 3. TEST-01 và TEST-02: fixture và downgrade isolation

**Legacy fixture:** exclusion list dựa trên metadata mới vô tình dựng cả vouchers/shipments/returns trong schema giả lập legacy, rồi stamp revision cũ. Migration tạo lại bảng gây `table vouchers already exists`. Đổi sang allowlist tên bảng thuộc legacy và assert đúng tập bảng trước khi migrate. Giữ toàn bộ assertion legacy user/data, compare_metadata, upgrade/downgrade/reupgrade; không thêm skip, không sửa migration để bỏ qua drift.

**Downgrade isolation:** các test bắt RuntimeError bên trong `engine.begin()`, khiến DDL chạy trước guard có thể commit. Test payment tiếp theo trong module nhìn thấy schema thiếu `promotion_snapshot`. Thêm context `rollback_migration_attempt`: mở transaction, SQLite explicit BEGIN để DDL cũng nằm trong transaction, luôn rollback khi rời context. Sau đó xác minh Alembic head và compare_metadata với models. Dùng trong toàn bộ guard tests order/payment attempts/provider/refunds liên quan. Không khôi phục bằng cách xóa dữ liệu hoặc stamp head giả.

PostgreSQL suite bao gồm đủ các ca guard và các test P42 chạy tiếp, không chỉ chạy riêng từng test. Bổ sung lượt SQLite guard riêng để kiểm tra phần explicit BEGIN.

## 4. File thay đổi trong nhiệm vụ này

| File | Lý do |
| --- | --- |
| `backend/services/orders.py` | Guard dispatch và đường cancel phục hồi shipping/voided. |
| `backend/api/orders.py` | Endpoint lookup refund theo key, kiểm quyền backend. |
| `frontend/src/api/paymentsApi.ts` | Lookup client, lỗi có status/code, kiểm money. |
| `frontend/src/services/adminRefundIntent.ts` | Intent lưu theo actor/payment, validate dữ liệu lưu. |
| `frontend/src/pages/admin/AdminPayments.tsx` | Lưu/khôi phục intent, lookup trước retry, khóa submit/fields. |
| `frontend/src/pages/admin/AdminPayments.test.tsx`, `frontend/src/api/commerceClients.test.ts` | Regression UI/client cho refund intent. |
| `tests/integration/test_shipping.py` | State transition, recovery và race regressions. |
| `tests/integration/test_refund_requests.py` | Lookup/retry/authorization và rollback guard. |
| `tests/integration/test_payment_attempts.py`, `tests/integration/test_orders.py` | Rollback toàn bộ migration attempt trong guard tests. |
| `tests/migration_helpers.py` | Context rollback và assertion schema/head sau guard. |
| `tests/security/test_phase0_migrations.py` | Legacy table allowlist, không kéo module mới vào fixture cũ. |

Không sửa schema/migration, shipping provider, refund execution hoặc nghiệp vụ return. Các thay đổi voucher/shipping/return và RBAC có sẵn từ trước được giữ lại; diff so với HEAD bao gồm chúng nên không được quy toàn bộ cho nhiệm vụ này.

## 5. Môi trường và kiểm thử trước/sau

Evidence mới: [report/ecommerce-critical-fixes-20261214](../../report/ecommerce-critical-fixes-20261214/). PostgreSQL test riêng `phase3_critical_fixes_20261214` trên container local test55441, mỗi module có schema UUID, Redis test6389. Backend browser18000/frontend15174 chỉ trỏ DB test; startup seed và Alembic chỉ chạy trên DB test. Garment3D mock, SQLite/output/assets tạm; cấu hình `.env` của Garment3D được cô lập trong runner ngoài repository. Không gọi Google/SMTP/payment/carrier thật.

| Kiểm tra | Trước sửa | Sau sửa |
| --- | --- | --- |
| Shipping regression mới | 5 FAIL/5, không skip | Có trong targeted và PG suite PASS. |
| PostgreSQL toàn nhóm commerce/payment/voucher/shipping/returns/admin concurrency | Audit 78 PASS/3 FAIL | **87 PASS**, 0 fail/skip — postgres.xml/log. |
| Backend targeted + migration legacy | Audit legacy fixture FAIL, P42 sau downgrade FAIL | **28 PASS** — targeted.xml/log. |
| SQLite downgrade guards | Schema có thể bị downgrade một phần | **4 PASS**, 26 deselected, không skip — sqlite-downgrade.xml/log; head/metadata được assert sau từng context. |
| Frontend toàn bộ, lượt cuối | Audit 34 PASS nhưng thiếu test BUG-02 | **38 PASS**, 0 fail/skip — frontend-final.xml/log. |
| Frontend TypeScript/Vite | Audit PASS | **PASS**, build-final.log; còn cảnh báo chunk lớn. |
| Browser COD | Audit PASS | PASS catalog/SKU/cart/address/order/history/admin/COD và một lần trừ kho — browser-e2e.md. |
| Browser COD + voucher | Audit PASS | PASS, kiểm discount10.000 và promotion snapshot, admin COD paid — browser-voucher.md. |
| Full backend regression | Audit 525 PASS/2 FAIL/6 SKIP (một lỗi cấu hình harness đã recheck) | **539 PASS**, 0 fail/error/skip, 255,84 giây — regression.xml/log. Các ca cần PostgreSQL cũng được chạy ở lượt full này. |
| Ruff scope theo nhóm lỗi CI và git diff check | Không áp dụng | **PASS**, ruff-scope.log và diff-check.log; diff check chỉ còn cảnh báo chuyển LF/CRLF. |

Lệnh: runner cô lập gọi `pytest` toàn suite với `ORDERS_TEST_DATABASE_URL` test; suite PostgreSQL riêng gọi các test orders/order_hardening/checkout_consistency/payment_attempts/payment_deadlines/refund_requests/vouchers/shipping/returns/admin_rbac_concurrency. `npm run test:run -- --reporter=junit --outputFile=<evidence>/frontend-final.xml`; `npm run build`. Browser dùng bản sao harness ngoài repository thay URL test và output path, không sửa source browser harness trong repo. Các lượt test cũ của audit vẫn được giữ nguyên.

## 6. Fingerprint, diff và bảo toàn thay đổi

Trước: **`2328a8921151e7eb5c732226520e22637549b6b41562a1e9501818a79a86e6c5`**, tập 354 source/test/config file. Sau: **`feca7cda4ad2a5e595ab4f1f02caeb78f36692947c213e8df588bdff00be74ae`**, 356 file cùng quy tắc manifest, thêm helper test và service intent. Manifest dùng SHA-256 path/hash chuẩn hóa, gồm source untracked nhưng không chứa `.env`, secrets, binary/assets hay report.

`baseline-manifest.json` ghi hash source trước nhiệm vụ; `source-manifest.json` ghi hash sau và **13 file** thay đổi/thêm trong phạm vi trên. `git-status-before/after.txt`, `git-diff-stat-before/after.txt` lưu trạng thái/diff tổng working tree. Không có file baseline source nào bị xóa. `git diff --check` được kiểm tra trước bàn giao.

`source-verification.json` xác nhận không source file nào đổi sau manifest cuối. Backend/Vite và hai container test đã dừng sau kiểm thử; dữ liệu test được giữ lại, không xóa container hoặc database.

## 7. Rủi ro còn lại và quyết định

Chưa có provider refund execution/confirmation/reconciliation thật, phê duyệt tài chính riêng, exchange, replacement shipment hay browser E2E return/refund đầy đủ. Chính sách return/kiểm định từng item, voucher khi hủy, staff RBAC và production migration chưa được giải quyết bởi nhiệm vụ này. Những thiếu sót này không được đổi thành PASS vì critical fixes đã có test.

**GO cho bước hoàn thiện return/refund được giao tiếp theo:** các lỗi xác nhận trong scope đã có regression phù hợp và các bộ kiểm thử đều PASS. **NO-GO production/full commerce acceptance** cho đến khi giải quyết các rủi ro còn lại. Không tự bắt đầu module/phase khác. Không có provider thật hoặc tiền thật được xử lý trong lượt này. Các cảnh báo còn lại: Starlette/httpx deprecation, test synthetic thuật toán sai có HMAC key yếu cố ý, Vite chunk lớn; không sửa ngoài scope.
