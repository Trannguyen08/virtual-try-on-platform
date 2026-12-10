# Phase 1 — E-Commerce MVP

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
