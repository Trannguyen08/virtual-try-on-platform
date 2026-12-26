import React from 'react';
import { Layers, Ruler, ShieldCheck, Sparkles } from 'lucide-react';

interface HeroSectionProps {
  onStartTryOn: () => void;
  onExploreCatalog: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({ onStartTryOn, onExploreCatalog }) => {
  return (
    <section className="hp-hero">
      <div className="ds-container hp-hero-grid">
        <div className="hp-hero-content">
          <h1 className="hp-hero-title">
            Chọn đúng phom dáng trước khi đặt mua
          </h1>

          <p className="hp-hero-desc">
            Mua sắm trực tiếp các thiết kế có sẵn biến thể kích cỡ, màu sắc và tồn kho thực tế — kết hợp phòng thử đồ 3D theo số đo cơ thể của riêng bạn.
          </p>

          <div className="hp-hero-actions">
            <button
              type="button"
              className="ds-btn ds-btn--primary ds-btn--lg"
              onClick={onExploreCatalog}
            >
              Khám phá bộ sưu tập
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--lg"
              onClick={onStartTryOn}
            >
              <Sparkles size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>Mở phòng thử đồ 3D</span>
            </button>
          </div>

          <div className="hp-hero-pillars">
            <div className="hp-pillar-item">
              <span className="hp-pillar-title">
                <Ruler size={15} strokeWidth={1.75} aria-hidden="true" />
                Số đo chuẩn cm
              </span>
              <p className="hp-pillar-desc">Dựng mô hình cơ thể 3D và đối chiếu bảng size từng thương hiệu.</p>
            </div>
            <div className="hp-pillar-item">
              <span className="hp-pillar-title">
                <Layers size={15} strokeWidth={1.75} aria-hidden="true" />
                Phối nguyên bộ
              </span>
              <p className="hp-pillar-desc">Thử kết hợp áo, quần và phụ kiện ngay trên cùng một không gian.</p>
            </div>
            <div className="hp-pillar-item">
              <span className="hp-pillar-title">
                <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                Tồn kho & COD rõ ràng
              </span>
              <p className="hp-pillar-desc">Kiểm tra tồn kho từng biến thể và thanh toán khi nhận hàng.</p>
            </div>
          </div>
        </div>

        <div className="hp-hero-visual">
          <div className="hp-hero-frame">
            <img
              src="https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=900&auto=format&fit=crop&q=80"
              alt="Bộ trang phục thời trang đương đại"
              width={720}
              height={900}
              loading="eager"
              decoding="async"
            />
          </div>
          <span className="hp-hero-caption">Ảnh lookbook minh họa bộ sưu tập</span>
        </div>
      </div>
    </section>
  );
};
