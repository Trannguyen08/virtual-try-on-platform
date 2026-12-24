# SỔ NHẬT KÝ CA KIỂM THỬ AR V2 UPPER-BODY

**Dự án** Virtual Try-On Platform  
**Mốc** Phase 5.4, ngày chuẩn bị 2026-12-14  
**Module** M5, Product-Aware 2.5D AR  
**Trạng thái** Chuẩn bị nghiệm thu chính thức. Các phase phát triển đã được người dùng chấp nhận sơ bộ. Chưa có kết quả chạy bộ ca này.

## 1. Phạm vi và quy ước

Theo [chiến lược kiểm thử](../test-strategy.md) và mẫu bảng tại [sổ kiểm thử hiện có](test-cases-fit-ai.md). Bổ sung cột tiền điều kiện, bước chạy, ưu tiên và kỹ thuật để phục vụ trình bày học phần kiểm thử phần mềm.

Chỉ kiểm thử áo trong chế độ nửa người và 2D Photo. Không kiểm thử quần, phụ kiện, toàn thân hay Studio 3D rendering. Studio chỉ là nguồn chuyển sản phẩm và assessment vào AR.

- P0 là luồng thiết yếu hoặc hồi quy mất áo/sai dữ liệu. P1 là chất lượng, hiệu năng và phục hồi. P2 là tình huống bổ sung.
- EP là phân vùng tương đương. BVA là phân tích giá trị biên. ST là chuyển trạng thái. SC là kiểm thử theo kịch bản.
- Actual và Status của mọi ca giữ nguyên `Not Tested` đến khi có kết quả thủ công. Khi chạy, ghi PASS/FAIL theo mẫu dự án cùng người chạy, ngày, môi trường và bằng chứng. Không đổi thành PASS vì source code có nhánh xử lý tương ứng.
- Không thực thi được vì thiếu thiết bị/quyền/dữ liệu thì ghi nguyên nhân vào Notes, giữ Status là `Not Tested`. Một ca có nhiều biến thể chỉ PASS khi tất cả biến thể đã chạy đạt.
- Kết quả mô tả hành vi mong muốn để nghiệm thu. Những lỗi tìm được cần ghi nhận để xử lý sau, không sửa ứng dụng trong mốc đóng băng này.

## 2. Tiền điều kiện và dữ liệu dùng chung

**E0** Máy nghiệm thu có Chrome, webcam, backend và frontend đang chạy theo hướng dẫn khởi động hiện có. Truy cập AR qua menu Gương AR Live trên localhost. Chọn chế độ nửa người, 2D Photo. Runtime MediaPipe local có sẵn. Tab ở foreground; ghi phiên bản Chrome, OS, CPU/GPU, hardware acceleration, webcam và độ phân giải thực tế. Không mặc định camera thực sự đạt 1280×720 hoặc 30 FPS.

**E1** E0 và camera đã bật, hoàn thành Chụp Kiểm Tra và xác nhận căn chỉnh. Thấy hai vai, cổ và thân trên; người thử đứng/ngồi chính diện trong ánh sáng bình thường.

| Mã dữ liệu | Sản phẩm hoặc điều kiện |
| --- | --- |
| R | Regular Crew, Product ID `studio-tshirt-regular-crew`, áo ngắn tay |
| S | Slim Fit, Product ID `studio-tshirt-slim-fit`, áo ngắn tay ôm |
| D | Denim Heritage, Product ID `studio-jacket-denim`, áo khoác dài tay |
| Z | Size M nếu có trong Product API; size nhỏ nhất/lớn nhất lấy trực tiếp từ danh sách của đúng sản phẩm. Ghi giá trị đã chọn, không giả định tất cả sản phẩm cùng bảng size. |
| B | Body ID có thật, hồ sơ đủ số đo, một assessment đã tính trong Studio. Ghi Product ID, size, preference, score, class và algorithm version nếu response có. |
| L | Ánh sáng bình thường, sáng mạnh không cháy hình, mờ còn nhận rõ người. Tối đến mất tracking là nhóm ngoài điều kiện hiển thị ổn định. |
| K | Khoảng cách gần/vừa/xa nhưng vẫn thấy hai vai. Ghi khoảng cách thực tế và mức crop. Không có giới hạn khoảng cách mét được xác nhận trong source. |

