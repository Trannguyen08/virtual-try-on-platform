import React from 'react';
import { Product } from '../../data/mockProducts';
import { DockState } from '../../services/outfitDockStorage';
import { evaluateStylePairing } from '../../utils/stylePairing';
import { setProductImageFallback } from '../../data/garmentPresentation';

interface OutfitConfirmationModalProps {
  isOpen: boolean;
  dock: DockState;
  onClose: () => void;
  onConfirm: () => void;
  onRemoveItem: (slot: 'top' | 'bottom' | 'shoes' | 'accessories') => void;
}

export const OutfitConfirmationModal: React.FC<OutfitConfirmationModalProps> = ({
  isOpen,
  dock,
  onClose,
  onConfirm,
  onRemoveItem,
}) => {
  if (!isOpen) return null;

  const hasTop = Boolean(dock.top);
  const hasBottom = Boolean(dock.bottom);
  const hasShoes = Boolean(dock.shoes);
  const hasAccessories = Boolean(dock.accessories);
  const isFullOutfit = hasTop && hasBottom;

  const pairing = isFullOutfit
    ? evaluateStylePairing(dock.top!.product, dock.bottom!.product)
    : null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(10, 8, 28, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 'min(94vw, 680px)',
          boxSizing: 'border-box',
          backgroundColor: '#ffffff',
          borderRadius: '24px',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          animation: 'modalSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            background: 'linear-gradient(135deg, #1e1b4b 0%, #31104b 100%)',
            color: '#ffffff',
            padding: '1.25rem 1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <span
              style={{
                fontSize: '0.7rem',
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                color: '#c084fc',
                fontWeight: 800,
              }}
            >
              Phòng Thử Đồ 3D Thông Minh
            </span>
            <h3 style={{ margin: '0.2rem 0 0 0', fontSize: '1.2rem', fontWeight: 800 }}>
              ✨ Xác Nhận Set Đồ Thử 3D
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              border: 'none',
              color: '#ffffff',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.1rem',
            }}
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b', lineHeight: 1.5 }}>
            Kiểm tra các món đồ bạn đã trang bị trong khay. Khi xác nhận, hệ thống sẽ đưa bạn vào phòng thử và <strong>tự động mặc thử lên người mẫu 3D</strong>.
          </p>

          {/* 2 Items Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            {/* Slot Áo */}
            <div
              style={{
                border: hasTop ? '2px solid #8b5cf6' : '2px dashed #cbd5e1',
                borderRadius: '16px',
                padding: '0.85rem',
                backgroundColor: hasTop ? '#faf5ff' : '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                position: 'relative',
                minWidth: 0,
                boxSizing: 'border-box',
              }}
            >
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: hasTop ? '#7c3aed' : '#94a3b8',
                }}
              >
                👕 Trang phục Áo
              </span>
              {hasTop ? (
                <>
                  <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                    <img
                      src={dock.top!.product.imageUrl}
                      alt=""
                      onError={(event) => setProductImageFallback(event.currentTarget, dock.top!.product!)}
                      style={{
                        width: '52px',
                        height: '52px',
                        objectFit: 'contain',
                        borderRadius: '10px',
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong
                        style={{
                          fontSize: '0.82rem',
                          display: 'block',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: '#1e293b',
                        }}
                      >
                        {dock.top!.product.name}
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        Size: <strong style={{ color: '#7c3aed' }}>{dock.top!.size}</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem('top')}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'none',
                      border: 'none',
                      color: '#ef4444',
                      fontSize: '0.72rem',
                      fontWeight: 650,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Bỏ món này
                  </button>
                </>
              ) : (
                <div style={{ padding: '0.8rem 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>
                  Chưa chọn áo (sẽ giữ áo mặc định)
                </div>
              )}
            </div>

            {/* Slot Quần */}
            <div
              style={{
                border: hasBottom ? '2px solid #8b5cf6' : '2px dashed #cbd5e1',
                borderRadius: '16px',
                padding: '0.85rem',
                backgroundColor: hasBottom ? '#faf5ff' : '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                position: 'relative',
                minWidth: 0,
                boxSizing: 'border-box',
              }}
            >
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: hasBottom ? '#7c3aed' : '#94a3b8',
                }}
              >
                👖 Trang phục Quần
              </span>
              {hasBottom ? (
                <>
                  <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                    <img
                      src={dock.bottom!.product.imageUrl}
                      alt=""
                      onError={(event) => setProductImageFallback(event.currentTarget, dock.bottom!.product!)}
                      style={{
                        width: '52px',
                        height: '52px',
                        objectFit: 'contain',
                        borderRadius: '10px',
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong
                        style={{
                          fontSize: '0.82rem',
                          display: 'block',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: '#1e293b',
                        }}
                      >
                        {dock.bottom!.product.name}
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        Size: <strong style={{ color: '#7c3aed' }}>{dock.bottom!.size}</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem('bottom')}
                    style={{
                      alignSelf: 'flex-start',
                      background: 'none',
                      border: 'none',
                      color: '#ef4444',
                      fontSize: '0.72rem',
                      fontWeight: 650,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Bỏ món này
                  </button>
                </>
              ) : (
                <div style={{ padding: '0.8rem 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>
                  Chưa chọn quần (sẽ giữ quần mặc định)
                </div>
              )}
            </div>

            {/* Slot Giày */}
            {hasShoes && (
              <div
                style={{
                  border: '2px solid #06b6d4',
                  borderRadius: '16px',
                  padding: '0.85rem',
                  backgroundColor: '#ecfeff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  position: 'relative',
                  minWidth: 0,
                  boxSizing: 'border-box',
                }}
              >
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#0891b2',
                  }}
                >
                  👟 Giày Dép 3D
                </span>
                <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                  <img
                    src={dock.shoes!.product.imageUrl}
                    alt=""
                    onError={(event) => setProductImageFallback(event.currentTarget, dock.shoes!.product!)}
                    style={{
                      width: '52px',
                      height: '52px',
                      objectFit: 'contain',
                      borderRadius: '10px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cffafe',
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong
                      style={{
                        fontSize: '0.82rem',
                        display: 'block',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        color: '#1e293b',
                      }}
                    >
                      {dock.shoes!.product.name}
                    </strong>
                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      Size: <strong style={{ color: '#0891b2' }}>{dock.shoes!.size}</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem('shoes')}
                  style={{
                    alignSelf: 'flex-start',
                    background: 'none',
                    border: 'none',
                    color: '#ef4444',
                    fontSize: '0.72rem',
                    fontWeight: 650,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Bỏ món này
                </button>
              </div>
            )}

            {/* Slot Phụ kiện */}
            {hasAccessories && (
              <div
                style={{
                  border: '2px solid #ec4899',
                  borderRadius: '16px',
                  padding: '0.85rem',
                  backgroundColor: '#fdf2f8',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  position: 'relative',
                  minWidth: 0,
                  boxSizing: 'border-box',
                }}
              >
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    color: '#db2777',
                  }}
                >
                  🕶️ Phụ Kiện 3D
                </span>
                <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                  <img
                    src={dock.accessories!.product.imageUrl}
                    alt=""
                    onError={(event) => setProductImageFallback(event.currentTarget, dock.accessories!.product!)}
                    style={{
                      width: '52px',
                      height: '52px',
                      objectFit: 'contain',
                      borderRadius: '10px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #fce7f3',
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong
                      style={{
                        fontSize: '0.82rem',
                        display: 'block',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        color: '#1e293b',
                      }}
                    >
                      {dock.accessories!.product.name}
                    </strong>
                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      Size: <strong style={{ color: '#db2777' }}>{dock.accessories!.size}</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem('accessories')}
                  style={{
                    alignSelf: 'flex-start',
                    background: 'none',
                    border: 'none',
                    color: '#ef4444',
                    fontSize: '0.72rem',
                    fontWeight: 650,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Bỏ món này
                </button>
              </div>
            )}
          </div>

          {/* AI Style Pairing Analysis (nếu chọn cả bộ) */}
          {pairing && (
            <div
              style={{
                background: 'linear-gradient(135deg, #f5f3ff 0%, #fdf2f8 100%)',
                border: '1px solid #ddd6fe',
                borderRadius: '16px',
                padding: '0.85rem 1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#7c3aed' }}>
                  ✨ ĐÁNH GIÁ PHỐI ĐỒ AI STYLIST
                </span>
                <span
                  style={{
                    backgroundColor: '#7c3aed',
                    color: '#ffffff',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '0.15rem 0.5rem',
                    borderRadius: '9999px',
                  }}
                >
                  Hợp cạ: {pairing.score}%
                </span>
              </div>
              <strong style={{ fontSize: '0.88rem', color: '#1e1b4b' }}>
                {pairing.tag}
              </strong>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b', lineHeight: 1.45 }}>
                💡 {pairing.reason}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '1rem 1.5rem',
            backgroundColor: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            gap: '0.75rem',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '0.75rem 1.2rem',
              borderRadius: '12px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#475569',
              fontSize: '0.85rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Chọn thêm món khác
          </button>

          <button
            type="button"
            onClick={onConfirm}
            style={{
              padding: '0.75rem 1.5rem',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
              color: '#ffffff',
              fontSize: '0.88rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              boxShadow: '0 4px 14px rgba(124, 58, 237, 0.4)',
            }}
          >
            <span>🚀 XÁC NHẬN & VÀO THỬ NGAY</span>
          </button>
        </div>
      </div>
    </div>
  );
};
