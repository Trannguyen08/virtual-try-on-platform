import React, { useEffect, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { DockState, outfitDockStorage } from '../../services/outfitDockStorage';
import { evaluateStylePairing } from '../../utils/stylePairing';
import { setProductImageFallback } from '../../data/garmentPresentation';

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
  const hasShoes = Boolean(dock.shoes);
  const hasAccessories = Boolean(dock.accessories);
  const hasAny = hasTop || hasBottom || hasShoes || hasAccessories;
  const isFull = hasTop && hasBottom;

  // Nếu khay chưa có món nào thì ẩn hoàn toàn để không che khuất màn hình
  if (!hasAny) return null;

  const pairing = isFull ? evaluateStylePairing(dock.top!.product, dock.bottom!.product) : null;
  const itemCount = (hasTop ? 1 : 0) + (hasBottom ? 1 : 0) + (hasShoes ? 1 : 0) + (hasAccessories ? 1 : 0);

  return (
    <aside
      aria-label="Khay phối đồ"
      style={{
        position: 'fixed',
        bottom: '1.25rem',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 90,
        width: 'max-content',
        maxWidth: 'min(96vw, 920px)',
        minWidth: '280px',
        boxSizing: 'border-box',
        backgroundColor: 'rgba(15, 12, 34, 0.94)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        border: '1px solid rgba(168, 85, 247, 0.45)',
        borderRadius: '9999px',
        boxShadow: '0 16px 36px -8px rgba(0, 0, 0, 0.6), 0 0 20px rgba(124, 58, 237, 0.3)',
        padding: '0.3rem 0.5rem 0.3rem 0.75rem',
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        gap: '0.45rem',
        animation: 'modalSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Equipment Slots */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'nowrap', minWidth: 0 }}>
        {/* Slot Áo */}
        <div
          title={hasTop ? `${dock.top!.product.name} (Size ${dock.top!.size})` : 'Chưa có áo'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.3rem',
            backgroundColor: hasTop ? 'rgba(124, 58, 237, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            border: hasTop ? '1.5px solid #8b5cf6' : '1px dashed #64748b',
            borderRadius: '9999px',
            padding: '0.18rem 0.45rem 0.18rem 0.22rem',
            maxWidth: '115px',
            minWidth: 0,
            flexShrink: 1,
          }}
        >
          {hasTop ? (
            <>
              <img
                src={dock.top!.product.imageUrl}
                alt=""
                onError={(event) => setProductImageFallback(event.currentTarget, dock.top!.product!)}
                style={{
                  width: '26px',
                  height: '26px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                  maxWidth: '65px',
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
                  fontSize: '0.72rem',
                  padding: 0,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </>
          ) : (
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', padding: '0 0.3rem', whiteSpace: 'nowrap' }}>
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
              fontSize: '0.62rem',
              fontWeight: 800,
              padding: '0.18rem 0.38rem',
              borderRadius: '9999px',
              boxShadow: '0 2px 6px rgba(124, 58, 237, 0.4)',
              whiteSpace: 'nowrap',
              animation: 'aiGlowPulse 2.8s infinite ease-in-out',
              flexShrink: 0,
            }}
          >
            <span>✨ {pairing.score}%</span>
          </div>
        ) : (
          <span style={{ color: '#64748b', fontSize: '0.7rem', flexShrink: 0 }}>+</span>
        )}

        {/* Slot Quần */}
        <div
          title={hasBottom ? `${dock.bottom!.product.name} (Size ${dock.bottom!.size})` : 'Chưa có quần'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.3rem',
            backgroundColor: hasBottom ? 'rgba(124, 58, 237, 0.2)' : 'rgba(255, 255, 255, 0.06)',
            border: hasBottom ? '1.5px solid #8b5cf6' : '1px dashed #64748b',
            borderRadius: '9999px',
            padding: '0.18rem 0.45rem 0.18rem 0.22rem',
            maxWidth: '115px',
            minWidth: 0,
            flexShrink: 1,
          }}
        >
          {hasBottom ? (
            <>
              <img
                src={dock.bottom!.product.imageUrl}
                alt=""
                onError={(event) => setProductImageFallback(event.currentTarget, dock.bottom!.product!)}
                style={{
                  width: '26px',
                  height: '26px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                  maxWidth: '65px',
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
                  fontSize: '0.72rem',
                  padding: 0,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </>
          ) : (
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', padding: '0 0.3rem', whiteSpace: 'nowrap' }}>
              👖 +Quần
            </span>
          )}
        </div>

        {/* Slot Giày (Chỉ hiển thị khi đã chọn giày vào khay) */}
        {hasShoes && (
          <>
            <span style={{ color: '#64748b', fontSize: '0.7rem', flexShrink: 0 }}>+</span>
            <div
              title={`${dock.shoes!.product.name} (Size ${dock.shoes!.size})`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                backgroundColor: 'rgba(6, 182, 212, 0.2)',
                border: '1.5px solid #06b6d4',
                borderRadius: '9999px',
                padding: '0.18rem 0.45rem 0.18rem 0.22rem',
                maxWidth: '115px',
                minWidth: 0,
                flexShrink: 1,
              }}
            >
              <img
                src={dock.shoes!.product.imageUrl}
                alt=""
                onError={(event) => setProductImageFallback(event.currentTarget, dock.shoes!.product!)}
                style={{
                  width: '26px',
                  height: '26px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                  maxWidth: '65px',
                }}
              >
                {dock.shoes!.product.name}
              </span>
              <button
                type="button"
                onClick={() => outfitDockStorage.removeItem('shoes')}
                title="Bỏ giày"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '0.72rem',
                  padding: 0,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </div>
          </>
        )}

        {/* Slot Phụ kiện (Kính / Mũ - Hiển thị khi đã chọn vào khay) */}
        {hasAccessories && (
          <>
            <span style={{ color: '#64748b', fontSize: '0.7rem', flexShrink: 0 }}>+</span>
            <div
              title={`${dock.accessories!.product.name} (Size ${dock.accessories!.size})`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem',
                backgroundColor: 'rgba(236, 72, 153, 0.2)',
                border: '1.5px solid #ec4899',
                borderRadius: '9999px',
                padding: '0.18rem 0.45rem 0.18rem 0.22rem',
                maxWidth: '115px',
                minWidth: 0,
                flexShrink: 1,
              }}
            >
              <img
                src={dock.accessories!.product.imageUrl}
                alt=""
                onError={(event) => setProductImageFallback(event.currentTarget, dock.accessories!.product!)}
                style={{
                  width: '26px',
                  height: '26px',
                  objectFit: 'contain',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  color: '#f8fafc',
                  maxWidth: '65px',
                }}
              >
                {dock.accessories!.product.name}
              </span>
              <button
                type="button"
                onClick={() => outfitDockStorage.removeItem('accessories')}
                title="Bỏ phụ kiện"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '0.72rem',
                  padding: 0,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                ✕
              </button>
            </div>
          </>
        )}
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
          padding: '0.42rem 0.85rem',
          fontSize: '0.76rem',
          fontWeight: 800,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '0.3rem',
          boxShadow: '0 3px 10px rgba(124, 58, 237, 0.45)',
          whiteSpace: 'nowrap',
          flexShrink: 0,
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