Lặp các ca ghi R/S/D cho cả ba sản phẩm. D là sản phẩm bắt buộc cho ca tay dài và hồi quy đưa tay trước ngực.

## 3. Camera, lựa chọn và trạng thái ban đầu

| Mã Test Case | Feature | Objective | Priority | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Notes / Technique |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-AR-01 | Camera | Khởi tạo thành công | P0 | E0; quyền camera chưa cấp | R; Allow | 1. Bấm bật camera. 2. Cho phép. 3. Chờ hình và căn chỉnh. | Một stream video, không yêu cầu microphone; camera hiện đúng tỷ lệ; chuyển sang căn chỉnh; chưa tự xác nhận tư thế. | Not Tested | Not Tested | EP cho phép; ST idle → starting → aligning. |
| TC-AR-02 | Quyền camera | Từ chối và thử lại | P0 | E0; quyền chưa cấp | Deny rồi Allow | 1. Từ chối camera. 2. Quan sát thông báo. 3. Đổi quyền trong Chrome rồi bật lại. | Thông báo lỗi; không trắng trang/stream rò rỉ; sau khi cấp quyền có thể bật và căn chỉnh lại. | Not Tested | Not Tested | EP quyền bị từ chối; ST error → retry. |
| TC-AR-03 | Thiết bị camera | Không có camera hoặc camera không khả dụng | P1 | E0; thiết bị phụ hoặc tắt webcam trong OS | Không camera; camera đang bị ứng dụng khác giữ độc quyền nếu OS hỗ trợ | 1. Tạo từng điều kiện. 2. Bật AR. 3. Khôi phục camera rồi thử lại. | Lỗi có thông báo; nút thoát trạng thái chờ; có thể thử lại khi thiết bị khả dụng. | Not Tested | Not Tested | EP lỗi thiết bị; camera bận chỉ áp dụng nếu OS tái hiện được. |
| TC-AR-04 | Khởi động cạnh tranh | Bấm liên tiếp và rời trang khi đang mở | P1 | E0; camera tắt | R | 1. Bấm bật nhiều lần. 2. Lặp lại, rời trang trong lúc khởi động. 3. Quay lại. | Không sinh nhiều stream/luồng khởi tạo; yêu cầu cũ không bật camera sau khi đã rời trang. | Not Tested | Not Tested | ST starting → unmount; kiểm tra đèn webcam và DevTools. |
| TC-AR-05 | Chọn áo | Đổi đúng sản phẩm | P0 | E1 | R → S → D → R | 1. Chọn lần lượt bốn mục. 2. Đối chiếu tên và hình. 3. Di chuyển tay nhẹ. | Đúng ảnh, màu, logo và kiểu tay của sản phẩm đang chọn; không còn áo cũ hoặc chồng hai ảnh; camera tiếp tục chạy. | Not Tested | Not Tested | SC; đối chiếu ảnh Catalog hiện có. |
| TC-AR-06 | Size | Biên size hợp lệ | P0 | E1; Product API có size | R/S/D; min, M, max | 1. Chọn lần lượt các size. 2. Kiểm tra size hiển thị và request Fit nếu bấm đánh giá. | Chỉ chọn size của đúng sản phẩm; request mang đúng ID/size; không giữ điểm size trước. Không yêu cầu warp khớp vật lý từng cm. | Not Tested | Not Tested | BVA min/max và EP M; kiểm tra Network thủ công. |
| TC-AR-07 | Chuyển nhanh | Tránh texture hoặc response cũ ghi đè | P1 | E1 | R/S/D; đổi 10 lần | 1. Chuyển áo nhanh khi ảnh đang tải. 2. Dừng ở D. 3. Chờ tải xong. | Kết quả cuối là D; ảnh và tên nhất quán; không nhấp nháy về áo cũ khi tải hoàn tất. | Not Tested | Not Tested | ST loading A → loading B → ready B. |

