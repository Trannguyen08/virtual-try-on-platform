# Phase 1 — E-Commerce MVP

## Stabilization — Checkout Consistency (2026-12-11)

**Đang nghiệm thu; chưa hoàn tất Phase 1.** Baseline Checkpoint 4–4.4 đã được bảo toàn tại commit cục bộ `8e8f4b4`, không push/merge. Backup đầy đủ và baseline mới được ghi trong [baseline review](../report/phase1-evidence/full-acceptance/baseline-review.md).

- Checkout preview trả `cart_snapshot` do backend tạo từ user, active cart, dữ liệu item/variant/sản phẩm, địa chỉ và phí giao hàng. Create Order kiểm tra idempotency trước; với yêu cầu mới, backend so sánh snapshot trong transaction dưới cùng khóa user với các thao tác giỏ, sau đó kiểm tra lại sau khi khóa variant/product. Yêu cầu mới thiếu snapshot trả `CART_SNAPSHOT_REQUIRED`; dữ liệu thay đổi trả `CART_CHANGED`. Retry đơn cũ không có snapshot vẫn dùng request hash cũ.
- `GET /api/v1/orders/by-idempotency-key` nhận key qua header, chỉ tra đơn của user hiện tại. Frontend lưu key và snapshot trước request; khi chưa rõ kết quả, tra đơn trước khi retry cùng payload. Không đưa key vào URL.
- Contract tạo đơn mới là **breaking change** đối với client cũ: cần gọi preview và gửi `cart_snapshot`. `GET /cart` không còn làm thay đổi timestamp của giỏ. Không có migration mới cho snapshot.
- [PostgreSQL consistency](../report/phase1-evidence/full-acceptance/checkout-consistency-verified.xml): 9 pass; [PostgreSQL checkout/payment suite](../report/phase1-evidence/full-acceptance/checkout-postgres-verified.xml): 65 pass; [frontend test](../report/phase1-evidence/full-acceptance/checkout-frontend-final.xml): 25 pass; [backend regression](../report/phase1-evidence/full-acceptance/final-regression.xml): 476 pass, 0 fail/skip. Các suite là lượt chạy riêng, không cộng vào regression.

### Browser COD — kiểm thử local trên database riêng

- Đã chạy Edge headless với backend thật và tài khoản/dữ liệu tổng hợp: login, catalog/variant, thêm giỏ, đổi số lượng, cảnh báo giá/kho và xác nhận giá, thêm/sửa địa chỉ, preview, đặt COD, My Orders/chi tiết/reload, admin xác nhận COD. Trạng thái đơn được chuyển đến delivered bằng API admin vì UI chưa có thao tác chuyển trạng thái. PostgreSQL xác nhận snapshot, giá, payment, event/audit và một lần giảm kho. [Kết quả](../report/phase1-evidence/full-acceptance/browser-cod-report.md).
- Đã thử giỏ rỗng, xóa item, thiếu kho, số điện thoại sai, chưa đăng nhập, mất session, back/forward, double click, mất phản hồi sau khi backend nhận request và thay đổi giỏ ở tab khác sau preview. Không có đơn hoặc giảm kho trùng trong các trường hợp đã kiểm tra. [Lỗi và retry](../report/phase1-evidence/full-acceptance/browser-negative-report.md), [khác](../report/phase1-evidence/full-acceptance/browser-extra-report.md), [hai tab](../report/phase1-evidence/full-acceptance/browser-two-tabs.md).
- Đã kiểm tra không tràn ngang trang cart/checkout ở 1366/768/375 px và chụp ảnh; đây chưa phải nghiệm thu toàn bộ browser matrix, accessibility hoặc mọi đường đi ở mỗi độ rộng. [Responsive](../report/phase1-evidence/full-acceptance/browser-responsive.md), [network đã bỏ query/header](../report/phase1-evidence/full-acceptance/browser-network-sanitized.log).
- VNPay sandbox, staging HTTPS và các ca hardware/service thật vẫn **BLOCKED hoặc NOT TESTED**; browser COD không chứng minh các phần này.


### VNPay sandbox ? chu?n b?, ch?a t?ch h?p

- ?? b? sung adapter ??c l?p t?o URL sandbox v? x?c minh checksum, merchant, tham s? callback; unit test d?ng d? li?u t?ng h?p. Adapter ch?a ???c n?i checkout, return hay IPN v? kh?ng c?p nh?t tr?ng th?i thanh to?n. [??i chi?u t?i li?u](../report/phase1-evidence/full-acceptance/vnpay-documentation.md), [unit test](../report/phase1-evidence/full-acceptance/vnpay-adapter-unit.xml).
- Ki?m th? sau thay ??i: [PostgreSQL checkout/payment](../report/phase1-evidence/full-acceptance/vnpay-postgres.xml) 66 pass, [frontend](../report/phase1-evidence/full-acceptance/vnpay-frontend.xml) 25 pass, build PASS. ??y l? c?c l??t ch?y ri?ng.
- L??t regression m? r?ng ??u: 479 pass, 4 fail v? Redis test ch?a ch?y v? fixture hi?u n?ng ch?a migrate SQLite t?m; [log](../report/phase1-evidence/full-acceptance/vnpay-regression.log). ?? ch?y Redis container ri?ng v? s?a fixture hi?u n?ng ?? migrate database t?m; [retry](../report/phase1-evidence/full-acceptance/vnpay-redis-performance-final.xml) 5 pass; [regression ??y ?? sau s?a](../report/phase1-evidence/full-acceptance/vnpay-regression-final.xml) 483 pass, 0 fail/skip.
- **BLOCKED:** v? d? IPN trong t?i li?u kh?ng c? `vnp_CurrCode`; ng??i d?ng ch?a x?c ??nh ???c contract merchant v? y?u c?u ghi BLOCKED. Kh?ng suy di?n currency, kh?ng t? ??ng ghi nh?n th?nh c?ng. Merchant sandbox v? HTTPS ?? c? theo ng??i d?ng nh?ng ch?a ???c c?u h?nh/ki?m ch?ng trong l??t n?y; kh?ng c? giao d?ch sandbox th?t.
- IPN, checkout online, QUERYDR, provider refund, ??i so?t th?c t? v? staging HTTPS ch?a ???c nghi?m thu. C?n c?u h?nh an to?n t?i m?y, x?c nh?n contract currency v?i VNPay, sau ?? ch?y giao d?ch sandbox v? ki?m tra callback, replay, ??i so?t/refund; kh?ng ghi secret ho?c d? li?u th? v?o evidence.
- Tr?ng th?i to?n b? y?u c?u: **PARTIALLY COMPLETED**. Browser COD ch? ch?ng minh c?c k?ch b?n ?? li?t k?; ch?a ho?n th?nh to?n b? ma tr?n browser v? c?c t?ch h?p ph? thu?c d?ch v? th?t.

---

## Checkpoint 4.4 — Frontend Payment & COD (2026-12-10)

**PARTIALLY COMPLETED.** Nhánh `feature/phase-1-ecommerce-core`, HEAD `9014c67`; giữ các thay đổi Checkpoint 4–4.3 và thay đổi frontend 4.4 chưa commit, không push/merge, không migrate database chính.

- **Giỏ hàng:** nút trong Product Detail tải variant thật và gọi Cart API, không còn báo thêm thành công giả. Trang `/cart` đọc giỏ backend, hiển thị SKU/size/màu/giá/tồn và cảnh báo; thay đổi số lượng, xóa, xóa giỏ. Giá thay đổi cần xác nhận riêng trước khi sửa số lượng hoặc checkout. Lỗi tải variant hiển thị lỗi thay vì kết luận hết hàng.
- **Checkout COD:** `/checkout` chọn/thêm/sửa địa chỉ, đặt mặc định, xem preview backend, xác nhận tổng tiền và tạo đơn COD qua contract mặc định hiện có. UI không gửi giá hay trạng thái thanh toán. Trước request, lưu key và dấu vân tay giỏ trong sessionStorage theo user; retry cùng key, kiểm tra giỏ không rỗng có thay đổi hay không, và tạm chặn thao tác giỏ trong tab khi kết quả chưa rõ. Backend chưa có precondition khóa snapshot giỏ trong request, vì vậy thay đổi đồng thời từ thiết bị/tab khác giữa lần kiểm tra và tạo đơn vẫn là rủi ro cần xử lý phía server. Khi giỏ thay đổi sau timeout, UI chặn retry và hướng dẫn kiểm tra đơn/liên hệ hỗ trợ; chưa có API tra đơn theo idempotency key.
- **Đơn hàng:** `/orders` có lọc trạng thái, phân trang, chi tiết snapshot, lịch sử order/payment và hủy khi backend cho phép. Màn admin hiện có thêm mục đơn hàng/thanh toán, xem event/refund request và xác nhận COD khi đơn delivered/unpaid, có reason và xác nhận thao tác; backend vẫn kiểm tra quyền và nghiệp vụ. Chưa có thống kê/search/filter payment đầy đủ.
- **Money và responsive:** hiển thị tiền bằng decimal string/BigInt và utility hiện có; CSS có layout desktop/mobile và focus state. Chưa nghiệm thu trực quan bằng trình duyệt hoặc thiết bị thật.
- **Kiểm thử:** [Vitest](../report/phase1-evidence/checkpoint-4-4/frontend-tests-verified.xml) 23 pass gồm variant/cart API, cảnh báo giá, timeout/retry cùng key, khôi phục sau remount, giỏ thay đổi và COD admin; [TypeScript/Vite build](../report/phase1-evidence/checkpoint-4-4/frontend-build-verified.log) PASS; [backend regression](../report/phase1-evidence/checkpoint-4-4/regression.xml) 467 pass, 0 fail/skip. Vitest dùng mock cho thành phần liên quan, không chứng minh E2E.
- **Chưa hoàn thành:** VNPay adapter/IPN/capabilities API, redirect/payment result, online checkout, admin payment management đầy đủ và transaction E2E. VNPay không được hiển thị khi backend chưa hỗ trợ. Browser E2E và sandbox E2E **BLOCKED/chưa chạy**: [evidence](../report/phase1-evidence/checkpoint-4-4/sandbox-e2e.md). Không đánh dấu Phase 1 hoàn tất.

