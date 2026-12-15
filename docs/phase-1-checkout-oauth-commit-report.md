# Báo cáo commit — Checkout, Order và Google OAuth

Ngày: 2026-12-10. Nhánh: `feature/phase-1-ecommerce-core`. Commit gốc trước đợt thay đổi: `dc9fbe0`.

## Phạm vi

Đợt này bổ sung Checkpoint 3 — Checkout và Order, Checkpoint 3.1 — Order Hardening, và tăng cường bảo mật Google OAuth. Phase 1 và các checkpoint vẫn **PARTIALLY COMPLETED**; chưa triển khai payment, COD, gateway hay giao diện mua hàng hoàn chỉnh.

## Checkout và Order

- Migration `20261210_0008_orders` tạo `orders`, `order_items` và `order_status_history`; có khóa ngoại, ràng buộc trạng thái, số lượng, tiền và unique theo user/idempotency key. Tiền được lưu bằng integer VND. Không sửa migration cũ; migration chưa được áp dụng vào database chính.
- Thêm API checkout preview; tạo, liệt kê, xem chi tiết, lịch sử và hủy đơn cho khách; quản lý, xem và cập nhật trạng thái đơn cho admin. JWT, ownership và phân quyền admin dựa trên cơ chế hiện có.
- Backend tính giá và phí ship, xác nhận địa chỉ và kho, chụp snapshot sản phẩm/địa chỉ. Tạo order, trừ kho, ghi movement/history và xóa các item trong giỏ trong cùng transaction. Hủy đơn hợp lệ khôi phục kho và ghi lịch sử trong cùng transaction; state machine ngăn hủy lại.
- Idempotency key theo user và hash payload giúp retry cùng payload trả cùng đơn; payload khác dùng cùng key bị từ chối. Khóa user, variant, product và order được dùng để tuần tự hóa các thao tác liên quan; không coi test race là chứng minh mọi deadlock đều bất khả thi.
- Bổ sung client TypeScript cho checkout/order. Client truyền idempotency header, dùng private client và từ chối số tiền không biểu diễn chính xác bằng integer JavaScript. Cần thống nhất contract tiền lớn trước khi hỗ trợ miền giá trị vượt giới hạn an toàn.

## Google OAuth

- Luồng Authorization Code do backend đổi code; state được lưu và tiêu thụ một lần, bổ sung nonce và PKCE S256. Google ID token được xác minh chữ ký RS256 qua Google JWKS, issuer, audience, hạn và email verified; thêm dependency `cryptography`.
- Ngăn tự liên kết tài khoản dựa trên email trùng, chặn tài khoản inactive/locked, xử lý tranh chấp khi tạo identity và giữ vai trò user mặc định. Chưa có quy trình liên kết tài khoản hiện hữu được xác minh.
- Frontend ưu tiên refresh session mới sau callback Google. Thêm che query callback trong log Uvicorn và không ghi Redis URL. Một process có thể dùng memory fallback; nhiều worker cần Redis chung hỗ trợ GETDEL.
- Người dùng đã trực tiếp thử Google thật trên local: đăng nhập, reload, đăng xuất, đăng nhập lại và xem hồ sơ thành công. Audit trên database thử nghiệm ghi nhận 2 login, 1 logout và các refresh record đã revoke. Đây là xác nhận local, không phải nghiệm thu staging HTTPS.

## Kiểm thử và giới hạn

- Theo kết quả đã chạy trong các đợt trước: PostgreSQL Order 9/9; hardening PostgreSQL 26/26; OAuth mô phỏng trên PostgreSQL 20/20; cache/OAuth 22/22; regression backend cuối 420/420; TypeScript/Vite build PASS. Các suite tập con không được cộng vào regression.
- Frontend test từng bị BLOCKED vì môi trường thiếu `vitest`. Chưa kiểm tra đầy đủ các race, failure injection tại commit, ma trận authorization, frontend order integration và staging HTTPS. API nhận ID token trực tiếp chưa ràng buộc nonce theo phiên.
- Database chính được ghi nhận ở revision `20261210_0005`; thử migration và Google login trên database/schema thử nghiệm riêng. Không có bằng chứng migration database chính trong đợt này.
- Tại thời điểm chuẩn bị commit, thư mục `report/phase1-evidence` không còn trong working tree: 11 file evidence Checkpoint 2 đang ở trạng thái bị xóa so với Git, và các evidence chưa track của Checkpoint 3/OAuth không còn hiện diện. Các số liệu phía trên là kết quả đã ghi nhận trước đó; không thể đối chiếu các file evidence đã mất trong commit này. Những thay đổi xóa được giữ theo trạng thái working tree hiện tại.

## File chính

- Backend: `backend/api/orders.py`, `backend/services/orders.py`, `backend/db/models.py`, migration `20261210_0008_orders.py`, auth API/service, cache và OAuth log filter.
- Frontend: `frontend/src/api/ordersApi.ts`, `frontend/src/context/AuthContext.tsx`.
- Test: `tests/integration/test_orders.py`, `tests/integration/test_order_hardening.py`, `tests/integration/auth/test_google_oauth_hardening.py`, và fixture migration legacy.
- Cấu hình và tài liệu: `.env.example`, `backend/core/config.py`, `backend/requirements.txt`, `docs/phase-1-ecommerce-report.md` và báo cáo này.