## 4. Căn chỉnh, biến dạng và occlusion

| Mã Test Case | Feature | Objective | Priority | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Notes / Technique |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-AR-08 | Căn chỉnh | Xác nhận tư thế trước hiển thị | P0 | E0; camera bật | R/S/D | 1. Đứng lệch khung. 2. Về vị trí theo gợi ý. 3. Chụp kiểm tra. 4. Xác nhận. | Gợi ý phù hợp; trạng thái aligning → captured → locked; áo theo thân sau xác nhận; không tự vượt bước. | Not Tested | Not Tested | ST và EP tư thế chưa/đã phù hợp. |
| TC-AR-09 | Cổ và vai | Phủ đúng vùng thân trên | P0 | E1 | R/S/D | 1. Giữ chính diện. 2. Hạ tay. 3. Nâng tay nhẹ rồi trở lại. | Cổ áo bám vị trí cổ, không trôi lên mặt; vai/ngực/nách phủ liên tục; không lộ nhãn hoặc cổ lưng trong ảnh nguồn. | Not Tested | Not Tested | SC; phân biệt da cổ hợp lệ với vai đáng lẽ được che. |
| TC-AR-10 | Tay ngắn | Tay áo độc lập | P0 | E1 | R/S | 1. Nâng tay trái tới ngang vai, hạ xuống. 2. Lặp bên phải. 3. Nâng cả hai. | Tay áo theo cánh tay tương ứng, giữ độ dài tay ngắn; thân không bị kéo theo toàn bộ; không tách mảng hoặc mép chữ nhật. | Not Tested | Not Tested | SC; mốc nghỉ, dưới/ngang/trên vai. |
| TC-AR-11 | Tay dài | Gập khuỷu và nối vai/nách | P0 | E1 | D | 1. Duỗi tay. 2. Gập khuỷu khoảng 45°/90°. 3. Đưa tay lên ngang vai. 4. Hạ tay. | Tay dài đi theo khuỷu/cổ tay; nối vai/nách liên tục; không phồng, xoắn gắt hoặc kéo logo/túi quá mức; trở lại form nghỉ. | Not Tested | Not Tested | BVA góc chuyển động là mốc thao tác gần đúng, không phải giới hạn engine. |
| TC-AR-12 | Thân áo | Dịch chuyển và xoay nhẹ | P1 | E1 | R/S/D | 1. Dịch trái/phải. 2. Xoay nhẹ hai hướng. 3. Trở về chính diện. | Áo bám thân, có thay đổi phối cảnh vừa phải; logo/túi không đảo bên; không mất silhouette khi trở lại. | Not Tested | Not Tested | SC; không yêu cầu xoay lưng hoặc góc nghiêng toàn phần. |
| TC-AR-13 | Occlusion | Tay trước ngực không xóa mảng áo | P0 | E1 | D bắt buộc, sau đó R/S | 1. Đưa một bàn tay trước ngực. 2. Đưa cả hai tay. 3. Đưa gần cổ. 4. Rút tay ra. | Da tay thật ở phía trước áo; không có lỗ tròn/capsule hoặc mảng cổ/ngực bị khoét; áo không biến mất; không giữ lỗ sau khi rút tay. | Not Tested | Not Tested | Hồi quy lỗi người dùng báo; EP tay trước/không trước áo. |
| TC-AR-14 | Occlusion | Tay đi nhanh qua thân | P0 | E1 | R/S/D | 1. Quét tay qua ngực chậm 5 lần. 2. Lặp nhanh 5 lần. 3. Dừng tay rồi hạ xuống. | Không có vết mask cũ kéo dài hoặc mất toàn áo. Khi mask không đáng tin, occlusion có thể giảm tạm thời; áo và pose vẫn hoạt động. | Not Tested | Not Tested | SC; ghi riêng giật ảnh, tay bị phủ và mất áo. |
| TC-AR-15 | Độ sâu/cổ tay | Không khoét da ở sai vị trí | P1 | E1 | D | 1. Để tay hai bên. 2. Đưa tay cạnh cổ và chạm gần ngực. 3. Che bớt ngón tay. | Không mask giả trên thân khi tay ngoài áo; vùng cổ/ngực không bị nối vào mask tay; cổ tay áo vẫn được giữ; mất landmark ngón tay không mở lỗ lớn. | Not Tested | Not Tested | EP landmark rõ/thiếu; giới hạn chỉ dùng pixel skin segmentation. |
| TC-AR-16 | Khôi phục form | Trở lại tư thế bình thường | P1 | E1 | R/S/D | 1. Thực hiện TC-AR-10 hoặc 11. 2. Giữ tay nghỉ 5 giây. | Áo trở lại ổn định; không giữ độ méo, panel lệch hoặc mask từ chuyển động trước. | Not Tested | Not Tested | ST moving → resting. |

