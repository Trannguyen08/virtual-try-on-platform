"""Generate 3 Admin testcase Excel files by cloning exact styles/layouts from Testcase_template/*.xlsx.

Outputs in report/admin-testcases/:
1. Test viewpoint - Admin.xlsx   (cloned from Testcase_template/Test viewpoint.xlsx)
2. Testcase API - Admin.xlsx     (cloned from Testcase_template/Testcase API.xlsx)
3. Testcase Screen - Admin.xlsx  (cloned from Testcase_template/Testcase Screen.xlsx)

Run from repo root:
    .\\.venv\\Scripts\\python.exe scripts\\export_admin_testcases_xlsx.py
"""

from __future__ import annotations

from copy import copy
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parents[1]
TPL_DIR = ROOT / "Testcase_template"
OUT_DIR = ROOT / "report" / "admin-testcases"
OUT_DIR.mkdir(parents=True, exist_ok=True)

OWNER = "Quốc Thuận"
PROJECT = "Virtual Try-On Platform"


def _copy_cell_style(src, dst) -> None:
    if src.has_style:
        dst.font = copy(src.font)
        dst.fill = copy(src.fill)
        dst.border = copy(src.border)
        dst.alignment = copy(src.alignment)
        dst.number_format = src.number_format


def _clear_rows_from(ws, start_row: int) -> None:
    if ws.max_row >= start_row:
        ws.delete_rows(start_row, ws.max_row - start_row + 1)


def _find_style_row_by_value(ws, col: int, start_row: int, target_val: str) -> int | None:
    target = target_val.strip().lower()
    for r in range(start_row, ws.max_row + 1):
        val = ws.cell(row=r, column=col).value
        if isinstance(val, str) and val.strip().lower() == target:
            return r
    return None


def _capture_row_styles(ws, row_idx: int, max_col: int) -> list:
    styles = []
    for c in range(1, max_col + 1):
        cell = ws.cell(row=row_idx, column=c)
        styles.append({
            "font": copy(cell.font),
            "fill": copy(cell.fill),
            "border": copy(cell.border),
            "alignment": copy(cell.alignment),
            "number_format": cell.number_format,
        })
    return styles


def _apply_row_styles(ws, row_idx: int, styles: list) -> None:
    for c, st in enumerate(styles, start=1):
        cell = ws.cell(row=row_idx, column=c)
        cell.font = copy(st["font"])
        cell.fill = copy(st["fill"])
        cell.border = copy(st["border"])
        cell.alignment = copy(st["alignment"])
        cell.number_format = st["number_format"]


