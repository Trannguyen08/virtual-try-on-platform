# Phase 1 — E-Commerce Core

**Ngày:** 12/12/2026\
**Branch/HEAD:** `feature/phase-1-ecommerce-core` / `c42a06e`\
**Trạng thái:** Các ca commerce bắt buộc dưới đây đã được kiểm chứng trong môi trường test cô lập. Không suy ra thanh toán online, Google OAuth thật hay staging đã được nghiệm thu.

## Phạm vi và thay đổi

- Đã đối chiếu [Phase 0](PHASE_0_BASELINE.md) và code catalog, variant, shopping, checkout, orders, payment COD, admin và frontend hiện tại. Giữ nguyên nghiệp vụ checkout, giao dịch PostgreSQL, money VND integer/decimal string, idempotency và quyền backend; không thay đổi payment online.
- Bổ sung kịch bản browser có thể chạy lại: [phase1_commerce_browser.py](../../tests/e2e/phase1_commerce_browser.py). Script chỉ chấp nhận DB test cụ thể trên localhost; tạo tài khoản/dữ liệu tổng hợp và kiểm tra DB sau thao tác. Script là browser E2E thủ công, không tự chạy trong pytest/CI mặc định.
- Sửa fixture [test_order_hardening.py](../../tests/integration/test_order_hardening.py): lấy snapshot trước khi bắt đầu cuộc đua checkout và admin sửa biến thể, rồi POST snapshot đó trực tiếp. Lượt đầu helper tự preview trong lúc chạy đua khiến request đôi khi thiếu snapshot và trả 422; [log lỗi đầu](../../report/phase1-commerce/postgres.log). Sau sửa, suite chạy lại 66/66; không bỏ assertion hoặc nới kết quả race.
- Không thay đổi API, schema hay source nghiệp vụ. Không migrate hoặc ghi database production; không push/merge.

## Kết quả tiêu chí bắt buộc

| Tiêu chí | Kết quả và bằng chứng |
| --- | --- |
| Happy-path COD trên browser | **PASS:** customer đăng nhập, tìm product, mở chi tiết, chọn size/màu/SKU, thêm giỏ, thêm địa chỉ, preview, đặt COD, xem lịch sử; admin dùng UI chuyển trạng thái và xác nhận đã thu. PostgreSQL kiểm tra đơn paid/delivered và một lần trừ kho. [Browser E2E](../../report/phase1-commerce/browser-e2e.md). |
| Giá đổi sau thêm giỏ | **PASS API/PostgreSQL:** `test_rollback_stock_and_changed_price_tc_order_04` và các ca snapshot/variant; không tạo đơn hoặc movement khi giá chưa được xác nhận. [suite](../../report/phase1-commerce/postgres-final.xml). |
| SKU hết hàng | **PASS API/PostgreSQL:** `test_rollback_stock_and_changed_price_tc_order_04`; trả lỗi thiếu tồn, không tạo đơn/trừ kho. |
| Hai khách mua SKU còn 1 | **PASS PostgreSQL concurrency:** `test_concurrent_checkout_tc_order_05`, một 201 và một 409, stock về 0, một movement. |
| Hai request cùng key | **PASS PostgreSQL concurrency:** `test_concurrent_retry_and_cancel_tc_order_06`, cùng một order và không trừ kho hai lần. |
| Request thiếu snapshot | **PASS API/PostgreSQL:** `test_snapshot_required_and_clear_tc_checkout_04`; bảo toàn tương thích retry key cũ qua test riêng. |
| Khách đọc đơn người khác | **PASS API/PostgreSQL:** `test_order_access_and_state_tc_order_03`; detail/history/cancel không lộ đơn, user không được chuyển trạng thái admin. |
| Hủy đơn và hoàn kho | **PASS API/PostgreSQL:** `test_cancel_restores_exactly_once_tc_order_02` và race hủy cùng lúc, inventory được hoàn một lần. |
| Admin chuyển trạng thái đúng/sai | **PASS:** test API state machine; browser admin hiện tại đi qua confirmed → packing → shipping → delivered. |
| COD đã giao, xác nhận thu | **PASS:** browser admin xác nhận COD sau delivered; DB xác nhận payment_status paid và không trừ kho thêm; các test API bao gồm xác nhận đồng thời/rollback. |

