# Body Builder và Hybrid Fit

## Đầu vào và dữ liệu lưu

Body Builder lưu 15 thông số gồm chiều cao, cân nặng, ngực, vai, eo tự nhiên, eo cạp thấp/giữa/cao, hông, dài thân, dài tay, vòng bắp tay, vòng đùi, inseam và dài chân ngoài. `measurements_cm` giữ số đo, `measurement_source` ghi `manual` hoặc `estimated`. Khi body cũ có số đo cơ bản hoặc chiều cao lưu trong metadata, API bổ sung các trường phù hợp lúc đọc. Người dùng có thể chỉnh số đo bổ sung trong Body Builder. Chưa triển khai đo mesh vì pipeline hiện chưa có landmark cạp và quy trình cắt lát được xác nhận. Eo tại từng vị trí cạp dùng nội suy giữa eo tự nhiên và hông, với hệ số 0,15/0,40/0,65 cho cạp cao/giữa/thấp. Đây là ước lượng demo.

PostgreSQL local có 12 sản phẩm, 76 chart theo size, 558 số đo trang phục và 12 hồ sơ vải tổng hợp. 14 size alpha mới được đánh dấu synthetic. Các vùng bổ sung gồm dài áo, dài tay, bắp tay, lai áo, đùi, inseam, outseam, cạp trước/sau và cửa ống. Thành phần sợi và GSM từ dataset được giữ khi có nguồn. Các đặc tính vật lý vải bổ sung dùng profile tổng hợp và có cờ trạng thái riêng. Album nguồn, chart gốc và các record đánh giá cũ vẫn tồn tại.

Không cần migration. Body dùng JSON metadata hiện có. Các bảng Fit hiện có lưu chart, protocol, phép đo và vải. `fit_assessments` lưu kết quả, input feature theo từng size, chart và vật liệu, cùng version dùng lúc đánh giá. API đọc assessment dùng ID được trả về sau khi tính Fit.

## Huấn luyện và inference

Model `hybrid-fit-1.0` dùng một Random Forest classifier và một Random Forest regressor, mỗi forest 64 cây, cùng `DictVectorizer`. Dataset tái tạo bằng `python -m ai.training.train_hybrid_fit` với seed 24117. Train/validation/test gồm 12.000/2.000/2.000 mẫu. Mỗi tập tạo pool cơ thể và sản phẩm tổng hợp riêng. Các size trong mỗi sản phẩm được grade từ một bộ số đo cố định. Nhãn được tạo từ độ dư vùng chính, quy tắc vùng phụ và đặc tính vải. Model Fit cũ có trong repo nhưng dùng bộ đặc trưng và nhãn khác. Model mới được train riêng cho chart, body và chất liệu mở rộng.

Artifact tại `data/fashion_fit/hybrid_fit.joblib`, được train với scikit-learn 1.9.1. File `data/fashion_fit/hybrid_fit.metrics.json` lưu schema gồm 108 cột sau encoding, Precision/Recall/F1 theo lớp, confusion matrix và feature importance. Backend tải artifact khi cần và tái sử dụng trong các request tiếp theo.

| Tập synthetic | Accuracy | Macro Precision | Macro Recall | Macro F1 | MAE | RMSE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Validation | 89,80% | 89,72% | 79,58% | 82,41% | 3,71 | 5,24 |
| Test | 91,35% | 90,62% | 81,24% | 84,20% | 4,02 | 5,83 |

Recall riêng lớp Good trên test là 51,35% (114/222). Kết quả trên tập tổng hợp phản ánh mức độ model học lại các kịch bản Fit được mô tả bằng quy tắc. Chưa có bộ đánh giá trên người mặc thực tế.

