import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import { favoriteStorage } from '../../services/favoriteStorage';
import { setProductImageFallback } from '../../data/garmentPresentation';
import { DockState, outfitDockStorage, dockSlotOf } from '../../services/outfitDockStorage';
import { OutfitDockBar } from '../../components/catalog/OutfitDockBar';
import { OutfitConfirmationModal } from '../../components/catalog/OutfitConfirmationModal';
import { VirtualShowroomRail } from '../../components/catalog/VirtualShowroomRail';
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

  // Tab phân biệt: Tất cả (sản phẩm hệ thống) vs Yêu thích vs Sản phẩm của tôi
  const [catalogViewTab, setCatalogViewTab] = useState<'all' | 'favorites' | 'custom'>('all');
  const [favorites, setFavorites] = useState<string[]>(() => favoriteStorage.getFavorites());

  // Drawer / Popover bộ lọc chi tiết
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState<boolean>(false);

  // AI Stylist Smart Outfit Pairing States
  const [anchorProduct, setAnchorProduct] = useState<Product | null>(null);
  const [enableAiPairing, setEnableAiPairing] = useState<boolean>(true);
  const [recommendScope, setRecommendScope] = useState<'all' | 'favorites'>('all');
  const [filterOnlyRecommended, setFilterOnlyRecommended] = useState<boolean>(false);

  // Chế độ xem: 3D Virtual Showroom Rail (Giá treo đồ 3D) vs Lưới Grid truyền thống
  const [displayMode, setDisplayMode] = useState<'showroom' | 'grid'>('showroom');
  const catalogGridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    catalogGridRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [selectedCategory, selectedGender, selectedSize, selectedColor, maxPrice, searchQuery,
    sortBy, catalogViewTab, displayMode, filterOnlyRecommended]);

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

  // Danh mục sản phẩm
  const categories = [
    { key: 'all', label: 'Tất cả' },
    { key: 't_shirt', label: 'Áo thun' },
    { key: 'shirt', label: 'Áo sơ mi' },
    { key: 'dress', label: 'Váy đầm' },
    { key: 'jacket', label: 'Áo khoác / Hoodie' },
    { key: 'pants', label: 'Quần' },
    { key: 'shoes', label: 'Giày dép 3D' },
    { key: 'accessories', label: 'Phụ kiện 3D' },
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

  // Đếm số lượng bộ lọc chi tiết đang kích hoạt (khác mặc định)
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (selectedGender !== 'all') count++;
    if (selectedSize !== 'all') count++;
    if (selectedColor !== 'all') count++;
    if (maxPrice < 2000000) count++;
    return count;
  }, [selectedGender, selectedSize, selectedColor, maxPrice]);

  const systemProducts = useMemo(() => products.filter((p) => !p.isCustom), [products]);
  const customProducts = useMemo(() => products.filter((p) => p.isCustom), [products]);

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setSelectedGender('all');
    setSelectedSize('all');
    setSelectedColor('all');
    setMaxPrice(2000000);
    setSearchQuery('');
    setSortBy('popular');
  };

  // Trạng thái AI đang phân tích phối đồ (hiệu ứng quét radar uy tín 1.2s)
  const [isAiAnalyzing, setIsAiAnalyzing] = useState<boolean>(false);
  const aiTimerRef = useRef<any>(null);

  const triggerAiPairingWithAnalysis = (product: Product | null) => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    if (!product) {
      setAnchorProduct(null);
      setIsAiAnalyzing(false);
      return;
    }
    setAnchorProduct(product);
    setIsAiAnalyzing(true);
    setEnableAiPairing(true);
    aiTimerRef.current = setTimeout(() => {
      setIsAiAnalyzing(false);
    }, 1100);
  };

  // Bấm chọn đưa sản phẩm vào Khay trang bị (Dock)
  const handleToggleDockItem = (product: Product) => {
    const slot = dockSlotOf(product);
    const currentSlotItem = dock[slot];

    if (currentSlotItem?.product.id === product.id) {
      outfitDockStorage.removeItem(slot);
      // Nếu gỡ chính món đang làm anchorProduct:
      if (anchorProduct?.id === product.id) {
        const remainingItem =
          (slot === 'top' ? dock.bottom?.product : dock.top?.product) ||
          dock.shoes?.product ||
          dock.accessories?.product;
        triggerAiPairingWithAnalysis(remainingItem || null);
      }
    } else {
      outfitDockStorage.setItem(product);
      // QUY TẮC: CHỈ GÁN ANCHOR CHO MÓN ĐẦU TIÊN ĐƯỢC ĐƯA VÀO KHAY!
      // Nếu khay đã có món (VD: đã có áo), khi chọn tiếp quần vào khay thì KHÔNG đổi anchor sang quần.
      if (!anchorProduct) {
        triggerAiPairingWithAnalysis(product);
      }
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
      // Tab 1: "Tất cả" chỉ hiển thị các sản phẩm của hệ thống (không trộn đồ tự tạo)
      if (catalogViewTab === 'all' && product.isCustom) {
        return false;
      }
      // Tab 2: "Yêu thích" hiển thị sản phẩm đã thả tim
      if (catalogViewTab === 'favorites' && !favorites.includes(product.id)) {
        return false;
      }
      // Tab 3: "Sản phẩm của tôi" chỉ hiển thị các trang phục tự tạo từ ảnh 2D
      if (catalogViewTab === 'custom' && !product.isCustom) {
        return false;
      }
      // Giới hạn phạm vi gợi ý chỉ từ Hàng đợi yêu thích
      if (enableAiPairing && anchorProduct && recommendScope === 'favorites' && !favorites.includes(product.id)) {
        return false;
      }
      // Tùy chọn chỉ xem các sản phẩm AI gợi ý phối cùng món chủ đạo
      if (enableAiPairing && anchorProduct && filterOnlyRecommended && product.id !== anchorProduct.id) {
        const pairing = evaluateStylePairing(anchorProduct, product);
        if (!pairing.isRecommended) return false;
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

    if (!enableAiPairing || !anchorProduct) {
      return raw
        .map((product) => ({
          product,
          pairing: null as StylePairingResult | null,
          isAnchor: anchorProduct?.id === product.id,
        }))
        .sort((a, b) => {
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
      if (a.isAnchor) return -1;
      if (b.isAnchor) return 1;

      const recA = a.pairing?.isRecommended ? 1 : 0;
      const recB = b.pairing?.isRecommended ? 1 : 0;
      if (recA !== recB) return recB - recA;

      const scoreDiff = (b.pairing?.score || 0) - (a.pairing?.score || 0);
      if (Math.abs(scoreDiff) > 1) return scoreDiff;

      if (sortBy === 'price-asc') return a.product.price - b.product.price;
      if (sortBy === 'price-desc') return b.product.price - a.product.price;
      if (sortBy === 'newest') return (b.product.isNew ? 1 : 0) - (a.product.isNew ? 1 : 0);
      return (b.product.tryCount || 0) - (a.product.tryCount || 0);
    });
  }, [
    products,
    catalogViewTab,
    favorites,
    recommendScope,
    selectedCategory,
    selectedGender,
    selectedSize,
    selectedColor,
    maxPrice,
    searchQuery,
    sortBy,
    enableAiPairing,
    anchorProduct,
  ]);

  // Danh sách sản phẩm thuộc phạm vi tab hiện tại (Tất cả, Yêu thích hoặc Của tôi) để tính bộ lọc chuẩn xác
  const baseTabProducts = useMemo(() => {
    if (catalogViewTab === 'favorites') {
      return products.filter((p) => favorites.includes(p.id));
    }
    if (catalogViewTab === 'custom') {
      return products.filter((p) => p.isCustom);
    }
    return products.filter((p) => !p.isCustom);
  }, [products, catalogViewTab, favorites]);

  // Memoize danh sách sản phẩm phẳng cho Showroom 3D để tránh tạo mảng mới mỗi lần re-render
  const showroomProducts = useMemo(
    () => filteredProducts.map((fp) => fp.product),
    [filteredProducts]
  );

  return (
    <div
      className="vfit-catalog-page-fullscreen"
      style={{
        width: '100vw',
        height: 'calc(100vh - 5rem)',
        marginTop: '5rem',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative',
        backgroundColor: '#f8fafc',
      }}
    >

      <div role="note" style={{ padding: '0.45rem 1.25rem', fontSize: '.78rem', color: '#475569', background: '#eef2f5' }}>
        Bộ sưu tập trải nghiệm · Ảnh chụp tham khảo, 3D mô phỏng kiểu dáng. Giá và bảng size dùng cho demo.
      </div>
      {/* ====================================================================
          TOP HORIZONTAL TASKBAR (BỘ LỌC DẠNG TASKBAR NGANG GỌN GÀNG)
          ==================================================================== */}
      <header
        style={{
          height: '52px',
          backgroundColor: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 1.25rem',
          gap: '0.75rem',
          flexShrink: 0,
          zIndex: 40,
          boxShadow: '0 1px 4px rgba(0, 0, 0, 0.03)',
        }}
      >
        {/* Left Section: View Tabs & Quick Category Filter Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflowX: 'auto' }}>
          {/* View Tab Buttons: 3 mục Tất cả, Yêu thích, Sản phẩm của tôi */}
          <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: '#f1f5f9', padding: '0.2rem', borderRadius: '10px' }}>
            <button
              type="button"
              onClick={() => setCatalogViewTab('all')}
              style={{
                padding: '0.3rem 0.7rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: catalogViewTab === 'all' ? '#1e1b4b' : 'transparent',
                color: catalogViewTab === 'all' ? '#ffffff' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>🏷️ Tất cả</span>
              <span style={{ fontSize: '0.7rem', opacity: 0.85 }}>({systemProducts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setCatalogViewTab('favorites')}
              style={{
                padding: '0.3rem 0.7rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: catalogViewTab === 'favorites' ? '#e11d48' : 'transparent',
                color: catalogViewTab === 'favorites' ? '#ffffff' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>❤️ Yêu thích</span>
              <span style={{ fontSize: '0.7rem', opacity: 0.85 }}>({favorites.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setCatalogViewTab('custom')}
              style={{
                padding: '0.3rem 0.7rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: catalogViewTab === 'custom' ? '#7c3aed' : 'transparent',
                color: catalogViewTab === 'custom' ? '#ffffff' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>🎨 Sản phẩm của tôi</span>
              <span style={{ fontSize: '0.7rem', opacity: 0.85 }}>({customProducts.length})</span>
            </button>
          </div>

          <div style={{ width: '1px', height: '22px', backgroundColor: '#e2e8f0', margin: '0 0.25rem' }} />

          {/* Quick Category Filter Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            {categories.map((cat) => {
              const active = selectedCategory === cat.key;
              const count = cat.key === 'all'
                ? baseTabProducts.length
                : baseTabProducts.filter((p) => p.category === cat.key).length;

              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  style={{
                    padding: '0.3rem 0.65rem',
                    borderRadius: '8px',
                    border: active ? '1px solid #1e1b4b' : '1px solid transparent',
                    backgroundColor: active ? '#1e1b4b' : '#f8fafc',
                    color: active ? '#ffffff' : '#475569',
                    fontSize: '0.78rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    transition: 'all 0.15s ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>{cat.label}</span>
                  <span style={{ fontSize: '0.68rem', opacity: active ? 0.9 : 0.6 }}>({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center & Right Section: Search + Filter Drawer Toggle + Sort + 3D View Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          {/* Quick Search Box */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: '#f1f5f9',
              borderRadius: '8px',
              padding: '0.25rem 0.6rem',
              gap: '0.35rem',
              width: '180px',
            }}
          >
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>🔍</span>
            <input
              type="text"
              placeholder="Tìm tên, vải..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: '0.78rem',
                color: '#1e293b',
                width: '100%',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.75rem', padding: 0 }}
              >
                ✕
              </button>
            )}
          </div>

          {/* Button mở Drawer Bộ lọc chi tiết */}
          <button
            type="button"
            onClick={() => setIsFilterDrawerOpen(true)}
            style={{
              padding: '0.35rem 0.75rem',
              borderRadius: '8px',
              border: activeFiltersCount > 0 ? '1px solid #7c3aed' : '1px solid #cbd5e1',
              backgroundColor: activeFiltersCount > 0 ? '#faf5ff' : '#ffffff',
              color: activeFiltersCount > 0 ? '#7c3aed' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              whiteSpace: 'nowrap',
            }}
          >
            <span>⚡ Bộ lọc</span>
            {activeFiltersCount > 0 && (
              <span
                style={{
                  backgroundColor: '#7c3aed',
                  color: '#ffffff',
                  borderRadius: '9999px',
                  padding: '0.05rem 0.4rem',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                }}
              >
                {activeFiltersCount}
              </span>
            )}
          </button>

          {/* Sắp xếp */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            style={{
              padding: '0.35rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '0.78rem',
              fontWeight: 600,
              outline: 'none',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <option value="popular">Phổ biến</option>
            <option value="newest">Mới nhất</option>
            <option value="price-asc">Giá: Thấp → Cao</option>
            <option value="price-desc">Giá: Cao → Thấp</option>
          </select>

          {/* AI Pairing Status Chip & Quick Filter Toggle */}
          {anchorProduct && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  backgroundColor: '#faf5ff',
                  border: '1px solid #c084fc',
                  padding: '0.25rem 0.6rem',
                  borderRadius: '8px',
                  fontSize: '0.75rem',
                  color: '#7c3aed',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>✨ Phối: {anchorProduct.name.length > 14 ? anchorProduct.name.slice(0, 12) + '...' : anchorProduct.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    setAnchorProduct(null);
                    setFilterOnlyRecommended(false);
                  }}
                  style={{ background: 'none', border: 'none', color: '#7c3aed', cursor: 'pointer', padding: 0, fontWeight: 800 }}
                  title="Hủy chọn món chủ đạo"
                >
                  ✕
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFilterOnlyRecommended(!filterOnlyRecommended)}
                style={{
                  padding: '0.25rem 0.65rem',
                  borderRadius: '8px',
                  border: filterOnlyRecommended ? '1px solid #7c3aed' : '1px solid #cbd5e1',
                  backgroundColor: filterOnlyRecommended ? '#7c3aed' : '#ffffff',
                  color: filterOnlyRecommended ? '#ffffff' : '#6d28d9',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
                title="Chỉ hiển thị các trang phục có độ tương thích cao với món chủ đạo"
              >
                <span>{filterOnlyRecommended ? '✓ Đang lọc đồ hợp' : '🎯 Lọc đồ hợp'}</span>
              </button>
            </div>
          )}

          {/* View Mode Toggle: 3D Showroom Rail vs Grid */}
          <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: '#f1f5f9', padding: '0.2rem', borderRadius: '10px' }}>
            <button
              type="button"
              onClick={() => setDisplayMode('showroom')}
              style={{
                padding: '0.3rem 0.65rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: displayMode === 'showroom' ? '#080a61' : 'transparent',
                color: displayMode === 'showroom' ? '#ffffff' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.25rem',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>🎪 Giá treo 3D</span>
            </button>

            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              style={{
                padding: '0.3rem 0.65rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: displayMode === 'grid' ? '#080a61' : 'transparent',
                color: displayMode === 'grid' ? '#ffffff' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.25rem',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              <span>⊞ Lưới</span>
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          MAIN VIEWPORT CONTENT (100% FOCUS VÀO SẢN PHẨM 3D, KHÔNG CUỘN)
          ==================================================================== */}
      <main
        style={{
          flex: 1,
          height: 'calc(100% - 52px)',
          position: 'relative',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {filteredProducts.length === 0 ? (
          <div
            style={{
              margin: 'auto',
              textAlign: 'center',
              padding: '3rem 2rem',
              backgroundColor: '#ffffff',
              borderRadius: '20px',
              maxWidth: '460px',
              boxShadow: '0 8px 30px rgba(0, 0, 0, 0.05)',
            }}
          >
            {catalogViewTab === 'favorites' ? (
              <>
                <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>🤍</div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#1e293b' }}>
                  Hàng đợi thử đồ đang trống
                </h3>
                <p style={{ color: '#64748b', fontSize: '0.85rem', margin: '0.5rem 0 1.25rem 0' }}>
                  Hãy bấm biểu tượng ❤️ trên các sản phẩm bạn thích để lưu vào hàng đợi và dễ dàng chọn phối áo - quần!
                </p>
                <button
                  type="button"
                  className="vfit-btn-primary"
                  style={{ width: 'auto', display: 'inline-flex', padding: '0 1.5rem', height: '40px', fontSize: '0.85rem' }}
                  onClick={() => setCatalogViewTab('all')}
                >
                  Khám phá tất cả sản phẩm
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>🔍</div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#1e293b' }}>
                  Không tìm thấy trang phục phù hợp
                </h3>
                <p style={{ color: '#64748b', fontSize: '0.85rem', margin: '0.5rem 0 1.25rem 0' }}>
                  Thử điều chỉnh lại các tiêu chí lọc danh mục, mức giá hoặc kích cỡ của bạn.
                </p>
                <button
                  type="button"
                  className="vfit-btn-primary"
                  style={{ width: 'auto', display: 'inline-flex', padding: '0 1.5rem', height: '40px', fontSize: '0.85rem' }}
                  onClick={handleResetFilters}
                >
                  Đặt lại bộ lọc
                </button>
              </>
            )}
          </div>
        ) : displayMode === 'showroom' ? (
          /* Chế độ Giá treo 3D Immersive Fullscreen */
          <>
            {/* Banner Quét Radar AI Phân tích Uy tín */}
            {isAiAnalyzing && (
              <div
                style={{
                  position: 'absolute',
                  top: '4.2rem',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 45,
                  background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 27, 75, 0.95) 100%)',
                  border: '1.5px solid #a855f7',
                  boxShadow: '0 8px 32px rgba(124, 58, 237, 0.45)',
                  borderRadius: '9999px',
                  padding: '0.45rem 1.4rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  backdropFilter: 'blur(10px)',
                  animation: 'pillPop 0.25s ease',
                  pointerEvents: 'none',
                }}
              >
                <span style={{ fontSize: '1.05rem', color: '#c084fc' }}>✨</span>
                <span>AI Stylist đang quét và phân tích phom dáng, màu sắc & chất liệu...</span>
              </div>
            )}

            <VirtualShowroomRail
              products={showroomProducts}
              anchorProduct={anchorProduct}
              enableAiPairing={enableAiPairing}
              hasDockItems={!!(dock.top || dock.bottom || dock.shoes || dock.accessories)}
              onSelectProductForTryOn={onSelectProductForTryOn}
              onViewProductDetail={onViewProductDetail}
              onToggleDockItem={handleToggleDockItem}
              isInDock={(p) =>
                dock.top?.product.id === p.id ||
                dock.bottom?.product.id === p.id ||
                dock.shoes?.product.id === p.id ||
                dock.accessories?.product.id === p.id
              }
              isFavorite={(id) => favorites.includes(id)}
              onToggleFavorite={(id) => favoriteStorage.toggleFavorite(id)}
              onSetAnchorProduct={(p) => {
                triggerAiPairingWithAnalysis(anchorProduct?.id === p?.id ? null : p);
              }}
            />
          </>
        ) : (
          /* Chế độ Lưới Grid Cuộn nội bộ */
          <div
            ref={catalogGridRef}
            style={{
              height: '100%',
              overflowY: 'auto',
              padding: '1.5rem 2rem 6rem 2rem',
              boxSizing: 'border-box',
              position: 'relative',
            }}
          >
            {/* Banner Quét Radar AI Phân tích trong Lưới */}
            {isAiAnalyzing && (
              <div
                style={{
                  position: 'sticky',
                  top: '0.5rem',
                  margin: '0 auto 1rem auto',
                  width: 'fit-content',
                  zIndex: 35,
                  background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 27, 75, 0.95) 100%)',
                  border: '1.5px solid #a855f7',
                  boxShadow: '0 8px 32px rgba(124, 58, 237, 0.45)',
                  borderRadius: '9999px',
                  padding: '0.45rem 1.4rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  backdropFilter: 'blur(10px)',
                  animation: 'pillPop 0.25s ease',
                }}
              >
                <span style={{ fontSize: '1.05rem', color: '#c084fc' }}>✨</span>
                <span>AI Stylist đang quét và phân tích phom dáng, màu sắc & chất liệu...</span>
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                gap: '1.5rem',
                maxWidth: '1440px',
                margin: '0 auto',
              }}
            >
              {filteredProducts.map(({ product, pairing, isAnchor }) => {
                const isFav = favorites.includes(product.id);
                const isInDock =
                  dock.top?.product.id === product.id ||
                  dock.bottom?.product.id === product.id ||
                  dock.shoes?.product.id === product.id ||
                  dock.accessories?.product.id === product.id;
                const isBottom = product.category === 'pants';
                const hasAnchorTop = anchorProduct && anchorProduct.category !== 'pants';

                return (
                  <div
                    key={product.id}
                    className={`vfit-product-card ${pairing?.isRecommended ? 'ai-recommended' : ''} ${isAnchor ? 'is-lead-anchor' : ''}`}
                    style={
                      isAnchor
                        ? {
                            border: '2.5px solid #7c3aed',
                            boxShadow: '0 0 0 2px #fbbf24, 0 14px 32px rgba(124, 58, 237, 0.4)',
                            transform: 'translateY(-2px)',
                          }
                        : isInDock
                        ? { border: '2px solid #059669', boxShadow: '0 0 0 1px #059669' }
                        : undefined
                    }
                  >
                    {/* Image Thumb */}
                    <div
                      className="vfit-product-thumb"
                      style={{ cursor: onViewProductDetail ? 'pointer' : 'default', position: 'relative' }}
                      onClick={() => onViewProductDetail && onViewProductDetail(product)}
                    >
                      <img src={product.imageUrl} alt={product.name}
                        onError={(event) => setProductImageFallback(event.currentTarget, product)} />

                      {/* Favorite Button */}
                      <button
                        type="button"
                        className={`vfit-favorite-btn ${isFav ? 'active' : ''}`}
                        title={isFav ? 'Bỏ lưu khỏi hàng đợi' : 'Lưu vào hàng đợi để phối đồ'}
                        style={{
                          position: 'absolute',
                          top: '10px',
                          right: '10px',
                          zIndex: 5,
                          background: isFav ? '#ffffff' : 'rgba(255, 255, 255, 0.85)',
                          border: isFav ? '1.5px solid #e11d48' : '1px solid #cbd5e1',
                          borderRadius: '50%',
                          width: '32px',
                          height: '32px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                          color: isFav ? '#e11d48' : '#64748b',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          favoriteStorage.toggleFavorite(product.id);
                        }}
                      >
                        {isFav ? '❤️' : '🤍'}
                      </button>

                      {/* Badge Món chủ đạo đang chọn (Nổi bật vượt trội không bị che khuất) */}
                      {isAnchor ? (
                        <div
                          style={{
                            position: 'absolute',
                            top: '10px',
                            left: '10px',
                            background: 'linear-gradient(135deg, #1e1b4b 0%, #7c3aed 100%)',
                            border: '1.5px solid #fbbf24',
                            color: '#fef08a',
                            padding: '0.25rem 0.65rem',
                            borderRadius: '6px',
                            fontSize: '0.72rem',
                            fontWeight: 900,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            boxShadow: '0 4px 14px rgba(124, 58, 237, 0.55), 0 0 10px rgba(251, 191, 36, 0.6)',
                            zIndex: 10,
                          }}
                        >
                          <span>👑 ĐANG CHỌN PHỐI</span>
                        </div>
                      ) : (
                        pairing?.isRecommended && (
                          <div
                            style={{
                              position: 'absolute',
                              top: '10px',
                              left: '10px',
                              background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
                              color: '#ffffff',
                              padding: '0.2rem 0.5rem',
                              borderRadius: '6px',
                              fontSize: '0.7rem',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              boxShadow: '0 2px 8px rgba(124, 58, 237, 0.35)',
                              zIndex: 8,
                            }}
                          >
                            <span>✨ {pairing.score}%</span>
                          </div>
                        )
                      )}
                    </div>

                    {/* Card Content */}
                    <div className="vfit-product-info">
                      <div className="vfit-product-meta" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="vfit-product-category">{product.categoryLabel}</span>
                        <span style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 700 }}>
                          {product.sizes.join(' · ')}
                        </span>
                      </div>

                      <h3
                        className="vfit-product-name"
                        style={{ cursor: onViewProductDetail ? 'pointer' : 'default' }}
                        onClick={() => onViewProductDetail && onViewProductDetail(product)}
                      >
                        {product.name}
                      </h3>

                      <div className="vfit-product-price">
                        {product.fittingMode ? 'Có sẵn để thử 3D' : `${product.price.toLocaleString('vi-VN')}₫`}
                      </div>

                      {/* Nút thao tác trực tiếp */}
                      <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.75rem', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="vfit-btn-primary"
                          style={{
                            flex: 1,
                            fontSize: '0.78rem',
                            height: '2.4rem',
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
                            <span>+ Khay đồ</span>
                          )}
                        </button>

                        <button
                          type="button"
                          title="Chọn làm món chủ đạo để AI gợi ý đồ đi cùng"
                          style={{
                            height: '2.4rem',
                            padding: '0 0.6rem',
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
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAnchorProduct(isAnchor ? null : product);
                            setEnableAiPairing(true);
                          }}
                        >
                          <span>{isAnchor ? '🎯 Đang phối' : '🎯 Gợi ý'}</span>
                        </button>

                        {onViewProductDetail && (
                          <button
                            type="button"
                            title="Xem chi tiết & AI Gợi ý size"
                            style={{
                              height: '2.4rem',
                              padding: '0 0.6rem',
                              background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: 'var(--vfit-radius-md)',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewProductDetail(product);
                            }}
                          >
                            <span>✨ Size</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* ====================================================================
          MODAL DRAWER BỘ LỌC CHI TIẾT (SLIDING FLYOUT)
          ==================================================================== */}
      {isFilterDrawerOpen && (
        <>
          {/* Backdrop */}
          <div
            onClick={() => setIsFilterDrawerOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              backgroundColor: 'rgba(15, 23, 42, 0.4)',
              backdropFilter: 'blur(3px)',
            }}
          />

          {/* Drawer Body */}
          <aside
            style={{
              position: 'fixed',
              top: '5rem',
              right: 0,
              width: '320px',
              bottom: 0,
              zIndex: 1001,
              backgroundColor: '#ffffff',
              boxShadow: '-8px 0 28px rgba(0, 0, 0, 0.15)',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              animation: 'slideInRight 0.25s ease',
            }}
          >
            {/* Drawer Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '1.25rem 1.5rem',
                borderBottom: '1px solid #e2e8f0',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '1.1rem' }}>⚡</span>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#1e293b' }}>
                  BỘ LỌC CHI TIẾT
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterDrawerOpen(false)}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  fontWeight: 700,
                  color: '#475569',
                }}
              >
                ✕
              </button>
            </div>

            {/* Drawer Scrollable Content */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {/* 1. Dòng trang phục (Gender) */}
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '0.65rem' }}>
                  DÒNG TRANG PHỤC
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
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
                        color: selectedGender === g.key ? '#0f172a' : '#64748b',
                        fontWeight: selectedGender === g.key ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="drawer_gender"
                        checked={selectedGender === g.key}
                        onChange={() => setSelectedGender(g.key)}
                        style={{ accentColor: '#080a61', cursor: 'pointer' }}
                      />
                      <span>{g.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* 2. Kích thước (Size) */}
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '0.65rem' }}>
                  KÍCH THƯỚC (SIZE)
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedSize('all')}
                    style={{
                      padding: '0.45rem',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      borderRadius: '8px',
                      border: selectedSize === 'all' ? '2px solid #080a61' : '1px solid #cbd5e1',
                      backgroundColor: selectedSize === 'all' ? '#080a61' : '#f8fafc',
                      color: selectedSize === 'all' ? '#ffffff' : '#334155',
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
                        borderRadius: '8px',
                        border: selectedSize === s ? '2px solid #080a61' : '1px solid #cbd5e1',
                        backgroundColor: selectedSize === s ? '#080a61' : '#f8fafc',
                        color: selectedSize === s ? '#ffffff' : '#334155',
                        cursor: 'pointer',
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Màu sắc */}
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '0.65rem' }}>
                  MÀU SẮC
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                  {colorSwatches.map((color) => {
                    const active = selectedColor === color.name;
                    return (
                      <button
                        key={color.name}
                        type="button"
                        onClick={() => setSelectedColor(color.name)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.35rem 0.65rem',
                          borderRadius: '8px',
                          border: active ? '1.5px solid #080a61' : '1px solid #cbd5e1',
                          backgroundColor: active ? '#f1f5f9' : '#ffffff',
                          fontSize: '0.75rem',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {color.hex && (
                          <span
                            style={{
                              width: '12px',
                              height: '12px',
                              borderRadius: '50%',
                              backgroundColor: color.hex,
                              border: '1px solid rgba(0,0,0,0.15)',
                              display: 'inline-block',
                            }}
                          />
                        )}
                        <span>{color.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Mức giá */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    MỨC GIÁ TỐI ĐA
                  </label>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#080a61' }}>
                    {maxPrice.toLocaleString('vi-VN')}₫
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="2000000"
                  step="50000"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#080a61', cursor: 'pointer' }}
                />
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div
              style={{
                padding: '1rem 1.5rem',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                gap: '0.75rem',
                backgroundColor: '#f8fafc',
              }}
            >
              <button
                type="button"
                onClick={handleResetFilters}
                style={{
                  flex: 1,
                  padding: '0.65rem',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  fontSize: '0.82rem',
                  fontWeight: 650,
                  cursor: 'pointer',
                }}
              >
                Đặt lại
              </button>
              <button
                type="button"
                onClick={() => setIsFilterDrawerOpen(false)}
                style={{
                  flex: 1,
                  padding: '0.65rem',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#080a61',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Áp dụng
              </button>
            </div>
          </aside>
        </>
      )}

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
