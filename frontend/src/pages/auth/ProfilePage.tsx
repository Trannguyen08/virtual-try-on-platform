import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, KeyRound, Package, Ruler, Save, ShieldCheck, ShoppingBag, User as UserIcon } from 'lucide-react';
import { BodyProfile } from '../../api/authTypes';
import { Avatar } from '../../components/ui/Avatar';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../hooks/useAuth';

interface ProfilePageProps {
  onNavigateHome: () => void;
  onNavigateAuth: () => void;
  onNavigateOrders?: () => void;
  onNavigateCart?: () => void;
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  onNavigateHome,
  onNavigateAuth,
  onNavigateOrders,
  onNavigateCart,
}) => {
  const { user, isAuthenticated, updateProfile, changePassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'profile' | 'security'>(() =>
    window.location.pathname.replace(/\/+$/, '') === '/profile/security' ? 'security' : 'profile',
  );

  useEffect(() => {
    const onPopState = () => {
      if (!window.location.pathname.startsWith('/profile')) return;
      setActiveTab(
        window.location.pathname.replace(/\/+$/, '') === '/profile/security' ? 'security' : 'profile',
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selectProfileTab = (tab: 'profile' | 'security') => {
    setActiveTab(tab);
    const nextPath = tab === 'security' ? '/profile/security' : '/profile';
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  };
  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [chestCm, setChestCm] = useState('');
  const [waistCm, setWaistCm] = useState('');
  const [hipCm, setHipCm] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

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
      <div className="vfit-account-page">
        <div className="vfit-account-container">
          <div className="vfit-account-panel" style={{ textAlign: 'center', maxWidth: 480, margin: '2rem auto' }}>
            <h1 className="vfit-account-section-title">Bạn chưa đăng nhập</h1>
            <p className="vfit-account-section-sub">
              Vui lòng đăng nhập để quản lý hồ sơ cá nhân, số đo cơ thể 3D và mật khẩu.
            </p>
            <button type="button" className="vfit-btn-primary" onClick={onNavigateAuth}>
              ĐI TỚI ĐĂNG NHẬP
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isLoading) return;

    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      showToast('Họ và tên phải có ít nhất 2 ký tự.', 'error', 4000);
      return;
    }

    const bodyProfile: BodyProfile = {
      height_cm: parseOptionalNumber(heightCm),
      weight_kg: parseOptionalNumber(weightKg),
      chest_cm: parseOptionalNumber(chestCm),
      waist_cm: parseOptionalNumber(waistCm),
      hip_cm: parseOptionalNumber(hipCm),
    };
    const hasAnyMeasurement = Object.values(bodyProfile).some((v) => v !== null);

    setIsSaving(true);
    try {
      await updateProfile({
        full_name: cleanName,
        avatar_url: avatarUrl.trim() || null,
        body_profile: hasAnyMeasurement ? bodyProfile : null,
      });
    } catch {
      // Toast handled by AuthContext
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isLoading) return;

    if (!currentPassword || !newPassword || !confirmPassword) {
      showToast('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.', 'error', 4000);
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Mật khẩu mới xác nhận không khớp.', 'error', 4000);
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
      // Toast handled by AuthContext
    } finally {
      setIsSaving(false);
    }
  };

  const canChangePassword = user.hasPassword !== false;

  return (
    <div className="vfit-account-page">
      <div className="vfit-account-container">
        {/* Hero Summary */}
        <div className="vfit-account-hero-card">
          <div className="vfit-account-identity">
            <Avatar src={avatarUrl.trim() || user.avatarUrl} name={user.name} size={68} />
            <div>
              <h1 className="vfit-account-name">{user.name}</h1>
              <div className="vfit-account-email">{user.email}</div>
              <div className="vfit-badge-row">
                <span className={`vfit-pill-badge ${user.role === 'admin' ? 'vfit-pill-navy' : 'vfit-pill-indigo'}`}>
                  <ShieldCheck className="vfit-svg-visible" size={13} />
                  <span>{user.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}</span>
                </span>
                <span className="vfit-pill-badge vfit-pill-success">
                  {user.provider === 'google' ? 'Google OAuth' : 'Email đã xác thực'}
                </span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {onNavigateOrders ? (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={onNavigateOrders}
              >
                <Package size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Đơn hàng của tôi</span>
              </button>
            ) : null}
            {onNavigateCart ? (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={onNavigateCart}
              >
                <ShoppingBag size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Giỏ hàng</span>
              </button>
            ) : null}
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--sm"
              onClick={onNavigateHome}
            >
              Về trang chủ
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="vfit-account-tabs">
          <button
            type="button"
            className={`vfit-account-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => selectProfileTab('profile')}
            data-testid="profile-tab-info"
          >
            <UserIcon className="vfit-svg-visible" size={16} />
            <span>Hồ sơ & Số đo 3D</span>
          </button>
          <button
            type="button"
            className={`vfit-account-tab-btn ${activeTab === 'security' ? 'active' : ''}`}
            onClick={() => selectProfileTab('security')}
            data-testid="profile-tab-security"
          >
            <KeyRound className="vfit-svg-visible" size={16} />
            <span>Đổi mật khẩu & Bảo mật</span>
          </button>
        </div>

        {/* Tab 1: Profile & Body Measurements */}
        {activeTab === 'profile' && (
          <form className="vfit-account-panel" onSubmit={handleSaveProfile} autoComplete="off" noValidate>
            <h2 className="vfit-account-section-title">Thông tin cá nhân</h2>
            <p className="vfit-account-section-sub">
              Cập nhật tên hiển thị, ảnh đại diện và số đo mặc định dùng cho Phòng thử đồ 3D.
            </p>

            <div className="vfit-form-grid-2">
              <div className="vfit-input-group">
                <label className="vfit-input-label" htmlFor="profile-fullname">
                  Họ và tên
                </label>
                <input
                  id="profile-fullname"
                  type="text"
                  className="vfit-input-field"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  autoComplete="one-time-code"
                />
              </div>

              <div className="vfit-input-group">
                <label className="vfit-input-label" htmlFor="profile-avatar-url">
                  URL ảnh đại diện (tùy chọn)
                </label>
                <input
                  id="profile-avatar-url"
                  type="text"
                  className="vfit-input-field"
                  placeholder="https://..."
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  autoComplete="one-time-code"
                />
              </div>
            </div>

            <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--vfit-surface-container)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <Ruler className="vfit-svg-visible" size={18} color="#080a61" />
                <h3 className="vfit-account-section-title" style={{ margin: 0, fontSize: '1.02rem' }}>
                  Số đo cơ thể mặc định (cm / kg)
                </h3>
              </div>
              <p className="vfit-account-section-sub">
                Lưu sẵn thông số nhân trắc học để AI gợi ý size nhanh hơn.
              </p>

              <div className="vfit-form-grid-3">
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="body-height">Chiều cao (cm)</label>
                  <input
                    id="body-height"
                    type="number"
                    step="0.5"
                    min="100"
                    max="250"
                    className="vfit-input-field"
                    placeholder="170"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                  />
                </div>
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="body-weight">Cân nặng (kg)</label>
                  <input
                    id="body-weight"
                    type="number"
                    step="0.5"
                    min="25"
                    max="250"
                    className="vfit-input-field"
                    placeholder="62"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                  />
                </div>
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="body-chest">Vòng ngực (cm)</label>
                  <input
                    id="body-chest"
                    type="number"
                    step="0.5"
                    min="50"
                    max="180"
                    className="vfit-input-field"
                    placeholder="90"
                    value={chestCm}
                    onChange={(e) => setChestCm(e.target.value)}
                  />
                </div>
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="body-waist">Vòng eo (cm)</label>
                  <input
                    id="body-waist"
                    type="number"
                    step="0.5"
                    min="40"
                    max="180"
                    className="vfit-input-field"
                    placeholder="74"
                    value={waistCm}
                    onChange={(e) => setWaistCm(e.target.value)}
                  />
                </div>
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="body-hip">Vòng hông (cm)</label>
                  <input
                    id="body-hip"
                    type="number"
                    step="0.5"
                    min="50"
                    max="190"
                    className="vfit-input-field"
                    placeholder="92"
                    value={hipCm}
                    onChange={(e) => setHipCm(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div style={{ marginTop: '1.5rem', maxWidth: 260 }}>
              <button
                type="submit"
                className="vfit-btn-primary"
                disabled={isSaving || isLoading}
                data-testid="save-profile-btn"
              >
                {isSaving ? (
                  <div className="vfit-spinner" />
                ) : (
                  <>
                    <Save className="vfit-svg-visible" size={17} />
                    <span>LƯU HỒ SƠ</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: Change Password */}
        {activeTab === 'security' && (
          <div className="vfit-account-panel">
            <h2 className="vfit-account-section-title">Đổi mật khẩu</h2>
            <p className="vfit-account-section-sub">
              Sau khi đổi mật khẩu, toàn bộ các phiên đăng nhập trên thiết bị khác sẽ tự động bị thu hồi.
            </p>

            {!canChangePassword ? (
              <div className="vfit-google-info-box">
                Tài khoản này sử dụng <strong>Đăng nhập với Google</strong> và không dùng mật khẩu riêng.
                Mọi bảo mật đăng nhập (2FA, mật khẩu) được quản lý trực tiếp bởi Google Account của bạn.
              </div>
            ) : (
              <form
                onSubmit={handleChangePassword}
                autoComplete="off"
                noValidate
                style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: '1rem' }}
              >
                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="cp-current">
                    Mật khẩu hiện tại
                  </label>
                  <div className="vfit-input-wrapper">
                    <input
                      id="cp-current"
                      name="current-password"
                      type={showCurrentPw ? 'text' : 'password'}
                      className="vfit-input-field"
                      placeholder="Nhập mật khẩu hiện tại…"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                      spellCheck={false}
                      required
                    />
                    <button
                      type="button"
                      className="vfit-password-toggle"
                      onClick={() => setShowCurrentPw((p) => !p)}
                      aria-label={showCurrentPw ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                    >
                      {showCurrentPw ? (
                        <EyeOff className="vfit-svg-visible" size={18} />
                      ) : (
                        <Eye className="vfit-svg-visible" size={18} />
                      )}
                    </button>
                  </div>
                </div>

                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="cp-new">
                    Mật khẩu mới
                  </label>
                  <div className="vfit-input-wrapper">
                    <input
                      id="cp-new"
                      name="new-password"
                      type={showNewPw ? 'text' : 'password'}
                      className="vfit-input-field"
                      placeholder="Nhập mật khẩu mới…"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                      spellCheck={false}
                      required
                    />
                    <button
                      type="button"
                      className="vfit-password-toggle"
                      onClick={() => setShowNewPw((p) => !p)}
                      aria-label={showNewPw ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                    >
                      {showNewPw ? (
                        <EyeOff className="vfit-svg-visible" size={18} />
                      ) : (
                        <Eye className="vfit-svg-visible" size={18} />
                      )}
                    </button>
                  </div>
                  {newPassword.length > 0 && (
                    <ul className="vfit-password-rules vfit-password-rules-2col">
                      {passwordRules.map((rule) => (
                        <li key={rule.label} className={rule.ok ? 'ok' : 'pending'}>
                          <span>{rule.ok ? '✓' : '•'}</span>
                          <span>{rule.label}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="vfit-input-group">
                  <label className="vfit-input-label" htmlFor="cp-confirm">
                    Xác nhận mật khẩu mới
                  </label>
                  <div className="vfit-input-wrapper">
                    <input
                      id="cp-confirm"
                      name="confirm-password"
                      type={showConfirmPw ? 'text' : 'password'}
                      className="vfit-input-field"
                      placeholder="Nhập lại mật khẩu mới…"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      spellCheck={false}
                      required
                    />
                    <button
                      type="button"
                      className="vfit-password-toggle"
                      onClick={() => setShowConfirmPw((p) => !p)}
                      aria-label={showConfirmPw ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'}
                    >
                      {showConfirmPw ? (
                        <EyeOff className="vfit-svg-visible" size={18} />
                      ) : (
                        <Eye className="vfit-svg-visible" size={18} />
                      )}
                    </button>
                  </div>
                </div>

                <div style={{ maxWidth: 260, marginTop: '0.25rem' }}>
                  <button
                    type="submit"
                    className="vfit-btn-primary"
                    disabled={isSaving || isLoading}
                    data-testid="change-password-btn"
                  >
                    {isSaving ? <div className="vfit-spinner" /> : <span>CẬP NHẬT MẬT KHẨU</span>}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
