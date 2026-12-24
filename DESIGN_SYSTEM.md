# DESIGN SYSTEM — AI TRY-ON / VFIT STUDIO

> **Phiên bản:** 2.0 (Premium Editorial Fashion E-Commerce + 3D Fitting Studio)  
> **Áp dụng cho:** Toàn bộ `frontend/` (Storefront E-Commerce, Cart/Checkout/Orders, Auth/Profile, Admin Console và vỏ giao diện Try-On 3D/AR).  
> **Cơ sở xây dựng:** Tổng hợp từ `ui-ux-pro-max`, `frontend-design`, `web-design-guidelines` và `vercel-react-best-practices`.

---

## 1. Design Direction (Định hướng Thị giác)

**Phong cách chủ đạo:** **Architectural Fashion Atelier — Premium Minimalist E-Commerce**.

- **Tinh thần:** Sạch sẽ, sắc nét, đặt sản phẩm thời trang và độ tin cậy giao dịch làm trung tâm; dung hòa giữa sàn thương mại điện tử thời trang cao cấp (nền sáng thoáng, khung ảnh tỷ lệ chuẩn, chữ sắc nét) với phòng thử đồ 3D chuyên nghiệp (sân khấu tối trung tính, không lạm dụng neon chói mắt).
- **Kỷ luật thẩm mỹ (Không dùng mặc định AI đại trà):**
  - Không dùng gradient phủ khắp nơi; màu nền chính là trắng sứ lạnh (`#F8F9FB`) và trắng tinh (`#FFFFFF`).
  - Không lạm dụng bóng đổ dày trên từng card; phân tách lớp bằng đường viền 1px sắc nét (`#E2E8F0`) và chênh lệch sắc độ bề mặt.
  - Không dùng emoji làm biểu tượng điều hướng/hành động; thống nhất 100% icon vector `lucide-react` (`strokeWidth={1.75}`, kích thước chuẩn 16 / 18 / 20px).
  - Hạn chế nhãn ALL-CAPS thừa thãi và badge trang trí; mỗi nút/thẻ chỉ mang 1 thông điệp rõ ràng.

---

## 2. Color Tokens (`frontend/src/styles/tokens.css`)

| Vai trò | Token | Mã màu | Mục đích & Tỷ lệ tương phản |
| :--- | :--- | :--- | :--- |
| **Primary** | `--color-primary` | `#0F172A` | CTA chính, tiêu đề thương hiệu, nút mua hàng (17.4:1 trên `#FFFFFF`) |
| **Primary Hover** | `--color-primary-hover` | `#1E293B` | Trạng thái hover CTA chính |
| **On Primary** | `--color-on-primary` | `#FFFFFF` | Chữ/icon trên nền Primary |
| **Secondary** | `--color-secondary` | `#334155` | Nút phụ viền đậm, nhãn ưu tiên bậc 2 |
| **Accent (Atelier Indigo)** | `--color-accent` | `#1E3A8A` | Điểm nhấn thương hiệu (kế thừa navy gốc), badge thử đồ 3D, active tab |
| **Accent Interactive** | `--color-accent-hover` | `#1D4ED8` | Liên kết tương tác, focus ring (`--color-focus-ring`) |
| **Accent Soft** | `--color-accent-soft` | `#EFF6FF` | Nền nhẹ cho trạng thái đang chọn / badge Try-On |
| **Background** | `--color-bg` | `#F8F9FB` | Nền chính toàn trang Storefront & Account |
| **Surface** | `--color-surface` | `#FFFFFF` | Card, Modal, Drawer, Input, Bảng dữ liệu |
| **Surface Subtle** | `--color-surface-subtle` | `#F1F5F9` | Khung ảnh sản phẩm, nền thanh phụ, hover nhẹ |
| **Surface Muted** | `--color-surface-muted` | `#E2E8F0` | Nền skeleton, divider đậm |
| **Text Primary** | `--color-text-primary` | `#0F172A` | Văn bản chính, tên sản phẩm, giá bán (≥ 14:1) |
| **Text Secondary** | `--color-text-secondary` | `#475569` | Mô tả, thông số phụ (≥ 7.0:1 trên trắng) |
| **Text Muted** | `--color-text-muted` | `#64748B` | Chú thích, giá gạch ngang, nhãn thời gian (≥ 4.6:1 trên trắng) |
| **Border** | `--color-border` | `#E2E8F0` | Đường viền mặc định card, bảng, header |
| **Border Strong** | `--color-border-strong` | `#CBD5E1` | Đường viền input, nút phụ, hover border |
| **Success** | `--color-success` / `-bg` | `#047857` / `#ECFDF5` | Còn hàng, thanh toán thành công, xác nhận COD |
| **Warning** | `--color-warning` / `-bg` | `#B45309` / `#FFFBEB` | Cảnh báo đổi giá/kho, chờ xác nhận |
| **Error / Sale** | `--color-error` / `-bg` | `#BE123C` / `#FFF1F2` | Lỗi form, hủy đơn, giảm giá, hết hàng |
| **Studio Dark (Scoped)** | `--studio-bg` / `--studio-panel` | `#0B1120` / `rgba(15,23,42,0.88)` | Chỉ dùng cho sân khấu WebGL 3D & Gương AR |