## 5. Tracking, ánh sáng và chất lượng

| Mã Test Case | Feature | Objective | Priority | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Notes / Technique |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-AR-17 | Mất tracking ngắn | Giữ hiển thị có giới hạn | P0 | E1 | R/S/D; che vai thoáng qua | 1. Che vai/ra mép khung thật ngắn. 2. Trở lại ngay. | Mất landmark ngắn không gây reset liên tục; không dùng mask tay cũ khi mất detection; phục hồi tự nhiên. | Not Tested | Not Tested | ST locked → brief loss → locked; ngưỡng hold hiện tại 300 ms. |
| TC-AR-18 | Mất tracking kéo dài | Không treo áo trong không khí | P0 | E1 | R/S/D; rời khung 2 giây | 1. Rời khung. 2. Đợi 2 giây. 3. Trở về cùng vị trí. | Áo bị ẩn sau hold hữu hạn; có hướng dẫn tìm lại vai; quay lại phục hồi tracking, không giữ mask cũ. | Not Tested | Not Tested | ST locked → lost → recovered; không hứa xác minh chính xác 300 ms bằng mắt. |
| TC-AR-19 | Biên tracking | Hành vi sát biên phát hiện | P1 | E1 | R/S/D; K | 1. Từ vị trí hợp lệ dịch chậm tới mép/ra xa tới vừa mất lock. 2. Dịch nhẹ vào/ra biên 3 lần. 3. Trở về. | Hành vi có giới hạn, không treo ảnh; khôi phục ổn định khi hai vai đáng tin. Ghi mọi bật/tắt lặp lại ở biên để đánh giá. | Not Tested | Not Tested | BVA biên thực tế của máy; không gán khoảng cách cố định chưa được xác nhận. |
| TC-AR-20 | Khoảng cách | Độ ổn định gần/vừa/xa | P0 | E1 | R/S/D; K | 1. Ở mỗi vị trí nghỉ 10 giây. 2. Di chuyển tới/lùi chậm. 3. Giữ cổ và hai vai trong hình. | Áo bám thân theo tỷ lệ, cổ/vai không trôi; không biến mất khi các landmark vẫn đủ tin cậy; ghi khoảng cách xa nhất dùng được. | Not Tested | Not Tested | EP khoảng cách; không bao gồm hai vai bị crop hoặc mất hoàn toàn. |
| TC-AR-21 | Landmark không đủ | Crop mặt/vai hoặc quay nghiêng quá mức | P1 | E1 | Một vai ra khung; quay nghiêng lớn | 1. Tạo mỗi điều kiện. 2. Giữ 2 giây. 3. Trở lại. | Hướng dẫn hoặc ẩn áo có kiểm soát, không nhảy sang nền/khác người; trở lại hoạt động được. | Not Tested | Not Tested | EP ngoài miền hỗ trợ; không đòi garment hiển thị khi không có pose phù hợp. |
| TC-AR-22 | Relighting | Bảo toàn màu dưới ánh sáng khác nhau | P1 | E1 | R/S/D; L | 1. Giữ pose nghỉ. 2. Thay đổi ánh sáng từ bình thường sang sáng và mờ. 3. Chờ thích nghi. | Màu đặc trưng và chi tiết còn rõ, Denim không bạc/trắng bệt; không tối đen/plastic; thích nghi không nhấp nháy liên tục. | Not Tested | Not Tested | EP sáng/bình thường/mờ; đánh giá màu tương đối, không đo màu chuẩn phòng lab. |
| TC-AR-23 | Bóng và mép áo | Giảm cảm giác ảnh dán | P1 | E1 | R/S/D | 1. Quan sát cổ/vai/nách/gấu khi nghỉ. 2. Xoay nhẹ. 3. Đưa tay trước áo. | Bóng nhẹ, không viền trắng/đen dày; logo/vải không mờ mất chi tiết; không bóng giả bám bàn tay; không dùng feather để giấu vai hở. | Not Tested | Not Tested | SC chất lượng; ghi vị trí lỗi cụ thể. |

