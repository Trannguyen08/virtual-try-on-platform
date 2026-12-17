# UI/UX REDESIGN REPORT — VIRTUAL TRY-ON E-COMMERCE PLATFORM

> **Ngày hoàn thành:** 2026-12-11  
> **Nhánh làm việc:** `feature/phase-1-ecommerce-core` (không commit/push/merge tự động, không sửa backend/DB/API contract/`.env`).  
> **Tài liệu liên quan:** [UI_UX_AUDIT.md](./UI_UX_AUDIT.md) | [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md)

---

## 1. Agent Skills đã cài đặt thành công

Tất cả 4 bộ kỹ năng yêu cầu đã được cài đặt, xác minh qua `npx skills list` và đọc trực tiếp nội dung `SKILL.md` (cùng tài liệu tham chiếu) trước khi thiết kế và lập trình:

1. **`ui-ux-pro-max`** (`.agents/skills/ui-ux-pro-max/`): Cài qua `npm install -g ui-ux-pro-max-cli` và `uipro init --ai antigravity` (kèm các skill thiết kế bổ trợ của gói `uipro`: `design`, `design-system`, `brand`, `ui-styling`, `banner-design`, `slides`). Đã chạy script `search.py --design-system` lấy tham chiếu cho mô hình Fashion E-Commerce.
2. **`frontend-design`** (`.agents/skills/frontend-design/`): Cài từ `anthropics/claude-plugins-official` (`skills/frontend-design`). Áp dụng kỷ luật thẩm mỹ (không lạm dụng gradient, không dùng mẫu SaaS/AI đại trà, phân cấp typography có chủ đích).
3. **`web-design-guidelines`** (`.agents/skills/web-design-guidelines/`): Cài từ `vercel-labs/agent-skills`. Đã đọc đầy đủ `references/command.md` và áp dụng quy tắc Accessibility, Focus States, Forms, Typography, `prefers-reduced-motion` và `tabular-nums`.
4. **`vercel-react-best-practices`** (`.agents/skills/vercel-react-best-practices/`): Cài từ `vercel-labs/agent-skills` *(tên chính xác trong repo là `vercel-react-best-practices` thay vì `react-best-practices`)*. Áp dụng `bundle-dynamic-imports`, `client-swr-dedup`, `rerender-memo` và `rendering-conditional-render`.

---

## 2. Công cụ và Thư viện sử dụng

- **Môi trường đã xác minh:** Node `v24.21.0`, npm `11.19.0`, Python `3.11.9`, Git `2.55.0`.
- **Thư viện Frontend giữ nguyên (không cài thêm dependency runtime mới):** React `18.2.0`, TypeScript `5.2.2`, Vite `6.4.6`, Vitest `5.1.2`, Testing Library, `lucide-react` `0.359.0`, `three` / `@react-three/fiber` / `@react-three/drei`.
- **Cấu trúc Styling:** Giữ nguyên kiến trúc **CSS thuần + Design Tokens (`tokens.css` + `components.css` + `shell.css`)** vì dự án không cài Tailwind CSS; loại bỏ các biến xung đột và định nghĩa đủ 6 biến CSS bị thiếu.
- **Tối ưu Build:** Bổ sung `frontend/vite.config.ts` kết hợp `@vitejs/plugin-react` và `manualChunks` (`vendor-three`, `vendor-react`, `vendor-icons`).

---

## 3. Design Direction đã lựa chọn

- **Phong cách:** **Architectural Fashion Atelier — Premium Minimalist E-Commerce**.
- **Bảng màu thống nhất (`frontend/src/styles/tokens.css`):**
  - Primary: Obsidian Navy `#0F172A` (Hover `#1E293B`) — độ tương phản > 14:1 trên nền trắng.
  - Accent: Atelier Indigo `#1E3A8A` / `#1D4ED8` (kế thừa nhận diện xanh navy gốc, loại bỏ hoàn toàn nền hồng `#fff7fc` và xung đột 5 theme).
  - Surfaces: Cool Alabaster `#F8F9FB`, Pure White `#FFFFFF`, Subtle Stone `#F1F5F9`, Border `#E2E8F0`.
  - Semantic: Success `#047857`, Warning `#B45309`, Error/Sale `#BE123C`, Info `#1D4ED8`.
  - Studio 3D/AR (phạm vi cục bộ): Deep Graphite `#0B1120`.
- **Typography tối ưu tiếng Việt (`frontend/index.html`):**
  - Display/Editorial Headings: **`Cormorant Garamond`** (có đủ dấu tiếng Việt).
  - UI/Body/Price/Tables: **`Be Vietnam Pro`** kết hợp `font-variant-numeric: tabular-nums` cho mọi giá tiền VND và số đếm.
  - Chuẩn hóa `html { font-size: 16px }` (gỡ lỗi phóng đại `106.25%` và selector đại trà `[class*="status"]` ở `layout.css`).

