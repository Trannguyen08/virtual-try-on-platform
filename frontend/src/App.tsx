import React, { Suspense, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { normalizeLegacyMoney } from './api/money';
import { Footer } from './components/common/Footer';
import { AppTab, Navbar } from './components/common/Navbar';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastContainer } from './components/common/ToastContainer';
import { ProductDetailModal } from './components/catalog/ProductDetailModal';
import { VoucherAnnouncementBar } from './components/commerce/VoucherAnnouncementBar';
import { ShimejiCompanion } from './components/chat/ShimejiCompanion';
import { favoriteStorage } from './services/favoriteStorage';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { useGarmentProducts } from './hooks/useGarmentProducts';
import { ToastProvider } from './context/ToastContext';
import { MOCK_PRODUCTS, Product } from './data/mockProducts';
import { TryOnHistoryItem } from './data/mockHistory';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ProfilePage } from './pages/auth/ProfilePage';
import { ReturnConfirmRefundPage } from './pages/commerce/ReturnConfirmRefundPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { VerifyOtpPage } from './pages/auth/VerifyOtpPage';
import { CatalogPage } from './pages/catalog/CatalogPage';
import { HomePage } from './pages/home/HomePage';
import { HistoryPage } from './pages/history/HistoryPage';
import { CommercePage } from './pages/commerce/CommercePage';

import './styles/tokens.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/auth.css';
import './styles/account.css';
import './styles/admin.css';
import './styles/toast.css';
import './styles/home.css';
import './styles/tryon.css';
import './styles/history.css';
import './styles/productDetail.css';
import './styles/layout.css';

const AdminPage = React.lazy(() =>
  import('./pages/admin/AdminPage').then((mod) => ({ default: mod.AdminPage }))
);
const OutfitTryOnPage = React.lazy(() =>
  import('./pages/tryon/OutfitTryOnPage').then((mod) => ({ default: mod.OutfitTryOnPage }))
);
const ModelBuilderPage = React.lazy(() =>
  import('./pages/model/ModelBuilderPage').then((mod) => ({ default: mod.ModelBuilderPage }))
);
const ArLiveTryOnPage = React.lazy(() =>
  import('./pages/ar/ArLiveTryOnPage').then((mod) => ({ default: mod.ArLiveTryOnPage }))
);

const TAB_PATHS: Record<AppTab, string> = {
  home: '/',
  catalog: '/catalog',
  favorites: '/favorites',
  'try-on': '/try-on',
  'ar-tryon': '/ar-tryon',
  model: '/model',
  history: '/history',
  auth: '/auth',
  profile: '/profile',
  admin: '/admin',
  cart: '/cart',
  checkout: '/checkout',
  orders: '/orders',
};

type AuthView = 'login' | 'register' | 'verify-otp' | 'forgot-password';

const AUTH_PATHS: Record<AuthView, string> = {
  login: '/login',
  register: '/register',
  'verify-otp': '/verify-otp',
  'forgot-password': '/forgot-password',
};

const authViewFromPath = (): AuthView => {
  const path = window.location.pathname;
  const match = (Object.entries(AUTH_PATHS) as [AuthView, string][]).find(([, p]) => p === path);
  return match?.[0] ?? 'login';
};

const tabFromPath = (): AppTab => {
  const path = window.location.pathname;
  if (path === '/favorites') return 'catalog';
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin';
  if (path === '/profile' || path.startsWith('/profile/')) return 'profile';
  if (Object.values(AUTH_PATHS).includes(path)) return 'auth';
  const entry = (Object.entries(TAB_PATHS) as [AppTab, string][]).find(([, p]) => p === path);
  return entry?.[0] ?? 'home';
};

const RouteFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="vfit-page-fallback" role="status" aria-live="polite">
    <div className="ds-skeleton" style={{ width: '160px', height: '14px' }} />
    <span>{label}</span>
  </div>
);

