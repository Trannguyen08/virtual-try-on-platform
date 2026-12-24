# UI/UX & FRONTEND ARCHITECTURE AUDIT — VIRTUAL TRY-ON E-COMMERCE PLATFORM

> **Ngày kiểm toán:** 2026-12-11  
> **Phạm vi:** Toàn bộ thư mục `frontend/` trên nhánh hiện tại (đã phản ánh cập nhật Phase 1 E-Commerce: `CommercePage`, `AdminPayments`, `ProductDetailModal` nối variant/cart thật, BigInt `money.ts`, Vite 6.4.6 + Vitest 5.1.2).  
> **Phương pháp:** Đọc tĩnh mã nguồn toàn bộ pages, components, styles, API clients, hooks, contexts và test suites (không chạy lệnh terminal/git theo Rule 01).  
> **Trạng thái Agent Skills (Phase 1):** Chưa cài đặt `ui-ux-pro-max`, `frontend-design`, `web-design-guidelines`, `react-best-practices` trong `.agents/skills/` (hiện chỉ có các skill nội bộ `m1..m5` và `change-impact-log`). Cần hoàn tất Phase 1 trước khi xây dựng `DESIGN_SYSTEM.md` và triển khai Redesign.

---

## 1. Hiện trạng kỹ thuật Frontend & Cấu hình

### 1.1. Stack & Cấu hình gốc (`frontend/`)
- **Core:** React `18.2.0`, TypeScript `5.2.2` (`strict: true`), Vite `6.4.6`.
- **3D / AR:** `three` `0.162.0`, `@react-three/fiber` `8.15.19`, `@react-three/drei` `9.102.6`, `@mediapipe/tasks-vision` (dynamic import + CDN fallback).
- **UI Utilities:** `lucide-react` `0.359.0`, `clsx` `2.1.0`, `tailwind-merge` `2.2.2` *(dependency thừa — chưa dùng)*.
- **Testing:** `vitest` `5.1.2`, `@testing-library/react` `14.3.1`, `@testing-library/jest-dom` `6.9.1`, `@testing-library/user-event` `14.6.15`, `jsdom` `24.1.3` — hiện có **6 file test / 25 test cases** tập trung vào `money.ts`, commerce/auth clients, `ProductDetailModal`, `CommercePage`, `AdminPayments`.
- **Thiếu sót cấu hình quan trọng:**
  - **Không có Tailwind CSS** (`tailwind.config.*`, `postcss.config.*`, `tailwindcss` đều không tồn tại). Toàn bộ giao diện viết bằng **16 file CSS thuần (~10.596 dòng)** + lượng lớn inline style.
  - **Không có `vite.config.ts` / `vitest.config.ts` / ESLint config:** Không có `manualChunks` tách bundle (bundle chính > 500 kB), không có script `lint`, test phải gắn pragma `// @vitest-environment jsdom` ở từng file.
  - **Không có thư viện Router & Server-State Cache:** Routing tự viết bằng `window.history.pushState` trong `App.tsx`; `useGarmentProducts()` gọi lại `/api/v1/products` độc lập ở nhiều nơi; đồng bộ state giữa component qua 8+ `window.CustomEvent` không kiểm kiểu.
  - **Font chưa sử dụng:** `frontend/index.html` nạp Google Font `Bricolage Grotesque` + `Inter`, nhưng `Bricolage Grotesque` chưa từng được gọi trong bất kỳ file CSS nào.

### 1.2. Hiện trạng Design System & CSS (`frontend/src/styles/`)
Hệ thống hiện đang bị **xung đột giữa 5 phong cách thị giác khác nhau** trong cùng một ứng dụng:
1. **Blush-Pink / Lavender + Deep Navy** (`auth.css`, `home.css`, `account.css`, `history.css`, `productDetail.css`): `#fff7fc`, `#f7eaf8`, `#080a61`, `#3d7eff`.
2. **Warm Luxury Cream Boutique** (`showroomRail.css`): nền kem `#f4ede2 → #d4c7b2`, gỗ `#a05a1c`, giá đỏ `#b91c1c`.
3. **Dark Cyberpunk Neon** (`outfit.css`, `arTryon.css`, `shimeji.css`, `aiChatWidget.css`, `ErrorBoundary.tsx`, `OutfitDockBar.tsx`, `ModelBuilderPage.tsx`): `#030712`, cyan `#00f0ff`, tím `#7c3aed`, hồng neon `#db2777`.
4. **Enterprise Neutral Slate** (`admin.css`): `#f8fafc`, `#0f172a`, `#2563eb`.
5. **Wireframe Indigo nén 9 dòng** (`commerce.css`): `#19204a`, `#6366a8` — hoàn toàn tách rời khỏi biến `--vfit-*`.

