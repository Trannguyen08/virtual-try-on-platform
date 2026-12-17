import React from 'react';
import { ShoppingBag, SlidersHorizontal, Sparkles } from 'lucide-react';

const STEPS = [
  {
    index: '01',
    title: 'Chọn sản phẩm & biến thể',
    description:
      'Duyệt danh mục theo thương hiệu, chất liệu và bảng size đo thực tế. Kiểm tra màu sắc và số lượng còn hàng cho từng kích cỡ.',
    note: 'Hiển thị giá và tồn kho thực từ hệ thống',
    icon: SlidersHorizontal,
  },
  {
    index: '02',
    title: 'Thử đồ trên Model 3D hoặc Gương AR',
    description:
      'Tạo hình thể 3D theo số đo cm của riêng bạn, phối nhiều món cùng lúc và sử dụng tư vấn size AI để đánh giá độ rộng cử động.',
    note: 'Đơn vị đo ngoại vi cm · Mô hình 3D xoay 360°',
    icon: Sparkles,
  },
  {
    index: '03',
    title: 'Thêm vào giỏ & đặt hàng COD',
    description:
      'Thêm đúng biến thể đã chọn vào giỏ hàng, rà soát địa chỉ giao hàng và tổng tiền trước khi xác nhận đơn hàng thanh toán khi nhận hàng.',
    note: 'Theo dõi trạng thái và lịch sử thanh toán trực tiếp',
    icon: ShoppingBag,
  },
];

export const HowItWorksSection: React.FC = () => {
  return (
    <section className="hp-section hp-section--tinted">
      <div className="ds-container">
        <div className="hp-section-head">
          <div>
            <h2 className="hp-section-title">Quy trình mua sắm & thử đồ</h2>
            <p className="hp-section-subtitle">
              Ba bước gọn gàng giúp bạn xác nhận kích cỡ phù hợp trước khi đặt đơn.
            </p>
          </div>
        </div>

        <div className="hp-steps-grid">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <article key={step.index} className="hp-step-card">
                <div className="hp-step-head">
                  <span className="hp-step-index" aria-hidden="true">{step.index}</span>
                  <span className="hp-step-icon" aria-hidden="true">
                    <Icon size={18} strokeWidth={1.75} />
                  </span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
                <span className="hp-step-note">{step.note}</span>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
