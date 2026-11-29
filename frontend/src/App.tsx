import React, { Suspense, useEffect, useState } from 'react';
import { Footer } from './components/common/Footer';
import { AppTab, Navbar } from './components/common/Navbar';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ProductDetailModal } from './components/catalog/ProductDetailModal';
import { AiStylistChatWidget } from './components/chat/AiStylistChatWidget';
import { ShimejiCompanion } from './components/chat/ShimejiCompanion';
import { AuthProvider } from './context/AuthContext';
import { MOCK_PRODUCTS, Product } from './data/mockProducts';
import { TryOnHistoryItem } from './data/mockHistory';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { CatalogPage } from './pages/catalog/CatalogPage';
import { HomePage } from './pages/home/HomePage';
import { HistoryPage } from './pages/history/HistoryPage';
import { OutfitTryOnPage } from './pages/tryon/OutfitTryOnPage';
import { ModelBuilderPage } from './pages/model/ModelBuilderPage';
import { ArLiveTryOnPage } from './pages/ar/ArLiveTryOnPage';
import './styles/auth.css';
import './styles/home.css';
import './styles/tryon.css';
import './styles/history.css';
import './styles/productDetail.css';
import './styles/garment3d.css';
import './styles/layout.css';

const Garment3DPage = React.lazy(() => import('./pages/Garment3DPage'));

const TAB_PATHS: Record<AppTab, string> = {
  home: '/',
  catalog: '/catalog',
  'try-on': '/try-on',
  'ar-tryon': '/ar-tryon',
  model: '/model',
  'garment-3d': '/garment-3d',
  history: '/history',
  auth: '/auth',
};

const tabFromPath = (): AppTab => {
  if (window.location.pathname === '/garment3d.html') return 'garment-3d';
  const entry = (Object.entries(TAB_PATHS) as [AppTab, string][])
    .find(([, path]) => path === window.location.pathname);
  return entry?.[0] ?? 'home';
};

