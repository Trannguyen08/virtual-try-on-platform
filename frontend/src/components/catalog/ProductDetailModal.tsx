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

  const cartButtonLabel = cartBusy
    ? 'Đang thêm…'
    : variantsLoading
      ? 'Đang kiểm tra…'
      : !selectedVariant?.available
        ? 'Hết hàng'
        : addedToCart
          ? 'Đã thêm vào giỏ'
          : 'Thêm vào giỏ hàng';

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

        <div className="pdm-grid">
          <div className="pdm-media-col">
            <div className="pdm-image-stage">
              <img
                src={product.imageUrl}
                alt={product.name}
                className={product.fittingMode ? 'is-contain' : undefined}
                onError={(event) => setProductImageFallback(event.currentTarget, product)}
              />
            </div>

            {product.photoReference ? (
              <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.55, color: 'var(--color-text-secondary)' }}>
                Ảnh chụp trang phục thật dùng để tham khảo kiểu dáng. Model 3D là bản mô phỏng đại diện, không phải bản sao chính xác của sản phẩm trong ảnh.
              </p>
            ) : null}
            {product.photoView === 'back' ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Ảnh tham khảo mặt sau trang phục.
              </p>
            ) : null}
            {product.preview3dUrl ? (
              <details style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Xem thiết kế 3D</summary>
                <img
                  src={product.preview3dUrl}
                  alt={`Thiết kế 3D ${product.name}`}
                  style={{ width: '100%', maxHeight: 280, objectFit: 'contain', marginTop: '0.5rem' }}
                />
              </details>
            ) : null}
            {product.author || product.license || product.sourceUrl ? (
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                {product.author ? <span>Tác giả: <strong>{product.author}</strong></span> : null}
                {product.license ? <span>Giấy phép: <strong>{product.license}</strong></span> : null}
                {product.sourceUrl ? (
                  <a href={product.sourceUrl} target="_blank" rel="noreferrer">
                    {product.photoReference ? 'Nguồn ảnh và giấy phép sử dụng' : 'Xem asset và nguồn MakeHuman'}
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="pdm-info-col">
            <div className="pdm-meta-row">
              {product.brand ? <span className="ds-badge ds-badge--neutral">{product.brand}</span> : null}
              <span className="ds-badge ds-badge--accent">{product.categoryLabel}</span>
              <span className="ds-badge ds-badge--neutral">{getGenderLabel(product.gender)}</span>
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