> **Tương thích ngược:** Toàn bộ biến `--vfit-*` cũ được ánh xạ trực tiếp từ bộ `--color-*` mới (đồng thời bổ sung đủ 6 biến từng thiếu: `--vfit-border-subtle`, `--vfit-surface-container-high`, `--vfit-radius-sm`, `--vfit-background-canvas`, `--vfit-on-secondary-fixed-variant`, `--vfit-muted-fg`).

---

## 3. Typography

- **Font chính (UI, Body, Giá, Bảng, Admin):** `'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` — thiết kế tối ưu dấu tiếng Việt, hỗ trợ `font-variant-numeric: tabular-nums` cho giá VND và số lượng.
- **Font hiển thị (Hero & Tiêu đề Editorial Storefront):** `'Cormorant Garamond', Georgia, serif` — nét thời trang cao cấp, có đủ bộ dấu tiếng Việt.
- **Root size chuẩn:** `html { font-size: 16px; }` (loại bỏ lỗi phóng `106.25%` trước đây).

| Vai trò | Token / Font | Cỡ chữ | Trọng lượng | Line-height | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Display / Hero** | `--font-display` | `clamp(2.25rem, 4.5vw, 3.75rem)` | 600–700 | `1.08` | `letter-spacing: -0.02em`, `text-wrap: balance` |
| **Heading (H1/H2)** | `--font-sans` / `--font-display` | `clamp(1.5rem, 2.5vw, 2.25rem)` | 700 | `1.2` | Dùng cho tiêu đề trang & mục |
| **Subheading (H3)** | `--font-sans` | `1.125rem` (18px) | 600 | `1.35` | Tiêu đề card, modal, panel |
| **Body** | `--font-sans` | `0.9375rem` (15px) | 400 | `1.6` | Độ dài dòng tối đa `68ch` |
| **Caption / Meta** | `--font-sans` | `0.8125rem` (13px) | 500 | `1.4` | Nhãn phụ, SKU, thông số |
| **Price** | `--font-sans` | `1rem` – `1.5rem` | 700 | `1.2` | Luôn có `font-variant-numeric: tabular-nums` |
| **Button** | `--font-sans` | `0.875rem` (14px) | 600 | `1` | Chiều cao tối thiểu `40px` (`44px` với primary CTA) |

---

## 4. Spacing, Radius, Shadow & Breakpoints

### Spacing (Nhịp 4px / 8px)
- `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-10: 40px`, `--space-12: 48px`, `--space-16: 64px`.
- Chiều rộng container chuẩn: `--container-max: 1320px`, lề ngang thích ứng `--gutter: clamp(1rem, 3vw, 2.5rem)`.
- Chiều cao Navbar thống nhất qua biến động: `--navbar-height: 4.5rem` (Desktop) → `4rem` (Mobile `<= 768px`).

