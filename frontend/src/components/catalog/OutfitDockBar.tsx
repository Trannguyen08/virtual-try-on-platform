import React, { useEffect, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { DockState, outfitDockStorage } from '../../services/outfitDockStorage';
import { evaluateStylePairing } from '../../utils/stylePairing';

interface OutfitDockBarProps {
  onOpenConfirmModal: () => void;
  onClearDock: () => void;
}

export const OutfitDockBar: React.FC<OutfitDockBarProps> = ({
  onOpenConfirmModal,
  onClearDock,
}) => {
  const [dock, setDock] = useState<DockState>(() => outfitDockStorage.getDock());

  useEffect(() => {
    const unsubscribe = outfitDockStorage.subscribe(() => {
      setDock(outfitDockStorage.getDock());
    });
    return unsubscribe;
  }, []);

  const hasTop = Boolean(dock.top);
  const hasBottom = Boolean(dock.bottom);
  const hasAny = hasTop || hasBottom;
  const isFull = hasTop && hasBottom;

  // Nếu khay chưa có món nào thì ẩn hoàn toàn để không che khuất màn hình
  if (!hasAny) return null;

  const pairing = isFull ? evaluateStylePairing(dock.top!.product, dock.bottom!.product) : null;
  const itemCount = (hasTop ? 1 : 0) + (hasBottom ? 1 : 0);

  return (
    <aside
      aria-label="Khay phối đồ"
      style={{
        position: 'fixed',
        bottom: '1.25rem',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 90,
        width: 'auto',
        maxWidth: '560px',
        minWidth: '320px',
        backgroundColor: 'rgba(15, 12, 34, 0.92)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        border: '1px solid rgba(168, 85, 247, 0.4)',
        borderRadius: '9999px',
        boxShadow: '0 16px 36px -8px rgba(0, 0, 0, 0.6), 0 0 20px rgba(124, 58, 237, 0.3)',
        padding: '0.35rem 0.65rem 0.35rem 0.9rem',
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        gap: '0.65rem',
        animation: 'modalSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* 2 Equipment Slots */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
        {/* Slot Áo */}
        <div
          title={hasTop ? `${dock.top!.product.name} (Size ${dock.top!.size})` : 'Chưa có áo'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
            backgroundColor: hasTop ? 'rgba(124, 58, 237, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            border: hasTop ? '1.5px solid #8b5cf6' : '1px dashed #64748b',
            borderRadius: '9999px',
            padding: '0.2rem 0.5rem 0.2rem 0.25rem',
            maxWidth: '140px',
          }}
        >
          {hasTop ? (
            <>
              <img
                src={dock.top!.product.imageUrl}
                alt=""
                style={{
                  width: '28px',
                  height: '28px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                }}
              >
                {dock.top!.product.name}
              </span>
              <button
                type="button"
                onClick={() => outfitDockStorage.removeItem('top')}
                title="Bỏ áo"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '0.75rem',
                  padding: 0,
                  lineHeight: 1,
                }}
              >
                ✕
              </button>
            </>
          ) : (
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', padding: '0 0.3rem' }}>
              👕 +Áo
            </span>
          )}
        </div>

        {/* Link Badge hoặc icon nối */}
        {pairing ? (
          <div
            title={`${pairing.tag}: ${pairing.reason}`}
            style={{
              background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
              color: '#ffffff',
              fontSize: '0.65rem',
              fontWeight: 800,
              padding: '0.2rem 0.45rem',
              borderRadius: '9999px',
              boxShadow: '0 2px 6px rgba(124, 58, 237, 0.4)',
              whiteSpace: 'nowrap',
              animation: 'aiGlowPulse 2.8s infinite ease-in-out',
            }}
          >
            <span>✨ {pairing.score}%</span>
          </div>
        ) : (
          <span style={{ color: '#64748b', fontSize: '0.75rem' }}>+</span>
        )}

        {/* Slot Quần */}
        <div
          title={hasBottom ? `${dock.bottom!.product.name} (Size ${dock.bottom!.size})` : 'Chưa có quần'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
            backgroundColor: hasBottom ? 'rgba(124, 58, 237, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            border: hasBottom ? '1.5px solid #8b5cf6' : '1px dashed #64748b',
            borderRadius: '9999px',
            padding: '0.2rem 0.5rem 0.2rem 0.25rem',
            maxWidth: '140px',
          }}
        >
          {hasBottom ? (
            <>
              <img
                src={dock.bottom!.product.imageUrl}
                alt=""
                style={{
                  width: '28px',
                  height: '28px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                }}
              >
                {dock.bottom!.product.name}
              </span>
              <button
                type="button"
                onClick={() => outfitDockStorage.removeItem('bottom')}
                title="Bỏ quần"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '0.75rem',
                  padding: 0,
                  lineHeight: 1,
                }}
              >
                ✕
              </button>
            </>
          ) : (
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', padding: '0 0.3rem' }}>
              👖 +Quần
            </span>
          )}
        </div>
      </div>

      {/* Main Action Button */}
      <button
        type="button"
        onClick={onOpenConfirmModal}
        style={{
          background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
          color: '#ffffff',
          border: 'none',
          borderRadius: '9999px',
          padding: '0.45rem 0.95rem',
          fontSize: '0.78rem',
          fontWeight: 800,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          boxShadow: '0 3px 10px rgba(124, 58, 237, 0.45)',
          whiteSpace: 'nowrap',
        }}
      >
        <span>✨ THỬ 3D ({itemCount})</span>
      </button>

      {/* Clear Button */}
      <button
        type="button"
        onClick={onClearDock}
        title="Đóng / Xóa khay"
        style={{
          background: 'rgba(255, 255, 255, 0.1)',
          border: 'none',
          color: '#94a3b8',
          width: '24px',
          height: '24px',
          borderRadius: '50%',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.75rem',
          padding: 0,
          flexShrink: 0,
        }}
      >
        ✕
      </button>
    </aside>
  );
};