**Lỗi CSS nghiêm trọng đã phát hiện:**
- **6 biến CSS chưa từng được khai báo trong `:root`** nhưng đang được dùng trên toàn app (khiến border/nền/bo góc bị hỏng ngầm):
  - `--vfit-border-subtle` (`App.tsx:177`, `productDetail.css:40,258,304`, `history.css:120,149,179,221,266,501,533,587`)
  - `--vfit-surface-container-high` (`home.css:531`, `tryon.css:76`)
  - `--vfit-radius-sm` (`productDetail.css:187`, `history.css:481`)
  - `--vfit-background-canvas` (`tryon.css:90`)
  - `--vfit-on-secondary-fixed-variant` & `--vfit-muted-fg` (`history.css:487,492`)
- **Phóng đại font toàn cục & selector đại trà (`layout.css:17-25, 179-185`):** `html { font-size: 106.25% }` (17px) + `[class*="status"] { font-size: max(0.9rem, 1em) }` làm phình chữ ngoài ý muốn ở mọi chấm/nhãn status (`Admin`, `Try-On`, `AR`, `Chat`).
- **Xung đột class giữa các file CSS:**
  - `.vfit-spec-item` (`productDetail.css` nền sáng vs `outfit.css` nền tối `color: #ffffff !important`) → mở modal chi tiết sản phẩm từ Catalog bị dính chữ trắng/padding tối.
  - `.vfit-modal-close` (`auth.css` vs `history.css`), `.vfit-pulse-dot` (`home.css` vs `productDetail.css`), `.vfit-filter-group` (`home.css` vs `history.css`), `.vfit-footer-inner` (`home.css` vs `layout.css`).
- **Lạm dụng `!important` và Breakpoint phân mảnh:** `outfit.css` (3.365 dòng) có ~180+ `!important` với 4 đoạn override chồng lên nhau cho `.vfit-floating-assessment-panel`; toàn app dùng tới **15 mức breakpoint khác nhau** (`480px` đến `1400px`), trong khi `showroomRail.css` và `toast.css` có **0 media query**.

---

## 2. Danh sách Trang & Đánh giá Mức độ Hoàn thiện

