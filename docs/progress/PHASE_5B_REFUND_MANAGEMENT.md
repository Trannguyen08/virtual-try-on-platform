# Phase 5B — Refund Management

## Tiến độ tiếp tục — 14/12/2026

Đã bổ sung migration `20261214_0019_refund_workflow`, bảng `refund_workflow_events`, permissions `refund.approve`, `refund.process`, `refund.reconcile` và API `POST /api/v1/admin/refunds/{id}/transition` có `Idempotency-Key`. Các bước được hỗ trợ: `pending_external → approved/rejected`, `approved → processing`, `processing → failed/requires_reconciliation`, `failed → requires_reconciliation`. Mỗi transition khóa order/payment/refund, ghi event và audit trong transaction; retry cùng key/payload không ghi hai event. Chỉ COD được dùng workflow này. Rejected giải phóng hạn mức; failed và requires_reconciliation vẫn giữ chỗ để tránh hoàn quá số tiền đã thu khi kết quả chưa chắc chắn.

Migration giữ nguyên toàn bộ `pending_external` cũ, downgrade bị chặn nếu đã có event/trạng thái mới. Chưa có xác minh độc lập hay chính sách chứng từ được phê duyệt, nên **không có đường chuyển completed**; thao tác nội bộ không được xem là bằng chứng ngân hàng đã chuyển tiền. Người tạo/duyệt/xử lý hiện vẫn có thể là cùng admin; chưa triển khai separation of duties. Event hiện do application ghi, chưa có database trigger chống cập nhật/xóa. Vì vậy phần này chỉ là nền tảng và **chưa nghiệm thu Phase 5B**.

Kiểm thử mới: `tests/integration/test_refund_workflow.py` kiểm tra retry, conflict, transition, không đổi kho/payment và từ chối user thường. PostgreSQL nhóm refund/return **11 PASS**, xem `report/phase5a-return-management/refund5b-workflow-final.xml` và log; lượt đầu có 1 FAIL vì test downgrade dùng chung schema có event workflow, đã tách test sang module/schema riêng và giữ lại log cũ. Ruff scope và `git diff --check` PASS. Full backend regression, PostgreSQL concurrency, migration legacy, frontend/build và browser E2E của thay đổi mới chưa được chạy đầy đủ. UI workflow, danh sách/event admin, customer UI, proof storage/verification, completed và net metrics vẫn thiếu. NO-GO Phase 5C và production.

**Trạng thái: CHƯA HOÀN THÀNH / NO-GO Phase 5C.** Audit và API xem trạng thái refund theo chủ đơn đã thực hiện; chưa có workflow duyệt/xử lý/xác nhận hoàn tiền thủ công. Không sử dụng kết quả này để vận hành chuyển tiền.

## Audit hiện trạng

- `payment_refunds` hiện chỉ cho trạng thái `pending_external`; `services/refunds.py::create_refund` khóa order và payment, tính tổng refund đã giữ chỗ, yêu cầu tiền đã thu và dùng idempotency key. Nó được gọi từ API admin trực tiếp. `services/returns.py::request_return_refund` tạo reservation từ return đã kiểm định, cùng giới hạn tiền và không thay đổi tồn kho.
- `pending_external` là yêu cầu đang chờ, không phải tiền đã chuyển. Refund execution, evidence, approval độc lập, event ledger, reconciliation và net metrics chưa có. Quyền hiện tại chỉ có `user/admin`; `payments.write` hiện được cấp cho admin, chưa có finance role hay phân tách người duyệt/xác nhận.
- Phase 5A còn **BLOCKED nghiệm thu**: browser E2E chưa chạy; thời hạn trả, hàng hỏng, từ chối và voucher là chính sách tạm cần phê duyệt. Không dùng dữ liệu 5A như bằng chứng policy đã được doanh nghiệp chốt.

## Thay đổi đã làm

Thêm `GET /api/v1/orders/{identifier}/refunds`: chỉ chủ đơn truy cập được; trả `id`, `amount` dạng chuỗi VND, `currency`, `status`, `created_at`. Đơn của người khác trả 404. Không trả key, lý do nội bộ hoặc danh tính nhân viên. Không thay đổi schema, dữ liệu pending cũ hoặc logic checkout.

Test `test_customer_refund_visibility_tc_refund5b_01` kiểm tra owner thấy `pending_external`, foreign user 404 và response không chứa thông tin nội bộ. Xem `report/phase5a-return-management/refund5b-audit.xml` và log; chỉ chạy test mục tiêu, không kết luận full regression hay browser E2E của 5B PASS.

## Thiết kế cần hoàn thiện trước khi sử dụng

Đề xuất state: `requested → approved/rejected → processing → completed/failed/requires_reconciliation`. Dữ liệu `pending_external` cũ phải giữ nguyên ý nghĩa chưa xác nhận, không tự suy thành approved, completed hoặc failed. Cần migration forward bảo toàn reservation và event ledger bất biến, guard rollback và đối chiếu legacy.

Trước khi xây dựng confirmation, cần chính sách thực tế về bằng chứng được chấp nhận, nơi lưu và quyền truy cập; mã tham chiếu do admin tự nhập chỉ là lời khai nội bộ, không tự chứng minh giao dịch ngân hàng. Cần phân tách người tạo/duyệt/xác nhận phù hợp với số lượng admin thực tế, xử lý kết quả không rõ qua reconciliation, và khóa order/payment khi cộng completed + reserved. Không ghi dữ liệu tài khoản ngân hàng nhạy cảm vào log hoặc trường không bảo vệ.

## Chưa triển khai / cần test

- State machine, approval/rejection, processing, completed/failed/reconciliation, audit events bất biến, evidence storage và separation of duties.
- UI tài chính, UI khách kết nối API mới, dashboard tiền thu/đã hoàn/net, concurrency và idempotency cho từng transition.
- Migration/backfill legacy, test concurrent approval/completion, timeout/unknown, rollback khi audit lỗi, partial return/voucher và giới hạn tổng; PostgreSQL suite đầy đủ, frontend/build và browser E2E.
- Chưa gọi VNPay/ngân hàng, không tự đánh dấu completed, chưa sửa production, chưa commit/push/deploy.

**NO-GO Phase 5C và NO-GO vận hành refund thật.** Cần hoàn tất phạm vi trên, nghiệm thu Phase 5A và thống nhất chính sách bằng chứng/chức năng tài chính.
