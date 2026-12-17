# Phase 2 — Admin & RBAC

**Ngày:** 12/12/2026\
**Nhánh/HEAD ban đầu:** `feature/phase-1-ecommerce-core` / `c42a06e`\
**Trạng thái:** Hoàn thành lớp permission tương thích cho hai role hiện có và cải thiện dashboard trong phạm vi đã kiểm thử; các role nhân viên, đối soát nhà vận chuyển và hoàn tiền thật vẫn là đề xuất/chưa thực hiện. Không có migration, không push/merge/deploy hay ghi database production.

## 1. Phạm vi và thay đổi

- Rà soát product CRUD/ẩn, upload ảnh, SKU/kho, order/COD/refund request, user/audit và image job monitoring/ops. Các route admin được gắn permission theo action ở backend. `get_current_user` vẫn kiểm tra JWT, revoked, active/lock và đọc role từ DB; không tin role client. API admin trước đó vẫn dành cho admin, user bị từ chối.
- Thêm policy [permissions.py](../../backend/core/permissions.py), dependency fail-closed [dependencies.py](../../backend/api/dependencies.py) và endpoint `GET /api/auth/permissions` trả permission hiệu lực của user hiện tại. Không thêm role mới vào database và không cấp quyền cho role chưa biết.
- Admin UI đọc permission từ backend, từ chối khi không lấy được, ẩn menu/section và các thao tác ghi theo quyền. Thao tác cấp role tách khỏi quyền sửa user; user summary có body/address/order cần thêm quyền dữ liệu nhạy cảm và đọc đơn. Backend vẫn là lớp bảo vệ bắt buộc.
- Thêm khóa advisory transaction PostgreSQL và kiểm tra lại actor bên trong transaction khi tạo user, đổi role, khóa/mở user. Các thao tác có thể làm mất admin được tuần tự hóa; một admin không thể dùng request cũ để tiếp tục sau khi đã bị vô hiệu hóa/hạ quyền. Có test hai admin đồng thời thay đổi chéo. [admin_guard.py](../../backend/services/admin_guard.py).
- Dashboard tổng hợp order theo SQL thay vì tải toàn bộ vào bộ nhớ. Tách GMV đơn chưa hủy, tổng đã ghi nhận payment, COD đã xác nhận thủ công, COD đã giao chưa xác nhận và tổng yêu cầu hoàn `pending_external`; không coi yêu cầu hoàn là tiền đã hoàn. Biểu đồ được ghi là GMV theo ngày tạo đơn; tính tỉ lệ bằng BigInt, không chuyển số tiền sang float. Chi tiết user đổi `total_spent` sang tổng đơn đã ghi nhận paid; nhãn UI nói rõ chưa trừ yêu cầu hoàn.

## 2. Ma trận permission hiện tại

Policy trong code là nền tảng fail-closed cho hai role đang được schema hỗ trợ. **Không có bảng cấp permission theo user, không có role nhân viên hoạt động.**

| Permission | Chức năng | user | admin |
| --- | --- | --- | --- |
| `dashboard.read` | Tổng quan analytics/auth overview | Không | Có |
| `catalog.read`, `catalog.write` | Xem/sửa sản phẩm, ảnh và SKU | Không | Có |
| `inventory.read`, `inventory.write` | Xem lịch sử và điều chỉnh tồn | Không | Có |
| `orders.read`, `orders.write` | Xem/chuyển/hủy đơn admin | Không | Có |
| `payments.read`, `payments.write` | Xem payment/reconciliation, xác nhận COD và tạo yêu cầu refund | Không | Có |
| `users.read`, `users.sensitive`, `users.write` | Danh sách; dữ liệu hồ sơ nhạy cảm; tạo/khóa/mở user | Không | Có |
| `roles.write` | Cấp/hạ admin, tạo admin, khóa/mở tài khoản admin | Không | Có |
| `audit.read` | Xem audit bảo mật | Không | Có |
| `jobs.read`, `jobs.write` | Giám sát/điều khiển image try-on job | Không | Có |

`GET /api/v1/admin/users/{id}/summary` đồng thời yêu cầu `users.read`, `users.sensitive` và `orders.read`. `/api/auth/admin/overview` trả log gần đây nên yêu cầu cả `dashboard.read` và `audit.read`; dashboard thương mại `/api/v1/admin/analytics` chỉ cần `dashboard.read`. Role không biết hoặc permission không có trong policy bị từ chối. Không suy rằng các API mua hàng của `user` mất quyền; bảng chỉ mô tả quyền quản trị.

### Role đề xuất — chưa tạo/chưa cấp