# ============================================================================
# 1. TEST VIEWPOINT DATA (46 viewpoints across SR_001..SR_004)
#    Format matches Testcase_template/Test viewpoint.xlsx exactly:
#    (no, col_B_only_first_row, col_C_group, col_D_subgroup, col_E_type, col_F_verify, col_G_note)
# ============================================================================
VIEWPOINT_SHEETS = [
    (
        "SR_001",
        "Màn hình Tổng quan Kinh doanh & Sản phẩm (/admin/overview, /admin/products)",
        "KPI doanh thu/Try-On, biểu đồ 14 ngày, CRUD sản phẩm, Upload ảnh, Size Chart (cm) & Color Picker",
        [
            (1, "Màn hình SR_001\n(Tổng quan Kinh doanh & Sản phẩm)", "Tổng quan (/admin/overview)", "Action Center & 4 thẻ KPI", "Data", "Xác nhận hiển thị Action Center (Việc cần xử lý ngay) cho phép nhảy thẳng tới tab kèm bộ lọc, 4 thẻ KPI và Phân bố Size / Độ phủ 3D", ""),
            (2, None, None, "Biểu đồ doanh thu 14 ngày", "Hiển thị", "Xác nhận hiển thị đủ 14 cột ngày; hover từng cột hiện đúng ngày, doanh thu VND và số đơn", ""),
            (3, None, None, "Bảng Top sản phẩm bán chạy", "Data", "Xác nhận liệt kê top 5 sản phẩm bán chạy (không tính đơn hủy) và tổng lượt Body / Image Try-On / Fit Job", ""),
            (4, None, "Sản phẩm (/admin/products)", "Tìm kiếm & Bộ lọc", "Function", "Xác nhận tìm theo mã/tên/hãng và lọc theo Loại, Trạng thái (Đang bán/Đã ẩn) kèm phân trang chính xác", ""),
            (5, None, None, "Modal [Thêm sản phẩm]", "Validate", "Xác nhận tạo sản phẩm mới thành công; chặn mã slug trùng (409) và stretch_factor ngoài khoảng [0.5, 2.0]", ""),
            (6, None, None, "Upload ảnh sản phẩm", "Function", "Xác nhận tải file PNG/JPG/WEBP <= 5MB thành công, tự resize ảnh > 1600px và chặn ảnh > 25 triệu pixel (422)", "Đã fix Bug-ADM-01 (auto-resize <= 1600px, chặn > 25M px)"),
            (7, None, None, "Nút chọn nhanh Size", "Action", "Xác nhận bấm các chip XS..XXL, 28..34 tự động thêm/gỡ chính xác vào danh sách available_sizes", ""),
            (8, None, None, "Màu sắc (Color Picker)", "Giao diện", "Xác nhận chọn màu bằng Color Picker, nhập tên màu, đồng bộ mã Hex, nút [+ Thêm màu] và xóa màu hoạt động chuẩn", ""),
            (9, None, None, "Bảng Size Chart (cm)", "Function", "Xác nhận nhập/thêm/xóa dòng số đo Ngực/Eo/Mông/Vai/Dài/Ống trực tiếp dạng bảng và có scroll shadow cue trên Mobile 375px", "Đã fix UI-Bug-ADM-01"),
            (10, None, None, "Live Preview & Asset 3D Picker", "Data", "Xác nhận thẻ xem trước sản phẩm cập nhật trực tiếp và dropdown Asset 3D lấy đúng danh sách từ /api/body-builder/garments", ""),
            (11, None, None, "Nút [Ẩn / Mở bán]", "Action", "Xác nhận ẩn sản phẩm làm ẩn khỏi storefront nhưng vẫn quản lý được trong Admin và ghi Audit Log", ""),
            (12, None, None, "Nút [Xuất CSV toàn bộ]", "Function", "Xác nhận tải toàn bộ sản phẩm khớp bộ lọc (mọi trang) ra file CSV UTF-8 BOM mở bằng Excel không lỗi font", ""),
        ],
    ),
    (
        "SR_002",
        "Màn hình Kho & Biến thể SKU (/admin/inventory)",
        "Danh sách tồn kho SKU, cảnh báo tồn thấp <= 5, tạo/sửa SKU đồng bộ Size/Màu từ sản phẩm, nhập/xuất kho & lịch sử",
        [
            (1, "Màn hình SR_002\n(Kho & Biến thể SKU)", "Danh sách tồn kho", "Bảng SKU", "Hiển thị", "Xác nhận hiển thị đầy đủ SKU, Sản phẩm, Hãng, Size/Màu, Giá bán, Tồn kho và Trạng thái", ""),
            (2, None, None, "Cảnh báo tồn thấp (<= 5)", "Hiển thị", "Xác nhận SKU=0 hiện badge đỏ (Hết hàng), 1..5 hiện badge vàng (Sắp hết); tick checkbox lọc đúng SKU <= 5", ""),
            (3, None, None, "Tìm kiếm kho", "Function", "Xác nhận tìm kiếm chính xác theo mã SKU, tên sản phẩm, thương hiệu hoặc tên màu", ""),
            (4, None, "Quản lý Biến thể (SKU)", "Dropdown Size & Màu đồng bộ", "Function", "Xác nhận khi chọn/đổi Sản phẩm, 2 dropdown Size và Màu sắc tự đổ đúng 100% theo sản phẩm để khách mua được", ""),
            (5, None, None, "Kiểm tra trùng SKU", "Validate", "Xác nhận từ chối (409) khi tạo trùng mã SKU hoặc trùng cặp (product_id, size, color)", ""),
            (6, None, None, "Sửa SKU lệch màu cũ", "Hiển thị", "Xác nhận SKU cũ có màu/size không khớp sản phẩm hiện nhãn '(không khớp SP)' để Admin chọn lại cho đúng", "Bug-ADM-02: backend chưa tự chặn lệch màu khi gọi API trực tiếp"),
            (7, None, "Điều chỉnh tồn kho", "Nhập / Xuất kho (+/-)", "Function", "Xác nhận nhập (+10) mở bán biến thể ngay trên cửa hàng; chặn xuất âm vượt quá tồn kho hiện tại (409)", ""),
            (8, None, None, "Validate điều chỉnh", "Validate", "Xác nhận chặn số lượng = 0 hoặc bỏ trống lý do điều chỉnh kho", ""),
            (9, None, "Lịch sử & Xuất file", "Modal Lịch sử kho", "Data", "Xác nhận hiển thị thời gian, biến động +/-, tồn sau điều chỉnh và lý do theo thứ tự mới nhất", ""),
            (10, None, None, "Nút [Xuất CSV toàn bộ]", "Function", "Xác nhận tải toàn bộ SKU khớp bộ lọc (mọi trang) ra file CSV tồn kho UTF-8 BOM", "Đã fix UI-Bug-ADM-02"),
            (11, None, "Nhập kho hàng loạt", "Bulk Restock (atomic)", "Function", "Xác nhận tick chọn nhiều SKU và điều chỉnh tồn kho hàng loạt trong 1 transaction; rollback toàn bộ nếu 1 SKU âm tồn", ""),
        ],
    ),
    (
        "SR_003",
        "Màn hình Đơn hàng, Vận chuyển & Trả hàng (/admin/payments)",
        "Modal chi tiết đơn hàng, Stepper 4 bước, ràng buộc vận đơn trước Đóng gói, giao hàng 1-click, COD, Hủy đơn & Trả hàng 3 bước",
        [
            (1, "Màn hình SR_003\n(Đơn hàng, Vận chuyển & Trả hàng)", "Danh sách đơn hàng", "Tìm kiếm & Lọc kép", "Function", "Xác nhận tìm theo mã đơn và lọc chính xác theo Trạng thái đơn (status) + Thanh toán (unpaid/pending/paid)", ""),
            (2, None, "Modal Chi tiết đơn", "Bố cục Modal giữa màn hình", "Giao diện", "Xác nhận click [Chi tiết] bật modal rộng 880px giữa màn hình; đóng bằng nút X hoặc click nền tối", ""),
            (3, None, None, "Thanh tiến trình 4 bước", "Hiển thị", "Xác nhận hiển thị đúng 4 bước (Chờ xác nhận -> Đang đóng gói -> Đang giao -> Đã giao) và dòng gợi ý bước tiếp theo", ""),
            (4, None, "Vận chuyển (Shipping)", "Khóa nút [Đóng gói]", "Validate", "Xác nhận sau khi Xác nhận đơn, nút [Đóng gói] bị khóa cho tới khi Admin tạo vận đơn (nhập Đơn vị vận chuyển + Mã vận đơn)", ""),
            (5, None, None, "Form tạo vận đơn gọn", "Giao diện", "Xác nhận form chỉ có 2 trường Đơn vị vận chuyển & Mã vận đơn (bỏ phí ship); chỉ gọi GET /shipment đúng 1 lần", ""),
            (6, None, None, "Nút [Bàn giao vận chuyển]", "Function", "Xác nhận 1-click chuyển đơn sang Đang giao và tự động chuyển vận đơn sang Đang vận chuyển (ẩn 3 nút lặp dưới)", ""),
            (7, None, None, "Nút [Đánh dấu đã giao]", "Function", "Xác nhận 1-click tự động cập nhật cả vận đơn và đơn hàng sang Đã giao", ""),
            (8, None, None, "Nút [Giao không thành công]", "Action", "Xác nhận nút nằm ngay hàng trên; bấm xong hiện 2 nút [Giao lại] và [Hoàn hàng về kho] 1-click", ""),
            (9, None, "Thanh toán & Hủy đơn", "Xác nhận thu COD", "Function", "Xác nhận khung màu xanh chỉ hiện khi đơn COD đã giao & chưa thanh toán; nhập lý do -> chuyển payment_status=paid", ""),
            (10, None, None, "Khung [Hủy đơn hàng]", "Validate", "Xác nhận khóa Hủy đơn khi vận đơn đang chạy; tự mở & điền sẵn lý do khi vận đơn đã Hoàn hàng / Đã hủy", ""),
            (11, None, "Trả hàng 3 bước", "Duyệt ticket trả hàng", "Action", "Xác nhận Admin nhập lý do rồi bấm [Chấp nhận (Chờ hàng về)] hoặc [Hủy / Từ chối] ticket khách gửi", ""),
            (12, None, None, "Chờ hàng về -> Nhận & Hoàn tiền", "Function", "Xác nhận bấm [Đã nhận hàng & Hoàn tiền] tự chạy nhận hàng + nhập kho + tạo hoàn tiền; nếu COD chưa thu tự cuộn & highlight khung COD", "Đã fix UI-Bug-ADM-03"),
            (13, None, None, "Chờ hàng về -> Gửi lại hàng", "Function", "Xác nhận nhập lý do gửi lại + bấm [Gửi lại hàng] -> chuyển 'Đã gửi lại hàng cho khách', không hoàn tiền, không nhập kho", ""),
            (14, None, "Đối soát & Xuất file", "Hàng đợi đối soát & CSV", "Data", "Xác nhận xem sub-tab Hàng đợi đối soát và xuất CSV danh sách đơn hàng", "Bug-ADM-03: chưa nối cổng chi hộ tự động"),
        ],
    ),
    (
        "SR_004",
        "Màn hình Giám sát 3D/AI & Quản trị Người dùng (/admin/jobs, /admin/users, /admin/logs)",
        "Giám sát hàng đợi job 3D/AI, dung lượng dữ liệu, Retry/Hủy job, tạo tài khoản User/Admin, phân quyền RBAC & xuất CSV Nhật ký",
        [
            (1, "Màn hình SR_004\n(Giám sát 3D/AI & Quản trị User)", "Giám sát 3D / AI (/admin/jobs)", "3 sub-tab loại Job", "Function", "Xác nhận chuyển mượt giữa Image Try-On, Fit Jobs, Body 3D và lọc đúng theo trạng thái + xem error_json", ""),
            (2, None, None, "Thanh dung lượng lưu trữ", "Hiển thị", "Xác nhận hiển thị chính xác số file và dung lượng (MB) của data/outputs và data/assets", ""),
            (3, None, None, "Nút [Thử lại (Retry)]", "Action", "Xác nhận Retry job image_tryon đang failed chuyển về pending và xóa error_json cũ", "Blocked test chạy lại E2E bằng worker Blender nền"),
            (4, None, None, "Nút [Hủy job]", "Action", "Xác nhận Hủy job đang pending/running chuyển sang failed với mã ADMIN_CANCELLED và ghi Audit Log", ""),
            (5, None, "Quản lý Người dùng (/admin/users)", "Modal [Tạo tài khoản]", "Function", "Xác nhận Admin tạo trực tiếp tài khoản User/Admin đã xác thực sẵn (không cần OTP) ngay trên giao diện", ""),
            (6, None, None, "Validate tạo tài khoản", "Validate", "Xác nhận chặn mật khẩu yếu (422) và email trùng (409) với thông báo lỗi rõ ràng trong modal", ""),
            (7, None, None, "Nút icon [Đổi phân quyền]", "Function", "Xác nhận nâng/hạ quyền user <-> admin kèm hộp thoại xác nhận và ghi audit log admin_user_role_changed", ""),
            (8, None, None, "Bảo vệ Admin cuối cùng", "Security", "Xác nhận disable nút tự đổi quyền chính mình; backend chặn hạ quyền admin hoạt động cuối cùng (400)", ""),
            (9, None, None, "Modal [Chi tiết người dùng]", "Data", "Xác nhận hiển thị tổng đơn, tổng chi tiêu, địa chỉ giao hàng, hồ sơ số đo body_profile và 5 đơn gần nhất", ""),
            (10, None, "Nhật ký bảo mật (/admin/logs)", "Nút [Xuất CSV]", "Function", "Xác nhận xuất danh sách nhật ký bảo mật (đã Việt hóa) ra file CSV mở chuẩn trên Excel", ""),
        ],
    ),
]