ML nhận chiều cao, cân nặng, BMI, giới tính, gu mặc, các số đo và tỷ lệ body phù hợp category, thương hiệu, size, số đo trang phục, độ dư và tỷ số garment/body theo vùng. Nhóm vải gồm thành phần sợi, kiểu dệt, co giãn hai chiều, recovery, độ dày, GSM, stiffness và drape. Áo dùng thêm dài thân, dài tay và vòng bắp tay. Quần dùng thêm vòng đùi, inseam, outseam và độ cao cạp của trang phục. V2 vẫn kiểm tra tương thích mốc đo và tính điểm vùng chính.

Điểm hybrid dùng 60% ML và 40% điểm hình học. Phần hình học dùng 80% V2 và 20% trung bình vùng phụ khi có. Vùng chật nghiêm trọng có quyền phủ quyết; kết quả không vừa không vượt quá 79 điểm. Khi V2 cho Good, nhãn ML có thể đổi kết quả nếu đồng thuận giữa các cây đạt ít nhất 72%. Đây là ngưỡng demo. Co giãn ảnh hưởng V2 qua hệ số allowance và ảnh hưởng dự đoán qua feature vải. Hai kết quả được lấy trung bình trọng số. API báo fallback nếu artifact thiếu hoặc lỗi.

## Tích hợp

Outfit Studio yêu cầu backend lấy body đã lưu, chọn đúng mốc eo cho từng chart và chạy ML cho mọi size hợp lệ. API xếp hạng các size, loại trường hợp xung đột vùng quan trọng và trả `no_suitable_size` khi không có Good. Giao diện hiển thị điểm, nhãn, vùng đo, size đề xuất, size thay thế, điểm và lý do theo size, model và nhãn dữ liệu demo. Nút so sánh gọi `/api/fit/v2/compare` để chấm các sản phẩm cùng category, có thể lọc brand qua API. Với đồ upload thiếu chart, Studio yêu cầu chart mẫu theo category có cờ demo và tùy chọn vải demo.

## Nghiệm thu local

- Chrome với hồ sơ riêng đã thực hiện luồng tạo body, vào Catalog, chọn Aylora, mặc trong Outfit Studio, xem 6 vùng đánh giá, lý do đề xuất và so sánh hãng. Fit trả `Good`, 99,08 điểm và M. Assessment `a8a8d0d3e55a4f818df26e9cc5a9c75d` đọc lại từ PostgreSQL có model `hybrid-fit-1.0`. Browser tích hợp không có phiên khả dụng nên chạy bằng Chrome local qua `python -m scripts.verify_hybrid_browser`.
- API đã chấm áo thun, sơ mi, áo khoác và quần từ chart PostgreSQL; mỗi request trả kết quả ML và lưu feature theo size. Cùng Aylora M, đổi số đo body cho ra `Good`, `Too Tight` và `Too Loose`. Ca quá chật trả `no_suitable_size`.
- Kotn 28 với body cũ tự có eo cạp giữa, Fit trả `success` với đủ vùng bắt buộc. Một body mới khác lưu eo cạp giữa nhập tay và các vùng bổ sung ước lượng, sau đó Blender sinh GLB quần bằng `blender_mpfb_refit`.
- Endpoint đồ ngoài đã trả chart tổng hợp và chạy ML. Trên cùng body và chart quần S, vải denim, co giãn, dệt thoi và thể thao cho điểm 16,35, 25,00, 15,83 và 25,00; mức allowance eo thay đổi. Chưa kiểm thử upload ảnh qua Chrome.
- Trong 24 ca nhạy cảm quần, thay đổi từng feature độc lập làm điểm hồi quy đổi ở 14 ca với chiều cao, 17 ca với cân nặng, 23 ca với BMI, 12 ca với cotton, 16 ca với co giãn ngang và 17 ca với độ dư inseam. Ca áo kiểm tra thêm độ dài áo và tay. Việc thay một feature không bảo đảm điểm sẽ đổi ở mọi ca.
- 22 test Python liên quan đạt, có fixture PostgreSQL chạy trong schema kiểm thử. Ba test frontend và kiểm tra TypeScript đạt.
