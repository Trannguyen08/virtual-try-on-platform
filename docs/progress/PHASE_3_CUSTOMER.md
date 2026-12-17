# Phase 3 — Customer features: tiến độ

Ngày: 2026-12-13. Branch `feature/phase-1-ecommerce-core`, HEAD ban đầu `c42a06e`. Working tree đã có thay đổi từ các phase trước; không commit, push hoặc merge.

**Trạng thái: CHƯA HOÀN THÀNH.** Mới triển khai một phần voucher; reviews, wishlist đồng bộ, search server-side và thông báo đơn hàng vẫn cần làm. Không sử dụng báo cáo này để nghiệm thu toàn bộ Phase 3.

## Audit và tình trạng theo module

| Module | Trạng thái | Bằng chứng và việc còn thiếu |
| --- | --- | --- |
| Voucher | PARTIAL | `backend/services/vouchers.py`, `backend/services/orders.py`, `backend/api/vouchers.py`, `frontend/src/pages/commerce/CommercePage.tsx`; có checkout và API tạo/liệt kê voucher. Chưa có UI quản trị voucher, browser E2E, kiểm thử quyền API riêng và đầy đủ trường hợp cạnh tranh/migration. |
| Reviews | MISSING | Chưa triển khai schema/API/UI, chính sách verified purchase, kiểm duyệt hoặc tests. |
| Wishlist | PARTIAL | `frontend/src/services/favoriteStorage.ts` hiện lưu localStorage chung trình duyệt; chưa có DB theo user, đồng bộ thiết bị, API hoặc quy trình import có sự đồng ý. Các giá trị mặc định không nhất thiết là lựa chọn thật của user. |
| Search | PARTIAL | `backend/api/products.py` trả danh sách không phân trang server; `frontend/src/pages/catalog/CatalogPage.tsx` lọc và phân trang phía client. Chưa kiểm thử hiệu năng catalog lớn. |
| Notifications | MISSING | Chưa có thông báo sự kiện đơn hàng có lưu trữ, retry, deduplication và UI/API tương ứng. Toast hiện có không chứng minh đã đáp ứng yêu cầu. |

## Voucher đã triển khai

- Migration `20261213_0015_vouchers.py`: bảng voucher và redemption, snapshot khuyến mãi nullable trên order. Upgrade chỉ được chạy trong schema PostgreSQL test cô lập; chưa áp dụng trên DB thực. Downgrade từ chối khi tồn tại dữ liệu voucher hoặc snapshot nhằm tránh mất dữ liệu. Cần sao lưu và kế hoạch xử lý dữ liệu trước rollback thực tế.
- `POST /api/v1/admin/vouchers` và `GET /api/v1/admin/vouchers` dùng các permission `catalog.write`/`catalog.read`; tạo voucher ghi audit. Hiện chưa có giao diện tạo hoặc sửa/vô hiệu hóa voucher.
- `POST /api/v1/checkout/preview` và `POST /api/v1/orders` nhận `voucher_code` tùy chọn. Giá, hiệu lực, mức tối thiểu, mức giảm tối đa và giới hạn lượt do backend xác định; số tiền VND là số nguyên, phần trăm làm tròn xuống, giảm không vượt subtotal.
- Trong transaction tạo order, hàng voucher được khóa, lượt sử dụng và redemption được ghi cùng snapshot; unique constraint giới hạn một lần đổi trên mỗi user/voucher. Chính sách hiện tại: đơn hủy **không** trả lại lượt voucher; cần xác nhận chính sách kinh doanh trước khi đưa vào sử dụng.
- Retry cùng idempotency key giữ cùng mã và ghi chú; frontend xóa yêu cầu chờ khi nhận lỗi voucher xác định. Các đơn không có voucher giữ nguyên định dạng hash idempotency trước đây.

## Kiểm thử đã chạy

| Kiểm tra | Kết quả |
| --- | --- |
| PostgreSQL cô lập: `python -m pytest tests/integration/test_vouchers.py tests/integration/test_checkout_consistency.py tests/integration/test_orders.py -q` | PASS 28 tests; bao gồm hai khách tranh lượt voucher cuối và retry idempotency. |
| `python -m pytest tests/integration/test_order_hardening.py -q` | PASS 26 tests, bao gồm regression guard downgrade trên SQLite test. |
| `npm run test:run -- src/pages/commerce/CommercePage.test.tsx` | PASS 6 tests; bao gồm lưu voucher và ghi chú khi remount sau lỗi mạng. |
| `npm run build` trong `frontend` | PASS, bao gồm TypeScript; Vite cảnh báo chunk lớn hơn 500 kB. |
| `git diff --check` | PASS, có cảnh báo chuyển đổi LF/CRLF từ các file đã sửa. |
| Voucher browser E2E, quyền quản trị voucher, kiểm tra toàn bộ downgrade có dữ liệu và các module còn lại | NOT TESTED. |

PostgreSQL/Redis dùng container test riêng, không migrate database production. Kết quả test cũ không được tính là bằng chứng cho các thay đổi mới.

## Rủi ro và bước tiếp theo

1. Hoàn tất UI quản trị voucher, test quyền, migration và browser E2E; quyết định chính sách hoàn lượt khi hủy.
2. Thiết kế reviews theo sản phẩm và đơn đã giao, unique constraint và kiểm tra quyền sở hữu; bổ sung UI/API/tests.
3. Lưu wishlist theo user; import localStorage cần hành động xác nhận vì dữ liệu trình duyệt có thể thuộc nhiều người và có giá trị mặc định.
4. Chuyển catalog sang API tìm kiếm/phân trang server mà vẫn bảo toàn các luồng thử đồ; benchmark PostgreSQL với catalog đủ lớn.
5. Chọn kênh thông báo sẵn có; thiết kế event/outbox có idempotency, retry và bảo vệ dữ liệu, rồi kiểm thử end-to-end.

## Rollback

Chỉ hoàn tác các thay đổi thuộc Phase 3 sau khi rà soát diff và giữ nguyên thay đổi Phase 0–2. Trên DB test có thể downgrade khi không có dữ liệu voucher; nếu đã có dữ liệu, migration cố ý chặn downgrade và cần kế hoạch lưu giữ/di chuyển được chấp thuận. Không chạy rollback hay migration trên DB thực khi chưa có kế hoạch phù hợp.
