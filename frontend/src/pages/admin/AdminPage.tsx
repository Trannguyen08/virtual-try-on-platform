import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  Heart,
  LayoutDashboard,
  Lock,
  LockOpen,
  LogOut,
  MapPin,
  Menu,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Star,
  Ticket,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  adminApi,
  AdminAnalyticsResponse,
  AdminUserSummary,
  AnalyticsPeriod,
  downloadCsv,
} from '../../api/adminApi';
import { AdminReviews } from './AdminReviews';
import { AdminVouchers } from './AdminVouchers';
import { AdminReturns } from './AdminReturns';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { OrderStatus } from '../../api/ordersApi';
import { API_BASE_URL } from '../../api/config';
import { privateFetch } from '../../api/privateClient';
import { authService } from '../../api/authService';
import { formatMoney, parseMoney } from '../../api/money';
import {
  AdminOverviewStats,
  AdminUser,
  AuditLogItem,
  PaginatedResponse,
} from '../../api/authTypes';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';
import { AdminInventory } from './AdminInventory';
import { AdminJobs } from './AdminJobs';
import { AdminPayments } from './AdminPayments';
import { AdminProducts } from './AdminProducts';
import { Avatar } from '../../components/ui/Avatar';
import { AdminSection, canAccessAdminSection } from './adminPermissions';

const PAGE_SIZE = 10;

const ADMIN_SECTION_PATHS: Record<AdminSection, string> = {
  overview: '/admin/overview',
  products: '/admin/products',
  inventory: '/admin/inventory',
  payments: '/admin/payments',
  vouchers: '/admin/vouchers',
  returns: '/admin/returns',
  jobs: '/admin/jobs',
  reviews: '/admin/reviews',
  users: '/admin/users',
  logs: '/admin/logs',
  security: '/admin/security',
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
  if (path === '/admin/products') section = 'products';
  else if (path === '/admin/inventory') section = 'inventory';
  else if (path === '/admin/jobs') section = 'jobs';
  else if (path === '/admin/reviews') section = 'reviews';
  else if (path === '/admin/vouchers') section = 'vouchers';
  else if (path === '/admin/returns') section = 'returns';
  else if (path === '/admin/users') section = 'users';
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
  overview: {
    title: 'Tổng quan Kinh doanh',
    subtitle: 'Doanh thu, lượt mua hàng, danh mục, đơn chờ duyệt và bảng xếp hạng sản phẩm',
  },
  products: {
    title: 'Quản lý Sản phẩm',
    subtitle: 'Thêm/sửa sản phẩm thương mại, bảng Size Chart theo cm và liên kết Asset 3D',
  },
  inventory: {
    title: 'Kho & Biến thể (SKU)',
    subtitle: 'Quản lý biến thể size/màu, nhập-xuất kho và theo dõi cảnh báo sắp hết hàng',
  },
  payments: {
    title: 'Đơn hàng & Thanh toán',
    subtitle: 'Theo dõi vòng đời đơn hàng, xác nhận thu COD, hoàn tiền và đối soát',
  },
  vouchers: {
    title: 'Mã giảm giá (Voucher)',
    subtitle: 'Tạo và quản lý chương trình khuyến mãi, giới hạn lượt dùng và thời gian hiệu lực',
  },
  returns: {
    title: 'Quản lý Đổi trả',
    subtitle: 'Duyệt yêu cầu trả hàng từ khách, nhận hàng hoàn về kho và khởi tạo hoàn tiền',
  },
  jobs: {
    title: 'Giám sát Hàng đợi 3D / AI',
    subtitle: 'Theo dõi job tạo Body 3D, thử đồ từ ảnh và xử lý Fit theo thời gian thực',
  },
  reviews: {
    title: 'Quản lý Đánh giá',
    subtitle: 'Kiểm duyệt, ẩn hoặc xóa đánh giá sản phẩm từ khách hàng',
  },
  users: {
    title: 'Quản lý Người dùng',
    subtitle: 'Tìm kiếm, xem hồ sơ chi tiết, phân quyền và khóa / mở khóa tài khoản',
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
  admin_user_role_changed: 'Admin thay đổi phân quyền',
  admin_user_created: 'Admin tạo tài khoản mới',
  admin_product_created: 'Admin tạo sản phẩm mới',
  admin_product_updated: 'Admin cập nhật sản phẩm',
  admin_product_status_changed: 'Admin đổi trạng thái sản phẩm',
  admin_product_image_uploaded: 'Admin tải ảnh sản phẩm',
  admin_job_retried: 'Admin thử lại job 3D',
  admin_job_cancelled: 'Admin hủy job 3D',
  'commerce.variant.created': 'Admin tạo biến thể SKU',
  'commerce.variant.updated': 'Admin cập nhật biến thể SKU',
  'commerce.inventory.bulk_adjusted': 'Admin nhập/xuất kho hàng loạt',
};

function formatEventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ');
}

function formatRoleLabel(role: 'user' | 'admin'): string {
  return role === 'admin' ? 'Quản trị viên' : 'Thành viên';
}

const PERIOD_OPTIONS: { key: AnalyticsPeriod; label: string; title: string }[] = [
  { key: 'day', label: 'Ngày', title: '14 ngày gần nhất' },
  { key: 'week', label: 'Tuần', title: '8 tuần gần nhất' },
  { key: 'month', label: 'Tháng', title: '12 tháng gần nhất' },
  { key: 'year', label: 'Năm', title: '5 năm gần nhất' },
];

const CATEGORY_LABELS: Record<string, string> = {
  tshirt: 'Áo thun',
  t_shirt: 'Áo thun',
  't-shirt': 'Áo thun',
  shirt: 'Áo sơ mi',
  polo: 'Áo polo',
  hoodie: 'Áo hoodie',
  jacket: 'Áo khoác',
  coat: 'Áo choàng',
  sweater: 'Áo len',
  pants: 'Quần dài',
  jeans: 'Quần jeans',
  shorts: 'Quần short',
  skirt: 'Chân váy',
  dress: 'Váy đầm',
  top: 'Áo kiểu',
  bottom: 'Quần / Váy',
  outerwear: 'Áo khoác ngoài',
  accessories: 'Phụ kiện',
};

function formatCategoryLabel(category: string): string {
  const key = (category || '').trim().toLowerCase();
  return CATEGORY_LABELS[key] || category || 'Khác';
}

