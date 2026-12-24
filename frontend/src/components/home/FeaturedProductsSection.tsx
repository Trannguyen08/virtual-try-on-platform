import React, { useMemo, useState } from 'react';
import { PackageSearch } from 'lucide-react';
import { Product } from '../../data/mockProducts';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { EmptyState } from '../ui/EmptyState';
import { ProductCard } from '../ui/ProductCard';

interface FeaturedProductsSectionProps {
  onSelectProductForTryOn: (product: Product) => void;
  onViewProductDetail?: (product: Product) => void;
  onViewAllCatalog: () => void;
}

const CATEGORIES = [
  { key: 'all', label: 'Tất cả' },
  { key: 't_shirt', label: 'Áo thun' },
  { key: 'shirt', label: 'Áo sơ mi' },
  { key: 'jacket', label: 'Áo khoác' },
  { key: 'pants', label: 'Quần' },
  { key: 'dress', label: 'Váy đầm' },
];

export const FeaturedProductsSection: React.FC<FeaturedProductsSectionProps> = ({
  onSelectProductForTryOn,
  onViewProductDetail,
  onViewAllCatalog,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const { products, catalogLoaded } = useGarmentProducts();

  const storeProducts = useMemo(
    () => products.filter((p) => !p.isCustom && !p.accessoryType),
    [products]
  );

  const visibleProducts = useMemo(() => {
    const filtered =
      selectedCategory === 'all'
        ? storeProducts
        : storeProducts.filter((p) => p.category === selectedCategory);
    return filtered.slice(0, 8);
  }, [storeProducts, selectedCategory]);

  return (
    <section className="hp-section">
      <div className="ds-container">
        <div className="hp-section-head">
          <div>
            <h2 className="hp-section-title">Sản phẩm nổi bật</h2>
            <p className="hp-section-subtitle">
              Chọn sản phẩm để xem bảng size chi tiết, kiểm tra tồn kho hoặc mở phòng thử đồ 3D.
            </p>
          </div>

          <div className="hp-tabs" role="tablist" aria-label="Lọc danh mục nổi bật">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat.key}
                className={`hp-tab ${selectedCategory === cat.key ? 'is-active' : ''}`}
                onClick={() => setSelectedCategory(cat.key)}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {!catalogLoaded ? (
          <div className="hp-product-grid" aria-busy="true" aria-label="Đang tải sản phẩm…">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="ds-card" style={{ padding: '0.75rem' }}>
                <div className="ds-skeleton" style={{ aspectRatio: '3 / 4', width: '100%' }} />
                <div className="ds-skeleton" style={{ height: '14px', width: '45%', marginTop: '0.875rem' }} />
                <div className="ds-skeleton" style={{ height: '18px', width: '85%', marginTop: '0.5rem' }} />
                <div className="ds-skeleton" style={{ height: '18px', width: '40%', marginTop: '0.5rem' }} />
              </div>
            ))}
          </div>
        ) : visibleProducts.length === 0 ? (
          <EmptyState
            icon={<PackageSearch size={22} strokeWidth={1.75} />}
            title="Chưa có sản phẩm trong danh mục này"
            description="Hãy chọn danh mục khác hoặc xem toàn bộ bộ sưu tập hiện có."
            action={
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => setSelectedCategory('all')}
              >
                Xem tất cả danh mục
              </button>
            }
          />
        ) : (
          <div className="hp-product-grid">
            {visibleProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onViewDetail={onViewProductDetail}
                onTryOn={onSelectProductForTryOn}
              />
            ))}
          </div>
        )}

        <div className="hp-section-footer">
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--lg"
            onClick={onViewAllCatalog}
          >
            Xem toàn bộ danh mục ({storeProducts.length} sản phẩm)
          </button>
        </div>
      </div>
    </section>
  );
};
