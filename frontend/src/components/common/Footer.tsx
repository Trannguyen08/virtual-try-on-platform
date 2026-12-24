import React from 'react';
import { AppTab } from './Navbar';

interface FooterProps {
  onNavigate?: (tab: AppTab) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const go = (tab: AppTab) => {
    if (onNavigate) onNavigate(tab);
  };

  return (
    <footer className="ds-footer">
      <div className="ds-footer-inner">
        <div className="ds-footer-grid">
          <div>
            <div className="ds-footer-brand-row">
              <span className="ds-footer-brand-mark" aria-hidden="true">V</span>
              <span translate="no">AI TRY-ON</span>
            </div>
            <p className="ds-footer-desc">
              Nền tảng mua sắm thời trang trực tuyến kết hợp phòng thử đồ 3D và tư vấn kích cỡ theo số đo thực tế, giúp chọn đúng size trước khi đặt hàng.
            </p>
          </div>

          <div className="ds-footer-col">
            <h3>Mua sắm</h3>
            <ul className="ds-footer-links">
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('catalog')}>
                  Toàn bộ sản phẩm
                </button>
              </li>
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('cart')}>
                  Giỏ hàng
                </button>
              </li>
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('orders')}>
                  Theo dõi đơn hàng
                </button>
              </li>
            </ul>
          </div>

          <div className="ds-footer-col">
            <h3>Phòng thử đồ</h3>
            <ul className="ds-footer-links">
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('try-on')}>
                  Phòng thử đồ 3D
                </button>
              </li>
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('ar-tryon')}>
                  Gương AR Live
                </button>
              </li>
              <li>
                <button type="button" className="ds-footer-link" onClick={() => go('model')}>
                  Tạo Model theo số đo
                </button>
              </li>
            </ul>
          </div>

          <div className="ds-footer-col">
            <h3>Giao hàng & Thanh toán</h3>
            <p className="ds-footer-meta-text">
              Hỗ trợ thanh toán khi nhận hàng (COD), kiểm tra tồn kho theo biến thể kích cỡ và màu sắc trước khi xác nhận đơn.
            </p>
          </div>
        </div>

        <div className="ds-footer-bottom">
          <span>© 2026 Virtual Try-On Platform</span>
          <span>Đơn vị đo ngoại vi: cm · Mô hình 3D: GLB Y-up</span>
        </div>
      </div>
    </footer>
  );
};