| Route / Tab | File chính | Trạng thái chức năng | Đánh giá UI/UX & Vấn đề nổi bật |
| :--- | :--- | :--- | :--- |
| **Main Shell** | `Navbar.tsx`, `Footer.tsx`, `App.tsx` | Hoạt động | Navbar quá tải 12–13 nút; nút Wishlist chết (badge cứng `3`, không `onClick`); không có icon/badge số lượng giỏ hàng; không có thanh tìm kiếm; avatar hỏng khi trống; active AR cyan `#00f0ff` không đọc được trên nền sáng; Footer sơ sài 1 dòng; `/garment-3d` mất link trên Navbar. |
| `/` (Trang chủ) | `HomePage.tsx`, `HeroSection.tsx`, `HowItWorksSection.tsx`, `FeaturedProductsSection.tsx` | Hoạt động | Thiên về giới thiệu công cụ 3D hơn là sàn TMĐT; `HowItWorksSection` sai nội dung quy trình hiện tại và lặp số bước `01/01`; `FeaturedProductsSection` chỉ có nút `"THỬ NGAY"` (thiếu nút mua/chi tiết), không có trạng thái loading/empty, lọc nhầm `collection === 'makehuman-20'`; nhiều inline style. |
| `/catalog` (Sản phẩm) | `CatalogPage.tsx`, `VirtualShowroomRail.tsx`, `OutfitDockBar.tsx` | Hoạt động | Thanh công cụ 52px nhồi nhét toàn bộ tab/danh mục/search/filter/sort → vỡ hoàn toàn trên Tablet & Mobile; Showroom Rail không hỗ trợ vuốt cảm ứng và nuốt phím mũi tên khi đang gõ search; `filterOnlyRecommended` thiếu dependency trong `useMemo`; trần giá mặc định 2 triệu lọc mất hàng đắt hơn; grid card thiếu nút thêm giỏ hàng. |
| **Product Detail Modal** | `ProductDetailModal.tsx` | Hoạt động (nối API thật) | **Lỗi nghiêm trọng E-Commerce:** Nhánh `fittingMode` (áp dụng cho 100% sản phẩm PostgreSQL!) **không hiển thị bộ chọn màu sắc**, dù logic tìm variant cần cả `size` + `color`! Nút đóng `"Đóng"` tràn khỏi vòng tròn `2.5rem`; chưa hiển thị giá biến thể & số lượng tồn kho; thiếu chọn số lượng; CTA `"Thêm vào giỏ"` bị đẩy xuống hàng 3 màu xám nhạt; vẫn còn chữ/đánh giá/ảnh hardcode giả (`1.2k+`, `4.9 • 120 đánh giá`, `lh3.googleusercontent.com`). |
| `/cart`, `/checkout`, `/orders` | `CommercePage.tsx`, `commerce.css` | Hoạt động (COD + Idempotency thật) | **Giao diện sơ khai nhất toàn dự án:** CSS nén 9 dòng tách biệt design system; mọi nút (chính/phụ/xóa) trông giống hệt nhau; sticky summary hỏng selector (`.commerce-card aside`); sản phẩm thiếu ảnh làm cột chữ bị ép vào `100px`; dùng `window.confirm()`; form địa chỉ luôn mở, thiếu nút xóa địa chỉ và ô ghi chú đơn hàng; thiếu bước tiến trình checkout, thiếu skeleton/empty CTA, thiếu huy hiệu trạng thái đơn hàng. |
| `/login`, `/register`, `/verify-otp`, `/forgot-password` | `pages/auth/*.tsx`, `auth.css` | Hoạt động (OTP + Google OAuth) | **Lỗi bảo mật/tương thích nghiêm trọng:** Toàn bộ ô mật khẩu dùng `type="text"` + `-webkit-text-security: disc` → **lộ mật khẩu dạng chữ rõ (plain text) trên Firefox**, phá trình quản lý mật khẩu! Ô email dùng `type="text"`; 0 lỗi inline dưới trường input (chỉ hiện toast 4s); link `#terms`/`#privacy` chết; nút "Quay lại trang chủ" fixed đè lên form trên mobile. |
| `/profile` | `ProfilePage.tsx`, `account.css` | Hoạt động | Avatar lỗi ảnh vỡ khi trống; thiếu liên kết nhanh tới Đơn hàng/Giỏ hàng; input số đo bỏ qua kiểm tra `min`/`max` do `noValidate`; thiếu báo trạng thái chưa lưu. |
| `/admin/*` | `AdminPage.tsx`, `AdminPayments.tsx`, `admin.css` | Hoạt động (Users, Logs, Security, COD) | **`AdminPayments` bị vỡ giao diện hoàn toàn:** dùng wrapper `.commerce-admin` nhưng `commerce.css` chỉ định nghĩa cho `.commerce-page` → input/nút về mặc định trình duyệt; hiện enum tiếng Anh thô; gọi API mỗi lần gõ không debounce; dùng `window.confirm()`; thiếu nút chuyển trạng thái đơn hàng dù API đã có; nút Refresh trên topbar không làm mới tab Payments. `AdminPage`: tắt user 1 click không xác nhận; thiếu empty state ở nhiều bảng; sidebar mobile thiếu backdrop và nút đóng. |
| `/model` | `ModelBuilderPage.tsx` | Hoạt động (MPFB2) | **Lỗi tương phản nghiêm trọng:** Tiêu đề trắng `#ffffff` và chữ `#f1f5f9` đặt trực tiếp trên nền trang sáng `#fdfcfe` → gần như vô hình! Grid inline `minmax(320px, 1fr) minmax(360px, 1.4fr)` gây tràn ngang trên mobile/tablet. |
| `/try-on` | `OutfitTryOnPage.tsx`, `OutfitViewer.tsx`, `outfit.css` | Hoạt động (3D Three.js) | Chủ đề dark-cyber đối chọi mạnh với Navbar hồng-sáng; **0 media query cho `neo-fit-mode`** → panel trái (`360px`) + thanh thiết bị + tủ đồ phải (`550px`) đè nhau và che kín sân khấu 3D dưới `1200px`. |
| `/ar-tryon` | `ArLiveTryOnPage.tsx`, `arTryon.css` | Hoạt động (MediaPipe + CatVTON) | `paddingTop: 4.5rem` bị Navbar `5rem` đè lên `0.5rem`; thanh hướng dẫn `white-space: nowrap` bị cắt trên mobile; báo lỗi camera bằng `window.alert()`. |
| `/garment-3d` | `Garment3DPage.tsx`, `garment3d.css` | Hoạt động | Không có đường dẫn trên Navbar; card thử đồ dark-cyber lạc tông trong trang sáng; `layout.css` dùng `!important` đè padding mobile. |
| `/history` | `HistoryPage.tsx`, `history.css` | Hoạt động (sessionStorage 5 phút) | Dùng nhiều biến CSS chưa định nghĩa; nút `"Đóng"` bị cắt trong vòng tròn `2.5rem`; class `.vfit-btn-secondary` không tồn tại ở file này. |
| **Các trang/component mồ côi (Orphaned)** | `ImageTryOnPage.tsx`, `TryOnPage.tsx`, `UploadStep`, `SelectGarmentStep`, `ProcessingStep`, `GeneratedBodyViewer`, `CompareModal`, `AiStylistChatWidget`, `tryonApi.ts` | Không gắn route / trả về `null` | Tồn đọng ~2.000 dòng code chết và ~800+ dòng CSS không dùng đến (cần giữ an toàn hoặc dọn có kiểm soát, không xóa bừa khi chưa xác nhận). |

