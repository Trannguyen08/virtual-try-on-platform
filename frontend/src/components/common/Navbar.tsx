import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

export type AppTab = 'home' | 'catalog' | 'try-on' | 'ar-tryon' | 'model' | 'garment-3d' | 'history' | 'auth' | 'profile' | 'admin' | 'cart' | 'checkout' | 'orders';

interface NavbarProps {
  currentTab: AppTab;
  onNavigate: (tab: AppTab) => void;
  onOpenTryOn: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentTab, onNavigate, onOpenTryOn }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = (tab: AppTab) => {
    onNavigate(tab);
    setMenuOpen(false);
  };

  return (
    <header className="vfit-navbar">
      {/* Brand Logo */}
      <button type="button" className="vfit-nav-brand" onClick={() => navigate('home')} aria-label="Về trang chủ">
        <div className="vfit-brand-logo-icon">V</div>
        <span className="vfit-brand-logo-text">AI TRY-ON</span>
      </button>

      {/* Nav Menu */}
      <nav id="vfit-primary-nav" className={`vfit-nav-links${menuOpen ? ' open' : ''}`}>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'home' ? 'active' : ''}`}
          onClick={() => navigate('home')}
        >
          Trang chủ
        </button>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'catalog' ? 'active' : ''}`}
          onClick={() => navigate('catalog')}
        >
          Sản phẩm
        </button>
        <button type="button" className={`vfit-nav-item ${currentTab === 'cart' ? 'active' : ''}`} onClick={() => navigate('cart')}>Giỏ hàng</button>
        <button type="button" className={`vfit-nav-item ${currentTab === 'orders' ? 'active' : ''}`} onClick={() => navigate('orders')}>Đơn hàng</button>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'try-on' ? 'active' : ''}`}
          onClick={() => navigate('try-on')}
        >
          Phòng thử đồ 3D
        </button>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'ar-tryon' ? 'active' : ''}`}
          onClick={() => navigate('ar-tryon')}
          style={{
            position: 'relative',
            color: currentTab === 'ar-tryon' ? '#00f0ff' : undefined,
          }}
        >
          <span style={{ marginRight: '4px' }}>📸</span> Gương AR Live
        </button>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'model' ? 'active' : ''}`}
          onClick={() => navigate('model')}
        >
          Tạo Model 3D
        </button>
        <button
          type="button"
          className={`vfit-nav-item ${currentTab === 'history' ? 'active' : ''}`}
          onClick={() => navigate('history')}
        >
          Lịch sử thử
        </button>
      </nav>

      {/* Actions */}
      <div className="vfit-nav-actions">
        <button
          type="button"
          className="vfit-mobile-menu-toggle"
          aria-controls="vfit-primary-nav"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          Menu
        </button>
        {/* Wishlist */}
        <button
          type="button"
          className="vfit-icon-btn"
          title="Danh sách yêu thích"
          aria-label="Wishlist"
        >
          <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
          <span className="vfit-badge-count">3</span>
        </button>

        {/* Start Try-On Primary Button */}
        <button
          type="button"
          className="vfit-btn-primary vfit-nav-tryon-button"
          style={{ height: '2.65rem', padding: '0 1.25rem', marginTop: 0, fontSize: '0.85rem' }}
          onClick={onOpenTryOn}
        >
          <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
          </svg>
          <span>THỬ ĐỒ NGAY</span>
        </button>

        {/* Auth profile avatar or login trigger */}
        {isAuthenticated && user ? (
          <div className="vfit-nav-user-box">
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="vfit-nav-profile-trigger"
              title="Mở hồ sơ cá nhân & đổi mật khẩu"
              data-testid="navbar-profile-btn"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <img
                src={user.avatarUrl || undefined}
                alt={user.name}
                className="vfit-nav-user-avatar"
              />
              <div className="vfit-nav-user-meta">
                <span className="vfit-nav-user-greeting">Xin chào</span>
                <span className="vfit-nav-user-name">{user.name}</span>
              </div>
            </button>
            {user.role === 'admin' && (
              <button
                type="button"
                className="vfit-mini-btn"
                onClick={() => navigate('admin')}
                data-testid="navbar-admin-btn"
                style={{
                  borderRadius: '9999px',
                  padding: '0.35rem 0.75rem',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                Quản trị
              </button>
            )}
            <button
              type="button"
              className="vfit-nav-logout-icon-btn"
              onClick={logout}
              title="Đăng xuất"
              aria-label="Đăng xuất"
              data-testid="navbar-logout-btn"
            >
              <LogOut className="vfit-svg-visible" size={18} strokeWidth={2.1} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="vfit-nav-login-btn"
            onClick={() => navigate('auth')}
            data-testid="navbar-login-btn"
          >
            Đăng nhập
          </button>
        )}
      </div>
    </header>
  );
};
