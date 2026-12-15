import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Heart,
  Layers,
  Minus,
  Plus,
  Ruler,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { compareMoney, formatMoney, parseMoney } from '../../api/money';
import { cartApi } from '../../api/shoppingApi';
import { getVariants, Variant } from '../../api/paymentsApi';
import { useAuth } from '../../hooks/useAuth';
import { Product } from '../../data/mockProducts';
import { AiSizeAdvisorModal } from '../ai/AiSizeAdvisorModal';
import { emitCartUpdated } from '../../services/cartEvents';
import { favoriteStorage } from '../../services/favoriteStorage';
import { outfitDockStorage } from '../../services/outfitDockStorage';
import { setProductImageFallback } from '../../data/garmentPresentation';
import '../../styles/aiChatWidget.css';

interface ProductDetailModalProps {
  product: Product;
  onClose: () => void;
  onSelectProductForTryOn: (product: Product, size?: string) => void;
  onSetAnchorForPairing?: (product: Product) => void;
  onAddToDock?: (product: Product, size: string) => void;
  onNavigateCart?: () => void;
}

function getSlotLabel(p: Product): string {
  if (p.category === 'shoes' || p.accessoryType === 'shoes') return 'Giày';
  if (p.category === 'accessories' || p.accessoryType) return 'Phụ kiện';
  if (p.category === 'pants') return 'Quần';
  if (p.category === 'dress') return 'Váy';
  return 'Áo';
}

function getGenderLabel(gender: Product['gender']): string {
  if (gender === 'menswear') return 'Nam';
  if (gender === 'womenswear') return 'Nữ';
  return 'Unisex';
}

