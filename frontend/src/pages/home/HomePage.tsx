import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { FeaturedProductsSection } from '../../components/home/FeaturedProductsSection';
import { HeroSection } from '../../components/home/HeroSection';
import { HowItWorksSection } from '../../components/home/HowItWorksSection';
import { Product } from '../../data/mockProducts';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';

interface HomePageProps {
  onStartTryOn: () => void;
  onExploreCatalog: () => void;
  onSelectProductForTryOn: (product: Product) => void;
  onViewProductDetail?: (product: Product) => void;
}

const QUICK_CATEGORIES: { key: Product['category']; label: string }[] = [
  { key: 't_shirt', label: 'Áo thun' },
  { key: 'shirt', label: 'Áo sơ mi' },
  { key: 'jacket', label: 'Áo khoác' },
  { key: 'pants', label: 'Quần dài & Jeans' },
  { key: 'dress', label: 'Váy đầm' },
];

export const HomePage: React.FC<HomePageProps> = ({
  onStartTryOn,
  onExploreCatalog,
  onSelectProductForTryOn,
  onViewProductDetail,
}) => {
  const { products } = useGarmentProducts();

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of products) {
      if (item.isCustom) continue;
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [products]);

  return (
    <div>
      <HeroSection
        onStartTryOn={onStartTryOn}
        onExploreCatalog={onExploreCatalog}
      />

      <section className="hp-section" style={{ paddingBottom: '1rem' }}>
        <div className="ds-container">
          <div className="hp-section-head" style={{ marginBottom: '1.25rem' }}>
            <div>
              <h2 className="hp-section-title">Danh mục trang phục</h2>
            </div>
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--sm"
              onClick={onExploreCatalog}
            >
              Xem tất cả sản phẩm
            </button>
          </div>
          <div className="hp-cat-strip">
            {QUICK_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                className="hp-cat-tile"
                onClick={onExploreCatalog}
              >
                <span className="hp-cat-tile-title">{cat.label}</span>
                <span className="hp-cat-tile-count">
                  {categoryCounts[cat.key] || 0} thiết kế
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <FeaturedProductsSection
        onSelectProductForTryOn={onSelectProductForTryOn}
        onViewProductDetail={onViewProductDetail}
        onViewAllCatalog={onExploreCatalog}
      />

      <HowItWorksSection />

      <section className="hp-cta-section">
        <div className="ds-container">
          <div className="hp-cta-panel">
            <div className="hp-cta-copy">
              <h2>Sẵn sàng tạo vóc dáng 3D và thử trang phục?</h2>
              <p>
                Thiết lập số đo cá nhân một lần để so sánh phom áo, quần và phối bộ trước khi đưa vào giỏ hàng.
              </p>
            </div>
            <button
              type="button"
              className="ds-btn ds-btn--lg hp-cta-btn"
              onClick={onStartTryOn}
            >
              <Sparkles size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>Vào phòng thử đồ 3D</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