Các ca không ghi rõ browser ở trên được thực hiện bằng test API/integration trên PostgreSQL thật, không phải thao tác browser. `Mock Garment3D` chỉ dùng để khởi động app test; dữ liệu commerce/backend là thật trong DB cô lập.

## Các lượt kiểm thử

- PostgreSQL test `phase3_commerce_phase1`, PostgreSQL 16: 66/66 PASS, 0 fail/error; [XML](../../report/phase1-commerce/postgres-final.xml), [log](../../report/phase1-commerce/postgres-final.log). Gồm checkout consistency, order hardening, orders, payment attempt/deadline/refund tests. Lượt đầu 65 pass/1 fail do fixture race nêu trên được giữ lại.
- Frontend Vitest: 25/25 PASS; [XML](../../report/phase1-commerce/frontend.xml). `npm run build` (bao gồm TypeScript) PASS; [log](../../report/phase1-commerce/build.log), còn cảnh báo chunk lớn.
- Ruff phạm vi hai file test thay đổi: PASS; [log](../../report/phase1-commerce/ruff-scope.log). Ruff toàn repo có 2 lỗi F821 tại `garment/mesh/mesh_generator.py` được xác nhận ở Phase 0, ngoài phạm vi commerce và chưa sửa.
- Browser E2E: [kết quả cuối](../../report/phase1-commerce/browser-e2e.md). Lượt đầu harness chọn searchbox không đủ cụ thể vì UI có hai ô tìm kiếm; đã sửa selector và giữ [lỗi lượt đầu](../../report/phase1-commerce/browser-e2e-attempt1.md). Không có secret hoặc tài khoản thật trong evidence.
- Backend regression toàn bộ sau sửa: **497/497 PASS**, 0 fail/skip; [XML](../../report/phase1-commerce/regression.xml), [log](../../report/phase1-commerce/regression.log). Suite này riêng với 66 test PostgreSQL và 25 test frontend; không cộng tổng.

## API và file chính đã khảo sát

- Public: `GET /api/v1/products`, `/products/{id}`, `/products/{id}/variants`, `/variants/{id}` — [products.py](../../backend/api/products.py), [commerce.py](../../backend/api/commerce.py).
- User xác thực: `/api/v1/cart`, `/cart/items`, `/addresses`, `POST /checkout/preview`, `POST /orders`, `GET /orders`, `/orders/by-idempotency-key`, `/orders/{id}`, `/history`, `POST /orders/{id}/cancel` — [shopping.py](../../backend/api/shopping.py), [orders.py](../../backend/api/orders.py).
- Admin: `GET /api/v1/admin/orders`, `PATCH /admin/orders/{id}/status`, `POST /admin/payments/{id}/confirm-cod` — [orders API](../../backend/api/orders.py), [AdminPayments](../../frontend/src/pages/admin/AdminPayments.tsx).
- Transaction/lock/snapshot: [orders service](../../backend/services/orders.py), [shopping service](../../backend/services/shopping.py); UI [CommercePage](../../frontend/src/pages/commerce/CommercePage.tsx), [ProductDetailModal](../../frontend/src/components/catalog/ProductDetailModal.tsx). API kiểm quyền thực từ [dependencies](../../backend/api/dependencies.py).

## Hạn chế, rủi ro và rollback

- Google OAuth/SMTP thật vẫn chưa được kiểm chứng sau Phase 0; đây không phải bằng chứng lỗi password login hay COD nhưng không được tự gắn PASS. VNPay/IPN, refund provider, staging HTTPS và carrier nằm ngoài phạm vi và vẫn BLOCKED/NOT TESTED.
- Browser E2E mới kiểm tra một đường thành công desktop, không thay thế ma trận thiết bị, accessibility hay mọi trạng thái lỗi trên UI. Các race được kiểm chứng qua PostgreSQL/API.
- DB test và dữ liệu tổng hợp được giữ riêng; server/container test dừng sau lượt chạy. Không có dữ liệu production cần rollback. Nếu cần hoàn tác thay đổi, chỉ hoàn tác phần sửa trong `tests/integration/test_order_hardening.py` và file test mới sau khi đã lưu evidence; giữ nguyên các báo cáo untracked trước đó. Không dùng reset/clean diện rộng.
- Không tự chuyển phase. Phase tiếp theo cần được giao riêng sau khi xem kết quả regression và các mục còn BLOCKED.