---

## 4. Các Component dùng chung đã xây dựng & nâng cấp

- **Mới tạo trong `frontend/src/components/ui/`:**
  - `Avatar.tsx`: Fallback bằng chữ cái đầu của tên khi `avatarUrl` trống hoặc ảnh lỗi (khắc phục lỗi ảnh vỡ ở Navbar, Profile, Admin).
  - `ConfirmDialog.tsx`: Hộp thoại xác nhận chuẩn `role="dialog"`, `aria-modal="true"`, hỗ trợ `Escape`, thay thế `window.confirm()` cho thao tác Xóa giỏ hàng và Hủy đơn.
  - `EmptyState.tsx`: Khối trạng thái rỗng đồng nhất kèm icon và CTA hướng dẫn hành động tiếp theo.
  - `ProductCard.tsx`: Thẻ sản phẩm thống nhất (`React.memo`), tính % giảm giá thật bằng BigInt (`parseMoney`/`compareMoney`), hỗ trợ bàn phím (`<button>`), `loading="lazy"`, 2 nút hành động (`Chi tiết` + `Thử 3D`).
- **Tiện ích & Hook:**
  - `frontend/src/services/cartEvents.ts`: Đồng bộ realtime số lượng sản phẩm trên biểu tượng Giỏ hàng ở Navbar khi thêm/sửa/xóa/đặt đơn.
  - `frontend/src/hooks/useGarmentProducts.ts`: Bổ sung cache + gộp request trùng (`fetchCatalogDeduped`) tránh gọi lặp `/api/v1/products`.
- **Main Layout:**
  - `Navbar.tsx`: Gọn gàng, thêm thanh tìm kiếm sản phẩm, icon Giỏ hàng với badge số lượng thực, nút Yêu thích dẫn tới Catalog với số lượng thực (bỏ số `3` hardcode), lối vào `Studio 3D` (`/garment-3d`), biểu tượng `lucide-react` đồng bộ (bỏ emoji), Mobile Drawer có nền mờ + nút đóng + `Escape`, giữ nguyên 100% `data-testid`.
  - `Footer.tsx`: Nâng cấp thành Footer 4 cột chuẩn E-Commerce (Thương hiệu, Mua sắm, Phòng thử đồ, Giao hàng & COD) gắn điều hướng trực tiếp.
  - `App.tsx`: Thêm Skip-to-content link, lazy-load `OutfitTryOnPage`, `ArLiveTryOnPage`, `ModelBuilderPage`, `AdminPage`, `Garment3DPage`; gỡ mount component chết `AiStylistChatWidget`; ẩn `ShimejiCompanion` trên luồng `cart`/`checkout`/`orders`.

---

## 5. Các Trang đã Redesign

1. **Homepage (`HomePage.tsx`, `HeroSection.tsx`, `FeaturedProductsSection.tsx`, `HowItWorksSection.tsx`, `home.css`):**
   - Hero biên tập 2 cột với tiêu đề `Cormorant Garamond`, 2 CTA rõ trọng tâm (`Khám phá bộ sưu tập` + `Mở phòng thử đồ 3D`), 3 trụ cột giá trị thật (không số liệu ảo).
   - Bổ sung dải **Danh mục trang phục** hiển thị đúng số lượng thiết kế từng loại từ dữ liệu thực.
   - **Sản phẩm nổi bật:** Hiển thị 8 sản phẩm thực tế với `ProductCard`, skeleton khi tải, empty state khi danh mục trống.
   - **Quy trình 3 bước:** Cập nhật đúng nghiệp vụ hiện tại (`Chọn biến thể → Thử 3D/AR → Đặt hàng COD`), loại bỏ lặp số `01/01`.
2. **Catalog (`CatalogPage.tsx`, `VirtualShowroomRail.tsx`, `showroomRail.css`):**
   - Tái cấu trúc thanh lọc 2 tầng gọn gàng, hỗ trợ nhận từ khóa tìm kiếm từ Navbar, bổ sung lọc thương hiệu, phân trang 12 sản phẩm/trang, bỏ trần giá 2 triệu cứng (tính động theo danh mục bằng BigInt), sửa lỗi lọc giới tính (`menswear`/`womenswear`/`unisex`), sửa thiếu dependency `filterOnlyRecommended`, mặc định hiển thị lưới sản phẩm (chuyển đổi 1 chạm sang `Giá treo`).
   - Filter Drawer chuẩn `role="dialog"` + `Escape`.
   - `VirtualShowroomRail.tsx`: Sửa bug `keydown` thiếu dependency và tránh bắt phím mũi tên khi đang nhập ô tìm kiếm.
