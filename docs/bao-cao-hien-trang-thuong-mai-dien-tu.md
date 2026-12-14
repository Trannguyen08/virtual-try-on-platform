# Báo cáo hiện trạng thương mại điện tử và phân quyền

**Ngày rà soát:** 12/12/2026\
**Nhánh / mã nguồn:** `feature/phase-1-ecommerce-core`, commit `c42a06e`; nhánh cục bộ đi trước remote 3 commit tại thời điểm khảo sát.\
**Phạm vi:** đối chiếu mã nguồn, các báo cáo/evidence có sẵn và chạy lại riêng test admin. Không kết luận toàn bộ tính năng đã nghiệm thu hoặc sẵn sàng bán hàng thật.

## 1. Đánh giá chung

Dự án đã có nền tảng cửa hàng và quy trình đặt hàng COD: sản phẩm/biến thể, tồn kho, giỏ hàng, địa chỉ, đơn hàng, tài khoản và trang quản trị. Đã có bảo vệ tính nhất quán checkout và thử nghiệm COD với dữ liệu riêng. Các chức năng quản trị mới đã được bổ sung sau báo cáo COD browser trước đó, vì vậy cần nghiệm thu lại hành trình trên giao diện hiện tại.

**Trạng thái chung: hoàn thành một phần, chưa đủ căn cứ đưa vào vận hành thương mại thực tế.** Thanh toán online VNPay, tích hợp vận chuyển, đối soát/hoàn tiền thực, xác nhận bảo mật và staging còn thiếu hoặc chưa được kiểm chứng.

## 2. Role và quyền hiện tại

Trong database chỉ có hai role tài khoản: `user` và `admin`. Khách chưa đăng nhập là trạng thái truy cập, không phải một role lưu trong database. Xem [UserRecord](../backend/db/models.py) và [kiểm tra quyền](../backend/api/dependencies.py).

| Đối tượng | Những gì đã có | Giới hạn cần lưu ý |
| --- | --- | --- |
| Khách chưa đăng nhập | Xem trang chủ, catalog và thông tin sản phẩm công khai; vào trang đăng ký/đăng nhập. | Muốn dùng giỏ/địa chỉ/đặt hàng phải đăng nhập. Chưa thấy checkout khách vãng lai. |
| `user` — khách hàng | Đăng ký, OTP, mật khẩu, Google OAuth, hồ sơ; giỏ hàng, địa chỉ, preview và đặt COD; xem đơn của mình, hủy khi trạng thái cho phép. | Email/OTP thật và Google thật sau đồng bộ giờ chưa được xác nhận lại trong phiên mới; không tự liên kết tài khoản bằng email trùng. |
| `admin` — quản trị | Quản lý sản phẩm/SKU/tồn kho, đơn và COD; xem đối soát và tạo yêu cầu hoàn tiền; quản lý user và role, xem audit, dashboard và giám sát job. | Là quyền quản trị chung rất rộng: không có phân quyền riêng cho kho, chăm sóc khách hàng, kế toán hay marketing. Các trang và API mới cần kiểm thử thực tế bổ sung. |

Backend lấy role và trạng thái từ bản ghi user trong database khi xác thực và dùng `require_admin` cho các API quản trị đã rà soát; thay đổi nhãn trên giao diện không tự cấp quyền. Admin có thể tạo user/admin, nâng hoặc hạ role, khóa/mở khóa tài khoản; API đổi role có kiểm tra không tự hạ quyền và kiểm tra còn admin hoạt động, đồng thời ghi audit. Xem [admin dashboard API](../backend/api/admin_dashboard.py) và [auth API](../backend/api/auth.py).

### Rủi ro phân quyền và vận hành

1. **Quyền admin quá rộng — ưu tiên cao:** một admin vừa sửa hàng, tồn kho, đơn, tiền, vừa tạo tài khoản và nâng quyền admin khác. Cần thiết kế ma trận quyền chi tiết theo công việc, nguyên tắc quyền tối thiểu và bảo vệ thao tác nhạy cảm bằng xác thực lại/MFA phù hợp.
2. **Tính liên tục của quyền quản trị:** đã có guard tự hạ quyền/admin cuối, nhưng cần kiểm thử đồng thời các thao tác đổi role/khóa tài khoản và bảo vệ trường hợp admin cuối, cùng quy trình khôi phục khi mất quyền. Không kết luận đã có lỗi race khi chưa tái hiện.
3. **Lịch sử và tính riêng tư:** cần rà soát toàn bộ endpoint theo quyền khách/user/admin, thử truy cập chéo user, ghi audit đầy đủ cho thao tác nhạy cảm, bảo vệ dữ liệu cá nhân và kiểm tra cấp quyền sau khi khóa/đổi role. Không được chỉ dựa vào ẩn nút trên frontend.
4. **Nhân sự bán hàng thực tế:** vai trò kho, xử lý đơn, tài chính, CSKH và quản lý hiện là đề xuất nghiệp vụ, không phải role đã có. Không tự cấp toàn quyền admin cho họ khi chưa thiết kế quyền tương ứng.

