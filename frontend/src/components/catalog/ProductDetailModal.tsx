import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  Layers,
  Minus,
  Plus,
  Ruler,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import { compareMoney, formatMoney, parseMoney } from '../../api/money';
import { cartApi } from '../../api/shoppingApi';
import { getVariants, Variant } from '../../api/paymentsApi';
import { ProductReviewsResponse, reviewsApi } from '../../api/reviewsApi';
import { VoucherItem, vouchersApi } from '../../api/storeApi';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../context/ToastContext';
import { Avatar } from '../ui/Avatar';
import { Product } from '../../data/mockProducts';
import { AiSizeAdvisorModal } from '../ai/AiSizeAdvisorModal';
import { emitCartUpdated } from '../../services/cartEvents';
import { favoriteStorage } from '../../services/favoriteStorage';
import { outfitDockStorage } from '../../services/outfitDockStorage';

interface ProductDetailModalProps {
  product: Product;
  onClose: () => void;
  onSelectProductForTryOn: (product: Product, size?: string) => void;
  onSetAnchorForPairing?: (product: Product) => void;
  onAddToDock?: (product: Product, size: string) => void;
  onNavigateCart?: () => void;
  onBuyNow?: () => void;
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
  onBuyNow,
}) => {
  const titleId = useId();
  const { showToast } = useToast();
  const [selectedSize, setSelectedSize] = useState<string>(product.sizes[0] || 'M');
  const [selectedColor, setSelectedColor] = useState<string>(product.colors[0]?.name || '');
  const [quantity, setQuantity] = useState<number>(1);
  const [addedToCart, setAddedToCart] = useState<boolean>(false);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [variantsLoading, setVariantsLoading] = useState(true);
  const [variantError, setVariantError] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [buyNowBusy, setBuyNowBusy] = useState(false);
  const [productVouchers, setProductVouchers] = useState<VoucherItem[]>([]);
  const [pickedVoucherCode, setPickedVoucherCode] = useState<string>('');
  const { isAuthenticated, user } = useAuth();
  const [isAiSizeModalOpen, setIsAiSizeModalOpen] = useState<boolean>(false);
  const [aiRecommendedSize, setAiRecommendedSize] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState<boolean>(() => favoriteStorage.isFavorite(product.id));
  const [inDock, setInDock] = useState<boolean>(false);
  const [reviewsData, setReviewsData] = useState<ProductReviewsResponse | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewStarFilter, setReviewStarFilter] = useState<number | undefined>(undefined);
  const [reviewPage, setReviewPage] = useState(1);

  useEffect(() => {
    setSelectedSize(product.sizes[0] || 'M');
    setSelectedColor(product.colors[0]?.name || '');
    setQuantity(1);
    setAddedToCart(false);
    setReviewStarFilter(undefined);
    setReviewPage(1);
  }, [product.id, product.sizes, product.colors]);

  useEffect(() => {
    let active = true;
    setReviewsLoading(true);
    reviewsApi
      .listByProduct(product.id, { rating: reviewStarFilter, page: reviewPage, page_size: 5 })
      .then((res) => {
        if (active) setReviewsData(res);
      })
      .catch(() => {
        if (active) setReviewsData(null);
      })
      .finally(() => {
        if (active) setReviewsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [product.id, reviewStarFilter, reviewPage]);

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

  useEffect(() => {
    let active = true;
    vouchersApi
      .listActive(product.id)
      .then((list) => {
        if (active) setProductVouchers(list);
      })
      .catch(() => {
        if (active) setProductVouchers([]);
      });
    return () => {
      active = false;
    };
  }, [product.id, isAuthenticated]);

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
      showToast('Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.', 'warning');
      return;
    }
    if (user && sessionStorage.getItem(`vfit-checkout-pending-v1:${user.id}`)) {
      showToast('Vui lòng kiểm tra yêu cầu đặt hàng đang chờ trước khi thay đổi giỏ.', 'warning');
      return;
    }
    if (!selectedVariant?.available || cartBusy) {
      showToast('Biến thể này hiện không có sẵn hàng.', 'error');
      return;
    }
    setCartBusy(true);
    try {
      const updatedCart = await cartApi.add(selectedVariant.id, quantity);
      const totalQty = updatedCart?.items?.reduce((sum, item) => sum + item.quantity, 0);
      emitCartUpdated(totalQty);
      setAddedToCart(true);
      showToast(`Đã thêm ${quantity} sản phẩm (${selectedSize} / ${selectedColor}) vào giỏ hàng.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể thêm vào giỏ hàng.', 'error');
    } finally {
      setCartBusy(false);
    }
  };

  const handleBuyNow = async () => {
    if (!isAuthenticated) {
      showToast('Vui lòng đăng nhập để mua ngay sản phẩm.', 'warning');
      return;
    }
    if (!selectedVariant?.available || buyNowBusy) {
      showToast('Biến thể này hiện không có sẵn hàng.', 'error');
      return;
    }
    setBuyNowBusy(true);
    try {
      const updatedCart = await cartApi.add(selectedVariant.id, quantity);
      const totalQty = updatedCart?.items?.reduce((sum, item) => sum + item.quantity, 0);
      emitCartUpdated(totalQty);
      const matched = updatedCart.items.find((it) => it.variant_id === selectedVariant.id);
      if (matched) {
        sessionStorage.setItem('vfit-checkout-selected-items', JSON.stringify([matched.id]));
      }
      if (pickedVoucherCode) {
        sessionStorage.setItem('vfit-pending-product-vouchers', JSON.stringify([pickedVoucherCode]));
      }
      showToast('Đang chuyển tới trang thanh toán…', 'info', 2500);
      if (onBuyNow) {
        onBuyNow();
      } else if (onNavigateCart) {
        onNavigateCart();
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể thực hiện mua ngay.', 'error');
    } finally {
      setBuyNowBusy(false);
    }
  };

  const handleToggleFav = async () => {
    if (!isAuthenticated) {
      showToast('Vui lòng đăng nhập để lưu sản phẩm yêu thích.', 'warning');
      return;
    }
    try {
      const nextState = await favoriteStorage.toggleFavoriteAsync(product.id);
      setIsFavorite(nextState);
      showToast(
        nextState ? 'Đã lưu sản phẩm vào danh sách yêu thích.' : 'Đã gỡ sản phẩm khỏi danh sách yêu thích.',
        'success',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không thể cập nhật yêu thích.', 'error');
    }
  };

  const handleAddToDock = () => {
    if (onAddToDock) {
      onAddToDock(product, selectedSize);
    } else {
      outfitDockStorage.setItem(product, selectedSize);
    }
    setInDock(true);
    showToast(`Đã đưa vào khay phối đồ (vị trí ${slotName}).`, 'success');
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
      ? 'Đang kiểm tra hàng…'
      : variantError
        ? 'Không thể kiểm tra hàng'
        : !selectedVariant?.available
          ? 'Hết hàng'
          : addedToCart
            ? 'Đã thêm vào giỏ · Thêm nữa'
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
              {product.imageUrl ? (
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className={product.fittingMode ? 'is-contain' : undefined}
                />
              ) : (
                <span style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
                  Chưa có hình ảnh
                </span>
              )}
            </div>

            <div className="pdm-spec-list">
              <div className="pdm-spec-cell">
                <span className="pdm-spec-label">Chất liệu</span>
                <span className="pdm-spec-value">{product.material}</span>
              </div>
              <div className="pdm-spec-cell">
                <span className="pdm-spec-label">Phân loại</span>
                <span className="pdm-spec-value">
                  {product.categoryLabel} · {getGenderLabel(product.gender)}
                </span>
              </div>
              {selectedVariant?.sku ? (
                <div className="pdm-spec-cell">
                  <span className="pdm-spec-label">Mã SKU</span>
                  <span className="pdm-spec-value tabular-nums">{selectedVariant.sku}</span>
                </div>
              ) : null}
              {product.author ? (
                <div className="pdm-spec-cell">
                  <span className="pdm-spec-label">Nguồn 3D</span>
                  <span className="pdm-spec-value">
                    {product.author}{product.license ? ` (${product.license})` : ''}
                  </span>
                </div>
              ) : null}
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

            {productVouchers.length > 0 ? (
              <div
                data-testid="pdm-product-vouchers"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '0.4rem',
                  marginBottom: '0.65rem',
                }}
              >
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Ưu đãi riêng:</span>
                {productVouchers.map((v) => {
                  const picked = pickedVoucherCode === v.code;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setPickedVoucherCode(picked ? '' : v.code);
                        navigator.clipboard?.writeText(v.code).catch(() => {});
                        if (!picked) {
                          sessionStorage.setItem('vfit-pending-product-vouchers', JSON.stringify([v.code]));
                          showToast(`Đã lưu mã ${v.code} cho sản phẩm này (tự áp dụng khi Mua ngay).`, 'success');
                        } else {
                          sessionStorage.removeItem('vfit-pending-product-vouchers');
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.22rem 0.55rem',
                        borderRadius: 7,
                        border: `1px dashed ${picked ? '#2563eb' : '#94a3b8'}`,
                        background: picked ? '#eff6ff' : '#f8fafc',
                        color: picked ? '#1d4ed8' : '#0f172a',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                      title={`Áp dụng riêng cho sản phẩm này${Number(v.minimum_subtotal) > 0 ? ` · Từ ${formatMoney(v.minimum_subtotal)}` : ''}`}
                    >
                      <Tag size={11} className="vfit-svg-visible" />
                      <span>
                        {v.code} · {v.kind === 'percent' ? `-${v.value}%` : `-${formatMoney(v.value)}`}
                      </span>
                      {v.new_user_only ? (
                        <span style={{ fontSize: '0.66rem', color: '#a16207' }}>· Mới</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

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

            <div className="pdm-cta-stack">
              <div className="pdm-cta-primary-row">
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--lg"
                  onClick={() => void handleBuyNow()}
                  disabled={buyNowBusy || cartBusy || variantsLoading || !selectedVariant?.available}
                  data-testid="pdm-buy-now-btn"
                >
                  <Zap size={17} strokeWidth={2} aria-hidden="true" />
                  <span>{buyNowBusy ? 'Đang xử lý…' : 'Mua ngay'}</span>
                </button>

                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--lg"
                  onClick={() => void handleAddCart()}
                  disabled={cartBusy || buyNowBusy || variantsLoading || !selectedVariant?.available}
                >
                  {addedToCart ? (
                    <Check size={17} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ShoppingBag size={17} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{cartButtonLabel}</span>
                </button>
              </div>

              <button
                type="button"
                className="ds-btn ds-btn--accent ds-btn--md"
                style={{ width: '100%' }}
                onClick={() => {
                  onClose();
                  onSelectProductForTryOn(product, selectedSize);
                }}
              >
                <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Thử trên Model 3D</span>
              </button>

              <div className="pdm-tools-row">
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={() => void handleToggleFav()}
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

        {/* Product Reviews Section with Star Filter & Pagination */}
        <div className="pdm-reviews-section" data-testid="pdm-reviews-section">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginBottom: '0.9rem',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
                Đánh giá từ khách hàng
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.25rem', fontSize: '0.84rem', color: '#475569' }}>
                <Star size={15} fill="#f59e0b" color="#f59e0b" className="vfit-svg-visible" />
                <strong style={{ color: '#0f172a' }}>{reviewsData?.average_rating?.toFixed(1) ?? '0.0'}</strong>
                <span>/ 5 ({reviewsData?.total_reviews ?? 0} đánh giá)</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`ds-btn ds-btn--sm ${reviewStarFilter === undefined ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                onClick={() => {
                  setReviewStarFilter(undefined);
                  setReviewPage(1);
                }}
              >
                Tất cả ({reviewsData?.total_reviews ?? 0})
              </button>
              {[5, 4, 3, 2, 1].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`ds-btn ds-btn--sm ${reviewStarFilter === star ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                  onClick={() => {
                    setReviewStarFilter(star);
                    setReviewPage(1);
                  }}
                >
                  {star} ★ ({reviewsData?.rating_counts?.[String(star)] ?? 0})
                </button>
              ))}
            </div>
          </div>

          {reviewsLoading ? (
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>Đang tải đánh giá…</p>
          ) : !reviewsData || reviewsData.items.length === 0 ? (
            <div
              style={{
                padding: '1.15rem',
                borderRadius: '10px',
                border: '1px dashed #cbd5e1',
                background: '#f8fafc',
                textAlign: 'center',
                color: '#64748b',
                fontSize: '0.85rem',
              }}
            >
              {reviewStarFilter
                ? `Chưa có đánh giá ${reviewStarFilter} sao nào cho sản phẩm này.`
                : 'Chưa có đánh giá nào cho sản phẩm này.'}
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {reviewsData.items.map((rev) => (
                  <div
                    key={rev.id}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '10px',
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                        <Avatar src={rev.user_avatar ?? undefined} name={rev.user_name} size={30} />
                        <div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0f172a' }}>{rev.user_name}</div>
                          <div style={{ display: 'flex', gap: '0.15rem' }}>
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                size={12}
                                className="vfit-svg-visible"
                                fill={s <= rev.rating ? '#f59e0b' : 'none'}
                                color={s <= rev.rating ? '#f59e0b' : '#cbd5e1'}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                      <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        {new Date(rev.created_at).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                    {rev.comment ? (
                      <p style={{ margin: '0.55rem 0 0', fontSize: '0.86rem', color: '#334155', lineHeight: 1.5 }}>
                        {rev.comment}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>

              {reviewsData.total_pages > 1 ? (
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', marginTop: '0.85rem' }}>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={reviewPage <= 1}
                    onClick={() => setReviewPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} className="vfit-svg-visible" />
                    <span>Trước</span>
                  </button>
                  <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    Trang {reviewsData.page} / {reviewsData.total_pages}
                  </span>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={reviewPage >= reviewsData.total_pages}
                    onClick={() => setReviewPage((p) => Math.min(reviewsData.total_pages, p + 1))}
                  >
                    <span>Sau</span>
                    <ChevronRight size={14} className="vfit-svg-visible" />
                  </button>
                </div>
              ) : null}
            </>
          )}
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