# ============================================================================
# 2. TESTCASE API DATA (48 TCs across API001..API004: 44 Passed, 2 Failed, 2 Blocked)
#    Columns A..M match Testcase_template/Testcase API.xlsx exactly!
# ============================================================================
API_SHEETS = [
    (
        "API001 AdminAnalyticsProducts",
        "AdminAnalyticsProducts",
        "[API001] GET/POST/PUT/PATCH /api/v1/admin/analytics & /products (AdminAnalyticsProducts)",
        [
            ("ID-001", "RBAC", "User thường gọi GET /api/v1/admin/analytics & /products", "User thường đăng nhập", "Bearer user_token", "", "", "403 Forbidden", '{"error":{"code":"FORBIDDEN"}}', "Chặn truy cập, không thay đổi DB", "Passed", "Auto", "TC-ADM-01"),
            ("ID-002", "GET /analytics", "Admin lấy thống kê doanh thu, kho và Try-On 14 ngày", "Admin đăng nhập", "days=14", "days=14", "", "200 OK", '{"data":{"days":14,"commerce":{"daily_series":[14]},"catalog":{...},"tryon":{...}}}', "Đọc tổng hợp orders, products, bodies, jobs", "Passed", "Auto", "TC-ADM-02"),
            ("ID-003", "GET /analytics", "Từ chối tham số days ngoài biên [7..90]", "Admin đăng nhập", "days=3", "days=3", "", "422 Unprocessable Entity", '{"error":{"code":"VALIDATION_ERROR"}}', "Không thay đổi DB", "Passed", "Manual", ""),
            ("ID-004", "GET /products", "Lấy danh sách sản phẩm Admin gồm cả sản phẩm đã ẩn", "DB có SP is_active=false", "is_active=false", "is_active=false&page=1", "", "200 OK", '{"data":{"total":>=1,"items":[{"is_active":false,"variant_count":...}]}}', "Đọc products kèm tổng hợp product_variants", "Passed", "Auto", "TC-ADM-03"),
            ("ID-005", "POST /products", "Tạo sản phẩm mới kèm Size Chart (cm), màu sắc và Asset 3D", "Admin đăng nhập", "id=test-admin-polo, price=350000", "", '{"id":"test-admin-polo","name":"Áo Polo","price":"350000","size_chart":{"M":{"bust":98}},"colors":[{"name":"Đen","hex":"#111111"}]}', "201 Created", '{"data":{"id":"test-admin-polo","price":"350000"}}', "Thêm 1 dòng products + audit log admin_product_created", "Passed", "Auto", "TC-ADM-03"),
            ("ID-006", "POST /products", "Chặn tạo sản phẩm trùng mã ID", "SP test-admin-polo đã tồn tại", "id=test-admin-polo", "", '{"id":"test-admin-polo",...}', "409 Conflict", '{"error":{"code":"PRODUCT_EXISTS"}}', "Không tạo dòng trùng", "Passed", "Auto", "TC-ADM-03"),
            ("ID-007", "PUT /products", "Cập nhật giá bán, bảng màu và Size Chart sản phẩm", "SP test-admin-polo tồn tại", "price=380000", "product_id=test-admin-polo", '{"name":"Áo Polo Updated","price":"380000",...}', "200 OK", '{"data":{"price":"380000"}}', "Cập nhật products + audit log admin_product_updated", "Passed", "Auto", "TC-ADM-03"),
            ("ID-008", "PATCH /status", "Ẩn sản phẩm khỏi storefront bằng PATCH status", "SP đang is_active=true", "is_active=false", "product_id=test-admin-polo", '{"is_active":false}', "200 OK", '{"data":{"is_active":false}}', "products.is_active=False + audit log", "Passed", "Auto", "TC-ADM-03"),
            ("ID-009", "Upload Image", "Upload ảnh PNG hợp lệ và truy cập lại qua GET public", "Admin đăng nhập", "shirt.png (PNG hợp lệ)", "", "multipart/form-data (file=shirt.png)", "201 Created", '{"data":{"image_url":"/api/v1/products/images/<32hex>.png"}}', "Lưu file tại data/assets/product_images/ + audit log", "Passed", "Auto", "TC-ADM-06"),
            ("ID-010", "Upload Image", "Từ chối file không phải ảnh (text giả mạo)", "Admin đăng nhập", "evil.txt (text/plain)", "", "multipart/form-data (file=evil.txt)", "400 Bad Request", '{"error":{"code":"INVALID_IMAGE"}}', "Không lưu file lên ổ đĩa", "Passed", "Auto", "TC-ADM-06"),
            ("ID-011", "Upload Image", "Tự động resize ảnh > 1600px và chặn ảnh vượt 25 triệu pixel", "Admin đăng nhập", "wide.png (2000x1000) & huge_5k.png (5100x5100)", "", "multipart/form-data", "201 (resized=true, 1600x800) / 422 IMAGE_TOO_LARGE_DIMENSIONS", '{"data":{"resized":true,"width":1600,"height":800}} & {"error":{"code":"IMAGE_TOO_LARGE_DIMENSIONS"}}', "Lưu ảnh đã tối ưu <= 1600px; không lưu ảnh > 25M pixel", "Passed", "Auto", "TC-ADM-10 (đã fix Bug-ADM-01)"),
            ("ID-012", "Image Security", "Chặn Path Traversal trên GET /api/v1/products/images/{filename}", "Không cần đăng nhập", "filename=../../.env", "filename=../../.env", "", "404 Not Found", "Regex ^[a-f0-9]{32}\\.(png|jpg|webp)$ chặn truy cập", "Không đọc file ngoài thư mục product_images", "Passed", "Manual", ""),
            ("ID-013", "GET /analytics", "Trả về Action Center, size_distribution và products_with_3d", "Admin đăng nhập", "days=14", "days=14", "", "200 OK", '{"data":{"action_center":{...},"commerce":{"size_distribution":[...]},"catalog":{"products_with_3d":>=0}}}', "Đọc tổng hợp pending orders/returns, size distribution, catalog 3D", "Passed", "Auto", "TC-ADM-09"),
        ],
    ),
    (
        "API002 AdminInventorySKU",
        "AdminInventorySKU",
        "[API002] GET/POST/PUT /api/v1/admin/inventory & /variants (AdminInventorySKU)",
        [
            ("ID-001", "RBAC", "User thường cố tạo SKU hoặc điều chỉnh tồn kho", "User thường đăng nhập", "Bearer user_token", "product_id=coolmate-compact-tee", '{"sku":"TEST-SKU","size":"M","color":"Test"}', "403 Forbidden", '{"error":{"code":"FORBIDDEN"}}', "Không thay đổi DB", "Passed", "Auto", "TC-COM-01"),
            ("ID-002", "GET /inventory", "Lấy danh sách kho kèm total, product_name và lọc low_stock=true", "Admin đăng nhập", "low_stock=true&page_size=10", "low_stock=true&page_size=10", "", "200 OK", '{"data":{"total":>=0,"items":[{"product_name":"...","stock_quantity":<=5}]}}', "Đọc product_variants JOIN products", "Passed", "Auto", "TC-ADM-04"),
            ("ID-003", "GET /inventory", "Tìm kiếm tồn kho theo mã SKU hoặc tên sản phẩm", "Admin đăng nhập", "search=coolmate", "search=coolmate", "", "200 OK", '{"data":{"items":[chỉ SKU khớp từ khóa]}}', "Query ILIKE trên sku/name/brand/color", "Passed", "Manual", ""),
            ("ID-004", "POST /variants", "Tạo biến thể SKU mới kế thừa giá từ sản phẩm gốc", "SP coolmate-compact-tee tồn tại", "sku=TEST-SKU", "product_id=coolmate-compact-tee", '{"sku":"TEST-SKU","size":"M","color":"Trắng Basic"}', "201 Created", '{"data":{"price":"199000","stock_quantity":0,"available":false}}', "Thêm product_variants + audit log commerce.variant.created", "Passed", "Auto", "TC-COM-01"),
            ("ID-005", "POST /variants", "Chặn tạo trùng mã SKU hoặc trùng cặp size/màu", "SKU TEST-SKU đã tồn tại", "sku=TEST-SKU", "product_id=coolmate-compact-tee", '{"sku":"TEST-SKU","size":"M","color":"Trắng Basic"}', "409 Conflict", '{"error":{"code":"VARIANT_CONFLICT"}}', "Rollback transaction", "Passed", "Auto", "TC-COM-01"),
            ("ID-006", "POST /inventory", "Nhập kho dương (+10) mở bán biến thể ngay trên cửa hàng", "SKU tồn=0", "quantity=10", "variant_id={id}", '{"quantity":10,"reason":"Nhập kho bổ sung"}', "200 OK", '{"data":{"stock_quantity":10}}', "Cập nhật atomic + ghi inventory_movements", "Passed", "Auto", "TC-COM-01"),
            ("ID-007", "POST /inventory", "Chặn xuất kho âm vượt quá số lượng tồn hiện có", "SKU tồn=2", "quantity=-3", "variant_id={id}", '{"quantity":-3,"reason":"Xuất kho"}', "409 Conflict", '{"error":{"code":"INVENTORY_CONFLICT"}}', "Tồn kho giữ nguyên = 2", "Passed", "Auto", "TC-COM-01"),
            ("ID-008", "GET /history", "Xem lịch sử biến động nhập/xuất kho của biến thể", "SKU đã có giao dịch kho", "page=1", "variant_id={id}", "", "200 OK", '{"data":[{"quantity":10,"balance_after":10,"reason":"..."}]}', "Đọc bảng inventory_movements", "Passed", "Auto", "TC-COM-01"),
            ("ID-009", "Variant Sync", "Chặn tạo SKU có màu sắc không khớp danh mục colors của sản phẩm", "SP chỉ có màu 'Đen Huyền Bí'", "color='Đen' (lệch tên)", "product_id=coolmate-compact-tee", '{"sku":"SKU-MISMATCH","size":"M","color":"Đen"}', "422 Unprocessable Entity", "Kỳ vọng chặn lệch màu; thực tế trả 201 vì mới chặn ở dropdown FE", "Lưu SKU lệch màu vào DB", "Failed", "Manual", "Bug-ADM-02: Backend commerce.py chưa validate color/size theo ProductRecord"),
            ("ID-010", "PUT /variants", "Vô hiệu hóa SKU (is_active=false) ẩn khỏi API mua hàng", "SKU đang active", "is_active=false", "variant_id={id}", '{"sku":"TEST-SKU","size":"M","color":"Trắng Basic","is_active":false}', "200 OK", "GET /api/v1/variants/{id} trả 404", "product_variants.is_active=False", "Passed", "Auto", "TC-COM-01"),
            ("ID-011", "POST /bulk-adjust", "Nhập/xuất kho hàng loạt atomic và rollback khi 1 SKU vượt tồn", "Có 2 SKU tồn=0", "variant_ids=[id1,id2], quantity=+7 rồi -10", "", '{"variant_ids":["id1","id2"],"quantity":7,"reason":"Nhập lô mới"}', "200 OK (+7) / 409 INVENTORY_CONFLICT (-10 rollback)", '{"data":{"updated_count":2}} & 409 rollback giữ nguyên tồn=7', "Cập nhật đồng loạt + ghi inventory_movements + audit log", "Passed", "Auto", "TC-ADM-11"),
        ],
    ),
    (
        "API003 AdminOrdersShipReturn",
        "AdminOrdersShipReturn",
        "[API003] GET/POST/PATCH /api/v1/admin/orders, /shipments & /returns (AdminOrdersShipReturn)",
        [
            ("ID-001", "GET /orders", "Lọc danh sách đơn hàng theo status và payment_status", "DB có nhiều đơn hàng", "status=pending&payment_status=unpaid", "status=pending&payment_status=unpaid", "", "200 OK", '{"data":{"items":[chỉ đơn pending & unpaid]}}', "Đọc bảng orders", "Passed", "Manual", "Đã sửa bug FE gửi nhầm order_status"),
            ("ID-002", "PATCH /status", "Chuyển trạng thái đơn hợp lệ pending -> confirmed -> packing", "Đơn ở trạng thái pending", "status=confirmed", "order_id={id}", '{"status":"confirmed"}', "200 OK", '{"data":{"order_status":"confirmed"}}', "Cập nhật orders + order_status_history", "Passed", "Manual", ""),
            ("ID-003", "POST /shipment", "Tạo vận đơn thủ công với shipping_fee='0'", "Đơn ở trạng thái confirmed", "Viettel / VT001 / fee=0", "order_id={id}", '{"carrier":"Viettel","tracking_number":"VT001","shipping_fee":"0"}', "201 Created", '{"data":{"status":"created","shipping_fee":"0"}}', "Thêm shipments + shipment_events", "Passed", "Manual", ""),
            ("ID-004", "PATCH /status", "Chặn bàn giao vận chuyển khi vận đơn đã hoàn hàng (returned)", "Đơn packing, vận đơn returned", "status=shipping", "order_id={id}", '{"status":"shipping"}', "409 Conflict", '{"error":{"code":"SHIPMENT_NOT_DISPATCHABLE"}}', "Đơn giữ nguyên trạng thái", "Passed", "Manual", ""),
            ("ID-005", "PATCH /status", "Chặn đánh dấu đơn đã giao khi vận đơn chưa delivered", "Đơn shipping, vận đơn in_transit", "status=delivered", "order_id={id}", '{"status":"delivered"}', "409 Conflict", '{"error":{"code":"SHIPMENT_NOT_DELIVERED"}}', "Đơn giữ nguyên shipping", "Passed", "Manual", ""),
            ("ID-006", "PATCH /status", "Chặn hủy đơn khi vận đơn vẫn đang vận chuyển (in_transit)", "Đơn shipping, vận đơn in_transit", "status=cancelled", "order_id={id}", '{"status":"cancelled","note":"Hủy"}', "409 Conflict", '{"error":{"code":"SHIPMENT_ACTIVE"}}', "Không hủy đơn, không hoàn kho", "Passed", "Manual", ""),
            ("ID-007", "PATCH /status", "Hủy đơn sau khi vận đơn đã returned giúp tự động hoàn kho", "Đơn shipping, vận đơn returned", "status=cancelled", "order_id={id}", '{"status":"cancelled","note":"Hoàn hàng về kho"}', "200 OK", '{"data":{"order_status":"cancelled"}}', "Cộng lại stock_quantity + ghi inventory_movements", "Passed", "Manual", ""),
            ("ID-008", "POST /confirm-cod", "Xác nhận đã thu COD cho đơn đã giao thành công", "Đơn COD delivered & unpaid", "reason=Đã đối soát bưu tá", "payment_id={pid}", '{"reason":"Đã đối soát bưu tá"}', "200 OK", '{"data":{"payment_status":"paid"}}', "Cập nhật payments + payment_events", "Passed", "Manual", ""),
            ("ID-009", "POST /decision", "Admin duyệt ticket trả hàng sang trạng thái Chờ hàng về (approved)", "Khách đã tạo return requested", "decision=approved", "return_id={rid}", '{"decision":"approved","reason":"Đồng ý trả hàng"}', "200 OK", '{"data":{"status":"approved"}}', "Cập nhật return_requests + audit log", "Passed", "Manual", ""),
            ("ID-010", "Return Flow", "Nhận hàng hoàn -> kiểm định sellable -> tạo hoàn tiền thành công", "Return approved, đơn đã thu COD", "sellable=1, damaged=0, rejected=0", "return_id={rid}", '{"sellable":1,"damaged":0,"rejected":0,"note":"Nguyên vẹn"}', "200 OK", '{"data":{"status":"refund_requested","refund_id":"..."}}', "Nhập lại kho + tạo payment_refunds", "Passed", "Manual", ""),
            ("ID-011", "Refund Auto", "Chuyển tiền hoàn tự động về tài khoản ngân hàng của khách", "Lệnh hoàn tiền đã tạo", "return_id={rid}", "return_id={rid}", "", "200 OK", "Kỳ vọng completed đã giải ngân; thực tế dừng ở pending_external", "Chưa có trạng thái hoàn tiền tự động từ cổng thanh toán", "Failed", "Manual", "Bug-ADM-03: Chưa tích hợp cổng chi hộ/ngân hàng tự động"),
            ("ID-012", "Reconciliation", "Đối soát tự động giao dịch VNPay Sandbox qua IPN", "Cần credentials VNPay Sandbox", "VNPAY_TMN_CODE thật", "page=1&page_size=20", "", "200 OK", "Đồng bộ giao dịch đối soát từ VNPay", "Phụ thuộc môi trường VNPay Sandbox", "Blocked", "Manual", "Chưa có credentials VNPay Sandbox trong .env"),
        ],
    ),
    (
        "API004 AdminJobsUsersRBAC",
        "AdminJobsUsersRBAC",
        "[API004] GET/POST/PATCH /api/v1/admin/jobs, /storage & /users (AdminJobsUsersRBAC)",
        [
            ("ID-001", "GET /jobs", "Giám sát danh sách 3 loại job (image_tryon, tryon, body)", "Admin đăng nhập", "kind=image_tryon / tryon / body", "kind=image_tryon&page=1", "", "200 OK", '{"data":{"kind":"image_tryon","items":[...],"total":...}}', "Đọc image_tryon_jobs / tryon_jobs / bodies", "Passed", "Auto", "TC-ADM-02"),
            ("ID-002", "GET /storage", "Thống kê số file & dung lượng data/outputs và data/assets", "Admin đăng nhập", "-", "", "", "200 OK", '{"data":{"outputs":{"total_mb":...},"assets":{...},"total_mb":...}}', "Đọc dung lượng đĩa read-only", "Passed", "Auto", "TC-ADM-07"),
            ("ID-003", "POST /retry", "Thử lại (Retry) job image_tryon đang ở trạng thái failed", "Job imgjob-ops-1 đang failed", "job_id=imgjob-ops-1", "job_id=imgjob-ops-1", "", "200 OK", '{"data":{"job_id":"imgjob-ops-1","status":"pending"}}', "status=pending, error_json=NULL + audit log admin_job_retried", "Passed", "Auto", "TC-ADM-07"),
            ("ID-004", "POST /cancel", "Hủy job image_tryon đang treo ở trạng thái pending/running", "Job imgjob-ops-1 đang pending", "job_id=imgjob-ops-1", "job_id=imgjob-ops-1", "", "200 OK", '{"data":{"job_id":"imgjob-ops-1","status":"failed"}}', "error_json.code=ADMIN_CANCELLED + audit log admin_job_cancelled", "Passed", "Auto", "TC-ADM-07"),
            ("ID-005", "POST /retry", "Chặn Retry job không ở trạng thái failed", "Job đang pending/completed", "job_id đang pending", "job_id={id}", "", "409 Conflict", '{"error":{"code":"JOB_NOT_FAILED"}}', "Không thay đổi DB", "Passed", "Manual", ""),
            ("ID-006", "GET /summary", "Lấy hồ sơ tổng quan User (đơn hàng, chi tiêu, địa chỉ, body)", "User tồn tại trong DB", "user_id=phase0-user-a", "user_id=phase0-user-a", "", "200 OK", '{"data":{"orders_count":...,"total_spent":"...","addresses":[...]}}', "Đọc users, orders, user_addresses", "Passed", "Auto", "TC-ADM-05"),
            ("ID-007", "POST /users", "Admin tạo trực tiếp tài khoản Admin/User đã xác thực sẵn", "Admin đăng nhập", "staff@tryon.dev / Staff@2026!", "", '{"full_name":"Staff Admin","email":"staff@tryon.dev","password":"Staff@2026!","role":"admin","is_verified":true}', "201 Created", '{"data":{"email":"staff@tryon.dev","role":"admin","is_verified":true}}', "Thêm users + audit log admin_user_created", "Passed", "Auto", "TC-ADM-08"),
            ("ID-008", "POST /users", "Chặn tạo tài khoản với mật khẩu yếu (password123)", "Admin đăng nhập", "password=password123", "", '{"full_name":"Weak","email":"weak@tryon.dev","password":"password123","role":"user"}', "422 Unprocessable Entity", '{"error":{"code":"WEAK_PASSWORD"}}', "Không tạo user", "Passed", "Auto", "TC-ADM-08"),
            ("ID-009", "POST /users", "Chặn tạo tài khoản trùng email đã tồn tại", "staff@tryon.dev đã có", "email=staff@tryon.dev", "", '{"full_name":"Dup","email":"staff@tryon.dev","password":"Staff@2026!","role":"user"}', "409 Conflict", '{"error":{"code":"EMAIL_EXISTS"}}', "Không tạo dòng trùng", "Passed", "Auto", "TC-ADM-08"),
            ("ID-010", "PATCH /role", "Chặn Admin tự hạ quyền của chính mình", "Admin đang đăng nhập", "role=user cho self", "user_id={self_id}", '{"role":"user"}', "400 Bad Request", '{"error":{"code":"SELF_DEMOTION_FORBIDDEN"}}', "role giữ nguyên admin", "Passed", "Auto", "TC-ADM-05"),
            ("ID-011", "PATCH /role", "Chặn hạ quyền Admin đang hoạt động cuối cùng", "Chỉ còn 1 admin active", "role=user", "user_id={last_admin_id}", '{"role":"user"}', "400 Bad Request", '{"error":{"code":"LAST_ADMIN_FORBIDDEN"}}', "Đảm bảo hệ thống luôn có >= 1 admin", "Passed", "Manual", ""),
            ("ID-012", "Blender Worker", "Worker Blender tự động pick và chạy lại job sau khi bấm Retry", "Cần Blender 4.x/5.x + MPFB2 chạy nền", "Job image_tryon sau retry", "job_id={id}", "", "200 OK (completed)", "Job chạy xong chuyển completed và sinh file GLB mới", "Phụ thuộc tiến trình worker Blender local", "Blocked", "Manual", "Môi trường test CI không chạy nền Blender"),
        ],
    ),
]