function formatCompactMoney(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0';
  if (amount >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}tỷ`;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`;
  if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`;
  return `${Math.round(amount)}`;
}

const ORDER_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Chờ duyệt', tone: 'warn' },
  confirmed: { label: 'Đã xác nhận', tone: 'admin' },
  processing: { label: 'Đang xử lý', tone: 'admin' },
  shipping: { label: 'Đang giao', tone: 'admin' },
  shipped: { label: 'Đang giao', tone: 'admin' },
  delivered: { label: 'Đã giao', tone: 'ok' },
  completed: { label: 'Hoàn tất', tone: 'ok' },
  cancelled: { label: 'Đã hủy', tone: 'fail' },
  refunded: { label: 'Đã hoàn tiền', tone: 'neutral' },
};

const PAYMENT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  paid: { label: 'Đã thanh toán', tone: 'ok' },
  pending: { label: 'Chờ thanh toán', tone: 'warn' },
  unpaid: { label: 'Chưa thanh toán', tone: 'warn' },
  failed: { label: 'Thất bại', tone: 'fail' },
  refunded: { label: 'Đã hoàn tiền', tone: 'neutral' },
};

const BODY_PROFILE_LABELS: Record<string, string> = {
  height_cm: 'Chiều cao (cm)',
  weight_kg: 'Cân nặng (kg)',
  chest_cm: 'Vòng ngực (cm)',
  waist_cm: 'Vòng eo (cm)',
  hip_cm: 'Vòng hông (cm)',
  shoulder_cm: 'Rộng vai (cm)',
  gender: 'Giới tính',
};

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
  const [inventoryPresetLowStock, setInventoryPresetLowStock] = useState(false);
  const [ordersPresetStatus, setOrdersPresetStatus] = useState<OrderStatus | ''>('');

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [analyticsPeriod, setAnalyticsPeriod] = useState<AnalyticsPeriod>('day');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('revenue');
  const [userSummary, setUserSummary] = useState<AdminUserSummary | null>(null);
  const [roleToggleTarget, setRoleToggleTarget] = useState<AdminUser | null>(null);
  const [loadingUserSummary, setLoadingUserSummary] = useState(false);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'user' | 'admin'>('user');
  const [newUserVerified, setNewUserVerified] = useState(true);
  const [creatingUser, setCreatingUser] = useState(false);
  const [createUserError, setCreateUserError] = useState('');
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
  const [permissions, setPermissions] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    setPermissions(null);
    if (isAdmin) {
      privateFetch(`${API_BASE_URL}/api/auth/permissions`)
        .then(async (response) => {
          if (!response.ok) throw new Error('Permission lookup failed');
          const payload = await response.json();
          if (!Array.isArray(payload?.data?.permissions)) throw new Error('Invalid permission response');
          if (active) setPermissions(payload.data.permissions);
        })
        .catch(() => { if (active) setPermissions([]); });
    }
    return () => { active = false; };
  }, [isAdmin, user?.id, token]);
  const canAccess = (item: AdminSection) => canAccessAdminSection(item, permissions);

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
      const [stats, biz] = await Promise.all([
        authService.adminGetOverview(token),
        adminApi.getAnalytics(14, analyticsPeriod).catch(() => null),
      ]);
      setOverview(stats);
      if (biz) setAnalytics(biz);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải thống kê tổng quan.';
      showToast(msg, 'error', 4000);
    }
  }, [analyticsPeriod, isAdmin, showToast, token]);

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

  if (isAdmin && permissions === null) {
    return <div className="adm-shell" role="status">Đang kiểm tra quyền truy cập…</div>;
  }

  if (!isAdmin || !canAccess(section)) {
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

  const handleToggleRole = async (target: AdminUser) => {
    const nextRole = target.role === 'admin' ? 'user' : 'admin';
    const label = nextRole === 'admin' ? 'Quản trị viên (Admin)' : 'Thành viên (User)';
    setBusyUserId(target.id);
    try {
      await adminApi.updateUserRole(target.id, nextRole);
      setRoleToggleTarget(null);
      showToast(`Đã chuyển ${target.email} thành ${label}.`, 'success', 4000);
      await refreshActiveSection();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Đổi phân quyền thất bại.', 'error', 4000);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleOpenUserSummary = async (target: { id: string }) => {
    setLoadingUserSummary(true);
    try {
      const summary = await adminApi.getUserSummary(target.id);
      setUserSummary(summary);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Không thể tải hồ sơ người dùng.', 'error', 4000);
    } finally {
      setLoadingUserSummary(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserError('');
    setCreatingUser(true);
    try {
      const created = await adminApi.createUser({
        full_name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        is_verified: newUserVerified,
      });
      showToast(`Đã tạo tài khoản ${created.email} (${created.role}).`, 'success', 4000);
      setCreateUserOpen(false);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('user');
      setNewUserVerified(true);
      await refreshActiveSection();
    } catch (err: unknown) {
      setCreateUserError(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleExportLogsCsv = () => {
    downloadCsv(
      `audit-logs-page-${logsData.page}.csv`,
      ['Thời gian', 'Hoạt động', 'Tài khoản', 'Kết quả', 'IP', 'Diễn giải'],
      logsData.items.map((log) => [
        new Date(log.created_at).toLocaleString('vi-VN'),
        formatEventLabel(log.event_type),
        resolveLogEmail(log),
        log.success ? 'Thành công' : 'Thất bại',
        formatIpLabel(log.ip_address),
        formatAuditDetail(log.event_type, log.detail, usersById),
      ]),
    );
  };

  const handleAdminLogout = async () => {
    await logout();
    if (onLogoutRedirect) {
      onLogoutRedirect();
    } else {
      onNavigateHome();
    }
  };

  const selectSection = (
    next: AdminSection,
    presets?: { lowStock?: boolean; orderStatus?: OrderStatus | '' },
  ) => {
    setInventoryPresetLowStock(Boolean(presets?.lowStock));
    setOrdersPresetStatus(presets?.orderStatus ?? '');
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
  const totalLogsCount = overview?.total_audit_logs ?? 0;
  const riskLogsCount = overview?.risk_audit_logs ?? 0;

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
            <div className="adm-nav-label">Kinh doanh & 3D</div>

            {canAccess('overview') && (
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
            )}

            {canAccess('products') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'products' ? 'active' : ''}`}
              onClick={() => selectSection('products')}
              data-testid="admin-nav-products"
            >
              <span className="adm-nav-left">
                <Package className="vfit-svg-visible" size={17} />
                <span>Sản phẩm</span>
              </span>
              {analytics ? <span className="adm-nav-count">{analytics.catalog.total_products}</span> : null}
            </button>
            )}

            {canAccess('inventory') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'inventory' ? 'active' : ''}`}
              onClick={() => selectSection('inventory')}
              data-testid="admin-nav-inventory"
            >
              <span className="adm-nav-left">
                <Boxes className="vfit-svg-visible" size={17} />
                <span>Kho & Biến thể</span>
              </span>
              {analytics && (analytics.catalog.low_stock_variants + analytics.catalog.out_of_stock_variants) > 0 ? (
                <span className="adm-nav-count alert">
                  {analytics.catalog.low_stock_variants + analytics.catalog.out_of_stock_variants}
                </span>
              ) : null}
            </button>
            )}

            {canAccess('payments') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'payments' ? 'active' : ''}`}
              onClick={() => selectSection('payments')}
              data-testid="admin-nav-payments"
            >
              <span className="adm-nav-left">
                <Database className="vfit-svg-visible" size={17} />
                <span>Đơn hàng & Thanh toán</span>
              </span>
              {analytics ? <span className="adm-nav-count">{analytics.commerce.total_orders}</span> : null}
            </button>
            )}

            {canAccess('jobs') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'jobs' ? 'active' : ''}`}
              onClick={() => selectSection('jobs')}
              data-testid="admin-nav-jobs"
            >
              <span className="adm-nav-left">
                <Cpu className="vfit-svg-visible" size={17} />
                <span>Giám sát 3D / AI</span>
              </span>
            </button>
            )}

            {canAccess('reviews') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'reviews' ? 'active' : ''}`}
              onClick={() => selectSection('reviews')}
              data-testid="admin-nav-reviews"
            >
              <span className="adm-nav-left">
                <Star className="vfit-svg-visible" size={17} />
                <span>Đánh giá</span>
              </span>
            </button>
            )}

            {canAccess('vouchers') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'vouchers' ? 'active' : ''}`}
              onClick={() => selectSection('vouchers')}
              data-testid="admin-nav-vouchers"
            >
              <span className="adm-nav-left">
                <Ticket className="vfit-svg-visible" size={17} />
                <span>Mã giảm giá</span>
              </span>
            </button>
            )}

            {canAccess('returns') && (
            <button
              type="button"
              className={`adm-nav-item ${section === 'returns' ? 'active' : ''}`}
              onClick={() => selectSection('returns')}
              data-testid="admin-nav-returns"
            >
              <span className="adm-nav-left">
                <RotateCcw className="vfit-svg-visible" size={17} />
                <span>Đổi trả hàng</span>
              </span>
              {analytics?.action_center?.pending_returns ? (
                <span className="adm-nav-count alert">{analytics.action_center.pending_returns}</span>
              ) : null}
            </button>
            )}

            <div className="adm-nav-label" style={{ marginTop: '0.85rem' }}>Hệ thống & Bảo mật</div>

            {canAccess('users') && (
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
            )}

            {canAccess('logs') && (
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
            )}

            {canAccess('security') && (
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
            )}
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
          {/* Account & Security KPI Strip — only shown on Security/Users/Logs tabs */}
          {(section === 'users' || section === 'logs' || section === 'security') && (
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
          )}

          {section === 'products' && <AdminProducts canWrite={permissions?.includes('catalog.write')} />}
          {section === 'inventory' && (
            <AdminInventory
              canEditSku={permissions?.includes('catalog.write')}
              canAdjust={permissions?.includes('inventory.write')}
              initialLowStock={inventoryPresetLowStock}
            />
          )}
          {section === 'payments' && (
            <AdminPayments
              canWriteOrders={permissions?.includes('orders.write')}
              canWritePayments={permissions?.includes('payments.write')}
              canReceiveReturns={permissions?.includes('inventory.write')}
              refundPermissions={permissions ?? []}
              initialStatus={ordersPresetStatus}
            />
          )}
          {section === 'jobs' && <AdminJobs canWrite={permissions?.includes('jobs.write')} />}
          {section === 'reviews' && <AdminReviews canWrite={permissions?.includes('catalog.write')} />}
          {section === 'vouchers' && <AdminVouchers canWrite={permissions?.includes('catalog.write')} />}
          {section === 'returns' && <AdminReturns canWrite={permissions?.includes('orders.write')} />}
          {/* SECTION 1: OVERVIEW */}
          {section === 'overview' && (
            <>
              {/* Period Switcher Bar */}
              <div className="adm-period-bar" role="region" aria-label="Chọn kỳ thống kê">
                <div>
                  <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#0f172a' }}>
                    Chế độ xem:{' '}
                  </span>
                  <span style={{ fontSize: '0.84rem', color: '#64748b' }}>
                    {PERIOD_OPTIONS.find((p) => p.key === analyticsPeriod)?.title}
                  </span>
                </div>
                <div className="adm-period-tabs" role="tablist" aria-label="Kỳ thống kê">
                  {PERIOD_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      role="tab"
                      aria-selected={analyticsPeriod === opt.key}
                      className={`adm-period-tab${analyticsPeriod === opt.key ? ' active' : ''}`}
                      onClick={() => setAnalyticsPeriod(opt.key)}
                      data-testid={`admin-period-${opt.key}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {analytics ? (
                <>
                  {/* 4 Concise Business KPI Cards */}
                  <div className="adm-kpi-grid" style={{ marginBottom: '1.15rem' }}>
                    <div className="adm-kpi-card">
                      <div>
                        <div className="adm-kpi-label">
                          Doanh thu ({PERIOD_OPTIONS.find((p) => p.key === analyticsPeriod)?.label})
                        </div>
                        <div className="adm-kpi-value tabular-nums" style={{ fontSize: '1.3rem' }}>
                          {formatMoney(analytics.commerce.period_revenue ?? analytics.commerce.paid_revenue)}
                        </div>
                      </div>
                      <div className="adm-kpi-icon emerald">
                        <TrendingUp className="vfit-svg-visible" size={18} />
                      </div>
                    </div>

                    <div className="adm-kpi-card">
                      <div>
                        <div className="adm-kpi-label">
                          Lượt mua hàng ({PERIOD_OPTIONS.find((p) => p.key === analyticsPeriod)?.label})
                        </div>
                        <div className="adm-kpi-value tabular-nums">
                          {analytics.commerce.period_orders ?? analytics.commerce.total_orders}
                        </div>
                      </div>
                      <div className="adm-kpi-icon slate">
                        <ShoppingBag className="vfit-svg-visible" size={18} />
                      </div>
                    </div>

                    <div
                      className="adm-kpi-card"
                      style={{ cursor: canAccess('payments') ? 'pointer' : 'default' }}
                      onClick={() => {
                        if (canAccess('payments')) {
                          selectSection('payments', { orderStatus: 'pending' });
                        }
                      }}
                      title="Nhấn để mở danh sách đơn chờ duyệt"
                      data-testid="admin-kpi-pending-orders"
                    >
                      <div>
                        <div className="adm-kpi-label">Đơn chờ duyệt</div>
                        <div className="adm-kpi-value tabular-nums">
                          {analytics.action_center?.pending_orders ?? analytics.commerce.orders_by_status.pending ?? 0}
                        </div>
                      </div>
                      <div className="adm-kpi-icon amber">
                        <Clock className="vfit-svg-visible" size={18} />
                      </div>
                    </div>

                    <div className="adm-kpi-card">
                      <div>
                        <div className="adm-kpi-label">Sản phẩm đang bán</div>
                        <div className="adm-kpi-value tabular-nums">
                          {analytics.catalog.active_products}
                        </div>
                      </div>
                      <div className="adm-kpi-icon slate">
                        <Package className="vfit-svg-visible" size={18} />
                      </div>
                    </div>
                  </div>

                  {/* Financial Reconciliation & Refund Reservation Summary (SQL Verified) */}
                  <div className="adm-panel" style={{ marginBottom: '1.15rem', padding: '0.9rem 1.15rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.6rem' }}>
                      <div style={{ padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Đã ghi nhận thanh toán</div>
                        <strong className="tabular-nums" style={{ fontSize: '0.95rem' }}>{formatMoney(analytics.commerce.paid_revenue)}</strong>
                      </div>
                      <div style={{ padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>COD đã xác nhận thủ công</div>
                        <strong className="tabular-nums" style={{ fontSize: '0.95rem' }}>{formatMoney(analytics.commerce.cod_confirmed_amount)}</strong>
                      </div>
                      <div style={{ padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', backgroundColor: '#fffbeb' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Hạn mức hoàn đang giữ (Reserved)</div>
                        <strong className="tabular-nums" style={{ fontSize: '0.95rem' }}>
                          {formatMoney(analytics.commerce.refund_reserved_amount ?? analytics.commerce.pending_refund_request_amount)}
                        </strong>
                      </div>
                      <div style={{ padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-md)', border: '1px solid #fde68a', backgroundColor: '#fffbeb' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Hoàn tiền cần đối soát</div>
                        <strong className="tabular-nums" style={{ fontSize: '0.95rem' }}>
                          {analytics.commerce.refund_requires_reconciliation_count ?? 0} yêu cầu · {formatMoney(analytics.commerce.refund_requires_reconciliation_amount ?? '0')}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Charts Row: Revenue/Orders + Category */}
                  <div className="adm-overview-grid" style={{ marginBottom: '1.15rem' }}>
                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">
                            {chartMetric === 'revenue' ? 'Biểu đồ Doanh thu' : 'Biểu đồ Lượt mua hàng'}
                          </h2>
                          <p className="adm-panel-sub">
                            {PERIOD_OPTIONS.find((p) => p.key === analyticsPeriod)?.title} · Tổng GMV:{' '}
                            {formatMoney(analytics.commerce.gmv_non_cancelled)}
                          </p>
                        </div>
                        <div className="adm-metric-toggle" role="group" aria-label="Chỉ số biểu đồ">
                          <button
                            type="button"
                            className={`adm-metric-btn${chartMetric === 'revenue' ? ' active' : ''}`}
                            onClick={() => setChartMetric('revenue')}
                          >
                            Doanh thu
                          </button>
                          <button
                            type="button"
                            className={`adm-metric-btn${chartMetric === 'orders' ? ' active' : ''}`}
                            onClick={() => setChartMetric('orders')}
                          >
                            Lượt mua
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const series =
                          analytics.commerce.period_series && analytics.commerce.period_series.length > 0
                            ? analytics.commerce.period_series
                            : analytics.commerce.daily_series.map((d) => ({
                                label: d.date.slice(5),
                                date: d.date,
                                revenue: d.revenue,
                                orders: d.orders,
                              }));

                        const isRevenue = chartMetric === 'revenue';
                        const strokeColor = isRevenue ? '#2563eb' : '#10b981';
                        const labelColor = isRevenue ? '#1e40af' : '#047857';
                        const gradId = isRevenue ? 'admRevAreaGrad' : 'admOrdersAreaGrad';

                        const maxVal = series.reduce((acc, item) => {
                          const v = isRevenue ? Number(parseMoney(item.revenue)) : item.orders;
                          return v > acc ? v : acc;
                        }, 1);

                        const svgW = 560;
                        const svgH = 215;
                        const padL = 46;
                        const padR = 16;
                        const padT = 22;
                        const padB = 30;
                        const plotW = svgW - padL - padR;
                        const plotH = svgH - padT - padB;
                        const count = Math.max(1, series.length);
                        const hasAnyVal = series.some((s) =>
                          isRevenue ? Number(parseMoney(s.revenue)) > 0 : s.orders > 0,
                        );
                        const yMax = hasAnyVal ? maxVal : isRevenue ? 100_000 : 10;

                        const points = series.map((item, idx) => {
                          const val = isRevenue ? Number(parseMoney(item.revenue)) : item.orders;
                          const x =
                            count === 1
                              ? padL + plotW / 2
                              : padL + (idx / (count - 1)) * plotW;
                          const y = padT + plotH - (val / yMax) * plotH;
                          return { x, y, val, item };
                        });

                        const linePath = points
                          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
                          .join(' ');

                        const areaPath =
                          points.length > 0
                            ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                            : '';

                        const yTicks = [0, 0.5, 1];
                        const labelStep = count > 10 ? 2 : 1;

                        return (
                          <div
                            className="adm-line-chart-wrap"
                            aria-label={
                              isRevenue
                                ? 'Biểu đồ đường doanh thu theo kỳ'
                                : 'Biểu đồ đường lượt mua hàng theo kỳ'
                            }
                          >
                            <svg
                              viewBox={`0 0 ${svgW} ${svgH}`}
                              className="adm-line-chart-svg vfit-svg-visible"
                              role="img"
                              aria-label={isRevenue ? 'Biểu đồ đường doanh thu' : 'Biểu đồ đường lượt mua hàng'}
                            >
                              <defs>
                                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                                  <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                                </linearGradient>
                              </defs>

                              {/* Horizontal grid lines & Y-axis labels */}
                              {yTicks.map((ratio) => {
                                const y = padT + plotH - ratio * plotH;
                                const tickVal = Math.round(yMax * ratio);
                                const tickText =
                                  hasAnyVal || ratio === 0
                                    ? isRevenue
                                      ? formatCompactMoney(tickVal)
                                      : `${tickVal}`
                                    : '—';
                                return (
                                  <g key={ratio}>
                                    <line
                                      x1={padL}
                                      y1={y}
                                      x2={svgW - padR}
                                      y2={y}
                                      stroke="#e2e8f0"
                                      strokeWidth="1"
                                      strokeDasharray={ratio === 0 ? undefined : '4 4'}
                                    />
                                    <text
                                      x={padL - 8}
                                      y={y + 4}
                                      textAnchor="end"
                                      fontSize="10.5"
                                      fill="#94a3b8"
                                    >
                                      {tickText}
                                    </text>
                                  </g>
                                );
                              })}

                              {/* Area gradient fill */}
                              {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}

                              {/* Line */}
                              {linePath && (
                                <path
                                  d={linePath}
                                  fill="none"
                                  stroke={strokeColor}
                                  strokeWidth="2.5"
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                />
                              )}

                              {/* Data points & X-axis labels */}
                              {points.map((pt, idx) => (
                                <g key={`${pt.item.date}-${pt.item.label}`}>
                                  <circle
                                    cx={pt.x}
                                    cy={pt.y}
                                    r={pt.val > 0 ? 4.2 : 3}
                                    fill={pt.val > 0 ? strokeColor : '#cbd5e1'}
                                    stroke="#ffffff"
                                    strokeWidth="2"
                                    className="adm-line-dot"
                                  >
                                    <title>
                                      {`${pt.item.label}: ${formatMoney(pt.item.revenue)} (${pt.item.orders} đơn)`}
                                    </title>
                                  </circle>
                                  {pt.val > 0 && (
                                    <text
                                      x={pt.x}
                                      y={Math.max(12, pt.y - 9)}
                                      textAnchor="middle"
                                      fontSize="10"
                                      fontWeight="600"
                                      fill={labelColor}
                                    >
                                      {isRevenue ? formatCompactMoney(pt.val) : `${pt.val}`}
                                    </text>
                                  )}
                                  {(idx % labelStep === 0 || idx === points.length - 1) && (
                                    <text
                                      x={pt.x}
                                      y={svgH - 8}
                                      textAnchor="middle"
                                      fontSize="10.5"
                                      fill="#64748b"
                                    >
                                      {pt.item.label}
                                    </text>
                                  )}
                                </g>
                              ))}
                            </svg>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">Thống kê theo Danh mục (Category)</h2>
                          <p className="adm-panel-sub">
                            Tỷ trọng doanh thu, sản lượng bán và số sản phẩm theo từng nhóm hàng
                          </p>
                        </div>
                      </div>

                      {(() => {
                        const cats = analytics.commerce.category_breakdown ?? [];
                        if (cats.length === 0) {
                          return <div className="adm-empty-box">Chưa có dữ liệu danh mục sản phẩm.</div>;
                        }
                        const totalRev = cats.reduce((acc, c) => acc + Number(parseMoney(c.revenue)), 0);
                        const totalProd = cats.reduce((acc, c) => acc + c.product_count, 0) || 1;
                        const barColors = ['#2563eb', '#0f172a', '#10b981', '#f59e0b', '#6366f1', '#64748b'];

                        return cats.slice(0, 6).map((c, idx) => {
                          const revNum = Number(parseMoney(c.revenue));
                          const share =
                            totalRev > 0
                              ? Math.round((revNum / totalRev) * 100)
                              : Math.round((c.product_count / totalProd) * 100);
                          return (
                            <div
                              key={c.category}
                              className="adm-bar-row"
                              style={idx === Math.min(cats.length, 6) - 1 ? { marginBottom: 0 } : undefined}
                            >
                              <div className="adm-bar-head">
                                <span>
                                  <strong>{formatCategoryLabel(c.category)}</strong>{' '}
                                  <span style={{ color: '#94a3b8', fontWeight: 400 }}>
                                    ({c.product_count} SP)
                                  </span>
                                </span>
                                <span className="tabular-nums">
                                  {c.units_sold > 0
                                    ? `${c.units_sold} đã bán · ${formatMoney(c.revenue)}`
                                    : `${share}% danh mục`}
                                </span>
                              </div>
                              <div className="adm-bar-track">
                                <div
                                  className="adm-bar-fill"
                                  style={{
                                    width: `${Math.max(4, share)}%`,
                                    backgroundColor: barColors[idx % barColors.length],
                                  }}
                                />
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* Pending Orders Table */}
                  <div className="adm-panel" style={{ marginBottom: '1.15rem' }}>
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">Đơn hàng chờ duyệt</h2>
                        <p className="adm-panel-sub">
                          Các đơn hàng mới đang chờ xác nhận xử lý
                        </p>
                      </div>
                      {canAccess('payments') && (
                        <button
                          type="button"
                          className="adm-link-btn"
                          onClick={() => selectSection('payments', { orderStatus: 'pending' })}
                          data-testid="admin-action-pending-orders"
                        >
                          <span>Mở quản lý đơn hàng</span>
                          <ArrowRight className="vfit-svg-visible" size={14} />
                        </button>
                      )}
                    </div>

                    {!analytics.commerce.pending_orders_list ||
                    analytics.commerce.pending_orders_list.length === 0 ? (
                      <div className="adm-empty-box">Hiện không có đơn hàng nào đang chờ duyệt.</div>
                    ) : (
                      <div className="adm-table-wrap">
                        <table className="adm-table">
                          <thead>
                            <tr>
                              <th>Mã đơn</th>
                              <th>Khách hàng</th>
                              <th>Tổng tiền</th>
                              <th>Thanh toán</th>
                              <th>Thời gian đặt</th>
                              <th>Thao tác</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analytics.commerce.pending_orders_list.map((o) => (
                              <tr key={o.id}>
                                <td>
                                  <strong style={{ color: '#0f172a' }}>{o.order_number}</strong>
                                </td>
                                <td>
                                  <div className="adm-user-name">{o.customer_name}</div>
                                  <div className="adm-user-email">{o.customer_email}</div>
                                </td>
                                <td className="tabular-nums" style={{ fontWeight: 600 }}>
                                  {formatMoney(o.total_amount)}
                                </td>
                                <td>
                                  <span className="adm-tag warn">{o.payment_method.toUpperCase()}</span>
                                </td>
                                <td style={{ fontSize: '0.8rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                                  {new Date(o.created_at).toLocaleString('vi-VN')}
                                </td>
                                <td>
                                  <div className="adm-actions">
                                    <button
                                      type="button"
                                      className="adm-icon-btn"
                                      onClick={() => selectSection('payments', { orderStatus: 'pending' })}
                                      title="Đi tới duyệt đơn hàng"
                                      aria-label={`Duyệt đơn ${o.order_number}`}
                                    >
                                      <ArrowRight className="vfit-svg-visible" size={15} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* 4 Top Lists (2x2 Grid) */}
                  <div className="adm-top-grid">
                    {/* 1. Top Buyers */}
                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">Top khách hàng mua nhiều</h2>
                          <p className="adm-panel-sub">Xếp hạng theo tổng chi tiêu trong kỳ</p>
                        </div>
                        <Users className="vfit-svg-visible" size={18} color="#64748b" />
                      </div>
                      {!analytics.commerce.top_buyers || analytics.commerce.top_buyers.length === 0 ? (
                        <div className="adm-empty-box">Chưa có dữ liệu khách hàng mua hàng trong kỳ này.</div>
                      ) : (
                        <div className="adm-table-wrap">
                          <table className="adm-table">
                            <thead>
                              <tr>
                                <th>Khách hàng</th>
                                <th>Số đơn</th>
                                <th>Tổng chi</th>
                                <th>Chi tiết</th>
                              </tr>
                            </thead>
                            <tbody>
                              {analytics.commerce.top_buyers.map((b, idx) => (
                                <tr key={b.user_id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                      <span className={`adm-rank-badge${idx < 3 ? ` top${idx + 1}` : ''}`}>
                                        {idx + 1}
                                      </span>
                                      <div>
                                        <div className="adm-user-name">{b.name}</div>
                                        <div className="adm-user-email">{b.email}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="tabular-nums"><strong>{b.orders_count}</strong></td>
                                  <td className="tabular-nums" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                                    {formatMoney(b.total_spent)}
                                  </td>
                                  <td>
                                    <div className="adm-actions">
                                      <button
                                        type="button"
                                        className="adm-icon-btn"
                                        disabled={loadingUserSummary}
                                        onClick={() => void handleOpenUserSummary({ id: b.user_id })}
                                        title="Xem chi tiết & đơn hàng đã mua"
                                        aria-label={`Chi tiết ${b.email}`}
                                      >
                                        <Eye className="vfit-svg-visible" size={15} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* 2. Top Selling Products */}
                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">Top sản phẩm mua nhiều</h2>
                          <p className="adm-panel-sub">Sản phẩm có số lượng bán cao nhất</p>
                        </div>
                        <ShoppingBag className="vfit-svg-visible" size={18} color="#64748b" />
                      </div>
                      {analytics.commerce.top_products.length === 0 ? (
                        <div className="adm-empty-box">Chưa có dữ liệu sản phẩm bán chạy.</div>
                      ) : (
                        <div className="adm-table-wrap">
                          <table className="adm-table">
                            <thead>
                              <tr>
                                <th>Sản phẩm</th>
                                <th>Đã bán</th>
                                <th>Doanh thu</th>
                              </tr>
                            </thead>
                            <tbody>
                              {analytics.commerce.top_products.slice(0, 6).map((tp, idx) => (
                                <tr key={tp.product_name}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                      <span className={`adm-rank-badge${idx < 3 ? ` top${idx + 1}` : ''}`}>
                                        {idx + 1}
                                      </span>
                                      <span style={{ fontWeight: 500, color: '#0f172a' }}>{tp.product_name}</span>
                                    </div>
                                  </td>
                                  <td className="tabular-nums"><strong>{tp.units_sold}</strong></td>
                                  <td className="tabular-nums" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                                    {formatMoney(tp.revenue)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* 3. Top Added to Cart Products */}
                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">Top sản phẩm thêm vào giỏ</h2>
                          <p className="adm-panel-sub">Sản phẩm đang được khách hàng quan tâm nhất</p>
                        </div>
                        <ShoppingCart className="vfit-svg-visible" size={18} color="#64748b" />
                      </div>
                      {!analytics.commerce.top_cart_products ||
                      analytics.commerce.top_cart_products.length === 0 ? (
                        <div className="adm-empty-box">Chưa có sản phẩm nào trong giỏ hàng người dùng.</div>
                      ) : (
                        <div className="adm-table-wrap">
                          <table className="adm-table">
                            <thead>
                              <tr>
                                <th>Sản phẩm</th>
                                <th>Danh mục</th>
                                <th>SL trong giỏ</th>
                              </tr>
                            </thead>
                            <tbody>
                              {analytics.commerce.top_cart_products.map((cp, idx) => (
                                <tr key={cp.product_id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                      <span className={`adm-rank-badge${idx < 3 ? ` top${idx + 1}` : ''}`}>
                                        {idx + 1}
                                      </span>
                                      <span style={{ fontWeight: 500, color: '#0f172a' }}>{cp.product_name}</span>
                                    </div>
                                  </td>
                                  <td>
                                    <span className="adm-tag neutral">{formatCategoryLabel(cp.category)}</span>
                                  </td>
                                  <td className="tabular-nums">
                                    <strong>{cp.total_quantity}</strong>{' '}
                                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                                      ({cp.cart_adds} lượt)
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* 4. Top Favorited Products */}
                    <div className="adm-panel">
                      <div className="adm-panel-head">
                        <div>
                          <h2 className="adm-panel-title">Top sản phẩm yêu thích</h2>
                          <p className="adm-panel-sub">Sản phẩm được lưu vào danh sách yêu thích</p>
                        </div>
                        <Heart className="vfit-svg-visible" size={18} color="#64748b" />
                      </div>
                      {!analytics.commerce.top_favorited_products ||
                      analytics.commerce.top_favorited_products.length === 0 ? (
                        <div className="adm-empty-box">Chưa có dữ liệu sản phẩm yêu thích.</div>
                      ) : (
                        <div className="adm-table-wrap">
                          <table className="adm-table">
                            <thead>
                              <tr>
                                <th>Sản phẩm</th>
                                <th>Danh mục</th>
                                <th>Lượt thích</th>
                              </tr>
                            </thead>
                            <tbody>
                              {analytics.commerce.top_favorited_products.map((fp, idx) => (
                                <tr key={fp.product_id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                      <span className={`adm-rank-badge${idx < 3 ? ` top${idx + 1}` : ''}`}>
                                        {idx + 1}
                                      </span>
                                      <span style={{ fontWeight: 500, color: '#0f172a' }}>{fp.product_name}</span>
                                    </div>
                                  </td>
                                  <td>
                                    <span className="adm-tag neutral">{formatCategoryLabel(fp.category)}</span>
                                  </td>
                                  <td className="tabular-nums">
                                    <strong>{fp.favorites_count}</strong>{' '}
                                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                                      · {formatMoney(fp.price)}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="adm-panel">
                  <div className="adm-empty-box">Đang tải dữ liệu thống kê kinh doanh…</div>
                </div>
              )}
            </>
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
                  {permissions?.includes('users.write') && <button
                    type="button"
                    className="ds-btn ds-btn--primary ds-btn--sm"
                    onClick={() => {
                      setCreateUserError('');
                      setCreateUserOpen(true);
                    }}
                  >
                    <UserPlus size={14} aria-hidden="true" />
                    <span>Tạo tài khoản</span>
                  </button>}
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
                              {(isAdmin || (permissions?.includes('users.sensitive') && permissions?.includes('orders.read'))) && <button
                                type="button"
                                className="adm-icon-btn"
                                disabled={loadingUserSummary}
                                onClick={() => void handleOpenUserSummary(u)}
                                title="Xem chi tiết & đơn hàng đã mua"
                                aria-label={`Chi tiết ${u.email}`}
                              >
                                <Eye className="vfit-svg-visible" size={16} />
                              </button>}
                              {permissions?.includes('roles.write') && <button
                                type="button"
                                className="adm-icon-btn"
                                disabled={busyUserId === u.id || isSelf}
                                onClick={() => setRoleToggleTarget(u)}
                                title={
                                  isSelf
                                    ? 'Không thể tự đổi quyền chính mình'
                                    : u.role === 'admin'
                                      ? 'Hạ xuống Thành viên'
                                      : 'Nâng lên Quản trị viên'
                                }
                                aria-label={`Đổi quyền ${u.email}`}
                              >
                                <Shield className="vfit-svg-visible" size={16} />
                              </button>}
                              {permissions?.includes('users.write') && (u.role !== 'admin' || permissions?.includes('roles.write')) && isLocked && (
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
                              {permissions?.includes('users.write') && (u.role !== 'admin' || permissions?.includes('roles.write')) && <button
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
                              </button>}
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
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={!logsData.items.length}
                    onClick={handleExportLogsCsv}
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>Xuất CSV</span>
                  </button>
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
                                  {permissions?.includes('users.write') && (u.role !== 'admin' || permissions?.includes('roles.write')) && <button
                                    type="button"
                                    className="adm-icon-btn warn"
                                    disabled={busyUserId === u.id}
                                    onClick={() => void handleUnlock(u)}
                                    title="Mở khóa ngay"
                                    aria-label={`Mở khóa ${u.email}`}
                                  >
                                    <LockOpen className="vfit-svg-visible" size={16} />
                                  </button>}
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

      {createUserOpen ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Tạo tài khoản mới">
          <div className="adm-modal">
            <div className="adm-modal-head">
              <h3>Tạo tài khoản mới</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setCreateUserOpen(false)} aria-label="Đóng">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateUser(e)} className="adm-modal-body">
              {createUserError ? <p className="ds-alert ds-alert--error">{createUserError}</p> : null}

              <div className="ds-field">
                <label className="ds-label">Họ và tên</label>
                <input
                  className="ds-input"
                  required
                  minLength={2}
                  placeholder="Ví dụ: Nguyễn Văn A"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                />
              </div>
              <div className="ds-field" style={{ marginTop: '0.65rem' }}>
                <label className="ds-label">Email đăng nhập</label>
                <input
                  type="email"
                  className="ds-input"
                  required
                  placeholder="user@example.com"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                />
              </div>
              <div className="ds-field" style={{ marginTop: '0.65rem' }}>
                <label className="ds-label">Mật khẩu (tối thiểu 8 ký tự, gồm hoa/thường/số/ký tự đặc biệt)</label>
                <input
                  type="password"
                  className="ds-input"
                  required
                  minLength={8}
                  placeholder="VD: TryOn@2026!"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                />
              </div>
              <div className="ds-field" style={{ marginTop: '0.65rem' }}>
                <label className="ds-label">Vai trò</label>
                <select
                  className="ds-select"
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as 'user' | 'admin')}
                >
                  <option value="user">Thành viên (User)</option>
                  {permissions?.includes('roles.write') && <option value="admin">Quản trị viên (Admin)</option>}
                </select>
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', fontSize: '0.85rem' }}>
                <input
                  type="checkbox"
                  checked={newUserVerified}
                  onChange={(e) => setNewUserVerified(e.target.checked)}
                />
                <span>Đánh dấu đã xác thực email (không cần OTP)</span>
              </label>

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setCreateUserOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={creatingUser}>
                  {creatingUser ? 'Đang tạo…' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {userSummary ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết người dùng"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUserSummary(null);
          }}
        >
          <div className="adm-umodal">
            {/* Hero Identity Header */}
            <div className="adm-umodal-hero">
              <div className="adm-umodal-identity">
                <Avatar name={userSummary.name} size={48} />
                <div style={{ minWidth: 0 }}>
                  <div className="adm-umodal-name-row">
                    <h3 className="adm-umodal-name">{userSummary.name}</h3>
                    <span className={`adm-tag ${userSummary.role === 'admin' ? 'admin' : 'neutral'}`}>
                      {formatRoleLabel(userSummary.role)}
                    </span>
                    <span className={`adm-tag ${userSummary.is_active ? 'ok' : 'fail'}`}>
                      {userSummary.is_active ? 'Hoạt động' : 'Vô hiệu hóa'}
                    </span>
                  </div>
                  <div className="adm-umodal-meta">
                    <span>{userSummary.email}</span>
                    <span>•</span>
                    <span>Đăng nhập qua {formatProviderLabel(userSummary.provider)}</span>
                    <span>•</span>
                    <span>{userSummary.is_verified ? 'Đã xác thực' : 'Chờ OTP'}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                onClick={() => setUserSummary(null)}
                aria-label="Đóng"
                title="Đóng"
              >
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>

            <div className="adm-umodal-body">
              {/* 3-Column Summary Stats */}
              <div className="adm-umodal-stats">
                <div className="adm-umodal-stat">
                  <div className="adm-umodal-stat-label">Tổng đơn hàng</div>
                  <div className="adm-umodal-stat-val tabular-nums">{userSummary.orders_count}</div>
                  <div className="adm-umodal-stat-sub">Đơn đã đặt trên hệ thống</div>
                </div>
                <div className="adm-umodal-stat">
                  <div className="adm-umodal-stat-label">Tổng chi tiêu</div>
                  <div className="adm-umodal-stat-val money tabular-nums">
                    {formatMoney(userSummary.total_spent)}
                  </div>
                  <div className="adm-umodal-stat-sub">Đã ghi nhận thanh toán</div>
                </div>
                <div className="adm-umodal-stat">
                  <div className="adm-umodal-stat-label">Hoạt động tài khoản</div>
                  <div className="adm-umodal-stat-val tabular-nums" style={{ fontSize: '0.88rem' }}>
                    {userSummary.last_login_at
                      ? new Date(userSummary.last_login_at).toLocaleString('vi-VN')
                      : 'Chưa đăng nhập'}
                  </div>
                  <div className="adm-umodal-stat-sub">
                    Tạo ngày {new Date(userSummary.created_at).toLocaleDateString('vi-VN')}
                  </div>
                </div>
              </div>

              {/* Body Profile Section (only if present) */}
              {userSummary.body_profile && Object.keys(userSummary.body_profile).length > 0 ? (
                <div className="adm-umodal-section">
                  <div className="adm-umodal-sec-head">
                    <h4 className="adm-umodal-sec-title">
                      <Users className="vfit-svg-visible" size={15} color="#475569" />
                      <span>Hồ sơ số đo Body</span>
                    </h4>
                  </div>
                  <div className="adm-umodal-sec-body">
                    <div className="adm-umodal-body-grid">
                      {Object.entries(userSummary.body_profile)
                        .filter(([, v]) => v !== null && v !== undefined && v !== '')
                        .map(([k, v]) => (
                          <div key={k} className="adm-umodal-measure">
                            <div className="adm-umodal-measure-k">{BODY_PROFILE_LABELS[k] || k}</div>
                            <div className="adm-umodal-measure-v tabular-nums">{String(v)}</div>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Shipping Addresses Section */}
              <div className="adm-umodal-section">
                <div className="adm-umodal-sec-head">
                  <h4 className="adm-umodal-sec-title">
                    <MapPin className="vfit-svg-visible" size={15} color="#475569" />
                    <span>Địa chỉ giao hàng</span>
                  </h4>
                  <span className="adm-tag neutral">{userSummary.addresses.length}</span>
                </div>
                <div className="adm-umodal-sec-body">
                  {userSummary.addresses.length === 0 ? (
                    <div className="adm-umodal-empty">Người dùng chưa lưu địa chỉ giao hàng nào.</div>
                  ) : (
                    <div className="adm-umodal-addr-list">
                      {userSummary.addresses.map((a) => (
                        <div key={a.id} className="adm-umodal-addr-card">
                          <div className="adm-umodal-addr-top">
                            <div>
                              <strong style={{ color: '#0f172a' }}>{a.recipient_name}</strong>
                              <span style={{ color: '#64748b', marginLeft: '0.5rem' }}>{a.phone}</span>
                            </div>
                            {a.is_default ? <span className="adm-tag admin">Mặc định</span> : null}
                          </div>
                          <div style={{ color: '#475569' }}>{a.full_address}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Purchased Orders Section */}
              <div className="adm-umodal-section">
                <div className="adm-umodal-sec-head">
                  <h4 className="adm-umodal-sec-title">
                    <ShoppingBag className="vfit-svg-visible" size={15} color="#475569" />
                    <span>Đơn hàng đã mua</span>
                  </h4>
                  <span className="adm-tag neutral">{userSummary.recent_orders.length}</span>
                </div>
                <div className="adm-umodal-sec-body">
                  {userSummary.recent_orders.length === 0 ? (
                    <div className="adm-umodal-empty">Người dùng chưa có đơn hàng nào.</div>
                  ) : (
                    <div className="adm-table-wrap">
                      <table className="adm-table">
                        <thead>
                          <tr>
                            <th>Mã đơn</th>
                            <th>Trạng thái</th>
                            <th>Thanh toán</th>
                            <th>Ngày đặt</th>
                            <th>Tổng tiền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {userSummary.recent_orders.map((o) => {
                            const ordMeta = ORDER_STATUS_LABELS[o.order_status] ?? {
                              label: o.order_status,
                              tone: 'neutral',
                            };
                            const payMeta = PAYMENT_STATUS_LABELS[o.payment_status] ?? {
                              label: o.payment_status,
                              tone: 'neutral',
                            };
                            return (
                              <tr key={o.id}>
                                <td>
                                  <strong style={{ color: '#0f172a' }}>{o.order_number}</strong>
                                </td>
                                <td>
                                  <span className={`adm-tag ${ordMeta.tone}`}>{ordMeta.label}</span>
                                </td>
                                <td>
                                  <span className={`adm-tag ${payMeta.tone}`}>{payMeta.label}</span>
                                </td>
                                <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                                  {new Date(o.created_at).toLocaleDateString('vi-VN')}
                                </td>
                                <td className="tabular-nums" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                  {formatMoney(o.total_amount)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* User Reviews Section */}
              <div className="adm-umodal-section">
                <div className="adm-umodal-sec-head">
                  <h4 className="adm-umodal-sec-title">
                    <Star className="vfit-svg-visible" size={15} color="#475569" />
                    <span>Đánh giá đã viết</span>
                  </h4>
                </div>
                <div className="adm-umodal-sec-body">
                  <AdminReviews userId={userSummary.id} compact canWrite={permissions?.includes('catalog.write')} />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={Boolean(roleToggleTarget)}
        title="Thay đổi vai trò tài khoản?"
        description={
          roleToggleTarget
            ? `Chuyển vai trò của ${roleToggleTarget.email} sang ${
                roleToggleTarget.role === 'admin' ? 'Thành viên (User)' : 'Quản trị viên (Admin)'
              }?`
            : ''
        }
        confirmLabel="Xác nhận đổi quyền"
        tone="primary"
        busy={Boolean(busyUserId)}
        onCancel={() => setRoleToggleTarget(null)}
        onConfirm={() => {
          if (roleToggleTarget) void handleToggleRole(roleToggleTarget);
        }}
      />
    </div>
  );
};