const MainContent: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<AppTab>(tabFromPath);
  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedSize, setSelectedSize] = useState<string | undefined>();
  const [modalProduct, setModalProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (window.location.pathname === '/garment3d.html') {
      window.history.replaceState(null, '', TAB_PATHS['garment-3d']);
    }
    const onPopState = () => setCurrentTab(tabFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (tab: AppTab) => {
    setCurrentTab(tab);
    const path = TAB_PATHS[tab];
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

  const handleView3DFromHistory = (item: TryOnHistoryItem) => {
    const found = MOCK_PRODUCTS.find((p) => p.id === item.productId) || {
      id: item.productId,
      name: item.productName,
      category: item.category,
      categoryLabel: item.categoryLabel,
      tagline: 'Bộ sưu tập cá nhân',
      price: item.price ?? 0,
      material: 'Vải cao cấp',
      imageUrl: item.resultPhotoUrl || '/images/mpfb-tshirt.svg',
      gender: 'unisex' as const,
      sizes: ['S' as const, 'M' as const, 'L' as const, 'XL' as const],
      colors: [{ name: item.colorName || 'Mặc định', hex: item.colorHex || '#080a61' }],
    };
    setSelectedProduct(found);
    setSelectedSize(undefined);
    navigate('try-on');
  };

  // Nếu người dùng chọn vào trang đăng nhập/đăng ký
  if (currentTab === 'auth') {
    return (
      <div>
        {/* Nút quay lại trang chủ ở góc trên */}
        <div style={{ position: 'fixed', top: '1.25rem', left: '1.25rem', zIndex: 100 }}>
          <button
            type="button"
            onClick={() => navigate('home')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              backgroundColor: 'rgba(255, 255, 255, 0.9)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--vfit-border-subtle)',
              padding: '0.5rem 1rem',
              borderRadius: '9999px',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: 'var(--vfit-primary-container)',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(8, 10, 97, 0.08)',
            }}
          >
            Quay lại trang chủ
          </button>
        </div>

        {authView === 'login' ? (
          <LoginPage
            onNavigateToRegister={() => setAuthView('register')}
            onLoginSuccess={() => navigate('home')}
          />
        ) : (
          <RegisterPage
            onNavigateToLogin={() => setAuthView('login')}
            onRegisterSuccess={() => navigate('home')}
          />
        )}
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#fdfcfe' }}>
      {/* Persistent Global Header */}
      <Navbar
        currentTab={currentTab}
        onNavigate={navigate}
        onOpenTryOn={handleStartTryOn}
      />

      {/* Main Content Area */}
      <main style={{ flex: 1 }}>
        {currentTab === 'home' && (
          <HomePage
            onStartTryOn={handleStartTryOn}
            onExploreCatalog={() => navigate('catalog')}
            onSelectProductForTryOn={handleSelectProductForTryOn}
            onViewProductDetail={(product) => setModalProduct(product)}
          />
        )}

        {currentTab === 'catalog' && (
          <CatalogPage
            onNavigateHome={() => navigate('home')}
            onSelectProductForTryOn={handleSelectProductForTryOn}
            onViewProductDetail={(product) => setModalProduct(product)}
          />
        )}

        {currentTab === 'try-on' && (
          <div style={{ width: '100vw', height: '100vh', boxSizing: 'border-box', padding: '5rem 0 0 0', overflow: 'hidden' }}>
            <ErrorBoundary fallbackTitle="Không thể tải phòng thử đồ 3D">
            <OutfitTryOnPage
              initialGarment={selectedProduct}
              initialSize={selectedSize}
              onNavigateCatalog={() => navigate('catalog')}
              onNavigateModel={() => navigate('model')}
              onNavigateArTryOn={() => navigate('ar-tryon')}
            />
            </ErrorBoundary>
          </div>
        )}

        {currentTab === 'ar-tryon' && (
          <div style={{ paddingTop: '4.5rem', width: '100%', minHeight: '100vh', boxSizing: 'border-box' }}>
            <ErrorBoundary fallbackTitle="Không thể tải Gương Thử Đồ AR Live">
              <ArLiveTryOnPage onNavigateToTryOn={() => navigate('try-on')} />
            </ErrorBoundary>
          </div>
        )}

        {currentTab === 'model' && (
          <div style={{ paddingTop: '5.5rem', width: '100%', minHeight: '100vh', boxSizing: 'border-box' }}>
            <ErrorBoundary fallbackTitle="Không thể tải trang tạo model 3D">
            <ModelBuilderPage
              onNavigateTryOn={() => navigate('try-on')}
              onNavigateCatalog={() => navigate('catalog')}
            />
            </ErrorBoundary>
          </div>
        )}

        {currentTab === 'garment-3d' && (
          <div className="vfit-garment-page">
            <Suspense fallback={<p className="vfit-garment-loading" role="status">Đang mở trang tạo trang phục 3D…</p>}>
            <ErrorBoundary fallbackTitle="Không thể tải trang tạo trang phục 3D">
              <Garment3DPage
                onNavigateTryOn={() => navigate('try-on')}
                onSelectProductForTryOn={handleSelectProductForTryOn}
              />
            </ErrorBoundary>
            </Suspense>
          </div>
        )}

        {currentTab === 'history' && (
          <HistoryPage
            onStartTryOn={handleStartTryOn}
            onView3DItem={handleView3DFromHistory}
            onReTryItem={handleView3DFromHistory}
          />
        )}
      </main>

      {/* Product Detail Modal */}
      {modalProduct && (
        <ProductDetailModal
          product={modalProduct}
          onClose={() => setModalProduct(null)}
          onSelectProductForTryOn={handleSelectProductForTryOn}
          onSetAnchorForPairing={() => navigate('catalog')}
        />
      )}

      {/* Global Footer (Ẩn ở trang Catalog và trang Thử đồ Try-On để màn hình full view 3D không bị cuộn) */}
      {currentTab !== 'catalog' && currentTab !== 'try-on' && <Footer />}

      {/* Floating AI Stylist Chat Widget */}
      <AiStylistChatWidget />
      <ShimejiCompanion />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <MainContent />
    </AuthProvider>
  );
};

export default App;