---

## Checkpoint 4.3 — Payment Expiration, Reconciliation & Refund (2026-12-10)

**PARTIALLY COMPLETED.** Nhánh `feature/phase-1-ecommerce-core`, HEAD `9014c67`; giữ toàn bộ thay đổi Checkpoint 4–4.2 và các thay đổi 4.3 chưa commit, không push/merge. Không migrate database chính.

- **Hiện trạng provider:** Checkpoint 4.2 chưa có VNPay adapter, IPN, QUERYDR hoặc xác minh giao dịch thật. Tài liệu VNPay mô tả [QUERYDR và refund toàn phần/một phần](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html); chưa kết nối hoặc kiểm thử sandbox. Không tự chuyển payment/refund thành công.
- **Migration:** `20261210_0013` thêm `payment_refunds`; `20261210_0014` thêm deadline riêng cho order/attempt và cho phép lịch sử do hệ thống tạo có actor NULL. Downgrade có guard dữ liệu. [PostgreSQL migration/check và bảo toàn COD cũ](../report/phase1-evidence/checkpoint-4-3/migration.log). Đơn COD/đơn cũ không tự nhận deadline.
- **Worker:** `python -m backend.services.payment_deadlines --once` hoặc chạy theo chu kỳ với `--interval-seconds`, `--batch-size`, `--max-failures`. Cần cấu hình `DATABASE_URL` cho đúng môi trường và vận hành worker riêng; chưa tự bật trên database chính. Worker yêu cầu PostgreSQL, `FOR UPDATE SKIP LOCKED`, timeout truy vấn/khóa, batch, log correlation ID và số liệu. Attempt `created`/`pending` quá hạn chuyển `requires_reconciliation` do chưa có bằng chứng giao dịch không được gửi; **chưa tự đánh dấu expired**. Order quá hạn chỉ được hủy và hoàn kho qua transaction cancellation khi không có attempt hoặc các attempt đều có kết quả failed đã ghi nhận provider transaction. Các trường hợp khác giữ hàng chờ đối soát. Cancellation online thủ công cũng từ chối khi còn attempt chưa được xác minh.
- **Refund:** admin có `POST /api/v1/admin/payments/{id}/refunds` (Idempotency-Key, amount decimal string, reason) và `GET` cùng đường dẫn. Khóa order rồi payment, chỉ nhận payment đã thu/xác nhận, tổng request không vượt số tiền; retry cùng key/payload trả cùng request. Ghi audit và `pending_external`, chưa gọi VNPay, chưa có đường đánh dấu hoàn tiền thành công. Refund không thay đổi trạng thái paid hoặc tồn kho. Admin có `GET /api/v1/admin/payments/reconciliation` để xem attempt `requires_reconciliation`/`late_success_exception`.
- **Kiểm thử:** [regression](../report/phase1-evidence/checkpoint-4-3/regression-final.xml) 466 pass, 0 fail/skip; chạy trước test race cuối. [PostgreSQL order/payment/refund/worker](../report/phase1-evidence/checkpoint-4-3/postgres-last.xml) 30 pass; [worker/refund sau thay đổi timeout](../report/phase1-evidence/checkpoint-4-3/worker-refund-last.xml) 5 pass; [race worker/payment cuối](../report/phase1-evidence/checkpoint-4-3/worker-race.xml) 2 pass. [CLI worker](../report/phase1-evidence/checkpoint-4-3/worker-cli.log) chạy một lần thành công trên schema test; [frontend build](../report/phase1-evidence/checkpoint-4-3/frontend-build-final.log) PASS. Các suite riêng không cộng vào regression.
- **Chưa hoàn tất:** checkout vẫn chỉ COD và chưa thiết lập deadline cho đơn online thật; chưa có đối soát QUERYDR, provider refund, refund webhook, xác nhận hoàn tiền, retry provider hay manual resolution. Attempt hết hạn chưa thể kết luận thất bại khi chưa đối soát; do vậy hàng có thể tiếp tục được giữ và cần vận hành xử lý thủ công. Chưa có sandbox E2E, không tuyên bố hoàn tất Checkpoint 4.3.

---

## Checkpoint 4.2 — VNPay Sandbox (2026-12-10)

**PARTIALLY COMPLETED.** Nhánh `feature/phase-1-ecommerce-core`, HEAD `9014c67`; các thay đổi Checkpoint 4, 4.1 và 4.2 chưa commit, không push hoặc merge. Không migrate database chính.

- Đối chiếu [tài liệu PAY chính thức](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html): API 2.1.0, IPN GET, HMAC-SHA512 và amount VND nhân 100; chi tiết và giới hạn nguồn tài liệu được ghi trong [provider-docs.md](../report/phase1-evidence/checkpoint-4-2/provider-docs.md).
- Đã thêm hàm canonicalization, ký và kiểm tra HMAC độc lập; test vector dùng dữ liệu tổng hợp, được đối chiếu với Node.js, chưa kiểm chứng bằng merchant VNPay. Chưa có adapter hoàn chỉnh, payment URL hay route IPN/return; không có giao dịch provider nào được tạo.
- Payment core nay đối chiếu provider, reference, amount, currency và provider transaction ID trong transaction trước khi cập nhật kết quả; event provider không mạo danh user. Migration `20261210_0012` cho phép actor NULL và guard downgrade; đã kiểm tra upgrade/check/downgrade trên PostgreSQL test riêng. Tranh chấp event key giữa hai order trả lỗi có cấu trúc và rollback.
- [PostgreSQL payment core](../report/phase1-evidence/checkpoint-4-2/payment-core-final.xml) 11 pass; [signature unit](../report/phase1-evidence/checkpoint-4-2/signature-tests-final.xml) 2 pass; [regression](../report/phase1-evidence/checkpoint-4-2/regression.xml) 458 pass, 0 fail/skip; regression chạy trước các thay đổi cuối về signature, guard test và phân loại lỗi, các ca liên quan được chạy riêng. [Frontend build](../report/phase1-evidence/checkpoint-4-2/frontend-build.log) PASS. Không cộng các suite riêng vào regression.
- **Chưa hoàn thành:** tạo attempt và URL VNPay thực, cấu hình sandbox, IPN, return, verification tích hợp, QUERYDR, expiration worker, refund/reconciliation và checkout online. Tài liệu PAY hiển thị callback mẫu không có currency; cần xác minh contract merchant trước khi quyết định kiểm tra trường này. Sandbox E2E **BLOCKED**, không tuyên bố thanh toán thật thành công. [Trạng thái](../report/phase1-evidence/checkpoint-4-2/sandbox-e2e.md).

---

## Checkpoint 4.1 — Payment Attempts & State Machine (2026-12-10)

**PARTIALLY COMPLETED.** Nội dung dưới đây được khôi phục từ source, các lượt kiểm thử và báo cáo Checkpoint 4.2–4.4 còn đọc được; không phải bản sao nguyên văn của đoạn đã bị mất chữ. Trạng thái mô tả tại thời điểm checkpoint này, trước các thay đổi 4.2–4.4.