# ============================================================================
# 3. TESTCASE SCREEN DATA (42 TCs across SR_001..SR_004: 41 Passed, 0 Failed, 1 Blocked)
#    Columns A..K match Testcase_template/Testcase Screen.xlsx exactly!
# ============================================================================
SCREEN_SHEETS = [
    (
        "SR_001",
        "Màn hình Tổng quan Kinh doanh & Sản phẩm",
        [
            ("ID-001", "Tổng quan (/admin/overview)", "UI", "UI", "1. Đăng nhập Admin tại /admin/overview", "Xác minh hiển thị Action Center (Việc cần xử lý ngay), 4 thẻ KPI, biểu đồ 14 ngày và Phân bố Size / Độ phủ 3D", "1. Mở /admin/overview\n2. Quan sát Action Center, 4 thẻ KPI, biểu đồ 14 cột và panel Size/3D\n3. Click thẻ [SKU cần nhập kho]", "Tại bước 2 & 3:\n- Hiển thị đủ Action Center, KPI, biểu đồ và Độ phủ 3D\n- Click thẻ nhảy thẳng sang Kho & Biến thể kèm bộ lọc tồn thấp", "Passed", "Auto", "TC-E2E-ADMIN-05 (Playwright)"),
            ("ID-002", "Sản phẩm (/admin/products)", "Action", "Function", "1. Đang ở tab [Sản phẩm] (/admin/products)", "Xác nhận tìm kiếm theo tên/mã và lọc theo loại, trạng thái Đang bán/Đã ẩn", "1. Gõ 'coolmate' vào ô tìm kiếm\n2. Chọn bộ lọc Loại và Trạng thái\n3. Click [Làm mới]", "Tại bước 2:\n- Bảng lọc đúng sản phẩm khớp điều kiện\n- Hiển thị thumbnail, giá, size, 3D Asset và tổng tồn", "Passed", "Auto", "TC-E2E-ADMIN-06 (Playwright)"),
            ("ID-003", "Thêm sản phẩm", "Action", "Function", "1. Đang ở tab /admin/products", "Xác nhận tạo sản phẩm mới thành công và hiển thị trên bảng", "1. Click [Thêm sản phẩm]\n2. Nhập mã slug, tên, hãng, giá, chất liệu\n3. Chọn size, màu, nhập bảng Size Chart\n4. Click [Tạo sản phẩm]", "Tại bước 4:\n- Hiện Toast xanh báo tạo thành công\n- Đóng modal và hiển thị SP mới ở đầu danh sách", "Passed", "Auto", "TC-E2E-ADMIN-06 (Playwright)"),
            ("ID-004", "Upload ảnh sản phẩm", "Action", "Function", "1. Đang mở modal Thêm/Sửa sản phẩm", "Xác nhận tải ảnh PNG/JPG từ máy và hiển thị ảnh xem trước ngay lập tức", "1. Click nút [Tải ảnh]\n2. Chọn file PNG <= 5MB\n3. Quan sát ô URL và ảnh thumbnail", "Tại bước 3:\n- Tự điền URL /api/v1/products/images/...\n- Ảnh preview hiển thị rõ nét ngay cạnh ô nhập", "Passed", "Manual", ""),
            ("ID-005", "Upload ảnh sản phẩm", "Data", "Validate", "1. Đang mở modal Thêm/Sửa sản phẩm", "Xác minh từ chối file không phải ảnh hợp lệ (file text đổi đuôi)", "1. Chọn file text lỗi\n2. Click [Tải ảnh]", "Tại bước 2:\n- Hiển thị cảnh báo đỏ 'File tải lên không phải ảnh hợp lệ'\n- Không ghi đè URL ảnh cũ", "Passed", "Manual", ""),
            ("ID-006", "Chọn nhanh Size", "UI", "UI", "1. Đang mở modal Thêm/Sửa sản phẩm", "Xác minh các chip size nhanh (XS..XXL, 28..34) bật/tắt đồng bộ với ô danh sách size", "1. Click chip [XL] và [XXL]\n2. Quan sát ô [Các size]\n3. Click lại chip [XXL]", "Tại bước 2 & 3:\n- Chip sáng màu tối khi bật\n- Ô [Các size] tự thêm/gỡ đúng size vừa bấm", "Passed", "Auto", "TC-E2E-ADMIN-06 (Playwright)"),
            ("ID-007", "Màu sắc (Color Picker)", "UI", "UI", "1. Đang mở modal Thêm/Sửa sản phẩm", "Xác minh dùng Color Picker thêm màu mới, đồng bộ mã Hex và xóa màu", "1. Click [+ Thêm màu]\n2. Chọn màu trên Color Picker và nhập tên 'Đỏ Đô'\n3. Click icon thùng rác xóa 1 màu", "Tại bước 2 & 3:\n- Mã Hex tự cập nhật theo Color Picker\n- Lưu xong màu mới hiển thị đúng trên trang Sản phẩm", "Passed", "Auto", "TC-E2E-ADMIN-06 (Playwright)"),
            ("ID-008", "Bảng Size Chart (cm)", "Action", "Function", "1. Đang mở modal Sửa sản phẩm", "Xác nhận thêm/sửa/xóa dòng số đo theo cm trong bảng Size Chart không cần gõ JSON", "1. Click [+ Thêm dòng size]\n2. Nhập size XL (Ngực 110, Eo 106, Dài 74)\n3. Click [Lưu thay đổi] rồi mở lại modal", "Tại bước 3:\n- Lưu thành công và giữ nguyên đúng số đo khi mở lại", "Passed", "Manual", ""),
            ("ID-009", "Ẩn / Mở bán & Xuất CSV", "Action", "Function", "1. Đang ở tab /admin/products", "Xác nhận ẩn sản phẩm khỏi storefront và xuất file CSV tiếng Việt chuẩn", "1. Click icon Ẩn ở 1 sản phẩm\n2. Click nút [Xuất CSV]", "Tại bước 1: Badge đổi sang 'Đã ẩn'\nTại bước 2: File CSV tải về mở trên Excel không lỗi font", "Passed", "Manual", ""),
            ("ID-010", "Responsive Mobile", "UI", "UI", "1. Mở /admin/products trên Mobile 375px", "Xác minh bảng Size Chart và bảng quản trị có chỉ báo cuộn ngang mượt trên màn hình nhỏ 375px", "1. Thu nhỏ trình duyệt xuống 375x812\n2. Mở modal Sửa sản phẩm và cuộn xuống bảng Size Chart", "Tại bước 2:\n- Bảng có gradient shadow cue 2 cạnh gợi ý cuộn ngang mượt trên cảm ứng", "Passed", "Manual", "Đã fix UI-Bug-ADM-01"),
            ("ID-011", "Live Preview & Asset 3D", "UI", "UI", "1. Đang mở modal Thêm/Sửa sản phẩm", "Xác minh thẻ Live Preview cập nhật tức thì và dropdown chọn Asset 3D lấy đúng dữ liệu thật", "1. Nhập tên, giá, chọn ảnh và chọn 1 mẫu trong dropdown [Liên kết Asset 3D]\n2. Quan sát khung Xem trước thẻ sản phẩm", "Tại bước 2:\n- Thẻ preview cập nhật ngay tên, giá, màu, size và badge [Có Try-On 3D]", "Passed", "Manual", ""),
        ],
    ),
    (
        "SR_002",
        "Màn hình Kho & Biến thể (SKU)",
        [
            ("ID-001", "Danh sách & Cảnh báo", "UI", "UI", "1. Đang ở tab [Kho & Biến thể] (/admin/inventory)", "Xác minh hiển thị badge Hết hàng (đỏ), Sắp hết (vàng) và checkbox lọc SKU <= 5", "1. Quan sát cột Tồn kho\n2. Tick checkbox [Chỉ hiện SKU sắp hết / hết hàng (<= 5)]", "Tại bước 1 & 2:\n- SKU=0 màu đỏ, 1..5 màu vàng\n- Tick lọc chỉ giữ lại các SKU tồn <= 5", "Passed", "Manual", ""),
            ("ID-002", "Thêm SKU - Đồng bộ SP", "Action", "Function", "1. Đang ở tab /admin/inventory", "Xác nhận dropdown Size và Màu sắc tự đổ đúng theo sản phẩm khi chọn/đổi sản phẩm", "1. Click [Thêm SKU]\n2. Chọn đổi sản phẩm trong dropdown\n3. Kiểm tra 2 dropdown Size và Màu sắc", "Tại bước 3:\n- Size và Màu sắc khớp 100% với sản phẩm đã chọn", "Passed", "Auto", "TC-E2E-ADMIN-07 (Playwright)"),
            ("ID-003", "Thêm SKU - Trùng mã", "Data", "Validate", "1. Đang mở modal Thêm SKU", "Xác minh báo lỗi khi nhập mã SKU trùng với biến thể đã tồn tại", "1. Nhập mã SKU đã có\n2. Click [Lưu SKU]", "Tại bước 2:\n- Hiển thị Toast đỏ báo lỗi trùng SKU/biến thể", "Passed", "Manual", ""),
            ("ID-004", "Sửa SKU lệch màu", "UI", "UI", "1. Có SKU cũ lệch tên màu với sản phẩm", "Xác minh dropdown gắn nhãn '(không khớp SP)' giúp Admin phát hiện và chọn lại đúng màu", "1. Click icon Sửa ở SKU bị lệch màu\n2. Mở dropdown Màu sắc", "Tại bước 2:\n- Option cũ hiện nhãn '(không khớp SP)'\n- Chọn lại màu chuẩn và lưu thành công", "Passed", "Manual", ""),
            ("ID-005", "Nhập kho (+10) & Mua hàng", "Action", "Function", "1. SKU có tồn kho = 0", "Xác nhận nhập +10 mở bán ngay cho khách đặt hàng trên storefront", "1. Click icon mũi tên lên/xuống ở SKU\n2. Nhập +10, lý do 'Nhập kho bổ sung' -> [Xác nhận kho]\n3. Mở trang Sản phẩm chọn đúng size/màu", "Tại bước 2: Tồn kho cập nhật lên 10\nTại bước 3: Nút [Thêm vào giỏ hàng] sáng lên, mua được ngay", "Passed", "Auto", "TC-E2E-ADMIN-07 (Playwright)"),
            ("ID-006", "Xuất kho quá tồn", "Data", "Validate", "1. SKU có tồn kho = 2", "Xác minh chặn xuất kho âm vượt quá số lượng tồn hiện tại", "1. Mở modal Nhập/Xuất kho\n2. Nhập -5 và lý do -> [Xác nhận kho]", "Tại bước 2:\n- Hiện Toast đỏ báo lỗi tồn kho không đủ\n- Số tồn giữ nguyên = 2", "Passed", "Manual", ""),
            ("ID-007", "Điều chỉnh số lượng = 0", "Data", "Validate", "1. Đang mở modal Nhập/Xuất kho", "Xác minh chặn khi nhập số lượng điều chỉnh bằng 0", "1. Nhập số lượng 0\n2. Click [Xác nhận kho]", "Tại bước 2:\n- Hiện Toast đỏ 'Số lượng điều chỉnh phải là số nguyên khác 0'", "Passed", "Manual", ""),
            ("ID-008", "Lịch sử kho", "Action", "Function", "1. SKU đã có ít nhất 1 lần nhập kho", "Xác nhận mở modal Lịch sử kho hiển thị đúng biến động và tồn sau điều chỉnh", "1. Click icon Lịch sử ở dòng SKU\n2. Kiểm tra dữ liệu bảng", "Tại bước 2:\n- Hiển thị đúng thời gian, mức +/-, tồn sau điều chỉnh và lý do", "Passed", "Manual", ""),
            ("ID-009", "Xuất CSV toàn bộ kho", "Action", "Function", "1. DB có > 15 SKU (nhiều hơn 1 trang)", "Xác nhận bấm [Xuất CSV] duyệt tất cả các trang để xuất toàn bộ danh sách tồn kho", "1. Đứng tại trang 1 của /admin/inventory\n2. Click [Xuất CSV]\n3. Mở file CSV kiểm tra tổng số dòng", "Tại bước 3:\n- File CSV xuất đầy đủ toàn bộ SKU khớp bộ lọc (không bị cắt ở 15 dòng trang 1)", "Passed", "Manual", "Đã fix UI-Bug-ADM-02"),
            ("ID-010", "Nhập kho hàng loạt (Bulk)", "Action", "Function", "1. Có ít nhất 2 SKU trong /admin/inventory", "Xác nhận tick chọn nhiều SKU và bấm [Nhập / Xuất hàng loạt] cập nhật tồn kho cùng lúc", "1. Tick chọn 2 SKU trên bảng\n2. Click [Nhập / Xuất hàng loạt], nhập +5 và lý do -> [Áp dụng hàng loạt]", "Tại bước 2:\n- Thanh action xanh hiện số SKU đã chọn\n- Cập nhật đồng loạt tồn kho cả 2 SKU kèm Toast xanh", "Passed", "Manual", ""),
        ],
    ),
    (
        "SR_003",
        "Màn hình Đơn hàng, Vận chuyển & Trả hàng",
        [
            ("ID-001", "Lọc danh sách đơn", "Action", "Function", "1. Đang ở tab [Đơn hàng & Thanh toán] (/admin/payments)", "Xác nhận lọc chính xác theo Trạng thái đơn và Trạng thái thanh toán", "1. Chọn Trạng thái đơn = [Chờ xác nhận]\n2. Chọn Thanh toán = [Chưa thanh toán]", "Tại bước 2:\n- Bảng chỉ hiển thị các đơn khớp đồng thời cả 2 bộ lọc", "Passed", "Auto", "TC-E2E-ADMIN-08 (Playwright)"),
            ("ID-002", "Modal chi tiết đơn", "UI", "UI", "1. Đang ở tab /admin/payments", "Xác minh click [Chi tiết] bật modal giữa màn hình thay vì đẩy xuống cuối trang", "1. Click [Chi tiết] ở 1 đơn hàng\n2. Quan sát modal\n3. Click nút [X] hoặc nền tối để đóng", "Tại bước 2 & 3:\n- Modal rộng 880px bật giữa màn hình, cuộn gọn bên trong và đóng sạch", "Passed", "Manual", ""),
            ("ID-003", "Stepper 4 bước", "UI", "UI", "1. Đang mở modal chi tiết đơn hàng", "Xác minh hiển thị thanh tiến trình 4 bước (Chờ xác nhận -> Đang đóng gói -> Đang giao -> Đã giao)", "1. Quan sát màu sắc 4 bước qua từng trạng thái đơn", "Tại bước 1:\n- Bước xong màu xanh lá, bước hiện tại xanh dương, bước chưa tới màu xám", "Passed", "Manual", ""),
            ("ID-004", "Khóa bước Đóng gói", "Data", "Validate", "1. Đơn vừa bấm [Xác nhận đơn], chưa có vận đơn", "Xác minh nút [Đóng gói] bị khóa cho tới khi thêm đơn vị vận chuyển", "1. Click [Xác nhận đơn]\n2. Kiểm tra nút [Đóng gói]\n3. Nhập Đơn vị vận chuyển + Mã vận đơn -> [Tạo vận đơn]", "Tại bước 2: Nút [Đóng gói] disable kèm nhắc\nTại bước 3: Tạo vận đơn xong nút tự sáng lên ngay", "Passed", "Manual", ""),
            ("ID-005", "Form tạo vận đơn gọn", "UI", "UI", "1. Đơn đã xác nhận, chưa có vận đơn", "Xác minh form tạo vận đơn không hỏi phí ship và không lặp request GET /shipment", "1. Mở DevTools -> Network\n2. Quan sát form tạo vận đơn và tạo mã mới", "Tại bước 2:\n- Chỉ có 2 ô (Đơn vị vận chuyển, Mã vận đơn), không có ô phí ship\n- Chỉ gọi GET /shipment đúng 1 lần", "Passed", "Manual", ""),
            ("ID-006", "Bàn giao 1-click", "Action", "Function", "1. Đơn Đang đóng gói đã có vận đơn", "Xác nhận bấm [Bàn giao vận chuyển] tự chuyển cả đơn và vận đơn sang Đang vận chuyển", "1. Click [Đóng gói] -> [Bàn giao vận chuyển]\n2. Kiểm tra khung Theo dõi vận chuyển", "Tại bước 2:\n- Đơn sang bước 3 (Đang giao), vận đơn tự thêm mốc Đang vận chuyển\n- Không còn 3 nút lặp phía dưới", "Passed", "Manual", ""),
            ("ID-007", "Đánh dấu đã giao 1-click", "Action", "Function", "1. Đơn Đang giao, vận đơn Đang vận chuyển", "Xác nhận bấm [Đánh dấu đã giao] tự đồng bộ cả vận đơn và đơn sang Đã giao", "1. Click [Đánh dấu đã giao]", "Tại bước 1:\n- Đơn sang bước 4 (Đã giao), vận đơn sang Đã giao\n- Hiện khung xác nhận thu COD", "Passed", "Manual", ""),
            ("ID-008", "Giao không thành công", "Action", "Function", "1. Đơn Đang giao, vận đơn Đang vận chuyển", "Xác nhận bấm [Giao không thành công] ở hàng trên -> hiện [Giao lại] và [Hoàn hàng về kho]", "1. Click [Giao không thành công]\n2. Click [Hoàn hàng về kho] -> Xác nhận", "Tại bước 2:\n- Vận đơn sang 'Đã hoàn hàng', ẩn nút giao\n- Ô Hủy đơn tự điền sẵn lý do 'Hoàn hàng về kho'", "Passed", "Manual", ""),
            ("ID-009", "Khóa hủy khi đang ship", "Data", "Validate", "1. Đơn Đang giao, vận đơn Đang vận chuyển", "Xác minh khung Hủy đơn bị khóa kèm giải thích khi vận đơn chưa hủy/hoàn", "1. Cuộn xuống khung Hủy đơn hàng\n2. Kiểm tra trạng thái input và nút [Hủy đơn]", "Tại bước 2:\n- Hiển thị dòng nhắc màu đỏ và disable nút [Hủy đơn]", "Passed", "Manual", ""),
            ("ID-010", "Trả hàng - Duyệt ticket", "Action", "Function", "1. Khách đã gửi ticket trả hàng cho đơn Đã giao", "Xác nhận Admin bấm [Chấp nhận (Chờ hàng về)] chuyển trạng thái sang Chờ hàng về", "1. Nhập lý do duyệt\n2. Click [Chấp nhận (Chờ hàng về)]", "Tại bước 2:\n- Badge đổi sang 'Chờ hàng về'\n- Hiện 2 nút: [Đã nhận hàng & Hoàn tiền] và [Gửi lại hàng]", "Passed", "Manual", ""),
            ("ID-011", "Trả hàng - Gửi lại hàng", "Action", "Function", "1. Ticket trả hàng ở trạng thái Chờ hàng về", "Xác nhận nhập lý do và bấm [Gửi lại hàng] từ chối hoàn tiền", "1. Nhập lý do 'Sản phẩm rách tem'\n2. Click [Gửi lại hàng]", "Tại bước 2:\n- Trạng thái đổi thành 'Đã gửi lại hàng cho khách'\n- Hiển thị rõ lý do, không hoàn tiền và không nhập lại kho", "Passed", "Manual", ""),
            ("ID-012", "Trả hàng khi chưa thu COD", "UI", "UI", "1. Ticket Chờ hàng về nhưng đơn COD chưa bấm Xác nhận thu COD", "Xác minh khi bấm [Đã nhận hàng & Hoàn tiền] trên đơn chưa thu COD sẽ tự cuộn & highlight khung Xác nhận COD", "1. Click [Đã nhận hàng & Hoàn tiền]\n2. Quan sát phản hồi giao diện trong modal", "Tại bước 2:\n- Nhập kho xong, hiện thông báo nhắc và tự động cuộn mượt + nháy viền xanh khung Xác nhận đã thu COD bên dưới", "Passed", "Manual", "Đã fix UI-Bug-ADM-03"),
        ],
    ),
    (
        "SR_004",
        "Màn hình Giám sát 3D/AI & Quản trị User",
        [
            ("ID-001", "Giám sát 3D/AI - Chuyển tab", "Action", "Function", "1. Đang ở tab [Giám sát 3D / AI] (/admin/jobs)", "Xác nhận chuyển giữa 3 sub-tab Image Try-On / Fit Jobs / Body 3D và lọc trạng thái", "1. Click lần lượt 3 sub-tab\n2. Chọn trạng thái [failed] ở dropdown", "Tại bước 2:\n- Bảng lọc đúng các job lỗi và hiển thị chi tiết error_json", "Passed", "Auto", "TC-E2E-ADMIN-09 (Playwright)"),
            ("ID-002", "Dung lượng lưu trữ", "UI", "UI", "1. Đang ở tab /admin/jobs", "Xác minh hiển thị số file và dung lượng MB của data/outputs và data/assets", "1. Quan sát thanh dung lượng phía trên bảng job", "Tại bước 1:\n- Hiển thị rõ đường dẫn, số file và dung lượng MB", "Passed", "Auto", "TC-E2E-ADMIN-09 (Playwright)"),
            ("ID-003", "Retry / Hủy job 3D", "Action", "Function", "1. Có 1 job image_tryon ở trạng thái failed", "Xác nhận bấm icon Retry đưa job về pending và icon Hủy chuyển sang failed", "1. Click icon Retry ở job lỗi\n2. Click icon Hủy ở job đang pending", "Tại bước 1 & 2:\n- Trạng thái bảng cập nhật ngay kèm Toast xanh", "Passed", "Manual", ""),
            ("ID-004", "Tạo tài khoản trên UI", "Action", "Function", "1. Đang ở tab [Người dùng] (/admin/users)", "Xác nhận Admin tạo trực tiếp tài khoản Staff Admin đã xác thực sẵn và đăng nhập được", "1. Click [Tạo tài khoản]\n2. Nhập tên, email mới, mật khẩu mạnh, chọn Admin\n3. Click [Tạo tài khoản] -> đăng nhập thử", "Tại bước 3:\n- Xuất hiện trong bảng Người dùng và đăng nhập vào Admin không cần OTP", "Passed", "Auto", "TC-E2E-ADMIN-10 (Playwright)"),
            ("ID-005", "Validate tạo tài khoản", "Data", "Validate", "1. Đang mở modal Tạo tài khoản", "Xác minh chặn mật khẩu yếu hoặc email trùng ngay trong modal", "1. Nhập mật khẩu 'password123'\n2. Click [Tạo tài khoản]", "Tại bước 2:\n- Hiện thông báo lỗi đỏ trong modal, giữ nguyên form để sửa", "Passed", "Manual", ""),
            ("ID-006", "Đổi phân quyền RBAC", "Action", "Function", "1. Có ít nhất 1 user thường trong danh sách", "Xác nhận nâng quyền User lên Admin và hạ lại xuống User", "1. Click icon Khiên (Đổi quyền) ở dòng user\n2. Xác nhận popup", "Tại bước 2:\n- Badge Vai trò cập nhật ngay và ghi Audit Log", "Passed", "Manual", ""),
            ("ID-007", "Chặn tự đổi quyền", "Security", "Validate", "1. Đang ở tab /admin/users", "Xác minh nút đổi quyền của chính Admin đang đăng nhập bị vô hiệu hóa", "1. Tìm dòng tài khoản của chính mình\n2. Hover icon Khiên", "Tại bước 2:\n- Nút bị disable, hiện tooltip 'Không thể tự đổi quyền chính mình'", "Passed", "Auto", "TC-E2E-ADMIN-10 (Playwright)"),
            ("ID-008", "Chi tiết User & CSV Logs", "Action", "Function", "1. Đang ở /admin/users và /admin/logs", "Xác nhận mở modal hồ sơ chi tiết User và xuất CSV Nhật ký bảo mật", "1. Click icon Mắt xem chi tiết 1 user\n2. Chuyển sang /admin/logs -> click [Xuất CSV]", "Tại bước 1: Hiện đủ tổng chi tiêu, địa chỉ, số đo body, 5 đơn gần nhất\nTại bước 2: File CSV tải về mở chuẩn tiếng Việt", "Passed", "Auto", "TC-E2E-ADMIN-10 (Playwright)"),
            ("ID-009", "Job chạy lại E2E", "Action", "Function", "1. Cần worker Blender + MPFB2 chạy nền", "Xác minh job sau khi bấm Retry tự hoàn tất sang completed và sinh GLB mới", "1. Bấm Retry 1 job failed\n2. Chờ worker xử lý và bấm [Làm mới]", "Tại bước 2:\n- Không thể kiểm chứng E2E vì không bật worker Blender nền khi test UI", "Blocked", "Manual", "Phụ thuộc tiến trình worker Blender headless cục bộ"),
        ],
    ),
]


