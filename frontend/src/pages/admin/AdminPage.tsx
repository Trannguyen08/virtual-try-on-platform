import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  LayoutDashboard,
  Lock,
  LockOpen,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { authService } from '../../api/authService';
import {
  AdminOverviewStats,
  AdminUser,
  AuditLogItem,
  PaginatedResponse,
} from '../../api/authTypes';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';
import { AdminPayments } from './AdminPayments';
import { Avatar } from '../../components/ui/Avatar';

type AdminSection = 'overview' | 'users' | 'logs' | 'security' | 'payments';

const PAGE_SIZE = 10;

const ADMIN_SECTION_PATHS: Record<AdminSection, string> = {
  overview: '/admin/overview',
  users: '/admin/users',
  logs: '/admin/logs',
  security: '/admin/security',
  payments: '/admin/payments',
};

function parsePositiveInt(raw: string | null, fallback = 1): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
}

function readAdminRouteState(): {
  section: AdminSection;
  usersPage: number;
  logsPage: number;
  lockedPage: number;
  riskPage: number;
  userSearch: string;
  roleFilter: 'all' | 'user' | 'admin';
  statusFilter: 'all' | 'active' | 'disabled';
  logSearch: string;
  eventFilter: string;
  logSuccessFilter: 'all' | 'ok' | 'fail';
} {
  const path = window.location.pathname.replace(/\/+$/, '') || '/admin';
  const params = new URLSearchParams(window.location.search);

  let section: AdminSection = 'overview';
  if (path === '/admin/users') section = 'users';
  else if (path === '/admin/logs') section = 'logs';
  else if (path === '/admin/security') section = 'security';
  else if (path === '/admin/payments') section = 'payments';
  else section = 'overview';

  const roleParam = params.get('role');
  const statusParam = params.get('status');
  const resultParam = params.get('result');

  return {
    section,
    usersPage: section === 'users' ? parsePositiveInt(params.get('page'), 1) : 1,
    logsPage: section === 'logs' ? parsePositiveInt(params.get('page'), 1) : 1,
    lockedPage: section === 'security' ? parsePositiveInt(params.get('lockedPage'), 1) : 1,
    riskPage: section === 'security' ? parsePositiveInt(params.get('riskPage'), 1) : 1,
    userSearch: section === 'users' ? params.get('search') || '' : '',
    roleFilter:
      section === 'users' && (roleParam === 'user' || roleParam === 'admin')
        ? roleParam
        : 'all',
    statusFilter:
      section === 'users' && (statusParam === 'active' || statusParam === 'disabled')
        ? statusParam
        : 'all',
    logSearch: section === 'logs' ? params.get('search') || '' : '',
    eventFilter: section === 'logs' ? params.get('event') || '' : '',
    logSuccessFilter:
      section === 'logs' && (resultParam === 'ok' || resultParam === 'fail')
        ? resultParam
        : 'all',
  };
}

function buildAdminUrl(
  section: AdminSection,
  opts: {
    usersPage?: number;
    logsPage?: number;
    lockedPage?: number;
    riskPage?: number;
    userSearch?: string;
    roleFilter?: 'all' | 'user' | 'admin';
    statusFilter?: 'all' | 'active' | 'disabled';
    logSearch?: string;
    eventFilter?: string;
    logSuccessFilter?: 'all' | 'ok' | 'fail';
  } = {},
): string {
  const basePath = ADMIN_SECTION_PATHS[section];
  const qs = new URLSearchParams();

  if (section === 'users') {
    qs.set('page', String(opts.usersPage ?? 1));
    if (opts.userSearch?.trim()) qs.set('search', opts.userSearch.trim());
    if (opts.roleFilter && opts.roleFilter !== 'all') qs.set('role', opts.roleFilter);
    if (opts.statusFilter && opts.statusFilter !== 'all') qs.set('status', opts.statusFilter);
  } else if (section === 'logs') {
    qs.set('page', String(opts.logsPage ?? 1));
    if (opts.logSearch?.trim()) qs.set('search', opts.logSearch.trim());
    if (opts.eventFilter) qs.set('event', opts.eventFilter);
    if (opts.logSuccessFilter && opts.logSuccessFilter !== 'all') {
      qs.set('result', opts.logSuccessFilter);
    }
  } else if (section === 'security') {
    qs.set('lockedPage', String(opts.lockedPage ?? 1));
    qs.set('riskPage', String(opts.riskPage ?? 1));
  }

  const query = qs.toString();
  return query ? `${basePath}?${query}` : basePath;
}

interface AdminPageProps {
  onNavigateHome: () => void;
  onLogoutRedirect?: () => void;
}

const EMPTY_USERS_PAGE: PaginatedResponse<AdminUser> = {
  items: [],
  total: 0,
  page: 1,
  page_size: PAGE_SIZE,
  total_pages: 1,
};

const EMPTY_LOGS_PAGE: PaginatedResponse<AuditLogItem> = {
  items: [],
  total: 0,
  page: 1,
  page_size: PAGE_SIZE,
  total_pages: 1,
};

const SECTION_META: Record<AdminSection, { title: string; subtitle: string }> = {
  payments: { title: 'Đơn hàng & thanh toán', subtitle: 'Theo dõi đơn hàng và xác nhận thu COD' },
  overview: {
    title: 'Tổng quan Hệ thống',
    subtitle: 'Phân bố người dùng, tỷ lệ xác thực và nhật ký hoạt động gần nhất',
  },
  users: {
    title: 'Quản lý Người dùng',
    subtitle: 'Tìm kiếm, lọc tài khoản và thao tác khóa / mở khóa nhanh',
  },
  logs: {
    title: 'Nhật ký Bảo mật',
    subtitle: 'Theo dõi lịch sử đăng nhập, xác thực OTP, đổi mật khẩu và thao tác quản trị',
  },
  security: {
    title: 'Cảnh báo & Khóa 423',
    subtitle: 'Giám sát tài khoản bị khóa tạm thời và các sự kiện thất bại bất thường',
  },
};