- Migration `20261210_0011` mở rộng payment cho nhiều attempt, giữ COD cũ. Database có ràng buộc idempotency, một attempt đang xử lý và một khoản thanh toán được chấp nhận trên mỗi order; có trạng thái ngoại lệ cho thanh toán đến muộn.
- API tạo/xem attempt và xem event được bổ sung, cùng luồng xác nhận COD của admin. Checkout lúc này vẫn chỉ tạo đơn COD; các trường hợp online trong test dùng dữ liệu kiểm thử.
- Tồn kho giảm khi tạo đơn; payment success không giảm thêm, attempt thất bại không tự hoàn kho. Đối soát provider và xử lý refund thực chưa được triển khai ở checkpoint này.
- [PostgreSQL COD/attempt](../report/phase1-evidence/checkpoint-4-1/payment-concurrency-final.xml): 20 pass; [attempt cuối](../report/phase1-evidence/checkpoint-4-1/payment-attempt-tests.xml): 8 pass; [regression](../report/phase1-evidence/checkpoint-4-1/regression.xml): 452 pass, 0 fail/skip; [build](../report/phase1-evidence/checkpoint-4-1/frontend-build-final.log) PASS. Suite riêng không cộng vào regression.

## Checkpoint 4 — Payment & COD (2026-12-10)

**PARTIALLY COMPLETED.** Nội dung dưới đây được khôi phục từ source, evidence và các báo cáo sau; không phải bản sao nguyên văn của đoạn đã bị mất chữ. Trạng thái mô tả tại thời điểm checkpoint này.

- Migration `20261210_0010` bổ sung payment COD, event và payment method; đơn cũ không tự gán phương thức. Số tiền lấy từ order, ban đầu `unpaid`. Admin xác nhận đã thu sau khi đơn `delivered`; thao tác ghi audit và không trừ kho lần hai.
- Lúc này chưa có gateway, IPN, checkout/payment UI hoặc refund thực. Database chính không được nâng cấp trong đợt kiểm thử.
- [PostgreSQL order/COD](../report/phase1-evidence/checkpoint-4/postgres-concurrency.xml): 13 pass; [guard downgrade](../report/phase1-evidence/checkpoint-4/postgres-downgrade-guard.xml): 1 pass; [regression](../report/phase1-evidence/checkpoint-4/regression-final.xml): 447 pass, 0 fail/skip; [frontend tests](../report/phase1-evidence/checkpoint-4/frontend-tests.xml): 16 pass; [build](../report/phase1-evidence/checkpoint-4/frontend-build.log) PASS. Các suite riêng không cộng vào regression.
- Sandbox E2E chưa được thực hiện. [Lựa chọn provider](../report/phase1-evidence/checkpoint-4/provider-selection.md), [sandbox status](../report/phase1-evidence/checkpoint-4/sandbox-e2e.md).

---

## Checkpoint 3.2C — Final Regression & Acceptance (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**. Nhánh `feature/phase-1-ecommerce-core`, HEAD `14b070c`; thay đổi 3.2/3.2A/3.2B và test nghiệm thu chưa commit, không push/merge. Không có file tracked bị xóa hoặc file staged khi bắt đầu. [Git state](../report/phase1-evidence/checkpoint-3-2c/git-state.log).

### Git, evidence và database

- Đủ 11 file evidence Checkpoint 2 đã khôi phục; evidence 3.2/3.2A/3.2B hiện có trong working tree. Evidence gốc chưa track của Checkpoint 3/3.1 không còn trong Git, không thể khôi phục; suite PostgreSQL mới bên dưới là lượt chạy lại, không phải log cũ. Các file evidence mới và một phần test/source đang untracked, chưa được commit.
- Source có một Alembic head `20261210_0009`, chuỗi 0006 → 0007 → 0008 → 0009. PostgreSQL test schema upgrade/check, bảo toàn Product/Variant/Cart/Order và guard downgrade đã chạy lại. Database chính đọc riêng vẫn `0005`; chỉ schema/database thử nghiệm được nâng cấp. [Migration test](../report/phase1-evidence/checkpoint-3-2c/migration.xml), [database log](../report/phase1-evidence/checkpoint-3-2c/database.log).
- Database test xác nhận 10 cột tiền Product/Variant/Cart/Order/Order Items là BIGINT; Python tính integer; API Product → Variant → Cart → Preview → Order → My Orders → Admin Order trả decimal strings. Test PostgreSQL dùng giá vượt `Number.MAX_SAFE_INTEGER`; frontend dùng string/BigInt. Contract API number→string là breaking change, client ngoài repository chưa xác minh.
- Quét các file evidence theo mẫu Google secret, private key, Redis URL chứa password và token dạng JWT không thấy kết quả nghi vấn; không chứng minh tuyệt đối không có secret. `.env` không được track; không đưa secret vào evidence.

### OAuth và giới hạn

- Authorization Code dùng state/nonce một lần, PKCE S256 và Google JWKS/RS256; direct ID token yêu cầu challenge/nonce gắn server state. Redis test thật dùng GETDEL và hai app; staging/production fail-closed. Cookie/Origin/CORS được kiểm thử tự động, không thay thế kiểm tra deployment.
- Local Google thật đã được người dùng xác nhận trong [3.2B](../report/phase1-evidence/checkpoint-3-2b/oauth-local-e2e.md) (login, profile, reload, logout, login lại), kèm audit tổng hợp. **Staging HTTPS BLOCKED**: chưa có môi trường/domain và chưa kiểm tra TLS, proxy log hay cookie thực tế; [checklist](../report/phase1-evidence/checkpoint-3-2c/staging-status.md). Account linking có xác minh chưa triển khai; không tự link email. Chưa kiểm tra Google key rotation, Redis restart/password sai hoặc replay với Google thật.
- Cart/Checkout/My Orders/Admin Order UI hoàn chỉnh chưa có. Build và mock tests không nghiệm thu camera, webcam/AR, Blender, CatVTON hoặc Garment3D thực tế; chưa xác minh browser/hardware E2E.

### Kết quả kiểm thử

| Nhóm | Total | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| Backend unit (trong regression) | 294 | 294 | 0 | 0 |
| Backend integration (trong regression) | 117 | 117 | 0 | 0 |
| Backend security (trong regression) | 31 | 31 | 0 | 0 |
| Mock E2E (trong regression) | 1 | 1 | 0 | 0 |
| PostgreSQL riêng, gồm money/migration/order/OAuth | 58 | 58 | 0 | 0 |
| Redis test thật | 4 | 4 | 0 | 0 |
| OAuth/security suite riêng | 37 | 37 | 0 | 0 |
| Money suite riêng | 12 | 12 | 0 | 0 |
| Migration riêng | 1 | 1 | 0 | 0 |
| Frontend Vitest | 16 | 16 | 0 | 0 |
| Full backend regression | **443** | **443** | **0** | **0** |

Các suite PostgreSQL/Redis/OAuth/Money/Migration là lượt chạy riêng, không cộng vào 443. Manual local E2E không cộng vào automated test. [Regression](../report/phase1-evidence/checkpoint-3-2c/regression.xml), [PostgreSQL](../report/phase1-evidence/checkpoint-3-2c/postgresql.xml), [Redis](../report/phase1-evidence/checkpoint-3-2c/redis-tests.xml), [OAuth](../report/phase1-evidence/checkpoint-3-2c/oauth-tests.xml), [money](../report/phase1-evidence/checkpoint-3-2c/money-tests.xml), [Vitest](../report/phase1-evidence/checkpoint-3-2c/frontend-tests-final.xml), [frontend build](../report/phase1-evidence/checkpoint-3-2c/frontend-build-final.log). Frontend auth client có test config Google, refresh cookie và logout khi network lỗi; chưa có UI E2E.

Không đánh dấu toàn bộ Phase 1 hoàn thành. Trước Checkpoint 4 cần quyết định xử lý staging HTTPS/account linking, xác minh external consumers của money contract và các kiểm thử/UI còn thiếu theo phạm vi nghiệm thu.

---

## Checkpoint 3.2B — Google OAuth Final Security & Verification (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**: local Google thật đã kiểm thử lại thành công; staging HTTPS và một số ca tích hợp còn BLOCKED/chưa kiểm chứng. Nhánh `feature/phase-1-ecommerce-core`, base `14b070c`; giữ nguyên các thay đổi 3.2/3.2A chưa commit, không push/merge.