def build_viewpoint_from_template(out_path: Path) -> None:
    wb = openpyxl.load_workbook(TPL_DIR / "Test viewpoint.xlsx")
    ov = wb["Overview"]
    ov["A1"] = "TEST VIEWPOINT OVERVIEW — VIRTUAL TRY-ON PLATFORM (ADMIN MODULE)"
    ov["A2"] = "Phạm vi màn hình phụ trách: Admin Console (Tổng quan Kinh doanh & Sản phẩm, Kho & Biến thể SKU, Đơn hàng/Vận chuyển/Trả hàng, Giám sát 3D/AI & User RBAC)"

    for idx, (sheet_name, title, desc, items) in enumerate(VIEWPOINT_SHEETS, start=5):
        ov.cell(row=idx, column=1, value=idx - 4)
        ov.cell(row=idx, column=2, value=sheet_name)
        ov.cell(row=idx, column=3, value=title)
        ov.cell(row=idx, column=4, value=desc)
        ov.cell(row=idx, column=5, value=f"=COUNTA({sheet_name}!A3:A{len(items) + 10})")
        ov.cell(row=idx, column=6, value="Done")
    ov["E9"] = "=SUM(E5:E8)"
    ov["F9"] = "100%"

    for sheet_name, _title, _desc, items in VIEWPOINT_SHEETS:
        ws = wb[sheet_name]
        row3_style = _capture_row_styles(ws, 3, 7)
        row4_style = _capture_row_styles(ws, 4, 7)
        _clear_rows_from(ws, 3)

        for offset, item in enumerate(items):
            r = 3 + offset
            for c, val in enumerate(item, start=1):
                ws.cell(row=r, column=c, value=val)
            _apply_row_styles(ws, r, row3_style if offset == 0 else row4_style)
            ws.row_dimensions[r].height = 34

    wb.save(out_path)