const EVENT_LABELS: Record<string, string> = {
  login_success: 'Đăng nhập thành công',
  login_failed: 'Đăng nhập sai thông tin',
  login_blocked_locked: 'Chặn đăng nhập (đang khóa)',
  google_login_success: 'Đăng nhập Google',
  logout: 'Đăng xuất',
  register: 'Đăng ký tài khoản',
  register_conflict: 'Đăng ký trùng email',
  register_otp_reissued: 'Gửi lại OTP đăng ký',
  verify_otp_success: 'Xác thực OTP thành công',
  verify_otp_failed: 'Nhập sai mã OTP',
  otp_resent: 'Yêu cầu gửi lại OTP',
  forgot_password_otp_sent: 'Gửi OTP quên mật khẩu',
  forgot_password_unknown_email: 'Quên mật khẩu (email lạ)',
  forgot_password_google_only_blocked: 'Chặn đổi MK tài khoản Google',
  reset_password_success: 'Đặt lại mật khẩu',
  reset_password_otp_failed: 'Sai OTP đặt lại mật khẩu',
  account_locked: 'Khóa tài khoản (>4 lần sai)',
  refresh_token_reuse_detected: 'Thu hồi phiên (token dùng lại)',
  profile_updated: 'Cập nhật hồ sơ',
  change_password_success: 'Đổi mật khẩu thành công',
  change_password_failed: 'Đổi mật khẩu sai MK cũ',
  admin_user_status_changed: 'Admin đổi trạng thái tài khoản',
  admin_user_unlocked: 'Admin mở khóa tài khoản',
};

function formatEventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ');
}

function formatRoleLabel(role: 'user' | 'admin'): string {
  return role === 'admin' ? 'Quản trị viên' : 'Thành viên';
}

function formatProviderLabel(provider: 'local' | 'google'): string {
  return provider === 'google' ? 'Google' : 'Email';
}

function formatIpLabel(ip?: string | null): string {
  if (!ip) return '—';
  if (ip === '127.0.0.1' || ip === '::1') return 'Nội bộ (localhost)';
  return ip;
}

function formatAuditDetail(
  eventType: string,
  detail: string | null | undefined,
  usersById: Map<string, AdminUser>,
): string {
  if (!detail) {
    if (eventType === 'forgot_password_google_only_blocked') {
      return 'Tài khoản chỉ đăng nhập bằng Google';
    }
    return '—';
  }

  if (detail.startsWith('Family ') && detail.endsWith(' revoked')) {
    return 'Đã thu hồi toàn bộ chuỗi phiên đăng nhập để bảo vệ tài khoản';
  }
  const wrongPwMatch = detail.match(/^Wrong password \((\d+)\)$/);
  if (wrongPwMatch) {
    return `Sai mật khẩu lần ${wrongPwMatch[1]}/4`;
  }
  const lockedMatch = detail.match(/^Locked for (\d+)s$/);
  if (lockedMatch) {
    const mins = Math.max(1, Math.round(Number(lockedMatch[1]) / 60));
    return `Tạm khóa ${mins} phút do nhập sai quá 4 lần`;
  }
  const attemptMatch = detail.match(/^Attempt (\d+)$/);
  if (attemptMatch) {
    return `Nhập sai OTP lần ${attemptMatch[1]}`;
  }
  if (detail === 'Unknown email') return 'Email chưa tồn tại trong hệ thống';
  if (detail === 'Email already registered') return 'Email đã được đăng ký trước đó';
  if (detail === 'Wrong current password') return 'Mật khẩu hiện tại không đúng';
  if (detail === 'register') return 'Mã OTP xác thực đăng ký';
  if (detail === 'reset_password') return 'Mã OTP đặt lại mật khẩu';

  const statusMatch = detail.match(/^is_active=(True|False) by (.+)$/);
  if (statusMatch) {
    const actor = usersById.get(statusMatch[2])?.name || 'Quản trị viên';
    return statusMatch[1] === 'True'
      ? `Kích hoạt tài khoản bởi ${actor}`
      : `Vô hiệu hóa tài khoản bởi ${actor}`;
  }

  const unlockMatch = detail.match(/^unlocked by (.+)$/);
  if (unlockMatch) {
    const actor = usersById.get(unlockMatch[1])?.name || 'Quản trị viên';
    return `Mở khóa sớm bởi ${actor}`;
  }

  return detail;
}

function getVisiblePages(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  disabled?: boolean;
  onPageChange: (nextPage: number) => void;
  testIdPrefix: string;
}

