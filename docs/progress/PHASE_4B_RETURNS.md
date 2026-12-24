# Phase 4B — Returns & Refunds

Ngày 13/12/2026. Branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e`; giữ nguyên working tree chưa commit từ Phase 0–4A. **Trạng thái: PARTIAL**. Chưa tích hợp thực thi hoàn tiền, quy trình đổi sản phẩm và CSKH/ticket; chưa nghiệm thu browser hay production.

## Audit ban đầu

- `backend/services/refunds.py` và `PaymentRefundRecord` chỉ tạo yêu cầu `pending_external`; không gọi provider, không xác nhận chuyển tiền. API quản trị cũ khóa order/payment, dùng idempotency key và tính tổng các khoản đã giữ chỗ trước khi tạo yêu cầu mới. `pending_external` không có nghĩa tiền đã hoàn.
- Order item đã có snapshot giá, số lượng và variant; Phase 4A có tracking shipment nhưng chưa có kiểm nhận hàng hoàn, refund theo dòng hay nhập lại kho sau giao. Role thực tế vẫn chỉ `user/admin`; chưa có role support riêng.

## Chính sách tạm thời được triển khai

- Chủ đơn chỉ tạo yêu cầu cho order `delivered`; số lượng theo từng dòng không vượt số đã mua trừ các yêu cầu chưa bị từ chối. Yêu cầu bị từ chối giải phóng số lượng cho yêu cầu sau. Chưa áp dụng hạn ngày, phân loại mặt hàng hoặc quy định pháp lý cụ thể: cần chủ kinh doanh duyệt chính sách trước khi dùng thật.
- Khách có thể nêu lý do, số lượng và mã vận chuyển hoàn; hiện yêu cầu là **trả hàng/hoàn tiền**, chưa có thực hiện đổi hàng hay cấp SKU thay thế.
- Support/admin duyệt hoặc từ chối với lý do. Nhân viên có `inventory.write` xác nhận đã nhận và chọn rõ nhập kho hoặc không. Nhập kho chỉ diễn ra một lần trong transaction với inventory movement/audit; hiện lựa chọn áp dụng cho toàn bộ items của một yêu cầu, chưa kiểm định tình trạng từng món. Không tự động xem cập nhật tracking carrier là xác nhận hàng đã nhận.
- Sau khi đã duyệt và nhận, `payments.write` tạo refund `pending_external`. Số tiền từng item là giá snapshot × số lượng × `(subtotal − discount) / subtotal`, làm tròn xuống từng dòng, tối thiểu 0; không hoàn phí giao hàng. Số tiền được khóa theo payment và không vượt tiền đã thu trừ mọi refund đang giữ chỗ, kể cả yêu cầu từ API cũ. Việc hoàn thực tế **chưa thực thi** và cần một quy trình finance/provider độc lập được kiểm chứng.
- Gửi lại cùng idempotency key và payload trả về cùng yêu cầu; trùng key với payload khác bị từ chối. Yêu cầu refund theo return được khóa, gắn duy nhất và thử lại trả cùng refund. UI giữ yêu cầu chưa rõ kết quả trong sessionStorage để gửi lại cùng key. Không có cơ chế tự động gọi lại provider hoặc xác nhận chuyển tiền vì chưa tích hợp provider.

## Thay đổi

- Migration `20261213_0017_returns.py` phụ thuộc 0016: `return_requests`, `return_items`, FK, unique và check constraints. Model ở `backend/db/models.py`. Upgrade chỉ chạy trong schema PostgreSQL test cô lập; không chạm DB thực. Downgrade chặn nếu đã có yêu cầu.
- `backend/services/returns.py`: owner, idempotency, khóa order/payment, kiểm tra số lượng cạnh tranh, transition, nhập kho, giới hạn refund và audit. `backend/api/returns.py` bảo vệ backend theo quyền; `backend/main.py` đăng ký router.
- `frontend/src/components/commerce/ReturnPanel.tsx`: form khách trong chi tiết đơn; form admin duyệt/từ chối, nhận hàng và tạo refund theo quyền. Hỗ trợ một dòng mỗi lần tạo từ UI, API hỗ trợ nhiều dòng.
- API refund cũ `POST /admin/payments/{payment_id}/refunds` vẫn tồn tại vì tương thích và có thể tạo `pending_external` độc lập return. Nó **không phải bằng chứng phê duyệt return hoặc hoàn tiền thực tế**; phải rà soát chính sách vận hành và phân quyền trước khi kết nối bất kỳ worker thực thi nào.

## API và quyền

| API | Quyền | Hành động |
| --- | --- | --- |
| `POST /api/v1/orders/{id}/returns` | Chủ đơn, `Idempotency-Key` | Gửi lý do và danh sách `order_item_id`, `quantity`. |
| `GET /api/v1/orders/{id}/returns` | Chủ đơn | Danh sách yêu cầu; đơn người khác trả 404. |
| `PATCH /api/v1/returns/{id}/tracking` | Chủ yêu cầu | Cập nhật carrier và tracking trước khi nhận/từ chối. |
| `GET /api/v1/admin/returns` / `GET /api/v1/admin/orders/{id}/returns` | `orders.read` | Xem danh sách. |
| `POST /api/v1/admin/returns/{id}/decision` | `orders.write` | Duyệt/từ chối và ghi lý do. |
| `POST /api/v1/admin/returns/{id}/receive` | `inventory.write` | Xác nhận nhận hàng, chọn `restock`. |
| `POST /api/v1/admin/returns/{id}/refund` | `payments.write` | Giữ chỗ tiền hoàn sau nhận hàng; tạo `pending_external`. |

## Test và evidence

| Kiểm tra | Kết quả |
| --- | --- |
| PostgreSQL test riêng: `python -m pytest tests/integration/test_returns.py tests/integration/test_refund_requests.py tests/integration/test_shipping.py tests/integration/test_orders.py -q` | PASS 26 tests: ownership, partial return, audit, restock một lần, quantity race, return/legacy refund race, retry, giới hạn tiền và regression. Fixture tạo schema test riêng, migrate Alembic rồi xóa schema test. |
| `npm run test:run -- src/components/commerce/ReturnPanel.test.tsx src/components/commerce/ShipmentPanel.test.tsx src/pages/admin/AdminPayments.test.tsx src/pages/commerce/CommercePage.test.tsx` | PASS 12 tests, gồm retry UI cùng key/payload và ẩn thao tác theo quyền. |
| `npm run build` | PASS TypeScript/Vite; cảnh báo chunk > 500 kB. |
| `git diff --check` | PASS; cảnh báo chuyển LF/CRLF ở file đã sửa. |
| Browser E2E, provider refund thực, migration downgrade khi có dữ liệu, full regression | NOT TESTED/BLOCKED. |

## Thiết kế CSKH/ticket đề xuất — chưa triển khai

Ticket có `id`, chủ sở hữu, order/return tùy chọn, chủ đề, trạng thái `open/pending_customer/pending_staff/resolved/closed`, người phụ trách và timestamps. Bảng message lưu tác giả, nội dung và mức hiển thị; tệp đính kèm dùng storage giới hạn loại/kích thước. API khách bắt buộc scope owner; support cần permission `tickets.read/write` tách bạch với `payments.write`; thao tác nhạy cảm có audit. Cần chính sách lưu trữ PII, chống spam, phân quyền nhân viên và migration/role riêng trước khi xây dựng. Không tái sử dụng reason hoặc note làm kênh chat.

## Remaining risks và rollback

1. Chưa có đổi hàng, tạo đơn thay thế, kiểm nhận từng item, ảnh bằng chứng, SLA/thời hạn, vận đơn hoàn tự động hoặc chính sách doanh nghiệp được phê duyệt.
2. Chưa có phê duyệt tài chính độc lập cho từng refund, trạng thái thực thi/completed, đối soát provider hay retry có idempotency phía provider. Không nối worker tự động vào `pending_external` hiện tại.
3. API admin cũ có thể giữ chỗ tiền độc lập return; các yêu cầu `pending_external` không tự giải phóng. Trường hợp hủy/điều chỉnh yêu cầu, thanh toán thất bại hoặc tiền đã chuyển nhưng response mất cần quy trình đối soát riêng.
4. Mỗi yêu cầu nhận toàn bộ, chưa nhập kho một phần theo từng item. Dòng hàng hết giá trị sau phân bổ giảm giá không tạo refund 0 đồng. Làm tròn xuống có thể để lại 1 vài VND.
5. Phase 3/4A còn dở; migration 0017 phụ thuộc cả 0015 và 0016 chưa commit. Trước rollout phải review toàn chuỗi, backup và thử trên DB cô lập. Rollback 0017 bị chặn khi có dữ liệu return; cần kế hoạch bảo toàn và đối chiếu dữ liệu, không chạy tùy tiện trên DB thực. Không commit/push/merge/deploy.
