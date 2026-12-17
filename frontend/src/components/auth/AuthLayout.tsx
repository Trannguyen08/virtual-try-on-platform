import React from 'react';

interface AuthLayoutProps {
  children: React.ReactNode;
  wide?: boolean;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({ children, wide = false }) => {
  return (
    <div className="vfit-auth-wrapper vfit-auth-split">
      {/* Left Brand & Domain Showcase Panel */}
      <aside className="vfit-auth-brand-panel" aria-label="Giới thiệu AI TRY-ON">
        <div className="vfit-brand-grid-overlay" />
        <div className="vfit-brand-orb-1" />
        <div className="vfit-brand-orb-2" />

        <div className="vfit-brand-panel-content">
          <div className="vfit-brand-pill">
            <span className="vfit-brand-dot" />
            <span>AI TRY-ON • 3D FASHION STUDIO</span>
          </div>

          <h2 className="vfit-brand-hero-title">
            Thử đồ 3D thông minh,
            <br />
            chuẩn từng số đo cơ thể
          </h2>

          <p className="vfit-brand-hero-desc">
            Trải nghiệm phòng thử đồ ảo ứng dụng AI tái tạo dáng người 3D, mô phỏng độ rủ vải
            và gợi ý size chính xác trước khi mua sắm.
          </p>

          <div className="vfit-brand-features">
            <div className="vfit-brand-feature-item">
              <div className="vfit-brand-feature-tag">01</div>
              <div>
                <div className="vfit-brand-feature-title">Mô phỏng cơ thể & trang phục 3D</div>
                <div className="vfit-brand-feature-sub">
                  Xoay 360° trực quan với bản đồ độ vừa vặn (Fit Heatmap) theo từng vùng cơ thể.
                </div>
              </div>
            </div>

            <div className="vfit-brand-feature-item">
              <div className="vfit-brand-feature-tag">02</div>
              <div>
                <div className="vfit-brand-feature-title">AI Stylist & Gợi ý Size chuẩn xác</div>
                <div className="vfit-brand-feature-sub">
                  Phân tích 15 chỉ số nhân trắc học và độ co giãn từng chất liệu vải.
                </div>
              </div>
            </div>

            <div className="vfit-brand-feature-item">
              <div className="vfit-brand-feature-tag">03</div>
              <div>
                <div className="vfit-brand-feature-title">Gương AR Live & Lưu tủ đồ cá nhân</div>
                <div className="vfit-brand-feature-sub">
                  Đồng bộ lịch sử thử đồ và phối trang phục nhanh trên mọi thiết bị.
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Authentication Form Panel */}
      <section className="vfit-auth-form-panel">
        <div className="vfit-ambient-glow-1" />
        <div className="vfit-ambient-glow-2" />

        <div className={`vfit-auth-card-shell${wide ? ' vfit-auth-card-shell-wide' : ''}`}>
          <div className="vfit-auth-card">
            <div className="vfit-scan-line" />
            {children}
          </div>
        </div>
      </section>
    </div>
  );
};
