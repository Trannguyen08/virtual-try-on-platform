"""Dữ liệu Seed sản phẩm thời trang thương mại thực tế kèm Bảng Size Chart của từng Hãng.

Hỗ trợ:
- Các thương hiệu thực tế: Coolmate, UNIQLO, Levi's, MakeHuman Community.
- Bảng thông số đo (Size Chart) thực tế theo cm riêng biệt cho từng sản phẩm.
- Hệ số co giãn vải thực tế (stretch_factor: 1.0 đến 1.25).
- Tương thích 100% với 3D mesh MakeHuman Blender.
"""

from typing import Any, Dict, List
from sqlalchemy.orm import Session
from backend.db.models import ProductRecord


SEED_PRODUCTS_CATALOG: List[Dict[str, Any]] = [
    # 1. COOLMATE - THƯƠNG HIỆU VIỆT NAM (Form dáng người Việt)
    {
        "id": "coolmate-compact-tee",
        "name": "Áo Thun Nam Cotton Compact Siêu Mềm",
        "brand": "Coolmate",
        "category": "t_shirt",
        "gender": "menswear",
        "price": 199000,
        "original_price": 249000,
        "material": "95% Cotton Compact, 5% Spandex (Co giãn 4 chiều)",
        "stretch_factor": 1.25,
        "size_chart": {
            "S": {"bust": 92.0, "waist": 88.0, "shoulder": 42.0, "length": 68.0},
            "M": {"bust": 98.0, "waist": 94.0, "shoulder": 44.0, "length": 70.0},
            "L": {"bust": 104.0, "waist": 100.0, "shoulder": 46.0, "length": 72.0},
            "XL": {"bust": 110.0, "waist": 106.0, "shoulder": 48.0, "length": 74.0},
            "XXL": {"bust": 118.0, "waist": 114.0, "shoulder": 50.0, "length": 76.0},
        },
        "available_sizes": ["S", "M", "L", "XL", "XXL"],
        "colors": [
            {"name": "Trắng Basic", "hex": "#ffffff"},
            {"name": "Đen Huyền Bí", "hex": "#1a1a1a"},
            {"name": "Xanh Navy", "hex": "#1e3a5f"},
        ],
        "image_url": "/images/makehuman/toigo_basic_tucked_t-shirt.png",
        "asset_3d_id": "toigo_basic_tucked_t-shirt",
        "fitting_mode": "body_refit",
        "description": "Áo thun công nghệ dệt Cotton Compact chống xù lông, co giãn 4 chiều vận động thoải mái.",
    },
    {
        "id": "coolmate-daily-pants",
        "name": "Quần Dài Nam Daily Pants Co Giãn Đa Dụng",
        "brand": "Coolmate",
        "category": "pants",
        "gender": "menswear",
        "price": 349000,
        "original_price": 429000,
        "material": "Kaki Cotton Spandex co giãn nhẹ",
        "stretch_factor": 1.15,
        "size_chart": {
            "29": {"waist": 76.0, "hip": 92.0, "inseam": 74.0, "length": 98.0},
            "30": {"waist": 80.0, "hip": 96.0, "inseam": 75.0, "length": 100.0},
            "31": {"waist": 84.0, "hip": 100.0, "inseam": 76.0, "length": 101.0},
            "32": {"waist": 88.0, "hip": 104.0, "inseam": 77.0, "length": 102.0},
            "34": {"waist": 94.0, "hip": 110.0, "inseam": 78.0, "length": 104.0},
        },
        "available_sizes": ["29", "30", "31", "32", "34"],
        "colors": [
            {"name": "Xám Khói", "hex": "#4a4a4a"},
            {"name": "Đen Đậm", "hex": "#111111"},
            {"name": "Be / Kaki", "hex": "#c2b280"},
        ],
        "image_url": "/images/makehuman/cortu_cargo_pants.png",
        "asset_3d_id": "cortu_cargo_pants",
        "fitting_mode": "body_refit",
        "description": "Quần dài phom dáng đứng trẻ trung, lưng thun co giãn kết hợp đỉa cài thắt lưng lịch sự.",
    },

    # 2. UNIQLO - THƯƠNG HIỆU NHẬT BẢN (Form Châu Á tối giản, vải dệt thoi chuẩn mực)
    {
        "id": "uniqlo-oxford-shirt",
        "name": "Áo Sơ Mi Oxford Cổ Bẻ Cúc (Button Down)",
        "brand": "UNIQLO",
        "category": "shirt",
        "gender": "menswear",
        "price": 589000,
        "original_price": 699000,
        "material": "100% Cotton Oxford (Vải dệt thoi cao cấp, không co giãn)",
        "stretch_factor": 1.0,
        "size_chart": {
            "S": {"bust": 98.0, "waist": 92.0, "shoulder": 43.5, "length": 72.0},
            "M": {"bust": 104.0, "waist": 98.0, "shoulder": 45.0, "length": 74.0},
            "L": {"bust": 110.0, "waist": 104.0, "shoulder": 46.5, "length": 76.0},
            "XL": {"bust": 118.0, "waist": 112.0, "shoulder": 48.5, "length": 78.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Xanh Pastel (Light Blue)", "hex": "#a4c2f4"},
            {"name": "Trắng Tinh Khiết", "hex": "#ffffff"},
        ],
        "image_url": "/images/makehuman/namuhekam_male_polo_shirt.png",
        "asset_3d_id": "namuhekam_male_polo_shirt",
        "fitting_mode": "body_refit",
        "description": "Chất liệu Oxford dệt thoi dày dặn, chuẩn phong cách Smart Casual thanh lịch.",
    },
    {
        "id": "uniqlo-ultralight-jacket",
        "name": "Áo Khoác Parka Siêu Nhẹ Chống Nước (Ultra Light)",
        "brand": "UNIQLO",
        "category": "jacket",
        "gender": "unisex",
        "price": 899000,
        "original_price": 999000,
        "material": "100% Nylon Ripstop phủ DWR chống thấm",
        "stretch_factor": 1.0,
        "size_chart": {
            "S": {"bust": 106.0, "shoulder": 45.0, "length": 66.0},
            "M": {"bust": 112.0, "shoulder": 46.5, "length": 68.0},
            "L": {"bust": 118.0, "shoulder": 48.0, "length": 70.0},
            "XL": {"bust": 126.0, "shoulder": 50.0, "length": 72.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Xanh Rêu (Olive)", "hex": "#556b2f"},
            {"name": "Đen Nhám", "hex": "#222222"},
        ],
        "image_url": "/images/fit-demo-jacket.svg",
        "asset_3d_id": "toigo_fisherman_sweater",
        "fitting_mode": "body_refit",
        "description": "Áo khoác gió có mũ siêu nhẹ, gấp gọn trong túi xách, cản gió và chống nước tối ưu.",
    },


    # 3. LEVI'S - THƯƠNG HIỆU MỸ (Form Denim truyền thống, bền bỉ)
    {
        "id": "levis-501-original-jeans",
        "name": "Quần Jeans Levi's 501 Original Fit Ống Đứng",
        "brand": "Levi's",
        "category": "pants",
        "gender": "menswear",
        "price": 1899000,
        "original_price": 2299000,
        "material": "100% Heavyweight Cotton Denim (Vải bò thô truyền thống)",
        "stretch_factor": 1.02,
        "size_chart": {
            "29": {"waist": 74.5, "hip": 90.0, "inseam": 76.0, "length": 100.0},
            "30": {"waist": 77.0, "hip": 92.5, "inseam": 76.0, "length": 101.0},
            "31": {"waist": 79.5, "hip": 95.0, "inseam": 77.0, "length": 102.0},
            "32": {"waist": 82.0, "hip": 98.0, "inseam": 77.0, "length": 103.0},
            "33": {"waist": 85.0, "hip": 101.0, "inseam": 78.0, "length": 104.0},
            "34": {"waist": 88.0, "hip": 104.0, "inseam": 78.0, "length": 105.0},
        },
        "available_sizes": ["29", "30", "31", "32", "33", "34"],
        "colors": [
            {"name": "Xanh Chàm Đậm (Dark Indigo)", "hex": "#1b2a4a"},
            {"name": "Xanh Rách Bụi (Stonewash)", "hex": "#4682b4"},
        ],
        "image_url": "/images/makehuman/mindfront_male_trousers_2.png",
        "asset_3d_id": "toigo_wool_pants",
        "fitting_mode": "body_refit",
        "description": "Biểu tượng thời trang Denim thế giới từ năm 1873, form ống đứng thẳng bắp chân kinh điển.",
    },
    {
        "id": "levis-511-slim-jeans",
        "name": "Quần Jeans Levi's 511 Slim Fit Ống Đứng",
        "brand": "Levi's",
        "category": "pants",
        "gender": "menswear",
        "price": 1799000,
        "original_price": 2099000,
        "material": "99% Cotton, 1% Elastane (Denim co giãn nhẹ)",
        "stretch_factor": 1.05,
        "size_chart": {
            "29": {"waist": 75.0, "hip": 90.0, "inseam": 76.0, "length": 99.0},
            "30": {"waist": 78.0, "hip": 93.0, "inseam": 76.0, "length": 100.0},
            "31": {"waist": 81.0, "hip": 96.0, "inseam": 77.0, "length": 101.0},
            "32": {"waist": 84.0, "hip": 99.0, "inseam": 77.0, "length": 102.0},
            "34": {"waist": 90.0, "hip": 105.0, "inseam": 78.0, "length": 104.0},
        },
        "available_sizes": ["29", "30", "31", "32", "34"],
        "colors": [
            {"name": "Xanh Đậm Trung Tính", "hex": "#1e293b"},
            {"name": "Xanh Sáng Mài Nhẹ", "hex": "#3b82f6"},
        ],
        "image_url": "/images/makehuman/elvs_jeans_straight_leg.png",
        "asset_3d_id": "toigo_wool_pants",
        "fitting_mode": "body_refit",
        "description": "Dáng ôm vừa vặn từ hông xuống đùi, ống đứng hiện đại tôn dáng người mặc.",
    },

    # Bổ sung Coolmate
    {
        "id": "coolmate-french-terry-shorts",
        "name": "Quần Short Nam Thể Thao French Terry",
        "brand": "Coolmate",
        "category": "pants",
        "gender": "menswear",
        "price": 219000,
        "original_price": 289000,
        "material": "80% Cotton, 20% Polyester (Chân cua dày dặn, co giãn 2 chiều)",
        "stretch_factor": 1.2,
        "size_chart": {
            "M": {"waist": 76.0, "hip": 96.0, "length": 46.0},
            "L": {"waist": 82.0, "hip": 102.0, "length": 48.0},
            "XL": {"waist": 88.0, "hip": 108.0, "length": 50.0},
            "XXL": {"waist": 94.0, "hip": 114.0, "length": 52.0},
        },
        "available_sizes": ["M", "L", "XL", "XXL"],
        "colors": [
            {"name": "Đen", "hex": "#111111"},
            {"name": "Xám Tiêu", "hex": "#888888"},
        ],
        "image_url": "/images/makehuman/cortu_jeans_shorts.png",
        "asset_3d_id": "cortu_jeans_shorts",
        "fitting_mode": "body_refit",
        "description": "Quần short thể thao năng động, thoáng mát, cạp chun thoải mái khi tập luyện hoặc dạo phố.",
    },
    {
        "id": "coolmate-flannel-shirt",
        "name": "Áo Sơ Mi Nam Vải Đũi Cổ Trụ Phóng Khoáng",
        "brand": "Coolmate",
        "category": "shirt",
        "gender": "menswear",
        "price": 379000,
        "original_price": 459000,
        "material": "60% Linen (Đũi), 40% Cotton mềm nhẹ",
        "stretch_factor": 1.05,
        "size_chart": {
            "S": {"bust": 96.0, "waist": 90.0, "shoulder": 43.0, "length": 69.0},
            "M": {"bust": 102.0, "waist": 96.0, "shoulder": 45.0, "length": 71.0},
            "L": {"bust": 108.0, "waist": 102.0, "shoulder": 47.0, "length": 73.0},
            "XL": {"bust": 116.0, "waist": 110.0, "shoulder": 49.0, "length": 75.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Trắng Ngà Tự Nhiên", "hex": "#f5f5dc"},
            {"name": "Xanh Rêu Nhạt", "hex": "#708238"},
        ],
        "image_url": "/images/makehuman/elvs_male_boho_top1.png",
        "asset_3d_id": "namuhekam_male_polo_shirt",
        "fitting_mode": "body_refit",
        "description": "Áo sơ mi đũi phong cách tự do, thấm hút mồ hôi vượt trội, phù hợp cho những ngày hè.",
    },


    # Bổ sung UNIQLO
    {
        "id": "uniqlo-airism-cotton-tee",
        "name": "Áo Thun AIRism Cotton Dáng Rộng Cổ Tròn",
        "brand": "UNIQLO",
        "category": "t_shirt",
        "gender": "unisex",
        "price": 389000,
        "original_price": 449000,
        "material": "53% Cotton, 47% Polyester AIRism (Công nghệ làm mát)",
        "stretch_factor": 1.2,
        "size_chart": {
            "S": {"bust": 98.0, "waist": 94.0, "shoulder": 46.0, "length": 69.0},
            "M": {"bust": 106.0, "waist": 102.0, "shoulder": 48.0, "length": 72.0},
            "L": {"bust": 114.0, "waist": 110.0, "shoulder": 50.0, "length": 75.0},
            "XL": {"bust": 122.0, "waist": 118.0, "shoulder": 52.0, "length": 78.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Trắng Tuyết", "hex": "#ffffff"},
            {"name": "Đen Nhạt", "hex": "#1f1f1f"},
            {"name": "Nâu Nhạt Đất", "hex": "#8c7258"},
        ],
        "image_url": "/images/makehuman/elvs_crude_t-shirt_male.png",
        "asset_3d_id": "elvs_crude_t-shirt_male",
        "fitting_mode": "body_refit",
        "description": "Chất vải AIRism mềm mịn bên trong kết hợp vẻ ngoài cotton dày dặn, phom dáng oversize sành điệu.",
    },
    {
        "id": "uniqlo-smart-ankle-pants",
        "name": "Quần Tây Nam Smart Ankle Pants Co Giãn 2 Chiều",
        "brand": "UNIQLO",
        "category": "pants",
        "gender": "menswear",
        "price": 789000,
        "original_price": 899000,
        "material": "67% Polyester, 29% Rayon, 4% Spandex (2-Way Stretch)",
        "stretch_factor": 1.15,
        "size_chart": {
            "S": {"waist": 74.0, "hip": 94.0, "inseam": 69.0, "length": 94.0},
            "M": {"waist": 80.0, "hip": 100.0, "inseam": 70.0, "length": 96.0},
            "L": {"waist": 86.0, "hip": 106.0, "inseam": 71.0, "length": 98.0},
            "XL": {"waist": 92.0, "hip": 112.0, "inseam": 72.0, "length": 100.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Xám Đậm (Dark Grey)", "hex": "#374151"},
            {"name": "Xanh Đen (Navy)", "hex": "#0f172a"},
        ],
        "image_url": "/images/makehuman/mindfront_male_trousers_1.png",
        "asset_3d_id": "toigo_wool_pants",
        "fitting_mode": "body_refit",
        "description": "Quần âu mắt cá chân ôm gọn gàng, co giãn 2 chiều cực kỳ linh hoạt cho công sở và dạo phố.",
    },
    {
        "id": "uniqlo-souffle-yarn-sweater",
        "name": "Áo Len Cổ Tròn Souffle Dệt Kim Dày Dặn",
        "brand": "UNIQLO",
        "category": "shirt",
        "gender": "unisex",
        "price": 689000,
        "original_price": 799000,
        "material": "60% Acrylic, 30% Nylon, 8% Wool, 2% Spandex",
        "stretch_factor": 1.25,
        "size_chart": {
            "S": {"bust": 98.0, "waist": 92.0, "shoulder": 44.0, "length": 65.0},
            "M": {"bust": 104.0, "waist": 98.0, "shoulder": 46.0, "length": 67.0},
            "L": {"bust": 112.0, "waist": 106.0, "shoulder": 48.0, "length": 70.0},
            "XL": {"bust": 120.0, "waist": 114.0, "shoulder": 50.0, "length": 72.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Vàng Mù Tạt", "hex": "#d97706"},
            {"name": "Trắng Kem", "hex": "#fef3c7"},
        ],
        "image_url": "/images/makehuman/toigo_fisherman_sweater.png",
        "asset_3d_id": "toigo_fisherman_sweater",
        "fitting_mode": "body_refit",
        "description": "Len Souffle mịn như bánh bông lan không gây châm chích da, giữ ấm tuyệt đối vào mùa lạnh.",
    },

    # 4. ZARA & H&M - THỜI TRANG NỮ & THỜI THƯỢNG
    {
        "id": "zara-tailored-wide-leg",
        "name": "Quần Tây Nữ Ống Rộng Cạp Cao Tailored",
        "brand": "Zara",
        "category": "pants",
        "gender": "womenswear",
        "price": 1099000,
        "original_price": 1299000,
        "material": "97% Polyester, 3% Elastane (Dáng suông rũ sang trọng)",
        "stretch_factor": 1.05,
        "size_chart": {
            "XS": {"waist": 62.0, "hip": 88.0, "length": 104.0},
            "S": {"waist": 66.0, "hip": 92.0, "length": 106.0},
            "M": {"waist": 70.0, "hip": 96.0, "length": 108.0},
            "L": {"waist": 76.0, "hip": 102.0, "length": 110.0},
        },
        "available_sizes": ["XS", "S", "M", "L"],
        "colors": [
            {"name": "Màu Cát Tự Nhiên (Ecru)", "hex": "#e5e0d8"},
            {"name": "Đen", "hex": "#111111"},
        ],
        "image_url": "/images/makehuman/mindfront_female_trousers_1.png",
        "asset_3d_id": "toigo_harem_pants",
        "fitting_mode": "body_refit",
        "description": "Thiết kế cạp cao hack dáng tối đa, ống suông rũ tạo bước đi uyển chuyển và thần thái.",
    },
    {
        "id": "zara-ribbed-camisole",
        "name": "Áo Hai Dây Dệt Kim Viền Nhún Camisole",
        "brand": "Zara",
        "category": "t_shirt",
        "gender": "womenswear",
        "price": 499000,
        "original_price": 599000,
        "material": "92% Polyamide, 8% Elastane (Dệt gân co giãn ôm dáng)",
        "stretch_factor": 1.3,
        "size_chart": {
            "S": {"bust": 78.0, "waist": 62.0, "length": 48.0},
            "M": {"bust": 84.0, "waist": 68.0, "length": 50.0},
            "L": {"bust": 90.0, "waist": 74.0, "length": 52.0},
        },
        "available_sizes": ["S", "M", "L"],
        "colors": [
            {"name": "Hồng Phấn Pastel", "hex": "#fbcfe8"},
            {"name": "Trắng Tinh Khôi", "hex": "#ffffff"},
        ],
        "image_url": "/images/makehuman/toigo_camisole_top.png",
        "asset_3d_id": "toigo_camisole_top",
        "fitting_mode": "body_refit",
        "description": "Áo hai dây ôm sát gợi cảm, dễ phối cùng blazer hoặc mặc đơn trong những ngày năng động.",
    },
    {
        "id": "hm-bootcut-flared-jeans",
        "name": "Quần Jeans Nữ Ống Loe Cạp Cao Bootcut",
        "brand": "H&M",
        "category": "pants",
        "gender": "womenswear",
        "price": 799000,
        "original_price": 999000,
        "material": "98% Cotton Denim, 2% Spandex (Co giãn tôn vòng 3)",
        "stretch_factor": 1.1,
        "size_chart": {
            "26": {"waist": 64.0, "hip": 86.0, "inseam": 79.0, "length": 102.0},
            "27": {"waist": 66.5, "hip": 89.0, "inseam": 79.0, "length": 103.0},
            "28": {"waist": 69.0, "hip": 92.0, "inseam": 80.0, "length": 104.0},
            "29": {"waist": 72.0, "hip": 95.0, "inseam": 80.0, "length": 105.0},
            "30": {"waist": 75.0, "hip": 98.0, "inseam": 81.0, "length": 106.0},
        },
        "available_sizes": ["26", "27", "28", "29", "30"],
        "colors": [
            {"name": "Xanh Cổ Điển (Vintage Blue)", "hex": "#2563eb"},
            {"name": "Đen Tuyền", "hex": "#09090b"},
        ],
        "image_url": "/images/makehuman/elvs_jeans_bootcut.png",
        "asset_3d_id": "toigo_wool_pants",
        "fitting_mode": "body_refit",
        "description": "Quần jeans ống loe phong cách thập niên 90s, cạp cao tôn dáng và kéo dài đôi chân.",
    },

    {
        "id": "zara-corset-crop-top",
        "name": "Áo Kiểu Bodice Cúp Ngực Thời Thượng",
        "brand": "Zara",
        "category": "shirt",
        "gender": "womenswear",
        "price": 899000,
        "original_price": 1099000,
        "material": "Cotton pha Elastane dệt đứng phom",
        "stretch_factor": 1.08,
        "size_chart": {
            "XS": {"bust": 76.0, "waist": 60.0, "length": 38.0},
            "S": {"bust": 80.0, "waist": 64.0, "length": 40.0},
            "M": {"bust": 86.0, "waist": 70.0, "length": 42.0},
            "L": {"bust": 92.0, "waist": 76.0, "length": 44.0},
        },
        "available_sizes": ["XS", "S", "M", "L"],
        "colors": [
            {"name": "Trắng Ngà", "hex": "#fafafa"},
            {"name": "Đỏ Rượu Vang", "hex": "#881337"},
        ],
        "image_url": "/images/makehuman/toigo_bodice-style_top.png",
        "asset_3d_id": "toigo_bodice-style_top",
        "fitting_mode": "body_refit",
        "description": "Thiết kế Bodice cúp ngực phom dáng cứng cáp thời thượng, tạo điểm nhấn đường cong cơ thể.",
    },

    # 5. MAKEHUMAN COMMUNITY ASSETS (Chuẩn hóa kèm Size Chart & giữ nguyên 3D)
    {
        "id": "mpfb-tshirt",
        "name": "Áo Thun Cổ Tròn MPFB Classic",
        "brand": "MakeHuman",
        "category": "t_shirt",
        "gender": "menswear",
        "price": 150000,
        "original_price": 180000,
        "material": "100% Cotton chải kỹ",
        "stretch_factor": 1.15,
        "size_chart": {
            "S": {"bust": 90.0, "waist": 84.0, "shoulder": 41.0, "length": 68.0},
            "M": {"bust": 98.0, "waist": 90.0, "shoulder": 44.0, "length": 70.0},
            "L": {"bust": 106.0, "waist": 98.0, "shoulder": 47.0, "length": 72.0},
            "XL": {"bust": 114.0, "waist": 106.0, "shoulder": 50.0, "length": 74.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [{"name": "Trắng", "hex": "#ffffff"}],
        "image_url": "/images/makehuman/toigo_basic_tucked_t-shirt.png",
        "asset_3d_id": "toigo_basic_tucked_t-shirt",
        "fitting_mode": "body_refit",
        "description": "Template áo thun MakeHuman 3D chuẩn quads, mesh tối ưu mô phỏng vật lý vải.",
    },
    {
        "id": "mpfb-pants",
        "name": "Quần Cargo MPFB Túi Hộp",
        "brand": "MakeHuman",
        "category": "pants",
        "gender": "menswear",
        "price": 290000,
        "original_price": 350000,
        "material": "Cotton Twill đan chéo",
        "stretch_factor": 1.05,
        "size_chart": {
            "29": {"waist": 76.0, "hip": 92.0, "length": 98.0},
            "30": {"waist": 80.0, "hip": 96.0, "length": 100.0},
            "31": {"waist": 84.0, "hip": 100.0, "length": 102.0},
            "32": {"waist": 88.0, "hip": 104.0, "length": 104.0},
        },
        "available_sizes": ["29", "30", "31", "32"],
        "colors": [{"name": "Xám Quân Đội", "hex": "#505050"}],
        "image_url": "/images/makehuman/cortu_cargo_pants.png",
        "asset_3d_id": "cortu_cargo_pants",
        "fitting_mode": "body_refit",
        "description": "Quần cargo túi hộp phong cách đường phố bụi bặm, hỗ trợ wrap 3D theo dáng người.",
    },

    # 6. BỘ SƯU TẬP MỚI: ÁO SƠ MI OVERSIZED, HOODIE STREETWEAR, QUẦN SHORTS & VÁY ĐẦM
    {
        "id": "uniqlo-oversized-oxford-shirt",
        "name": "Áo Sơ Mi Oxford Dáng Rộng Công Sở (Oversized)",
        "brand": "UNIQLO",
        "category": "shirt",
        "gender": "unisex",
        "price": 689000,
        "original_price": 799000,
        "material": "100% Cotton Oxford dệt thoi cao cấp",
        "stretch_factor": 1.0,
        "size_chart": {
            "S": {"bust": 100.0, "waist": 96.0, "shoulder": 44.5, "length": 73.0},
            "M": {"bust": 106.0, "waist": 102.0, "shoulder": 46.0, "length": 75.0},
            "L": {"bust": 112.0, "waist": 108.0, "shoulder": 47.5, "length": 77.0},
            "XL": {"bust": 120.0, "waist": 116.0, "shoulder": 49.5, "length": 79.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Trắng Tinh Khiết", "hex": "#ffffff"},
            {"name": "Xanh Pastel Nhẹ", "hex": "#a4c2f4"},
            {"name": "Kẻ Sọc Xanh Trắng", "hex": "#7ba4d9"},
        ],
        "image_url": "/images/makehuman/namuhekam_male_polo_shirt.png",
        "asset_3d_id": "namuhekam_male_polo_shirt",
        "fitting_mode": "body_refit",
        "description": "Áo sơ mi Oxford phom rộng phóng khoáng, dệt thoi cao cấp đứng phom, chuẩn phong cách Smart Casual văn phòng hiện đại.",
    },
    {
        "id": "coolmate-streetwear-fleece-hoodie",
        "name": "Áo Hoodie Streetwear Có Mũ Nỉ Bông Dày Dặn",
        "brand": "Coolmate",
        "category": "jacket",
        "gender": "unisex",
        "price": 499000,
        "original_price": 599000,
        "material": "85% Cotton, 15% Polyester (Nỉ bông 380gsm giữ ấm)",
        "stretch_factor": 1.12,
        "size_chart": {
            "S": {"bust": 110.0, "waist": 104.0, "shoulder": 50.0, "length": 68.0},
            "M": {"bust": 116.0, "waist": 110.0, "shoulder": 52.0, "length": 70.0},
            "L": {"bust": 122.0, "waist": 116.0, "shoulder": 54.0, "length": 72.0},
            "XL": {"bust": 130.0, "waist": 124.0, "shoulder": 56.5, "length": 75.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Đen Titan", "hex": "#111827"},
            {"name": "Xám Tiêu", "hex": "#6b7280"},
            {"name": "Xanh Rêu Đậm", "hex": "#2e4a3d"},
        ],
        "image_url": "/images/fit-demo-jacket.svg",
        "asset_3d_id": "ladieshoodiedown1",
        "fitting_mode": "body_refit",
        "description": "Áo hoodie nỉ bông 380gsm dày dặn, có mũ trùm 2 lớp chống gió, túi kangaroo tiện dụng chuẩn streetwear.",
    },
    {
        "id": "coolmate-active-pro-shorts",
        "name": "Quần Shorts Thể Thao Nam Nữ Active Pro Co Giãn",
        "brand": "Coolmate",
        "category": "pants",
        "gender": "unisex",
        "price": 199000,
        "original_price": 269000,
        "material": "90% Polyester, 10% Spandex (Vải dệt thể thao Quick-Dry)",
        "stretch_factor": 1.25,
        "size_chart": {
            "S": {"waist": 72.0, "hip": 94.0, "inseam": 18.0, "length": 43.0},
            "M": {"waist": 78.0, "hip": 100.0, "inseam": 19.0, "length": 45.0},
            "L": {"waist": 84.0, "hip": 106.0, "inseam": 20.0, "length": 47.0},
            "XL": {"waist": 90.0, "hip": 112.0, "inseam": 21.0, "length": 49.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Đen Phantom", "hex": "#0f172a"},
            {"name": "Xanh Navy Thể Thao", "hex": "#1e3a8a"},
            {"name": "Xám Khói", "hex": "#475569"},
        ],
        "image_url": "/images/makehuman/cortu_jeans_shorts.png",
        "asset_3d_id": "cortu_jeans_shorts",
        "fitting_mode": "body_refit",
        "description": "Quần short thể thao Quick-Dry thoáng khí, cạp thun co giãn kết hợp dây rút tiện lợi cho chạy bộ và tập gym.",
    },
    {
        "id": "zara-floral-summer-dress",
        "name": "Váy Đầm Nữ Chữ A Mùa Hè Dáng Xòe A-Line",
        "brand": "Zara",
        "category": "dress",
        "gender": "womenswear",
        "price": 1290000,
        "original_price": 1490000,
        "material": "Lụa Chiffon tơ nhân tạo mềm rủ cao cấp",
        "stretch_factor": 1.05,
        "size_chart": {
            "S": {"bust": 82.0, "waist": 64.0, "hip": 90.0, "length": 92.0},
            "M": {"bust": 88.0, "waist": 70.0, "hip": 96.0, "length": 94.0},
            "L": {"bust": 94.0, "waist": 76.0, "hip": 102.0, "length": 96.0},
            "XL": {"bust": 100.0, "waist": 82.0, "hip": 108.0, "length": 98.0},
        },
        "available_sizes": ["S", "M", "L", "XL"],
        "colors": [
            {"name": "Họa Tiết Hoa Nhí Nền Trắng", "hex": "#fef08a"},
            {"name": "Đen Huyền Bí", "hex": "#18181b"},
        ],
        "image_url": "/images/fit-demo-dress.svg",
        "asset_3d_id": None,
        "fitting_mode": "body_refit",
        "description": "Váy đầm chữ A tôn dáng với chiết eo thanh lịch, chất liệu lụa Chiffon mềm rủ bay bổng cho mùa hè rực rỡ.",
    },
]

# Keep legacy catalog entries on a representative template with the closest silhouette.
# These are visual approximations; the IDs intentionally distinguish product cuts where
# the MakeHuman collection provides a matching template.
PRODUCT_GARMENT_ASSETS = {
    "coolmate-compact-tee": "mpfb-tshirt",
    "coolmate-daily-pants": "mh-male-trouser",
    "uniqlo-oxford-shirt": "mh-boho-top",
    "uniqlo-ultralight-jacket": "mpfb-aotest-hoodie",
    "levis-501-original-jeans": "mh-jeans-straight",
    "levis-511-slim-jeans": "mh-wool-pants",
    "mpfb-tshirt": "mh-crude-tshirt-male",
    "mpfb-pants": "mh-trouser-chain",
    "coolmate-french-terry-shorts": "mh-jeans-shorts",
    "coolmate-flannel-shirt": "mh-boho-top",
    "uniqlo-airism-cotton-tee": "mh-crude-tshirt-male",
    "uniqlo-smart-ankle-pants": "mh-male-trousers-1",
    "uniqlo-souffle-yarn-sweater": "mh-fisherman-sweater",
    "zara-tailored-wide-leg": "mh-harem-pants",
    "zara-ribbed-camisole": "mh-camisole-top",
    "hm-bootcut-flared-jeans": "mh-jeans-bootcut",
    "zara-corset-crop-top": "mh-bodice-top",
    "uniqlo-oversized-oxford-shirt": "mh-boho-top",
    "coolmate-streetwear-fleece-hoodie": "mpfb-aotest-hoodie",
    "coolmate-active-pro-shorts": "mh-jeans-shorts",
    "zara-floral-summer-dress": None,
}



def seed_products(session: Session, *, update_existing: bool = True) -> Dict[str, int]:
    """Nạp dữ liệu sản phẩm chuẩn hóa vào PostgreSQL."""
    dialect = session.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    elif dialect == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:
        raise RuntimeError("Product seed supports PostgreSQL and SQLite only")
    inserted_count = 0
    updated_count = 0
    for source_product in SEED_PRODUCTS_CATALOG:
        p = {**source_product, "asset_3d_id": PRODUCT_GARMENT_ASSETS.get(
            source_product["id"], source_product.get("asset_3d_id"))}
        existing = session.query(ProductRecord).filter_by(id=p["id"]).first()
        if existing and not update_existing:
            continue
        if existing:
            # Cập nhật thông tin mới nhất
            existing.name = p["name"]
            existing.brand = p["brand"]
            existing.category = p["category"]
            existing.gender = p["gender"]
            existing.price = p["price"]
            existing.original_price = p.get("original_price")
            existing.material = p["material"]
            existing.stretch_factor = p["stretch_factor"]
            existing.size_chart = p["size_chart"]
            existing.available_sizes = p["available_sizes"]
            existing.colors = p["colors"]
            existing.image_url = p["image_url"]
            existing.asset_3d_id = p.get("asset_3d_id")
            existing.fitting_mode = p.get("fitting_mode", "body_refit")
            existing.description = p.get("description")
            existing.is_active = True
            updated_count += 1
        else:
            record = ProductRecord(
                id=p["id"],
                name=p["name"],
                brand=p["brand"],
                category=p["category"],
                gender=p["gender"],
                price=p["price"],
                original_price=p.get("original_price"),
                material=p["material"],
                stretch_factor=p["stretch_factor"],
                size_chart=p["size_chart"],
                available_sizes=p["available_sizes"],
                colors=p["colors"],
                image_url=p["image_url"],
                asset_3d_id=p.get("asset_3d_id"),
                fitting_mode=p.get("fitting_mode", "body_refit"),
                description=p.get("description"),
                is_active=True,
            )
            session.add(record)
            inserted_count += 1

    session.commit()
    return {"inserted": inserted_count, "updated": 0, "total": len(SEED_PRODUCTS_CATALOG)}



if __name__ == "__main__":
    from backend.core.config import Settings
    from backend.db.session import make_engine, make_session_factory

    settings = Settings()
    engine = make_engine(settings.database_url)
    SessionFactory = make_session_factory(engine)
    with SessionFactory() as db_session:
        stats = seed_products(db_session)
        print(
            f"Đã đồng bộ thành công {stats['total']} sản phẩm vào PostgreSQL "
            f"(Thêm mới: {stats['inserted']}, Cập nhật: {stats['updated']})."
        )