def build_api_from_template(out_path: Path) -> None:
    wb = openpyxl.load_workbook(TPL_DIR / "Testcase API.xlsx")
    # Capture template sheet & row styles from API005 (has Passed, Failed, Blocked rows!)
    src_api = wb["API005 GETapiAuthAdmin"]
    pass_row_idx = _find_style_row_by_value(src_api, 11, 15, "Passed") or 15
    fail_row_idx = _find_style_row_by_value(src_api, 11, 15, "Failed") or pass_row_idx
    block_row_idx = _find_style_row_by_value(src_api, 11, 15, "Blocked") or pass_row_idx
    pass_style = _capture_row_styles(src_api, pass_row_idx, 13)
    fail_style = _capture_row_styles(src_api, fail_row_idx, 13)
    block_style = _capture_row_styles(src_api, block_row_idx, 13)

    # Create 4 new Admin API sheets cloned directly from API005
    new_sheet_names = []
    for sheet_name, api_short, api_full, rows in API_SHEETS:
        ws = wb.copy_worksheet(src_api)
        ws.title = sheet_name
        new_sheet_names.append((sheet_name, api_short))
        ws["B1"] = PROJECT
        ws["B2"] = api_full
        ws["B3"] = OWNER
        last_r = 14 + len(rows)
        ws["C5"] = f'=COUNTIF(K15:K{last_r},"Passed")'
        ws["C6"] = f'=COUNTIF(K15:K{last_r},"Failed")'
        ws["C7"] = f'=COUNTIF(K15:K{last_r},"Pending")+COUNTIF(K15:K{last_r},"Blocked")'
        ws["C8"] = f'=COUNTIF(K15:K{last_r},"Not run")'
        ws["C9"] = f'=COUNTIF(L15:L{last_r},"Auto")+COUNTIF(L15:L{last_r},"Automation")'
        ws["C10"] = f'=COUNTIF(L15:L{last_r},"Manual")'
        ws["C11"] = f"=COUNTA(A15:A{last_r})"

        _clear_rows_from(ws, 15)
        for offset, row_vals in enumerate(rows):
            r = 15 + offset
            for c, val in enumerate(row_vals, start=1):
                ws.cell(row=r, column=c, value=val)
            res = str(row_vals[10]).strip().lower()
            st = fail_style if res == "failed" else block_style if res == "blocked" else pass_style
            _apply_row_styles(ws, r, st)
            ws.row_dimensions[r].height = 38

    # Update "Report bug" sheet in-place (preserving exact header, colors, borders)
    rep = wb["Report bug"]
    # Find where row 1 of data starts in Report bug (look for "API001" in column B)
    data_start = None
    total_row_orig = None
    for r in range(1, rep.max_row + 1):
        bval = str(rep.cell(row=r, column=2).value or "")
        aval = str(rep.cell(row=r, column=1).value or "")
        cval = str(rep.cell(row=r, column=3).value or "")
        if bval.startswith("API001") and data_start is None:
            data_start = r
        if "total" in (aval + bval + cval).lower() and data_start is not None:
            total_row_orig = r
            break

    if data_start is not None:
        max_col = rep.max_column
        row_style = _capture_row_styles(rep, data_start, max_col)
        total_style = _capture_row_styles(rep, total_row_orig, max_col) if total_row_orig else None

        # Clear old API summary rows & total row
        end_clear = total_row_orig if total_row_orig else rep.max_row
        rep.delete_rows(data_start, end_clear - data_start + 1)

        for offset, (sheet_name, api_short) in enumerate(new_sheet_names):
            r = data_start + offset
            sn = f"'{sheet_name}'"
            rep.cell(row=r, column=1, value=offset + 1)
            rep.cell(row=r, column=2, value=sheet_name)
            rep.cell(row=r, column=3, value=api_short)
            rep.cell(row=r, column=4, value=f"={sn}!C11")
            rep.cell(row=r, column=5, value=f"={sn}!C5")
            rep.cell(row=r, column=6, value=f"={sn}!C6")
            rep.cell(row=r, column=7, value=f"={sn}!C7")
            rep.cell(row=r, column=8, value=f"={sn}!C8")
            rep.cell(row=r, column=9, value=f"={sn}!C9")
            rep.cell(row=r, column=10, value=f"={sn}!C10")
            rep.cell(row=r, column=11, value=0)
            rep.cell(row=r, column=12, value="Done")
            rep.cell(row=r, column=13, value=f"=IF(D{r}=0,0,E{r}/D{r})")
            if max_col >= 14:
                rep.cell(row=r, column=14, value="Xem cột Note ở sheet API")
            _apply_row_styles(rep, r, row_style)

        t_row = data_start + len(new_sheet_names)
        last_data = t_row - 1
        rep.cell(row=t_row, column=3, value="Total")
        for c in range(4, 12):
            col_ltr = openpyxl.utils.get_column_letter(c)
            rep.cell(row=t_row, column=c, value=f"=SUM({col_ltr}{data_start}:{col_ltr}{last_data})")
        rep.cell(row=t_row, column=12, value="Done")
        rep.cell(row=t_row, column=13, value=f"=IF(D{t_row}=0,0,E{t_row}/D{t_row})")
        if total_style:
            _apply_row_styles(rep, t_row, total_style)

    # Remove old example API sheets (keep Report bug, 4 new Admin sheets, and Template)
    keep = {"Report bug", "Template", *(name for name, _ in new_sheet_names)}
    for name in list(wb.sheetnames):
        if name not in keep:
            wb.remove(wb[name])

    # Move Template to the end
    tpl = wb["Template"]
    wb._sheets.remove(tpl)
    wb._sheets.append(tpl)

    wb.save(out_path)