### Border Radius
- `--radius-xs: 4px` (badge vuông nhỏ, tag).
- `--radius-sm: 6px` (input nhỏ, checkbox).
- `--radius-md: 8px` (button, input, select chuẩn).
- `--radius-lg: 12px` (product card, panel nội dung).
- `--radius-xl: 16px` (modal, drawer, banner).
- `--radius-full: 9999px` (pill filter, avatar, badge số đếm).

### Elevation / Shadow
- `--shadow-none: none` (card tĩnh dùng viền 1px).
- `--shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.05)` (nút, input).
- `--shadow-sm: 0 4px 12px rgba(15, 23, 42, 0.06)` (card hover, sticky bar).
- `--shadow-md: 0 12px 28px -6px rgba(15, 23, 42, 0.12)` (dropdown, popover, toast).
- `--shadow-lg: 0 24px 48px -12px rgba(15, 23, 42, 0.22)` (modal, drawer).

### Breakpoints Chuẩn (Thống nhất toàn dự án)
- **Mobile nhỏ:** `375px` – `390px` (mặc định mobile-first).
- **Mobile lớn / Landscape:** `>= 640px` (`sm`).
- **Tablet:** `>= 768px` (`md`).
- **Laptop:** `>= 1024px` (`lg`).
- **Desktop:** `>= 1280px` (`xl`) và kiểm tra `1366px`, `1440px`.

---

## 5. Quy tắc Component & Tương tác

### Bộ Component chuẩn (`frontend/src/components/ui/` + `styles/components.css`)
- **Button (`.ds-btn`):** 4 biến thể rõ phân cấp (`primary`, `secondary`, `ghost`, `danger`) × 3 kích cỡ (`sm` 36px, `md` 42px, `lg` 48px). Luôn có `type="button"` (trừ nút submit), trạng thái `disabled` rõ ràng, không dùng `transition: all`.
- **Form Controls (`.ds-field`, `.ds-input`, `.ds-select`):** Nhãn `<label htmlFor>` gắn chặt với input; hỗ trợ lỗi inline (`.ds-field-error`, `aria-invalid`, `aria-describedby`); ô mật khẩu bắt buộc dùng `type="password"` chuẩn trình duyệt.
- **Badge (`.ds-badge`):** `neutral`, `accent`, `success`, `warning`, `danger` — có chữ mô tả rõ ràng, không chỉ dựa vào màu.
- **Modal & ConfirmDialog:** Chuẩn `role="dialog"`, `aria-modal="true"`, đóng bằng `Escape` hoặc click nền mờ, `overscroll-behavior: contain`; thay thế toàn bộ `window.confirm()`.
- **Product Card (`.ds-product-card`):** Ảnh tỷ lệ `3/4` trên nền `#F1F5F9` (`object-fit: cover/contain` tùy asset), thương hiệu/danh mục gọn, tên tối đa 2 dòng (`line-clamp`), giá bán đậm `tabular-nums` + giá gốc gạch ngang & % giảm giá **chỉ khi có dữ liệu thật**, nút hành động rõ ràng (Xem chi tiết / Thử 3D / Thêm giỏ).
- **Skeleton & EmptyState:** Mọi vùng tải dữ liệu đều có skeleton hoặc thông báo `role="status"`; trạng thái rỗng luôn có lời kêu gọi hành động tiếp theo (CTA).
- **Avatar:** Luôn có fallback chữ cái đầu của tên người dùng khi `avatarUrl` trống hoặc ảnh lỗi (không để vỡ ảnh).

### Quy tắc Tương tác & Accessibility
- Mọi phần tử tương tác đều có `:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }` — nghiêm cấm `outline: none` không thay thế.
- Touch target tối thiểu `40px–44px` trên di động; `touch-action: manipulation` trên nút bấm.
- Thời lượng chuyển động chuẩn: `--duration-fast: 150ms`, `--duration-base: 220ms`, `--ease-out: cubic-bezier(0.16, 1, 0.3, 1)`.
- Toàn bộ animation tắt hoặc rút gọn về `0.01ms` dưới `@media (prefers-reduced-motion: reduce)`.
- Không tự tạo đánh giá, số lượt bán hay giảm giá giả; giữ nguyên 100% hợp đồng BigInt `money.ts`, Checkout Idempotency và `data-testid`.
