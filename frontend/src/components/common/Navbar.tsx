import React, { useEffect, useState } from 'react';
import {
  Camera,
  Heart,
  History,
  LogOut,
  Menu,
  Package,
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { cartApi } from '../../api/shoppingApi';
import { useAuth } from '../../hooks/useAuth';
import { CART_UPDATED_EVENT } from '../../services/cartEvents';
import { favoriteStorage } from '../../services/favoriteStorage';
import { Avatar } from '../ui/Avatar';

export type AppTab =
  | 'home'
  | 'catalog'
  | 'favorites'
  | 'try-on'
  | 'ar-tryon'
  | 'model'
  | 'history'
  | 'auth'
  | 'profile'
  | 'admin'
  | 'cart'
  | 'checkout'
  | 'orders';

interface NavbarProps {
  currentTab: AppTab;
  onNavigate: (tab: AppTab) => void;
  onOpenTryOn: () => void;
  onSearchCatalog?: (query: string) => void;
}

const PRIMARY_NAV: { tab: AppTab; label: string }[] = [
  { tab: 'home', label: 'Trang chủ' },
  { tab: 'catalog', label: 'Sản phẩm' },
  { tab: 'try-on', label: 'Thử đồ 3D' },
  { tab: 'ar-tryon', label: 'Gương AR' },
  { tab: 'model', label: 'Tạo Model' },
  { tab: 'history', label: 'Lịch sử' },
];

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onNavigate,
  onOpenTryOn,
  onSearchCatalog,
}) => {
  const { user, isAuthenticated, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [cartCount, setCartCount] = useState(0);
  const [favCount, setFavCount] = useState(() => favoriteStorage.getFavorites().length);

  useEffect(() => {
    return favoriteStorage.subscribe(() => {
      setFavCount(favoriteStorage.getFavorites().length);
    });
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setCartCount(0);
      return;
    }
    let active = true;
    const syncCartCount = () => {
      cartApi
        .get()
        .then((cart) => {
          if (!active) return;
          const total = cart.items.reduce((sum, item) => sum + item.quantity, 0);
          setCartCount(total);
        })
        .catch(() => {
          // Keep last known count on transient failure.
        });
    };
    syncCartCount();

    const onCartEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ totalQuantity?: number }>).detail;
      if (typeof detail?.totalQuantity === 'number') {
        setCartCount(detail.totalQuantity);
      } else {
        syncCartCount();
      }
    };
    window.addEventListener(CART_UPDATED_EVENT, onCartEvent);
    return () => {
      active = false;
      window.removeEventListener(CART_UPDATED_EVENT, onCartEvent);
    };
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const navigate = (tab: AppTab) => {
    onNavigate(tab);
    setMenuOpen(false);
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = searchValue.trim();
    if (onSearchCatalog) {
      onSearchCatalog(trimmed);
    } else {
      navigate('catalog');
    }
    setMenuOpen(false);
  };

  return (
    <>
      <header className="ds-header">
        <div className="ds-header-inner">
          <button
            type="button"
            className="ds-brand"
            onClick={() => navigate('home')}
            aria-label="AI TRY-ON — Về trang chủ"
          >
            <span className="ds-brand-mark" aria-hidden="true">V</span>
            <span className="ds-brand-text" translate="no">AI TRY-ON</span>
          </button>

          <nav className="ds-nav" aria-label="Điều hướng chính">
            {PRIMARY_NAV.map((item) => (
              <button
                key={item.tab}
                type="button"
                className={`ds-nav-link ${currentTab === item.tab ? 'is-active' : ''}`}
                aria-current={currentTab === item.tab ? 'page' : undefined}
                onClick={() => navigate(item.tab)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <form
            className="ds-header-search"
            role="search"
            onSubmit={handleSearchSubmit}
          >
            <Search size={15} strokeWidth={1.75} className="ds-header-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="ds-header-search-input"
              placeholder="Tìm áo, quần, thương hiệu…"
              aria-label="Tìm kiếm sản phẩm"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
            />
          </form>

          <div className="ds-header-actions">
            <button
              type="button"
              className="ds-icon-btn"
              title="Danh sách yêu thích"
              aria-label={`Danh sách yêu thích (${favCount} sản phẩm)`}
              onClick={() => navigate('favorites')}
            >
              <Heart size={19} strokeWidth={1.75} aria-hidden="true" />
              {favCount > 0 ? <span className="ds-count-badge">{favCount > 99 ? '99+' : favCount}</span> : null}
            </button>

            <button
              type="button"
              className="ds-icon-btn"
              title="Giỏ hàng"
              aria-label={cartCount > 0 ? `Giỏ hàng (${cartCount} sản phẩm)` : 'Giỏ hàng'}
              aria-current={currentTab === 'cart' ? 'page' : undefined}
              onClick={() => navigate('cart')}
            >
              <ShoppingBag size={19} strokeWidth={1.75} aria-hidden="true" />
              {cartCount > 0 ? <span className="ds-count-badge">{cartCount > 99 ? '99+' : cartCount}</span> : null}
            </button>

            <button
              type="button"
              className="ds-icon-btn"
              title="Đơn hàng của tôi"
              aria-label="Đơn hàng của tôi"
              aria-current={currentTab === 'orders' ? 'page' : undefined}
              onClick={() => navigate('orders')}
            >
              <Package size={19} strokeWidth={1.75} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="ds-btn ds-btn--primary ds-btn--sm ds-header-tryon-cta"
              onClick={onOpenTryOn}
            >
              <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Thử đồ ngay</span>
            </button>

            {isAuthenticated && user ? (
              <div className="ds-user-cluster">
                <button
                  type="button"
                  onClick={() => navigate('profile')}
                  className="ds-profile-btn"
                  title="Hồ sơ cá nhân & bảo mật"
                  data-testid="navbar-profile-btn"
                >
                  <Avatar src={user.avatarUrl} name={user.name} size={32} />
                  <span className="ds-profile-name">{user.name}</span>
                </button>
                {user.role === 'admin' ? (
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm ds-admin-pill"
                    onClick={() => navigate('admin')}
                    data-testid="navbar-admin-btn"
                  >
                    <Shield size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>Quản trị</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ds-icon-btn"
                  onClick={logout}
                  title="Đăng xuất"
                  aria-label="Đăng xuất"
                  data-testid="navbar-logout-btn"
                >
                  <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => navigate('auth')}
                data-testid="navbar-login-btn"
              >
                Đăng nhập
              </button>
            )}

            <button
              type="button"
              className="ds-icon-btn ds-mobile-toggle"
              aria-controls="ds-mobile-drawer"
              aria-expanded={menuOpen}
              aria-label="Mở menu điều hướng"
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {menuOpen ? (
        <>
          <div
            className="ds-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
          />
          <aside
            id="ds-mobile-drawer"
            className="ds-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menu điều hướng"
          >
            <div className="ds-drawer-header">
              <span className="ds-brand-text" translate="no">AI TRY-ON</span>
              <button
                type="button"
                className="ds-icon-btn"
                onClick={() => setMenuOpen(false)}
                aria-label="Đóng menu"
              >
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="ds-drawer-body">
              <form role="search" onSubmit={handleSearchSubmit}>
                <div className="ds-field">
                  <label htmlFor="mobile-nav-search" className="ds-label">
                    Tìm kiếm sản phẩm
                  </label>
                  <input
                    id="mobile-nav-search"
                    type="search"
                    className="ds-input"
                    placeholder="Tên sản phẩm, thương hiệu…"
                    value={searchValue}
                    onChange={(event) => setSearchValue(event.target.value)}
                  />
                </div>
              </form>

              <div>
                <p className="ds-drawer-section-title">Mua sắm</p>
                <div className="ds-drawer-list">
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'home' ? 'is-active' : ''}`}
                    onClick={() => navigate('home')}
                  >
                    <span className="ds-drawer-item-left">Trang chủ</span>
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'catalog' ? 'is-active' : ''}`}
                    onClick={() => navigate('catalog')}
                  >
                    <span className="ds-drawer-item-left">Danh mục sản phẩm</span>
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'cart' ? 'is-active' : ''}`}
                    onClick={() => navigate('cart')}
                  >
                    <span className="ds-drawer-item-left">
                      <ShoppingBag size={17} strokeWidth={1.75} aria-hidden="true" />
                      Giỏ hàng
                    </span>
                    {cartCount > 0 ? <span className="ds-badge ds-badge--accent">{cartCount}</span> : null}
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'orders' ? 'is-active' : ''}`}
                    onClick={() => navigate('orders')}
                  >
                    <span className="ds-drawer-item-left">
                      <Package size={17} strokeWidth={1.75} aria-hidden="true" />
                      Đơn hàng của tôi
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <p className="ds-drawer-section-title">Phòng thử đồ thông minh</p>
                <div className="ds-drawer-list">
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'try-on' ? 'is-active' : ''}`}
                    onClick={() => navigate('try-on')}
                  >
                    <span className="ds-drawer-item-left">
                      <Sparkles size={17} strokeWidth={1.75} aria-hidden="true" />
                      Phòng thử đồ 3D
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'ar-tryon' ? 'is-active' : ''}`}
                    onClick={() => navigate('ar-tryon')}
                  >
                    <span className="ds-drawer-item-left">
                      <Camera size={17} strokeWidth={1.75} aria-hidden="true" />
                      Gương AR Live
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'model' ? 'is-active' : ''}`}
                    onClick={() => navigate('model')}
                  >
                    <span className="ds-drawer-item-left">
                      <User size={17} strokeWidth={1.75} aria-hidden="true" />
                      Tạo Model 3D
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`ds-drawer-item ${currentTab === 'history' ? 'is-active' : ''}`}
                    onClick={() => navigate('history')}
                  >
                    <span className="ds-drawer-item-left">
                      <History size={17} strokeWidth={1.75} aria-hidden="true" />
                      Lịch sử thử đồ
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="ds-drawer-footer">
              {isAuthenticated && user ? (
                <>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--full"
                    onClick={() => navigate('profile')}
                  >
                    Hồ sơ cá nhân ({user.name})
                  </button>
                  {user.role === 'admin' ? (
                    <button
                      type="button"
                      className="ds-btn ds-btn--accent ds-btn--full"
                      onClick={() => navigate('admin')}
                    >
                      Trang Quản trị
                    </button>
                  ) : null}
                </>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--full"
                  onClick={() => navigate('auth')}
                >
                  Đăng nhập / Đăng ký
                </button>
              )}
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
};