## 3. Chức năng cửa hàng

| Nhóm | Đã có trong mã nguồn | Phần thiếu / cần kiểm chứng |
| --- | --- | --- |
| Catalog | Danh sách sản phẩm, chi tiết, biến thể size/màu và giá; trang catalog có tìm kiếm/lọc. Admin có thêm/sửa, bật/tắt sản phẩm, upload ảnh và size chart. | Cần nghiệm thu hiển thị, giá, tồn kho và ảnh trên dữ liệu thực. Tìm kiếm ở catalog frontend hiện lọc danh sách đã tải; cần đánh giá phân trang/tìm kiếm phía server cho danh mục lớn. |
| Yêu thích | Có nút yêu thích. | Lưu tại `localStorage` của trình duyệt, có danh sách mặc định; chưa phải wishlist đồng bộ theo tài khoản/thiết bị. Xem [favoriteStorage](../frontend/src/services/favoriteStorage.ts). |
| Giỏ hàng và địa chỉ | Giỏ theo user, thêm/sửa/xóa, cảnh báo giá/kho thay đổi; sổ địa chỉ và địa chỉ mặc định. | Cần kiểm tra browser E2E sau redesign và các tình huống đa thiết bị; giỏ hàng không phải cơ chế giữ hàng dài hạn. |
| Checkout và đơn hàng | Backend tính tiền, preview, kiểm tra `cart_snapshot`, idempotency và tra đơn theo key; lưu snapshot, cập nhật tồn kho trong transaction; user xem/hủy đơn theo điều kiện. | Cần nghiệm thu hành trình hiện tại trên browser; contract client cũ phải gọi preview và gửi snapshot. Không nhận giá do client tự quyết định. |
| COD | Tạo payment COD chưa thu; admin xác nhận đã thu khi đơn delivered, có audit. | Cần quy trình kiểm soát bằng chứng thu tiền và đối soát với đơn vị giao hàng; xác nhận thủ công không chứng minh tiền đã về. |
| Trạng thái đơn | API có `pending → confirmed → packing → shipping → delivered`, kèm hủy theo điều kiện. Admin UI mới có nút chuyển trạng thái, hủy và tạo yêu cầu refund. | Cần chạy lại browser E2E cho UI hiện tại; báo cáo browser cũ dùng API chuyển trạng thái nên không chứng minh UI mới. |
| Giá, giảm giá và phí vận chuyển | Tiền được chuẩn hóa integer/decimal string; đơn có phí giao hàng theo cấu hình. | Checkout hiện đặt giảm giá bằng 0; chưa thấy quy trình coupon/khuyến mãi hoàn chỉnh hay tính phí theo hãng vận chuyển. |
| Vận chuyển | Có trạng thái đơn và snapshot địa chỉ. | Chưa thấy tích hợp hãng vận chuyển, tạo vận đơn, tracking, COD carrier reconciliation, giao thất bại/hoàn hàng hoàn chỉnh. |
| Đánh giá và CSKH | Có hồ sơ và các luồng tài khoản; có thành phần chatbot phục vụ trải nghiệm. | Chưa thấy luồng đánh giá sản phẩm đã mua, đổi/trả, khiếu nại hoặc ticket CSKH hoàn chỉnh; cần xác định quy trình và chính sách trước khi triển khai. |

## 4. Thanh toán, hoàn tiền và đối soát

- Checkout hiện tạo đơn với `payment_method="cod"`. Payment attempts, payment events, deadline và hàng đợi cần đối soát đã có thành phần backend; không đồng nghĩa với cổng online đang hoạt động.
- Adapter VNPay sandbox độc lập có tạo URL và kiểm tra chữ ký callback trong test, nhưng chưa nối vào checkout/IPN. Chưa có kết quả giao dịch sandbox thật, QUERYDR hoặc provider refund. Currency trong callback thiếu trường theo ví dụ tài liệu; merchant contract chưa rõ và người dùng đã yêu cầu ghi **BLOCKED**. Cần xác nhận với VNPay trước khi tự động ghi nhận thanh toán.
- Giao diện/API admin tạo **yêu cầu** hoàn tiền; trạng thái `pending_external` không chứng minh tiền đã hoàn về khách. Cần xử lý provider, idempotency, callback, đối soát, sự cố và quy trình duyệt thực tế.
- Worker deadline/đơn chưa rõ kết quả giữ trạng thái chờ đối soát; cần cấu hình, giám sát, cảnh báo và runbook, không suy ra các worker đang chạy thường xuyên.

Nguồn: [order service](../backend/services/orders.py), [payment routes](../backend/api/orders.py), [VNPay adapter](../backend/services/vnpay_provider.py), [evidence tài liệu VNPay](../report/phase1-evidence/full-acceptance/vnpay-documentation.md).

## 5. Trang quản trị: điểm đã có và thiếu sót

