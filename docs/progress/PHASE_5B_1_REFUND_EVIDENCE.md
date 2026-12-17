# Phase 5B.1 — Refund Evidence & Reconciliation

**Trạng thái PARTIAL; NO-GO Phase 5B.2 và vận hành refund thật.** Chưa có chính sách và nguồn xác minh độc lập được phê duyệt, do đó `completed` vẫn bị khóa. Ghi nhận thủ công không chứng minh tiền đã chuyển.

## Kiến trúc và thay đổi

- HEAD `c42a06e`, working tree Phase 1–5B chưa commit được giữ nguyên. Migration `0019` hiện có `pending_external`, `approved`, `rejected`, `processing`, `failed`, `requires_reconciliation` và `refund_workflow_events`. `pending_external` lịch sử giữ nguyên; không backfill thành đã duyệt hoặc đã hoàn.
- Migration mới `20261214_0020_refund_evidence` tạo bảng `refund_evidence`: một record/refund, hash reference unique, người ghi và thời gian operator khai báo, operation key và request hash. Reference thô không trả về, không đưa vào audit/event. Chỉ dùng mã chứng từ tổng hợp, không nhập số tài khoản hay thông tin ngân hàng nhạy cảm; hash SHA-256 không mã hóa và reference dễ đoán vẫn có thể bị dò, cần review lưu trữ/bảo vệ trước production.
- `POST /api/v1/admin/refunds/{id}/manual-evidence` yêu cầu `refund.reconcile`, `Idempotency-Key`, reference và thời gian có timezone không ở tương lai. Khóa order→payment→refund trong transaction. Chỉ refund COD `processing`, và người ghi phải **khác người duyệt**. Ghi nhận trả `manual_recorded_unverified`, chuyển `requires_reconciliation`, tạo audit/event; retry cùng key/payload không ghi trùng. Không gọi ngân hàng/VNPay, không chỉnh tồn kho/payment.
- API transition hiện tại giữ `refund.approve` cho approved/rejected, `refund.process` cho processing/failed, `refund.reconcile` cho requires_reconciliation. Role hiện chỉ `user/admin`; admin có cả ba permission. Một admin không thể vừa duyệt vừa ghi evidence; demo cần hai admin để thực hiện bước này. Chưa chặn cùng người tạo và duyệt; chưa có khả năng cấp từng permission độc lập theo nhân viên.

## State và financial invariants

| Trạng thái trước | Thao tác | Trạng thái sau |
| --- | --- | --- |
| pending_external | approve / reject | approved / rejected |
| approved | start | processing |
| processing | record manual evidence | requires_reconciliation, unverified |
| processing | unknown / failure | requires_reconciliation / failed |
| failed | escalate | requires_reconciliation |
| requires_reconciliation | independent verification / completion | **BLOCKED**, chưa có policy/nguồn xác minh |

Refund request từ admin và return dùng chung lock payment, tổng reservation trừ rejected không vượt collected. `failed` và `requires_reconciliation` tiếp tục giữ chỗ; không tự retry chuyển tiền. Không có `completed`, không có khẳng định thanh toán thực. Workflow event không có API update/delete; tài khoản database có quyền UPDATE/DELETE vẫn có thể sửa trực tiếp: cần DB role tối thiểu, hạn chế UPDATE/DELETE, bảo vệ chủ sở hữu bảng, audit độc lập và backup bất biến trước production. Chưa triển khai trigger/DB grants; không tuyên bố ledger chống sửa tuyệt đối.

## Migration và rollback

`0020` nối tiếp `0019`, không sửa migration đã có. Upgrade chỉ chạy trên DB test cô lập. Downgrade bị chặn khi có evidence để tránh mất thông tin. Trước rollout cần backup và kiểm chứng upgrade/downgrade trên bản sao đã khử dữ liệu, chuẩn bị lưu giữ evidence và sự chấp thuận vận hành; không chạy trên DB production trong nhiệm vụ này.

## Kiểm thử và giới hạn

PostgreSQL targeted **14 PASS**, xem `report/phase5a-return-management/refund5b1-final.xml`/log; bài mới kiểm tra actor khác người duyệt, user thường 403, retry cùng key, xung đột, không lộ reference trong response, completed bị 422, không đổi stock/payment, cạnh tranh approval và rollback khi audit lỗi. Regression PostgreSQL commerce/returns/refunds **90 PASS**, `refund5b1-regression.xml`/log. Ruff scope và diff check PASS. Không dùng kết quả này làm bằng chứng browser E2E hay provider thật.

Chưa triển khai independent verifier, chính sách xác minh, phân tách quyền staff thật, evidence file storage, UI thao tác/hiển thị event, net metrics, DB bất biến cưỡng chế, migration legacy test chuyên biệt, browser E2E, concurrent evidence/confirmation đầy đủ. Phase 5A còn BLOCKED browser E2E và policy 30 ngày/voucher/hàng hỏng chưa được duyệt. Không sửa return policy hoặc chuyển phase. Full regression và frontend build chưa chạy trong lượt này; không tuyên bố PASS.
