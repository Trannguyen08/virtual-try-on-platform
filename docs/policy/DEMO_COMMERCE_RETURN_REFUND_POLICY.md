# ĐỀ XUẤT CHÍNH SÁCH ĐỔI TRẢ, PHÂN BỔ VOUCHER & HOÀN TIỀN THỦ CÔNG (COD)

> [!WARNING]
> **TRẠNG THÁI: DEMO POLICY / CHƯA PHÊ DUYỆT CHÍNH THỨC (PROPOSED TECHNICAL DEMO POLICY — UNAPPROVED FOR COMMERCIAL USE)**
> Tài liệu này ghi nhận các quy tắc nghiệp vụ kỹ thuật đang áp dụng phục vụ **Demo Đồ án / Nghiệm thu Kỹ thuật Phase 5A–5C** trên Virtual Try-On Platform & E-Commerce.
> **Đây KHÔNG phải chính sách thương mại/kế toán đã được doanh nghiệp phê duyệt.** Trước khi vận hành kinh doanh thật, bộ phận Kinh doanh, Tài chính – Kế toán và Pháp chế bắt buộc phải rà soát và ký duyệt chính thức.

---

## 1. Thời hạn & Điều kiện Yêu cầu Trả hàng (`Return Window`)

1. **Thời hạn mặc định (Demo):** **30 ngày** kể từ thời điểm đơn hàng chuyển sang trạng thái `delivered` được ghi nhận hợp lệ trong `order_status_history` (cấu hình qua biến môi trường `RETURN_WINDOW_DAYS`, giới hạn kỹ thuật `1..3650` ngày).
2. **Nguyên tắc xác định mốc thời gian:**
   - Chỉ căn cứ trên mốc `MAX(created_at)` của sự kiện `new_status = 'delivered'` trong `order_status_history`.
   - Không sử dụng `orders.updated_at` vì các thao tác xác nhận thanh toán COD thay đổi trường này.
   - Nếu đơn hàng chưa ở trạng thái `delivered`, thiếu lịch sử giao hàng hợp lệ, mốc giao nằm ở tương lai, hoặc thời điểm hiện tại `>= deadline`, yêu cầu trả hàng bị từ chối (`409 RETURN_NOT_ELIGIBLE` / `RETURN_DELIVERY_UNVERIFIED` / `RETURN_WINDOW_EXPIRED`).
3. **Snapshot Chính sách:** Tại thời điểm khách gửi yêu cầu trả hàng thành công, hệ thống lưu bất biến `policy_snapshot` (`window_days`, `deadline`, `voucher_policy`, `shipping_fee_refundable`) trên bản ghi `return_requests`. Các lượt retry cùng `Idempotency-Key` luôn bảo toàn kết quả cũ ngay cả khi cấu hình hệ thống thay đổi sau đó.

---

## 2. Trả hàng Một phần & Toàn bộ (`Partial & Full Returns`)

1. **Phạm vi số lượng:** Khách hàng có thể tạo một hoặc nhiều yêu cầu trả hàng trên cùng một đơn hàng đã giao, miễn là tổng số lượng yêu cầu đang hoạt động (`status NOT IN ('rejected', 'cancelled')`) của từng dòng sản phẩm (`order_item_id`) không vượt quá số lượng đã mua (`order_items.quantity`).
2. **Khóa đồng thời:** Mọi thao tác tạo/hủy/duyệt yêu cầu trả hàng đều khóa dòng `orders` (`SELECT ... FOR UPDATE`) để ngăn hai yêu cầu song song đặt giữ chỗ vượt số lượng đã mua.
3. **Hủy yêu cầu của khách & Từ chối của quản trị:**
   - Khách hàng chỉ được hủy khi yêu cầu còn ở trạng thái `requested` (`POST /api/v1/returns/{id}/cancel`, bắt buộc nhập lý do).
   - Khi yêu cầu chuyển sang `cancelled` hoặc `rejected`, hạn mức số lượng sản phẩm trên `order_item` được giải phóng để khách có thể gửi lại yêu cầu mới nếu còn trong hạn 30 ngày.

---

## 3. Kiểm định Kho theo Từng Dòng Sản phẩm (`Sellable / Damaged / Rejected`)

Sau khi kho xác nhận đã nhận kiện hàng hoàn (`POST /api/v1/admin/returns/{id}/receive` với `restock=false`), nhân viên kho bắt buộc kiểm định **từng dòng sản phẩm** (`POST /api/v1/admin/returns/{id}/items/{item_id}/inspection`) và phân loại đủ `sellable + damaged + rejected == quantity`:

| Phân loại | Xử lý Tồn kho (`product_variants` & `inventory_movements`) | Quyền lợi Đề nghị Hoàn tiền (Demo Policy) |
| --- | --- | --- |
| **`sellable`** *(Còn nguyên vẹn, bán lại được)* | **Nhập lại tồn kho bán (`+sellable`)** đúng 1 lần trong cùng transaction, ghi `InventoryMovementRecord` (`reason = return:<id>:restock`). | **Đủ điều kiện** tính vào giá trị đề nghị hoàn tiền. |
| **`damaged`** *(Lỗi/hỏng xác nhận thuộc phạm vi chấp nhận đổi trả)* | **KHÔNG nhập lại tồn kho bán** (`+0` vào `product_variants`, tránh bán nhầm hàng lỗi cho khách sau). | **Đủ điều kiện** tính vào giá trị đề nghị hoàn tiền theo Demo Policy. |
| **`rejected`** *(Không đạt điều kiện hoàn trả / vi phạm quy định sử dụng)* | **KHÔNG nhập lại tồn kho bán** (`+0`). | **KHÔNG đủ điều kiện** hoàn tiền (`0 ₫`). |

