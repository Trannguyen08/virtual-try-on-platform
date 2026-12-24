# AI Project Context — Virtual Try-On Platform / E-Commerce

> Snapshot 12/12/2026, branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e`. Nguồn chi tiết: [PROJECT_COMPREHENSIVE_SUMMARY.md](PROJECT_COMPREHENSIVE_SUMMARY.md). Đây là phân tích tĩnh, không chứng minh production, provider hay toàn bộ test đã PASS.

## Mục tiêu và trạng thái

Single-vendor thời trang theo mô hình dữ liệu hiện có; kết hợp catalog, đặt hàng COD, quản trị và thử đồ/AI/3D. Hai role DB: `user`, `admin`; guest là trạng thái chưa đăng nhập. Có phần cửa hàng và admin đã triển khai, nhưng thanh toán online, vận chuyển/hoàn tiền thực, granular RBAC và nghiệm thu staging còn thiếu. Hỏi owner về chính sách kinh doanh trước khi tự tạo role/quyền hoặc thay đổi contract.

Nhãn: IMPLEMENTED = có mã cho phạm vi nói tới; PARTIAL = chưa đầu cuối; MISSING = chưa thấy flow; UNVERIFIED = chưa có bằng chứng phù hợp; BLOCKED = phụ thuộc ngoài chưa được giải quyết. Không dùng IMPLEMENTED như từ đồng nghĩa với PASS.

## Stack và kiến trúc

- Frontend React 18, TypeScript/Vite, Three.js/R3F, CSS; [App.tsx](../frontend/src/App.tsx) tự map path bằng History API. `VITE_API_URL` mặc định backend localhost:8000. AuthContext + local state, access token/user localStorage, refresh cookie HttpOnly; không cho log token.
- Backend FastAPI/Pydantic, SQLAlchemy/Alembic/psycopg, PyJWT/bcrypt; [main.py](../backend/main.py) mount `/api`, `/api/v1` và `/garment3d`. PostgreSQL chính; Redis OAuth state/cache; filesystem cho asset; Garment3D SQLite riêng. Startup kiểm schema và có thể seed/ghi dữ liệu.
- `body/`, `garment/`, `fit/`, `ai/`, `shared/` chứa chuyên môn CV/mesh/fit/AI và contract. Legacy `TryOnOrchestrator` mặc định dùng MockProvider; không tuyên bố đo từ ảnh. Body-builder/MPFB, image worker, local/mock/Tripo Garment3D, AR/CatVTON và Gemini là luồng riêng với dependency và khả năng thật cần kiểm tra.
- Compose hiện bật PostgreSQL/pgAdmin, backend/frontend bị comment và không khai báo Redis. CI chỉ chạy phần test đã chọn; CD chỉ checkout. Không cho rằng service đã được triển khai hoặc worker đang chạy.

## Luồng và file cần đọc trước khi thay đổi

1. Auth: [auth.py](../backend/api/auth.py), [auth_service.py](../backend/services/auth_service.py), [dependencies.py](../backend/api/dependencies.py), [AuthContext](../frontend/src/context/AuthContext.tsx). `get_current_user` kiểm token, revoked/active/lock và `require_admin` đọc DB. Google code flow state/nonce/PKCE, JWKS; direct ID-token challenge vẫn tồn tại. Google thật sau sửa đồng hồ chưa được xác nhận.
2. Catalog/stock: [products.py](../backend/api/products.py), [commerce.py](../backend/api/commerce.py), [models.py](../backend/db/models.py), [CatalogPage](../frontend/src/pages/catalog/CatalogPage.tsx). SKU unique; stock nonnegative; inventory movements audit. Catalog có fallback và wishlist localStorage.
3. Checkout: [shopping.py](../backend/api/shopping.py), [orders.py API](../backend/api/orders.py), [orders service](../backend/services/orders.py), [CommercePage](../frontend/src/pages/commerce/CommercePage.tsx). Backend tính tiền/snapshot, transaction + locks, idempotency key; user chỉ thấy tài nguyên của mình. Checkout hiện tạo COD; cancellation có guard và hoàn kho theo state machine.
4. Payment: [payments.py](../backend/services/payments.py), [refunds.py](../backend/services/refunds.py), [payment_deadlines.py](../backend/services/payment_deadlines.py), [vnpay_provider.py](../backend/services/vnpay_provider.py). Adapter sandbox độc lập, không nối checkout/IPN. `pending_external` là yêu cầu hoàn tiền, không phải tiền đã hoàn. Merchant currency callback chưa rõ → **BLOCKED**; không suy diễn hoặc auto-settle.
5. Admin: [admin_dashboard.py](../backend/api/admin_dashboard.py), [AdminPage](../frontend/src/pages/admin/AdminPage.tsx), [AdminPayments](../frontend/src/pages/admin/AdminPayments.tsx). Admin hiện quyền rộng, có tạo user/đổi role, sản phẩm/kho/đơn/COD/audit/job. Kiểm chứng race last-admin/IDOR; không dựa vào UI guard. Biểu đồ doanh thu ngày cộng đơn không hủy, kể cả chưa thanh toán; `paid_revenue` khác.
6. AI/3D: [ai/api/router.py](../ai/api/router.py), [orchestrator.py](../backend/services/orchestrator.py), [image_tryon worker](../backend/workers/image_tryon.py), [garment3d/app.py](../backend/garment3d/app.py), [garment3d/repository.py](../backend/garment3d/repository.py). AI router có endpoint public; xem bảo vệ proxy/rate. Không nhầm fixture, heuristic, simulation, GPU thực hay output khoa học đã kiểm chứng.

## Database và invariant

Xem [models](../backend/db/models.py) và 14 migration `backend/db/migrations/versions/`. Commerce: users → carts/cart_items, addresses, orders/order_items/history, payments/events/refunds; products → variants → inventory movements; resource_owners liên kết logical ownership. Unique active cart/default address, idempotency user/order/payment, active/accepted payment và nonnegative money/stock là invariant quan trọng. Integer VND trong DB, decimal string API; không đổi sang JS Number cho tiền tùy tiện. Hệ tọa độ/đơn vị 3D: nội bộ mét, API số đo cm, Y-up/+Z forward khi contract yêu cầu.

## Bằng chứng và cảnh báo

- Lịch sử: 483 backend, 66 PostgreSQL, 25 frontend; browser COD và đăng nhập với môi trường test ở [báo cáo kiểm thử](../report/functional-audit-2026-12-11/bao-cao-kiem-thu.md). Đây là các lượt riêng và phần lớn trước các commit admin mới; không cộng các con số.
- Test admin 8/8 theo [báo cáo 12/12](bao-cao-hien-trang-thuong-mai-dien-tu.md); không có regression mới trong lượt tổng hợp. Google OAuth, SMTP, VNPay sandbox thật, staging HTTPS, UI browser E2E HEAD và CatVTON thực: UNVERIFIED/BLOCKED tương ứng.
- Cấu hình từ `.env.example`; **không đọc/hiển thị hoặc commit secret**, không gửi token/OTP/authorization code vào logs. Không tự chạy migration, ghi DB thực, deploy, push hoặc thay đổi quyền khi chưa có phạm vi cho phép. Startup backend có seed; dùng DB test cô lập cho thử nghiệm có ghi.
- Đọc [ACTIVE_CONTEXT.md](../.agents/memory/ACTIVE_CONTEXT.md) và các quy tắc có hiệu lực trước nhiệm vụ mới, nhưng ưu tiên yêu cầu trực tiếp của user. Trạng thái Git tại snapshot: HEAD `c42a06e`, ahead remote-tracking 3; tài liệu cũ và README mock-only có thể lỗi thời. Kiểm tra lại Git, source và evidence khi bắt đầu công việc mới.
- Ưu tiên: E2E/role/IDOR/concurrency và dashboard P0; merchant contract → sandbox IPN/replay → staging P0; vận chuyển, returns, RBAC/MFA/audit, ops/backup P1; UX, wishlist/reviews/coupon, performance và AI 3D validation P2.