def build_screen_from_template(out_path: Path) -> None:
    wb = openpyxl.load_workbook(TPL_DIR / "Testcase Screen.xlsx")

    # Capture exact Passed / Failed / Blocked styles from SR_004 (already has all 3!)
    src_sr = wb["SR_004"]
    pass_idx = _find_style_row_by_value(src_sr, 9, 15, "Passed") or 15
    fail_idx = _find_style_row_by_value(src_sr, 9, 15, "Failed") or pass_idx
    block_idx = _find_style_row_by_value(src_sr, 9, 15, "Blocked") or pass_idx
    pass_style = _capture_row_styles(src_sr, pass_idx, 11)
    fail_style = _capture_row_styles(src_sr, fail_idx, 11)
    block_style = _capture_row_styles(src_sr, block_idx, 11)

    # Update Report sheet labels (rows 6..9 already link to SR_001..SR_004!)
    rep = wb["Report"]
    for offset, (sheet_name, screen_name, _rows) in enumerate(SCREEN_SHEETS):
        r = 6 + offset
        rep.cell(row=r, column=2, value=sheet_name)
        rep.cell(row=r, column=3, value=screen_name)

    # Update SR_001..SR_004 in-place (preserving exact merged headers, colors, widths, formulas!)
    for sheet_name, screen_name, rows in SCREEN_SHEETS:
        ws = wb[sheet_name]
        ws["A2"] = f"{sheet_name}/{screen_name}"
        last_r = 14 + len(rows)
        ws["C4"] = f'=COUNTIF(I15:I{last_r},"Passed")'
        ws["C5"] = f'=COUNTIF(I15:I{last_r},"Failed")'
        ws["C6"] = f'=COUNTIF(I15:I{last_r},"Blocked")'
        ws["C7"] = f'=COUNTIF(I15:I{last_r},"Not run")'
        ws["C8"] = f'=COUNTIF(J15:J{last_r},"Auto")+COUNTIF(J15:J{last_r},"Automation")'
        ws["C9"] = f'=COUNTIF(J15:J{last_r},"Manual")'
        ws["C10"] = f'=COUNTIF(J15:J{last_r},"N/A")'
        ws["C11"] = f"=COUNTA(A15:A{last_r})"
        ws["G8"] = f'=COUNTIF(D15:D{last_r},"UI")'
        ws["G9"] = f'=COUNTIF(D15:D{last_r},"Function")'
        ws["G10"] = f'=COUNTIF(D15:D{last_r},"Validate")'
        ws["G11"] = "=SUM(G8:G10)"

        _clear_rows_from(ws, 15)
        for offset, row_vals in enumerate(rows):
            r = 15 + offset
            for c, val in enumerate(row_vals, start=1):
                ws.cell(row=r, column=c, value=val)
            res = str(row_vals[8]).strip().lower()
            st = fail_style if res == "failed" else block_style if res == "blocked" else pass_style
            _apply_row_styles(ws, r, st)
            ws.row_dimensions[r].height = 48

    wb.save(out_path)


def main() -> None:
    p1 = OUT_DIR / "Test viewpoint - Admin.xlsx"
    p2 = OUT_DIR / "Testcase API - Admin.xlsx"
    p3 = OUT_DIR / "Testcase Screen - Admin.xlsx"
    build_viewpoint_from_template(p1)
    build_api_from_template(p2)
    build_screen_from_template(p3)
    print("Generated (cloned directly from Testcase_template/*.xlsx):")
    for p in (p1, p2, p3):
        print(f" - {p}")


if __name__ == "__main__":
    main()