- **Kiến trúc và endpoint:** frontend đang dùng Authorization Code Flow qua GET `/api/auth/google/login` → GET `/api/auth/google/callback`; backend đổi code và cấp session hiện có. GET `/api/auth/google/challenge` và POST `/api/auth/google` vẫn được giữ do không thể xác minh consumer ngoài repository; frontend không còn dùng API token trực tiếp. POST `/api/auth/refresh` và `/api/auth/logout` dùng refresh cookie.
- **Direct ID token:** challenge và nonce được server sinh, state lưu hash với TTL 300 giây và gắn cookie HttpOnly/SameSite Strict; POST dùng state từ cookie để consume nguyên tử rồi kiểm nonce trong token đã xác minh. Test hai phiên độc lập, token A/cookie B, replay và hai request đồng thời; chưa khẳng định bảo vệ khi cookie hoặc thiết bị đã bị đánh cắp.
- **Code flow:** state random gắn cookie HttpOnly/SameSite Lax và server transaction, nonce, PKCE S256, đổi code backend và kiểm RS256/JWKS, issuer, audience/authorized party, expiry/iat, subject và email verified. Callback xóa cookie và trả no-store/no-referrer cả khi gặp lỗi. [Tài liệu Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) và [xác minh ID token](https://developers.google.com/identity/sign-in/web/backend-auth). JWKS key rotation và PKCE sai chưa được kiểm chứng với Google thật.
- **Redis:** OAuth dùng store riêng fail-closed, không fallback RAM khi Redis lỗi; local memory phải chọn tường minh, development/test một process. Redis 7 test thật kiểm TTL/GETDEL, consume đồng thời giữa kết nối độc lập và callback qua hai app; unavailable trả 503. Test chưa kiểm chứng Redis restart, password sai hoặc timeout mạng thật. Redis test được giữ chạy vì backend local đang sử dụng; không dùng Redis production.
- **Cookie/CORS/CSRF:** staging/production nay yêu cầu `COOKIE_SECURE=true`; local vẫn cho HTTP. CORS cho phép origins cấu hình, credentials, preflight và header cần thiết; refresh/logout/direct token POST từ browser kiểm Origin và từ chối cross-site không có Origin. Non-browser request không có Origin vẫn được hỗ trợ. Chưa kiểm chứng reverse proxy, TLS termination hoặc cookie/CORS trên staging HTTPS.
- **Account/session:** không tự link theo email, không tăng role; inactive/locked bị chặn, refresh token rotation/logout dùng hệ thống hiện có. Chưa triển khai quy trình account linking an toàn, ghi **BLOCKED** cho nhu cầu liên kết tài khoản hiện hữu.
- **Kiểm thử:** [security/auth](../report/phase1-evidence/checkpoint-3-2b/oauth-security-final.xml) 59 pass; [PostgreSQL OAuth](../report/phase1-evidence/checkpoint-3-2b/oauth-postgresql.xml) 24 pass; [Redis thật](../report/phase1-evidence/checkpoint-3-2b/oauth-redis-final.xml) 4 pass; [regression](../report/phase1-evidence/checkpoint-3-2b/regression-final.xml) 440 pass, 0 fail/skip; [frontend build](../report/phase1-evidence/checkpoint-3-2b/frontend-build.log) PASS. Regression chạy trước khi thêm ba ca kiểm thử thuật toán/authorized-party cuối; các ca đó nằm trong suite security cuối. Không cộng các suite tập con.
- **Google thực tế:** người dùng xác nhận login, profile, reload, logout và login lại trên local với database/Redis test; audit tổng hợp ghi 2 login, 1 logout, 4 refresh records trong đó 3 revoked. [Evidence local](../report/phase1-evidence/checkpoint-3-2b/oauth-local-e2e.md). Replay được kiểm thử tự động với provider giả lập, chưa replay thực với Google. [Staging HTTPS BLOCKED và checklist](../report/phase1-evidence/checkpoint-3-2b/oauth-staging-e2e.md).
- **Database:** database chính kiểm tra read-only ở 0005; database thử riêng ở 0009, không áp migration lên database chính. [Database log](../report/phase1-evidence/checkpoint-3-2b/database.log). Không có cấu hình proxy staging trong repository được xác minh; log proxy thực tế cần owner rà soát riêng.

---

## Checkpoint 3.2A — Money Database & API Standardization (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**: backend và các consumer trong source đã chuyển contract tiền, nhưng chưa kiểm tra trực quan toàn bộ UI và chưa xác minh consumer bên ngoài. Nhánh `feature/phase-1-ecommerce-core`, base `14b070c`; giữ nguyên các thay đổi 3.2 chưa commit, không push/merge.

- Migration `20261210_0009` sau `0008` chuyển `products.price`, `products.original_price`, `product_variants.price_override`, `cart_items.added_unit_price` từ INTEGER sang BIGINT. Các cột tiền Order đã là BIGINT. Upgrade từ chối dữ liệu tiền âm; downgrade kiểm tra từng cột trong miền INTEGER trước khi đổi kiểu, không cắt dữ liệu. Không sửa migration cũ hoặc database chính.
- ORM tiếp tục dùng Python int; `backend/core/money.py` kiểm tra 0..9223372036854775807 và serialize thành decimal string. Product catalog/detail, variant/admin inventory, cart, checkout preview và customer/admin order trả string; input `price_override` của admin yêu cầu decimal string hợp lệ, không nhận number/float/scientific notation. Cart và checkout vẫn không nhận giá từ client. Các phép nhân/tổng được kiểm tra overflow trước ghi order.
- Frontend dùng string/BigInt cho giá trong Product, shopping/orders client, catalog, product detail, showroom, try-on và lịch sử mới; so sánh/sắp xếp/format dùng utility. Dữ liệu giá number cũ trong browser storage chỉ chuyển khi là safe integer, từ chối số đã mất chính xác. UI mua hàng đầy đủ chưa tồn tại để nghiệm thu Cart/Checkout/Order bằng browser.
- **Breaking change:** API `/api/v1` đã đổi kiểu tiền từ JSON number sang string; admin variant request cũng yêu cầu string. Consumer ngoài repository cần cập nhật đồng bộ trước deploy; chưa xác minh có consumer bên ngoài hay không. Không ép về JavaScript Number để giữ tương thích vì sẽ mất chính xác.
- PostgreSQL test trên schema dùng một lần nâng từ 0008 lên 0009 với Product, Variant, Cart, Order có dữ liệu; snapshot trước/sau khớp, Alembic check PASS, guard downgrade đã kiểm tra riêng cả bốn cột khi giá vượt INTEGER, sau đó downgrade/re-upgrade thành công. Database chính kiểm tra read-only vẫn ở `20261210_0005`. Chưa áp migration lên database chính.
- [PostgreSQL integration/migration](../report/phase1-evidence/checkpoint-3-2a/money-postgres-final.xml): 38 pass, gồm giá vượt `Number.MAX_SAFE_INTEGER` từ Product → Variant → Cart → Preview → Order và overflow cart. [Vitest](../report/phase1-evidence/checkpoint-3-2a/money-frontend-final.xml): 14 pass. [Frontend build](../report/phase1-evidence/checkpoint-3-2a/frontend-build.log) PASS. Full regression **435 pass, 0 fail/skip**: [XML](../report/phase1-evidence/checkpoint-3-2a/regression-last.xml); không cộng các suite tập con vào tổng. [Inventory field/API/consumer](../report/phase1-evidence/checkpoint-3-2a/money-inventory.md).
- Cần kiểm tra trực quan catalog/detail và các luồng liên quan với dữ liệu thật trên staging riêng, và kiểm tra client bên ngoài. Staging/production chưa triển khai; không tuyên bố toàn bộ Phase 1 hoàn tất.

---

## Checkpoint 3.2 — Final Security & API Contract Hardening (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**. Nhánh `feature/phase-1-ecommerce-core`, base `14b070c`; thay đổi chưa commit, không push/merge. Staging Google OAuth HTTPS chưa có môi trường để kiểm chứng.

- **Evidence:** khôi phục đúng 11 file Checkpoint 2 từ lịch sử Git, đối chiếu commit, kích thước và XML; [nhật ký](../report/phase1-evidence/checkpoint-3-2/evidence-recovery.log). Evidence chưa theo dõi của Checkpoint 3/3.1/OAuth không có trong Git; chạy lại các suite hiện có và lưu kết quả mới. [Local OAuth lịch sử](../report/phase1-evidence/checkpoint-3-2/oauth-local-e2e.md) chỉ ghi lại báo cáo người dùng trước đó, không phải bản gốc.
- **OAuth:** endpoint ID token trực tiếp vẫn tồn tại nhưng nay yêu cầu `/api/auth/google/challenge`, nonce do server sinh và state cookie dùng một lần, hết hạn sau 5 phút; token thiếu/sai nonce, thiếu state hoặc replay bị từ chối. Frontend không còn hàm direct ID-token cũ vốn không có consumer. Đây là thay đổi contract: consumer ngoài dự án phải chuyển sang code flow hoặc thực hiện challenge trước. Code flow vẫn dùng state/nonce/PKCE, JWKS và xác minh chữ ký như trước.
- **Session:** account lock hiện được kiểm tra tại `get_current_user` và refresh, ảnh hưởng tất cả API dùng dependency này. Không tự liên kết Google qua email và không đổi cơ chế session. Không có thay đổi schema OAuth.
- **OAuth state store:** `OAUTH_STATE_STORE=redis` mặc định fail-closed khi thiếu cấu hình hoặc Redis lỗi/timeout; không dùng cache fallback. `memory` phải bật tường minh và chỉ cho development/test một process. Nếu local đang có Redis không chạy, cần khởi động Redis hoặc cấu hình rõ `OAUTH_STATE_STORE=memory` trước khi restart backend test. Redis 7 test riêng đã kiểm tra hai instance cùng atomic GETDEL; container test đã dừng/xóa sau thử nghiệm. Chưa phân biệt state hết hạn với state đã tiêu thụ vì cả hai đều trả từ chối an toàn.
- **Money — chưa hoàn tất:** khảo sát phát hiện Product.price/original_price, Variant.price_override và Cart.added_unit_price là PostgreSQL `INTEGER` 32-bit, trong khi tiền của Order là `BIGINT` 64-bit. Đã chặn variant price vượt 2.147.483.647 và dùng giới hạn BIGINT chính xác khi tạo đơn; thêm utility BigInt frontend cùng test. API tiền **vẫn là JSON number**, các màn catalog vẫn dùng number và utility chưa được tích hợp. Cần migration 32→64-bit có kiểm thử dữ liệu/downgrade, thay serialization đồng bộ Product→Order và cập nhật tất cả consumer/UI trước khi tuyên bố contract decimal string hoàn tất. Chưa đổi kiểu API từng phần để tránh làm hỏng consumer.
- **Frontend test:** cài Vitest 5.1.2 và nâng Vite 6.4.6 cùng plugin tương thích do phiên bản test runner cũ có cảnh báo nghiêm trọng; `npm audit` ghi nhận 0 lỗ hổng tại lượt chạy. 11 test Vitest đạt, gồm shopping/order request, auth header, idempotency, lỗi HTTP/network và BigInt utility; build PASS. Chưa có auth client integration/timeout thật hoặc test toàn bộ consumer tiền.
- **Test thực tế:** [OAuth/Auth suite](../report/phase1-evidence/checkpoint-3-2/oauth-tests.xml) 55 pass; [PostgreSQL OAuth/Order](../report/phase1-evidence/checkpoint-3-2/postgresql.xml) 55 pass; [security/money/Redis](../report/phase1-evidence/checkpoint-3-2/security-money-tests.xml) 5 pass; [Vitest](../report/phase1-evidence/checkpoint-3-2/frontend-tests.xml) 11 pass; [build](../report/phase1-evidence/checkpoint-3-2/frontend-build.log). Full regression **424 pass, 0 fail/skip**: [XML](../report/phase1-evidence/checkpoint-3-2/regression-final.xml). Lượt regression bắt đầu trước thay đổi cuối nhằm phân biệt lỗi Redis; [security suite cuối](../report/phase1-evidence/checkpoint-3-2/security-final.xml) 6/6 pass sau thay đổi. Các suite là lượt riêng, không cộng vào full regression. Real Google local được xác nhận ở phiên trước, chưa chạy lại sau thay đổi 3.2; staging E2E BLOCKED.
- **Database:** source head `20261210_0008`, database chính kiểm tra read-only vẫn `20261210_0005`; không áp migration lên database chính. [Database log](../report/phase1-evidence/checkpoint-3-2/database.log).

---

## Google OAuth — Security & E2E Verification (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**; **real Google OAuth E2E local PASS** theo thao tác người dùng và audit tổng hợp, còn staging HTTPS chưa kiểm chứng. Đã dùng database thử nghiệm riêng cho tài khoản test, không thay đổi dữ liệu tài khoản hoặc migration trên database chính; thay đổi chưa commit trên nhánh `feature/phase-1-ecommerce-core`.

- Luồng frontend là Authorization Code Flow: backend tạo redirect Google và tự đổi code; callback xác minh ID token rồi cấp JWT/refresh cookie hiện có. API `/api/auth/google` nhận ID token trực tiếp vẫn tồn tại. Đối chiếu [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), chữ ký RS256 được xác minh bằng Google JWKS cố định, kiểm issuer, audience/authorized party, hạn token, subject và email verified; không gửi token lên `tokeninfo` qua query string.
- Phát hiện state trước đây chỉ so với cookie, không tiêu thụ một lần; nay lưu state băm TTL 5 phút, consume atomic, và dùng nonce + PKCE S256. Memory fallback chỉ phù hợp một process; triển khai nhiều worker cần Redis chung hỗ trợ GETDEL. Khi store không truy cập được hoặc state không có, callback từ chối và người dùng cần bắt đầu lại.
- Chặn tự liên kết chỉ theo email trùng: trả `GOOGLE_ACCOUNT_LINK_REQUIRED`, kể cả khi đã tồn tại identity Google khác. User đăng nhập lại qua `google_sub` ổn định; email đổi không tự ghi đè email cũ. Chưa có quy trình xác minh/liên kết tài khoản chính thức, vì vậy người dùng mật khẩu có email trùng phải dùng đăng nhập cũ. Google giải thích rủi ro email của bên thứ ba tại [Backend authentication](https://developers.google.com/identity/sign-in/web/backend-auth).
- Google login từ chối user inactive hoặc đang locked. Unique `google_sub`/email và savepoint xử lý race tạo user. Admin không được nâng quyền; user mới mặc định role user. Nếu frontend vừa hoàn tất callback, ưu tiên refresh cookie mới thay vì khôi phục access token cũ của tài khoản khác.
- Filter của ứng dụng xóa query callback trong access log Uvicorn; log proxy/load balancer hoặc cấu hình logger khác phải được chủ hệ thống xác nhận và redaction riêng. Cache không còn ghi Redis URL. Callback lỗi chuyển hướng với mã lỗi an toàn; không trả code/token trong URL frontend.
- Môi trường local có Client ID và Secret, nhưng frontend và redirect dùng HTTP, cookie Secure=false: đây không phải staging HTTPS. Người dùng đã tự đăng nhập Google hai lần, reload, logout và xem hồ sơ; audit database test ghi nhận 2 login, 1 logout và refresh records đã revoked. [Evidence local](../report/phase1-evidence/google-oauth/real-local-e2e.md). Cần tiếp tục xác minh staging HTTPS, cookie Secure/CORS và redaction log proxy. Không yêu cầu gửi password, code hay token qua chat.
- Có thêm dependency `cryptography` để PyJWT xác minh chữ ký RSA; cài trong môi trường phát triển và khai báo tại `backend/requirements.txt`. Không thay schema.

Kiểm thử provider giả lập: [OAuth trên PostgreSQL](../report/phase1-evidence/google-oauth/oauth-postgres-final.xml) 20/20 pass, gồm chữ ký RSA thật với khóa test, claims sai/hết hạn, state hết hạn/mismatch/replay/consume đồng thời, nonce/code sai, account conflict/locked/inactive, login/refresh/logout/revocation và tạo Google identity đồng thời. [Auth/security/order suite](../report/phase1-evidence/google-oauth/oauth-integration.xml) 70/70 pass; đây là tập con/lượt trước lần chỉnh callback cuối. [Frontend build](../report/phase1-evidence/google-oauth/frontend-build.log) PASS. Full regression 420/420 pass, 0 skip: [XML](../report/phase1-evidence/google-oauth/regression-latest.xml), [log](../report/phase1-evidence/google-oauth/regression-latest.log). Lượt regression bắt đầu trước khi bỏ Redis URL khỏi log và thêm assertion PKCE; các thay đổi cuối được kiểm tra lại trong suite tập trung. Không cộng test tập con vào tổng.

Rủi ro còn lại: direct ID-token API không có nonce gắn phiên như authorization-code flow; kết quả local không thay thế nghiệm thu staging HTTPS; cấu hình log proxy/cookie/CORS staging chưa xác minh. Không khẳng định từng request browser độc lập chỉ từ báo cáo người dùng và số liệu audit tổng hợp.

---

## Checkpoint 3.1 — Checkout & Order Hardening (2026-12-10)

Trạng thái **PARTIALLY COMPLETED**. Nhánh `feature/phase-1-ecommerce-core`, base `dc9fbe0`; thay đổi checkpoint 3 và 3.1 chưa commit. Không push/merge hoặc áp dụng migration lên database chính.

### Khảo sát và thay đổi

- `get_current_user` kiểm tra token revoked và inactive nhưng không kiểm tra `locked_until`: token đã cấp vẫn gọi được Order khi tài khoản bị khóa đăng nhập. Các route Checkout/Order nay dùng thêm kiểm tra lockout, admin tiếp tục dùng `require_admin`; các route khác không đổi. Đây là thay đổi hành vi 401 cho tài khoản đang bị khóa tại các route này.
- Cart/Address và Checkout tuần tự hóa trên user. Khóa user chuyển từ `FOR UPDATE` sang `FOR NO KEY UPDATE`, vẫn chặn thao tác đồng thời trên cùng user nhưng tương thích với FK `KEY SHARE` khi các transaction kho tham chiếu user; tránh một chu kỳ khóa có thể xảy ra khi hủy và checkout cùng user. Checkout tiếp tục khóa variant theo ID rồi product theo ID; hủy khóa order rồi variant theo ID. Các test race không chứng minh mọi deadlock đều bất khả thi.
- Order transition, history, admin audit và movement cùng transaction. Failure injection kiểm tra rollback khi khởi tạo movement thứ hai, history hoặc audit thất bại; chưa mô phỏng lỗi thực tế của database khi commit, và chưa inject tại mọi bước được yêu cầu.
- Đã thêm `frontend/src/api/ordersApi.ts` dùng `privateFetch`, typed payload/response, error chứa HTTP status/code và header idempotency do caller cấp. Không có UI hoặc thanh toán. API trả tiền dạng JSON number; client từ chối số tiền ngoài miền integer an toàn của JavaScript bằng lỗi `UNSAFE_MONEY`, vì backend cho phép số lớn hơn. Cần thống nhất contract trước khi hỗ trợ những số tiền đó.
- Không đổi schema hoặc tạo migration mới: head source `20261210_0008`; database chính đọc kiểm tra vẫn `20261210_0005`. Evidence migration/bảo toàn của 0008 xem Checkpoint 3. Idempotency key scoped theo user và được lưu cùng order, không có TTL tự động; hash chuẩn hóa qua Pydantic và JSON sort keys.

### Kết quả kiểm tra

| Nhóm | Kết quả thực tế | Giới hạn |
|---|---|---|
| Security | 6 trường hợp revoked/inactive/locked cho user và admin; 4 trường hợp client gửi field cấm | Chưa đầy đủ mọi endpoint và mọi trạng thái auth; thu hồi khi request đã qua dependency chưa được serialize với transaction |
| PostgreSQL race | 26/26 ca hardening tổng cộng, gồm 5 cart/address, 3 variant, 2 key cùng cart, concurrent confirm và customer/admin cancel | Race dùng thread và connection độc lập; chưa điều khiển mọi thứ tự xen kẽ, chưa kiểm tra đổi default hoặc admin cancel vs shipping |
| Rollback | 3 ca cancel đa item và 2 ca transition; kiểm tra status, stock, movement và history | Chưa inject lỗi commit thực, mọi bước inventory hoặc kiểm tra audit DB sau từng ca |
| Idempotency/inventory | Hai key cùng cart chỉ một order; các ca cũ cùng key, rollback/retry, cancel và overselling trong suite PostgreSQL 31/31 | Timeout sau commit được mô phỏng bằng retry; chưa mô phỏng ngắt kết nối mạng thực |
| Migration | Không thay schema; kết quả 0008 đã kiểm tra ở checkpoint 3, revision chính đọc riêng | Không chạy migration trên database chính |
| Frontend | TypeScript/Vite build PASS; frontend test **BLOCKED** vì `vitest` không có trong môi trường | [Log](../report/phase1-evidence/checkpoint-3-1/frontend-tests.log); chưa có test tích hợp client và UI; cảnh báo bundle lớn hiện hữu |
| Full regression | 400 pass, 0 fail, 0 skip: [regression-final.xml](../report/phase1-evidence/checkpoint-3-1/regression-final.xml) | Suite mock không chứng minh Blender, webcam hay OAuth thật; Google OAuth tài khoản thật vẫn BLOCKED theo user |

Evidence: [PostgreSQL hardening](../report/phase1-evidence/checkpoint-3-1/hardening-final.xml), [log](../report/phase1-evidence/checkpoint-3-1/hardening-final.log), [suite PostgreSQL trước khi thêm bốn ca](../report/phase1-evidence/checkpoint-3-1/postgres-tests.xml), [database](../report/phase1-evidence/checkpoint-3-1/database.log), [frontend build](../report/phase1-evidence/checkpoint-3-1/frontend-build.log), [regression log](../report/phase1-evidence/checkpoint-3-1/regression-final.log).

Chạy lại trên database test riêng tên bắt đầu `phase3_`, không ghi URL chứa mật khẩu vào log:

```powershell
$env:ORDERS_TEST_DATABASE_URL = '<PostgreSQL URL của database test phase3_...>'
.\.venv\Scripts\python.exe -m pytest tests/integration/test_order_hardening.py tests/integration/test_orders.py
.\.venv\Scripts\python.exe -m pytest tests/unit tests/integration tests/security tests/e2e/mock
npm --prefix frontend run build
```

Chưa thể nghiệm thu hoàn toàn: cần kiểm thử ma trận auth/ownership và transition còn thiếu, các race/failure injection chưa nêu ở trên, frontend client integration, và giải quyết giới hạn biểu diễn tiền. Không chuyển sang Payment/COD dựa trên checkpoint này.

---

## Checkpoint 3 — Checkout và Order (đang nghiệm thu, 2026-12-10)

Trạng thái **PARTIALLY COMPLETED**. Nền tảng API và transaction đã triển khai; các kiểm thử yêu cầu còn thiếu được liệt kê bên dưới. Không triển khai Payment/COD, không tuyên bố Phase 1 hoàn thành.

- Khảo sát: Product/Variant/Inventory/Cart/Address được tái sử dụng; Checkout/Order/Item/History là bảng và service mới. Không sửa migration lịch sử. Stock=0 của checkpoint 1 và stock=7 của checkpoint 2 là hai database thử nghiệm khác nhau; database chính đang ở revision `20261210_0005`.
- Migration `20261210_0008_orders` sau 0007 tạo `orders`, `order_items`, `order_status_history`; FK user/variant, unique user+idempotency key và order number, check trạng thái/tiền/số lượng. Tiền integer 64-bit VND. Snapshot địa chỉ và sản phẩm độc lập; variant đã dùng không bị xóa vì FK. Downgrade từ chối khi có order.
- POST `/api/v1/checkout/preview`; POST/GET `/api/v1/orders`; GET `/orders/{id}`, `/orders/{id}/history`; POST `/orders/{id}/cancel`; GET `/admin/orders`, `/admin/orders/{id}`, `/admin/orders/{id}/history`; PATCH `/admin/orders/{id}/status`. Các route customer dùng JWT/ownership; admin dùng require_admin. Prefix đầy đủ `/api/v1`.
- Checkout khóa user rồi variant theo ID tăng; xác minh địa chỉ, trạng thái hàng/kho và giá mới; tạo snapshot, trừ kho, ghi inventory movement và history, xóa cart trong cùng transaction. Giá đổi trả `PRICE_CHANGED`; khách xem giỏ rồi PATCH số lượng để xác nhận giá mới. Preview cảnh báo giá/kho đã đổi. Phí vận chuyển từ `ECOMMERCE_SHIPPING_FEE_VND` (mặc định 0 VND); discount=0. Không nhận tiền từ client.
- Idempotency key bắt buộc qua header, unique trên user/key; hash payload được kiểm tra sau khóa user. Retry cùng payload trả cùng order; khác payload trả409. Việc hủy khóa order và các SKU, phục hồi kho và ghi movement/history trong một transaction. Customer chỉ hủy pending; admin hủy pending/confirmed/packing và chuyển các bước còn lại theo state machine. Payment status luôn unpaid, không có giao dịch thanh toán.
- API/Service: `backend/api/orders.py`, `backend/services/orders.py`; sửa `backend/services/shopping.py` để PATCH giỏ xác nhận mốc giá/kho, config phí ship, CORS header idempotency và cache private. Admin transition ghi audit event; reason của movement chứa ID order.
- PostgreSQL test: [XML](../report/phase1-evidence/checkpoint-3/postgres-orders.xml), [log](../report/phase1-evidence/checkpoint-3/database.log): gồm hai user tranh SKU cuối, concurrent retry/cancel và lỗi history rollback. [Migration log](../report/phase1-evidence/checkpoint-3/migration.log): upgrade/check/downgrade empty/reupgrade; migration trên schema có 21 products, 1 variant, 1 movement, 1 cart/item/address giữ nguyên. Không áp dụng migration lên database chính.
- PostgreSQL: 9/9 pass. [Regression](../report/phase1-evidence/checkpoint-3/regression-final.xml): 374 pass, 0 fail/skip; [log](../report/phase1-evidence/checkpoint-3/regression-final.log); [build](../report/phase1-evidence/checkpoint-3/build.log) PASS. Số liệu lấy trực tiếp từ evidence, không cộng các test tập con.
- Cần bổ sung trước khi đánh dấu COMPLETED: kiểm thử toàn bộ ma trận security/transition (token revoked/inactive), race giữa thay đổi variant/cart/address và checkout, failure injection ở từng bước transition/cancel, và nghiệm thu frontend/order UI khi được yêu cầu. Chưa có TypeScript order client. Hệ thống chưa hỗ trợ xác nhận thanh toán, COD, gateway hoặc UI mua hàng.

### Đối chiếu tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
|---|---|
| Giá DB, phí ship backend, tổng tính server, tạo checkout | Đã triển khai và kiểm tra API; fee cấu hình mặc định 0 |
| Order, items, snapshot, history, danh sách/chi tiết và admin API | Đã triển khai API và kiểm tra các luồng chính; chưa có UI |
| Ownership | Đã kiểm tra quyền truy cập chính; ma trận security còn thiếu revoked/inactive |
| Atomic transaction, overselling, idempotency, movement và cancel | Đã kiểm tra PostgreSQL tranh SKU cuối, retry và hủy đồng thời; chưa bao phủ mọi race/failure injection |
| Migration, Alembic check, dữ liệu cũ | Đã kiểm tra trên database thử nghiệm riêng; database chính chưa nâng cấp |
| Regression, security, evidence, báo cáo | Có kết quả và evidence kèm theo; chưa đủ toàn bộ ma trận kiểm thử yêu cầu |

---

Trạng thái Phase 1: **PARTIALLY COMPLETED**. **Checkpoint 2 — Cart và User Addresses: COMPLETED trong phạm vi backend/API và chuẩn bị client**.

## Checkpoint 2 — kết quả hiện tại (2026-12-10)

Tiếp tục nhánh `feature/phase-1-ecommerce-core` từ `0aaaee7`, working tree ban đầu sạch. Không push/merge. Không thêm Checkout, Order, Payment hoặc thay Virtual Try-On. Các mục checkpoint 1 phía dưới được giữ để đối chiếu; phần Cart/Address trước đây ghi “chưa triển khai” đã được thay thế bởi checkpoint này.

### A. Chức năng và contract

- Cart lưu DB theo authenticated user; một active cart/user và một item/variant/cart. POST SKU đã có cộng số lượng, PATCH đặt số lượng tuyệt đối. Quantity phải là JSON integer dương, tối đa 1.000.000; không nhận user_id, giá hoặc total do client truyền.
- Backend lấy price_override hoặc product.price từ DB, tính tiền nguyên VND; kiểm product/variant active và tổng quantity không vượt kho hiện tại. Không trừ/giữ kho khi thêm giỏ.
- GET luôn trả item hiện hữu kể cả khi bị ẩn hoặc thiếu kho, kèm `PRICE_CHANGED`, `STOCK_CHANGED`, `INACTIVE`, `INSUFFICIENT_STOCK` nếu tương ứng. `added_unit_price` và `observed_stock_quantity` là mốc quan sát để cảnh báo, **không phải nguồn giá hoặc tồn kho thứ hai**. Mọi quyết định tồn kho vẫn lấy `product_variants.stock_quantity`.
- Address CRUD và mặc định có ownership. Quy tắc điện thoại: mobile Việt Nam `0[35789]xxxxxxxx` hoặc `+84[35789]xxxxxxxx`; không gọi provider địa giới bên ngoài. Tên/tỉnh/huyện/xã/chi tiết bắt buộc, trim khoảng trắng; is_default phải boolean thật.
- Địa chỉ đầu tiên tự mặc định; đổi mặc định xóa cờ cũ trước khi đặt mới trong cùng transaction. Khi xóa default, chọn địa chỉ còn lại cũ nhất (created_at rồi ID); hết địa chỉ thì không còn default. PUT `is_default=false` có thể chủ đích bỏ default, phù hợp invariant tối đa một default.
- Tất cả private routes dùng `get_current_user` hiện hữu (expiry/revocation/active user), 401 nếu chưa xác thực; item/address khác chủ hoặc không tồn tại trả 404 không lộ dữ liệu. Response envelope và error handlers dùng chung. Thêm CORS PATCH và `Cache-Control: private, no-store` cho Cart/Address.

### B. Database và transaction

Model mới trong `backend/db/models.py`: `CartRecord`, `CartItemRecord`, `UserAddressRecord`. Migration **`20261210_0007_shopping.py`**, parent **`20261210_0006`**. Không chỉnh migration lịch sử.

- FK user/cart/variant rõ ràng, không delete-cascade sang dữ liệu đơn hàng tương lai.
- Partial unique index active cart/user, partial unique index default address/user cho PostgreSQL và SQLite test; unique cart_id/variant_id; check quantity>0, observed price>=0, cart status allowlist; index cart items và address user.
- Service dùng SessionFactory/ORM hiện hữu, không tạo một repository/database song song. Khóa row `users` bằng `FOR UPDATE` trong transaction để serialize create cart, sửa item, address/default. Unique constraints là lớp bảo vệ bổ sung. PostgreSQL đã kiểm chứng concurrency thật; không suy ra row locking từ SQLite.
- Upgrade từ checkpoint 1 trên PostgreSQL riêng **giữ nguyên toàn bộ row** của 21 products, 196 variants và 1 inventory movement, bao gồm tổng stock=7. `alembic check` sạch. Downgrade/reupgrade khi shopping rỗng thành công; khi đã có cart thì downgrade bị từ chối, cart và revision head giữ nguyên.
- **Không áp dụng migration vào database chính/production**. Các database/schema kiểm thử được dọn sau evidence. Các đơn tương lai phải lưu address snapshot, không phụ thuộc mutable address để trình bày đơn cũ.

### C. API và file

| Method | Endpoint | Chức năng |
|---|---|---|
| GET | `/api/v1/cart` | Giỏ riêng của user, tạo giỏ active nếu chưa có |
| POST | `/api/v1/cart/items` | Add/merge variant_id, quantity |
| PATCH | `/api/v1/cart/items/{item_id}` | Đặt quantity |
| DELETE | `/api/v1/cart/items/{item_id}` | Xóa item |
| DELETE | `/api/v1/cart/items` | Clear giỏ |
| GET / POST | `/api/v1/addresses` | List / create |
| GET / PUT / DELETE | `/api/v1/addresses/{id}` | Read / replace / delete |
| PATCH | `/api/v1/addresses/{id}/default` | Đặt mặc định |

File tạo: `backend/api/shopping.py`, `backend/schemas/shopping.py`, `backend/services/shopping.py`, migration 0007, `frontend/src/api/shoppingApi.ts`, `tests/integration/test_shopping.py`, `tests/unit/backend/test_shopping_schemas.py`.

File sửa: models, `backend/main.py` (router/CORS/cache headers), fixture migration legacy để không dựng trước các bảng tương lai trong snapshot cũ, và báo cáo này. Không xóa/nới assert cũ. Service mới chịu trách nhiệm transaction, ownership và truy vấn ORM; router chỉ lấy identity/payload và trả envelope.

Frontend đã rà soát `privateClient.ts`, auth context, ProductDetailModal và trạng thái local cart. Có types và service Cart/Address dùng privateFetch, hiện error nếu API từ chối, không fallback thành công giả. **Chưa có giao diện Cart/Address nối API**; không tuyên bố UI mua hàng đã hoàn thành. Product Detail hiện tại giữ nguyên.

### D. Kiểm thử và evidence

Evidence đúng thư mục yêu cầu: [report/phase1-evidence/checkpoint-2](../report/phase1-evidence/checkpoint-2/).

| Nhóm | Total | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Cart Unit (schema quantity/fields) | 10 | 10 | 0 | 0 |
| Address Unit (phone/localization) | 2 | 2 | 0 | 0 |
| Cart Integration trên PostgreSQL | 11 | 11 | 0 | 0 |
| Address Integration trên PostgreSQL | 6 | 6 | 0 | 0 |
| Shopping security chung (ownership, invalid/expired JWT) | 3 | 3 | 0 | 0 |
| Shopping concurrency chung trên PostgreSQL | 1 | 1 | 0 | 0 |
| Migration tự động hiện có trong regression | 3 | 3 | 0 | 0 |
| Toàn bộ Regression | **365** | **365** | **0** | **0** |

Các hàng chuyên biệt là tập con/lượt chạy lại, **không cộng vào tổng regression**. PostgreSQL API suite gồm 21 ca độc lập trong schema test, đạt21/21. Unit+integration SQLite suite33/33. Không mock toàn bộ nghiệp vụ; PostgreSQL tests chạy transaction, FK/index và API thật. Không skip test; SQLite concurrency chạy tuần tự và được ghi rõ không chứng minh locking, PostgreSQL mới chạy thread đồng thời.

- [Regression XML](../report/phase1-evidence/checkpoint-2/regression.xml), [log](../report/phase1-evidence/checkpoint-2/regression.log).
- [Cart tests](../report/phase1-evidence/checkpoint-2/cart-tests.xml), [Address tests](../report/phase1-evidence/checkpoint-2/address-tests.xml): trích theo ca từ focused suite33ca; ownership/token/concurrency chung giữ trong [focused XML](../report/phase1-evidence/checkpoint-2/shopping-tests.xml).
- [PostgreSQL21ca](../report/phase1-evidence/checkpoint-2/postgresql-tests.xml), [database log](../report/phase1-evidence/checkpoint-2/database.log), [migration bảo toàn dữ liệu và guard](../report/phase1-evidence/checkpoint-2/migration.log).
- [TypeScript/Vite build](../report/phase1-evidence/checkpoint-2/build.log) PASS. Không có UI test mới hoặc tuyên bố Vitest đã chạy; vẫn còn bundle/deprecation warnings hiện hữu.

Đã xử lý lỗi isolation trong fixture PostgreSQL khi tái sử dụng app: dọn shopping rows và variant test trước mỗi ca trong **schema dùng một lần**; không làm điều đó trên dữ liệu chính, không hạ unique constraints để tránh lỗi fixture.

### E. Hướng dẫn và nghiệm thu

Đặt `DATABASE_URL` tới **database test riêng** trước các lệnh migration/startup; không dùng database chính:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic check
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --no-proxy-headers
.\.venv\Scripts\python.exe -m pytest tests/integration/test_shopping.py -k cart
.\.venv\Scripts\python.exe -m pytest tests/integration/test_shopping.py -k address
.\.venv\Scripts\python.exe -m pytest tests/unit tests/integration tests/security tests/e2e
npm --prefix frontend run build
```

Để chạy suite PostgreSQL, tạo DB dùng một lần tên bắt đầu `phase2_`, đặt `SHOPPING_TEST_DATABASE_URL` tới đó rồi chạy `tests/integration/test_shopping.py`; fixture tự tạo/drop schema test. Không đưa URL chứa mật khẩu vào log/Git. Variant cần stock>0 do admin nhập trên **DB test**; SKU backfill stock0 bị chặn đúng nghiệp vụ.

Checkpoint 2 đạt các tiêu chí database/API Cart và Address, JWT/ownership, giá từ backend, chặn stock0/quantity sai, tránh duplicate cart/item/default, migration/check và bảo toàn dữ liệu, tests/regression và tài liệu. Không có blocker môi trường còn lại trong phạm vi checkpoint này. Giới hạn còn lại có chủ đích: không guest cart, không reservation, không Checkout/Order/Payment, không UI Cart/Address hoàn chỉnh. Checkpoint 3 phải kiểm tra lại giá/kho và xử lý transaction/idempotency/overselling khi tạo đơn; thêm giỏ **không đảm bảo giữ được hàng**.

---

## Checkpoint 1 — hồ sơ trước đó
Nhánh `feature/phase-1-ecommerce-core`, tách từ checkpoint Phase 0.1 `03e6964`. Không push/merge. Chưa triển khai toàn bộ Phase 1 hoặc mở bán.

## Khảo sát

| Module | Hiện trạng trước đợt này | Đợt hiện tại / còn thiếu |
|---|---|---|
| Product | ORM products, giá integer VND, size/color JSON, public API | Giữ nguyên API cũ và dữ liệu |
| Product Variant | Chưa có | Thêm variant, SKU unique và unique product/size/color |
| Inventory | Chưa có | Một nguồn stock_quantity ở variant; audit movement trong cùng transaction |
| Cart | Modal chỉ đổi trạng thái local | Chưa triển khai cart database/API |
| Address | Chưa có địa chỉ giao hàng riêng | Chưa triển khai |
| Checkout | Chưa có | Chưa triển khai |
| Payment | Chưa có gateway | COD/adapter sandbox/chữ ký/webhook chưa triển khai; không trả paid giả |
| Orders | Chưa có | Chưa triển khai |
| Reviews | Có UI/dữ liệu minh họa | Chưa chuyển sang verified purchase |
| Wishlist | localStorage, seed | Chưa đồng bộ tài khoản; không import seed thành dữ liệu thật |
| Admin CMS | Quản lý user/audit hiện hữu | Thêm API variant/kho dùng require_admin; UI thương mại chưa triển khai |

Frontend hiện dùng history/pushState; không thay toàn bộ navigation. ProductDetailModal hiện giữ state size/màu và add-to-cart local; chưa nối vào variant mới hoặc tạo trang mua hàng. Các tài liệu README/overview còn mô tả mock MVP cũ, đã đối chiếu code và báo cáo Phase 0.1 trước thiết kế.

## Database và nghiệp vụ đã triển khai

- `product_variants`: FK products; SKU unique; tổ hợp product/size/color unique; integer price_override nullable kế thừa giá products; stock_quantity không âm; trạng thái; timestamps.
- `inventory_movements`: FK variant/user, delta, balance_after, lý do, người thao tác và thời điểm. Delta và balance được lưu cùng transaction cập nhật kho. Variant create/update ghi vào auth_audit_logs có sẵn.
- Migration `20261210_0006_variants`: đọc dữ liệu thực tế available_sizes/colors, chỉ tạo tổ hợp chuỗi hợp lệ; ID/SKU legacy xác định ổn định; giá override=null; **stock=0**, không bịa hàng có sẵn. Giữ toàn bộ JSON cũ. Tính available còn kiểm tra product active và variant active.
- Downgrade không xóa products; từ chối chạy nếu có movement, tồn kho, giá hoặc chỉnh sửa variant sau migration. Không downgrade database đang dùng để thử nghiệm.
- Kiểm tra PostgreSQL riêng `phase1_verify`: giữ nguyên toàn bộ 21 row sản phẩm, backfill **196 variants**, tổng stock **0**; Alembic check không có diff. Không migration/ghi dữ liệu vào database đang dùng trong đợt này.
- Atomic `UPDATE stock = stock + delta WHERE stock + delta >= 0 RETURNING ...`; PostgreSQL xử lý tranh chấp row. Hai request trừ một đơn vị hàng cuối: đúng **200 và 409**, balance không âm và chỉ có movement của request thành công. Đây là kiểm tra inventory, chưa phải checkout/overselling của đơn hàng.

## API contract mới

Prefix `/api/v1`, success/error envelope dùng contract hiện hữu.

| Method | Path | Quyền |
|---|---|---|
| GET | /products/{product_id}/variants | Public, chỉ product/variant active |
| GET | /variants/{variant_id} | Public, chỉ active |
| POST | /admin/products/{product_id}/variants | Admin, tạo stock=0 |
| PUT | /admin/variants/{variant_id} | Admin, chỉnh thông tin hoặc is_active=false để ngừng bán |
| POST | /admin/variants/{variant_id}/inventory | Admin, quantity signed integer và reason bắt buộc |
| GET | /admin/inventory | Admin, page/page_size tối đa100 |
| GET | /admin/variants/{variant_id}/inventory-history | Admin, lịch sử 50 dòng/trang |

Giá trả về là VND nguyên lấy từ database. Client không được gửi stock lúc tạo/sửa variant. Không nhận giá/amount cho Cart hoặc Checkout vì các API đó chưa có. Conflict SKU/options trả409; request không hợp lệ422; chưa đăng nhập401, user không phải admin403. Variant inactive bị 404 trên API public; kho không âm được bảo vệ ở SQL và DB constraint.

## Kiểm thử

Evidence: [regression](report/phase1-evidence/regression.xml), [log](report/phase1-evidence/regression.log), [PostgreSQL thực](report/phase1-evidence/postgresql.log), [kiểm tra cuối](report/phase1-evidence/final-focused.xml), [frontend build](report/phase1-evidence/build.log).

Hai test mới TC-COM-01/02 kiểm tra RBAC, giá kế thừa, duplicate SKU, chặn client nhập stock, delta quá mức không tạo audit, inactive variant, backfill zero-stock, bảo toàn products, upgrade/check/downgrade. Fixture adoption Phase 0 được sửa để chỉ tạo các bảng thực sự tồn tại ở schema legacy, không dựng trước các bảng tương lai từ metadata mới; không bỏ assert hoặc nới tiêu chuẩn.

Chưa có test Cart/Checkout/Payment/Reviews/Wishlist hoặc frontend commerce vì chưa triển khai các phần này. Build hiện hữu không thay thế nghiệm thu mua hàng. Kết quả tổng regression lấy từ XML kèm theo; deprecation Starlette/httpx và bundle warning hiện hữu vẫn còn.

## Cách kiểm tra checkpoint

```powershell
# Tạo database staging riêng và cấu hình DATABASE_URL tới đó; sao lưu trước khi deploy.
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic check
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --no-proxy-headers
.\.venv\Scripts\python.exe -m pytest tests/unit/backend/test_commerce.py
```

Dùng tài khoản Admin hiện hữu để gọi POST tạo variant với sku/size/color; gọi inventory adjustment với quantity dương và lý do nhập kho. Dùng PUT is_active=false để vô hiệu hóa, không xóa variant làm mất lịch sử. Không tự tạo tài khoản quản trị hoặc nâng quyền tài khoản thật trong đợt này.

Trước khi restart ứng dụng trên database chính cần backup và áp dụng migration mới có chủ đích; startup yêu cầu revision head. Chưa triển khai migration vào database chính, không tuyên bố 196 SKU đã xuất hiện trong cửa hàng đang dùng.

## Phần tiếp theo còn phải triển khai

Cart và địa chỉ có ownership → checkout/order transaction/idempotency/snapshot → COD và một adapter sandbox theo tài liệu chính thức → search/filter/pagination tương thích → reviews/wishlist thật → mở rộng Admin UI và frontend mua hàng → staging E2E. Cần thêm audit chi tiết trước/sau cho thay đổi giá/thông tin variant, hoàn thiện tổng số bản ghi phân trang và idempotency nếu UI retry thao tác nhập kho. Không đánh dấu Phase 1 COMPLETED với checkpoint này.
