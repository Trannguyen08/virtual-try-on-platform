# Nghiệm thu Master Fix trang phục

Bộ sưu tập có 24 sản phẩm và 144 size. Số đo trang phục được lấy từ mesh chưa mặc theo `collection-rest-sections-v1`. Pipeline lấy độ dịch chuyển của từng đỉnh trên mesh này để áp size vào kết quả MPFB, sau đó mới xử lý collision trên body. Fit đọc bảng size rest đã đồng bộ vào PostgreSQL. Những số đo chưa thể lấy từ mesh tiếp tục mang nguồn synthetic trong metadata.

Bản phát hành có 144 GLB mặc và 144 GLB rest. SHA-256 của cả 288 file trong thư mục publish trùng bản đã qua QA. Product API trả đúng bảng size và đường dẫn ảnh đã lưu cho cả 24 sản phẩm.

| Check | Baseline lưu ngày 10/12 | Kết quả sau sửa |
|---|---|---|
| C1 chồng lớp | 12/12 FAIL theo ray parity | 5/5 cặp runtime mới PASS theo giao tam giác |
| C2 size chart | 144 FAIL khi so mesh đang mặc | 144 PASS khi đo đúng mesh rest và protocol |
| C3 vật liệu | 144 FAIL | 144 PASS binding PBR, gồm base color, normal và sheen |
| C4 cờ render | 144 FAIL từ quy tắc double-sided cũ | 144 PASS kiểm tra mặt tam giác trùng và alpha của GLB |
| C5 topology | 108 WARN, 36 FAIL | 36 PASS (áo thun), 108 WARN (sơ mi, áo khoác và quần), 0 FAIL |

C1 mới và con số baseline cũ đo hai đại lượng khác nhau. Bảng dưới so cùng hai mesh runtime với và không có bước xử lý chồng lớp, dùng chung cách tính chiều dài giao tuyến. Cả năm ca cũng có 0 cm giao tuyến trong vùng ngực đã kiểm tra sau khi tinh lưới quanh điểm tiếp xúc. Các phép đo này dùng pose mặc định. Nguồn số liệu là `data/outputs/collection-master-fix/chest-refined/layering-verification.json`.

| Cặp cùng body và pose | Không xử lý | Có xử lý |
|---|---:|---:|
| Longline M + Wide-leg M | 182,315 cm | 0 cm |
| Hoodie XS + Jogger XL | 130,937 cm | 0 cm |
| Regular Crew M + Straight L | 154,895 cm | 0 cm |
| Oxford M + Cargo M | 163,147 cm | 0 cm |
| Oversized L + Skinny S | 131,467 cm | 0 cm |

Xử lý topology loại các mặt suy biến ở nguồn quần dùng chung, giữ thứ tự đỉnh, UV và skin weights. Cảnh báo C5 còn lại là đường biên phụ hẹp quanh đường may. Kiểm tra riêng 36 mesh quần rest và 36 mesh quần mặc xác nhận không còn tam giác suy biến hay cạnh non-manifold. Khâu mặc phối truyền ID và size quần vào Blender để đo khoảng hở cục bộ trên bề mặt thật. Áo giữ chiều dài đã sinh từ size. API cũng khôi phục đúng URL GLB của job mặc đồ đã lưu sau khi backend khởi động lại.

Viewer dùng IBL từ môi trường studio dựng tại chỗ, ACES, bóng tiếp xúc và quầng tối môi trường dưới chân. Năm nhóm vải có vật liệu PBR riêng. Asset có bump map tương thích dùng normal map đã bake, còn các asset khác dùng normal map lặp theo UV. Họa tiết Longline dùng vùng crop ảnh Catalog có giấy phép, chiếu trên UV phía trước. Ánh sáng Chrome được kiểm tra riêng với C4 của GLB.

Hybrid ML được giữ nguyên. Fit phân biệt chiều dài với độ chật, dùng giới hạn co giãn riêng theo cấu trúc vải, và bỏ ràng buộc cứng đường may vai ở kiểu raglan/drop shoulder. Kết quả xếp hạng dựa trên điểm cuối và mức vi phạm theo vùng. 12/12 kiểm tra API qua bốn nhóm, gồm đánh giá vừa, chọn size khác và không có size phù hợp. 12/12 đánh giá đọc lại từ kho lưu trùng điểm, nhãn và đề xuất. Ca quần dùng vòng eo cạp đo trực tiếp 82 cm. Kết quả dùng eo cạp ước lượng trước đó được giữ làm bằng chứng trường hợp chưa có size phù hợp.

