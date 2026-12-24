# PHASE 1 — FINAL QA & SECURITY REVIEW

Ngày rà soát: **14/12/2026**. Nhánh `feature/phase-1-ecommerce-core`, HEAD `c42a06e653334aea1f4915c3e21d966f0ba0ad64`. Working tree có thay đổi chưa commit của Phase 2, 3, 4A và 4B; HEAD không định danh đầy đủ source đang được xem xét.

**Quyết định: NO-GO cho việc chốt nghiệm thu source hiện tại để chuyển Phase 2.** Bằng chứng lịch sử xác nhận baseline COD Phase 1 đạt các tiêu chí chính; chưa đủ bằng chứng chốt lại working tree mới sau các thay đổi liên phase. Đây là thiếu sót kiểm chứng, không phải kết luận đã phát hiện P0 gây mất tiền hoặc tồn kho. Không tự bắt đầu Phase 2 và không phủ nhận các PASS lịch sử.

## 1. Phạm vi và phương pháp

Đã đối chiếu [tổng quan](../PROJECT_COMPREHENSIVE_SUMMARY.md), [AI context](../AI_PROJECT_CONTEXT.md), [baseline](PHASE_0_BASELINE.md), [Phase 1](PHASE_1_COMMERCE.md), thư mục [evidence](../../report/phase1-commerce/), [browser harness](../../tests/e2e/phase1_commerce_browser.py), [order hardening](../../tests/integration/test_order_hardening.py), test checkout/orders/frontend liên quan, services/API/guards và CI thực tế.

Trong lượt này chỉ đọc source, parse XML bằng thư viện chuẩn Python, đối chiếu log/testcase và tạo báo cáo. **Không chạy lại các bộ test, browser, server hoặc migration.** Không sử dụng DB production, không sửa checkout/nghiệp vụ, không commit/push/deploy. Không gán kết quả chạy từ các phase khác thành kết quả mới của lượt review.

## 2. Xác minh chính xác bằng chứng 497 / 66 / 25

| Kết quả được nêu | Đối chiếu trực tiếp | Kết luận |
| --- | --- | --- |
| 497 backend regression | `regression.xml`: 497 testcase, tests=497, failures=errors=skipped=0; timestamp 12/12/2026 09:08:02 +07. `regression.log`: `497 passed, 2 warnings in 283.46s`. | **PASS lịch sử, số liệu khớp.** Không phải 497 ca PostgreSQL hoặc commerce riêng. |
| 66 PostgreSQL integration | `postgres-final.xml`: 66 testcase, failures=errors=skipped=0; timestamp 12/12/2026 09:06:11 +07. `postgres-final.log`: `66 passed, 1 warning in 67.92s`. | **PASS lịch sử, số liệu khớp.** Fixture `postgres_app` tạo schema cô lập khi `ORDERS_TEST_DATABASE_URL` được cấu hình; log/XML không tự chứng thực phiên bản server hay URL kết nối. |
| 25 frontend | `frontend.xml`: 6 suites, tổng 25 testcase, failures=errors=skipped=0. Phân bố: authClient 2, commerceClients 12, money 3, ProductDetailModal 2, AdminPayments 1, CommercePage 5. `frontend.log` xác nhận lệnh Vitest ghi JUnit. | **PASS lịch sử, số liệu khớp.** Phần lớn là API client/component có mock, không phải browser E2E. |
| Browser happy-path COD | `browser-e2e.md`: 4 nhóm PASS. Harness thao tác catalog/SKU/cart/address/preview/order/history/admin; assert DB pending/unpaid rồi delivered/paid, stock 3→2 và đúng một movement -1. | **PASS theo evidence lịch sử**, một desktop flow. Chưa chạy lại trong review; markdown không có timestamp/commit/hash, trace hoặc screenshot để tự chứng thực source chạy. |

Không cộng 497+66 thành số ca backend độc lập: các suite có thể trùng testcase. 66 ca gồm cả payment attempts, deadlines và refund requests ngoài phạm vi COD tối thiểu. Không lấy tổng 66 để suy mọi tính năng online đã được nghiệm thu.

