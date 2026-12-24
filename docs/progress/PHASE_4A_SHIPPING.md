# Phase 4A — Shipping

Ngày 13/12/2026. Branch `feature/phase-1-ecommerce-core`, HEAD `c42a06e`. Working tree đã chứa thay đổi chưa commit của các phase trước, bao gồm voucher Phase 3; tiếp tục giữ nguyên. **Trạng thái: PARTIAL**, cần nghiệm thu browser, xử lý nghiệp vụ hoàn hàng và đối soát với carrier thật trước khi triển khai thực tế.

## Audit trước thay đổi

- `backend/services/orders.py`: trạng thái đơn `pending → confirmed → packing → shipping → delivered`; hủy trước đây chỉ đến packing và hoàn kho trong transaction. `backend/db/models.py` có snapshot phí giao và địa chỉ, chưa có vận đơn hoặc lịch sử vận chuyển riêng.
- `confirm_cod` yêu cầu order delivered, COD unpaid, kiểm tra tiền VND và ghi payment/audit. Đây là xác nhận thu thủ công, chưa phải đối soát tiền carrier chuyển về.
- Phase 2 có permission `orders.read/write`, `payments.write`; khách xem order theo `user_id`. Phase 3 chưa hoàn tất, migration voucher `20261213_0015` đang có trong working tree.

## Thực hiện

- `shipments`, `shipment_events`, `carrier_cod_reconciliations`: migration `20261213_0016` nối tiếp migration voucher 0015, lưu mã carrier, tracking number, phí thực tế nguyên VND và lịch sử. Một order hiện chỉ có một shipment; `(carrier, tracking_number)` là unique.
- Tracking thủ công: `created → in_transit → delivery_failed → in_transit` khi giao lại; có thể `in_transit/delivery_failed/delivered → returning → returned`. Có thể `created → voided` trước khi order được bàn giao. Mỗi thay đổi có sự kiện và audit. Nội dung ghi chú sự kiện được hiển thị cho khách, không nhập dữ liệu nhạy cảm.
- Trạng thái shipment độc lập với order. Khi đã có shipment, order chỉ được đánh dấu delivered sau khi shipment delivered; đơn chưa giao không được hủy khi shipment đang hoạt động. Đơn `shipping` chỉ được hủy sau shipment `returned`, với các kiểm tra thanh toán và hoàn kho hiện có. Trước bàn giao có thể void shipment để hủy đơn. Các đơn cũ không có shipment giữ luồng delivered như trước.
- Khách xem shipment của đơn mình; admin xem/tạo/cập nhật bằng `orders.read/write`. UI thêm panel vào chi tiết đơn khách và admin; không thêm role. Panel admin dùng `payments.write` để ghi nhận đối soát COD.
- Đối soát COD **thủ công** yêu cầu shipment và order delivered, COD đã được xác nhận paid, số tiền bằng tổng đơn, reference chưa dùng; cùng reference và amount có thể gửi lại an toàn. Ghi nhận này là xác nhận của nhân viên, không chứng minh carrier đã thực sự chuyển tiền. Không tự đổi payment state hoặc gọi carrier. Chưa hỗ trợ đối soát số tiền thực nhận sau phí, sai lệch, nhiều đợt chuyển, điều chỉnh hay tra cứu lịch sử đối soát trên UI sau reload.
- `ShippingProvider` trong `backend/services/shipping.py` là interface, chưa có adapter, credentials, webhook, kết nối hoặc giao dịch với carrier thật.

## API

| Method / endpoint | Quyền | Ý nghĩa |
| --- | --- | --- |
| `GET /api/v1/orders/{id}/shipment` | Chủ đơn | Lấy tracking, `data: null` nếu chưa có vận đơn; đơn người khác trả 404. |
| `GET /api/v1/admin/orders/{id}/shipment` | `orders.read` | Xem vận đơn. |
| `POST /api/v1/admin/orders/{id}/shipment` | `orders.write` | Tạo vận đơn thủ công; `carrier`, `tracking_number`, `shipping_fee` dạng chuỗi số VND. |
| `POST /api/v1/admin/shipments/{id}/events` | `orders.write` | Ghi chuyển trạng thái và ghi chú cho khách. |
| `POST /api/v1/admin/shipments/{id}/cod-reconciliation` | `payments.write` | Ghi reference và amount nguyên VND cho đối soát thủ công. |

## Kiểm thử

| Kiểm tra | Kết quả |
| --- | --- |
| PostgreSQL test cô lập: `python -m pytest tests/integration/test_shipping.py tests/integration/test_orders.py tests/integration/test_vouchers.py -q` | PASS 23 tests; fixture tạo schema test, chạy Alembic head rồi xóa schema test. |
| Frontend: `npm run test:run -- src/components/commerce/ShipmentPanel.test.tsx src/pages/admin/AdminPayments.test.tsx src/pages/commerce/CommercePage.test.tsx` | PASS 10 tests. |
| Frontend `npm run build` | PASS (TypeScript và Vite); Vite cảnh báo chunk lớn hơn 500 kB. |
| Browser E2E shipment, carrier thật, webhook, đối soát file/sao kê thực và migration downgrade có dữ liệu | NOT TESTED/BLOCKED. |

## Giới hạn và rủi ro

1. Đây là vận hành thủ công: không có thông tin carrier tự động, bằng chứng giao, SLA, đối chiếu webhook hay xác minh settlement. Carrier thực chỉ tích hợp sau khi có credentials và contract.
2. Hoàn hàng sau giao chỉ đổi tracking; không tự hoàn tiền, không tự đổi trạng thái order hoặc nhập kho. Hàng trả cần được kiểm nhận và xử lý tài chính qua quy trình riêng; chưa có UI/workflow đầy đủ cho điều này.
3. Một shipment/order, không chia kiện hoặc tạo vận đơn thay thế sau void/returned. Khi có cạnh tranh tạo, một yêu cầu thành công, yêu cầu khác bị từ chối. Event retry sau mất response có thể trả 409; cần tải lại trạng thái trước khi thao tác lại.
4. Đối soát thủ công giả định carrier chuyển đúng toàn bộ tổng đơn; không áp dụng như một hệ thống đối soát carrier thực khi số tiền có phí hoặc điều chỉnh.
5. Chưa kiểm thử browser E2E, màn hình đối soát lại sau reload, migrations downgrade có dữ liệu, concurrency giữa cập nhật trạng thái và các workflow tài chính khác; không tuyên bố production-ready.

## Migration và rollback

Không chạy migration trên DB thực. Trước khi triển khai cần backup, review cả migration 0015 chưa commit và 0016, thử upgrade trên bản sao cô lập, xác nhận nghiệp vụ và theo dõi sau triển khai. Downgrade 0016 cố ý từ chối khi có shipment để tránh mất lịch sử và đối soát; cần kế hoạch lưu trữ/di chuyển dữ liệu được phê duyệt trước rollback. Rollback code phải giữ nguyên các thay đổi Phase 0–3 có sẵn, không xóa hàng loạt working tree. Không commit/push/merge/deploy trong phase này.
