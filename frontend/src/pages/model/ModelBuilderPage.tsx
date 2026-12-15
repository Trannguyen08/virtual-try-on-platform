import React, { useState } from 'react';
import { ArrowLeft, Camera, Ruler, ShoppingBag } from 'lucide-react';
import { bodyBuilderApi, BodyParameters } from '../../api/bodyBuilderApi';
import { BodyBuilderStep } from '../../components/tryon/BodyBuilderStep';
import { BodyPhotoCapture } from '../../components/tryon/BodyPhotoCapture';

const BODY_KEY = 'tryon.mpfb.body_id';

interface ModelBuilderPageProps {
  onNavigateTryOn: () => void;
  onNavigateCatalog?: () => void;
}

export const ModelBuilderPage: React.FC<ModelBuilderPageProps> = ({
  onNavigateTryOn,
  onNavigateCatalog,
}) => {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleCreateBody = async (parameters: BodyParameters) => {
    setCreating(true);
    setError('');
    setNotice('Đang tạo mô hình cơ thể 3D theo số đo của bạn...');
    try {
      const created = await bodyBuilderApi.generate(parameters);
      const bodyId = created.body_id || created.job_id;
      try {
        window.localStorage.setItem(BODY_KEY, bodyId);
      } catch {
        // Fallback for storage restrictions
      }
      setNotice('Tạo Model thành công! Đang chuyển hướng vào Phòng thử đồ 3D...');
      setTimeout(() => {
        onNavigateTryOn();
      }, 700);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không tạo được mô hình cơ thể 3D. Vui lòng thử lại.');
      setNotice('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="ds-container" style={{ paddingTop: '2rem', paddingBottom: '4.5rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1.5rem',
          paddingBottom: '1rem',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          onClick={onNavigateTryOn}
        >
          <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>Quay lại Phòng thử đồ 3D</span>
        </button>

        {onNavigateCatalog ? (
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--sm"
            onClick={onNavigateCatalog}
          >
            <ShoppingBag size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Khám phá kho sản phẩm</span>
          </button>
        ) : null}
      </div>

      <div style={{ marginBottom: '2rem', maxWidth: '64ch' }}>
        <span className="ds-badge ds-badge--accent" style={{ marginBottom: '0.75rem' }}>
          Model Builder Studio
        </span>
        <h1
          style={{
            margin: '0 0 0.5rem',
            fontFamily: 'var(--font-display)',
            fontSize: 'clamp(1.875rem, 3.2vw, 2.625rem)',
            fontWeight: 600,
            lineHeight: 1.15,
            color: 'var(--color-text-primary)',
          }}
        >
          Tạo & tùy chỉnh Model 3D theo số đo
        </h1>
        <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.65, color: 'var(--color-text-secondary)' }}>
          Điều chỉnh thông số nhân trắc học (chiều cao, cân nặng, ngực, eo, hông theo cm) để dựng mô hình cơ thể 3D sử dụng xuyên suốt phòng thử đồ.
        </p>
      </div>

      {notice ? (
        <div className="ds-alert ds-alert--success" role="status" style={{ marginBottom: '1.25rem' }}>
          <span>{notice}</span>
        </div>
      ) : null}

      {error ? (
        <div className="ds-alert ds-alert--error" role="alert" style={{ marginBottom: '1.25rem' }}>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="ds-card" style={{ padding: 'clamp(1rem, 2.5vw, 1.75rem)' }}>
        <section className="outfit-body-setup" style={{ gap: '1.75rem', alignItems: 'start' }}>
          <div>
            <h2
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '1rem',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
                margin: '0 0 0.5rem',
              }}
            >
              <Camera size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>1. Ảnh tham chiếu trực quan (tùy chọn)</span>
            </h2>
            <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.55, margin: '0 0 1rem' }}>
              Xem trước ảnh chụp tại trình duyệt để dễ đối chiếu tỷ lệ khi hiệu chỉnh thông số bên cạnh.
            </p>
            <BodyPhotoCapture active={true} />
          </div>

          <div
            className="outfit-panel"
            style={{
              backgroundColor: 'var(--color-bg)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              padding: 'clamp(1rem, 2vw, 1.5rem)',
              color: 'var(--color-text-primary)',
            }}
          >
            <h2
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '1rem',
                fontWeight: 700,
                color: 'var(--color-text-primary)',
                margin: '0 0 0.5rem',
              }}
            >
              <Ruler size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>2. Hiệu chỉnh số đo cơ thể (cm)</span>
            </h2>
            <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.55, margin: '0 0 1.25rem' }}>
              Kéo thanh trượt hoặc nhập trực tiếp số đo để tạo mô hình 3D phù hợp với vóc dáng của bạn.
            </p>
            <BodyBuilderStep
              disabled={creating}
              submitLabel={creating ? 'Đang tạo mô hình 3D…' : 'Lưu & sử dụng Model này'}
              onBack={onNavigateTryOn}
              onNext={(parameters) => void handleCreateBody(parameters)}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