const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  pageSize,
  total,
  totalPages,
  disabled,
  onPageChange,
  testIdPrefix,
}) => {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages = getVisiblePages(page, Math.max(1, totalPages));

  return (
    <div className="adm-pagination" data-testid={`${testIdPrefix}-pagination`}>
      <div className="adm-pagination-info">
        {total === 0 ? (
          <span>Không có bản ghi nào</span>
        ) : (
          <span>
            Hiển thị <strong>{from}–{to}</strong> / <strong>{total}</strong> bản ghi ({pageSize} bản/trang)
          </span>
        )}
      </div>

      <div className="adm-pagination-controls">
        <button
          type="button"
          className="adm-page-btn"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Trang trước"
          data-testid={`${testIdPrefix}-page-prev`}
        >
          <ChevronLeft className="vfit-svg-visible" size={15} />
        </button>

        {pages.map((p, idx) =>
          p === 'ellipsis' ? (
            <span key={`e-${idx}`} className="adm-page-ellipsis">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`adm-page-btn${p === page ? ' active' : ''}`}
              disabled={disabled}
              onClick={() => onPageChange(p)}
              aria-current={p === page ? 'page' : undefined}
              data-testid={`${testIdPrefix}-page-${p}`}
            >
              {p}
            </button>
          ),
        )}

        <button
          type="button"
          className="adm-page-btn"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Trang sau"
          data-testid={`${testIdPrefix}-page-next`}
        >
          <ChevronRight className="vfit-svg-visible" size={15} />
        </button>
      </div>
    </div>
  );
};