---

## 3. Tổng hợp Vấn đề Trùng lặp, Accessibility & Responsive

### 3.1. Thành phần trùng lặp
- **3 hệ thống Toast độc lập:** `ToastContext`/`ToastContainer`, state `toastMessage` cục bộ trong `ProductDetailModal.tsx`, và `.vfit-floating-toast` trong `OutfitTryOnPage.tsx`.
- **2 bố cục tách biệt ngay trong `ProductDetailModal.tsx`** (nhánh có `fittingMode` và nhánh không có `fittingMode`).
- **3 bộ style trộn lẫn trong Admin:** `admin.css` + CSS admin cũ dư trong `account.css` + `commerce.css` qua `AdminPayments.tsx`.
- **Inline style tràn lan:** `OutfitDockBar.tsx`, `OutfitConfirmationModal.tsx`, `ErrorBoundary.tsx`, `BodyBuilderStep.tsx`, `ModelBuilderPage.tsx` viết 100% inline style; `CatalogPage.tsx` có hơn 55 khối inline style.

### 3.2. Các lỗi Accessibility (A11y) trọng yếu
- **Phá focus ring:** `outfit.css` có ~19 dòng `outline: none !important` không có `:focus-visible` thay thế; `CatalogPage.tsx` & `ProductDetailModal.tsx` cũng tắt outline.
- **Phần tử bấm được không dùng `<button>`:** Ảnh và tiêu đề card sản phẩm ở `FeaturedProductsSection`, `CatalogPage`, `VirtualShowroomRail` dùng `div`/`h3` gắn `onClick` → không thể điều hướng bằng bàn phím.
- **Thiếu chuẩn Dialog:** `ProductDetailModal` (nhánh 2), `OutfitConfirmationModal`, Filter Drawer, `AiSizeAdvisorModal` thiếu `role="dialog"`, `aria-modal="true"`, phím `Escape` đóng và quản lý focus.
- **Thiếu `type="button"` & `aria-label`:** Hầu hết nút phụ trong `CommercePage` và `AdminPayments` thiếu `type="button"`; nhiều nút icon/emoji thiếu `aria-label`; search/sort/range của Catalog thiếu `<label>`.
- **Vi phạm HTML ngữ nghĩa:** Lồng `<main>` trong `<main>` ở `CatalogPage.tsx`; thiếu `aria-current="page"` trên Navbar và Commerce sub-nav.
- **Bỏ qua `prefers-reduced-motion`:** Mới chỉ hỗ trợ ở `garment3d.css`, chưa áp dụng toàn cục.

### 3.3. Lỗi Responsive theo Breakpoint
- **Mobile (`375px` / `390px`):**
  - Chiều cao Navbar co từ `5rem` xuống `4.25rem` nhưng `App.tsx`, `CatalogPage.tsx`, `outfit.css` vẫn cứng `5rem` → tạo khoảng trống lệch `0.75rem`.
  - Thanh taskbar 52px của `CatalogPage` và thanh điều khiển của `VirtualShowroomRail` tràn ngang ra ngoài màn hình; Showroom Rail không vuốt được trên màn hình cảm ứng.
  - `OutfitDockBar` + `ShimejiCompanion` (`108×108px`, `z-index: 1001`) đè lên nút bấm phía dưới trên mọi trang, kể cả nút **Xác nhận đặt hàng** ở Checkout.
  - `ProductDetailModal` padding quá dày (còn ~263px nội dung), dải nút size thiếu `flex-wrap: wrap` gây tràn ngang.
  - `ModelBuilderPage` và `OutfitTryOnPage` vỡ hoàn toàn trên điện thoại.
