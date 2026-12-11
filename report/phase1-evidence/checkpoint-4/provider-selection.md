# Provider selection ? Checkpoint 4

VNPay is the preferred single candidate, in accordance with the task. Its official documentation describes a sandbox payment flow, return URL, IPN, VND amount multiplied by 100 and HMAC-SHA512 for version 2.1.0. Its API documentation also describes transaction query and refund. MoMo also documents its sandbox, signed payment notification and transaction operations, but a second provider is not being introduced.

- [VNPay payment and IPN](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html)
- [VNPay signature change](https://sandbox.vnpayment.vn/apis/docs/chuyen-doi-thuat-toan/changeTypeHash.html)
- [VNPay query and refund](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html)
- [MoMo one-time payments](https://developers.momo.vn/v3/vi/docs/payment/api/wallet/onetime/)

Selection is design research only: no VNPay adapter, signature verification, online checkout, return route, IPN, query, expiry worker or refund integration has been implemented or accepted. Do not enable online payments or infer a working integration from these links.
