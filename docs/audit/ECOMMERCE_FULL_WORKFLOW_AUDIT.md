# Audit toàn bộ workflow E-Commerce

**Ngày 14/12/2026 — source hiện tại, gồm file chưa commit.**

## 1. Executive summary

**Hệ thống chưa hoàn chỉnh để bán hàng thật.** Luồng COD cơ bản và COD có voucher chạy thành công trên browser với source hiện tại. Tracking, nhận hàng trả và yêu cầu refund có khả năng vận hành thủ công, nhưng chưa có exchange, refund execution/confirmation, carrier thực, thông báo đơn đầy đủ hay phân quyền nhân viên chuyên biệt.

Audit tái hiện lỗi liên luồng khiến order bị kẹt sau khi void shipment, và xác nhận rủi ro giữ chỗ refund trùng khi UI admin gửi lại cùng ý định bằng key mới. Bộ test hiện tại có failure; không thể coi kết quả cũ 497/66/25 là nghiệm thu working tree mới.

**Demo đồ án:** GO có điều kiện cho kịch bản COD/voucher đã kiểm chứng; NO-GO nếu giới thiệu toàn bộ mua→giao→đổi/trả→hoàn tiền như một quy trình hoàn chỉnh. **Production: NO-GO.**

## 2. Source fingerprint và môi trường

- Branch `feature/phase-1-ecommerce-core`; HEAD `c42a06e653334aea1f4915c3e21d966f0ba0ad64`.
- Working tree: 22 tracked files modified, cùng các file chưa track Phase 2–4B. Diff tracked ban đầu 442 additions/135 deletions; không bao gồm nội dung file untracked.
- Fingerprint SHA-256 **`2328a8921151e7eb5c732226520e22637549b6b41562a1e9501818a79a86e6c5`**: SHA-256 của manifest JSON chuẩn hóa các path/hash, 354 file code/tests/dependency config trong backend, frontend/src, shared, tests và các file cấu hình được liệt kê. Có cả source untracked không bị ignore; không bao gồm `.env`, binary assets, weights, docs hoặc mọi file ignored. Đây là fingerprint tập source đã định nghĩa, không phải toàn bộ ổ đĩa.
- [Source manifest](../../report/full-workflow-audit-20261214/source-manifest.json), [git status](../../report/full-workflow-audit-20261214/git-status.txt), [diff stat](../../report/full-workflow-audit-20261214/git-diff-stat.txt). Kiểm tra lại hash sau chạy: không file nào trong manifest thay đổi.
- PostgreSQL **16.15**, container test `vfit-phase0-baseline-pg`, localhost:55441; DB mới `phase3_full_audit_20261214`. Suite PostgreSQL dùng schema test UUID, teardown chỉ xóa schema đó. Browser dùng schema public của DB mới này, migration head **0017**; startup seed 21 sản phẩm test/catalog. Không kết nối database production.
- Redis test `vfit-phase0-baseline-redis`, localhost:6389. Backend browser localhost:18000, frontend localhost:15174; cấu hình API/CORS test cố định. Assets, SQLite Garment3D và output dùng thư mục tạm; Garment3D mock, không gọi carrier/payment/SMTP/Google thật.
- Docker ban đầu chưa chạy; mở ứng dụng Docker tại đường dẫn cài đặt thực tế rồi chỉ start hai container test. Lệnh thử đường dẫn cài đặt mặc định đầu tiên thất bại; không ảnh hưởng kết quả test.
- Garment3D ưu tiên `.env` trong source, nên audit runner tạm ngoài repository chuyển `ROOT_ENV_FILE` về file không tồn tại và dùng paths/provider test. Không sửa cấu hình/source dự án. Credentials synthetic chỉ dùng cục bộ, không ghi trong báo cáo.

## 3. Kiến trúc commerce

