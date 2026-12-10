# OAuth staging HTTPS — BLOCKED

Chưa có domain/ứng dụng staging HTTPS và cấu hình staging được cung cấp trong phiên, nên chưa kiểm chứng E2E staging và không thay đổi production.

Trước khi nghiệm thu staging, chủ dự án cần xác nhận:

- Domain frontend/backend HTTPS, cấu hình TLS termination và redirect URI trùng chính xác Google Cloud Console.
- Google OAuth client/consent screen và tài khoản test được cho phép; không chia sẻ secret, code hay token trong chat.
- `APP_ENV=staging`, `COOKIE_SECURE=true`, CORS origins chính xác, cookie HttpOnly/SameSite/path phù hợp topology thực tế.
- Redis riêng dùng chung các worker, bảo mật mạng/xác thực, hỗ trợ GETDEL và chính sách fail-closed.
- Reverse proxy/load balancer/error reporting không ghi query callback, authorization code, ID token hoặc Redis credentials.
- Thử login, private API, refresh, logout và replay cùng người dùng test, đồng thời kiểm chứng cookie/CORS trong browser.