| Role dự kiến | Quyền dự kiến / phụ thuộc trước khi kích hoạt |
| --- | --- |
| `super_admin` | Tất cả nhóm, quản trị role/MFA/khôi phục. Cần thiết kế migration, bootstrap, audit và bảo vệ admin cuối. Role `admin` hiện tại vẫn có toàn quyền tương thích, chưa được chuyển đổi. |
| `warehouse_staff` | `inventory.read/write`, xem hàng. Quản lý SKU hiện nằm trong `catalog.write` chung với sửa sản phẩm/giá; cần tách `sku.write` trước khi cấp quyền tối thiểu. |
| `order_staff` | `orders.read/write`, có thể xem payment phù hợp; cần chốt có được xác nhận giao/hủy hay không. |
| `finance_staff` | `orders.read`, `payments.read/write`, dashboard theo chính sách. COD confirmation và refund request hiện chung `payments.write`; cần tách/duyệt theo nghiệp vụ trước khi cấp. |
| `customer_support` | `users.read`, `orders.read`; chỉ cấp `users.sensitive` nếu cần và có chính sách dữ liệu cá nhân. Chưa có API ticket/return hoàn chỉnh. |
| `marketing_staff` | Xem catalog/dashboard; chỉnh nội dung chỉ sau khi tách khỏi quyền thay giá/bật tắt sản phẩm trong `catalog.write`. UI overview hiện phụ thuộc thêm audit, cần tách phần log trước khi cấp dashboard cho marketing. |

Các staff role cần thay DB constraint/schema, cấp quyền, frontend và policy theo nghiệp vụ cụ thể; hiện UI vẫn chỉ cho `admin` vào khu vực quản trị. Không tự gán `admin` rộng cho nhân sự thay thế.

## 3. Định nghĩa dashboard

- `gmv_non_cancelled`: tổng giá trị đơn chưa hủy, gồm đơn chưa thanh toán. `daily_series.revenue` **giữ tên field cũ để tương thích**, nhưng giá trị là GMV theo ngày tạo đơn UTC, không phải tiền đã thu.
- `paid_revenue`: tổng giá trị order có `payment_status=paid`, là khoản **đã ghi nhận trong hệ thống**, không phải sao kê ngân hàng/carrier hay doanh thu thuần. `cod_confirmed_amount` là COD admin xác nhận thủ công; vẫn cần đối soát ngoài. `cod_delivered_unpaid_amount` là COD delivered chưa xác nhận thu.
- `pending_refund_request_amount`: yêu cầu hoàn chờ external, chưa trừ `paid_revenue`; schema hiện chưa có xác nhận provider refund thành công, do đó không tính được doanh thu thuần sau hoàn tiền thật. GMV loại đơn hủy; khoản đã đánh dấu paid không tự xóa nếu có dữ liệu ngoại lệ/cần điều chỉnh.
- Các số tiền trả decimal string và tính integer, test gồm giá trị lớn hơn JavaScript `Number.MAX_SAFE_INTEGER`. Giới hạn contract hiện tại là signed BIGINT; aggregate vượt giới hạn trả lỗi thay vì làm tròn, cần thiết kế contract aggregate lớn hơn nếu nghiệp vụ yêu cầu.
- Test hiệu năng nhỏ trên PostgreSQL cô lập, 3.000 đơn và 5 request: trung vị **47,9 ms**, lớn nhất **64,6 ms**; xem [benchmark](../../report/phase2-admin-rbac/last-admin-verified.log). Đây là smoke benchmark cục bộ, không phải SLA/load test hoặc đánh giá index ở production.

## 4. API, dữ liệu, migration và tương thích

- **API mới:** `GET /api/auth/permissions`, user được xác thực nhận danh sách permission hiệu lực. Admin routes hiện hữu dùng dependency `require_permission(...)` theo action; không đổi method/path và mapping admin hiện tại vẫn đầy đủ. User thường không có quyền admin.
- **API thay đổi:** `/api/v1/admin/analytics` thêm `cod_confirmed_amount`, `cod_delivered_unpaid_amount`, `pending_refund_request_amount`; các field cũ giữ tên. `/api/v1/admin/users/{id}/summary.total_spent` đổi ý nghĩa sang tổng paid đã ghi nhận, là thay đổi ngữ nghĩa có chủ đích; consumer cũ cần được thông báo. Summary nay yêu cầu đầy đủ nhóm quyền nói trên.
- **File Phase 2:** `backend/core/permissions.py`, `backend/api/{dependencies,admin_dashboard,auth,commerce,orders}.py`, `backend/services/{admin_guard,auth_service}.py`; `frontend/src/api/adminApi.ts`, `frontend/src/pages/admin/{AdminPage,AdminProducts,AdminInventory,AdminPayments,AdminJobs}.tsx`, `adminPermissions.ts`; các test admin permission/concurrency/frontend và `tests/conftest.py` để cô lập storage test. Các file Phase 1 có sẵn vẫn được giữ nguyên.
- Không có migration hoặc thay đổi dữ liệu/schema. Role DB vẫn `user/admin`. Nếu triển khai role mới trong phase sau, cần migration forward cho schema/policy/grants và backfill đã kiểm chứng trên DB test; rollback chỉ an toàn sau khi thu hồi/chuyển role mới và kiểm tra dữ liệu, tuyệt đối không xóa quyền/dữ liệu im lặng.
- Rollback đợt này: hoàn tác có chọn lọc các file Phase 2 được liệt kê trong git diff và các file mới của Phase 2; không rollback các thay đổi Phase 1 chưa commit hoặc báo cáo/evidence có sẵn. Nếu frontend đã dùng `/api/auth/permissions`, triển khai/rollback frontend và backend đồng bộ để tránh admin UI fail-closed vì endpoint thiếu.

