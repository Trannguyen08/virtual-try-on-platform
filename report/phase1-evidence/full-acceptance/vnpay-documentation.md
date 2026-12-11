# VNPay PAY — tài liệu đối chiếu ngày 2026-12-11

- [Tài liệu kết nối PAY](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html), API 2.1.0: sandbox redirect GET tại `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html`; VND nhân 100; timestamp GMT+7; `vnp_ExpireDate` và `vnp_ReturnUrl` bắt buộc; IPN GET/HTTPS.
- [Tài liệu chuyển đổi checksum](https://sandbox.vnpayment.vn/apis/docs/chuyen-doi-thuat-toan/changeTypeHash.html): sắp xếp tham số, URL encoding và HMAC-SHA512 cho 2.1.0.
- [QUERYDR/REFUND](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html): có API truy vấn và hoàn tiền; contract checksum response khác PAY redirect. Chưa có tích hợp query/refund trong source.
- [FAQ](https://sandbox.vnpayment.vn/apis/docs/faqs/): mức thanh toán tối thiểu 5.000 VND; return URL là giao diện khách hàng, IPN dùng cập nhật server.

Tài liệu PAY mô tả `vnp_CurrCode` ở request nhưng ví dụ IPN không có trường này. Bản [đặc tả PDF 2.1.0](https://sandbox.vnpayment.vn/apis/files/VNPAY%20Payment%20Gateway_Techspec%202.1.0-VN.pdf) cũ mô tả request hỗ trợ VND/USD, còn trang PAY hiện ghi chỉ VND. Chưa có xác nhận contract merchant cho việc xác minh currency trên callback; không tự suy ra trường vắng mặt chứng minh currency. Không có merchant credentials/HTTPS callback được cung cấp trong lượt này. Chưa có giao dịch sandbox thật.
