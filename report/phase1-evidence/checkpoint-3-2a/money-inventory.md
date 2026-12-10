# Money inventory — Checkpoint 3.2A

VND: database BIGINT, Python int, API decimal integer string, TypeScript string/BigInt. JSON contract thay đổi từ number sang string; consumer bên ngoài cần cập nhật trước khi deploy.

| Field | Database | API | Consumer |
|---|---|---|---|
| Product price, original_price | BIGINT sau 0009 | decimal string / null | catalog, product detail, showroom, try-on |
| Variant price_override, effective price | BIGINT / derived | decimal string / null; admin request decimal string | variant/inventory API |
| Cart added_unit_price | BIGINT | decimal string | shopping client |
| Cart unit_price, subtotal, total | derived Python int | decimal string | shopping client |
| Order item unit_price, subtotal | BIGINT | decimal string | orders client |
| Order subtotal, shipping_fee, discount_amount, total_amount | BIGINT | decimal string | orders client |
| Checkout preview monetary fields | derived Python int | decimal string | orders client |

Không tìm thấy admin product/revenue API có trường tiền riêng; admin inventory response dùng serializer variant. Quantity và stock giữ integer.
