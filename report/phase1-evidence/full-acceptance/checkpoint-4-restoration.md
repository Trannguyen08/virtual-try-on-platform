## Checkpoint 4.1 — Payment Attempts & State Machine (2026-12-10)

**PARTIALLY COMPLETED.** Nội dung dưới đây được khôi phục từ source, các lượt kiểm thử và báo cáo Checkpoint 4.2–4.4 còn đọc được; không phải bản sao nguyên văn của đoạn đã bị mất chữ. Trạng thái mô tả tại thời điểm checkpoint này, trước các thay đổi 4.2–4.4.

- Migration `20261210_0011` mở rộng payment cho nhiều attempt, giữ COD cũ. Database có ràng buộc idempotency, một attempt đang xử lý và một khoản thanh toán được chấp nhận trên mỗi order; có trạng thái ngoại lệ cho thanh toán đến muộn.
- API tạo/xem attempt và xem event được bổ sung, cùng luồng xác nhận COD của admin. Checkout lúc này vẫn chỉ tạo đơn COD; các trường hợp online trong test dùng dữ liệu kiểm thử.
- Tồn kho giảm khi tạo đơn; payment success không giảm thêm, attempt thất bại không tự hoàn kho. Đối soát provider và xử lý refund thực chưa được triển khai ở checkpoint này.
- [PostgreSQL COD/attempt](../report/phase1-evidence/checkpoint-4-1/payment-concurrency-final.xml): 20 pass; [attempt cuối](../report/phase1-evidence/checkpoint-4-1/payment-attempt-tests.xml): 8 pass; [regression](../report/phase1-evidence/checkpoint-4-1/regression.xml): 452 pass, 0 fail/skip; [build](../report/phase1-evidence/checkpoint-4-1/frontend-build-final.log) PASS. Suite riêng không cộng vào regression.

## Checkpoint 4 — Payment & COD (2026-12-10)

**PARTIALLY COMPLETED.** Nội dung dưới đây được khôi phục từ source, evidence và các báo cáo sau; không phải bản sao nguyên văn của đoạn đã bị mất chữ. Trạng thái mô tả tại thời điểm checkpoint này.

- Migration `20261210_0010` bổ sung payment COD, event và payment method; đơn cũ không tự gán phương thức. Số tiền lấy từ order, ban đầu `unpaid`. Admin xác nhận đã thu sau khi đơn `delivered`; thao tác ghi audit và không trừ kho lần hai.
- Lúc này chưa có gateway, IPN, checkout/payment UI hoặc refund thực. Database chính không được nâng cấp trong đợt kiểm thử.
- [PostgreSQL order/COD](../report/phase1-evidence/checkpoint-4/postgres-concurrency.xml): 13 pass; [guard downgrade](../report/phase1-evidence/checkpoint-4/postgres-downgrade-guard.xml): 1 pass; [regression](../report/phase1-evidence/checkpoint-4/regression-final.xml): 447 pass, 0 fail/skip; [frontend tests](../report/phase1-evidence/checkpoint-4/frontend-tests.xml): 16 pass; [build](../report/phase1-evidence/checkpoint-4/frontend-build.log) PASS. Các suite riêng không cộng vào regression.
- Sandbox E2E chưa được thực hiện. [Lựa chọn provider](../report/phase1-evidence/checkpoint-4/provider-selection.md), [sandbox status](../report/phase1-evidence/checkpoint-4/sandbox-e2e.md).

---