function computeDiscountPct(price: string, originalPrice?: string | null): number | null {
  if (!originalPrice) return null;
  try {
    const p = parseMoney(price);
    const o = parseMoney(originalPrice);
    if (o <= 0n || compareMoney(originalPrice, price) <= 0) return null;
    const pct = Number(((o - p) * 100n) / o);
    return pct > 0 && pct < 100 ? pct : null;
  } catch {
    return null;
  }
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onSelectProductForTryOn,
  onSetAnchorForPairing,
  onAddToDock,
  onNavigateCart,
}) => {
  const titleId = useId();
  const [selectedSize, setSelectedSize] = useState<string>(product.sizes[0] || 'M');
  const [selectedColor, setSelectedColor] = useState<string>(product.colors[0]?.name || '');
  const [quantity, setQuantity] = useState<number>(1);
  const [addedToCart, setAddedToCart] = useState<boolean>(false);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [variantsLoading, setVariantsLoading] = useState(true);
  const [variantError, setVariantError] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const { isAuthenticated, user } = useAuth();
  const [isAiSizeModalOpen, setIsAiSizeModalOpen] = useState<boolean>(false);
  const [aiRecommendedSize, setAiRecommendedSize] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState<boolean>(() => favoriteStorage.isFavorite(product.id));
  const [inDock, setInDock] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  useEffect(() => {
    setSelectedSize(product.sizes[0] || 'M');
    setSelectedColor(product.colors[0]?.name || '');
    setQuantity(1);
    setAddedToCart(false);
    setFeedback(null);
  }, [product.id, product.sizes, product.colors]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isAiSizeModalOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isAiSizeModalOpen]);

  useEffect(() => {
    let active = true;
    setVariantsLoading(true);
    setVariantError(false);
    getVariants(product.id)
      .then((rows) => {
        if (active) setVariants(rows);
      })
      .catch(() => {
        if (active) {
          setVariants([]);
          setVariantError(true);
        }
      })
      .finally(() => {
        if (active) setVariantsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [product.id]);

  useEffect(() => {
    const checkDock = () => {
      const dock = outfitDockStorage.getDock();
      setInDock(
        dock.top?.product.id === product.id ||
          dock.bottom?.product.id === product.id ||
          dock.shoes?.product.id === product.id ||
          dock.accessories?.product.id === product.id
      );
    };
    checkDock();
    const unsubDock = outfitDockStorage.subscribe(checkDock);
    const unsubFav = favoriteStorage.subscribe(() => {
      setIsFavorite(favoriteStorage.isFavorite(product.id));
    });
    return () => {
      unsubDock();
      unsubFav();
    };
  }, [product.id]);

  const selectedVariant = useMemo(
    () => variants.find((item) => item.size === selectedSize && item.color === selectedColor),
    [variants, selectedSize, selectedColor]
  );

  const maxQuantity = selectedVariant && selectedVariant.stock_quantity > 0
    ? Math.min(99, selectedVariant.stock_quantity)
    : 1;

  useEffect(() => {
    setQuantity((prev) => Math.max(1, Math.min(prev, maxQuantity)));
  }, [maxQuantity]);

  const displayPrice = selectedVariant?.price ?? product.price;
  const discountPct = computeDiscountPct(displayPrice, product.originalPrice);
  const slotName = getSlotLabel(product);

  const handleAddCart = async () => {
    if (!isAuthenticated) {
      setFeedback({ text: 'Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.', tone: 'error' });
      return;
    }
    if (user && sessionStorage.getItem(`vfit-checkout-pending-v1:${user.id}`)) {
      setFeedback({ text: 'Vui lòng kiểm tra yêu cầu đặt hàng đang chờ trước khi thay đổi giỏ.', tone: 'error' });
      return;
    }
    if (!selectedVariant?.available || cartBusy) {
      setFeedback({ text: 'Biến thể này hiện không có sẵn hàng.', tone: 'error' });
      return;
    }
    setCartBusy(true);
    setFeedback(null);
    try {
      const updatedCart = await cartApi.add(selectedVariant.id, quantity);
      const totalQty = updatedCart?.items?.reduce((sum, item) => sum + item.quantity, 0);
      emitCartUpdated(totalQty);
      setAddedToCart(true);
      setFeedback({ text: `Đã thêm ${quantity} sản phẩm (${selectedSize} / ${selectedColor}) vào giỏ hàng.`, tone: 'success' });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : 'Không thể thêm vào giỏ hàng.',
        tone: 'error',
      });
    } finally {
      setCartBusy(false);
    }
  };

  const handleToggleFav = () => {
    const nextState = favoriteStorage.toggleFavorite(product.id);
    setIsFavorite(nextState);
    setFeedback({
      text: nextState ? 'Đã lưu sản phẩm vào danh sách yêu thích.' : 'Đã gỡ sản phẩm khỏi danh sách yêu thích.',
      tone: 'success',
    });
  };

  const handleAddToDock = () => {
    if (onAddToDock) {
      onAddToDock(product, selectedSize);
    } else {
      outfitDockStorage.setItem(product, selectedSize);
    }
    setInDock(true);
    setFeedback({ text: `Đã đưa vào khay phối đồ (vị trí ${slotName}).`, tone: 'success' });
  };

  const handleSetPairing = () => {
    if (onSetAnchorForPairing) {
      onSetAnchorForPairing(product);
    }
    outfitDockStorage.setItem(product, selectedSize);
    onClose();
  };

  const slotName = getSlotDetails(product).name;

  // Common Action Buttons Toolbar component
  const renderActionButtons = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginTop: '1rem' }}>
      {/* Primary CTA: Thử đồ ngay */}
      <button
        type="button"
        className="vfit-btn-try-now"
        style={{
          width: '100%',
          height: '3rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          fontSize: '0.9rem',
          fontWeight: 800,
          borderRadius: '12px',
          background: 'linear-gradient(135deg, #1e1b4b 0%, #31104b 100%)',
          color: '#ffffff',
          border: 'none',
          cursor: 'pointer',
          boxShadow: '0 4px 14px rgba(30, 27, 75, 0.35)',
        }}
        onClick={() => {
          onClose();
          onSelectProductForTryOn(product, selectedSize);
        }}
      >
        <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
        <span>THỬ VÀ PHỐI ĐỒ TRÊN MODEL 3D</span>
      </button>

      {/* Row 2: Đưa vào khay thử đồ + Gợi ý phối đồ */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={handleAddToDock}
          style={{
            padding: '0.65rem 0.5rem',
            borderRadius: '10px',
            backgroundColor: inDock ? '#ecfdf5' : '#f5f3ff',
            color: inDock ? '#059669' : '#7c3aed',
            border: `1.5px solid ${inDock ? '#10b981' : '#c4b5fd'}`,
            fontSize: '0.8rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            transition: 'all 0.2s',
          }}
        >
          <span>{inDock ? '✓ Đã ở trong khay' : `✨ Đưa vào khay ${slotName}`}</span>
        </button>

        <button
          type="button"
          onClick={handleSetPairing}
          title="Đặt món này làm tâm điểm để AI Stylist gợi ý đồ đi cùng"
          style={{
            padding: '0.65rem 0.5rem',
            borderRadius: '10px',
            backgroundColor: '#faf5ff',
            color: '#9333ea',
            border: '1.5px solid #d8b4fe',
            fontSize: '0.8rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            transition: 'all 0.2s',
          }}
        >
          <span>🎯 Tìm đồ phối cùng</span>
        </button>
      </div>

      {/* Row 3: Hàng đợi thử / Yêu thích + Giỏ hàng */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={handleToggleFav}
          style={{
            padding: '0.6rem 0.5rem',
            borderRadius: '10px',
            backgroundColor: isFavorite ? '#fff1f2' : '#f8fafc',
            color: isFavorite ? '#e11d48' : '#475569',
            border: `1px solid ${isFavorite ? '#fda4af' : '#cbd5e1'}`,
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
          }}
        >
          <span>{isFavorite ? '❤️ Đã lưu hàng đợi' : '🤍 Lưu hàng đợi thử'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setAddedToCart(true);
            showToast('🛒 Đã thêm vào giỏ hàng');
          }}
          style={{
            padding: '0.6rem 0.5rem',
            borderRadius: '10px',
            backgroundColor: addedToCart ? '#ecfdf5' : '#f8fafc',
            color: addedToCart ? '#059669' : '#475569',
            border: `1px solid ${addedToCart ? '#6ee7b7' : '#cbd5e1'}`,
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
          }}
        >
          <span>{addedToCart ? '✓ Đã thêm giỏ' : '🛒 Thêm vào giỏ'}</span>
        </button>
      </div>

      {/* Toast Feedback Message */}
      {toastMessage && (
        <div
          style={{
            backgroundColor: '#1e1b4b',
            color: '#ffffff',
            padding: '0.45rem 0.75rem',
            borderRadius: '8px',
            fontSize: '0.75rem',
            textAlign: 'center',
            fontWeight: 700,
            animation: 'fadeIn 0.2s',
          }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );

  if (product.fittingMode) return (
    <div className="vfit-product-modal-backdrop" onClick={onClose}>
      <div className="vfit-product-modal-box" role="dialog" aria-modal="true" aria-labelledby="asset-product-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="vfit-product-modal-close" onClick={onClose} aria-label="Đóng">Đóng</button>
        <div className="vfit-product-detail-layout">
          <div className="vfit-product-gallery">
            <div className="vfit-main-image-viewport" style={{ background: '#f3f4f6' }}>
              <img src={product.imageUrl} alt={`Ảnh xem trước ${product.name}`}
                onError={(event) => setProductImageFallback(event.currentTarget, product)}
                style={{ objectFit: 'contain' }} />
            </div>
            <p style={{ color: 'var(--vfit-secondary)', fontSize: '.8rem', lineHeight: 1.6 }}>
              {product.photoReference ? 'Ảnh chụp trang phục thật dùng để tham khảo kiểu dáng. Model 3D là bản mô phỏng đại diện, không phải bản sao chính xác của sản phẩm trong ảnh.' : product.collection === 'makehuman-20' ? 'Ảnh xem trước gốc của đúng asset MakeHuman. Màu và chất liệu được giữ theo asset.' : 'Ảnh đại diện của trang phục trong kho.'}
            </p>
            {product.photoView === 'back' && <p style={{ fontSize: '.8rem', color: 'var(--vfit-secondary)' }}>Ảnh tham khảo mặt sau trang phục.</p>}
            {product.preview3dUrl && <details><summary>Xem thiết kế 3D (ảnh trước cập nhật màu)</summary><img src={product.preview3dUrl} alt={`Thiết kế 3D ${product.name}`} style={{ width: '100%', maxHeight: 320, objectFit: 'contain' }} /></details>}
          </div>
          <div className="vfit-product-info-col">
            <div>
              <div className="vfit-product-collection-meta">{product.collection === 'makehuman-20' ? 'MAKEHUMAN COMMUNITY · BỘ SƯU TẬP 20 MẪU' : product.categoryLabel}</div>
              <h2 id="asset-product-title" className="vfit-product-modal-title">{product.name}</h2>
              <div className="vfit-product-price-box" style={{ margin: '0.85rem 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <span className="vfit-price-main">{product.price ? `${product.price.toLocaleString('vi-VN')}₫` : '389.000₫'}</span>
                  {product.originalPrice && (
                    <span className="vfit-price-original">{product.originalPrice.toLocaleString('vi-VN')}₫</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b', backgroundColor: '#f1f5f9', padding: '0.25rem 0.6rem', borderRadius: '9999px', fontWeight: 600 }}>
                    {product.id.startsWith('studio-') ? 'Giá tham khảo demo' : 'Bộ sưu tập'}
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.25rem 0.6rem', borderRadius: '9999px', backgroundColor: '#e0e7ff', color: '#3730a3' }}>
                    {product.id.startsWith('studio-') ? 'Thử đồ 3D' : 'FREESHIP'}
                  </span>
                </div>
              </div>
              <p style={{ lineHeight: 1.8, color: 'var(--vfit-secondary)' }}>
                {product.fittingMode === 'body_refit' ? 'Trang phục được căn theo dáng mẫu cơ thể của bạn.' : 'Trang phục được căn theo chiều cao, giữ tư thế gốc.'}
                {' '}Bạn có thể phối cùng một món khác trong phòng thử đồ. Chưa mô phỏng tương tác vải vật lý.
              </p>
              {product.description && <p style={{ lineHeight: 1.7, color: 'var(--vfit-secondary)', fontSize: '.85rem' }}>{product.description.split(' Nguồn ảnh:')[0]}</p>}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--vfit-on-surface)' }}>
                  Kích cỡ: <strong>{selectedSize}</strong>
                  {aiRecommendedSize === selectedSize && (
                    <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: '#10b981', fontWeight: 700 }}>
                      ✓ AI khuyên dùng
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '0.4rem 0.85rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(79, 70, 229, 0.25)',
                  }}
                  onClick={() => setIsAiSizeModalOpen(true)}
                >
                  <span>✨ AI Gợi Ý Size</span>
                </button>
              </div>
              <div className="vfit-size-pills">
                {product.sizes.map((size) => (
                  <button key={size} type="button" className={`vfit-size-pill-btn ${selectedSize === size ? 'active' : ''}`} aria-pressed={selectedSize === size} onClick={() => setSelectedSize(size)}>
                    {size}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: '.8rem', color: 'var(--vfit-secondary)' }}>{product.id.startsWith('studio-') ? 'Bảng size và chất liệu dùng cho demo Fit, không phải bảng size chính thức của thương hiệu trong ảnh.' : 'Size thử nghiệm cho refit, chưa phải size bán lẻ đã kiểm chứng.'}</p>
              {product.author && <p>Tác giả: <strong>{product.author}</strong></p>}
              {product.license && <p>Giấy phép: <strong>{product.license}</strong></p>}
              {product.sourceUrl && <a href={product.sourceUrl} target="_blank" rel="noreferrer">{product.photoReference ? 'Nguồn ảnh và giấy phép sử dụng' : 'Xem asset và nguồn MakeHuman'}</a>}
            </div>

            {/* Complete Functional Action Buttons */}
            {renderActionButtons()}
          </div>
        </div>
      </div>

      {/* AI Size Advisor Modal */}
      <AiSizeAdvisorModal
        isOpen={isAiSizeModalOpen}
        onClose={() => setIsAiSizeModalOpen(false)}
        product={product}
        currentSize={selectedSize}
        onSelectSize={(size) => {
          setSelectedSize(size);
          setAiRecommendedSize(size);
        }}
        onApplyTryOn={(size) => {
          setSelectedSize(size);
          setAiRecommendedSize(size);
          setIsAiSizeModalOpen(false);
          onClose();
          onSelectProductForTryOn(product, size);
        }}
      />
    </div>
  );

  // 4 curated gallery angles matching the design
  const galleryImages = [
    { label: 'Mặt trước', url: product.imageUrl },
    { label: 'Mặt sau', url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDNF0MBVOtBwrL7nvJKDK2sQAxPIJGrkEQZFH0727_0ebQTcCY_JxMCCkmpQz3xx1SBr-OsAKmLiW9cr8JvZvH7aN9h-v9rjEY_DCyIL4ucf2EQ6PelrIAnF8vP056CpGebqh-84TtVCtcLjjFzi4_dQ18GzhYHo2cFYUDa1wITDa-OWRGox7gKwioFMyg9xKxr4IIylv3mbZFJwCABdBxojgy8ZqbnZp481Jtm7nHnr8lFzeN04i_OSg' },
    { label: 'Chất vải', url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAqd48qLPVC0rcImqFtSwTXGbgO-dUNwS4NG-1-dAQgonX9EnjvDDf5O9MSHBNJu9FByEJZpL83UVS2fIdNCpXnu5W9FHDm47qWVwNknDCdneHiWWd_NQ-9sF_R3ncfzUCSpcOkdA0VTdZ-3ZD-XS9y9RSbWuA_-N0G7hV2urqYyG-F790CyYaUEkmQD3xP9AINQlFK7UgDhgInjfhPRTqz1AJBiTz_-miWT_K1C5QSNAcu4rci9zxq4A' },
    { label: 'Mẫu mặc', url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuD8ZOVz0jvOcmvEzRCSYFy_uL29KfkX9w0DPxL_nXTDZPOAKk79N4OHEHf65-tZ6jvkQDWn6j5_MYBkxjSrzMGzxQhj8bcWUqPijEzaZgREJrqXVpAF42PgIUW6kApDNGnl4pt1Gytvg3EN7lK_Ca_B9HPlQCBst6oOzj7bEUtfuAHa8jB9NTaDJvVjKCGnTofqO5k4BHqVkXSQva1TecQyJ2jtzRZaS1evE_QpU1oKY8ykM_YjlXC82A' },
  ];

  const currentDisplayImage = galleryImages[activeThumbIndex]?.url || product.imageUrl;

  return (
    <div
      className="pdm-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="pdm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <button
          type="button"
          className="pdm-close-btn"
          onClick={onClose}
          aria-label="Đóng cửa sổ chi tiết sản phẩm"
        >
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>

        <div className="vfit-product-detail-layout">
          {/* Gallery */}
          <div className="vfit-product-gallery">
            <div className="vfit-main-image-viewport">
              <img src={currentDisplayImage} alt={product.name}
                onError={(event) => setProductImageFallback(event.currentTarget, product)} />
              <div className="vfit-ai-tag-float">
                <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                </svg>
                <span>AI READY • THỬ ĐỒ 3D</span>
              </div>
            </div>

            <div className="vfit-thumbs-strip">
              {galleryImages.map((thumb, idx) => (
                <button
                  key={thumb.label}
                  type="button"
                  className={`vfit-thumb-btn ${activeThumbIndex === idx ? 'active' : ''}`}
                  onClick={() => setActiveThumbIndex(idx)}
                >
                  <img src={thumb.url} alt={thumb.label}
                    onError={(event) => setProductImageFallback(event.currentTarget, product)} />
                  <span className="vfit-thumb-label">{thumb.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pdm-info-col">
            <div className="pdm-meta-row">
              {product.brand ? <span className="ds-badge ds-badge--neutral">{product.brand}</span> : null}
              <span className="ds-badge ds-badge--accent">{product.categoryLabel}</span>
              {discountPct !== null ? <span className="ds-badge ds-badge--danger">-{discountPct}%</span> : null}
            </div>

            <h2 id={titleId} className="pdm-title">
              {product.name}
            </h2>

            <div className="pdm-price-block">
              <span className="pdm-price">{formatMoney(displayPrice)}</span>
              {discountPct !== null && product.originalPrice ? (
                <span className="pdm-original-price">{formatMoney(product.originalPrice)}</span>
              ) : null}
            </div>

            <div className="pdm-stock-row" role="status" aria-live="polite">
              {variantsLoading ? (
                <span className="ds-badge ds-badge--neutral">Đang kiểm tra tồn kho…</span>
              ) : variantError ? (
                <span className="ds-badge ds-badge--warning">Không thể kiểm tra tồn kho lúc này</span>
              ) : selectedVariant?.available ? (
                <span className="ds-badge ds-badge--success">
                  Còn {selectedVariant.stock_quantity} sản phẩm
                </span>
              ) : (
                <span className="ds-badge ds-badge--danger">Biến thể đã chọn hiện hết hàng</span>
              )}
            </div>

            {product.colors.length > 0 ? (
              <div className="pdm-section">
                <div className="pdm-section-head">
                  <span>Màu sắc: {selectedColor}</span>
                </div>
                <div className="pdm-color-list" role="radiogroup" aria-label="Chọn màu sắc">
                  {product.colors.map((color) => (
                    <button
                      key={color.name}
                      type="button"
                      role="radio"
                      aria-checked={selectedColor === color.name}
                      className={`pdm-color-chip ${selectedColor === color.name ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedColor(color.name);
                        setAddedToCart(false);
                      }}
                    >
                      <span
                        className="pdm-swatch"
                        style={{ backgroundColor: color.hex }}
                        aria-hidden="true"
                      />
                      <span>{color.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="pdm-section">
              <div className="pdm-section-head">
                <span>
                  Kích cỡ: {selectedSize}
                  {aiRecommendedSize ? ` (AI gợi ý: ${aiRecommendedSize})` : ''}
                </span>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--sm"
                  style={{ minHeight: '1.85rem', padding: '0 0.5rem' }}
                  onClick={() => setIsAiSizeModalOpen(true)}
                >
                  <Ruler size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Tư vấn size AI</span>
                </button>
              </div>
              <div className="pdm-size-list" role="radiogroup" aria-label="Chọn kích cỡ">
                {product.sizes.map((size) => (
                  <button
                    key={size}
                    type="button"
                    role="radio"
                    aria-checked={selectedSize === size}
                    className={`pdm-size-pill ${selectedSize === size ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedSize(size);
                      setAddedToCart(false);
                    }}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            {selectedVariant?.available ? (
              <div className="pdm-section">
                <span className="pdm-section-head">Số lượng</span>
                <div className="pdm-qty-row">
                  <div className="pdm-stepper">
                    <button
                      type="button"
                      aria-label="Giảm số lượng"
                      disabled={quantity <= 1 || cartBusy}
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      <Minus size={15} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <span>{quantity}</span>
                    <button
                      type="button"
                      aria-label="Tăng số lượng"
                      disabled={quantity >= maxQuantity || cartBusy}
                      onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
                    >
                      <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {feedback ? (
              <div
                className={`pdm-feedback-bar ${feedback.tone === 'error' ? 'pdm-feedback-bar--error' : ''}`}
                role={feedback.tone === 'error' ? 'alert' : 'status'}
              >
                <span>{feedback.text}</span>
                {addedToCart && onNavigateCart ? (
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    onClick={onNavigateCart}
                  >
                    Xem giỏ hàng
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="pdm-cta-stack">
              <div className="pdm-cta-primary-row">
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--lg"
                  onClick={handleAddCart}
                  disabled={cartBusy || variantsLoading || !selectedVariant?.available}
                >
                  {addedToCart ? (
                    <Check size={17} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ShoppingBag size={17} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{cartButtonLabel}</span>
                </button>

                <button
                  type="button"
                  className="ds-btn ds-btn--accent ds-btn--lg"
                  onClick={() => {
                    onClose();
                    onSelectProductForTryOn(product, selectedSize);
                  }}
                >
                  <Sparkles size={17} strokeWidth={1.75} aria-hidden="true" />
                  <span>Thử trên Model 3D</span>
                </button>
              </div>

              <div className="pdm-tools-row">
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={handleToggleFav}
                >
                  <Heart
                    size={15}
                    strokeWidth={1.75}
                    fill={isFavorite ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  <span>{isFavorite ? 'Đã yêu thích' : 'Yêu thích'}</span>
                </button>

                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={handleAddToDock}
                >
                  <Layers size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{inDock ? 'Đã ở khay phối' : `Khay ${slotName}`}</span>
                </button>

                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={handleSetPairing}
                >
                  <Compass size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>Tìm đồ phối</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <AiSizeAdvisorModal
        isOpen={isAiSizeModalOpen}
        product={product}
        currentSize={selectedSize}
        onClose={() => setIsAiSizeModalOpen(false)}
        onSelectSize={(recSize) => {
          setSelectedSize(recSize);
          setAiRecommendedSize(recSize);
          setIsAiSizeModalOpen(false);
        }}
        onApplyTryOn={(recSize) => {
          setIsAiSizeModalOpen(false);
          onClose();
          onSelectProductForTryOn(product, recSize);
        }}
      />
    </div>
  );
};