## 5. Test và evidence

- Unit auth/admin/permission sau thay đổi cuối: **38/38 PASS**; [XML](../../report/phase2-admin-rbac/auth-admin-final2.xml), [log](../../report/phase2-admin-rbac/auth-admin-final2.log). Test policy từng permission, user không vào admin, user-management không tự cấp admin, bảo vệ audit/hồ sơ nhạy cảm và dashboard tiền lớn.
- PostgreSQL: [suite admin/order](../../report/phase2-admin-rbac/postgres.xml); [race admin cuối + benchmark](../../report/phase2-admin-rbac/last-admin-verified.xml), [log](../../report/phase2-admin-rbac/last-admin-verified.log). Test race dùng DB test riêng và xác nhận đúng một admin active cùng audit của thao tác thành công. Lượt PowerShell trước in warning stderr báo exit 1 dù pytest 2 pass; đã chạy lại bằng subprocess, exit 0; giữ log ban đầu.
- Frontend sau thay đổi cuối: **29/29 PASS** [Vitest](../../report/phase2-admin-rbac/frontend-final2.xml); kiểm tra permission section và ẩn action COD khi thiếu quyền. [Browser COD cuối](../../report/phase2-admin-rbac/browser-cod-final.md) chạy lại trên backend/PostgreSQL test và giao diện admin hiện tại, xác nhận luồng COD sau sửa quyền. TypeScript/Vite [build PASS](../../report/phase2-admin-rbac/build-final2.log), [Ruff phạm vi thay đổi PASS](../../report/phase2-admin-rbac/ruff-final2.log).
- **Regression toàn bộ 519/519 PASS**, 0 fail/skip trên môi trường test gồm PostgreSQL; [XML](../../report/phase2-admin-rbac/regression.xml), [log](../../report/phase2-admin-rbac/regression.log). Lượt này bắt đầu trước khi bổ sung điều kiện `audit.read` cho auth overview và test tương ứng; sau thay đổi đó đã chạy lại 38 test auth/admin và frontend/build như trên, không tuyên bố đã chạy lại toàn bộ regression lần nữa.
- Không trộn các suite riêng thành một tổng số; không dùng kết quả mock để xác nhận provider thật.

## 6. Còn thiếu, rủi ro và bước tiếp theo

- **PARTIAL RBAC:** chỉ có policy tĩnh `user/admin`, không có staff roles/grants per-user/MFA. Một số action cần tách nhỏ hơn như SKU/giá, COD/refund và đọc PII trước khi cấp staff; frontend role routing hiện chỉ hỗ trợ admin. UI có thể cần refresh để cập nhật permission sau khi admin bị thay đổi quyền; backend kiểm tra mỗi request.
- Bảo vệ admin cuối được serialize trên PostgreSQL; SQLite không có advisory lock tương đương. Cần thêm kiểm tra vận hành, khôi phục quyền admin và tình huống lockout/hệ thống nhiều instance. Audit thao tác thành công đã có trong các route; cần audit bảo mật đầy đủ cho thao tác bị từ chối và quy định lưu trữ/redaction.
- Job cancel/retry có quyền riêng, nhưng chưa xác nhận dừng tiến trình worker đang chạy hoặc race worker/update. Upload ảnh lưu filesystem local; cần quy trình backup/shared storage và xử lý file mồ côi. Chưa browser-test mọi form admin.
- Chưa tích hợp carrier reconciliation, provider refund, staging hay VNPay; không suy COD đã xác nhận thủ công là đối soát tiền thật. Google OAuth thật/SMTP còn chưa nghiệm thu. Ruff toàn repo vẫn có 2 F821 ở module M2 như Phase 0, ngoài phạm vi Phase 2.
- Ưu tiên tiếp: review ma trận nghiệp vụ và phân tách permission, nghiệm thu E2E admin/IDOR/đồng thời trên staging cô lập; thiết kế migration role/grant khi có yêu cầu được chốt. Không tự chuyển phase.