React 18/TypeScript/Vite gọi FastAPI; SQLAlchemy/Alembic quản lý PostgreSQL. `shopping.lock_user` tuần tự hóa cart/checkout; order creation khóa variant/product, tính tiền VND nguyên, kiểm snapshot trước/sau khóa, tạo order/items/payment/history/movement và xóa cart trong một transaction. Redis phục vụ OAuth/cache; không phải nguồn sự thật cho tồn kho.

Shipment và return có state riêng. Chuyển trạng thái nghiệp vụ khóa order trước để phối hợp với payment/shipment/return. Refund chỉ tạo reservation `pending_external`, không đổi payment thành refunded và không chuyển tiền. Có worker payment deadline, nhưng checkout hiện tạo COD; không có worker carrier/refund execution thật.

## 4. Module, API, UI, dữ liệu và test

Prefix commerce bên dưới là `/api/v1`; auth là `/api/auth`. Inventory đầy đủ 107 route decorators trong `backend/api` được lưu ở [api-inventory.json](../../report/full-workflow-audit-20261214/api-inventory.json), kèm file, dòng, function và dependency; path trong inventory chưa tự ghép router/main prefix.

| Module | Backend/schema/API chính | Frontend | Test và completeness |
| --- | --- | --- | --- |
| Auth/authorization | `api/auth.py`, `dependencies.py`, `services/auth_service.py`, `core/security.py`, `core/permissions.py`; users, OTP, refresh/revocation/audit; login/register/verify-otp/refresh/logout/google/*/permissions. | AuthContext, authService, auth pages; privateClient gửi bearer. | Auth suites có trong regression; password browser PASS. Real Google/SMTP mới NOT TESTED. Chỉ user/admin thực tế. |
| Products/SKU | `api/products.py`, `commerce.py`, `admin_dashboard.py`; products/product_variants; GET products/detail/variants, admin product CRUD/status/upload và variant CRUD. | CatalogPage, ProductDetailModal, AdminProducts. | SKU selection browser PASS; fallback/custom/AI products chưa chắc mua được. Search/filter client, thiếu server pagination. |
| Inventory | `services/orders.py`, `shopping.py`, `api/commerce.py`; product_variants, inventory_movements; admin variants/{id}/inventory, inventory-history. | AdminInventory, product availability. | Trừ/hoàn kho và race test có PASS. Không phải stock reservation có TTL: trừ ngay khi tạo order. |
| Cart/address | `api/shopping.py`, `services/shopping.py`; carts/cart_items/user_addresses. CRUD cart/items/addresses/default. | CommercePage, shoppingApi. | Owner checks, snapshot/cart mutation tests PASS trong suite PG. |
| Voucher | `api/vouchers.py`, `services/vouchers.py`; vouchers/redemptions, order promotion snapshot; admin vouchers GET/POST. | Input voucher trong checkout; chưa có admin voucher UI. | Fixed/percent/TTL/minimum/cap/count, locked consume; browser voucher PASS. Mỗi user một lần, hủy không trả lượt. |
| Checkout/order/COD | `api/orders.py`, `services/orders.py`; orders/items/history/payments/events. preview, orders, by-idempotency-key, cancel, admin status/confirm-cod. | CommercePage, AdminPayments. | Browser COD PASS; snapshot/idempotency/locks và nhiều race PG PASS. Full suite vẫn có failures ở payment test setup/downgrade. |
| Payment/reconciliation | `services/payments.py`, `payment_deadlines.py`, `vnpay_provider.py`; payments/events/refunds, carrier_cod_reconciliations. order payments, payment detail, admin reconciliation/events/refunds. | paymentsApi/AdminPayments, ShipmentPanel manual reconciliation. | COD manual collection hoạt động; carrier đối soát chỉ ghi nhận operator. VNPay adapter chưa nối checkout/IPN production; không có thanh toán online E2E thật. |
| Shipping | `api/shipping.py`, `services/shipping.py`; shipments/events; order shipment GET/admin POST, shipment events POST. | ShipmentPanel khách/admin. | Manual carrier/tracking/fee, retry delivery/return/void. Không có adapter/webhook/signature thực. Có lỗi order/shipment chéo đã tái hiện. |
| Returns/exchange | `api/returns.py`, `services/returns.py`; return_requests/items; order returns GET/POST, return tracking PATCH, admin decision/receive/refund. | ReturnPanel khách/admin trong chi tiết order. | Partial/full/reject API test mới PASS; số lượng khóa theo order. Không exchange, reverse carrier integration, hạn ngày, kiểm định per-item hoặc hủy yêu cầu khách. |
| Refund | `services/refunds.py`, `returns.py`, payment_refunds; old admin payment refunds và refund theo return. | AdminPayments direct form, ReturnPanel. | Giới hạn tổng reservation, idempotency cùng key; không có approval tài chính riêng/execution/completed/failed/provider confirmation. Direct form retry tạo key mới. |
| Notifications/CSKH | Toast frontend, auth EmailService; chưa có order event outbox/ticket schema/API. | ToastContainer; chưa có inbox đơn hàng. | MISSING order notification retry/dedupe, ticket chỉ ở thiết kế. |
| Admin/dashboard/RBAC/audit | `api/admin_dashboard.py`, `core/permissions.py`, `services/admin_guard.py`; auth_audit_logs, SQL analytics. | AdminPage/AdminProducts/Inventory/Payments/Jobs. | Guard backend, last-admin protection/race, UI permission. Staff roles chỉ đề xuất; admin hiện có mọi permission. |
| AI/3D→SKU | `ProductRecord.asset_3d_id`, products/variants APIs; body/garment/fit/ai/shared và Garment3D riêng. | useGarmentProducts trộn DB với custom/accessory/fallback; ProductDetailModal chỉ add khi variant available. | Không có bảo đảm mọi tài sản 3D là hàng bán. UI thử đồ/mock không chứng minh SKU/tồn/giá hoặc inference thật. Audit không chạy model/AI thật. |

## 5. Vòng đời đơn và state matrix

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> confirmed: admin
  confirmed --> packing: admin
  packing --> shipping: admin
  shipping --> delivered: admin / shipment guard
  pending --> cancelled: owner hoặc admin
  confirmed --> cancelled: admin / guards
  packing --> cancelled: admin / guards
  shipping --> cancelled: admin / shipment returned / guards
```

| Order hiện tại | Customer hủy | Admin hủy | Điều kiện/kho/tiền |
| --- | --- | --- | --- |
| pending | Có | Có | Chưa paid, không shipment active; COD cancel payment, restore từng item một lần. |
| confirmed | Không | Có | Shipment không có, voided hoặc returned; chưa paid; hoàn kho trong transaction. |
| packing | Không | Có | Như confirmed. |
| shipping | Không | Chỉ có shipment returned | Không có/active/voided shipment đều không đủ; paid bị chặn. |
| delivered | Không | Không | Qua return workflow; không dùng cancel để refund. |
| cancelled | Không | Không | Terminal, gọi lại 409, không movement mới. |

Online cancellation chỉ được cho phép khi các attempt đã failed có bằng chứng provider; attempt chưa rõ bị chặn để đối soát. Đây là code contract, không chứng minh online production được tích hợp.

Shipment: `created→in_transit|voided`; `in_transit→delivery_failed|delivered|returning`; `delivery_failed→in_transit|returning`; `delivered→returning`; `returning→returned`. Void bị cấm khi order đã shipping; cancelled order cấm shipment transition. Một order chỉ một shipment, không tạo thay thế sau void/returned.

Return: `requested→approved|rejected`; `approved→received`; `received→refund_requested` qua finance endpoint. Không có exchange, cancelled return, financial-approved hoặc completed refund state. Receipt repeat 409; refund endpoint repeat trả cùng refund.

## 6. Diagram mua → giao → return → refund

```mermaid
flowchart TD
  A[Login / SKU / cart / address] --> B[Backend preview + voucher + snapshot]
  B --> C[Create order + trừ kho + COD unpaid]
  C --> D[Admin confirm / packing]
  D --> E[Manual shipment / tracking]
  E --> F[Shipment delivered rồi order delivered]
  F --> G[Admin xác nhận COD paid]
  G --> H[Đối soát carrier thủ công]
  F --> I[Customer return items]
  I --> J{Support duyệt?}
  J -->|Không| K[Rejected / không kho và tiền]
  J -->|Có| L[Approved / tracking hoàn thủ công]
  L --> M[Kho xác nhận nhận / restock tùy chọn]
  M --> N{Đã thu và còn hạn mức?}
  N -->|Có| O[Refund pending_external]
  O --> P[Execution / provider confirmation còn thiếu]
```

Đơn không có shipment vẫn có thể được admin chuyển delivered để tương thích cũ. Shipment delivered không tự đổi order; giao thất bại không tự hủy order. Return sau giao không tự đổi order/payment. Các state phải được hiểu riêng, không dùng một nhãn delivered/paid để suy toàn bộ workflow đã hoàn tất.

## 7. Feature completeness

| Flow | Code | Kiểm chứng mới | Kết luận |
| --- | --- | --- | --- |
| Mua COD cơ bản | Có | Browser + API | Dùng được cho demo có kiểm soát. |
| Voucher checkout | Có | Browser + PG | Dùng được, quản trị/policy còn thiếu. |
| Hủy trước giao | Có guards | PG tests | Có, không phải mọi trạng thái đều hủy. |
| Giao hàng | Manual | API shipment tests | PARTIAL, lỗi liên trạng thái và thiếu carrier thật. |
| Trả hàng | Có basic/full/partial | API synthetic mới | PARTIAL, chưa browser E2E toàn luồng. |
| Đổi hàng | Không | Không có workflow | MISSING. |
| Refund request | Có | API | Có reservation; chưa hoàn tiền. |
| Refund execution | Không | Không có provider | MISSING/BLOCKED. |
| Online payment | Core/adapter rời | Test synthetic, một phần FAIL | PARTIAL, không được giới thiệu là thanh toán online thật. |
| Notifications/ticket | Chưa | Không có flow | MISSING. |

## 8. Kết quả kiểm thử thực tế và evidence

Evidence mới: [report/full-workflow-audit-20261214](../../report/full-workflow-audit-20261214/). Không ghi đè evidence Phase 1 cũ.

| Bộ chạy | Kết quả mới | Giới hạn |
| --- | --- | --- |
| Full pytest qua runner cấu hình cô lập | **533 ca: 525 PASS, 2 FAIL, 6 SKIP** | regression.xml/log; 6 ca cần PG skip vì lượt full không đặt ORDERS_TEST_DATABASE_URL. Không được gọi là toàn bộ PASS. |
| Kiểm tra lại JWT configuration với Redis state store | **4 PASS** | config-recheck.xml/log; failure production memory-store ở lượt full do audit runner đặt memory. Đã phân loại là lỗi cấu hình harness, không là bug JWT. Không xóa failure gốc. |
| PostgreSQL integration commerce/payment/voucher/shipping/returns/admin races | **81 ca: 78 PASS, 3 FAIL, 0 SKIP** | postgres.xml/log. Tạo schema test theo module, migrations chỉ ở test. Failures sau test downgrade làm thiếu promotion_snapshot; xem phần 10. |
| Toàn bộ frontend Vitest | **34 PASS**, 0 fail/skip | frontend.xml/log. Component/API mocks, không phải 34 browser journeys. |
| Frontend TypeScript/Vite build | **PASS** | build.log; còn chunk >500 kB. |
| Browser desktop Edge COD | **PASS** | browser-e2e.md, browser-run.log. Catalog→size/color/SKU→cart→address→preview→order→history→admin transitions→COD paid, DB stock 3→2/một movement. |
| Browser desktop Edge COD + fixed voucher | **PASS** | browser-voucher.md/log. Thêm voucher synthetic 10.000 VND, kiểm tra snapshot/discount trong DB, tiếp tục admin COD. |
| Return full/partial/reject qua API PostgreSQL | **PASS đúng phạm vi request/receipt/refund reservation** | return-scenarios.json: từng bước HTTP/state/kho/refund/audit count. Không có tiền thật được chuyển. |
| Hai ca tái hiện lỗi | **REPRODUCED** | reproductions.json/log. Đây là bằng chứng lỗi, không phải feature PASS. |

Browser chạy từ bản sao harness ngoài repository, chỉ thay DB allowlist/output path và thêm voucher seed/input/assertion cho ca B. Lượt voucher đầu assertion thất bại vì bản sao chưa chèn được thao tác nhập voucher; error handler cũ còn gặp IndexError với exception rỗng. Sửa **harness tạm** rồi chạy lại PASS, giữ browser-voucher-attempt1.log. Không coi đó là lỗi voucher ứng dụng.

Lệnh chính: `pytest` toàn suite và `pytest tests/integration/test_orders.py tests/integration/test_order_hardening.py tests/integration/test_checkout_consistency.py tests/integration/test_payment_attempts.py tests/integration/test_payment_deadlines.py tests/integration/test_refund_requests.py tests/integration/test_vouchers.py tests/integration/test_shipping.py tests/integration/test_returns.py tests/integration/test_admin_rbac_concurrency.py`, đều xuất JUnit/log riêng. Frontend `npm run test:run -- --reporter=junit --outputFile=<evidence>/frontend.xml`, `npm run build`. Runner test đặt DB/path/provider synthetic trước import, không dùng URL/secret production.

## 9. Ma trận kịch bản A–O

**PASS API không đồng nghĩa PASS browser E2E.** Khi trường dưới đây không được assert riêng, đánh dấu chưa kiểm tra, không tự điền số liệu suy đoán.

| Ca | Bước và mức chạy mới | HTTP/state/kho/tiền/audit được kiểm chứng | Kết luận |
| --- | --- | --- | --- |
| A COD | Browser catalog→SKU→cart/address→preview→create→history→admin | pending/unpaid→delivered/paid; stock 3→2; một movement -1; harness không lưu mọi HTTP response. | PASS browser happy-path. |
| B Voucher | Browser như A, nhập mã fixed; PG voucher unit/integration cũng chạy | DB discount=10.000, promotion snapshot đúng, order paid cuối; expiry/minimum/fixed/last-use race được test API. | PASS browser fixed voucher; các loại/rules khác API. |
| C Hết hàng | ORDER-04/07 thay tồn sau preview, submit | 409, cart giữ lại; không order/movement, stock không bị trừ thêm. | PASS API; browser NOT TESTED. |
| D Hai khách SKU cuối | ORDER-05 PostgreSQL concurrency | một 201/một 409, stock về 0, chỉ một movement. | PASS API; hai browser NOT TESTED. |
| E Hủy trước giao | ORDER-02, HARD-03/09, COD cancel | 200 lần đầu, 409 lần sau; restore một lần, COD cancelled/unpaid theo contract, rollback audit failure. | PASS API, browser NOT TESTED. |
| F Shipment→delivered | test_shipping TC-SHIP-01 | create201; sai transition409; event200, order delivered guard409 trước khi shipment delivered; paid chỉ sau confirm COD; carrier recon200/cùng ref idempotent. | PASS API; manual shipment browser NOT TESTED. |
| G Trả một phần | Audit API quantity1/2, requested→approved→received restock→refund | 201/200/200/200; stock4→2→3, movements[-2,+1], refund199.000 pending_external, order delivered/payment paid; 9 audit rows trong scenario. | PASS API request/receipt; chưa refund execution/browser. |
| H Trả toàn bộ | Audit API quantity2/2, quy trình như G | stock4→2→4, movements[-2,+2], refund398.000 pending_external; không hoàn shipping fee; 9 audit rows. | PASS API, browser NOT TESTED. |
| I Reject return | Audit API requested→rejected có lý do | 201/200; stock4→2 giữ2, movement[-2], không refund, 7 audit rows gồm lịch sử mua/thu; repeat receipt bị test từ chối. | PASS API, browser NOT TESTED. |
| J Refund chưa chuyển | G/H và refund tests | pending_external, payment vẫn paid; limit chia sẻ với old refund, same-return retry không tạo lần hai. | PASS trạng thái yêu cầu; execution BLOCKED/missing. |
| K Giao fail→return | TC-SHIP-02: in_transit→delivery_failed→returning→returned→cancel | event200, cancel trước return409/sau return200. Kiểm kho chi tiết case này chưa được lưu trong artifact scenario mới. | PASS API state guard; browser/kho E2E riêng NOT TESTED. |
| L Retry/double/concurrency | ORDER-06, HARD-05/06/08, vouchers last use, returns quantity/refund races, UI remount mocks | cùng key một order, khác key cùng cart một201/một409; giới hạn return/refund; UI pending key preserved. | PASS các testcase trong XML; browser reload/drop-response/double-click NOT TESTED. |
| M Truy cập tài nguyên người khác | ORDER-03, RETURN-01, SHIP-01 | foreign order/return tracking/shipment404, user admin ops403. | PASS API. |
| N Admin thiếu quyền refund | Guard payments.write và UI prop tests; user gọi admin403 | DB chỉ admin có mọi permission, không có staff/admin hạn quyền thực tế để chạy kịch bản đúng nghĩa. | PARTIAL; admin hạn quyền runtime NOT TESTED, không thay bằng user403. |
| O Exchange | Không schema/API/UI workflow riêng | Không có execution hoặc replacement order/SKU. | BLOCKED — MISSING, không PASS. |

## 10. Confirmed bugs và vấn đề kiểm thử

### BUG-01 — Order kẹt sau void shipment (P1, API reproduced)

Tạo COD, admin confirmed200, tạo shipment201, void200, packing200, shipping200. Sau đó cancel409 `SHIPMENT_NOT_RETURNED`, delivered409 `SHIPMENT_NOT_DELIVERED`; shipment voided terminal, unique order shipment chặn tạo thay thế. DB cuối order shipping, stock2 từ3, một movement -1. Không có đường nghiệp vụ hợp lệ thoát trạng thái này qua API hiện có.

Nguồn: `backend/services/orders.py::transition_in_transaction` cho target shipping mà không kiểm shipment voided; `services/shipping.py::TRANSITIONS/create_shipment` và unique `ShipmentRecord.order_id`. Evidence `reproductions.json` phần đầu. Chưa sửa theo quy tắc audit.

### BUG-02 — UI refund cũ đổi key khi thử lại (P1, source + API reproduced)

`AdminPayments.tsx::handleCreateRefund` dùng `Date.now()` tạo Idempotency-Key mới mỗi lần gửi. Nếu request đã commit nhưng response bị mất, operator gửi lại cùng amount/reason sẽ dùng key mới. API test cho cùng ý định amount1.000 hai key: 201/201, hai records pending_external, giữ chỗ2.000. Không chứng minh đã double-transfer vì chưa có execution. API làm đúng contract per-key, lỗi orchestration retry ở UI; vẫn có total-collected cap.

### TEST-01 — Legacy adoption fixture lỗi thời (P1 nghiệm thu/migration assurance)

`tests/security/test_phase0_migrations.py::test_migration_clean_and_adopt_tc_p0_08[True]` dùng metadata hiện tại với exclusion list cũ để dựng “legacy”, vô tình tạo vouchers rồi stamp0002. Migration0015 tạo vouchers lần nữa: `sqlite3.OperationalError: table vouchers already exists`. Reproduced trong full regression. Đây là fixture/migration-compatibility failure với schema giả lập; **không kết luận DB production thực có lỗi đó**, cũng không bỏ qua failure hoặc tự stamp DB để che.

### TEST-02 — Downgrade guard test làm bẩn schema module (P1 test isolation)

`test_attempt_downgrade_guard_tc_p41_08` chạy downgrade0010 trong `engine.begin()` và bắt RuntimeError bên trong transaction. Các migration mới 0015–0017 được downgrade trước khi guard cũ chặn; transaction ngoài có thể commit DDL đã chạy. Các ca P42 sau dùng chung schema module rồi SELECT model mới thiếu `orders.promotion_snapshot`: 3 FAIL `UndefinedColumn`. Bằng chứng postgres.xml/log và thứ tự source test. Clean upgrade head trên DB browser thành công, nên không đánh đồng với lỗi checkout trên schema đúng head. Downgrade không phải một thao tác an toàn tự động khi nhiều revision có guard; cần kiểm tra rollback transaction toàn chuỗi.

## 11. Missing/partial flows và soát logic chéo

- Payment paid/order delivered sau return là trạng thái lịch sử thu/giao; shipment returned hoặc return received là chiều khác. Dashboard `paid_revenue` hiện là tổng order paid, pending refunds hiển thị riêng. **Chưa có completed refund để trừ net revenue**; không có bằng chứng “refund completed nhưng analytics vẫn cộng” vì completed chưa được hỗ trợ. Nếu thêm execution phải bổ sung ledger/net metrics.
- Shipping fee order là snapshot thu khách; fee shipment là chi phí manual riêng, không tự thay tổng đơn. Chưa đối soát carrier net phí, nhiều đợt hoặc sai lệch.
- Return receipt restock=false giữ hàng ngoài tồn bán, không có quarantine/condition table hoặc thao tác nhập kho sau đó. restock=true áp dụng tất cả item, không kiểm định từng món hỏng. Không được coi mọi hàng returned là bán lại được.
- Return rejection không nhập kho/refund; return quantity mọi trạng thái trừ rejected tiếp tục giữ quota. Chưa có expiry/cancel return và có thể giữ quota lâu dài.
- Refund request/return approval có nhưng **financial approval và execution chưa tách thành workflow hoàn chỉnh**. Old API có thể tạo request không cần return/approval. Không nối worker tự trả tiền vào mọi pending_external.
- COD chưa thu không được refund theo return; old API nhận paid/succeeded/late_success_exception có guard provider ID. Late-success là tình huống payment đặc thù, chưa có nghiệp vụ vận hành thực được nghiệm thu.
- Voucher dùng một lần/user, giữ lượt cả khi order hủy; đây là policy hiện tại chưa được doanh nghiệp phê duyệt, không khẳng định là bug phải trả lượt.
- Cancelled order chặn shipment event, khóa order trước giúp tuần tự hóa; tuy nhiên các state shipping/voided/returned chưa đồng bộ đầy đủ như BUG-01. Shipment delivered trước order còn confirmed cũng được service chấp nhận; cần quy tắc business rõ ràng thay vì suy tự động đồng bộ.
- Payment event keys và race có test, nhưng 3 ca P42 mới FAIL do schema contamination, không tái nghiệm thu bằng log cũ. Hai worker carrier/refund cùng xử lý chưa test vì chưa có implementation. Deadline worker có tests tổng hợp, không chứng minh worker production hoạt động liên tục.
- AI/custom/accessory có thể hiện ở catalog nhưng không có SKU bán được; add-to-cart yêu cầu variant available. Cần UI phân biệt hàng thử đồ với hàng mua, không coi mọi mô hình có giá hiển thị là mặt hàng có thể checkout.

## 12. Rủi ro chưa xác minh

Browser E2E shipping/return/refund, browser expiry/network loss/multi-tab, HTTPS staging/CORS/cookies thực, real Google/OTP/SMTP, carrier webhook signature/replay, provider refund confirmation, tải catalog lớn, deadlock toàn workflow, backup/restore và migration rollback trên bản sao dữ liệu thực đều chưa nghiệm thu. Không có credentials production được dùng trong lượt này.

## 13. P0/P1/P2

- **P0 đã xác nhận:** chưa phát hiện ca tái hiện vượt quyền hoặc chuyển tiền thật sai. Điều này không chứng nhận an toàn production.
- **P1:** BUG-01 trạng thái đơn kẹt; BUG-02 refund retry intent; TEST-01/02 chưa có migration/test assurance xanh; thiếu financial approval/execution/reconciliation; thiếu E2E chuỗi shipping→return→refund; chính sách nhận/kiểm hàng chưa đủ để vận hành thật.
- **P2:** UI voucher admin, DB wishlist, notifications/ticket/reviews/search pagination, staff permission separation, artifact/CI browser, phân biệt catalog try-on/sellable, hiệu suất và responsive/accessibility.

## 14. Thứ tự sửa đề xuất

1. Chốt invariant order/shipment: xử lý void/returned và replacement shipment; thêm test đường kẹt đã tái hiện, rồi sửa workflow ở nhiệm vụ được giao riêng.
2. Giữ một refund intent/key qua timeout/remount ở form admin cũ; tra lại theo key trước retry. Tách các action request/approve/execute, chưa đưa provider vào khi approval còn thiếu.
3. Sửa fixtures legacy/downgrade isolation; rollback transaction toàn chuỗi; chạy lại regression/PG, gắn fingerprint và lưu artifacts mới. Không sửa test chỉ để bỏ assertion hoặc giữ nguyên schema sai.
4. Chốt return window, tình trạng từng item, phí/rule làm tròn, restock/quarantine, chính sách voucher và quyền support/kho/finance; bổ sung ledger và net revenue khi refund execution có thật.
5. Browser E2E shipping/return toàn phần/một phần/reject/refund pending cùng các ca lỗi, owner/permission và retry; CI cô lập PostgreSQL/Redis/storage, provider mocks có nhãn rõ.
6. Sau đó mới tích hợp sandbox carrier/payment/refund, xác minh signature/idempotency/reconciliation, HTTPS staging và quy trình vận hành/backup. Production rollout cần nghiệm thu riêng.

## 15. Kết luận riêng theo quy trình

| Câu hỏi | Kết luận |
| --- | --- |
| Mua hàng ổn chưa? | **COD demo cơ bản/voucher: đã chạy browser PASS.** Chưa đủ bảo đảm toàn bộ bán hàng thật; online chưa hoàn chỉnh và test suites chưa xanh. |
| Hủy đơn ổn chưa? | Có permission/guards/restore một lần ở các ca test; **chưa ổn toàn bộ state** do BUG-01. |
| Giao hàng ổn chưa? | Theo dõi thủ công được ở API; chưa có carrier thật và invariants đầy đủ. |
| Trả/đổi ổn chưa? | Return request/receive/full/partial/reject được API kiểm chứng; điều kiện/inspection/browser còn thiếu. Exchange chưa có. |
| Hoàn tiền ổn chưa? | **Chưa**: mới reservation pending_external, không phải tiền đã hoàn; còn retry-intent bug và thiếu execution/approval/reconciliation. |
| Còn thiếu gì để demo? | Chọn rõ kịch bản COD/voucher có bằng chứng; xử lý bug trạng thái nếu demo shipping; chạy browser return mới, phân biệt manual/mock/pending, chuẩn bị schema/test data và không trình bày chuyển tiền thật. |
| Còn thiếu gì để bán thật? | Sửa P1, tests xanh trên source fingerprint, chính sách nghiệp vụ, staff separation, notifications/CSKH, provider thật/sandbox E2E, refund ledger/reconciliation, staging/security/backup và vận hành. |

**GO demo COD có giới hạn; NO-GO demo tuyên bố workflow hoàn chỉnh; NO-GO production.** Chỉ tạo báo cáo/evidence và cập nhật memory trong lượt này, không sửa source, không tự chuyển phase, commit, push, merge hoặc deploy.
