# Phase 5A — Return Management

Ngày 14/12/2026. Branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e`. Các thay đổi Phase 0–4B chưa commit được giữ trong working tree. Trạng thái **PARTIAL — chưa nghiệm thu browser và chính sách kinh doanh thực tế**.

## Audit và business rules

Trước thay đổi: request `requested → approved/rejected → received → refund_requested`; nhận hàng chỉ có cờ `restock` cho toàn bộ item, chưa phân loại, chưa có hạn hoặc hủy. Owner kiểm qua `order_user`; quyết định `orders.write`, nhận hàng `inventory.write`, refund `payments.write`; role thực chỉ user/admin. `pending_external` chỉ là yêu cầu hoàn tiền.

- Chỉ chủ đơn đã `delivered` có lịch sử delivered hợp lệ được tạo return; thời hạn mặc định **30 ngày**, cấu hình `RETURN_WINDOW_DAYS` 1–3650, tính từ mốc delivered trong lịch sử, hết hạn tại thời điểm deadline. Mốc thiếu hoặc ở tương lai bị từ chối; không dùng `updated_at` vì các thao tác thanh toán thay đổi nó. Policy snapshot được lưu lúc tạo. Retry cùng key/payload nhận lại yêu cầu kể cả chính sách đổi sau đó.
- Trả một phần/toàn bộ; khóa order, tổng số đã yêu cầu đang hoạt động không vượt số đã mua. Customer có thể hủy `requested` với lý do; retry hủy trả cùng trạng thái; hủy/reject giải phóng quota. Quyết định và hủy cạnh tranh được tuần tự hóa.
- Voucher giữ snapshot và lượt dùng gốc; số tiền item dự kiến phân bổ giảm giá như Phase 4B, không hoàn phí giao. Khi kiểm định, phần `rejected` không đủ điều kiện yêu cầu hoàn tiền; `damaged` vẫn đủ điều kiện tài chính nhưng không vào tồn bán. Số tiền hợp lệ lấy tỷ lệ integer VND, làm tròn xuống; đây là chính sách kỹ thuật tạm thời cần chủ kinh doanh phê duyệt.
- Warehouse xác nhận đã nhận, rồi kiểm định **từng item**: `sellable`, `damaged`, `rejected` phải là số nguyên không âm và tổng bằng quantity. Chỉ sellable tăng tồn, ghi movement/audit trong cùng transaction; lưu người, thời gian, ghi chú. Kiểm định bất biến; retry cùng kết quả thành công mà không ghi thêm stock/audit, kết quả khác bị từ chối. Mọi item phải được kiểm định trước khi yêu cầu refund. Hàng hỏng không tự nhập kho.
- `received` không có nghĩa đã hoàn tiền. Refund vẫn chỉ `pending_external`, giới hạn số tiền đã thu và không gọi provider.

## Models, migration và API

Migration `20261214_0018_return_inspection.py` thêm policy snapshot, trạng thái `cancelled/inspected`, các số lượng kiểm định và actor/time/note/source. Historic `restocked=true` được đánh dấu `legacy_restock` theo số lượng đã nhập trước đây, **không tạo lại movement hoặc bịa actor/time**. Các item lịch sử `restocked=false` chưa biết tình trạng vẫn cần kiểm định; refund đã tạo trước đó giữ nguyên. Downgrade chủ động chặn khi có dữ liệu Phase 5A. Chỉ chạy migration trên DB test cô lập, chưa áp dụng DB thực.

API thêm `GET /api/v1/orders/{id}/return-policy` (owner), `POST /api/v1/returns/{id}/cancel` (owner) và `POST /api/v1/admin/returns/{id}/items/{item_id}/inspection` (`inventory.write`). API nhận cũ `POST .../receive` vẫn nhận `{restock:false}` hoặc `{}`, nhưng **`restock:true` trả 409** vì không thể xác nhận tình trạng từng item an toàn. Tạo refund nay yêu cầu status `inspected`; có thay đổi contract cho consumer cũ. UI khách hiển thị policy/hủy; UI admin duyệt, nhận, phân loại từng item và trạng thái đủ điều kiện refund. Không thêm role mới.

## Kiểm thử và evidence

Evidence `report/phase5a-return-management/`: DB PostgreSQL test `phase3_phase5a_returns_20261214`, schema test UUID; Garment3D mock và storage tạm, không có provider thực. Test migration legacy dùng SQLite tạm riêng để tránh guard dữ liệu của các ca trước trên schema module chung.

| Kiểm tra | Kết quả |
| --- | --- |
| Return cũ + Phase 5A + migration checks trên môi trường test | **20 PASS**, `final.xml`/`final.log`, gồm full/partial, hạn, quantity, cancel/reject, sellable/damaged/rejected, retry/concurrency, COD/payment invariants, ownership, audit rollback, voucher và migration dữ liệu cũ. |
| Frontend Vitest | **41 PASS**, `frontend-final.xml`. |
| Frontend build/TypeScript | **PASS**, `build-final.log`; Vite còn cảnh báo chunk lớn. |
| PostgreSQL commerce/COD regression | **68 PASS**, `commerce.xml`/`commerce.log`, gồm orders, snapshot, voucher, shipping và refund requests. |
| Browser E2E Phase 5A, provider refund, staging/production migration | NOT TESTED. |

Lượt đầu `targeted-final.log` có 19 PASS/1 FAIL: test legacy cố downgrade schema test dùng chung còn chứa dữ liệu Phase 5A của test trước, guard hoạt động đúng. Sau khi chuyển scenario sang SQLite test riêng, `final.xml` PASS; không xóa assertion/test.

## Rủi ro và rollback

- 30 ngày, voucher, hàng hỏng và hàng bị từ chối là chính sách mặc định tạm thời, chưa được phê duyệt cho kinh doanh thật. Cần xác nhận quy định mặt hàng, chi phí, khiếu nại và rounding trước rollout.
- Không có chỉnh sửa/đảo ngược kiểm định, quarantine ledger hoặc workflow giải quyết hàng bị từ chối; không có reverse carrier hay exchange. Return đang `received` mà hàng thực tế chỉ về một phần chưa thể khai báo số lượng thiếu riêng.
- API `receive restock=true` cũ không tương thích: client phải nâng cấp sang inspection; không tự nhập kho hàng chưa kiểm định. Kiểm định là bất biến và cần quy trình hiệu chỉnh có audit riêng nếu nhập sai.
- Rollback migration trên DB có policy/inspection/cancel sẽ bị guard chặn để tránh mất thông tin. Cần backup, kiểm tra dữ liệu và kế hoạch bảo toàn đã duyệt trước bất kỳ migration hoặc rollback trên DB thật.

**NO-GO Phase 5B** cho tới khi hoàn tất PostgreSQL regression và browser E2E trên source mới, chốt chính sách kinh doanh và review migration/contract. Không tự chuyển phase.