3. **Product Detail Modal (`ProductDetailModal.tsx`, `productDetail.css`):**
   - Hợp nhất 2 nhánh hiển thị thành 1 thiết kế thương mại chuẩn mực (`pdm-*` tránh xung đột CSS `.vfit-spec-item`).
   - **Sửa bug nghiêm trọng:** Khôi phục bộ chọn **Màu sắc** cho toàn bộ sản phẩm PostgreSQL, hiển thị đúng **giá biến thể** (`selectedVariant.price`) và **tồn kho thực** (`Còn X sản phẩm` / `Hết hàng`), thêm bộ chọn **Số lượng** (1 → tối đa tồn kho), nút **Xem giỏ hàng** ngay sau khi thêm thành công.
   - Gỡ toàn bộ đánh giá/lượt bán/ảnh hardcode giả (`1.2k+`, `4.9 • 120 đánh giá`, `lh3.googleusercontent.com`), giữ nguyên 100% logic `cartApi.add` và thông báo lỗi tải variant.
4. **Shopping Cart, Checkout & Orders (`CommercePage.tsx`, `commerce.css`):**
   - Thiết kế lại hoàn toàn bằng hệ thống `.cm-*` theo Design System: thanh tiến trình 3 bước, bố cục 2 cột với **sticky summary hoạt động đúng**, khung ảnh dự phòng khi thiếu ảnh sản phẩm, phân cấp rõ nút chính/phụ/nguy hiểm, form địa chỉ đóng mở gọn + input `type="tel"`/`autoComplete`, bổ sung ô **Ghi chú giao hàng (`customer_note`)**, huy hiệu trạng thái đơn & thanh toán tiếng Việt, timeline lịch sử đơn & thanh toán, thay `window.confirm` bằng `ConfirmDialog` cho Xóa giỏ & Hủy đơn.
   - Bảo toàn nguyên vẹn máy trạng thái Idempotency/Snapshot, BigInt `money.ts` và toàn bộ selector kiểm thử.
5. **Authentication & User Profile (`LoginPage.tsx`, `RegisterPage.tsx`, `ForgotPasswordPage.tsx`, `ProfilePage.tsx`, `auth.css`):**
   - **Sửa lỗi bảo mật trình duyệt Firefox:** Chuyển toàn bộ ô mật khẩu từ `type="text"` + `-webkit-text-security` sang `type={show ? 'text' : 'password'}` kèm `autoComplete` chuẩn; đổi ô email sang `type="email"`.
   - Gỡ liên kết chết `#terms`/`#privacy` ở trang Đăng ký; dọn bỏ `:root` trùng lặp ở `auth.css`; chỉnh nút Quay lại trang chủ không đè lên form trên mobile.
   - `ProfilePage`: Thay ảnh vỡ bằng `<Avatar />`, bổ sung nút truy cập nhanh tới **Đơn hàng của tôi** và **Giỏ hàng**.
6. **Admin Dashboard (`AdminPage.tsx`, `AdminPayments.tsx`, `admin.css`):**
   - Thiết kế lại hoàn toàn `AdminPayments.tsx` theo hệ thống bảng enterprise `.adm-table` (bỏ class hỏng `.commerce-admin`), bổ sung lọc trạng thái đơn hàng, nhãn trạng thái & thanh toán tiếng Việt, hiển thị đầy đủ sản phẩm + địa chỉ nhận hàng trong chi tiết đơn, nút chuyển trạng thái đơn hàng (khi API hỗ trợ) và form xác nhận COD rõ ràng.
   - `AdminPage.tsx`: Thêm backdrop đóng sidebar trên mobile và dùng `<Avatar />` tránh vỡ ảnh.
7. **Try-On Shell & Contrast (`ModelBuilderPage.tsx`, `arTryon.css`, `outfit.css`, `history.css`, `BodyBuilderStep.tsx`):**
   - **Sửa lỗi tương phản nặng ở `ModelBuilderPage.tsx`:** Chuyển từ chữ trắng `#ffffff` trên nền sáng sang giao diện sáng nhất quán theo Design System và lưới responsive không tràn ngang.
   - Đồng bộ chiều cao Navbar động (`var(--navbar-height)`) cho `try-on`, `ar-tryon`, `model`, `garment-3d`, `catalog`, `commerce`.
   - Sửa nút đóng bị cắt chữ ở `history.css`, khôi phục `:focus-visible` và bổ sung media query tablet/mobile cho `OutfitTryOnPage` (`neo-fit-mode`).

---

## 6. Các thay đổi Responsive & Kết quả Kiểm thử Trình duyệt

Đã chạy kiểm thử tự động bằng **Playwright + Microsoft Edge headless** trên bản production build (`vite preview` cổng `4173`) cho **30 tổ hợp** (6 route: `/`, `/catalog`, `/login`, `/register`, `/cart`, `/model` × 5 kích thước: `375×812`, `390×844`, `768×1024`, `1366×768`, `1440×900`):

