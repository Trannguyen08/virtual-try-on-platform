# Phase 1 — E-Commerce MVP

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
