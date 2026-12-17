import React from 'react';
import { Eye, Sparkles } from 'lucide-react';
import { compareMoney, formatMoney, parseMoney } from '../../api/money';
import { Product } from '../../data/mockProducts';
import { setProductImageFallback } from '../../data/garmentPresentation';

interface ProductCardProps {
  product: Product;
  onViewDetail?: (product: Product) => void;
  onTryOn: (product: Product) => void;
  topRightSlot?: React.ReactNode;
  footerExtra?: React.ReactNode;
}

function getDiscountPercent(price: string, originalPrice?: string | null): number | null {
  if (!originalPrice) return null;
  try {
    const p = parseMoney(price);
    const orig = parseMoney(originalPrice);
    if (orig <= 0n || compareMoney(originalPrice, price) <= 0) return null;
    const pct = Number(((orig - p) * 100n) / orig);
    return pct > 0 && pct < 100 ? pct : null;
  } catch {
    return null;
  }
}

export const ProductCard: React.FC<ProductCardProps> = React.memo(({
  product,
  onViewDetail,
  onTryOn,
  topRightSlot,
  footerExtra,
}) => {
  const discountPct = getDiscountPercent(product.price, product.originalPrice);
  const handleInspect = () => {
    if (onViewDetail) {
      onViewDetail(product);
    } else {
      onTryOn(product);
    }
  };

  return (
    <article className="ds-product-card">
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className="ds-product-media-btn"
          onClick={handleInspect}
          aria-label={`Xem chi tiết ${product.name}`}
        >
          <img
            src={product.gridImageUrl || product.imageUrl}
            alt={product.name}
            loading="lazy"
            width={360}
            height={480}
            className={product.fittingMode ? 'is-contain' : undefined}
            onError={(event) => setProductImageFallback(event.currentTarget, product)}
          />
        </button>

        <div className="ds-product-badges">
          {discountPct !== null ? (
            <span className="ds-badge ds-badge--danger">-{discountPct}%</span>
          ) : null}
          {product.isHot ? <span className="ds-badge ds-badge--warning">Bán chạy</span> : null}
          {product.isCustom ? <span className="ds-badge ds-badge--accent">Tự tạo 3D</span> : null}
        </div>

        {topRightSlot ? (
          <div style={{ position: 'absolute', top: '0.625rem', right: '0.625rem', zIndex: 2 }}>
            {topRightSlot}
          </div>
        ) : null}
      </div>

      <div className="ds-product-body">
        <div className="ds-product-meta">
          <span>{product.brand || product.categoryLabel}</span>
          <span>{product.categoryLabel}</span>
        </div>

        <button
          type="button"
          className="ds-product-title-btn"
          onClick={handleInspect}
        >
          {product.name}
        </button>

        <div className="ds-product-price-row">
          <span className="ds-product-price">{formatMoney(product.price)}</span>
          {discountPct !== null && product.originalPrice ? (
            <span className="ds-product-original-price">{formatMoney(product.originalPrice)}</span>
          ) : null}
        </div>

        <div className="ds-product-actions">
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            onClick={handleInspect}
          >
            <Eye size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Chi tiết</span>
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--primary ds-btn--sm"
            onClick={() => onTryOn(product)}
          >
            <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Thử 3D</span>
          </button>
        </div>

        {footerExtra}
      </div>
    </article>
  );
});

ProductCard.displayName = 'ProductCard';
