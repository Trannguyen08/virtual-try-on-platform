# Change Impact Log — Full-Stack Authentication (JWT + Real SMTP OTP + Google OAuth)

- **Ngày giờ (UTC+7):** 2026-12-07 13:40:00
- **Role thực hiện:** M3 / M5 (Nhánh `feature/auth`)
- **Phạm vi:** Backend Auth API, Database Migration & Seed, Frontend Auth Pages, Bottom-Right 3s Toast, Automated Test Suites

---

## 1. Danh sách File Thay đổi & Thêm mới
### Cấu hình & Dependencies
- `.env.example` (cập nhật biến JWT, SMTP, Google OAuth, rate limit, lockout, OTP)
- `.env` (cập nhật biến môi trường cục bộ cho Auth/SMTP/Google — không commit file `.env` thật nếu chứa secret)
- `backend/requirements.txt` (thêm `PyJWT>=2.8,<3`, `bcrypt>=4.1,<5`, `email-validator>=2.1,<3`)
- `backend/core/config.py` (mở rộng `Settings` đọc cấu hình auth/JWT/SMTP/Google/rate-limit)
- `backend/core/errors.py` (hỗ trợ HTTP headers tùy biến như `Retry-After` trên `AppException`)

### Backend Auth, Bảo mật & Migration
- `backend/core/security.py` (mới — password policy, bcrypt + SHA-256 pre-hash, JWT HS256, OTP HMAC, header/name sanitizer)
- `backend/core/rate_limit.py` (mới — sliding-window rate limiter chống spam nút/API)
- `backend/db/models.py` (thêm `UserRecord`, `OtpCodeRecord`, `RefreshTokenRecord`, `RevokedAccessTokenRecord`, `AuthAuditLogRecord`)
- `backend/db/migrations/versions/20261207_0003_auth_tables.py` (mới — Alembic migration tạo/xóa 5 bảng auth)
- `backend/db/seed_auth.py` (mới — seed idempotent `user@tryon.dev` và `admin@tryon.dev`)
- `backend/db/auth_repository.py` (mới — ORM CRUD an toàn, chống SQL injection)
- `backend/schemas/auth.py` (mới — `ContractModel` với `extra="forbid"` chống sửa JSON `role: "admin"`)
- `backend/services/email_service.py` (mới — gửi OTP qua SMTP thật + outbox test cục bộ)
- `backend/services/auth_service.py` (mới — nghiệp vụ đăng ký, OTP, đăng nhập, phạt >4 lần sai, refresh rotation, reuse detection, quên/đặt lại mật khẩu, Google OAuth)
- `backend/api/dependencies.py` (thêm `get_auth_service`, `get_current_user`, `require_admin`)
- `backend/api/auth.py` (mới — REST endpoints `/api/auth/*`)
- `backend/main.py` (đăng ký `auth.router`, `RateLimiter`, `EmailService`, `AuthService`, CORS `allow_credentials=True`, HTTP security headers)

### Frontend Auth & Toast 3 giây
- `frontend/src/context/ToastContext.tsx` & `frontend/src/components/common/ToastContainer.tsx` & `frontend/src/styles/toast.css` (mới — cửa sổ thông báo góc dưới bên phải, tự tắt sau 3000ms)
- `frontend/src/api/authTypes.ts` & `frontend/src/api/authService.ts` & `frontend/src/context/AuthContext.tsx` (kết nối API thật, refresh cookie, đẩy toàn bộ alert server vào toast 3s)
- `frontend/src/components/auth/OtpCodeInput.tsx` (mới — 6 ô nhập OTP hỗ trợ paste/keyboard)
- `frontend/src/components/auth/SocialLoginButtons.tsx` (nút Đăng nhập với Google)
- `frontend/src/components/auth/ForgotPasswordModal.tsx`, `UserHeaderProfile.tsx`, `Navbar.tsx` (đồng bộ kiểu & API mới)
- `frontend/src/pages/auth/LoginPage.tsx`, `RegisterPage.tsx`, `VerifyOtpPage.tsx`, `ForgotPasswordPage.tsx` (4 trang giao diện đồng nhất màu `--vfit-*`, chống spam nút/cooldown)
- `frontend/src/styles/auth.css` & `frontend/src/App.tsx` (routing `/login`, `/register`, `/verify-otp`, `/forgot-password` + tích hợp `ToastProvider`)

### Bộ Kiểm thử (Tests)
- `tests/unit/auth/test_auth_unit.py` (`TC-AUTH-01` → `TC-AUTH-06`)
- `tests/integration/auth/test_auth_api.py` (`TC-AUTH-07` → `TC-AUTH-13`)
- `tests/integration/auth/test_auth_negative_boundary.py` (`TC-AUTH-14` → `TC-AUTH-18`)
- `tests/security/test_auth_security.py` (`TC-SEC-01` → `TC-SEC-06`)
- `tests/performance/test_auth_performance.py` (`TC-PERF-01`)

---

## 2. Đánh giá Tác động Đa chiều
- **API & Contract:** Không thay đổi schema của các module M1, M2, M4, M5 hiện có. Bổ sung namespace mới `/api/auth/*`. Cập nhật `CORSMiddleware` cho phép `allow_credentials=True` và header `Authorization` phục vụ HttpOnly refresh cookie + Bearer JWT.
- **Đơn vị & Hệ trục:** Không ảnh hưởng (chỉ xử lý xác thực).
- **Dữ liệu & Model:** Không phát sinh file nặng > 50MB.
- **Ảnh hưởng chéo:** Các route try-on/catalog/AI hiện tại vẫn hoạt động bình thường; có thể gắn `Depends(get_current_user)` bất kỳ lúc nào khi cần bảo vệ route riêng tư.

---

## 3. Hiện trạng Kiểm thử
- `.\.venv\Scripts\pytest.exe tests/unit/auth/ tests/integration/auth/ tests/security/ tests/performance/ -v` → **23 passed in 21.21s** (PASS ✅).
- `cd frontend && npm run build` (`tsc && vite build`) → **built in 12.67s** (PASS ✅).
- `.\.venv\Scripts\pytest.exe tests/unit/backend/ tests/unit/shared/ -q` → 70 passed, 4 pre-existing failures không thuộc auth (`test_products_api.py` lỗi xác thực PostgreSQL local; `test_persistence.py::test_schema_migration_tc_api_08` do bảng `products` của `feature/fit-ai` chưa có migration).
- Browser E2E qua `chrome_devtools` (`browser` subagent): **Chưa chạy được** do Chrome chờ người dùng bấm **"Allow"** trên hộp thoại `"Allow remote debugging?"` và hết thời gian chờ 1 phút (`context deadline exceeded`).

---

## 4. Kế hoạch Tiếp theo
- User bấm **Allow** trên hộp thoại Remote Debugging của Chrome (hoặc kiểm tra `chrome://inspect/#remote-debugging`) để chạy lại E2E trực tiếp trên trình duyệt.
- Điền thông số SMTP & Google OAuth thật trong `.env` khi triển khai kiểm thử mail/Google thực tế.
