import React, { useEffect, useMemo, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import { favoriteStorage } from '../../services/favoriteStorage';
import { DockState, outfitDockStorage } from '../../services/outfitDockStorage';
import { OutfitDockBar } from '../../components/catalog/OutfitDockBar';
import { OutfitConfirmationModal } from '../../components/catalog/OutfitConfirmationModal';
import '../../styles/outfit.css';

interface CatalogPageProps {
  onSelectProductForTryOn: (product: Product) => void;
  onViewProductDetail?: (product: Product) => void;
  onNavigateHome: () => void;
}

export const CatalogPage: React.FC<CatalogPageProps> = ({
  onSelectProductForTryOn,
  onViewProductDetail,
  onNavigateHome,
}) => {
  const { products, refitStatus } = useGarmentProducts();
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedGender, setSelectedGender] = useState<string>('all');
  const [selectedSize, setSelectedSize] = useState<string>('all');
  const [selectedColor, setSelectedColor] = useState<string>('all');
  const [maxPrice, setMaxPrice] = useState<number>(2000000);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'price-asc' | 'price-desc' | 'popular'>('popular');

  // Tab phân biệt: Tất cả sản phẩm vs Hàng đợi thử / Yêu thích
  const [catalogViewTab, setCatalogViewTab] = useState<'all' | 'favorites'>('all');
  const [favorites, setFavorites] = useState<string[]>(() => favoriteStorage.getFavorites());

  // AI Stylist Smart Outfit Pairing States
  const [anchorProduct, setAnchorProduct] = useState<Product | null>(null);
  const [enableAiPairing, setEnableAiPairing] = useState<boolean>(true);
  const [recommendScope, setRecommendScope] = useState<'all' | 'favorites'>('all');

  // Khay trang bị đồ & Modal xác nhận thử 3D
  const [dock, setDock] = useState<DockState>(() => outfitDockStorage.getDock());
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const unsubFav = favoriteStorage.subscribe(() => {
      setFavorites(favoriteStorage.getFavorites());
    });
    const unsubDock = outfitDockStorage.subscribe(() => {
      const currentDock = outfitDockStorage.getDock();
      setDock(currentDock);
      // Tự động đồng bộ anchorProduct theo món đang có trong khay
      if (!anchorProduct) {
        if (currentDock.top) setAnchorProduct(currentDock.top.product);
        else if (currentDock.bottom) setAnchorProduct(currentDock.bottom.product);
      }
    });
    return () => {
      unsubFav();
      unsubDock();
    };
  }, [anchorProduct]);

  // Categories list with count
  const categories = [
    { key: 'all', label: 'Tất cả' },
    { key: 't_shirt', label: 'Áo thun' },
    { key: 'shirt', label: 'Áo sơ mi' },
    { key: 'dress', label: 'Váy đầm' },
    { key: 'jacket', label: 'Áo khoác' },
    { key: 'pants', label: 'Quần' },
  ];

  const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

  const colorSwatches = [
    { name: 'all', hex: '', label: 'Tất cả' },
    { name: 'Đen Obsidian', hex: '#0a050d', label: 'Đen' },
    { name: 'Trắng Chalk', hex: '#f5f5f5', label: 'Trắng' },
    { name: 'Xanh Midnight Navy', hex: '#03035e', label: 'Navy' },
    { name: 'Be Silk', hex: '#f3ebd8', label: 'Be' },
    { name: 'Xanh Olive', hex: '#4b5320', label: 'Olive' },
    { name: 'Hồng Pastel', hex: '#f9d5e5', label: 'Hồng' },
  ];

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setSelectedGender('all');
    setSelectedSize('all');
    setSelectedColor('all');
    setMaxPrice(2000000);
    setSearchQuery('');
    setSortBy('popular');
  };

  // Bấm chọn đưa sản phẩm vào Khay trang bị (Dock)
  const handleToggleDockItem = (product: Product) => {
    const isTop = product.category !== 'pants';
    const currentSlotItem = isTop ? dock.top : dock.bottom;

    if (currentSlotItem?.product.id === product.id) {
      // Đã có -> Gỡ bỏ khỏi khay
      outfitDockStorage.removeItem(isTop ? 'top' : 'bottom');
    } else {
      // Chưa có -> Đưa vào khay
      outfitDockStorage.setItem(product);
      // Tự động đặt làm món chủ đạo để gợi ý món đối ứng
      setAnchorProduct(product);
      setEnableAiPairing(true);
    }
  };

  // Xác nhận thử đồ từ Modal Xác nhận -> Tự động chuyển sang phòng thử và chạy thử đồ ngay!
  const handleConfirmTryOn = () => {
    setIsConfirmModalOpen(false);
    const { primaryProduct } = outfitDockStorage.prepareTryOn(true);
    if (primaryProduct) {
      onSelectProductForTryOn(primaryProduct);
    }
  };

  // Filter and Sort Logic kết hợp AI Style Pairing & Hàng đợi yêu thích
  const filteredProducts = useMemo(() => {
    const raw = products.filter((product) => {
      // Tab Hàng đợi thử / Yêu thích
      if (catalogViewTab === 'favorites' && !favorites.includes(product.id)) {
        return false;
      }
      // Giới hạn phạm vi gợi ý chỉ từ Hàng đợi yêu thích
      if (enableAiPairing && anchorProduct && recommendScope === 'favorites' && !favorites.includes(product.id)) {
        return false;
      }
      // Category filter
      if (selectedCategory !== 'all' && product.category !== selectedCategory) {
        return false;
      }
      // Gender filter
      if (selectedGender !== 'all' && product.gender !== selectedGender) {
        return false;
      }
      // Size filter
      if (selectedSize !== 'all' && !product.sizes.includes(selectedSize as any)) {
        return false;
      }
      // Color filter
      if (selectedColor !== 'all' && !product.colors.some((c) => c.name === selectedColor)) {
        return false;
      }
      // Price filter
      if (product.price > maxPrice) {
        return false;
      }
      // Search query
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return (
          product.name.toLowerCase().includes(q) ||
          product.categoryLabel.toLowerCase().includes(q) ||
          product.material.toLowerCase().includes(q)
        );
      }
      return true;
    });

    // Nếu không bật AI Pairing hoặc chưa chọn món chủ đạo
    if (!enableAiPairing || !anchorProduct) {
      return raw.map((product) => ({
        product,
        pairing: null as StylePairingResult | null,
        isAnchor: anchorProduct?.id === product.id,
      })).sort((a, b) => {
        if (sortBy === 'price-asc') return a.product.price - b.product.price;
        if (sortBy === 'price-desc') return b.product.price - a.product.price;
        if (sortBy === 'newest') return (b.product.isNew ? 1 : 0) - (a.product.isNew ? 1 : 0);
        return (b.product.tryCount || 0) - (a.product.tryCount || 0);
      });
    }

    // Chấm điểm phối đồ theo món chủ đạo
    const scored = raw.map((product) => ({
      product,
      pairing: anchorProduct.id === product.id ? null : evaluateStylePairing(anchorProduct, product),
      isAnchor: anchorProduct.id === product.id,
    }));

    return scored.sort((a, b) => {
      // Món chủ đạo luôn lên vị trí số 1
      if (a.isAnchor) return -1;
      if (b.isAnchor) return 1;

      // Ưu tiên các món được AI khuyên dùng
      const recA = a.pairing?.isRecommended ? 1 : 0;
      const recB = b.pairing?.isRecommended ? 1 : 0;
      if (recA !== recB) return recB - recA;

      // Sắp xếp theo điểm số phối đồ cao nhất
      const scoreDiff = (b.pairing?.score || 0) - (a.pairing?.score || 0);
      if (Math.abs(scoreDiff) > 1) return scoreDiff;

      // Fallback theo bộ lọc người dùng
      if (sortBy === 'price-asc') return a.product.price - b.product.price;
      if (sortBy === 'price-desc') return b.product.price - a.product.price;
      if (sortBy === 'newest') return (b.product.isNew ? 1 : 0) - (a.product.isNew ? 1 : 0);
      return (b.product.tryCount || 0) - (a.product.tryCount || 0);
    });
  }, [products, catalogViewTab, favorites, recommendScope, selectedCategory, selectedGender, selectedSize, selectedColor, maxPrice, searchQuery, sortBy, enableAiPairing, anchorProduct]);

  return (
    <div className="vfit-catalog-page" style={{ width: '100%', minHeight: '100vh', backgroundColor: '#fdfcfe', paddingTop: '5.5rem', paddingBottom: '7rem' }}>
      {refitStatus && <p role="status" className="vfit-catalog-status">{refitStatus}</p>}

      {/* Top Editorial Breadcrumbs & Header */}
      <section className="vfit-catalog-heading" style={{ maxWidth: '1280px', margin: '0 auto', padding: '1.5rem 2rem 1rem 2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--vfit-secondary)' }}>
          <span style={{ cursor: 'pointer', color: 'var(--vfit-primary-container)', fontWeight: 600 }} onClick={onNavigateHome}>
            Trang chủ
          </span>
          <span>/</span>
          <span style={{ color: 'var(--vfit-on-surface)', fontWeight: 700 }}>Danh mục sản phẩm</span>
          <span style={{ marginLeft: '0.5rem', backgroundColor: 'var(--vfit-secondary-container)', color: 'var(--vfit-primary-container)', padding: '0.15rem 0.65rem', borderRadius: '9999px', fontSize: '0.75rem', fontWeight: 600 }}>
            {filteredProducts.length} mẫu sẵn sàng thử 3D
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', marginTop: '0.75rem', gap: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '2.5rem', fontWeight: 800, color: 'var(--vfit-on-surface)', letterSpacing: '-0.03em', margin: 0, textTransform: 'uppercase' }}>
              BỘ SƯU TẬP TRANG PHỤC
            </h1>
            <p style={{ color: 'var(--vfit-secondary)', fontSize: '0.95rem', marginTop: '0.35rem', marginBottom: 0 }}>
              Chọn trang phục đưa vào khay phối đồ để AI gợi ý set đồ hòa hợp nhất và trải nghiệm phòng thử 3D thời gian thực.
            </p>
          </div>
        </div>

        {/* 2 Tab Chính: TẤT CẢ SẢN PHẨM vs HÀNG ĐỢI THỬ / YÊU THÍCH */}
        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', borderBottom: '1px solid var(--vfit-border-subtle)', paddingBottom: '0.5rem' }}>
          <button
            type="button"
            onClick={() => setCatalogViewTab('all')}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: catalogViewTab === 'all' ? 'var(--vfit-primary-container)' : '#f1f5f9',
              color: catalogViewTab === 'all' ? '#ffffff' : '#475569',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              transition: 'all 0.2s ease',
            }}
          >
            <span>🏷️ Tất cả sản phẩm</span>
            <span style={{ fontSize: '0.75rem', opacity: 0.9 }}>({products.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setCatalogViewTab('favorites')}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: catalogViewTab === 'favorites' ? '#e11d48' : '#f1f5f9',
              color: catalogViewTab === 'favorites' ? '#ffffff' : '#475569',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              transition: 'all 0.2s ease',
            }}
          >
            <span>❤️ Hàng đợi thử / Yêu thích</span>
            <span style={{ fontSize: '0.75rem', opacity: 0.9 }}>({favorites.length})</span>
          </button>
        </div>
      </section>

      {/* Main Dual-Column Layout */}
      <div
        style={{
          maxWidth: '1280px',
          margin: '0 auto',
          padding: '1.5rem 2rem',
          display: 'grid',
          gridTemplateColumns: '280px 1fr',
          gap: '2.5rem',
          alignItems: 'start',
        }}
      >
        {/* Left Sidebar Filter Panel */}
        <aside
          style={{
            backgroundColor: 'var(--vfit-surface-card)',
            padding: '1.5rem',
            borderRadius: 'var(--vfit-radius-xl)',
            boxShadow: '0 4px 16px rgba(8, 10, 97, 0.03)',
            position: 'sticky',
            top: '6.5rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--vfit-on-surface)' }}>
              BỘ LỌC TÌM KIẾM
            </h2>
            <button
              type="button"
              onClick={handleResetFilters}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--vfit-primary-container)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Xóa bộ lọc
            </button>
          </div>

          {/* Search Box */}
          <div style={{ marginBottom: '1.5rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'var(--vfit-surface-container-low)',
                border: '1px solid var(--vfit-border-subtle)',
                borderRadius: 'var(--vfit-radius-md)',
                padding: '0.5rem 0.75rem',
                gap: '0.5rem',
              }}
            >
              <input
                type="text"
                placeholder="Tìm tên trang phục, chất liệu..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  fontSize: '0.85rem',
                  color: 'var(--vfit-on-surface)',
                  width: '100%',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{ background: 'none', border: 'none', color: 'var(--vfit-secondary)', cursor: 'pointer', fontSize: '0.75rem' }}
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Category Filter */}
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--vfit-on-surface)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
              DANH MỤC
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              {categories.map((cat) => {
                const count = cat.key === 'all'
                  ? products.length
                  : products.filter((p) => p.category === cat.key).length;
                const active = selectedCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(cat.key)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.5rem 0.75rem',
                      borderRadius: 'var(--vfit-radius-sm)',
                      backgroundColor: active ? 'var(--vfit-primary-container)' : 'transparent',
                      color: active ? '#ffffff' : 'var(--vfit-secondary)',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      fontWeight: active ? 700 : 500,
                      transition: 'all 0.15s ease',
                      textAlign: 'left',
                    }}
                  >
                    <span>{cat.label}</span>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.1rem 0.45rem',
                        borderRadius: '9999px',
                        backgroundColor: active ? 'rgba(255, 255, 255, 0.25)' : 'var(--vfit-surface-container-low)',
                        color: active ? '#ffffff' : 'var(--vfit-outline)',
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Gender Filter */}
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--vfit-on-surface)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
              DÒNG TRANG PHỤC
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {[
                { key: 'all', label: 'Tất cả' },
                { key: 'female', label: 'Nữ (Womenswear)' },
                { key: 'male', label: 'Nam (Menswear)' },
                { key: 'unisex', label: 'Unisex Capsule' },
              ].map((g) => (
                <label
                  key={g.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    fontSize: '0.85rem',
                    color: selectedGender === g.key ? 'var(--vfit-on-surface)' : 'var(--vfit-secondary)',
                    fontWeight: selectedGender === g.key ? 700 : 400,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="gender"
                    checked={selectedGender === g.key}
                    onChange={() => setSelectedGender(g.key)}
                    style={{ accentColor: 'var(--vfit-primary-container)', cursor: 'pointer' }}
                  />
                  <span>{g.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Size Filter */}
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--vfit-on-surface)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
              KÍCH THƯỚC (SIZE)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => setSelectedSize('all')}
                style={{
                  padding: '0.45rem',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  borderRadius: 'var(--vfit-radius-sm)',
                  border: selectedSize === 'all' ? '2px solid var(--vfit-primary-container)' : '1px solid var(--vfit-border-subtle)',
                  backgroundColor: selectedSize === 'all' ? 'var(--vfit-primary-container)' : 'transparent',
                  color: selectedSize === 'all' ? '#ffffff' : 'var(--vfit-on-surface)',
                  cursor: 'pointer',
                }}
              >
                Tất cả
              </button>
              {sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSelectedSize(s)}
                  style={{
                    padding: '0.45rem',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    borderRadius: 'var(--vfit-radius-sm)',
                    border: selectedSize === s ? '2px solid var(--vfit-primary-container)' : '1px solid var(--vfit-border-subtle)',
                    backgroundColor: selectedSize === s ? 'var(--vfit-primary-container)' : 'transparent',
                    color: selectedSize === s ? '#ffffff' : 'var(--vfit-on-surface)',
                    cursor: 'pointer',
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Main Grid */}
        <main>
          {/* AI Stylist Smart Outfit Pairing Banner (khi có Anchor Product) */}
          {anchorProduct && (
            <div className="ai-pairing-toolbar" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <span style={{ fontSize: '1.2rem' }}>✨</span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span style={{ fontSize: '0.85rem' }}>Món chủ đạo:</span>
                    <strong>{anchorProduct.name}</strong>
                    <span style={{ fontSize: '0.72rem', backgroundColor: '#7c3aed', color: '#fff', padding: '0.1rem 0.45rem', borderRadius: '4px' }}>
                      {anchorProduct.categoryLabel}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.75rem', color: '#6d28d9' }}>
                    AI đang gợi ý các mẫu {anchorProduct.category === 'pants' ? 'Áo' : 'Quần'} tương thích nhất ở bên dưới
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                {/* Toggle gợi ý từ Hàng đợi hay Toàn bộ */}
                {favorites.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRecommendScope(recommendScope === 'all' ? 'favorites' : 'all')}
                    style={{
                      padding: '0.4rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid #7c3aed',
                      backgroundColor: recommendScope === 'favorites' ? '#7c3aed' : '#ffffff',
                      color: recommendScope === 'favorites' ? '#ffffff' : '#7c3aed',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {recommendScope === 'favorites' ? '❤️ Chỉ từ Hàng đợi' : '🌐 Toàn bộ sản phẩm'}
                  </button>
                )}

                <button
                  type="button"
                  className={`ai-pairing-toggle-btn ${enableAiPairing ? 'active' : ''}`}
                  onClick={() => setEnableAiPairing(!enableAiPairing)}
                >
                  <span>{enableAiPairing ? '✓ AI Đang gợi ý' : 'Bật AI gợi ý'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAnchorProduct(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#64748b',
                    fontSize: '0.8rem',
                    fontWeight: 650,
                    cursor: 'pointer',
                  }}
                >
                  Hủy phối ✕
                </button>
              </div>
            </div>
          )}

          {/* Controls Bar: Results Count & Sort Dropdown */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: 'var(--vfit-surface-card)',
              padding: '0.85rem 1.25rem',
              borderRadius: 'var(--vfit-radius-lg)',
              boxShadow: '0 2px 8px rgba(8, 10, 97, 0.02)',
              marginBottom: '1.5rem',
              flexWrap: 'wrap',
              gap: '1rem',
            }}
          >
            <div style={{ fontSize: '0.9rem', color: 'var(--vfit-secondary)' }}>
              Hiển thị <strong style={{ color: 'var(--vfit-on-surface)' }}>{filteredProducts.length}</strong> sản phẩm
              {catalogViewTab === 'favorites' && ' (trong hàng đợi thử của bạn)'}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--vfit-secondary)' }}>Sắp xếp theo:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                style={{
                  padding: '0.4rem 0.85rem',
                  borderRadius: 'var(--vfit-radius-md)',
                  border: '1px solid var(--vfit-border-subtle)',
                  backgroundColor: 'var(--vfit-surface-container-low)',
                  color: 'var(--vfit-on-surface)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                <option value="popular">Được thử nhiều nhất</option>
                <option value="newest">Mới nhất</option>
                <option value="price-asc">Giá: Thấp đến Cao</option>
                <option value="price-desc">Giá: Cao đến Thấp</option>
              </select>
            </div>
          </div>

          {/* Grid Products */}
          {filteredProducts.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '4rem 2rem',
                backgroundColor: 'var(--vfit-surface-card)',
                borderRadius: 'var(--vfit-radius-xl)',
              }}
            >
              {catalogViewTab === 'favorites' ? (
                <>
                  <div style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>🤍</div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--vfit-on-surface)' }}>
                    Hàng đợi thử đồ đang trống
                  </h3>
                  <p style={{ color: 'var(--vfit-secondary)', fontSize: '0.9rem', margin: '0.5rem 0 1.5rem 0', maxWidth: '480px', marginInline: 'auto' }}>
                    Hãy bấm biểu tượng ❤️ trên các sản phẩm bạn thích để lưu vào hàng đợi và dễ dàng chọn phối áo - quần!
                  </p>
                  <button
                    type="button"
                    className="vfit-btn-primary"
                    style={{ width: 'auto', display: 'inline-flex', padding: '0 1.75rem' }}
                    onClick={() => setCatalogViewTab('all')}
                  >
                    Khám phá tất cả sản phẩm
                  </button>
                </>
              ) : (
                <>
                  <div style={{ fontSize: '1.1rem', marginBottom: '1rem', fontWeight: 700 }}>Chưa có sản phẩm</div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--vfit-on-surface)' }}>
                    Không tìm thấy trang phục phù hợp
                  </h3>
                  <p style={{ color: 'var(--vfit-secondary)', fontSize: '0.9rem', margin: '0.5rem 0 1.5rem 0' }}>
                    Thử điều chỉnh lại các tiêu chí lọc danh mục, mức giá hoặc kích cỡ của bạn.
                  </p>
                  <button
                    type="button"
                    className="vfit-btn-primary"
                    style={{ width: 'auto', display: 'inline-flex', padding: '0 1.75rem' }}
                    onClick={handleResetFilters}
                  >
                    Đặt lại bộ lọc
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                gap: '1.5rem',
              }}
            >
              {filteredProducts.map(({ product, pairing, isAnchor }) => {
                const isFav = favorites.includes(product.id);
                const isInDock = dock.top?.product.id === product.id || dock.bottom?.product.id === product.id;
                const isBottom = product.category === 'pants';
                const hasAnchorTop = anchorProduct && anchorProduct.category !== 'pants';

                return (
                  <div
                    key={product.id}
                    className={`vfit-product-card ${pairing?.isRecommended ? 'ai-recommended' : ''}`}
                    style={
                      isInDock
                        ? { border: '2px solid #059669', boxShadow: '0 0 0 1px #059669' }
                        : isAnchor
                        ? { border: '2px solid #7c3aed', boxShadow: '0 0 0 1px #7c3aed' }
                        : undefined
                    }
                  >
                    {/* Image Thumb */}
                    <div
                      className="vfit-product-thumb"
                      style={{ cursor: onViewProductDetail ? 'pointer' : 'default', position: 'relative' }}
                      onClick={() => onViewProductDetail && onViewProductDetail(product)}
                    >
                      <img src={product.imageUrl} alt={product.name} style={product.fittingMode ? { objectFit: 'contain', backgroundColor: '#f3f4f6' } : undefined} />

                      {/* AI Pair Badge or In-Dock Badge */}
                      {isInDock ? (
                        <span className="ai-anchor-badge" style={{ background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)' }}>
                          <span>✓ Đã trong khay</span>
                        </span>
                      ) : isAnchor ? (
                        <span className="ai-anchor-badge">
                          <span>🎯 Món chủ đạo</span>
                        </span>
                      ) : pairing?.isRecommended ? (
                        <span className="ai-pair-badge">
                          <span>✨ Hợp {pairing.score}% · {pairing.tag}</span>
                        </span>
                      ) : null}

                      {/* Nút Yêu thích / Hàng đợi thử (Heart Icon) */}
                      <button
                        type="button"
                        aria-label={isFav ? 'Bỏ lưu' : 'Lưu vào hàng đợi thử'}
                        onClick={(e) => {
                          e.stopPropagation();
                          favoriteStorage.toggleFavorite(product.id);
                        }}
                        style={{
                          position: 'absolute',
                          top: '0.65rem',
                          right: '0.65rem',
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          backgroundColor: 'rgba(255, 255, 255, 0.9)',
                          backdropFilter: 'blur(4px)',
                          border: 'none',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '1rem',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                          transition: 'transform 0.15s ease',
                          zIndex: 5,
                        }}
                      >
                        {isFav ? '❤️' : '🤍'}
                      </button>

                      {/* Material Pill */}
                      <span
                        style={{
                          position: 'absolute',
                          bottom: '0.75rem',
                          left: '0.75rem',
                          backgroundColor: 'rgba(2, 4, 9, 0.75)',
                          backdropFilter: 'blur(6px)',
                          color: '#ffffff',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          padding: '0.2rem 0.55rem',
                          borderRadius: '9999px',
                        }}
                      >
                        {product.material}
                      </span>
                    </div>

                    {/* Info */}
                    <div className="vfit-product-info">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--vfit-secondary)', letterSpacing: '0.05em' }}>
                            {product.categoryLabel}
                          </span>
                          <div style={{ display: 'flex', gap: '0.25rem' }}>
                            {product.sizes.map((s) => (
                              <span key={s} style={{ fontSize: '0.65rem', color: 'var(--vfit-outline)' }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>

                        <h3
                          style={{
                            fontSize: '0.98rem',
                            fontWeight: 700,
                            color: 'var(--vfit-on-surface)',
                            margin: '0.35rem 0 0.4rem 0',
                            lineHeight: '1.3',
                            cursor: onViewProductDetail ? 'pointer' : 'default',
                          }}
                          onClick={() => onViewProductDetail && onViewProductDetail(product)}
                        >
                          {product.name}
                        </h3>

                        {pairing?.isRecommended && (
                          <div className="ai-pair-reason-tag" style={{ marginBottom: '0.4rem' }}>
                            💡 {pairing.reason}
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                          <span style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--vfit-primary-container)' }}>
                            {product.fittingMode ? 'Có sẵn để thử' : `${product.price.toLocaleString('vi-VN')}₫`}
                          </span>
                          {product.originalPrice && (
                            <span style={{ fontSize: '0.8rem', color: 'var(--vfit-outline)', textDecoration: 'line-through' }}>
                              {product.originalPrice.toLocaleString('vi-VN')}₫
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Action Buttons: Đưa vào Khay + Món Chủ Đạo Phối + AI Size */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '0.4rem', marginTop: '0.85rem' }}>
                        {/* Nút Chính: Đưa vào khay đồ */}
                        <button
                          type="button"
                          className="vfit-btn-primary"
                          style={{
                            height: '2.5rem',
                            fontSize: '0.78rem',
                            borderRadius: 'var(--vfit-radius-md)',
                            background: isInDock
                              ? '#059669'
                              : isBottom && hasAnchorTop
                              ? 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)'
                              : 'var(--vfit-primary-container)',
                            border: 'none',
                            padding: '0 0.5rem',
                          }}
                          onClick={() => handleToggleDockItem(product)}
                          title={isInDock ? 'Bấm để bỏ khỏi khay phối đồ' : 'Đưa món này vào khay để ghép set và thử 3D'}
                        >
                          {isInDock ? (
                            <span>✓ Đã trong khay</span>
                          ) : isBottom && hasAnchorTop ? (
                            <span>+ Ghép với Áo</span>
                          ) : (
                            <span>+ Thử món này</span>
                          )}
                        </button>

                        {/* Nút chọn làm món chủ đạo phối đồ */}
                        <button
                          type="button"
                          title={isAnchor ? 'Đang chọn làm món chủ đạo' : 'Chọn món này làm tâm điểm để AI gợi ý đồ đi cùng'}
                          style={{
                            height: '2.5rem',
                            padding: '0 0.65rem',
                            background: isAnchor ? '#7c3aed' : '#f8fafc',
                            color: isAnchor ? '#ffffff' : '#475569',
                            border: `1px solid ${isAnchor ? '#7c3aed' : '#cbd5e1'}`,
                            borderRadius: 'var(--vfit-radius-md)',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.2rem',
                            transition: 'all 0.2s ease',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAnchorProduct(isAnchor ? null : product);
                            setEnableAiPairing(true);
                          }}
                        >
                          <span>{isAnchor ? '🎯 Đang phối' : '🎯 Gợi ý'}</span>
                        </button>

                        {/* Nút AI Size */}
                        <button
                          type="button"
                          title="Xem chi tiết & AI Gợi ý size"
                          style={{
                            height: '2.5rem',
                            padding: '0 0.65rem',
                            background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: 'var(--vfit-radius-md)',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            boxShadow: '0 2px 6px rgba(79, 70, 229, 0.25)',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onViewProductDetail) {
                              onViewProductDetail(product);
                            }
                          }}
                        >
                          <span>✨ Size</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Floating Game-Style Outfit Dock Bar ở đáy màn hình */}
      <OutfitDockBar
        onOpenConfirmModal={() => setIsConfirmModalOpen(true)}
        onClearDock={() => {
          outfitDockStorage.clear();
          setAnchorProduct(null);
        }}
      />

      {/* Modal Xác nhận Bộ đồ thử 3D */}
      <OutfitConfirmationModal
        isOpen={isConfirmModalOpen}
        dock={dock}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleConfirmTryOn}
        onRemoveItem={(slot) => outfitDockStorage.removeItem(slot)}
      />
    </div>
  );
};