## 6. Hiệu năng, tích hợp và lỗi tài nguyên

| Mã Test Case | Feature | Objective | Priority | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Notes / Technique |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-AR-24 | Performance | Baseline không mask | P1 | E1; diagnostics mở | R/S/D; gần/xa, tay nghỉ | 1. Warm-up. 2. Chạy từng tổ hợp theo hướng dẫn mục 7. 3. Ghi Video, Render, Pose, Mask và latency. | Tiến tới mục tiêu 30 FPS trên máy nghiệm thu có camera 30 FPS; pose phản hồi theo hình; mask có thể bằng 0 khi không cần. Không coi 0 mask là lỗi. | Not Tested | Not Tested | Performance baseline; ghi số thực tế, không suy ra GPU FPS từ CPU duration. |
| TC-AR-25 | Performance | Segmentation khi nâng tay | P0 | E1; cùng môi trường TC-AR-24 | R/S/D; gần/xa, tay ngang/trên vai, qua ngực | 1. Lặp đúng vị trí baseline. 2. Nâng tay và quét tay qua ngực. 3. Đo cùng thời lượng. | Không tái diễn giảm pose/video kéo dài về 4–10/s; mục tiêu 30 FPS, áo không mất. Mask chạy Worker, không backlog/overlap; ghi mức suy giảm so baseline. | Not Tested | Not Tested | SC 4 tình huống; không yêu cầu mask 30/s. |
| TC-AR-26 | Tracking/mask sync | Tải chậm không phát lại mask cũ | P1 | E1; diagnostics | D; chuyển động liên tục 60 giây | 1. Quét tay và dừng xen kẽ. 2. Theo dõi latency, áo và tay. | Không tích lũy độ trễ theo thời gian; mask quá hạn bị bỏ; áo không bị lỗ sau khi tay đã đi khỏi vị trí. | Not Tested | Not Tested | SC; không tăng tải bằng tiến trình benchmark. |
| TC-AR-27 | Studio handoff | Cùng sản phẩm/body/size/assessment | P0 | E0; B; Studio chuyển riêng top | R/S/D; cùng preference regular để so re-evaluate | 1. Ghi assessment Studio. 2. Chuyển sang AR. 3. Kiểm tra item, size, body và điểm. 4. Bấm Đánh giá Fit, đối chiếu request/response. | Handoff giữ đúng danh tính và assessment. Re-evaluate với cùng input/version/config nhất quán. Camera không tự thay số đo body hoặc điểm Fit. | Not Tested | Not Tested | Integration; điểm trên UI không đủ để kết luận full payload khớp. |
| TC-AR-28 | Fit invalidation | Không dùng điểm của size/body/sản phẩm cũ | P0 | E1; B | R/S/D; hai size hợp lệ; body thứ hai nếu có | 1. Đánh giá. 2. Đổi size hoặc áo. 3. Kiểm tra trước khi đánh giá lại. 4. Chuyển body qua Studio rồi mở lại AR. | Điểm cũ không gán cho bộ ID mới; chỉ hiện assessment khớp body/product/size hoặc chưa đánh giá; request mới dùng đúng dữ liệu. | Not Tested | Not Tested | ST assessed → selection changed → assessed. |
| TC-AR-29 | Fit lỗi/thiếu hồ sơ | Không tạo điểm giả | P0 | E0/E1; phiên không body hoặc body thiếu số đo | R/S/D | 1. Mở AR không hồ sơ. 2. Với hồ sơ thiếu, yêu cầu Fit. 3. Thử API Fit lỗi bằng chặn request trong DevTools. | Camera vẫn dùng được; không tự chấm mặc định; chưa đánh giá/thiếu dữ liệu hoặc thông báo lỗi rõ; không dùng mock để thay kết quả. | Not Tested | Not Tested | EP thiếu body/thiếu số đo/API lỗi. |
| TC-AR-30 | Fit request race | Hủy request cũ | P1 | E1; B | R size M rồi size khác | 1. Bấm Fit. 2. Đổi size trước response. 3. Đợi response cũ. | Response cũ không ghi đè size mới; không giữ loading vô hạn; có thể đánh giá lựa chọn mới. | Not Tested | Not Tested | ST requesting → selection changed; có thể throttle Network thủ công. |
| TC-AR-31 | Camera cleanup | Dừng và bật lại | P0 | E1 | R/S/D; 3 chu kỳ | 1. Tắt camera. 2. Kiểm tra webcam/stream. 3. Bật lại và căn chỉnh; lặp 3 lần. | Track kết thúc, ảnh/mask cũ bị xóa, Worker được dừng; bật lại không nhân đôi inference/stream hoặc hiển thị áo cũ. | Not Tested | Not Tested | ST active → stopped → starting; pose model có thể được giữ khi chỉ stop. |
| TC-AR-32 | Unmount cleanup | Rời AR giải phóng tài nguyên | P0 | E1 | R; điều hướng khỏi/trở về AR 3 lần | 1. Rời AR khi camera chạy. 2. Kiểm tra đèn/Workers trong DevTools. 3. Quay lại và bật. | Camera track dừng; RAF/video callback, Worker, pose model và renderer của trang được dọn; không camera nền hoặc tích lũy tài nguyên qua các lần rời trang. | Not Tested | Not Tested | Integration lifecycle; không đòi RAM bằng tuyệt đối trước/sau do cache trình duyệt. |
| TC-AR-33 | Texture lỗi | Ảnh không tải được | P1 | E0; DevTools request blocking | Chặn đúng ảnh D | 1. Chặn ảnh. 2. Chọn D. 3. Quan sát. 4. Bỏ chặn, tải lại. | Có thông báo lỗi ảnh; không gán áo cũ cho tên D, không trắng trang; bỏ chặn có thể phục hồi. | Not Tested | Not Tested | EP tài nguyên hỏng; lỗi hiện ảnh cũ nếu gặp phải ghi FAIL. |
| TC-AR-34 | Runtime lỗi | Pose runtime không tải được | P1 | E0; DevTools request blocking | Chặn model pose hoặc WASM local | 1. Chặn trước khi bật camera. 2. Bật. 3. Bỏ chặn, thử lại. | Thông báo không khởi động được AR; không treo nút/stream; khôi phục tài nguyên thì thử lại được. | Not Tested | Not Tested | EP thiếu model/WASM; không tải model mới. |
| TC-AR-35 | Worker fallback | Worker segmentation lỗi | P1 | E0; DevTools request blocking | Chặn ar-segmentation.worker.js; D | 1. Chặn Worker trước khi bật. 2. Căn chỉnh. 3. Đưa tay trước ngực. 4. Đọc backend Mask và hiệu năng. | Fallback local được báo trong diagnostics; không crash/hang; mask không mở lỗ giả. Ghi suy giảm hiệu năng riêng, không coi fallback là đạt mục tiêu Worker 30 FPS. | Not Tested | Not Tested | EP Worker lỗi; full Worker test vẫn phải chạy không chặn. |
| TC-AR-36 | Handoff không hợp lệ | Dữ liệu localStorage lỗi | P2 | E0; lưu giá trị cũ để khôi phục | vfit.ar_active_garment là JSON lỗi hoặc version khác 2 | 1. Đổi giá trị trong DevTools Application. 2. Reload AR. 3. Chọn R. 4. Khôi phục giá trị cũ. | Không crash; bỏ handoff không hợp lệ; chọn Catalog hoạt động; không gán assessment không hợp lệ. | Not Tested | Not Tested | EP malformed/version không hỗ trợ; không sửa DB. |
| TC-AR-37 | Camera aspect | Độ phân giải thực tế khác ideal | P1 | E0; webcam có profile khác hoặc resize viewport | R/S/D | 1. Ghi videoWidth/videoHeight thực tế. 2. Đổi kích thước cửa sổ. 3. Đưa tay trái/phải qua thân. | Không méo tỷ lệ/cắt khung sai; mirror tay và mask khớp hình; không giả định luôn 1280×720. | Not Tested | Not Tested | BVA viewport hẹp/rộng; không ép camera profile không hỗ trợ. |
| TC-AR-38 | Video gián đoạn | Không giữ áo/mask vô hạn | P1 | E1 | D; ngắt webcam bằng điều khiển thiết bị nếu khả dụng | 1. Làm nguồn video ngừng cấp hình. 2. Chờ. 3. Khôi phục, tắt/bật camera nếu cần. | Áo cũ được ẩn theo watchdog; không mask tồn tại vô hạn; không crash; có thể khởi động lại sau phục hồi. | Not Tested | Not Tested | ST active → video stalled → restart; ghi nếu OS không hỗ trợ thao tác. |

