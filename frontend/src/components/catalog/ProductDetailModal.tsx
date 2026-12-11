import { formatMoney } from '../../api/money';
import { cartApi } from '../../api/shoppingApi';
import { getVariants, Variant } from '../../api/paymentsApi';
import { useAuth } from '../../hooks/useAuth';
import React, { useEffect, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { AiSizeAdvisorModal } from '../ai/AiSizeAdvisorModal';
import { favoriteStorage } from '../../services/favoriteStorage';
import { outfitDockStorage } from '../../services/outfitDockStorage';
import '../../styles/aiChatWidget.css';

interface ProductDetailModalProps {
  product: Product;
  onClose: () => void;
  onSelectProductForTryOn: (product: Product, size?: string) => void;
  onSetAnchorForPairing?: (product: Product) => void;
  onAddToDock?: (product: Product, size: string) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onSelectProductForTryOn,
  onSetAnchorForPairing,
  onAddToDock,
}) => {
  const [selectedSize, setSelectedSize] = useState<string>(product.sizes[0] || 'M');
  const [selectedColor, setSelectedColor] = useState<string>(product.colors[0]?.name || '');
  const [activeThumbIndex, setActiveThumbIndex] = useState<number>(0);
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
  const [toastMessage, setToastMessage] = useState<string>('');

  useEffect(() => {
    let active = true;
    setVariantsLoading(true);
    setVariantError(false);
    getVariants(product.id).then(rows => { if (active) setVariants(rows); })
      .catch(() => { if (active) { setVariants([]); setVariantError(true); } })
      .finally(() => { if (active) setVariantsLoading(false); });
    return () => { active = false; };
  }, [product.id]);

  const selectedVariant = variants.find(item => item.size === selectedSize && item.color === selectedColor);
  const handleAddCart = async () => {
    if (!isAuthenticated) { showToast('Vui lòng đăng nhập để thêm vào giỏ hàng'); return; }
    if (user && sessionStorage.getItem(`vfit-checkout-pending-v1:${user.id}`)) { showToast('Vui lòng kiểm tra yêu cầu đặt hàng trước khi thay đổi giỏ.'); return; }
    if (!selectedVariant?.available || cartBusy) { showToast('Lựa chọn này hiện không có hàng'); return; }
    setCartBusy(true);
    try {
      await cartApi.add(selectedVariant.id, 1);
      setAddedToCart(true);
      showToast('Đã thêm vào giỏ hàng');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể thêm vào giỏ hàng');
    } finally { setCartBusy(false); }
  };

  const getSlotDetails = (p: Product) => {
    if (p.category === 'shoes' || p.accessoryType === 'shoes') return { name: 'Giày', icon: '👟' };
    if (p.category === 'accessories' || p.accessoryType) return { name: 'Phụ kiện', icon: '🕶️' };
    if (p.category === 'pants') return { name: 'Quần', icon: '👖' };
    if (p.category === 'dress') return { name: 'Váy', icon: '👗' };
    return { name: 'Áo', icon: '👕' };
  };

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

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 2500);
  };

  const handleToggleFav = () => {
    const nextState = favoriteStorage.toggleFavorite(product.id);
    setIsFavorite(nextState);
    showToast(nextState ? '❤️ Đã lưu vào hàng đợi thử đồ' : 'Đã gỡ khỏi hàng đợi thử');
  };

  const handleAddToDock = () => {
    if (onAddToDock) {
      onAddToDock(product, selectedSize);
    } else {
      outfitDockStorage.setItem(product, selectedSize);
    }
    setInDock(true);
    const details = getSlotDetails(product);
    showToast(`✓ Đã đưa vào khay thử (${details.icon} Slot ${details.name})`);
  };

  const handleSetPairing = () => {
    if (onSetAnchorForPairing) {
      onSetAnchorForPairing(product);
    }
    // Đưa luôn vào dock nếu chưa có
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
          onClick={handleAddCart}
          disabled={cartBusy || variantsLoading || !selectedVariant?.available}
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
          <span>{cartBusy ? 'Đang thêm…' : variantsLoading ? 'Đang kiểm tra hàng…' : variantError ? 'Không thể kiểm tra hàng' : !selectedVariant?.available ? 'Hết hàng' : addedToCart ? '✓ Đã thêm giỏ' : '🛒 Thêm vào giỏ'}</span>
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
              <img src={product.imageUrl} alt={`Ảnh xem trước ${product.name}`} style={{ objectFit: 'contain' }} />
            </div>
            <p style={{ color: 'var(--vfit-secondary)', fontSize: '.8rem', lineHeight: 1.6 }}>
              {product.collection === 'makehuman-20' ? 'Ảnh xem trước gốc của đúng asset MakeHuman. Màu và chất liệu được giữ theo asset.' : 'Ảnh đại diện của trang phục trong kho.'}
            </p>
          </div>
          <div className="vfit-product-info-col">
            <div>
              <div className="vfit-product-collection-meta">{product.collection === 'makehuman-20' ? 'MAKEHUMAN COMMUNITY · BỘ SƯU TẬP 20 MẪU' : product.categoryLabel}</div>
              <h2 id="asset-product-title" className="vfit-product-modal-title">{product.name}</h2>
              <div className="vfit-product-price-box" style={{ margin: '0.85rem 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <span className="vfit-price-main">{formatMoney(product.price)}</span>
                  {product.originalPrice && (
                    <span className="vfit-price-original">{formatMoney(product.originalPrice)}</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b', backgroundColor: '#f1f5f9', padding: '0.25rem 0.6rem', borderRadius: '9999px', fontWeight: 600 }}>
                    Đã bán 1.2k+
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.25rem 0.6rem', borderRadius: '9999px', backgroundColor: '#e0e7ff', color: '#3730a3' }}>
                    FREESHIP
                  </span>
                </div>
              </div>
              <p style={{ lineHeight: 1.8, color: 'var(--vfit-secondary)' }}>
                {product.fittingMode === 'body_refit' ? 'Trang phục được căn theo dáng mẫu cơ thể của bạn.' : 'Trang phục được căn theo chiều cao, giữ tư thế gốc.'}
                {' '}Bạn có thể phối cùng một món khác trong phòng thử đồ. Chưa mô phỏng tương tác vải hoặc kiểm chứng độ vừa theo size.
              </p>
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
              <p style={{ fontSize: '.8rem', color: 'var(--vfit-secondary)' }}>M là nhãn thử nghiệm cho refit, chưa phải size bán lẻ đã kiểm chứng.</p>
              {product.author && <p>Tác giả: <strong>{product.author}</strong></p>}
              {product.license && <p>Giấy phép: <strong>{product.license}</strong></p>}
              {product.sourceUrl && <a href={product.sourceUrl} target="_blank" rel="noreferrer">Xem asset và nguồn MakeHuman</a>}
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
    <div className="vfit-product-modal-backdrop" onClick={onClose}>
      <div className="vfit-product-modal-box" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="vfit-product-modal-close" onClick={onClose} aria-label="Đóng">
          Đóng
        </button>

        <div className="vfit-product-detail-layout">
          {/* Gallery */}
          <div className="vfit-product-gallery">
            <div className="vfit-main-image-viewport">
              <img src={currentDisplayImage} alt={product.name} />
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
                  <img src={thumb.url} alt={thumb.label} />
                  <span className="vfit-thumb-label">{thumb.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Info & Details */}
          <div className="vfit-product-info-col">
            <div>
              <div className="vfit-product-collection-meta">
                <span>{product.tagline} • SIGNATURE 2026</span>
                <span style={{ color: 'var(--vfit-secondary)' }}>Mã: {product.id.toUpperCase()}</span>
              </div>

              <h2 className="vfit-product-modal-title">{product.name}</h2>

              <div className="vfit-product-rating-row">
                <div className="vfit-stars">Đánh giá tốt</div>
                <strong style={{ color: 'var(--vfit-on-surface)' }}>4.9</strong>
                <span>• 120 đánh giá thực tế</span>
              </div>

              <div className="vfit-product-price-box" style={{ margin: '0.85rem 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <span className="vfit-price-main">{formatMoney(product.price)}</span>
                  {product.originalPrice && (
                    <span className="vfit-price-original">{formatMoney(product.originalPrice)}</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b', backgroundColor: '#f1f5f9', padding: '0.25rem 0.6rem', borderRadius: '9999px', fontWeight: 600 }}>
                    Đã bán 1.2k+
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.25rem 0.6rem', borderRadius: '9999px', backgroundColor: 'var(--vfit-accent-lavender)', color: 'var(--vfit-primary-container)' }}>
                    FREESHIP
                  </span>
                </div>
              </div>

              <div className="vfit-fabric-specs" style={{ marginBottom: '1rem' }}>
                <div className="vfit-spec-item"><span className="vfit-spec-title">Chất liệu</span><span className="vfit-spec-val">{product.material}</span></div>
                <div className="vfit-spec-item"><span className="vfit-spec-title">Co giãn</span><span className="vfit-spec-val">4 chiều Spandex</span></div>
                <div className="vfit-spec-item"><span className="vfit-spec-title">Form dáng</span><span className="vfit-spec-val">Regular Fit chuẩn dáng</span></div>
              </div>

              {/* Color Selection */}
              <div style={{ marginBottom: '0.85rem' }}>
                <div className="vfit-section-label"><span>Màu sắc: <strong>{selectedColor}</strong></span></div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {product.colors.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setSelectedColor(c.name)}
                      title={c.name}
                      style={{
                        width: '2rem',
                        height: '2rem',
                        borderRadius: '50%',
                        backgroundColor: c.hex,
                        border: selectedColor === c.name ? '3px solid var(--vfit-focus-ring)' : '1px solid var(--vfit-border-subtle)',
                        outline: selectedColor === c.name ? '2px solid #fff' : 'none',
                        cursor: 'pointer',
                        transform: selectedColor === c.name ? 'scale(1.15)' : 'none',
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Size Selection */}
              <div style={{ marginBottom: '0.85rem' }}>
                <div className="vfit-section-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    Kích cỡ: <strong>{selectedSize}</strong>
                    {aiRecommendedSize === selectedSize && (
                      <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: '#10b981', fontWeight: 700 }}>AI khuyên dùng</span>
                    )}
                  </span>
                  <button type="button" className="vfit-ai-size-btn" onClick={() => setIsAiSizeModalOpen(true)}>
                    <span>✨ AI gợi ý size</span>
                  </button>
                </div>
                <div className="vfit-size-pills">
                  {product.sizes.map((s) => (
                    <button key={s} type="button" className={`vfit-size-pill-btn ${selectedSize === s ? 'active' : ''}`} onClick={() => setSelectedSize(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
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
        onSelectSize={(size) => {
          setSelectedSize(size);
          setAiRecommendedSize(size);
        }}
      />
    </div>
  );
};
