import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  Ruler,
  Save,
  ShieldCheck,
  ShoppingBag,
  Star,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../../api/config';
import { BodyProfile } from '../../api/authTypes';
import { formatMoney } from '../../api/money';
import { OrderDetail, OrderStatus, ordersApi } from '../../api/ordersApi';
import { payosApi } from '../../api/payosApi';
import { MyReviewItem, reviewsApi } from '../../api/reviewsApi';
import { Address, AddressInput, addressesApi } from '../../api/shoppingApi';
import { Avatar } from '../../components/ui/Avatar';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ShipmentPanel } from '../../components/commerce/ShipmentPanel';
import { ReturnPanel } from '../../components/commerce/ReturnPanel';
import { OrderAppliedVouchers } from '../../components/commerce/OrderAppliedVouchers';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface ProfilePageProps {
  onNavigateHome: () => void;
  onNavigateAuth: () => void;
  onNavigateOrders?: () => void;
  onNavigateCart?: () => void;
  onOpenProductById?: (productId: string) => void;
}

function resolveProductImg(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/api/')) return `${API_BASE_URL}${url}`;
  return url;
}

type ProfileTab = 'profile' | 'security' | 'orders' | 'reviews';

const PROFILE_TAB_PATHS: Record<ProfileTab, string> = {
  profile: '/profile',
  security: '/profile/security',
  orders: '/profile/orders',
  reviews: '/profile/reviews',
};

function readProfileTab(): ProfileTab {
  const p = window.location.pathname.replace(/\/+$/, '');
  if (p === '/profile/security') return 'security';
  if (p === '/profile/orders') return 'orders';
  if (p === '/profile/reviews') return 'reviews';
  return 'profile';
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

const ORDER_STATUS_FILTERS: { value: OrderStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'pending', label: 'Chờ duyệt' },
  { value: 'confirmed', label: 'Đã xác nhận' },
  { value: 'packing', label: 'Đang đóng gói' },
  { value: 'shipping', label: 'Đang giao' },
  { value: 'delivered', label: 'Đã giao' },
  { value: 'cancelled', label: 'Đã hủy' },
];

const ORDER_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Chờ duyệt', cls: 'pf-badge--amber' },
  confirmed: { label: 'Đã xác nhận', cls: 'pf-badge--blue' },
  packing: { label: 'Đang đóng gói', cls: 'pf-badge--blue' },
  shipping: { label: 'Đang giao', cls: 'pf-badge--blue' },
  delivered: { label: 'Đã giao', cls: 'pf-badge--green' },
  cancelled: { label: 'Đã hủy', cls: 'pf-badge--red' },
};

const EMPTY_ADDRESS: AddressInput = {
  recipient_name: '',
  phone: '',
  province: '',
  district: '',
  ward: '',
  address_detail: '',
  is_default: false,
};