- **Tính bất biến của kiểm định:** Kết quả kiểm định một dòng sản phẩm là bất biến (`manual`). Gửi lại đúng số lượng và ghi chú cũ là idempotent; gửi kết quả khác bị từ chối `409 ITEM_ALREADY_INSPECTED`.
- **Điều kiện chuyển bước tài chính:** Chỉ khi **100% các dòng sản phẩm** trong phiếu trả hàng đã được kiểm định (`return_requests.status = 'inspected'`) và tổng số tiền hợp lệ `> 0`, quản trị viên mới được phép tạo yêu cầu giữ hạn mức hoàn tiền (`POST /api/v1/admin/returns/{id}/refund`).

---

## 4. Phân bổ Giảm giá Voucher khi Hoàn Một phần (`Pro-rata Integer VND`)

1. **Nguyên tắc giữ nguyên ưu đãi gốc:** Hệ thống giữ nguyên `promotion_snapshot` của đơn hàng và **không tự động khôi phục lượt dùng voucher** (`voucher_redemptions`) khi trả hàng một phần hoặc toàn bộ.
2. **Công thức phân bổ theo tỷ lệ số nguyên VND (Làm tròn xuống — Floor Division):**
   - Bước 1 — Giá trị hoàn tối đa của dòng trả hàng `item` (khi tạo phiếu trả):
     `item_refund_cap = (order_item.unit_price * returned_qty * max(0, order.subtotal - order.discount_amount)) // order.subtotal`
   - Bước 2 — Giá trị đủ điều kiện đề nghị hoàn sau kiểm định:
     `eligible_refund_amount = (item_refund_cap * (sellable_qty + damaged_qty)) // returned_qty`
3. **Tính chất an toàn tài chính:** Nhờ phép chia nguyên làm tròn xuống (`//`) và kiểm tra trần `SUM(refunds WHERE status != 'rejected') <= payment.amount`, tổng các khoản hoàn thành phần không bao giờ vượt số tiền thực thu từ khách hàng. *(Lưu ý: Xử lý phần dư vài đồng VND do làm tròn xuống cần bộ phận Kế toán chốt quy ước trước khi vận hành thương mại).*

---

## 5. Quy tắc Phí Vận chuyển (`Shipping Fee Rule`)

- Trong phạm vi **Demo Policy** hiện tại: `shipping_fee_refundable = false`.
- Phí vận chuyển ban đầu (`orders.shipping_fee`) không được tự động cộng vào số tiền hoàn tự động từ phiếu trả hàng (`request_return_refund` chỉ tính trên giá trị hàng hóa sau chiết khấu voucher).
- Trường hợp đặc biệt cần hỗ trợ thêm chi phí cho khách (trong phạm vi không vượt tổng tiền COD đã thu `payment.amount`), quản trị viên có quyền `payments.write` chỉ có thể tạo yêu cầu hoàn tiền nội bộ thủ công kèm lý do giải trình rõ ràng, chịu cùng trần kiểm soát `reserved <= payment.amount`.

---

## 6. Quy trình Hoàn tiền Thủ công & Chứng từ Chưa Xác minh (`Manual Evidence`)

1. **Luồng trạng thái nội bộ (chỉ áp dụng cho đơn COD đã xác nhận thu tiền `paid`):**
   - `pending_external` *(Giữ hạn mức hoàn ban đầu)* → `approved` hoặc `rejected` *(quyền `refund.approve`)*
   - `approved` → `processing` *(quyền `refund.process`)*
   - `processing` → `requires_reconciliation` *(qua ghi nhận chứng từ thủ công hoặc chuyển đối soát, quyền `refund.reconcile`)* hoặc `failed` *(quyền `refund.process`)*
   - `failed` → `requires_reconciliation` *(quyền `refund.reconcile`)*
2. **Giữ chỗ hạn mức (`Reservation Invariant`):**
   - Chỉ duy nhất trạng thái `rejected` giải phóng hạn mức hoàn tiền.
   - Mọi trạng thái còn lại (`pending_external`, `approved`, `processing`, `failed`, `requires_reconciliation`) đều giữ hạn mức để ngăn hoàn tiền trùng lặp khi giao dịch bên ngoài chưa ngã ngũ.
   - Không trừ tiền hoàn chưa xác minh vào `paid_revenue`; không đổi `orders.payment_status` hay `payments.status` khỏi `'paid'`.
3. **Phân tách Trách nhiệm & Bảo mật Mã Chứng từ (`Separation of Duties & Reference Hashing`):**
   - Người ghi nhận chứng từ chuyển khoản thủ công (`POST /api/v1/admin/refunds/{id}/manual-evidence`) **bắt buộc phải là một tài khoản quản trị độc lập khác với người đã duyệt (`approved`)** yêu cầu hoàn tiền đó (`403 INDEPENDENT_ACTOR_REQUIRED`).
   - Không nhập số tài khoản ngân hàng hoặc thông tin định danh cá nhân (PII) vào ô mã chứng từ; hệ thống chỉ lưu băm một chiều SHA-256 (`reference_hash`) và không bao giờ hiển thị lại mã gốc trên API, giao diện, nhật ký audit hay log máy chủ.
4. **Giới hạn Cứng của Demo (`No Unverified Completion`):**
   - Chứng từ do nhân sự nội bộ nhập chỉ mang trạng thái **`manual_recorded_unverified`** và đưa yêu cầu về **`requires_reconciliation`**.
   - **Trạng thái `completed` và chỉ số `net_revenue` bị khóa hoàn toàn** cho tới khi có kênh xác minh độc lập từ ngân hàng/cổng thanh toán và chính sách tài chính chính thức được phê duyệt.