Gương AR nhận cùng Product ID, size, vật liệu và assessment từ Studio. Chế độ ảnh phối đúng ảnh Catalog với pose warp, giữ landmark giữa các khung hình của camera và chỉ dùng segmentation trong vùng bàn tay hoặc cẳng tay nằm trước thân. MediaPipe chạy trên video giả lập từ ảnh fixture và Chrome xác nhận khóa pose thành công. Kiểm thử headless chưa đo độ chính xác khi người thật quay ngang hoặc khuất tay. Chrome đã giải mã 20 ảnh Catalog thật hiện có. Bốn mẫu còn lại tiếp tục dùng ảnh chờ được đánh dấu.

Chrome đã hiển thị đồng thời áo và quần cho Longline M + Wide-leg M và Hoodie XS + Jogger XL, mở Heatmap rồi chuyển đúng đánh giá sang AR. Đổi Longline từ M sang L và chọn Regular Crew từ Catalog đều tải GLB refit mới. Không ghi nhận lỗi JavaScript hay lỗi API trong các ca này. Fit Matrix chỉ liệt kê các vùng có nhãn trùng kết luận tổng trong câu tóm tắt. Những vùng có nhãn khác vẫn hiện trong chi tiết, ví dụ bắp tay rộng khi ngực chật.

Ảnh trước/sau layering giữ cùng body và size. Harness bật hoặc bỏ dữ liệu quần trong lúc áo refit. Ảnh so ánh sáng dùng cùng bộ Longline và pose mặc định. Đèn môi trường đã được giảm để giữ chi tiết mặt và vải sáng. Mũ Hoodie vẫn ít thấy từ phía trước. Kiểm tra hình học và Fit dùng asset/size tổng hợp phục vụ đồ án, nên không đánh giá độ rủ vật lý hoặc độ chính xác Fit trên người thật.

Kiểm tra tự động cuối đợt gồm 23 test Python (có PostgreSQL cô lập), 9 test frontend, TypeScript và self-test của Garment QA. Tất cả đã qua.

- [Baseline gốc](../../data/fashion_fit/qa_baselines/20261210-190600/BASELINE_REPORT.md)
- [QA GLB phát hành](../../data/outputs/collection-master-fix/release-material/FINAL_ASSET_QA.json)
- [Đối chiếu GLB đã publish, Product API và bảng size](../../data/outputs/collection-master-fix/release-material/published-api-sync.json)
- [QA năm cặp runtime](../../data/outputs/collection-master-fix/chest-refined/layering-verification.json)
- [Kiểm tra Fit và đề xuất](../../data/outputs/collection-master-fix/final/fit-with-measured-waist.json)
- [Đọc lại assessment đã lưu](../../data/outputs/collection-master-fix/final/persistence.json)
- [Bằng chứng Chrome thử phối đồ và chuyển sang AR](../../data/outputs/collection-master-fix/chrome-outfits/paired-results.json)
- [Chrome đổi size, đổi sản phẩm và đối chiếu gợi ý size](../../data/outputs/collection-master-fix/chrome-outfits/size-advisor-results.json)
- [Chrome khóa pose AR với video fixture](../../data/outputs/collection-master-fix/chrome-outfits/ar-pose-fixture.json)
- [Cấu hình ánh sáng cũ](../../data/outputs/collection-master-fix/chrome-outfits/studio-tshirt-longline-legacy-lights.jpg) · [ánh sáng studio đã chỉnh](../../data/outputs/collection-master-fix/chrome-outfits/studio-tshirt-longline-studio-lights.jpg)
- [Longline trước xử lý chồng lớp](../../data/outputs/collection-master-fix/chrome-outfits/studio-tshirt-longline-before-layering.jpg) · [sau xử lý](../../data/outputs/collection-master-fix/chrome-outfits/studio-tshirt-longline.jpg)
- [Hoodie trước xử lý chồng lớp](../../data/outputs/collection-master-fix/chrome-outfits/studio-jacket-hoodie-before-layering.jpg) · [sau xử lý](../../data/outputs/collection-master-fix/chrome-outfits/studio-jacket-hoodie.jpg)