Lượt lỗi đầu vẫn được giữ: `postgres.xml` có 66 testcase, 1 failure tại `test_variant_checkout_race_tc_order_hard_08[inactive]`; `postgres.log` ghi lỗi, khác với file `postgres-final.*` đã PASS. Source hiện lấy snapshot trước Barrier rồi POST snapshot cố định, phù hợp mô tả sửa fixture. Browser attempt đầu ghi lỗi selector searchbox trùng; source hiện scope `.cat-page`, phù hợp mô tả sửa harness. Không thấy bỏ test hoặc bỏ assertion để đạt PASS trong thay đổi được mô tả.

`build.log` kết thúc build thành công và cảnh báo chunk lớn; `ruff-scope.log` ghi `All checks passed!`, chỉ trong phạm vi test đã nêu. `alembic.log` và `browser-run.log` rỗng, **không dùng làm bằng chứng PASS**.

## 3. Tiêu chí Phase 1 đã nghiệm thu ở baseline lịch sử

- Chọn SKU size/màu, cart/địa chỉ, preview và COD creation, xem lịch sử; admin chuyển trạng thái và xác nhận đã thu: browser happy-path nêu trên.
- Giá từ backend, không tin tiền/status client: `test_auth_and_untrusted_amount_tc_order_08`, `test_untrusted_fields_tc_order_hard_02`; tiền dùng integer VND và chuỗi tiền API. `backend/services/orders.py::build_checkout/create_order` tính giá lại và kiểm snapshot sau khóa variant/product.
- Transaction/row locking, hàng cuối, đơn trùng, rollback movement/history/audit: `test_concurrent_checkout_tc_order_05`, `test_concurrent_retry_and_cancel_tc_order_06`, `test_transaction_failure_rolls_back_tc_order_09`, HARD-03/04/05/06/08. Các testcase xuất hiện trong XML cuối.
- Ownership, không cho khách thay trạng thái admin: ORDER-03 và HARD-01. `backend/api/orders.py` scope owner; `backend/api/dependencies.py` xác minh JWT/revocation/active/lock, role hiện lấy từ DB.
- Hủy hợp lệ và trả kho một lần; COD chỉ xác nhận sau delivered và không trừ kho thêm: ORDER-02, PAYMENT-01/02/03/04 trong `test_orders.py`.

Các mục này không chứng minh schema của DB chính hoặc môi trường staging hiện tại phù hợp.

## 4. Ma trận coverage các tình huống được yêu cầu

Ký hiệu: **A** = có testcase và PASS trong artifact Phase 1; **B** = có test/source nhưng chưa có kết quả chạy mới trong review; **C** = chưa thấy test chuyên biệt trong tập đã rà soát; **OOS** = ngoài phạm vi Phase 1. A và B có thể đồng thời áp dụng cho một test khi source đã thay đổi.

| Tình huống | API / PostgreSQL | Frontend/component | Browser thực | Đánh giá |
| --- | --- | --- | --- | --- |
| Double checkout | A: ORDER-06 cùng key; HARD-05 khác key cùng cart, chỉ một order/movement. | `submitLock.current` trong CommercePage; 5 test lịch sử chưa có double-click riêng. | C: harness chỉ click một lần. | Backend có bằng chứng; cần browser double-click và hai tab. |
| Refresh sau đặt hàng | A: CHECKOUT-02 có lookup/retry cùng key sau cart đã clear. | A: `restores an uncertain checkout after the component remounts`; giả lập remount/sessionStorage, không reload browser. | C: có `goto('/orders')`, không có `reload()` sau POST. | Cần reload sau success và reload khi response chưa rõ, kiểm tra một order. |
| Mất response rồi retry | A: CHECKOUT-02 kiểm create/retry/lookup; không thực sự cắt response mạng. | A: `reuses ... network failure`, `recovers a committed order by key ...`, `blocks retry ... cart changed` dùng mock. | C: chưa có intercept/drop response sau commit. | Phần logic đã test; cần chứng minh DB commit + mất response trên browser. |
| Token hết hạn giữa checkout | A: ORDER-08 tạo JWT đã expired và nhận 401; HARD-01 kiểm revoked/inactive/locked. | C cho chuỗi preview→expiry→submit→re-login/refresh→retry; authClient riêng không thay thế test commerce. | C. | API denial đã test; không gán PASS cho trải nghiệm hết hạn giữa luồng. |
| Concurrent cart/address modification | A: CHECKOUT-01/03/07, HARD-06 patch/delete/add/address_update/address_delete. | A: component nhận CART_CHANGED và yêu cầu review lại. | C cho hai tab/browser độc lập trong harness Phase 1. | PASS mức API; browser multi-tab còn thiếu. |
| Giá/tồn kho thay đổi | A: ORDER-04/05/07, HARD-08[price], snapshot tests. | A: cảnh báo giá và yêu cầu xác nhận, ProductDetailModal/client tests. | C cho thay giá/tồn trong lúc checkout. | Happy-path browser không chứng minh negative-path. |
| Product inactive khi checkout | Source `build_checkout` kiểm cả `variant.is_active` và `product.is_active`; HARD-08[inactive] chỉ tắt **variant**. `test_shopping.py::test_cart_unavailable_tc_shop_03[product]` kiểm inactive trước add cart, không phải sau preview. | C cho product cha bị tắt sau preview. | C. | **Thiếu test riêng product cha**, chưa chứng minh bug runtime. |
| Xác nhận COD lặp | A: PAYMENT-01 gọi lại nhận 409, một event/audit; PAYMENT-03 cạnh tranh một 200/một 409; PAYMENT-04 rollback khi audit lỗi. | A: AdminPayments kiểm lý do và ẩn nút sau paid. | C: harness chỉ xác nhận một lần. | Backend PASS; retry hiện trả 409, không trả success lần hai. |

