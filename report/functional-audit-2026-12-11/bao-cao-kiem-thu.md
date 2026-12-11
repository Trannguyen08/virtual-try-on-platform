# Báo cáo kiểm thử chức năng — 11/12/2026

## Phạm vi và môi trường

- Kiểm tra trên nhánh `feature/phase-1-ecommerce-core` sau đợt thiết kế lại giao diện; working tree sạch tại thời điểm bắt đầu.
- Kiểm thử backend dùng môi trường test; các ca PostgreSQL và đăng nhập trình duyệt dùng database test riêng. Không tạo đơn hoặc tài khoản trong database chính.
- Đăng nhập trình duyệt chạy Edge headless với tài khoản tổng hợp, backend và frontend thật ở localhost. Không thử thông tin đăng nhập của người dùng thật.

## Kết quả thực tế

| Khu vực | Kết quả | Giới hạn |
| --- | --- | --- |
| Backend regression | **483 pass, 0 fail, 0 skip**, gồm 57 ca auth/Redis, 6 ca security auth, các test unit, integration, E2E mock và performance. [XML](backend.xml), [log](backend.log). | Test tự động không tương đương nghiệm thu mọi luồng người dùng hoặc dịch vụ thật. |
| Đăng nhập mật khẩu trên trình duyệt | **PASS** sai mật khẩu, đăng nhập đúng, reload giữ phiên, mở route hồ sơ, đăng xuất và reload vẫn đăng xuất. [Kết quả](browser-login.md). | Tài khoản test; chỉ xác nhận route hồ sơ mở được, chưa kiểm tra đầy đủ mọi trường và thao tác hồ sơ. |
| PostgreSQL checkout/payment | **66 pass**, gồm cart snapshot, checkout, order, payment attempts, deadline và refund request. [XML](postgres.xml), [log](postgres.log). | Database PostgreSQL test riêng; không chứng minh thanh toán với VNPay thật. |
| Frontend | **25 pass**, [XML](frontend.xml); build TypeScript/Vite thành công, [log](build.log). | Build cảnh báo chunk Three.js lớn hơn 500 kB; không phải lỗi build. |

Lượt chạy browser đầu không khởi động được do thiếu `PYTHONPATH`; đã giữ [log](browser-login-first-attempt.log), cấu hình lại đường dẫn import và chạy lại thành công. Hai cảnh báo trong backend regression là cảnh báo thư viện trong môi trường test; xem log để đối chiếu.

## Những chức năng đã có bằng chứng nhưng chưa thể kết luận toàn diện

- Các test xác thực bao gồm API đăng nhập, đăng ký, trạng thái tài khoản, refresh/logout, phân quyền và OAuth trong các tình huống tự động/giả lập. Google OAuth thật đã được người dùng xác nhận ở lượt trước, nhưng **chưa chạy lại trong đợt kiểm thử giao diện hiện tại**.
- Các test khác kiểm tra sản phẩm, giỏ hàng, địa chỉ, đơn hàng, COD, payment state, bảo mật, body/garment/fit và pipeline giả lập tùy từng test. Không suy ra mọi chức năng tương ứng đã được kiểm thử đầu cuối với dữ liệu thật.
- COD browser E2E đã có [bằng chứng trước redesign](../phase1-evidence/full-acceptance/browser-cod-report.md); chưa chạy lại toàn bộ quy trình mua hàng trên browser sau redesign. Giao diện admin trước đây cần API để chuyển trạng thái đơn trước khi xác nhận thu COD.

## Phần thiếu và rủi ro cần xử lý

1. **VNPay và thanh toán online: BLOCKED.** Contract currency trong callback chưa được merchant xác nhận theo yêu cầu trước của người dùng. Adapter sandbox độc lập chưa nối checkout/IPN; chưa có giao dịch sandbox, QUERYDR, provider refund hoặc đối soát thật.
2. **Staging HTTPS: chưa nghiệm thu.** Cần chạy với cấu hình merchant hợp lệ và kiểm tra HTTPS, IPN, cookie, proxy và log; không dùng kết quả localhost thay thế.
3. **Google OAuth, OTP/email và khôi phục mật khẩu thật:** chưa kiểm tra dịch vụ bên ngoài trong lượt này. Cần tài khoản test và hộp thư test khi người dùng sẵn sàng; không gửi mật khẩu, mã OTP hay token vào báo cáo.
4. **Browser E2E sau redesign:** cần chạy đầy đủ catalog → giỏ → địa chỉ → COD → admin, cùng các tình huống lỗi, responsive và accessibility trên nhiều trình duyệt. Lượt này chỉ chạy browser đăng nhập.
5. **Tính năng thử đồ và AI thực:** các test mock/unit không chứng minh chất lượng mô hình, GPU, camera hoặc kết quả AR trên thiết bị thật. Cần nghiệm thu riêng với ảnh, phần cứng và quyền camera phù hợp.
6. **Frontend bundle:** chunk `vendor-three` khoảng 968 kB trước gzip trong build hiện tại; xem xét tối ưu và đo hiệu năng tải trên thiết bị thực.

Không có thay đổi code, migration database chính, push hoặc merge trong đợt kiểm thử này.

## Bổ sung — sửa lỗi Google OAuth sau kiểm thử

- Đã ghi nhận lỗi `ImmatureSignatureError` khi backend xác minh ID token thật. Đã giới hạn dung sai 10 giây cho thời điểm `iat`; `exp`, `nbf`, chữ ký và các claim khác vẫn được kiểm tra. Không ghi token hay thông tin tài khoản vào log chẩn đoán.
- [48 test auth/OAuth](google-clock-skew.xml) PASS, bao gồm callback với token ký giả lập, refresh, lệch giờ nhỏ/lớn, token hết hạn và `nbf` tương lai. Đây không phải giao dịch Google thật sau sửa: chưa có xác nhận đăng nhập bằng tài khoản thật trên bản sửa.
- Backend đã khởi động lại với mã mới; `/health` và frontend trả HTTP 200. Không migration database chính, push hoặc merge.
