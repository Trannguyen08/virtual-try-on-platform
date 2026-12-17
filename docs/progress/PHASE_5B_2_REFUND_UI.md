# Phase 5B.2 — Refund Frontend & Financial Dashboard

**Trạng thái: VERIFIED (Technical Scope 5B.2) / NO-GO 5B.3 & Production (Policy/External Blockers).** Branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e`; giữ nguyên working tree chưa commit, không migrate DB chính `tryon`, không push/deploy.

## Đã triển khai & hoàn thiện

### 1. Backend APIs & SQL Aggregates (Wave 1)
- `GET /api/v1/admin/refunds` (`backend/api/orders.py`, `backend/services/refunds.py`): danh sách yêu cầu hoàn tiền toàn hệ thống có phân trang và lọc server-side theo `status`, `order_number`, `date_from`, `date_to` (quyền `payments.read`). Trả kèm `order_id`, `order_number`, `payment_method`, `return_request_id`, `return_status`, `evidence_recorded`, `evidence_status` (`manual_recorded_unverified` | `null`), và `approved_by`. **Tuyệt đối không lộ `reference_hash` hay mã tham chiếu gốc.**
- `GET /api/v1/admin/refunds/{refund_id}/events` (`backend/api/orders.py`, `backend/services/refunds.py`): trả về lịch sử chuyển trạng thái (`refund_workflow_events`) theo thứ tự thời gian kèm email/ID người thao tác, tóm tắt `return_request` liên kết (nếu có), và metadata chứng từ thủ công đã làm sạch (`recorded_by`, `recorded_by_email`, `transfer_recorded_at`, `recorded_at`, `evidence_status: "manual_recorded_unverified"`).
- `GET /api/v1/admin/analytics` (`backend/api/admin_dashboard.py`): bổ sung tổng hợp SQL chính xác trên bảng `payment_refunds`:
  - Giữ nguyên `pending_refund_request_amount` (`status == 'pending_external'`) và không trừ vào `paid_revenue`.
  - Thêm `refund_reserved_amount` (`SUM(amount) WHERE status != 'rejected'`, khớp chặt luật giữ hạn mức trong `backend/services/refunds.py`).
  - Thêm `refund_requires_reconciliation_amount`, `refund_requires_reconciliation_count`, và `refund_by_status` (đủ 6 trạng thái hợp lệ).
  - Không tạo `completed_refund_amount` hay `net_revenue` giả.

### 2. Frontend UI & Financial Dashboard (Wave 2)
- `frontend/src/api/paymentsApi.ts` & `frontend/src/api/adminApi.ts`: bổ sung client `adminListRefunds`, `refundEvents`, `recordManualEvidence` (chỉ gửi `Idempotency-Key` qua header) và xác thực `parseMoney` trên tất cả trường tiền BigInt/string.
- `frontend/src/components/commerce/CustomerRefunds.tsx`: chuẩn hóa theo Design System (`ds-badge`, `ds-alert`, `ds-btn`, `tabular-nums`), phân biệt đầy đủ 6 trạng thái, lưu ý rõ chờ xử lý / đang xử lý / cần đối soát không đồng nghĩa tiền đã về ngân hàng; không bao giờ hiển thị `"Đã hoàn tiền"`.
- `frontend/src/components/commerce/AdminRefundActions.tsx`:
  - Giữ cơ chế khóa double-click + retry cùng `Idempotency-Key` khi mất phản hồi mạng.
  - Xử lý rõ `403` (xóa nháp cục bộ, báo thiếu quyền) và `409`/`422` (cung cấp nút `Tải lại & đối chiếu trạng thái` và `Hủy nháp thao tác này` an toàn; tự động dọn nháp khi trạng thái server đã chuyển).
  - Tích hợp form **Ghi nhận chứng từ chuyển khoản thủ công (COD)** cho refund ở trạng thái `processing` khi có quyền `refund.reconcile`: chỉ lưu `{ key, transferAt }` trong `sessionStorage` (**không bao giờ lưu mã chứng từ gốc**), cảnh báo sớm khi `actorId === approved_by` (backend vẫn là authority chặn `403 INDEPENDENT_ACTOR_REQUIRED`).
  - Tuyệt đối không có nút `completed` và không gọi ngân hàng/provider.
- `frontend/src/pages/admin/AdminPayments.tsx`: bổ sung tab **`Yêu cầu hoàn tiền`** toàn hệ thống (lọc server-side theo mã đơn, trạng thái, từ ngày, đến ngày, phân trang) kèm panel chi tiết hiển thị lịch sử workflow, liên kết Return Request, chứng từ `manual_recorded_unverified`, và thao tác `AdminRefundActions`; đồng thời bổ sung nút `Xem lịch sử` ngay trên phần hoàn tiền của chi tiết đơn hàng.
- `frontend/src/pages/admin/AdminPage.tsx`: nâng cấp Dashboard tài chính hiển thị số liệu SQL từ backend gồm `GMV`, `paid_revenue`, COD đã xác nhận / chưa thu, `Hạn mức hoàn đang giữ (Reserved)`, `Hoàn tiền chờ duyệt ban đầu`, `Hoàn tiền cần đối soát` (số lượng + số tiền), chip phân bổ theo trạng thái, và ghi chú minh bạch không trừ tiền hoàn chưa xác minh vào `paid_revenue`.

## Kiểm thử đã chạy (Wave 3)
- **Backend Integration trên PostgreSQL cô lập (`vfit-phase5b2-test-pg`, đã dọn sạch sau chạy):**
  - `pytest tests/integration/test_refund_requests.py tests/integration/test_refund_workflow.py tests/integration/test_returns.py tests/integration/test_return_management.py -v`: **29 PASS, 0 SKIP, 0 FAIL** (bao gồm `TC-REFUND5B2-01`, `TC-REFUND5B2-02`, concurrency locks, return inspection, và separation of duties).
- **Frontend Unit/Integration & Build:**
  - `npm run test:run`: **50 PASS, 11 test files** (bao phủ đủ 6 trạng thái phía khách hàng, `403`, `409`/`422` reload & discard, manual evidence không lưu raw reference vào `sessionStorage`, server-side refund queue + event detail drawer).
  - `npm run build` (`tsc && vite build`): **PASS** (0 lỗi TypeScript).
- **Browser E2E (Playwright Edge headless trên PostgreSQL cô lập + backend/frontend cổng tạm `18080`/`15173`, đã dừng & dọn container):**
  - Step A: Khách hàng tạo yêu cầu trả hàng Phase 5A qua UI.
  - Step B: Admin #1 duyệt trả hàng → nhận hàng → kiểm định → tạo refund → duyệt → bắt đầu xử lý.
  - Step C: Admin #2 (tài khoản độc lập) lọc tab `Yêu cầu hoàn tiền` toàn hệ thống theo mã đơn & trạng thái, xem lịch sử sự kiện & liên kết trả hàng, ghi nhận chứng từ thủ công (`manual_recorded_unverified`), xác nhận không có nút `Hoàn tất` và mã chứng từ gốc không xuất hiện trong DOM.
  - Step D: Dashboard `/admin/overview` hiển thị đúng `paid_revenue` (không bị trừ), `refund_reserved_amount`, và `1 yêu cầu` cần đối soát.
  - Step E: Khách hàng xem lại chi tiết đơn thấy `Cần đối soát, chưa xác nhận đã hoàn tiền`, không hiển thị `"Đã hoàn tiền"`.
  - Kết quả: **5/5 bước PASS, 0 `pageerror`**.
- `git diff --check`: **PASS** (exit 0, chỉ cảnh báo LF/CRLF trên Windows).

## Còn bị chặn ngoài phạm vi UI/API 5B.2 (NO-GO 5B.3 / Production)
1. **Xác minh độc lập & `completed` refund / doanh thu ròng:** Chưa có kênh đối soát ngân hàng/VNPay thực tế và chính sách nghiệm thu chứng từ → trạng thái `completed` và `net_revenue` tiếp tục bị khóa có chủ đích.
2. **DB Immutability thực sự cho ledger/events:** `refund_workflow_events` và `refund_evidence` chưa có DB trigger/role chặn `UPDATE`/`DELETE` ở tầng PostgreSQL.
3. **Phân vai trò nhân sự thực tế (Staff RBAC):** Hiện hệ thống mới chỉ có 2 role thực (`user`, `admin`), trong đó mọi `admin` đều sở hữu toàn bộ bộ quyền `refund.*` (tuy backend đã chặn cùng 1 `actor_id` vừa approve vừa record manual evidence).
4. **Migration DB chính & Git checkpoint:** Toàn bộ thay đổi Phase 2–5B.2 vẫn đang nằm ở working tree chưa commit và chưa chạy migration trên DB chính `tryon`; cần xác nhận của người dùng trước khi tạo checkpoint commit hoặc migrate DB chính.