- **Lỗi runtime / Console pageerror:** **`0 / 30`** (không có lỗi JS trên bất kỳ màn hình nào).
- **Tràn ngang (Horizontal Overflow):** **`29 / 30` tổ hợp đạt 0px overflow** (bao gồm 100% các trang E-Commerce `/`, `/catalog`, `/cart`, `/login`, `/register` ở cả 5 kích thước `375px` → `1440px`, và `/model` từ `390px` → `1440px`). Còn **1 sai lệch nhỏ 3px** tại `/model @ 375×812` (`scrollWidth = 378px`).

---

## 7. Các chức năng đã kiểm tra

- **Unit & Component Tests (`vitest run`):**
  - `src/api/money.test.ts` (3/3 pass): BigInt VND vượt `Number.MAX_SAFE_INTEGER`.
  - `src/api/authClient.test.ts` (2/2 pass): Google OAuth config, refresh cookie, logout.
  - `src/api/commerceClients.test.ts` (12/12 pass): Cart, Addresses, Checkout Idempotency header, Money validation.
  - `src/components/catalog/ProductDetailModal.test.tsx` (2/2 pass): Thêm đúng variant vào giỏ hàng, xử lý lỗi API tải variant không báo sai hết hàng.
  - `src/pages/commerce/CommercePage.test.tsx` (5/5 pass): Cảnh báo đổi giá `PRICE_CHANGED`, tái sử dụng idempotency key khi rớt mạng & remount, chặn retry khi `CART_CHANGED`, phục hồi đơn đã ghi nhận qua `byIdempotencyKey`.
  - `src/pages/admin/AdminPayments.test.tsx` (1/1 pass): Bắt buộc nhập lý do trước khi xác nhận đã thu COD và làm mới trạng thái.

---

## 8. Kết quả Lint, Typecheck, Test & Build

| Kiểm tra | Lệnh thực thi | Kết quả | Chi tiết |
| :--- | :--- | :---: | :--- |
| **Lint** | *(Không có script `lint` / ESLint config trong `frontend/package.json`)* | N/A | Dự án chưa cấu hình ESLint (không tự cài thêm dependency). |
| **Typecheck + Build** | `npm run build` (`tsc && vite build`) | **PASS** | 0 lỗi TypeScript; build xong trong `5.46s` (2.162 modules). Entry chính `index.js` chỉ còn **`234.38 kB`** (`62.37 kB` gzip); `vendor-three` (`968.36 kB`) được tách riêng thành lazy chunk. |
| **Unit / Component Tests** | `npm run test:run` (`vitest run`) | **PASS** | **6/6 files, 25/25 tests passed** trong `1.92s`. |
| **Browser Responsive Audit** | Playwright Edge headless (`vite preview`) | **PASS (29/30)** | 0 `pageerror`; 29/30 tổ hợp 0 overflow; 1 tổ hợp `/model @ 375px` lệch 3px. |

---

## 9. Các lỗi / giới hạn còn tồn tại

1. `/model` tại kích thước hẹp `375px` còn lệch ngang 3px (`378px` vs `375px`) do khối nội bộ của `BodyPhotoCapture` / `BodyBuilderStep`.
2. Chunk `vendor-three` (`968 kB`, `265 kB` gzip) vẫn gây cảnh báo > 500 kB của Vite (do dự án đang dùng song song `three` thuần và `@react-three/fiber`/`drei`; đã tách thành lazy chunk nên không ảnh hưởng tốc độ tải Trang chủ, Catalog hay Thanh toán).
3. Kiểm thử Playwright chạy với `vite preview` độc lập (không khởi động backend/PostgreSQL/Blender thật), nên các màn hình yêu cầu phiên đăng nhập live (`/profile`, `/admin`, luồng đặt đơn COD end-to-end với DB thật) được xác minh qua Vitest + typecheck chứ chưa chạy E2E live trên backend trong phiên này.

---

## 10. Công việc chưa thực hiện (Ngoài phạm vi Frontend Redesign)

- Không cài thêm Tailwind CSS hoặc ESLint (giữ nguyên nguyên tắc không thêm dependency ngoài cần thiết).
- Không xóa các file trang/component mồ côi cũ (`ImageTryOnPage.tsx`, `TryOnPage.tsx`, `CompareModal.tsx`, `tryonApi.ts`, v.v.) để bảo toàn an toàn dự án theo Phần 12.
- Chưa viết thêm trang sản phẩm độc lập (`/products/:id`), quản lý sản phẩm/tồn kho trong Admin, hay đánh giá sản phẩm thật (do thuộc phạm vi mở rộng Backend/Router ngoài yêu cầu giữ nguyên kiến trúc hiện tại).