## 7. Hướng dẫn thực thi thủ công

1. Ghi build/commit đang kiểm thử bằng thông tin người dùng có sẵn, ngày, người test và cấu hình E0. Không sửa source để chạy ca. Dùng webcam thật, không video fixture.
2. Chạy TC-AR-01–08 trước. Sau đó chạy chuyển động/occlusion 09–23 trên R, S và D, ưu tiên 11, 13–15 cho D. Mỗi biến thể ghi riêng kết quả và lỗi tái hiện được.
3. Đo TC-AR-24–26 trên cùng máy/camera/ánh sáng. Warm-up 10 giây, ghi số từ bảng diagnostics mỗi khoảng 5 giây trong 60 giây cho từng tổ hợp gần–nghỉ, gần–nâng tay, xa–nghỉ, xa–nâng tay. Ghi thêm tốc độ quét tay và khoảng cách. Các thời lượng này là quy trình kiểm thử đề xuất, không phải timeout của ứng dụng.
4. Ghi riêng Video FPS, Render FPS, Pose updates/s, Mask updates/s, pose inference ms, segmentation ms, thời gian từ hình đến mask, backend CPU/GPU Worker hoặc Local và số pose đạt/tổng. Nếu không có chỉ số ở UI, ghi không đo được; không tự suy ra.
5. Video FPS đếm khung trình duyệt trình bày qua requestVideoFrameCallback, không phải sensor FPS. Render FPS đếm lần renderer.render khi pose được chấp nhận; không phải số callback RAF hoặc FPS màn hình. Pose/s là số kết quả có landmark, khác số lần gọi inference và pose vượt gate. Mask/s là kết quả segmentation được ghi nhận qua luồng getMask; không đồng nghĩa số mask áp dụng. Thời gian CPU renderer/ghép không đo GPU frame time.
6. Mục tiêu dự án là 30 FPS trên máy đủ điều kiện. Source chưa định nghĩa dung sai FPS, percentile hay thời gian sụt FPS chấp nhận được. Báo cáo min/max/trung bình các mẫu đã ghi và mức suy giảm so baseline. Nếu presentation cần một ngưỡng PASS định lượng có dung sai, nhóm phải chốt ngưỡng trước khi đánh giá; không tự gọi kết quả dưới mục tiêu là đạt. Giữ kết luận hiệu năng chưa xác nhận nếu dữ liệu chưa đủ hoặc camera baseline không đạt 30.
7. Chạy tích hợp 27–30 với body và size thật. Handoff đọc tại thời điểm mở trang, nên đổi dữ liệu Studio rồi mở lại AR. Re-evaluate hiện dùng preference regular; chỉ so ngang với Studio có cùng preference, measurements và cấu hình/version. Không dùng độ đẹp hình camera để chứng minh độ chính xác Fit.
8. Chạy cleanup 31–32 trước các ca lỗi 33–38. Khi chặn request, ghi đúng URL, bỏ chặn ngay sau ca rồi reload để ca sau không bị ảnh hưởng. Không sửa DB hoặc dữ liệu body. Chỉ chỉnh localStorage test khi đã lưu giá trị để khôi phục.
9. Điền Actual bằng quan sát cụ thể và số liệu. Ghi PASS/FAIL, người test, ngày và Evidence theo mẫu dưới đây. Chụp ảnh/log nếu người test chủ động cung cấp; tài liệu này không có bằng chứng đã tạo sẵn.