- Có dashboard, sản phẩm/size chart, biến thể/SKU và tồn kho, đơn/COD/refund request, user/role, audit và job AI/3D trong [AdminPage](../frontend/src/pages/admin/AdminPage.tsx) và các trang con. Backend có lọc/phân trang ở nhiều danh sách và ghi audit cho nhiều thao tác.
- **Số liệu có thể gây hiểu nhầm:** `paid_revenue` tính theo đơn đã trả, trong khi `daily_series.revenue` và doanh số top sản phẩm cộng các đơn *chưa hủy*, kể cả chưa trả. UI gắn nhãn biểu đồ là “doanh thu theo ngày”. Nên thống nhất định nghĩa GMV/doanh thu đã thu, thời điểm ghi nhận và hoàn tiền trước khi dùng cho báo cáo tài chính. Xem [tính analytics](../backend/api/admin_dashboard.py) và [giao diện dashboard](../frontend/src/pages/admin/AdminPage.tsx).
- Analytics hiện tải toàn bộ đơn vào bộ nhớ để tổng hợp; cần đánh giá hiệu năng và phân trang/tổng hợp ở database khi dữ liệu lớn. Phép chuyển doanh thu sang `Number` để vẽ biểu đồ cũng cần kiểm tra độ chính xác với số tiền lớn.
- Ảnh sản phẩm upload lưu ở thư mục asset của backend. Cần kiểm tra backup, quyền truy cập, dung lượng, phân phối ảnh và shared storage nếu chạy nhiều instance.
- Admin có thao tác retry/cancel job `image_tryon`; cần nghiệm thu hành vi worker đang chạy, cạnh tranh trạng thái và quyền thao tác trước vận hành.

## 6. Kiểm thử và bằng chứng

| Nội dung | Bằng chứng và giới hạn |
| --- | --- |
| Admin hiện tại | Chạy `pytest tests/unit/backend/test_admin_dashboard.py -q` ngày 12/12/2026: **8/8 pass**. Bao gồm RBAC cơ bản, analytics/jobs, product CRUD, tồn kho, role guard, upload, job ops, tạo user. Đây là test tự động, không thay thế browser/E2E hoặc kiểm thử đồng thời trên PostgreSQL. |
| Backend và frontend trước các commit admin mới | [Báo cáo 11/12](../report/functional-audit-2026-12-11/bao-cao-kiem-thu.md) ghi backend **483 pass**, PostgreSQL checkout/payment **66 pass**, frontend **25 pass** và build thành công. Các kết quả thuộc thời điểm trước các commit admin `72fceb4`, `a3ca732`, `c42a06e`; không khẳng định là regression mới nhất. |
| COD browser | [Evidence COD](../report/phase1-evidence/full-acceptance/browser-cod-report.md) dùng PostgreSQL và tài khoản tổng hợp; chạy trước redesign/admin hiện tại. Có thử các tình huống retry/two-tab riêng. |
| Google OAuth | Đã từng có xác nhận user đăng nhập thật ở lượt cũ; sau lỗi đồng hồ và thay đổi gần đây, chưa có xác nhận thành công mới. Đồng hồ máy đã được chỉnh; không suy ra Google E2E hiện tại PASS. |
| VNPay/staging | Chưa có giao dịch VNPay sandbox thật hoặc nghiệm thu staging HTTPS trong evidence đã đối chiếu. **BLOCKED/NOT TESTED**, không lấy test mock làm bằng chứng nhà cung cấp. |

Không chạy lại toàn bộ regression, browser matrix hoặc kiểm thử nhà cung cấp trong đợt viết báo cáo này.

## 7. Thứ tự ưu tiên đề xuất

1. **P0 — giữ an toàn và chốt phạm vi MVP:** xác nhận đồng hồ/tài khoản Google; chạy browser E2E lại cho khách và admin hiện tại; kiểm tra truy cập chéo, phân quyền, role guard và kiểm thử đồng thời trên PostgreSQL; định nghĩa rõ COD chưa phải xác nhận đã thu thực.
2. **P0 — thanh toán online:** xác nhận contract merchant VNPay, cấu hình sandbox an toàn và HTTPS, hoàn thiện checkout/IPN/return, xác minh chữ ký/số tiền/currency/idempotency, rồi kiểm tra giao dịch thật và replay; chỉ bật sau nghiệm thu.
3. **P1 — nghiệp vụ bán hàng:** quy trình vận chuyển/tracking/COD, đối soát, hoàn tiền/đổi trả, thông báo khách và xử lý khiếu nại; phân loại rõ thao tác admin và nhật ký.
4. **P1 — phân quyền và dashboard:** thiết kế role theo nhiệm vụ, quyền tối thiểu, MFA/xác thực lại cho thao tác nhạy cảm; sửa định nghĩa chỉ số GMV/doanh thu và kiểm tra số tiền lớn.
5. **P2 — hoàn thiện trải nghiệm và vận hành:** wishlist theo tài khoản, đánh giá mua hàng, coupon theo chính sách; tối ưu catalog/dashboard, ảnh, backup, observability, accessibility, responsive và nghiệm thu nhiều trình duyệt.

Các ưu tiên là đề xuất dựa trên mã nguồn và bằng chứng đã đọc; cần chốt mục tiêu kinh doanh và kiểm thử trước khi coi từng hạng mục hoàn thành.