export const ProfilePage: React.FC<ProfilePageProps> = ({
  onNavigateHome,
  onNavigateAuth,
  onNavigateCart,
  onOpenProductById,
}) => {
  const { user, isAuthenticated, updateProfile, changePassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<ProfileTab>(readProfileTab);

  // Profile & Body state
  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [chestCm, setChestCm] = useState('');
  const [waistCm, setWaistCm] = useState('');
  const [hipCm, setHipCm] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Addresses state
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addrLoading, setAddrLoading] = useState(false);
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm, setAddrForm] = useState<AddressInput>(EMPTY_ADDRESS);
  const [addrBusy, setAddrBusy] = useState(false);
  const [deleteAddrId, setDeleteAddrId] = useState<string | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  // Orders state
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [ordersPage, setOrdersPage] = useState(1);
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatus | ''>('');
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderDetail | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [detailOrder, setDetailOrder] = useState<OrderDetail | null>(null);

  // Reviews state
  const [myReviews, setMyReviews] = useState<MyReviewItem[]>([]);
  const [reviewsTotal, setReviewsTotal] = useState(0);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [reviewsTotalPages, setReviewsTotalPages] = useState(1);
  const [reviewsLoading, setReviewsLoading] = useState(false);

  // Review Modal state
  const [reviewTarget, setReviewTarget] = useState<{
    orderId: string;
    orderNumber: string;
    productId: string;
    productName: string;
  } | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      if (!window.location.pathname.startsWith('/profile')) return;
      setActiveTab(readProfileTab());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selectTab = (tab: ProfileTab) => {
    setActiveTab(tab);
    const nextPath = PROFILE_TAB_PATHS[tab];
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  };

  useEffect(() => {
    if (!user) return;
    setFullName(user.name || '');
    setAvatarUrl(user.avatarUrl || '');
    setHeightCm(user.bodyProfile?.height_cm != null ? String(user.bodyProfile.height_cm) : '');
    setWeightKg(user.bodyProfile?.weight_kg != null ? String(user.bodyProfile.weight_kg) : '');
    setChestCm(user.bodyProfile?.chest_cm != null ? String(user.bodyProfile.chest_cm) : '');
    setWaistCm(user.bodyProfile?.waist_cm != null ? String(user.bodyProfile.waist_cm) : '');
    setHipCm(user.bodyProfile?.hip_cm != null ? String(user.bodyProfile.hip_cm) : '');
  }, [user]);

  const loadAddresses = useCallback(async () => {
    if (!isAuthenticated) return;
    setAddrLoading(true);
    try {
      const list = await addressesApi.list();
      setAddresses(list);
    } catch {
      /* ignore */
    } finally {
      setAddrLoading(false);
    }
  }, [isAuthenticated]);

  const loadOrders = useCallback(async () => {
    if (!isAuthenticated) return;
    setOrdersLoading(true);
    try {
      const res = await ordersApi.list({
        page: ordersPage,
        page_size: 5,
        ...(orderStatusFilter ? { status: orderStatusFilter } : {}),
      });
      setOrders(res.items);
      setOrdersTotal(res.total);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách đơn hàng.', 'error');
    } finally {
      setOrdersLoading(false);
    }
  }, [isAuthenticated, orderStatusFilter, ordersPage, showToast]);

  const loadMyReviews = useCallback(async () => {
    if (!isAuthenticated) return;
    setReviewsLoading(true);
    try {
      const res = await reviewsApi.listMine(reviewsPage, 6);
      setMyReviews(res.items);
      setReviewsTotal(res.total);
      setReviewsTotalPages(res.total_pages);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải bài đánh giá.', 'error');
    } finally {
      setReviewsLoading(false);
    }
  }, [isAuthenticated, reviewsPage, showToast]);

  useEffect(() => {
    if (activeTab === 'profile') void loadAddresses();
    if (activeTab === 'orders') void loadOrders();
    if (activeTab === 'reviews') void loadMyReviews();
  }, [activeTab, loadAddresses, loadMyReviews, loadOrders]);

  const passwordRules = useMemo(
    () => [
      { label: 'Ít nhất 8 ký tự', ok: newPassword.length >= 8 },
      { label: 'Có chữ hoa & chữ thường', ok: /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) },
      { label: 'Có chữ số (0-9)', ok: /\d/.test(newPassword) },
      { label: 'Có ký tự đặc biệt (!@#$...)', ok: /[^A-Za-z0-9\s]/.test(newPassword) },
    ],
    [newPassword],
  );

  if (!isAuthenticated || !user) {
    return (
      <div className="pf-page">
        <div className="pf-card" style={{ maxWidth: 460, margin: '3rem auto', textAlign: 'center' }}>
          <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.15rem', color: '#0f172a' }}>Bạn chưa đăng nhập</h1>
          <p className="pf-card-sub" style={{ marginBottom: '1.25rem' }}>
            Vui lòng đăng nhập để quản lý thông tin cá nhân, địa chỉ, đơn hàng và đánh giá.
          </p>
          <button type="button" className="ds-btn ds-btn--primary" onClick={onNavigateAuth}>
            Đi tới đăng nhập
          </button>
        </div>
      </div>
    );
  }

  const defaultAddrId = addresses.find((a) => a.is_default)?.id ?? addresses[0]?.id ?? '';
  const ordersTotalPages = Math.max(1, Math.ceil(ordersTotal / 5));

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isLoading) return;
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      showToast('Họ và tên phải có ít nhất 2 ký tự.', 'error');
      return;
    }
    const bodyProfile: BodyProfile = {
      height_cm: parseOptionalNumber(heightCm),
      weight_kg: parseOptionalNumber(weightKg),
      chest_cm: parseOptionalNumber(chestCm),
      waist_cm: parseOptionalNumber(waistCm),
      hip_cm: parseOptionalNumber(hipCm),
    };
    const hasAny = Object.values(bodyProfile).some((v) => v !== null);
    setIsSaving(true);
    try {
      await updateProfile({
        full_name: cleanName,
        avatar_url: avatarUrl.trim() || null,
        body_profile: hasAny ? bodyProfile : null,
      });
    } catch {
      /* AuthContext handles toast */
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetDefaultAddress = async (addrId: string) => {
    if (!addrId) return;
    setAddrBusy(true);
    try {
      await addressesApi.setDefault(addrId);
      await loadAddresses();
      showToast('Đã cập nhật địa chỉ giao hàng mặc định.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đặt địa chỉ mặc định.', 'error');
    } finally {
      setAddrBusy(false);
    }
  };

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrBusy(true);
    try {
      await addressesApi.create(addrForm);
      setAddrForm(EMPTY_ADDRESS);
      setShowAddrForm(false);
      await loadAddresses();
      showToast('Đã thêm địa chỉ giao hàng mới.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thêm địa chỉ.', 'error');
    } finally {
      setAddrBusy(false);
    }
  };

  const handleDeleteAddress = async (addrId: string) => {
    setAddrBusy(true);
    try {
      await addressesApi.remove(addrId);
      setDeleteAddrId(null);
      await loadAddresses();
      showToast('Đã xóa địa chỉ giao hàng.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa địa chỉ.', 'error');
    } finally {
      setAddrBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isLoading) return;
    if (newPassword !== confirmPassword) {
      showToast('Mật khẩu xác nhận không khớp.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      /* AuthContext handles toast */
    } finally {
      setIsSaving(false);
    }
  };

  const handleRetryPayOS = async (orderId: string) => {
    setPayingOrderId(orderId);
    try {
      showToast('Đang tạo liên kết thanh toán PayOS…', 'info', 2500);
      const link = await payosApi.createLink(orderId);
      if (link.checkout_url) {
        window.location.href = link.checkout_url;
        return;
      }
      showToast('Không nhận được đường dẫn thanh toán từ PayOS.', 'error');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo thanh toán PayOS.', 'error');
    } finally {
      setPayingOrderId(null);
    }
  };

  const handleCancelOrder = async (ord: OrderDetail) => {
    setCancellingOrder(true);
    try {
      await ordersApi.cancel(ord.id, 'Khách hàng hủy đơn trước khi giao');
      setCancelOrderTarget(null);
      showToast(`Đã hủy đơn hàng ${ord.order_number}.`, 'success');
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể hủy đơn hàng.', 'error');
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || reviewSubmitting) return;
    setReviewSubmitting(true);
    try {
      await reviewsApi.create({
        order_id: reviewTarget.orderId,
        product_id: reviewTarget.productId,
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      showToast(`Đã gửi đánh giá ${reviewRating} sao cho ${reviewTarget.productName}!`, 'success');
      setReviewTarget(null);
      setReviewRating(5);
      setReviewComment('');
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi đánh giá.', 'error');
    } finally {
      setReviewSubmitting(false);
    }
  };

  return (
    <div className="pf-page">
      <div className="pf-container">
        {/* Left Sidebar */}
        <aside className="pf-sidebar">
          <div className="pf-user-card">
            <Avatar src={avatarUrl || user.avatarUrl} name={fullName || user.name} size={76} />
            <h1 className="pf-user-name">{user.name}</h1>
            <div className="pf-user-email">{user.email}</div>
            <div className="pf-badges">
              <span className={`pf-badge ${user.role === 'admin' ? 'pf-badge--dark' : 'pf-badge--neutral'}`}>
                <ShieldCheck size={12} className="vfit-svg-visible" />
                {user.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}
              </span>
              {user.isVerified ? (
                <span className="pf-badge pf-badge--green">
                  <CheckCircle2 size={12} className="vfit-svg-visible" />
                  Đã xác thực
                </span>
              ) : null}
            </div>
          </div>

          <nav className="pf-nav" aria-label="Menu tài khoản">
            <button
              type="button"
              className={`pf-nav-btn${activeTab === 'profile' ? ' active' : ''}`}
              onClick={() => selectTab('profile')}
              data-testid="profile-tab-info"
            >
              <UserIcon size={16} className="vfit-svg-visible" />
              <span>Thông tin cá nhân</span>
            </button>
            <button
              type="button"
              className={`pf-nav-btn${activeTab === 'security' ? ' active' : ''}`}
              onClick={() => selectTab('security')}
              data-testid="profile-tab-security"
            >
              <KeyRound size={16} className="vfit-svg-visible" />
              <span>Đổi mật khẩu</span>
            </button>
            <button
              type="button"
              className={`pf-nav-btn${activeTab === 'orders' ? ' active' : ''}`}
              onClick={() => selectTab('orders')}
              data-testid="profile-tab-orders"
            >
              <Package size={16} className="vfit-svg-visible" />
              <span>Đơn hàng của tôi</span>
            </button>
            <button
              type="button"
              className={`pf-nav-btn${activeTab === 'reviews' ? ' active' : ''}`}
              onClick={() => selectTab('reviews')}
              data-testid="profile-tab-reviews"
            >
              <Star size={16} className="vfit-svg-visible" />
              <span>Bài đánh giá</span>
            </button>
          </nav>

          <div className="pf-quick-links">
            {onNavigateCart ? (
              <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" style={{ flex: 1 }} onClick={onNavigateCart}>
                <ShoppingBag size={14} className="vfit-svg-visible" />
                <span>Giỏ hàng</span>
              </button>
            ) : null}
            <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" style={{ flex: 1 }} onClick={onNavigateHome}>
              <Home size={14} className="vfit-svg-visible" />
              <span>Trang chủ</span>
            </button>
          </div>
        </aside>

        {/* Right Main Content */}
        <main className="pf-main">
          {/* TAB 1: PROFILE + BODY + DEFAULT ADDRESS */}
          {activeTab === 'profile' && (
            <>
              <form className="pf-card" onSubmit={(e) => void handleSaveProfile(e)}>
                <div className="pf-card-head">
                  <div>
                    <h2 className="pf-card-title">
                      <UserIcon size={18} className="vfit-svg-visible" />
                      <span>Thông tin cá nhân & Số đo 3D</span>
                    </h2>
                    <p className="pf-card-sub">Cập nhật thông tin hiển thị và số đo để AI gợi ý size chuẩn xác.</p>
                  </div>
                </div>

                <div className="pf-grid-2" style={{ marginBottom: '1.15rem' }}>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-name">Họ và tên</label>
                    <input
                      id="pf-name"
                      className="pf-input"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-avatar">URL ảnh đại diện</label>
                    <input
                      id="pf-avatar"
                      className="pf-input"
                      placeholder="https://..."
                      value={avatarUrl}
                      onChange={(e) => setAvatarUrl(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.75rem', fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                  <Ruler size={15} className="vfit-svg-visible" color="#2563eb" />
                  <span>Số đo cơ thể mặc định (cm / kg)</span>
                </div>
                <div className="pf-grid-3" style={{ marginBottom: '1.25rem' }}>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-h">Chiều cao (cm)</label>
                    <input id="pf-h" type="number" className="pf-input" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
                  </div>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-w">Cân nặng (kg)</label>
                    <input id="pf-w" type="number" className="pf-input" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
                  </div>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-c">Vòng ngực (cm)</label>
                    <input id="pf-c" type="number" className="pf-input" value={chestCm} onChange={(e) => setChestCm(e.target.value)} />
                  </div>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-wa">Vòng eo (cm)</label>
                    <input id="pf-wa" type="number" className="pf-input" value={waistCm} onChange={(e) => setWaistCm(e.target.value)} />
                  </div>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-hip">Vòng hông (cm)</label>
                    <input id="pf-hip" type="number" className="pf-input" value={hipCm} onChange={(e) => setHipCm(e.target.value)} />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="ds-btn ds-btn--primary" disabled={isSaving}>
                    <Save size={15} className="vfit-svg-visible" />
                    <span>{isSaving ? 'Đang lưu…' : 'Lưu thay đổi'}</span>
                  </button>
                </div>
              </form>

              {/* Shipping Addresses Card with Default Address Selector */}
              <div className="pf-card">
                <div className="pf-card-head">
                  <div>
                    <h2 className="pf-card-title">
                      <MapPin size={18} className="vfit-svg-visible" />
                      <span>Địa chỉ giao hàng ({addresses.length})</span>
                    </h2>
                    <p className="pf-card-sub">Lưu nhiều địa chỉ và chọn nhanh địa chỉ mặc định khi thanh toán.</p>
                  </div>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    onClick={() => setShowAddrForm((v) => !v)}
                  >
                    <Plus size={14} className="vfit-svg-visible" />
                    <span>{showAddrForm ? 'Đóng biểu mẫu' : 'Thêm địa chỉ'}</span>
                  </button>
                </div>

                {addresses.length > 0 ? (
                  <div className="pf-field" style={{ marginBottom: '1rem' }}>
                    <label className="pf-label" htmlFor="pf-default-addr-select">
                      Chọn địa chỉ mặc định
                    </label>
                    <select
                      id="pf-default-addr-select"
                      className="pf-select"
                      value={defaultAddrId}
                      disabled={addrBusy}
                      onChange={(e) => void handleSetDefaultAddress(e.target.value)}
                      data-testid="profile-default-address-select"
                    >
                      {addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.recipient_name} ({a.phone}) — {a.address_detail}, {a.ward}, {a.district}, {a.province}
                          {a.is_default ? ' [Mặc định]' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {showAddrForm ? (
                  <form
                    onSubmit={(e) => void handleCreateAddress(e)}
                    style={{
                      padding: '1rem',
                      borderRadius: '12px',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      marginBottom: '1rem',
                    }}
                  >
                    <div className="pf-grid-2" style={{ marginBottom: '0.75rem' }}>
                      <div className="pf-field">
                        <label className="pf-label">Người nhận</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="Nguyễn Văn A"
                          value={addrForm.recipient_name}
                          onChange={(e) => setAddrForm({ ...addrForm, recipient_name: e.target.value })}
                        />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">Số điện thoại</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="0901234567"
                          value={addrForm.phone}
                          onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                        />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">Tỉnh / Thành phố</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="TP. Hồ Chí Minh"
                          value={addrForm.province}
                          onChange={(e) => setAddrForm({ ...addrForm, province: e.target.value })}
                        />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">Quận / Huyện</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="Quận 1"
                          value={addrForm.district}
                          onChange={(e) => setAddrForm({ ...addrForm, district: e.target.value })}
                        />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">Phường / Xã</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="Phường Bến Nghé"
                          value={addrForm.ward}
                          onChange={(e) => setAddrForm({ ...addrForm, ward: e.target.value })}
                        />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">Địa chỉ chi tiết</label>
                        <input
                          className="pf-input"
                          required
                          placeholder="Số nhà, tên đường..."
                          value={addrForm.address_detail}
                          onChange={(e) => setAddrForm({ ...addrForm, address_detail: e.target.value })}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', color: '#334155', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={addrForm.is_default}
                          onChange={(e) => setAddrForm({ ...addrForm, is_default: e.target.checked })}
                        />
                        <span>Đặt làm địa chỉ mặc định</span>
                      </label>
                      <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={addrBusy}>
                        {addrBusy ? 'Đang lưu…' : 'Lưu địa chỉ'}
                      </button>
                    </div>
                  </form>
                ) : null}

                {addrLoading ? (
                  <p className="pf-card-sub">Đang tải địa chỉ…</p>
                ) : addresses.length === 0 ? (
                  <div className="pf-empty">Bạn chưa lưu địa chỉ giao hàng nào. Nhấn &ldquo;Thêm địa chỉ&rdquo; để bắt đầu.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {addresses.map((a) => (
                      <div key={a.id} className={`pf-addr-card${a.is_default ? ' is-default' : ''}`}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <strong style={{ color: '#0f172a', fontSize: '0.88rem' }}>{a.recipient_name}</strong>
                            <span style={{ color: '#64748b', fontSize: '0.82rem' }}>{a.phone}</span>
                            {a.is_default ? <span className="pf-badge pf-badge--blue">Mặc định</span> : null}
                          </div>
                          <div style={{ fontSize: '0.83rem', color: '#475569', marginTop: '0.25rem' }}>
                            {a.address_detail}, {a.ward}, {a.district}, {a.province}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--sm"
                          disabled={addrBusy}
                          onClick={() => setDeleteAddrId(a.id)}
                          title="Xóa địa chỉ"
                        >
                          <Trash2 size={14} className="vfit-svg-visible" color="#e11d48" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: CHANGE PASSWORD */}
          {activeTab === 'security' && (
            <form className="pf-card" onSubmit={(e) => void handleChangePassword(e)}>
              <div className="pf-card-head">
                <div>
                  <h2 className="pf-card-title">
                    <KeyRound size={18} className="vfit-svg-visible" />
                    <span>Đổi mật khẩu & Bảo mật</span>
                  </h2>
                  <p className="pf-card-sub">
                    {user.provider === 'google'
                      ? 'Tài khoản của bạn đăng nhập bằng Google OAuth.'
                      : 'Cập nhật mật khẩu định kỳ để bảo vệ tài khoản của bạn.'}
                  </p>
                </div>
              </div>

              {user.provider === 'google' ? (
                <div className="pf-empty">
                  Tài khoản Google không sử dụng mật khẩu nội bộ. Vui lòng quản lý bảo mật trực tiếp tại tài khoản Google của bạn.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem', maxWidth: 480 }}>
                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-cur-pw">Mật khẩu hiện tại</label>
                    <div className="pf-pw-wrap">
                      <input
                        id="pf-cur-pw"
                        type={showCurrentPw ? 'text' : 'password'}
                        className="pf-input"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                      />
                      <button type="button" className="pf-pw-toggle" onClick={() => setShowCurrentPw((v) => !v)}>
                        {showCurrentPw ? <EyeOff size={16} className="vfit-svg-visible" /> : <Eye size={16} className="vfit-svg-visible" />}
                      </button>
                    </div>
                  </div>

                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-new-pw">Mật khẩu mới</label>
                    <div className="pf-pw-wrap">
                      <input
                        id="pf-new-pw"
                        type={showNewPw ? 'text' : 'password'}
                        className="pf-input"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                      <button type="button" className="pf-pw-toggle" onClick={() => setShowNewPw((v) => !v)}>
                        {showNewPw ? <EyeOff size={16} className="vfit-svg-visible" /> : <Eye size={16} className="vfit-svg-visible" />}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem', fontSize: '0.78rem' }}>
                    {passwordRules.map((r) => (
                      <div key={r.label} style={{ color: r.ok ? '#059669' : '#94a3b8', fontWeight: r.ok ? 600 : 400 }}>
                        {r.ok ? '✓' : '○'} {r.label}
                      </div>
                    ))}
                  </div>

                  <div className="pf-field">
                    <label className="pf-label" htmlFor="pf-cf-pw">Xác nhận mật khẩu mới</label>
                    <div className="pf-pw-wrap">
                      <input
                        id="pf-cf-pw"
                        type={showConfirmPw ? 'text' : 'password'}
                        className="pf-input"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                      <button type="button" className="pf-pw-toggle" onClick={() => setShowConfirmPw((v) => !v)}>
                        {showConfirmPw ? <EyeOff size={16} className="vfit-svg-visible" /> : <Eye size={16} className="vfit-svg-visible" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <button type="submit" className="ds-btn ds-btn--primary" disabled={isSaving}>
                      <KeyRound size={15} className="vfit-svg-visible" />
                      <span>{isSaving ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}</span>
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}

          {/* TAB 3: MY ORDERS (FILTER + PAGINATION + REVIEW DELIVERED) */}
          {activeTab === 'orders' && (
            <div className="pf-card">
              <div className="pf-card-head">
                <div>
                  <h2 className="pf-card-title">
                    <Package size={18} className="vfit-svg-visible" />
                    <span>Đơn hàng của tôi ({ordersTotal})</span>
                  </h2>
                  <p className="pf-card-sub">Theo dõi trạng thái giao hàng và đánh giá sản phẩm sau khi nhận hàng.</p>
                </div>
              </div>

              <div className="pf-filter-pills" role="tablist" aria-label="Lọc trạng thái đơn hàng">
                {ORDER_STATUS_FILTERS.map((st) => (
                  <button
                    key={st.value || 'all'}
                    type="button"
                    className={`pf-pill${orderStatusFilter === st.value ? ' active' : ''}`}
                    onClick={() => {
                      setOrderStatusFilter(st.value);
                      setOrdersPage(1);
                    }}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {ordersLoading ? (
                <p className="pf-card-sub">Đang tải đơn hàng…</p>
              ) : orders.length === 0 ? (
                <div className="pf-empty">Không có đơn hàng nào khớp trạng thái đã chọn.</div>
              ) : (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                    {orders.map((ord) => {
                      const stMeta = ORDER_STATUS_BADGE[ord.order_status] ?? {
                        label: ord.order_status,
                        cls: 'pf-badge--neutral',
                      };
                      const reviewedIds = ord.reviewed_product_ids ?? [];
                      return (
                        <div key={ord.id} className="pf-order-card">
                          <div className="pf-order-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                              <strong style={{ color: '#0f172a', fontSize: '0.88rem' }}>{ord.order_number}</strong>
                              <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                                {new Date(ord.created_at).toLocaleString('vi-VN')}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span className={`pf-badge ${stMeta.cls}`}>{stMeta.label}</span>
                              <span className={`pf-badge ${ord.payment_status === 'paid' ? 'pf-badge--green' : 'pf-badge--neutral'}`}>
                                {ord.payment_status === 'paid' ? 'Đã thanh toán' : ord.payment_method === 'online' ? 'PayOS · Chờ TT' : 'COD'}
                              </span>
                            </div>
                          </div>

                          <div className="pf-order-items">
                            {ord.items.map((it) => {
                              const alreadyReviewed = Boolean(it.product_id && reviewedIds.includes(it.product_id));
                              const imgUrl = resolveProductImg(it.product_image);
                              return (
                                <div key={it.id} className="pf-order-item-row">
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.75rem',
                                      minWidth: 0,
                                      flex: 1,
                                      cursor: it.product_id && onOpenProductById ? 'pointer' : 'default',
                                    }}
                                    onClick={() => {
                                      if (it.product_id) onOpenProductById?.(it.product_id);
                                    }}
                                    title={it.product_id ? 'Xem chi tiết sản phẩm' : undefined}
                                  >
                                    <div
                                      style={{
                                        width: 48,
                                        height: 58,
                                        borderRadius: 9,
                                        overflow: 'hidden',
                                        border: '1px solid #e2e8f0',
                                        background: '#f8fafc',
                                        flexShrink: 0,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                      }}
                                    >
                                      {imgUrl ? (
                                        <img
                                          src={imgUrl}
                                          alt={it.product_name_snapshot}
                                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                        />
                                      ) : (
                                        <ShoppingBag size={18} color="#94a3b8" className="vfit-svg-visible" />
                                      )}
                                    </div>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 600, fontSize: '0.88rem', color: '#0f172a' }}>
                                        {it.product_name_snapshot}
                                      </div>
                                      <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.15rem' }}>
                                        Size {it.size_snapshot} · {it.color_snapshot} × {it.quantity}
                                      </div>
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                    <strong className="tabular-nums" style={{ fontSize: '0.87rem', color: '#0f172a' }}>
                                      {formatMoney(it.subtotal)}
                                    </strong>
                                    {ord.order_status === 'delivered' && it.product_id ? (
                                      alreadyReviewed ? (
                                        <span className="pf-badge pf-badge--green">Đã đánh giá ✓</span>
                                      ) : (
                                        <button
                                          type="button"
                                          className="ds-btn ds-btn--secondary ds-btn--sm"
                                          onClick={() => {
                                            setReviewTarget({
                                              orderId: ord.id,
                                              orderNumber: ord.order_number,
                                              productId: it.product_id!,
                                              productName: it.product_name_snapshot,
                                            });
                                            setReviewRating(5);
                                            setReviewComment('');
                                          }}
                                        >
                                          <Star size={13} className="vfit-svg-visible" color="#f59e0b" />
                                          <span>Đánh giá</span>
                                        </button>
                                      )
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="pf-order-foot" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                              <span style={{ color: '#64748b' }}>{ord.items.length} sản phẩm</span>
                              <span style={{ color: '#cbd5e1' }}>•</span>
                              <span style={{ color: '#64748b' }}>Tổng thanh toán:</span>
                              <strong className="tabular-nums" style={{ fontSize: '0.98rem', color: '#0f172a' }}>
                                {formatMoney(ord.total_amount)}
                              </strong>
                              <OrderAppliedVouchers order={ord} compact />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="ds-btn ds-btn--secondary ds-btn--sm"
                                onClick={() => setDetailOrder(ord)}
                              >
                                <Eye size={14} className="vfit-svg-visible" />
                                <span>{ord.order_status === 'delivered' ? 'Chi tiết & Đổi trả' : 'Chi tiết & Vận đơn'}</span>
                              </button>
                              {['pending', 'confirmed', 'packing'].includes(ord.order_status) &&
                              ord.payment_status !== 'paid' ? (
                                <button
                                  type="button"
                                  className="ds-btn ds-btn--danger ds-btn--sm"
                                  disabled={cancellingOrder}
                                  onClick={() => setCancelOrderTarget(ord)}
                                >
                                  Hủy đơn
                                </button>
                              ) : null}
                              {ord.payment_method === 'online' &&
                              ord.payment_status !== 'paid' &&
                              ord.order_status !== 'cancelled' ? (
                                <button
                                  type="button"
                                  className="ds-btn ds-btn--primary ds-btn--sm"
                                  disabled={payingOrderId === ord.id}
                                  onClick={() => void handleRetryPayOS(ord.id)}
                                >
                                  <CreditCard size={14} className="vfit-svg-visible" />
                                  <span>{payingOrderId === ord.id ? 'Đang mở PayOS…' : 'Thanh toán PayOS'}</span>
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {ordersTotalPages > 1 ? (
                    <div className="pf-pagination">
                      <span>
                        Trang {ordersPage} / {ordersTotalPages} ({ordersTotal} đơn hàng)
                      </span>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={ordersPage <= 1}
                          onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft size={14} className="vfit-svg-visible" />
                          <span>Trước</span>
                        </button>
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={ordersPage >= ordersTotalPages}
                          onClick={() => setOrdersPage((p) => Math.min(ordersTotalPages, p + 1))}
                        >
                          <span>Sau</span>
                          <ChevronRight size={14} className="vfit-svg-visible" />
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}

          {/* TAB 4: MY REVIEWS */}
          {activeTab === 'reviews' && (
            <div className="pf-card">
              <div className="pf-card-head">
                <div>
                  <h2 className="pf-card-title">
                    <MessageSquare size={18} className="vfit-svg-visible" />
                    <span>Bài đánh giá của tôi ({reviewsTotal})</span>
                  </h2>
                  <p className="pf-card-sub">Tất cả nhận xét bạn đã chia sẻ cho các sản phẩm đã mua.</p>
                </div>
              </div>

              {reviewsLoading ? (
                <p className="pf-card-sub">Đang tải bài đánh giá…</p>
              ) : myReviews.length === 0 ? (
                <div className="pf-empty">
                  Bạn chưa có bài đánh giá nào. Khi đơn hàng giao thành công, bạn có thể đánh giá sản phẩm trong mục &ldquo;Đơn hàng của tôi&rdquo;.
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                    {myReviews.map((rev) => (
                      <div
                        key={rev.id}
                        style={{
                          padding: '0.95rem 1.05rem',
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          background: '#ffffff',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <div>
                            <strong style={{ color: '#0f172a', fontSize: '0.9rem' }}>{rev.product_name}</strong>
                            <span style={{ fontSize: '0.78rem', color: '#64748b', marginLeft: '0.5rem' }}>
                              Đơn {rev.order_number}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                            {new Date(rev.created_at).toLocaleDateString('vi-VN')}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.2rem', marginTop: '0.35rem' }}>
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              size={14}
                              className="vfit-svg-visible"
                              fill={s <= rev.rating ? '#f59e0b' : 'none'}
                              color={s <= rev.rating ? '#f59e0b' : '#cbd5e1'}
                            />
                          ))}
                        </div>
                        {rev.comment ? (
                          <p style={{ margin: '0.5rem 0 0', fontSize: '0.86rem', color: '#334155', lineHeight: 1.5 }}>
                            {rev.comment}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {reviewsTotalPages > 1 ? (
                    <div className="pf-pagination">
                      <span>
                        Trang {reviewsPage} / {reviewsTotalPages}
                      </span>
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={reviewsPage <= 1}
                          onClick={() => setReviewsPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft size={14} className="vfit-svg-visible" />
                          <span>Trước</span>
                        </button>
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={reviewsPage >= reviewsTotalPages}
                          onClick={() => setReviewsPage((p) => Math.min(reviewsTotalPages, p + 1))}
                        >
                          <span>Sau</span>
                          <ChevronRight size={14} className="vfit-svg-visible" />
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Write Review Modal */}
      {reviewTarget ? (
        <div
          className="pf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Đánh giá sản phẩm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewTarget(null);
          }}
        >
          <div className="pf-modal">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', color: '#0f172a' }}>Đánh giá sản phẩm</h3>
                <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  {reviewTarget.productName} · {reviewTarget.orderNumber}
                </div>
              </div>
              <button type="button" className="adm-icon-btn" onClick={() => setReviewTarget(null)} aria-label="Đóng">
                <X size={16} className="vfit-svg-visible" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitReview(e)} style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label className="pf-label" style={{ display: 'block', marginBottom: '0.45rem' }}>
                  Mức độ hài lòng của bạn
                </label>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setReviewRating(star)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        padding: '0.2rem',
                      }}
                      aria-label={`${star} sao`}
                    >
                      <Star
                        size={28}
                        className="vfit-svg-visible"
                        fill={star <= reviewRating ? '#f59e0b' : 'none'}
                        color={star <= reviewRating ? '#f59e0b' : '#cbd5e1'}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-review-comment">Nhận xét chi tiết</label>
                <textarea
                  id="pf-review-comment"
                  className="pf-textarea"
                  rows={4}
                  maxLength={1500}
                  placeholder="Chia sẻ trải nghiệm về chất liệu, phom dáng, kích cỡ..."
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setReviewTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={reviewSubmitting}>
                  {reviewSubmitting ? 'Đang gửi…' : 'Gửi đánh giá'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {/* Order Detail, Shipment Tracking & Return Modal */}
      {detailOrder ? (
        <div
          className="pf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết đơn ${detailOrder.order_number}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailOrder(null);
          }}
        >
          <div className="pf-modal" style={{ maxWidth: 680, maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', color: '#0f172a' }}>Đơn {detailOrder.order_number}</h3>
                <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Đặt lúc {new Date(detailOrder.created_at).toLocaleString('vi-VN')} · Tổng {formatMoney(detailOrder.total_amount)}
                </div>
              </div>
              <button type="button" className="adm-icon-btn" onClick={() => setDetailOrder(null)} aria-label="Đóng">
                <X size={16} className="vfit-svg-visible" />
              </button>
            </div>
            <div style={{ padding: '1.15rem 1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <OrderAppliedVouchers order={detailOrder} />
              <div style={{ padding: '0.85rem 1rem', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.84rem', color: '#334155' }}>
                <strong style={{ color: '#0f172a', display: 'block', marginBottom: '0.25rem' }}>Địa chỉ giao hàng</strong>
                <div>
                  {detailOrder.shipping_address_snapshot.recipient_name} · {detailOrder.shipping_address_snapshot.phone}
                </div>
                <div>
                  {detailOrder.shipping_address_snapshot.address_detail}, {detailOrder.shipping_address_snapshot.ward},{' '}
                  {detailOrder.shipping_address_snapshot.district}, {detailOrder.shipping_address_snapshot.province}
                </div>
                {detailOrder.customer_note ? (
                  <div style={{ marginTop: '0.35rem', color: '#64748b' }}>Ghi chú: {detailOrder.customer_note}</div>
                ) : null}
              </div>

              <ShipmentPanel key={detailOrder.id} orderId={detailOrder.id} orderStatus={detailOrder.order_status} />

              {detailOrder.order_status === 'delivered' ? (
                <ReturnPanel key={`pf-return-${detailOrder.id}`} order={detailOrder} />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(cancelOrderTarget)}
        title="Hủy đơn hàng này?"
        description={
          cancelOrderTarget
            ? `Đơn hàng ${cancelOrderTarget.order_number} sẽ bị hủy và tồn kho sẽ được hoàn trả lại hệ thống.`
            : ''
        }
        confirmLabel="Xác nhận hủy đơn"
        tone="danger"
        busy={cancellingOrder}
        onCancel={() => setCancelOrderTarget(null)}
        onConfirm={() => {
          if (cancelOrderTarget) void handleCancelOrder(cancelOrderTarget);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteAddrId)}
        title="Xóa địa chỉ giao hàng?"
        description="Địa chỉ này sẽ bị xóa khỏi danh sách địa chỉ đã lưu của bạn."
        confirmLabel="Xóa địa chỉ"
        tone="danger"
        busy={addrBusy}
        onCancel={() => setDeleteAddrId(null)}
        onConfirm={() => {
          if (deleteAddrId) void handleDeleteAddress(deleteAddrId);
        }}
      />
    </div>
  );
};
