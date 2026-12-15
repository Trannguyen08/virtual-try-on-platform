import React, { useEffect, useMemo, useState } from 'react';
import {
  Compass,
  Heart,
  LayoutGrid,
  Layers,
  PackageSearch,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { compareMoney, formatMoney, parseMoney } from '../../api/money';
import { Product } from '../../data/mockProducts';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import { favoriteStorage } from '../../services/favoriteStorage';
import { setProductImageFallback } from '../../data/garmentPresentation';
import { DockState, outfitDockStorage, dockSlotOf } from '../../services/outfitDockStorage';
import { OutfitDockBar } from '../../components/catalog/OutfitDockBar';
import { OutfitConfirmationModal } from '../../components/catalog/OutfitConfirmationModal';
import { VirtualShowroomRail } from '../../components/catalog/VirtualShowroomRail';
import { EmptyState } from '../../components/ui/EmptyState';
import { ProductCard } from '../../components/ui/ProductCard';

interface CatalogPageProps {
  onSelectProductForTryOn: (product: Product) => void;
  onViewProductDetail?: (product: Product) => void;
  onNavigateHome: () => void;
  initialSearch?: string;
}

const CATEGORIES = [
  { key: 'all', label: 'Tất cả' },
  { key: 't_shirt', label: 'Áo thun' },
  { key: 'shirt', label: 'Áo sơ mi' },
  { key: 'dress', label: 'Váy đầm' },
  { key: 'jacket', label: 'Áo khoác' },
  { key: 'pants', label: 'Quần' },
  { key: 'shoes', label: 'Giày 3D' },
  { key: 'accessories', label: 'Phụ kiện 3D' },
];

const GENDERS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'menswear', label: 'Nam' },
  { key: 'womenswear', label: 'Nữ' },
  { key: 'unisex', label: 'Unisex' },
];

const PAGE_SIZE = 12;