const MainContent: React.FC = () => {
  const { user: activeUser } = useAuth();
  const { products: liveCatalogProducts } = useGarmentProducts();
  const [currentTab, setCurrentTab] = useState<AppTab>(tabFromPath);
  const [authView, setAuthView] = useState<AuthView>(authViewFromPath);
  const [pendingOtpEmail, setPendingOtpEmail] = useState<string>('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedSize, setSelectedSize] = useState<string | undefined>();
  const [modalProduct, setModalProduct] = useState<Product | null>(null);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState<string>('');

  useEffect(() => {
    if (activeUser) {
      void favoriteStorage.syncFromServer();
    } else {
      favoriteStorage.clear();
    }
  }, [activeUser]);

  useEffect(() => {
    const onPopState = () => {
      setCurrentTab(tabFromPath());
      setAuthView(authViewFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (tab: AppTab) => {
    if (tab === 'favorites') {
      if (window.location.pathname !== '/favorites') {
        window.history.pushState(null, '', '/favorites');
      }
      setCurrentTab('catalog');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (tab === 'orders') {
      if (window.location.pathname !== '/profile/orders') {
        window.history.pushState(null, '', '/profile/orders');
      }
      setCurrentTab('profile');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (tab === 'auth') {
      setAuthView('login');
      setPendingOtpEmail('');
    }
    setCurrentTab(tab);
    const path =
      tab === 'auth'
        ? AUTH_PATHS.login
        : tab === 'admin'
          ? '/admin/overview'
          : TAB_PATHS[tab];
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigateAuth = (view: AuthView, emailForOtp?: string) => {
    if (emailForOtp !== undefined) setPendingOtpEmail(emailForOtp);
    setAuthView(view);
    setCurrentTab('auth');
    const path = AUTH_PATHS[view];
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectProductForTryOn = (product: Product, size?: string) => {
    setSelectedProduct(product);
    setSelectedSize(size);
    setModalProduct(null);
    navigate('try-on');
  };

  const handleStartTryOn = () => {
    setSelectedProduct(null);
    setSelectedSize(undefined);
    setModalProduct(null);
    navigate('try-on');
  };

  const handleSearchCatalog = (query: string) => {
    setCatalogSearchQuery(query);
    navigate('catalog');
  };

  const handleOpenProductById = (productId: string) => {
    const found =
      liveCatalogProducts.find((p) => p.id === productId) ||
      MOCK_PRODUCTS.find((p) => p.id === productId);
    if (found) {
      setModalProduct(found);
    }
  };

  const handleView3DFromHistory = (item: TryOnHistoryItem) => {
    const found = MOCK_PRODUCTS.find((p) => p.id === item.productId) || {
      id: item.productId,
      name: item.productName,
      category: item.category,
      categoryLabel: item.categoryLabel,
      tagline: 'Bộ sưu tập cá nhân',
      price: normalizeLegacyMoney(item.price ?? '0'),
      material: 'Vải cao cấp',
      imageUrl: item.resultPhotoUrl || '/images/mpfb-tshirt.svg',
      gender: 'unisex' as const,
      sizes: ['S' as const, 'M' as const, 'L' as const, 'XL' as const],
      colors: [{ name: item.colorName || 'Mặc định', hex: item.colorHex || '#0f172a' }],
    };
    setSelectedProduct(found);
    setSelectedSize(undefined);
    navigate('try-on');
  };

  if (currentTab === 'auth') {
    return (
      <div className="ds-auth-shell">
        <div className="ds-auth-back-bar">
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            onClick={() => navigate('home')}
          >
            <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Quay lại trang chủ</span>
          </button>
        </div>

        {authView === 'login' ? (
          <LoginPage
            onNavigateToRegister={() => navigateAuth('register')}
            onNavigateToForgotPassword={() => navigateAuth('forgot-password')}
            onNavigateToVerifyOtp={(email) => navigateAuth('verify-otp', email)}
            onLoginSuccess={(loggedInUser) =>
              navigate(loggedInUser.role === 'admin' ? 'admin' : 'home')
            }
          />
        ) : null}
        {authView === 'register' ? (
          <RegisterPage
            onNavigateToLogin={() => navigateAuth('login')}
            onRegisterPendingOtp={(email) => navigateAuth('verify-otp', email)}
          />
        ) : null}
        {authView === 'verify-otp' ? (
          <VerifyOtpPage
            initialEmail={pendingOtpEmail}
            onNavigateToLogin={() => navigateAuth('login')}
            onVerifySuccess={() => {
              setAuthView('login');
              setPendingOtpEmail('');
              navigate('home');
            }}
          />
        ) : null}
        {authView === 'forgot-password' ? (
          <ForgotPasswordPage onNavigateToLogin={() => navigateAuth('login')} />
        ) : null}
      </div>
    );
  }

  if (currentTab === 'admin') {
    return (
      <Suspense fallback={<RouteFallback label="Đang tải bảng điều khiển quản trị…" />}>
        <ErrorBoundary fallbackTitle="Không thể tải trang quản trị">
          <AdminPage
            onNavigateHome={() => navigate('home')}
            onLogoutRedirect={() => navigateAuth('login')}
          />
        </ErrorBoundary>
      </Suspense>
    );
  }

  const isCommerceFlow = currentTab === 'cart' || currentTab === 'checkout' || currentTab === 'orders';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--color-bg)' }}>
      <a className="ds-skip-link" href="#main-content">
        Chuyển đến nội dung chính
      </a>

      <VoucherAnnouncementBar />

      <Navbar
        currentTab={currentTab}
        onNavigate={navigate}
        onOpenTryOn={handleStartTryOn}
        onSearchCatalog={handleSearchCatalog}
      />

      <main id="main-content" style={{ flex: 1 }}>
        {currentTab === 'home' ? (
          <HomePage
            onStartTryOn={handleStartTryOn}
            onExploreCatalog={() => navigate('catalog')}
            onSelectProductForTryOn={handleSelectProductForTryOn}
            onViewProductDetail={(product) => setModalProduct(product)}
          />
        ) : null}

        {currentTab === 'catalog' ? (
          <CatalogPage
            onNavigateHome={() => navigate('home')}
            onSelectProductForTryOn={handleSelectProductForTryOn}
            onViewProductDetail={(product) => setModalProduct(product)}
            initialSearch={catalogSearchQuery}
          />
        ) : null}

        {currentTab === 'try-on' ? (
          <div
            style={{
              width: '100%',
              height: '100vh',
              boxSizing: 'border-box',
              paddingTop: 'var(--navbar-height)',
              overflow: 'hidden',
            }}
          >
            <Suspense fallback={<RouteFallback label="Đang mở phòng thử đồ 3D…" />}>
              <ErrorBoundary fallbackTitle="Không thể tải phòng thử đồ 3D">
                <OutfitTryOnPage
                  initialGarment={selectedProduct}
                  initialSize={selectedSize}
                  onNavigateCatalog={() => navigate('catalog')}
                  onNavigateModel={() => navigate('model')}
                  onNavigateArTryOn={() => navigate('ar-tryon')}
                />
              </ErrorBoundary>
            </Suspense>
          </div>
        ) : null}

        {currentTab === 'ar-tryon' ? (
          <div style={{ paddingTop: 'var(--navbar-height)', width: '100%', minHeight: '100vh', boxSizing: 'border-box' }}>
            <Suspense fallback={<RouteFallback label="Đang mở Gương Thử Đồ AR Live…" />}>
              <ErrorBoundary fallbackTitle="Không thể tải Gương Thử Đồ AR Live">
                <ArLiveTryOnPage onNavigateToTryOn={() => navigate('try-on')} />
              </ErrorBoundary>
            </Suspense>
          </div>
        ) : null}

        {currentTab === 'model' ? (
          <div style={{ paddingTop: 'var(--navbar-height)', width: '100%', minHeight: '100vh', boxSizing: 'border-box' }}>
            <Suspense fallback={<RouteFallback label="Đang mở trình tạo Model 3D…" />}>
              <ErrorBoundary fallbackTitle="Không thể tải trang tạo model 3D">
                <ModelBuilderPage
                  onNavigateTryOn={() => navigate('try-on')}
                  onNavigateCatalog={() => navigate('catalog')}
                />
              </ErrorBoundary>
            </Suspense>
          </div>
        ) : null}

        {currentTab === 'history' ? (
          <HistoryPage
            onStartTryOn={handleStartTryOn}
            onView3DItem={handleView3DFromHistory}
            onReTryItem={handleView3DFromHistory}
          />
        ) : null}

        {isCommerceFlow ? (
          <CommercePage
            key={activeUser?.id ?? 'guest'}
            mode={currentTab}
            navigate={navigate}
            onOpenProductById={handleOpenProductById}
          />
        ) : null}

        {currentTab === 'profile' ? (
          <ProfilePage
            onNavigateHome={() => navigate('home')}
            onNavigateAuth={() => navigate('auth')}
            onNavigateOrders={() => navigate('orders')}
            onNavigateCart={() => navigate('cart')}
            onOpenProductById={handleOpenProductById}
          />
        ) : null}
      </main>

      {modalProduct ? (
        <ProductDetailModal
          product={modalProduct}
          onClose={() => setModalProduct(null)}
          onSelectProductForTryOn={handleSelectProductForTryOn}
          onSetAnchorForPairing={() => navigate('catalog')}
          onNavigateCart={() => {
            setModalProduct(null);
            navigate('cart');
          }}
          onBuyNow={() => {
            setModalProduct(null);
            navigate('checkout');
          }}
        />
      ) : null}

      {currentTab !== 'catalog' && currentTab !== 'try-on' ? (
        <Footer onNavigate={navigate} />
      ) : null}

      {!isCommerceFlow ? <ShimejiCompanion /> : null}
    </div>
  );
};

export const App: React.FC = () => {
  if (window.location.pathname === '/returns/confirm-refund') {
    return <ReturnConfirmRefundPage />;
  }

  return (
    <ToastProvider>
      <AuthProvider>
        <MainContent />
        <ToastContainer />
      </AuthProvider>
    </ToastProvider>
  );
};

export default App;