- **Tablet (`768px`):**
  - Navbar ẩn toàn bộ link từ `1199px` nhưng giữ hàng loạt nút phụ trên 1 hàng chật chội.
  - `CatalogPage` taskbar tràn ngang; `CommercePage` chỉ rớt cột ở `<= 700px` nên tại `768px` form địa chỉ 2 cột + summary bị ép sát.
  - `ProductDetailModal` giữ 1 cột đến tận `900px` làm ảnh tỷ lệ 3:4 cao ~650px đẩy toàn bộ giá và nút mua xuống dưới màn hình.

---

## 4. Các Hợp đồng Nghiệp vụ & Test Bắt buộc Bảo toàn (Không được phá vỡ)

Khi thực hiện Redesign, mọi thay đổi **CHỈ diễn ra ở tầng UI/UX Frontend** và bắt buộc giữ nguyên 100%:
1. **BigInt Money Contract (`frontend/src/api/money.ts`):** Mọi giá tiền là chuỗi số nguyên thập phân (`Money = string`), luôn qua `parseMoney()` / `formatMoney()`, tuyệt đối không ép sang `Number`/`parseFloat`.
2. **Checkout Idempotency & Snapshot State Machine (`CommercePage.tsx` & `ProductDetailModal.tsx`):**
   - Giữ khóa `sessionStorage` `vfit-checkout-pending-v1:${user.id}`, lưu `{ userId, addressId, key, cartSnapshot }` trước khi gọi `ordersApi.create`, gọi `ordersApi.byIdempotencyKey(key)` khi retry, xử lý `CART_CHANGED`/`CART_SNAPSHOT_REQUIRED`, giữ `submitLock` ref và chặn sửa giỏ khi có đơn pending.
3. **25 bài test Vitest hiện có & Selector/TestID Contracts:**
   - `CommercePage.test.tsx` (5 tests): tên nút `'Tiếp tục thanh toán'`, `'Xác nhận giá mới'`, `'Xem lại đơn hàng'`, `'Xác nhận đặt hàng'`, `'Thử lại yêu cầu đặt hàng'`; thông báo khớp `/Giá đã thay đổi/`, `/Tổng cộng:/`, `/Đặt hàng thành công/`, `/Giỏ hàng đã thay đổi. Vui lòng xem lại/`, `/Đơn hàng đã được ghi nhận/`; `role="alert"`.
   - `ProductDetailModal.test.tsx` (2 tests): nút khớp `/Thêm vào giỏ/` và trạng thái disabled `'Không thể kiểm tra hàng'` khi lỗi tải variant.
   - `AdminPayments.test.tsx` (1 test): nút `'Chi tiết'`, `'Xác nhận đã thu COD'`, nhãn `<label>` `'Lý do xác nhận'`.
   - `money.test.ts` (3), `commerceClients.test.ts` (12), `authClient.test.ts` (2), cùng toàn bộ `data-testid` của Auth/Navbar/Profile/Admin (`login-submit-btn`, `otp-digit-0..5`, `navbar-*`, `admin-nav-*`, v.v.).
4. **Core WebGL / Three.js / MediaPipe Engines:** Giữ nguyên imperative Three.js & GLSL shader trong `OutfitViewer.tsx`, 4-canvas AR + `ArPoseTracker` trong `ArLiveTryOnPage.tsx`, `useGLTF(..., setWithCredentials(true))` trong `Garment360Viewer.tsx`, và `AuthContext` Google OAuth refresh priority.

---

## 5. Đề xuất Cải tiến & Thứ tự Ưu tiên Triển khai