export const CatalogPage: React.FC<CatalogPageProps> = ({
  onSelectProductForTryOn,
  onViewProductDetail,
  initialSearch = '',
}) => {
  const { products, catalogLoaded } = useGarmentProducts();
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedGender, setSelectedGender] = useState<string>('all');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [selectedSize, setSelectedSize] = useState<string>('all');
  const [maxPriceLimit, setMaxPriceLimit] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>(initialSearch);
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'price-asc' | 'price-desc'>('popular');
  const [catalogViewTab, setCatalogViewTab] = useState<'all' | 'favorites' | 'custom'>('all');
  const [displayMode, setDisplayMode] = useState<'grid' | 'showroom'>('grid');
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);

  const [favorites, setFavorites] = useState<string[]>(() => favoriteStorage.getFavorites());
  const [anchorProduct, setAnchorProduct] = useState<Product | null>(null);
  const [enableAiPairing, setEnableAiPairing] = useState<boolean>(true);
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
    setSearchQuery(initialSearch);
    setPage(1);
  }, [initialSearch]);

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

  useEffect(() => {
    if (!isFilterDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFilterDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFilterDrawerOpen]);

  const catalogPriceCeiling = useMemo(() => {
    let highest = 2000000;
    for (const item of products) {
      try {
        const val = parseMoney(item.price);
        if (val > BigInt(highest) && val <= BigInt(Number.MAX_SAFE_INTEGER)) {
          highest = Number(val);
        }
      } catch {
        // Ignore unparseable legacy fallback.
      }
    }
    return Math.ceil(highest / 100000) * 100000;
  }, [products]);

  const effectiveMaxPrice = maxPriceLimit ?? catalogPriceCeiling;

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    for (const item of products) {
      if (item.brand && !item.isCustom) set.add(item.brand);
    }
    return Array.from(set).sort();
  }, [products]);

  const availableSizes = useMemo(() => {
    const set = new Set<string>();
    for (const item of products) {
      for (const s of item.sizes) set.add(s);
    }
    return Array.from(set);
  }, [products]);

  const systemCount = useMemo(() => products.filter((p) => !p.isCustom).length, [products]);
  const customCount = useMemo(() => products.filter((p) => p.isCustom).length, [products]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (selectedGender !== 'all') count++;
    if (selectedBrand !== 'all') count++;
    if (selectedSize !== 'all') count++;
    if (maxPriceLimit !== null && maxPriceLimit < catalogPriceCeiling) count++;
    return count;
  }, [selectedGender, selectedBrand, selectedSize, maxPriceLimit, catalogPriceCeiling]);

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setSelectedGender('all');
    setSelectedBrand('all');
    setSelectedSize('all');
    setMaxPriceLimit(null);
    setSearchQuery('');
    setSortBy('popular');
    setFilterOnlyRecommended(false);
    setPage(1);
  };

  const handleToggleDockItem = (product: Product) => {
    const slot = dockSlotOf(product);
    const currentSlotItem = dock[slot];

    if (currentSlotItem?.product.id === product.id) {
      outfitDockStorage.removeItem(slot);
      if (anchorProduct?.id === product.id) {
        const remaining =
          (slot === 'top' ? dock.bottom?.product : dock.top?.product) ||
          dock.shoes?.product ||
          dock.accessories?.product;
        setAnchorProduct(remaining || null);
      }
    } else {
      outfitDockStorage.setItem(product);
      if (!anchorProduct) {
        setAnchorProduct(product);
        setEnableAiPairing(true);
      }
    }
  };

  const handleConfirmTryOn = () => {
    setIsConfirmModalOpen(false);
    const { primaryProduct } = outfitDockStorage.prepareTryOn(true);
    if (primaryProduct) {
      onSelectProductForTryOn(primaryProduct);
    }
  };

  const filteredProducts = useMemo(() => {
    const raw = products.filter((product) => {
      if (catalogViewTab === 'all' && product.isCustom) return false;
      if (catalogViewTab === 'favorites' && !favorites.includes(product.id)) return false;
      if (catalogViewTab === 'custom' && !product.isCustom) return false;

      if (enableAiPairing && anchorProduct && filterOnlyRecommended && product.id !== anchorProduct.id) {
        const pairing = evaluateStylePairing(anchorProduct, product);
        if (!pairing.isRecommended) return false;
      }

      if (selectedCategory !== 'all' && product.category !== selectedCategory) return false;
      if (selectedGender !== 'all' && product.gender !== selectedGender) return false;
      if (selectedBrand !== 'all' && product.brand !== selectedBrand) return false;
      if (selectedSize !== 'all' && !product.sizes.includes(selectedSize as any)) return false;

      if (maxPriceLimit !== null && compareMoney(product.price, String(effectiveMaxPrice)) > 0) {
        return false;
      }

      if (searchQuery.trim() !== '') {
        const q = searchQuery.trim().toLowerCase();
        const brandMatch = product.brand ? product.brand.toLowerCase().includes(q) : false;
        return (
          product.name.toLowerCase().includes(q) ||
          product.categoryLabel.toLowerCase().includes(q) ||
          product.material.toLowerCase().includes(q) ||
          brandMatch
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
          if (sortBy === 'price-asc') return compareMoney(a.product.price, b.product.price);
          if (sortBy === 'price-desc') return compareMoney(b.product.price, a.product.price);
          if (sortBy === 'newest') return (b.product.isNew ? 1 : 0) - (a.product.isNew ? 1 : 0);
          return (b.product.tryCount || 0) - (a.product.tryCount || 0);
        });
    }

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
      if (sortBy === 'price-asc') return compareMoney(a.product.price, b.product.price);
      if (sortBy === 'price-desc') return compareMoney(b.product.price, a.product.price);
      return 0;
    });
  }, [
    products,
    catalogViewTab,
    favorites,
    enableAiPairing,
    anchorProduct,
    filterOnlyRecommended,
    selectedCategory,
    selectedGender,
    selectedBrand,
    selectedSize,
    maxPriceLimit,
    effectiveMaxPrice,
    searchQuery,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const isInDock = (product: Product) => {
    const slot = dockSlotOf(product);
    return dock[slot]?.product.id === product.id;
  };

  return (
    <section className="cat-page" aria-label="Danh mục sản phẩm">
      <div className="cat-header-bar">
        <div className="cat-header-inner">
          <div className="cat-row-top">
            <div className="cat-tabs-group" role="tablist" aria-label="Phạm vi sản phẩm">
              <button
                type="button"
                role="tab"
                aria-selected={catalogViewTab === 'all'}
                className={`cat-view-tab ${catalogViewTab === 'all' ? 'is-active' : ''}`}
                onClick={() => {
                  setCatalogViewTab('all');
                  setPage(1);
                }}
              >
                Tất cả ({systemCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalogViewTab === 'favorites'}
                className={`cat-view-tab ${catalogViewTab === 'favorites' ? 'is-active' : ''}`}
                onClick={() => {
                  setCatalogViewTab('favorites');
                  setPage(1);
                }}
              >
                Yêu thích ({favorites.length})
              </button>
              {customCount > 0 ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={catalogViewTab === 'custom'}
                  className={`cat-view-tab ${catalogViewTab === 'custom' ? 'is-active' : ''}`}
                  onClick={() => {
                    setCatalogViewTab('custom');
                    setPage(1);
                  }}
                >
                  Tự tạo 3D ({customCount})
                </button>
              ) : null}
            </div>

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

              <select
                className="cat-sort-select"
                aria-label="Sắp xếp sản phẩm"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
              >
                <option value="popular">Phổ biến nhất</option>
                <option value="newest">Mới nhất</option>
                <option value="price-asc">Giá: Thấp đến cao</option>
                <option value="price-desc">Giá: Cao đến thấp</option>
              </select>

              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => setIsFilterDrawerOpen(true)}
              >
                <SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Bộ lọc{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
              </button>

              <div className="cat-tabs-group" role="group" aria-label="Chế độ hiển thị">
                <button
                  type="button"
                  className={`cat-view-tab ${displayMode === 'grid' ? 'is-active' : ''}`}
                  onClick={() => setDisplayMode('grid')}
                >
                  <LayoutGrid size={14} strokeWidth={1.75} style={{ marginRight: '0.3rem', verticalAlign: '-2px' }} aria-hidden="true" />
                  Lưới
                </button>
                <button
                  type="button"
                  className={`cat-view-tab ${displayMode === 'showroom' ? 'is-active' : ''}`}
                  onClick={() => setDisplayMode('showroom')}
                >
                  <Sparkles size={14} strokeWidth={1.75} style={{ marginRight: '0.3rem', verticalAlign: '-2px' }} aria-hidden="true" />
                  Giá treo
                </button>
              </div>
            </div>
          </div>

          <div className="cat-row-categories">
            <div className="cat-pill-scroll" role="tablist" aria-label="Danh mục trang phục">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat.key}
                  className={`hp-tab ${selectedCategory === cat.key ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedCategory(cat.key);
                    setPage(1);
                  }}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <span className="cat-count-meta">
              {filteredProducts.length} sản phẩm
            </span>
          </div>

          {anchorProduct ? (
            <div className="cat-anchor-bar">
              <div className="cat-anchor-left">
                <img src={anchorProduct.imageUrl} alt="" className="cat-anchor-thumb" />
                <span>
                  Đang gợi ý phối cùng: <strong>{anchorProduct.name}</strong>
                </span>
              </div>
              <div className="cat-anchor-actions">
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={() => setFilterOnlyRecommended((v) => !v)}
                >
                  {filterOnlyRecommended ? 'Hiện tất cả' : 'Chỉ xem món hợp phối'}
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--sm"
                  onClick={() => {
                    setAnchorProduct(null);
                    setFilterOnlyRecommended(false);
                  }}
                >
                  Tắt gợi ý
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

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
        </div>
      ) : (
        <div className="cat-body">
          {!catalogLoaded ? (
            <div className="cat-grid" aria-busy="true" aria-label="Đang tải danh mục…">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <div key={idx} className="ds-card" style={{ padding: '0.75rem' }}>
                  <div className="ds-skeleton" style={{ aspectRatio: '3 / 4', width: '100%' }} />
                  <div className="ds-skeleton" style={{ height: '14px', width: '40%', marginTop: '0.75rem' }} />
                  <div className="ds-skeleton" style={{ height: '18px', width: '85%', marginTop: '0.45rem' }} />
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={<PackageSearch size={24} strokeWidth={1.75} />}
              title="Không tìm thấy sản phẩm phù hợp"
              description="Hãy thử bỏ bớt điều kiện lọc hoặc tìm kiếm với từ khóa ngắn gọn hơn."
              action={
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  onClick={handleResetFilters}
                >
                  Đặt lại toàn bộ bộ lọc
                </button>
              }
            />
          ) : (
            <>
              <div className="cat-grid">
                {paginatedItems.map(({ product, pairing, isAnchor }) => {
                  const fav = favorites.includes(product.id);
                  const docked = isInDock(product);
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onViewDetail={onViewProductDetail}
                      onTryOn={onSelectProductForTryOn}
                      topRightSlot={
                        <button
                          type="button"
                          className={`cat-fav-btn ${fav ? 'is-active' : ''}`}
                          aria-label={fav ? `Bỏ yêu thích ${product.name}` : `Thêm ${product.name} vào yêu thích`}
                          aria-pressed={fav}
                          onClick={() => favoriteStorage.toggleFavorite(product.id)}
                        >
                          <Heart size={15} strokeWidth={1.75} fill={fav ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                      }
                      footerExtra={
                        <div className="cat-card-extra">
                          <button
                            type="button"
                            className={`cat-card-mini-btn ${docked ? 'is-active' : ''}`}
                            onClick={() => handleToggleDockItem(product)}
                          >
                            <Layers size={13} strokeWidth={1.75} aria-hidden="true" />
                            <span>{docked ? 'Trong khay' : 'Khay phối'}</span>
                          </button>
                          <button
                            type="button"
                            className={`cat-card-mini-btn ${isAnchor ? 'is-active' : ''}`}
                            onClick={() => {
                              setAnchorProduct(isAnchor ? null : product);
                              setEnableAiPairing(true);
                            }}
                          >
                            <Compass size={13} strokeWidth={1.75} aria-hidden="true" />
                            <span>{pairing?.isRecommended ? `Hợp ${pairing.score}%` : isAnchor ? 'Món gốc' : 'Phối cùng'}</span>
                          </button>
                        </div>
                      }
                    />
                  );
                })}
              </div>

              {totalPages > 1 ? (
                <nav
                  aria-label="Phân trang sản phẩm"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.75rem',
                    marginTop: '2.25rem',
                  }}
                >
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Trang trước
                  </button>
                  <span style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }} className="tabular-nums">
                    Trang {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Trang sau
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </div>
      )}

      {isFilterDrawerOpen ? (
        <>
          <div
            className="ds-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setIsFilterDrawerOpen(false)}
          />
          <aside
            className="cat-filter-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Bộ lọc sản phẩm"
          >
            <div className="ds-drawer-header">
              <strong style={{ fontSize: '1rem' }}>Bộ lọc sản phẩm</strong>
              <button
                type="button"
                className="ds-icon-btn"
                aria-label="Đóng bộ lọc"
                onClick={() => setIsFilterDrawerOpen(false)}
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="ds-drawer-body">
              <div className="cat-filter-section">
                <span className="cat-filter-label">Giới tính</span>
                <div className="cat-chip-grid">
                  {GENDERS.map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      className={`hp-tab ${selectedGender === g.key ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedGender(g.key);
                        setPage(1);
                      }}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              {availableBrands.length > 0 ? (
                <div className="cat-filter-section">
                  <label htmlFor="cat-brand-filter" className="cat-filter-label">
                    Thương hiệu
                  </label>
                  <select
                    id="cat-brand-filter"
                    className="ds-select"
                    value={selectedBrand}
                    onChange={(event) => {
                      setSelectedBrand(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">Tất cả thương hiệu</option>
                    {availableBrands.map((brand) => (
                      <option key={brand} value={brand}>
                        {brand}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="cat-filter-section">
                <span className="cat-filter-label">Kích cỡ</span>
                <div className="cat-chip-grid">
                  <button
                    type="button"
                    className={`hp-tab ${selectedSize === 'all' ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedSize('all');
                      setPage(1);
                    }}
                  >
                    Tất cả
                  </button>
                  {availableSizes.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className={`hp-tab ${selectedSize === sz ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedSize(sz);
                        setPage(1);
                      }}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="cat-filter-section">
                <label htmlFor="cat-price-range" className="cat-filter-label">
                  Giá tối đa: <span className="tabular-nums">{formatMoney(String(effectiveMaxPrice))}</span>
                </label>
                <input
                  id="cat-price-range"
                  type="range"
                  min={100000}
                  max={catalogPriceCeiling}
                  step={50000}
                  value={effectiveMaxPrice}
                  onChange={(event) => {
                    setMaxPriceLimit(Number(event.target.value));
                    setPage(1);
                  }}
                />
              </div>
            </div>

            <div className="ds-drawer-footer">
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--full"
                onClick={handleResetFilters}
              >
                Đặt lại bộ lọc
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--primary ds-btn--full"
                onClick={() => setIsFilterDrawerOpen(false)}
              >
                Xem {filteredProducts.length} kết quả
              </button>
            </div>
          </aside>
        </>
      ) : null}

      <OutfitDockBar
        onOpenConfirmModal={() => setIsConfirmModalOpen(true)}
        onClearDock={() => {
          outfitDockStorage.clear();
          setAnchorProduct(null);
        }}
      />

      <OutfitConfirmationModal
        isOpen={isConfirmModalOpen}
        dock={dock}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleConfirmTryOn}
        onRemoveItem={(slot) => outfitDockStorage.removeItem(slot)}
      />
    </section>
  );
};