Không suy việc chưa tìm thấy testcase là chắc chắn không có ở mọi nhánh hoặc artifact lịch sử khác. Ma trận giới hạn source/tests/evidence đang có tại checkout này.

## 5. Những thiếu sót đã xác minh và rủi ro chưa kiểm chứng

**Đã xác minh:**

1. **P1 — Evidence lệch working tree:** `orders.py` đã thêm voucher, snapshot promotion, guard shipment/return; frontend/admin/auth có thay đổi Phase 2–4B, migration head đã tới 0017. Artifact 12/12 không định danh và không nghiệm thu các thay đổi đó. HEAD giữ nguyên không có nghĩa source giữ nguyên.
2. **P1 — Browser coverage giới hạn:** harness không reload, double-click, mất response hay expiry; markdown PASS lịch sử không chứng minh những ca này. Không coi test remount là browser refresh.
3. **P1 — Thiếu product-parent inactive test sau preview:** nhánh kiểm tra trong service có tồn tại nhưng test variant inactive không phủ nhánh này.
4. **P2 — Traceability/CI:** report browser thiếu commit/tree fingerprint, version, command và trace; file log rỗng không xác nhận exit code. `.gitignore` bỏ qua XML/log mới và thư mục evidence đang untracked, nên một AI trên checkout mới có thể không có các bằng chứng local này.
5. **P2 — CI chưa chạy ma trận này:** `.github/workflows/ci.yml` chỉ chạy unit/mock và một integration Garment3D; không gọi suite commerce 66 ca hoặc browser harness. Job frontend build, không chạy Vitest.

**Chưa kiểm chứng:**

- `privateClient.ts::privateFetch` gửi bearer token và credentials nhưng không tự refresh/replay 401. AuthContext có timer refresh, authService có interceptor riêng; chưa chứng minh hành vi khi tab ngủ, token hết hạn sau preview hoặc refresh bị lỗi. Đây là rủi ro UX/session cần test, không xác nhận lỗ hổng vượt quyền.
- Browser harness xác minh URL DB test nhưng không xác minh backend mà frontend gọi cũng dùng chính DB/storage test đó; cần bảo đảm môi trường bằng fixture/server orchestration và sanity check. Host localhost đơn lẻ không phải bằng chứng môi trường cô lập hoàn chỉnh.
- Khóa hàng/transaction trong source hợp lý và có race tests; không suy từ một race PASS rằng đã loại mọi deadlock khi thêm workflow voucher/shipment/returns.
- Không phát hiện P0 mới có bằng chứng tái hiện trong review tĩnh này; không coi điều đó là chứng nhận an toàn toàn bộ hệ thống.

## 6. Khả năng đưa browser E2E vào CI cô lập

**Khả thi, nhưng cần công việc harness riêng; chưa cấu hình hoặc chạy CI trong lượt này.**

