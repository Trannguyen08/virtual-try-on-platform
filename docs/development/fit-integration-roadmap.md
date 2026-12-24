# Kế hoạch hoàn thiện fit

## Phần 1. Contract và nguồn dữ liệu
- Đã có validation theo category cho áo thun, sơ mi, áo khoác và quần trong fit/product_fit.py.
- Sản phẩm DB dùng chart của sản phẩm. Trang phục tự tạo nhận chart do khách nhập hoặc chart chung M2 cho tshirt, shirt và pants. Nguồn chart và phiên bản mặc định đi theo kết quả.
- Chart của sản phẩm DB chưa xác minh với nhãn hàng. Body tạo từ các giá trị nhập và mặc định, chưa có bằng chứng hiệu chuẩn mesh theo số đo.
- Thứ tự ưu tiên chart theo brand cụ thể cần catalog chart được gắn brand, dòng sản phẩm, đối tượng và nguồn. Không được chọn chart thương hiệu chỉ dựa vào tên brand vì mỗi sản phẩm có thể khác phom.
- Các category jacket, skirt, dress chưa có bảng chung tương ứng để đánh giá theo số đo cho sản phẩm ngoài.

## Phần 2. Bộ dữ liệu kiểm thử
- tests/fixtures/fit_measurement_cases.json chứa sáu ca tổng hợp chật/vừa/rộng cho áo và quần. Đây là dữ liệu kiểm thử quy tắc, không đo độ chính xác với người thật.
- Cần thu thập chart sản phẩm với nguồn, phiên bản, đơn vị, loại kích thước body hay garment, giới tính/dòng sản phẩm và các số đo cần thiết.
- Cần bộ dữ liệu độc lập gồm số đo body, sản phẩm và size, tính chất vải, đánh giá mặc thực tế từng vùng, preference, thông tin nhóm và provenance. Tách theo người và sản phẩm/nhãn hàng, ngăn rò rỉ khi huấn luyện và đánh giá.
- Đánh giá nhãn chật/vừa/rộng bằng macro F1, confusion matrix, sai lệch theo nhóm/category và các trường hợp khuyến nghị size quá chật. Không coi điểm synthetic trước đây là độ chính xác thương mại.

## Phần 3. Phép tính
- API product và external dùng DynamicSizeMatcher, một baseline theo quy tắc số đo. Model Random Forest chưa tham gia điểm chính của phòng thử và chưa có bằng chứng đánh giá trên dữ liệu mặc thực.
- Hệ số co giãn điều chỉnh ngưỡng quy tắc; chưa mô phỏng đặc tính cơ học vải. Cần hiệu chuẩn ngưỡng theo dữ liệu thực, kiểm tra tất cả vùng quan trọng, so sánh baseline với model trước khi đưa model vào quyết định chính.
- GeometryFitEvaluator sử dụng mesh xuất, kết quả tách biệt với điểm số đo. Cần chứng minh mesh garment đúng size, khớp body và các vùng anatomical trước khi kết luận về độ vừa.

## Phần 4. Lưu trữ và thương mại
- Giữ products.size_chart cho giai đoạn thử, thêm bản ghi sản phẩm được kiểm chứng có nguồn. Sản phẩm seed hiện chưa xác nhận là chart chính thức.
- Đã thêm migration fit_assessments lưu snapshot chart, input, method và phiên bản thuật toán. Cấu trúc chart có nguồn, kích thước theo size/category, và đặc tính vật liệu có phương pháp đo vẫn cần dữ liệu nguồn xác minh.
- fit_assessments lưu snapshot đầu vào, chart khách, kết quả số đo và phiên bản thuật toán trong DB. UI lưu assessment_id trong lịch sử trình duyệt. Geometry/heatmap hiện không lưu trong snapshot.
- Trang tạo garment cho phép nhập nhiều size hoặc chọn chart của một sản phẩm cụ thể trong catalog làm tham khảo. Nguồn dữ liệu seed chưa xác minh.
- M1 cung cấp số đo body và chất lượng, M2 cung cấp contract garment và bảng size chung, M3 lưu trữ và API, M4 tính và kiểm chứng, M5 nhập liệu và hiển thị.

## Phần 5. Kiểm thử đầu-cuối
- Kiểm tra thiếu field, xung đột đơn vị, chart không có size, preference, co giãn, phạm vi theo category và trường hợp cạnh.
- Kiểm tra sản phẩm DB, chart khách, chart chung, nguồn, đổi size/body, history và asset hình học qua API và UI.
- Thu thập phản hồi người mặc thực để đánh giá độ chính xác và phân nhóm. Các chỉ số phù hợp thương mại chỉ kết luận sau khi có dữ liệu độc lập.

## Kiểm kê dữ liệu seed hiện có

Kiểm kê tĩnh ngày 2026-12-04 trên SEED_PRODUCTS_CATALOG với một bộ số đo body đầy đủ. Có 21 sản phẩm và 89 entries size. Bộ đánh giá hiện chấp nhận 74 entries; 4 thiếu eo, 7 thiếu vai, 4 thuộc category chưa có model hỗ trợ. Kết quả chỉ kiểm tra contract và không xác minh bảng size hoặc tính đúng đắn thương mại. Những entries không đạt cần đối chiếu nguồn rồi bổ sung thông số, không tự tạo số đo.


## Đánh giá độc lập và nguồn dữ liệu
- Công cụ ai/evaluation/evaluate_real_fit.py nhận CSV quan sát được gán nhãn từ người mặc. Nó báo macro-F1, accuracy, confusion matrix, số trường hợp chật bị bỏ sót và phân tích theo category. Có thể thêm --rf với bundle joblib nội bộ đáng tin cậy để so sánh Random Forest trên cùng các dòng áo đủ đặc trưng.
- Các cột bắt buộc và nhãn được mô tả trong docstring của công cụ. Body và garment phải là số đo được ghi nhận, không lấy nhãn từ công thức fit_labeler để đánh giá độ chính xác thực.
- FIT có dữ liệu body/garment theo mô tả của nhóm tác giả: https://johannakarras.github.io/FIT/ . Checkout hiện có fit_30k/metadata.csv, nhưng nhãn huấn luyện nội bộ được tính bằng quy tắc độ dôi nên không chứng minh model phù hợp với phản hồi mặc thật.
- ModCloth và RentTheRunway cung cấp phản hồi độ vừa ở https://mcauleylab.ucsd.edu/public_datasets/data/datasets.html . Cần kiểm tra khả năng ghép số đo áo và body đầy đủ trước khi sử dụng với bộ đánh giá này.
- Chart của hãng có thể mô tả số đo body hoặc chiều ngang áo trải phẳng. UNIQLO hướng dẫn tại https://faq-id.uniqlo.com/articles/en_US/Knowledge/UQID-Size-Chart ; Levi’s mô tả size theo cơ thể tại https://help.levi.com/hc/en-us/articles/360025097092-Levi-s-Product-Size-Guide . Chỉ nhập vào hợp đồng garment-circumference khi xác nhận định nghĩa và quy đổi có căn cứ.
- Backend khởi động chỉ thêm seed còn thiếu, giữ nguyên sản phẩm hiện có. Chart thương mại được xác minh vẫn cần cơ chế quản trị và provenance trước khi nhập dữ liệu thật.