| Test Case / biến thể | Actual | Status | Evidence | Người test | Ngày | Môi trường / lỗi liên quan |
| --- | --- | --- | --- | --- | --- | --- |
| Điền ID và R/S/D, size, khoảng cách | Not Tested | Not Tested | Chưa cung cấp | Chưa cung cấp | Chưa cung cấp | Chưa cung cấp |

Khi trình bày, tổng hợp số ca đã chạy/đạt/lỗi/chưa chạy và số biến thể đã phủ. Không tính ca chưa chạy vào ca đạt, không gộp kết quả sơ bộ của phase cũ thành bằng chứng nghiệm thu bộ ca này.

## 8. Truy vết implementation

| Source | Hàm hoặc điểm đối chiếu | Nhóm ca |
| --- | --- | --- |
| frontend/src/pages/ar/ArLiveTryOnPage.tsx | startCamera, stopCamera; cleanup useEffect; cameraRequest | 01–04, 31–32, 34, 38 |
| frontend/src/pages/ar/ArLiveTryOnPage.tsx | renderLoop; frontView; alignmentStatusRef; lastPresentedPose; watchdog 300 ms | 08–21, 24–26 |
| frontend/src/pages/ar/ArLiveTryOnPage.tsx | evaluateSelection; selection effects; panel Fit theo hồ sơ cơ thể | 05–07, 27–30 |
| frontend/src/utils/ar/productTemplates.ts | AR_TOP_TEMPLATES | 05, 09–12, 37 |
| frontend/src/utils/ar/topPanels.ts | warpTopPanels | 09–12, 16 |
| frontend/src/utils/ar/clothWarpEngine.ts | DeformableClothMesh; cập nhật warp, texture, lighting và cuffPlanes | 09–16, 22–23, 33 |
| frontend/src/utils/ar/foregroundOcclusion.ts | ForegroundOcclusion.getMask, matches, dispatch, extractSkin, invalidate, close | 13–18, 25–26, 31–32, 35 |
| frontend/public/ar-segmentation.worker.js | self.onmessage; deadline; tái sử dụng buffer; CPU/GPU delegate | 25–26, 35 |
| frontend/src/utils/ar/bodyMaskCompositor.ts | compositeGarmentWithBodyMask | 13–15, 23, 37 |
| frontend/src/utils/ar/poseTracker.ts | ArPoseTracker.init, detectForVideo, close | 17–21, 24–26, 32, 34 |
| frontend/src/utils/ar/studioOutfit.ts | STUDIO_AR_KEY, readStudioArOutfit | 27–29, 36 |

Các giới hạn cần nêu khi nghiệm thu gồm ảnh 2.5D đại diện, xoay người có giới hạn, phụ thuộc độ tin cậy landmark và ánh sáng webcam. Webcam không đo số đo cơ thể phục vụ Fit. Chưa có đo độ trễ đầu-cuối camera–màn hình hay xác nhận 30 FPS trong tài liệu này.
