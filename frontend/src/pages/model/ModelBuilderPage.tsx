import React, { useState } from 'react';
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
    <div className="vfit-model-builder-page" style={{
      maxWidth: '1200px',
      margin: '0 auto',
      padding: '2rem 1.5rem 5rem',
      boxSizing: 'border-box',
      color: '#f1f5f9',
    }}>
      {/* Top Breadcrumb & Navigation Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '1.5rem',
        paddingBottom: '1rem',
        borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
      }}>
        <button
          type="button"
          onClick={onNavigateTryOn}
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.18)',
            color: '#e2e8f0',
            padding: '0.55rem 1.1rem',
            borderRadius: '9999px',
            fontSize: '0.85rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = '#00f0ff';
            e.currentTarget.style.color = '#00f0ff';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.18)';
            e.currentTarget.style.color = '#e2e8f0';
          }}
        >
          ⮜ Quay lại Phòng thử đồ 3D
        </button>

        {onNavigateCatalog && (
          <button
            type="button"
            onClick={onNavigateCatalog}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#38bdf8',
              fontSize: '0.85rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Khám phá kho sản phẩm ⮞
          </button>
        )}
      </div>

      {/* Hero Title Section */}
      <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <div style={{
          display: 'inline-block',
          background: 'rgba(0, 240, 255, 0.12)',
          border: '1px solid rgba(0, 240, 255, 0.35)',
          color: '#00f0ff',
          fontSize: '0.75rem',
          fontWeight: 850,
          letterSpacing: '0.08em',
          padding: '4px 14px',
          borderRadius: '9999px',
          marginBottom: '0.75rem',
        }}>
          ⚡ MODEL BUILDER STUDIO
        </div>
        <h1 style={{
          fontSize: '2.2rem',
          fontWeight: 900,
          color: '#ffffff',
          margin: '0 0 0.5rem',
          letterSpacing: '-0.02em',
        }}>
          Tạo & Tùy Chỉnh Model 3D
        </h1>
        <p style={{
          fontSize: '1rem',
          color: '#94a3b8',
          maxWidth: '680px',
          margin: '0 auto',
          lineHeight: 1.6,
        }}>
          Tùy chỉnh thông số nhân trắc học (chiều cao, cân nặng, ngực, eo, hông) hoặc chụp ảnh quét vóc dáng để hệ thống tạo mô hình cơ thể 3D vừa vặn nhất với bạn.
        </p>
      </div>

      {/* Notification / Error Badges */}
      {notice && (
        <div style={{
          maxWidth: '720px',
          margin: '0 auto 1.5rem',
          background: 'rgba(16, 185, 129, 0.15)',
          border: '1px solid rgba(16, 185, 129, 0.4)',
          borderRadius: '12px',
          padding: '0.85rem 1.25rem',
          color: '#34d399',
          fontWeight: 700,
          textAlign: 'center',
          fontSize: '0.92rem',
        }}>
          ✨ {notice}
        </div>
      )}

      {error && (
        <div style={{
          maxWidth: '720px',
          margin: '0 auto 1.5rem',
          background: 'rgba(239, 68, 68, 0.15)',
          border: '1px solid rgba(239, 68, 68, 0.4)',
          borderRadius: '12px',
          padding: '0.85rem 1.25rem',
          color: '#f87171',
          fontWeight: 700,
          textAlign: 'center',
          fontSize: '0.92rem',
        }}>
          ⚠️ {error}
        </div>
      )}

      {/* Main Creation Workflow Container (Cuộn tự nhiên, không bị bó cứng) */}
      <div style={{
        background: 'rgba(11, 18, 33, 0.75)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        border: '1px solid rgba(0, 240, 255, 0.22)',
        borderRadius: '24px',
        padding: '2rem',
        boxShadow: '0 16px 48px rgba(0, 0, 0, 0.5)',
      }}>
        <section className="outfit-body-setup" style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(360px, 1.4fr)', gap: '2rem', alignItems: 'start' }}>
          <div>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#38bdf8', marginBottom: '0.75rem' }}>
              📸 1. Tải ảnh hoặc Chụp từ Camera (Tùy chọn)
            </h3>
            <p style={{ fontSize: '0.85rem', color: '#94a3b8', lineHeight: 1.5, marginBottom: '1rem' }}>
              Ảnh hỗ trợ nhận diện trực quan vóc dáng cơ thể và màu da để người mẫu thêm phần chân thực.
            </p>
            <BodyPhotoCapture active={true} />
          </div>

          <div className="outfit-panel" style={{ background: '#ffffff', borderRadius: '20px', padding: '1.5rem', color: '#1e293b' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#4a39c7', marginBottom: '0.5rem' }}>
              📏 2. Hiệu Chỉnh Số Đo Cơ Thể
            </h3>
            <p style={{ fontSize: '0.85rem', color: '#64748b', lineHeight: 1.5, marginBottom: '1.25rem' }}>
              Kéo thanh trượt để điều chỉnh các số đo nhân trắc học chính xác nhất với cơ thể bạn.
            </p>
            <BodyBuilderStep
              disabled={creating}
              submitLabel={creating ? 'Đang tạo mô hình 3D...' : '⚡ Lưu & Sử dụng Model này'}
              onBack={onNavigateTryOn}
              onNext={(parameters) => void handleCreateBody(parameters)}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