export const AdminPage: React.FC<AdminPageProps> = ({
  onNavigateHome,
  onLogoutRedirect,
}) => {
  const { user, token, isAuthenticated, logout } = useAuth();
  const { showToast } = useToast();

  const initialRoute = useMemo(() => readAdminRouteState(), []);

  const [section, setSection] = useState<AdminSection>(initialRoute.section);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [usersData, setUsersData] = useState<PaginatedResponse<AdminUser>>(EMPTY_USERS_PAGE);
  const [logsData, setLogsData] = useState<PaginatedResponse<AuditLogItem>>(EMPTY_LOGS_PAGE);
  const [lockedUsersData, setLockedUsersData] = useState<PaginatedResponse<AdminUser>>(EMPTY_USERS_PAGE);
  const [riskLogsData, setRiskLogsData] = useState<PaginatedResponse<AuditLogItem>>(EMPTY_LOGS_PAGE);

  const [userSearch, setUserSearch] = useState(initialRoute.userSearch);
  const [debouncedUserSearch, setDebouncedUserSearch] = useState(initialRoute.userSearch.trim());
  const [roleFilter, setRoleFilter] = useState<'all' | 'user' | 'admin'>(initialRoute.roleFilter);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>(initialRoute.statusFilter);
  const [usersPage, setUsersPage] = useState(initialRoute.usersPage);

  const [logSearch, setLogSearch] = useState(initialRoute.logSearch);
  const [debouncedLogSearch, setDebouncedLogSearch] = useState(initialRoute.logSearch.trim());
  const [eventFilter, setEventFilter] = useState(initialRoute.eventFilter);
  const [logSuccessFilter, setLogSuccessFilter] = useState<'all' | 'ok' | 'fail'>(initialRoute.logSuccessFilter);
  const [logsPage, setLogsPage] = useState(initialRoute.logsPage);

  const [lockedPage, setLockedPage] = useState(initialRoute.lockedPage);
  const [riskPage, setRiskPage] = useState(initialRoute.riskPage);

  const [loading, setLoading] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const isAdmin = isAuthenticated && user?.role === 'admin';

  // Normalize bare /admin to /admin/overview on mount & handle browser Back/Forward
  useEffect(() => {
    const normalized = buildAdminUrl(initialRoute.section, initialRoute);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== normalized) {
      window.history.replaceState(null, '', normalized);
    }

    const onPopState = () => {
      if (!window.location.pathname.startsWith('/admin')) return;
      const next = readAdminRouteState();
      setSection(next.section);
      setUsersPage(next.usersPage);
      setLogsPage(next.logsPage);
      setLockedPage(next.lockedPage);
      setRiskPage(next.riskPage);
      setUserSearch(next.userSearch);
      setDebouncedUserSearch(next.userSearch.trim());
      setRoleFilter(next.roleFilter);
      setStatusFilter(next.statusFilter);
      setLogSearch(next.logSearch);
      setDebouncedLogSearch(next.logSearch.trim());
      setEventFilter(next.eventFilter);
      setLogSuccessFilter(next.logSuccessFilter);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialRoute]);

  const syncUrl = useCallback(
    (
      nextSection: AdminSection,
      overrides: {
        usersPage?: number;
        logsPage?: number;
        lockedPage?: number;
        riskPage?: number;
        userSearch?: string;
        roleFilter?: 'all' | 'user' | 'admin';
        statusFilter?: 'all' | 'active' | 'disabled';
        logSearch?: string;
        eventFilter?: string;
        logSuccessFilter?: 'all' | 'ok' | 'fail';
      } = {},
      mode: 'push' | 'replace' = 'push',
    ) => {
      const nextUrl = buildAdminUrl(nextSection, {
        usersPage: overrides.usersPage ?? usersPage,
        logsPage: overrides.logsPage ?? logsPage,
        lockedPage: overrides.lockedPage ?? lockedPage,
        riskPage: overrides.riskPage ?? riskPage,
        userSearch: overrides.userSearch ?? debouncedUserSearch,
        roleFilter: overrides.roleFilter ?? roleFilter,
        statusFilter: overrides.statusFilter ?? statusFilter,
        logSearch: overrides.logSearch ?? debouncedLogSearch,
        eventFilter: overrides.eventFilter ?? eventFilter,
        logSuccessFilter: overrides.logSuccessFilter ?? logSuccessFilter,
      });
      const current = `${window.location.pathname}${window.location.search}`;
      if (current !== nextUrl) {
        if (mode === 'push') {
          window.history.pushState(null, '', nextUrl);
        } else {
          window.history.replaceState(null, '', nextUrl);
        }
      }
    },
    [
      debouncedLogSearch,
      debouncedUserSearch,
      eventFilter,
      lockedPage,
      logSuccessFilter,
      logsPage,
      riskPage,
      roleFilter,
      statusFilter,
      usersPage,
    ],
  );

  useEffect(() => {
    const trimmed = userSearch.trim();
    if (trimmed === debouncedUserSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedUserSearch(trimmed);
      setUsersPage(1);
      if (section === 'users') {
        syncUrl('users', { userSearch: trimmed, usersPage: 1 }, 'replace');
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [debouncedUserSearch, section, syncUrl, userSearch]);

  useEffect(() => {
    const trimmed = logSearch.trim();
    if (trimmed === debouncedLogSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedLogSearch(trimmed);
      setLogsPage(1);
      if (section === 'logs') {
        syncUrl('logs', { logSearch: trimmed, logsPage: 1 }, 'replace');
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [debouncedLogSearch, logSearch, section, syncUrl]);

  const loadOverview = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const stats = await authService.adminGetOverview(token);
      setOverview(stats);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải thống kê tổng quan.';
      showToast(msg, 'error', 4000);
    }
  }, [isAdmin, showToast, token]);

  const loadUsersPage = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await authService.adminListUsers(
        {
          page: usersPage,
          page_size: PAGE_SIZE,
          search: debouncedUserSearch || undefined,
          role: roleFilter === 'all' ? undefined : roleFilter,
          is_active:
            statusFilter === 'all' ? undefined : statusFilter === 'active',
        },
        token,
      );
      setUsersData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải danh sách người dùng.';
      showToast(msg, 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [debouncedUserSearch, isAdmin, roleFilter, showToast, statusFilter, token, usersPage]);

  const loadLogsPage = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await authService.adminListAuditLogs(
        {
          page: logsPage,
          page_size: PAGE_SIZE,
          search: debouncedLogSearch || undefined,
          event_type: eventFilter || undefined,
          success:
            logSuccessFilter === 'all' ? undefined : logSuccessFilter === 'ok',
        },
        token,
      );
      setLogsData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải nhật ký bảo mật.';
      showToast(msg, 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [debouncedLogSearch, eventFilter, isAdmin, logSuccessFilter, logsPage, showToast, token]);

  const loadSecurityPages = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [lockedRes, riskRes] = await Promise.all([
        authService.adminListUsers(
          { page: lockedPage, page_size: PAGE_SIZE, locked_only: true },
          token,
        ),
        authService.adminListAuditLogs(
          { page: riskPage, page_size: PAGE_SIZE, risk_only: true },
          token,
        ),
      ]);
      setLockedUsersData(lockedRes);
      setRiskLogsData(riskRes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải cảnh báo bảo mật.';
      showToast(msg, 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, lockedPage, riskPage, showToast, token]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (section === 'users') {
      void loadUsersPage();
    } else if (section === 'logs') {
      void loadLogsPage();
    } else if (section === 'security') {
      void loadSecurityPages();
    }
  }, [loadLogsPage, loadSecurityPages, loadUsersPage, section]);

  const refreshActiveSection = useCallback(async () => {
    setLoading(true);
    try {
      const tasks: Array<Promise<unknown>> = [loadOverview()];
      if (section === 'users') tasks.push(loadUsersPage());
      if (section === 'logs') tasks.push(loadLogsPage());
      if (section === 'security') tasks.push(loadSecurityPages());
      await Promise.all(tasks);
    } finally {
      setLoading(false);
    }
  }, [loadLogsPage, loadOverview, loadSecurityPages, loadUsersPage, section]);

  const usersById = useMemo(() => {
    const map = new Map<string, AdminUser>();
    usersData.items.forEach((u) => map.set(u.id, u));
    lockedUsersData.items.forEach((u) => map.set(u.id, u));
    return map;
  }, [lockedUsersData.items, usersData.items]);

  const resolveLogEmail = useCallback(
    (log: AuditLogItem): string => {
      if (log.email) return log.email;
      if (log.user_id) {
        const owner = usersById.get(log.user_id);
        if (owner) return owner.email;
      }
      return 'Khách vãng lai';
    },
    [usersById],
  );

  const nowMs = Date.now();
  const uniqueEvents = overview?.event_types ?? [];

  if (!isAdmin) {
    return (
      <div className="adm-shell" style={{ alignItems: 'center', justifyContent: 'center', padding: '2rem' }}>
        <div className="adm-panel" style={{ textAlign: 'center', maxWidth: 460, width: '100%' }}>
          <ShieldAlert className="vfit-svg-visible" size={38} color="#e11d48" />
          <h1 className="adm-topbar-title" style={{ marginTop: '0.75rem' }}>
            Không có quyền truy cập (403)
          </h1>
          <p className="adm-panel-sub" style={{ marginBottom: '1.25rem' }}>
            Khu vực Quản trị chỉ dành riêng cho tài khoản Quản trị viên (Admin).
          </p>
          <button type="button" className="vfit-btn-primary" onClick={onNavigateHome}>
            QUAY LẠI TRANG CHỦ
          </button>
        </div>
      </div>
    );
  }

  const handleToggleActive = async (target: AdminUser) => {
    setBusyUserId(target.id);
    try {
      const updated = await authService.adminUpdateUserStatus(target.id, !target.isActive, token);
      showToast(
        updated.isActive ? `Đã kích hoạt lại ${updated.email}.` : `Đã vô hiệu hóa ${updated.email}.`,
        'success',
        4000,
      );
      await refreshActiveSection();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại.';
      showToast(msg, 'error', 4000);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUnlock = async (target: AdminUser) => {
    setBusyUserId(target.id);
    try {
      const updated = await authService.adminUnlockUser(target.id, token);
      showToast(`Đã mở khóa tạm thời cho ${updated.email}.`, 'success', 4000);
      await refreshActiveSection();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Mở khóa thất bại.';
      showToast(msg, 'error', 4000);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleAdminLogout = async () => {
    await logout();
    if (onLogoutRedirect) {
      onLogoutRedirect();
    } else {
      onNavigateHome();
    }
  };

  const selectSection = (next: AdminSection) => {
    setSection(next);
    setSidebarOpen(false);
    syncUrl(next, {}, 'push');
  };

  const handleUsersPageChange = (nextPage: number) => {
    setUsersPage(nextPage);
    syncUrl('users', { usersPage: nextPage }, 'push');
  };

  const handleLogsPageChange = (nextPage: number) => {
    setLogsPage(nextPage);
    syncUrl('logs', { logsPage: nextPage }, 'push');
  };

  const handleLockedPageChange = (nextPage: number) => {
    setLockedPage(nextPage);
    syncUrl('security', { lockedPage: nextPage }, 'push');
  };

  const handleRiskPageChange = (nextPage: number) => {
    setRiskPage(nextPage);
    syncUrl('security', { riskPage: nextPage }, 'push');
  };

  const totalUsers = overview?.total_users ?? 0;
  const activeCount = overview?.active_users ?? 0;
  const lockedCount = overview?.locked_users ?? 0;
  const googleCount = overview?.google_users ?? 0;
  const localCount = overview?.local_users ?? 0;
  const verifiedCount = overview?.verified_users ?? 0;
  const adminRoleCount = overview?.admin_users ?? 0;
  const totalLogsCount = overview?.total_audit_logs ?? 0;
  const riskLogsCount = overview?.risk_audit_logs ?? 0;
  const recentLogs = overview?.recent_logs ?? [];
  const pct = (part: number) => (totalUsers > 0 ? Math.round((part / totalUsers) * 100) : 0);

  return (
    <div className="adm-shell">
      {sidebarOpen ? (
        <div
          className="adm-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}
      {/* Sidebar */}
      <aside className={`adm-sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Menu quản trị">
        <div>
          <div className="adm-brand">
            <div className="adm-brand-mark">V</div>
            <div>
              <div className="adm-brand-title">AI TRY-ON</div>
              <div className="adm-brand-sub">Admin Console</div>
            </div>
          </div>

          <nav className="adm-nav-group">
            <div className="adm-nav-label">Quản trị</div>

            <button type="button" className={`adm-nav-item ${section === 'payments' ? 'active' : ''}`} onClick={() => selectSection('payments')}>
              <span className="adm-nav-left"><Database className="vfit-svg-visible" size={17} /><span>Đơn hàng & thanh toán</span></span>
            </button>

            <button
              type="button"
              className={`adm-nav-item ${section === 'overview' ? 'active' : ''}`}
              onClick={() => selectSection('overview')}
              data-testid="admin-nav-overview"
            >
              <span className="adm-nav-left">
                <LayoutDashboard className="vfit-svg-visible" size={17} />
                <span>Tổng quan</span>
              </span>
            </button>

            <button
              type="button"
              className={`adm-nav-item ${section === 'users' ? 'active' : ''}`}
              onClick={() => selectSection('users')}
              data-testid="admin-nav-users"
            >
              <span className="adm-nav-left">
                <Users className="vfit-svg-visible" size={17} />
                <span>Người dùng</span>
              </span>
              <span className="adm-nav-count">{totalUsers}</span>
            </button>

            <button
              type="button"
              className={`adm-nav-item ${section === 'logs' ? 'active' : ''}`}
              onClick={() => selectSection('logs')}
              data-testid="admin-nav-logs"
            >
              <span className="adm-nav-left">
                <Activity className="vfit-svg-visible" size={17} />
                <span>Nhật ký bảo mật</span>
              </span>
              <span className="adm-nav-count">{totalLogsCount}</span>
            </button>

            <button
              type="button"
              className={`adm-nav-item ${section === 'security' ? 'active' : ''}`}
              onClick={() => selectSection('security')}
              data-testid="admin-nav-security"
            >
              <span className="adm-nav-left">
                <AlertTriangle className="vfit-svg-visible" size={17} />
                <span>Cảnh báo & Khóa</span>
              </span>
              <span className={`adm-nav-count${lockedCount > 0 ? ' alert' : ''}`}>
                {lockedCount}
              </span>
            </button>
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="adm-sidebar-footer">
          <div className="adm-profile-chip">
            <Avatar src={user.avatarUrl} name={user.name} size={36} />
            <div style={{ minWidth: 0 }}>
              <div className="adm-profile-name">{user.name}</div>
              <div className="adm-profile-email">{user.email}</div>
            </div>
          </div>

          <div className="adm-footer-actions">
            <button
              type="button"
              className="adm-footer-btn"
              onClick={onNavigateHome}
              title="Mở giao diện người dùng"
            >
              <ExternalLink className="vfit-svg-visible" size={14} />
              <span>Trang User</span>
            </button>
            <button
              type="button"
              className="adm-footer-btn logout"
              onClick={() => void handleAdminLogout()}
              data-testid="admin-logout-btn"
            >
              <LogOut className="vfit-svg-visible" size={14} />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="adm-main">
        <header className="adm-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button
              type="button"
              className="adm-icon-btn adm-mobile-menu-btn"
              onClick={() => setSidebarOpen((o) => !o)}
              aria-label="Mở menu quản trị"
            >
              <Menu className="vfit-svg-visible" size={17} />
            </button>
            <div>
              <h1 className="adm-topbar-title">{SECTION_META[section].title}</h1>
              <div className="adm-topbar-sub">{SECTION_META[section].subtitle}</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            {overview && (
              <span
                className={`adm-cache-pill${overview.cache_backend === 'redis' ? ' redis' : ''}`}
                title={
                  overview.cache_backend === 'redis'
                    ? 'Đang dùng Redis Cache để tối ưu tốc độ truy vấn'
                    : 'Redis chưa bật — đang dùng bộ nhớ đệm dự phòng (In-Memory TTL)'
                }
              >
                <Database className="vfit-svg-visible" size={13} />
                <span>{overview.cache_backend === 'redis' ? 'Redis Cache' : 'Memory Cache'}</span>
              </span>
            )}
            <button
              type="button"
              className="adm-icon-btn"
              onClick={() => void refreshActiveSection()}
              disabled={loading}
              title="Làm mới dữ liệu"
              aria-label="Làm mới dữ liệu"
            >
              <RefreshCw className="vfit-svg-visible" size={16} />
            </button>
          </div>
        </header>

        <main className="adm-content">
          {/* KPI Strip */}
          <div className="adm-kpi-grid">
            <div className="adm-kpi-card">
              <div>
                <div className="adm-kpi-label">Tổng tài khoản</div>
                <div className="adm-kpi-value">{totalUsers}</div>
              </div>
              <div className="adm-kpi-icon slate">
                <Users className="vfit-svg-visible" size={18} />
              </div>
            </div>

            <div className="adm-kpi-card">
              <div>
                <div className="adm-kpi-label">Đang hoạt động</div>
                <div className="adm-kpi-value">{activeCount}</div>
              </div>
              <div className="adm-kpi-icon emerald">
                <CheckCircle2 className="vfit-svg-visible" size={18} />
              </div>
            </div>

            <div className="adm-kpi-card">
              <div>
                <div className="adm-kpi-label">Đang bị khóa (423)</div>
                <div className="adm-kpi-value">{lockedCount}</div>
              </div>
              <div className="adm-kpi-icon rose">
                <Lock className="vfit-svg-visible" size={18} />
              </div>
            </div>

            <div className="adm-kpi-card">
              <div>
                <div className="adm-kpi-label">Cảnh báo / Thất bại</div>
                <div className="adm-kpi-value">{riskLogsCount}</div>
              </div>
              <div className="adm-kpi-icon amber">
                <AlertTriangle className="vfit-svg-visible" size={18} />
              </div>
            </div>
          </div>

          {section === 'payments' && <AdminPayments />}
          {/* SECTION 1: OVERVIEW */}
          {section === 'overview' && (
            <div className="adm-overview-grid">
              <div className="adm-panel">
                <div className="adm-panel-head">
                  <div>
                    <h2 className="adm-panel-title">Phân bố tài khoản</h2>
                    <p className="adm-panel-sub">Tỷ lệ xác thực, phương thức đăng nhập và vai trò</p>
                  </div>
                </div>

                <div className="adm-bar-row">
                  <div className="adm-bar-head">
                    <span>Email / Mật khẩu (Local)</span>
                    <span>{localCount} ({pct(localCount)}%)</span>
                  </div>
                  <div className="adm-bar-track">
                    <div className="adm-bar-fill" style={{ width: `${pct(localCount)}%`, backgroundColor: '#0f172a' }} />
                  </div>
                </div>

                <div className="adm-bar-row">
                  <div className="adm-bar-head">
                    <span>Google OAuth</span>
                    <span>{googleCount} ({pct(googleCount)}%)</span>
                  </div>
                  <div className="adm-bar-track">
                    <div className="adm-bar-fill" style={{ width: `${pct(googleCount)}%`, backgroundColor: '#2563eb' }} />
                  </div>
                </div>

                <div className="adm-bar-row">
                  <div className="adm-bar-head">
                    <span>Đã xác thực Email / OTP</span>
                    <span>{verifiedCount} ({pct(verifiedCount)}%)</span>
                  </div>
                  <div className="adm-bar-track">
                    <div className="adm-bar-fill" style={{ width: `${pct(verifiedCount)}%`, backgroundColor: '#10b981' }} />
                  </div>
                </div>

                <div className="adm-bar-row" style={{ marginBottom: 0 }}>
                  <div className="adm-bar-head">
                    <span>Quản trị viên (Admin)</span>
                    <span>{adminRoleCount} ({pct(adminRoleCount)}%)</span>
                  </div>
                  <div className="adm-bar-track">
                    <div className="adm-bar-fill" style={{ width: `${pct(adminRoleCount)}%`, backgroundColor: '#6366f1' }} />
                  </div>
                </div>
              </div>

              <div className="adm-panel">
                <div className="adm-panel-head">
                  <div>
                    <h2 className="adm-panel-title">Hoạt động gần nhất</h2>
                    <p className="adm-panel-sub">6 sự kiện xác thực mới nhất</p>
                  </div>
                  <button
                    type="button"
                    className="adm-link-btn"
                    onClick={() => selectSection('logs')}
                  >
                    <span>Xem tất cả</span>
                    <ArrowRight className="vfit-svg-visible" size={14} />
                  </button>
                </div>

                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Hoạt động</th>
                        <th>Tài khoản</th>
                        <th>Kết quả</th>
                        <th>Thời gian</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentLogs.map((log) => (
                        <tr key={log.id}>
                          <td>
                            <span className="adm-tag neutral">{formatEventLabel(log.event_type)}</span>
                          </td>
                          <td>{resolveLogEmail(log)}</td>
                          <td>
                            <span className={`adm-tag ${log.success ? 'ok' : 'fail'}`}>
                              {log.success ? 'Thành công' : 'Thất bại'}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                            {new Date(log.created_at).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2: USERS */}
          {section === 'users' && (
            <div className="adm-panel">
              <div className="adm-toolbar">
                <div className="adm-search-wrap">
                  <span className="adm-search-icon">
                    <Search className="vfit-svg-visible" size={15} />
                  </span>
                  <input
                    type="text"
                    className="adm-input"
                    placeholder="Tìm theo email hoặc họ tên..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                  <select
                    className="adm-select"
                    value={roleFilter}
                    onChange={(e) => {
                      const nextRole = e.target.value as 'all' | 'user' | 'admin';
                      setRoleFilter(nextRole);
                      setUsersPage(1);
                      syncUrl('users', { roleFilter: nextRole, usersPage: 1 }, 'replace');
                    }}
                  >
                    <option value="all">Tất cả vai trò</option>
                    <option value="user">Thành viên</option>
                    <option value="admin">Quản trị viên</option>
                  </select>
                  <select
                    className="adm-select"
                    value={statusFilter}
                    onChange={(e) => {
                      const nextStatus = e.target.value as 'all' | 'active' | 'disabled';
                      setStatusFilter(nextStatus);
                      setUsersPage(1);
                      syncUrl('users', { statusFilter: nextStatus, usersPage: 1 }, 'replace');
                    }}
                  >
                    <option value="all">Tất cả trạng thái</option>
                    <option value="active">Đang hoạt động</option>
                    <option value="disabled">Đã vô hiệu hóa</option>
                  </select>
                </div>
              </div>

              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Người dùng</th>
                      <th>Vai trò</th>
                      <th>Đăng nhập qua</th>
                      <th>Xác thực</th>
                      <th>Trạng thái</th>
                      <th>Nhập sai MK</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersData.items.map((u) => {
                      const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > nowMs);
                      const isSelf = u.id === user?.id;
                      return (
                        <tr key={u.id}>
                          <td>
                            <div className="adm-user-cell">
                              <Avatar src={u.avatarUrl} name={u.name} size={36} />
                              <div>
                                <div className="adm-user-name">{u.name}</div>
                                <div className="adm-user-email">{u.email}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className={`adm-tag ${u.role === 'admin' ? 'admin' : 'neutral'}`}>
                              {formatRoleLabel(u.role)}
                            </span>
                          </td>
                          <td>
                            <span className="adm-tag neutral">{formatProviderLabel(u.provider)}</span>
                          </td>
                          <td>
                            <span className="adm-status">
                              <span className={`adm-dot ${u.isVerified ? 'green' : 'amber'}`} />
                              <span>{u.isVerified ? 'Đã xác thực' : 'Chờ OTP'}</span>
                            </span>
                          </td>
                          <td>
                            <span className="adm-status">
                              <span className={`adm-dot ${u.isActive ? 'green' : 'red'}`} />
                              <span>{u.isActive ? 'Hoạt động' : 'Vô hiệu hóa'}</span>
                            </span>
                          </td>
                          <td style={{ fontVariantNumeric: 'tabular-nums', color: '#64748b' }}>
                            {isLocked ? (
                              <span className="adm-tag warn">Đang tạm khóa</span>
                            ) : (
                              <span>{u.failedLoginAttempts}/4 lần</span>
                            )}
                          </td>
                          <td>
                            <div className="adm-actions">
                              {isLocked && (
                                <button
                                  type="button"
                                  className="adm-icon-btn warn"
                                  disabled={busyUserId === u.id}
                                  onClick={() => void handleUnlock(u)}
                                  title="Mở khóa tài khoản (423)"
                                  aria-label={`Mở khóa ${u.email}`}
                                >
                                  <LockOpen className="vfit-svg-visible" size={16} />
                                </button>
                              )}
                              <button
                                type="button"
                                className={`adm-icon-btn ${u.isActive ? 'danger' : 'success'}`}
                                disabled={busyUserId === u.id || isSelf}
                                title={
                                  isSelf
                                    ? 'Không thể tự vô hiệu hóa chính mình'
                                    : u.isActive
                                      ? 'Vô hiệu hóa tài khoản'
                                      : 'Kích hoạt lại tài khoản'
                                }
                                aria-label={u.isActive ? `Khóa ${u.email}` : `Kích hoạt ${u.email}`}
                                onClick={() => void handleToggleActive(u)}
                              >
                                {u.isActive ? (
                                  <UserX className="vfit-svg-visible" size={16} />
                                ) : (
                                  <UserCheck className="vfit-svg-visible" size={16} />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={usersData.page}
                pageSize={usersData.page_size}
                total={usersData.total}
                totalPages={usersData.total_pages}
                disabled={loading}
                onPageChange={handleUsersPageChange}
                testIdPrefix="admin-users"
              />
            </div>
          )}

          {/* SECTION 3: AUDIT LOGS */}
          {section === 'logs' && (
            <div className="adm-panel">
              <div className="adm-toolbar">
                <div className="adm-search-wrap">
                  <span className="adm-search-icon">
                    <Search className="vfit-svg-visible" size={15} />
                  </span>
                  <input
                    type="text"
                    className="adm-input"
                    placeholder="Tìm theo email hoặc tên hoạt động..."
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                  <select
                    className="adm-select"
                    value={eventFilter}
                    onChange={(e) => {
                      const nextEvent = e.target.value;
                      setEventFilter(nextEvent);
                      setLogsPage(1);
                      syncUrl('logs', { eventFilter: nextEvent, logsPage: 1 }, 'replace');
                    }}
                  >
                    <option value="">Tất cả loại hoạt động</option>
                    {uniqueEvents.map((ev) => (
                      <option key={ev} value={ev}>{formatEventLabel(ev)}</option>
                    ))}
                  </select>
                  <select
                    className="adm-select"
                    value={logSuccessFilter}
                    onChange={(e) => {
                      const nextResult = e.target.value as 'all' | 'ok' | 'fail';
                      setLogSuccessFilter(nextResult);
                      setLogsPage(1);
                      syncUrl('logs', { logSuccessFilter: nextResult, logsPage: 1 }, 'replace');
                    }}
                  >
                    <option value="all">Mọi kết quả</option>
                    <option value="ok">Thành công</option>
                    <option value="fail">Thất bại</option>
                  </select>
                </div>
              </div>

              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Hoạt động</th>
                      <th>Tài khoản</th>
                      <th>Kết quả</th>
                      <th>Nguồn truy cập</th>
                      <th>Diễn giải</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logsData.items.map((log) => (
                      <tr key={log.id}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: '0.78rem', color: '#64748b' }}>
                          {new Date(log.created_at).toLocaleString('vi-VN')}
                        </td>
                        <td>
                          <span className="adm-tag neutral">{formatEventLabel(log.event_type)}</span>
                        </td>
                        <td>{resolveLogEmail(log)}</td>
                        <td>
                          <span className={`adm-tag ${log.success ? 'ok' : 'fail'}`}>
                            {log.success ? 'Thành công' : 'Thất bại'}
                          </span>
                        </td>
                        <td style={{ fontSize: '0.79rem', color: '#64748b' }}>
                          {formatIpLabel(log.ip_address)}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: '#475569' }}>
                          {formatAuditDetail(log.event_type, log.detail, usersById)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={logsData.page}
                pageSize={logsData.page_size}
                total={logsData.total}
                totalPages={logsData.total_pages}
                disabled={loading}
                onPageChange={handleLogsPageChange}
                testIdPrefix="admin-logs"
              />
            </div>
          )}

          {/* SECTION 4: SECURITY ALERTS */}
          {section === 'security' && (
            <>
              <div className="adm-panel">
                <div className="adm-panel-head">
                  <div>
                    <h2 className="adm-panel-title">Tài khoản đang bị khóa tạm thời (423)</h2>
                    <p className="adm-panel-sub">
                      Các tài khoản nhập sai mật khẩu quá 4 lần và đang trong thời gian khóa
                    </p>
                  </div>
                </div>

                {lockedUsersData.total === 0 ? (
                  <div className="adm-empty-box">
                    Hiện không có tài khoản nào đang bị khóa tạm thời.
                  </div>
                ) : (
                  <>
                    <div className="adm-table-wrap">
                      <table className="adm-table">
                        <thead>
                          <tr>
                            <th>Tài khoản</th>
                            <th>Khóa đến</th>
                            <th>Số lần sai</th>
                            <th>Mở khóa</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lockedUsersData.items.map((u) => (
                            <tr key={u.id}>
                              <td>
                                <div className="adm-user-name">{u.name}</div>
                                <div className="adm-user-email">{u.email}</div>
                              </td>
                              <td style={{ fontSize: '0.8rem', color: '#b45309', fontWeight: 600 }}>
                                {u.lockedUntil ? new Date(u.lockedUntil).toLocaleString('vi-VN') : '—'}
                              </td>
                              <td>{u.failedLoginAttempts} lần</td>
                              <td>
                                <div className="adm-actions">
                                  <button
                                    type="button"
                                    className="adm-icon-btn warn"
                                    disabled={busyUserId === u.id}
                                    onClick={() => void handleUnlock(u)}
                                    title="Mở khóa ngay"
                                    aria-label={`Mở khóa ${u.email}`}
                                  >
                                    <LockOpen className="vfit-svg-visible" size={16} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <PaginationBar
                      page={lockedUsersData.page}
                      pageSize={lockedUsersData.page_size}
                      total={lockedUsersData.total}
                      totalPages={lockedUsersData.total_pages}
                      disabled={loading}
                      onPageChange={handleLockedPageChange}
                      testIdPrefix="admin-locked"
                    />
                  </>
                )}
              </div>

              <div className="adm-panel">
                <div className="adm-panel-head">
                  <div>
                    <h2 className="adm-panel-title">Sự kiện cảnh báo & Thất bại</h2>
                    <p className="adm-panel-sub">
                      Ghi nhận đăng nhập sai, nhập sai OTP, khóa tài khoản hoặc phát hiện tái sử dụng phiên đăng nhập
                    </p>
                  </div>
                </div>

                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Cảnh báo</th>
                        <th>Tài khoản</th>
                        <th>Nguồn truy cập</th>
                        <th>Diễn giải</th>
                      </tr>
                    </thead>
                    <tbody>
                      {riskLogsData.items.map((log) => (
                        <tr key={log.id}>
                          <td style={{ whiteSpace: 'nowrap', fontSize: '0.78rem', color: '#64748b' }}>
                            {new Date(log.created_at).toLocaleString('vi-VN')}
                          </td>
                          <td>
                            <span className="adm-tag fail">{formatEventLabel(log.event_type)}</span>
                          </td>
                          <td>{resolveLogEmail(log)}</td>
                          <td style={{ fontSize: '0.79rem', color: '#64748b' }}>
                            {formatIpLabel(log.ip_address)}
                          </td>
                          <td style={{ fontSize: '0.8rem', color: '#475569' }}>
                            {formatAuditDetail(log.event_type, log.detail, usersById)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  page={riskLogsData.page}
                  pageSize={riskLogsData.page_size}
                  total={riskLogsData.total}
                  totalPages={riskLogsData.total_pages}
                  disabled={loading}
                  onPageChange={handleRiskPageChange}
                  testIdPrefix="admin-risk"
                />
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
};
