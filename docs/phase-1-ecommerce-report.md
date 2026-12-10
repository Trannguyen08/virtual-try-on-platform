# Phase 1 — E-Commerce MVP

Trạng thái: **PARTIALLY COMPLETED — checkpoint 1: nền tảng SKU và inventory backend**.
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