1. **P0 — Nền tảng Design System & Sửa lỗi nghiêm trọng toàn cục (Phase 3–4):**
   - Thiết lập nguồn chân lý duy nhất `frontend/src/styles/tokens.css` (bảng màu Premium High-End E-Commerce, thang chữ tối ưu tiếng Việt, spacing, radius, shadow, breakpoints chuẩn `375 / 640 / 768 / 1024 / 1280 / 1440`, `prefers-reduced-motion`, `:focus-visible`).
   - Vá ngay các lỗi cấp bách: định nghĩa đủ 6 token bị thiếu, gỡ rule phóng chữ `[class*="status"]`, khắc phục xung đột `.vfit-spec-item`, fix mật khẩu `type="password"` cho Firefox, fix chữ trắng-trên-trắng ở `ModelBuilderPage`.
   - Xây bộ Shared UI Components (`Button`, `Input`, `Select`, `Badge`, `Modal`/ConfirmDialog thay `window.confirm`, `Skeleton`, `EmptyState`, `Avatar` có chữ cái fallback, `Pagination`, `ProductCard`) và nâng cấp **Main Layout** (`Navbar` gọn có thanh tìm kiếm + badge giỏ hàng thực + mobile drawer có backdrop; `Footer` chuẩn TMĐT đầy đủ cột thông tin).
2. **P1 — Trải nghiệm Mua sắm Cốt lõi: Homepage, Catalog & Product Detail (Phase 5–6):**
   - Redesign `HomePage` theo phong cách Premium Editorial E-Commerce (Hero gọn gàng có trọng tâm, Danh mục nổi bật, Sản phẩm nổi bật có cả mua nhanh & thử 3D, Quy trình chuẩn xác).
   - Redesign `CatalogPage`: thanh lọc/tìm kiếm phân tầng gọn trên mọi màn hình, sidebar filter chuẩn desktop + bottom/side drawer trên mobile, Product Card đồng nhất hiển thị giá + giảm giá thật + nút Xem/Thêm giỏ/Thử 3D, bỏ trần giá 2 triệu cứng, bổ sung cảm ứng vuốt cho `VirtualShowroomRail`.
   - Hợp nhất và redesign `ProductDetailModal`: **khôi phục bộ chọn màu sắc cho sản phẩm DB**, hiển thị giá theo variant & tình trạng tồn kho thật, thêm chọn số lượng, đảo ưu tiên CTA thương mại (`Thêm vào giỏ` + `Thử 3D`), xóa sạch đánh giá/số bán/ảnh hardcode giả, gắn chuẩn `role="dialog"` + `Escape`.
3. **P2 — Lõi Chuyển đổi: Shopping Cart, Checkout & Orders (Phase 7):**
   - Thiết kế lại hoàn toàn `CommercePage` (tách thành các sub-component gọn: `CartView`, `CheckoutView`, `OrdersView`, `OrderDetailView`, `AddressCard`/`AddressForm`) với bố cục 2 cột sticky thật, bước tiến trình Checkout, badge trạng thái đơn hàng, hộp thoại xác nhận thay `window.confirm`, inline validation, ô ghi chú `customer_note`, nút xóa địa chỉ, skeleton & empty state chuyên nghiệp — giữ nguyên 100% logic BigInt & Idempotency.
4. **P3 — Auth, Profile & Admin Dashboard (Phase 8–9):**
   - Nâng cấp `Login`, `Register`, `VerifyOtp`, `ForgotPassword`, `ProfilePage` với `type="password"` chuẩn, inline error messages + `aria-invalid`, đồng bộ password checklist ở bước Reset, sửa nút Back trên mobile, thêm lối tắt tới Đơn hàng/Giỏ hàng trong Profile.
   - Nâng cấp `AdminPage` & thiết kế lại hoàn toàn `AdminPayments` theo chuẩn `admin.css` (bảng dữ liệu chuyên nghiệp, badge trạng thái tiếng Việt, debounce tìm kiếm, xác nhận trước khi khóa user/xác nhận COD, empty/loading states, backdrop cho mobile drawer).
5. **P4 — Đồng bộ Shell/Responsive cho Cụm Try-On & QA Cuối (Phase 10–11):**
   - Đồng bộ khoảng cách Navbar (`--vfit-navbar-height` động theo breakpoint), sửa lỗi tràn/chồng panel ở `ModelBuilderPage`, `OutfitTryOnPage`, `ArLiveTryOnPage`, `HistoryPage`, `Garment3DPage`, bổ sung lối vào `/garment-3d`, ngăn `ShimejiCompanion` che nút thanh toán trên mobile.
   - Rà soát hiệu năng React, Accessibility, Responsive `375 / 390 / 768 / 1366 / 1440px`, chạy lại đầy đủ `npm run test:run`, `npm run build` và lập `UI_UX_REDESIGN_REPORT.md`.