1. Tạo job dành riêng với PostgreSQL 16, Redis 7, tài khoản tổng hợp, secret test ngẫu nhiên và mạng local. Chặn URL production/shared. Pin dependency/lockfile và browser version.
2. Cấp test DB duy nhất theo run; migration chỉ trong DB test của job, storage/SQLite Garment3D/tệp upload đều tạm. Mock provider AI/3D, tắt SMTP/Google/carrier/VNPay thực; ghi rõ mock chỉ ở các dependency này, commerce phải dùng PostgreSQL thật.
3. Orchestrate backend/Vite, readiness `/health`, xác minh frontend API origin và DB identity test trước khi seed. Harness hiện hardcode `127.0.0.1:15174`, DB tên `phase3_commerce_phase1`, port 55441, đường dẫn Edge Windows; cần tham số hóa có allowlist. Linux runner dùng Playwright Chromium cài có kiểm soát.
4. Seed synthetic data trước browser, tài khoản user/admin dùng BrowserContext độc lập, fixture cleanup trong finally; hiện script tạo dữ liệu trước try và giữ data sau chạy. Không dùng dữ liệu người thật.
5. Thêm reload/double-submit/network interruption/expiry/product inactive; mỗi ca assert DB order count, stock, movement, audit/payment count và owner isolation. Các race cần giữ PostgreSQL suite, không thay bằng browser timing ngẫu nhiên.
6. Thu exit code, JUnit, trace/screenshot khi fail và fingerprint source (kể cả dirty tree). Mask secret/token, hạn chế artifact PII; upload artifacts bằng CI, không phụ thuộc Git tracking XML/log. Luôn teardown server/container kể cả fail; retry hạ tầng có giới hạn, không che flaky test.
7. Mở rộng CI frontend để chạy Vitest; thêm job PostgreSQL commerce ngoài unit/mock. Chưa sửa workflow trong review này.

## 7. Tests cần bổ sung và điều kiện chốt

**P1 trước khi chốt source hiện tại:**

- Chạy lại suite commerce PostgreSQL và frontend trên fingerprint source mới, trong hạ tầng test đã cấp sẵn; thực hiện migration test qua nhiệm vụ được ủy quyền riêng, không thực hiện trong review này. Số testcase có thể tăng, không ép khớp 497/66/25.
- Browser reload sau success và sau request chưa rõ kết quả; cắt response sau server commit rồi tra key/retry, assert đúng một order/movement.
- Browser double-click/two-tab; preview rồi JWT hết hạn, refresh thành công/thất bại, bảo toàn key và snapshot khi quay lại.
- Product cha inactive sau preview và cạnh tranh admin tắt product với create; assert không có order/stock change khi bị từ chối. Không thay bằng test tắt SKU hoặc cấm add-to-cart.
- Chạy lại happy-path COD trên source mới, có và không có shipment theo contract hiện hành; không lấy PASS 12/12 thay thế.

**P2 có thể đưa vào kế hoạch Phase 2/harness:** browser repeated COD, responsive/accessibility matrix, artifact fingerprint/retention, frontend Vitest CI, test resource cleanup và timeout/retry CI. Việc này không tự cấp quyền triển khai Phase 2.

## 8. Ngoài phạm vi và quyết định cuối

Permission staff sâu, admin CRUD/analytics toàn diện thuộc Phase 2; reviews/wishlist/search/notification thuộc Phase 3; carrier/settlement và returns/provider refund thuộc Phase 4A/4B. Real Google OAuth/OTP và staging HTTPS cần nghiệm thu riêng; mock PASS không chứng minh provider thật. Lỗi lint F821 M2 được ghi trong Phase 0 là nợ nền tảng/CI cần owner xử lý, không tự sửa module M2 để chốt checkout. Build chunk warning là P2 hiệu năng, không chứng minh lỗi COD.

**Baseline lịch sử: chấp nhận các PASS được XML và script hỗ trợ. Working tree hiện tại: NO-GO cho chốt nghiệm thu cuối và chuyển Phase 2 cho đến khi hoàn tất các mục P1 ở phần 7.** Không ghi nhận lỗi checkout rõ ràng đủ cơ sở để sửa nghiệp vụ trong lượt này; chỉ tạo báo cáo và cập nhật active memory. Không tự chuyển phase.
