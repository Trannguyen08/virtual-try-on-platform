import { formatMoney } from '../../api/money';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { setProductImageFallback } from '../../data/garmentPresentation';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import '../../styles/showroomRail.css';

interface VirtualShowroomRailProps {
  products: Product[];
  anchorProduct: Product | null;
  enableAiPairing: boolean;
  hasDockItems?: boolean;
  onSelectProductForTryOn: (product: Product) => void;
  onViewProductDetail?: (product: Product) => void;
  onToggleDockItem: (product: Product) => void;
  isInDock: (product: Product) => boolean;
  isFavorite: (productId: string) => boolean;
  onToggleFavorite: (productId: string) => void;
  onSetAnchorProduct: (product: Product | null) => void;
}

export const VirtualShowroomRail: React.FC<VirtualShowroomRailProps> = ({
  products,
  anchorProduct,
  enableAiPairing,
  hasDockItems = false,
  onSelectProductForTryOn,
  onViewProductDetail,
  onToggleDockItem,
  isInDock,
  isFavorite,
  onToggleFavorite,
  onSetAnchorProduct,
}) => {
  // Chạy liên tục (không phân trang), quản lý chỉ mục sản phẩm đang xem
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [showActions, setShowActions] = useState<boolean>(true);

  // Ghi nhớ ID sản phẩm đang xem bằng Ref để không gây re-render hay tạo vòng lặp state
  const currentViewedIdRef = useRef<string | null>(products[0]?.id || null);

  // Hiệu ứng kéo vuốt xoay quán tính (Momentum Wheel Spin Drag)
  const dragStartXRef = useRef<number | null>(null);
  const dragDeltaXRef = useRef<number>(0);
  const lastMouseXRef = useRef<number>(0);
  const lastMouseTimeRef = useRef<number>(0);
  const currentVelocityRef = useRef<number>(0);
  const spinTimerRef = useRef<any>(null);
  const hasDraggedRef = useRef<boolean>(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
    };
  }, []);

  const activeProduct = products[activeIndex] || null;

  // Cập nhật currentViewedIdRef khi món active thay đổi do người dùng chọn/lướt
  useEffect(() => {
    if (activeProduct) {
      currentViewedIdRef.current = activeProduct.id;
    }
  }, [activeProduct?.id]);

  // Khi danh sách products thay đổi (do lọc danh mục hoặc tìm kiếm):
  // Điều chỉnh activeIndex một lần duy nhất theo ID đã lưu, triệt tiêu 100% vòng lặp ping-pong
  const prevProductsRef = useRef(products);
  useEffect(() => {
    if (prevProductsRef.current !== products) {
      prevProductsRef.current = products;

      if (!products.length) {
        setActiveIndex(0);
        return;
      }

      // 1. Nếu sản phẩm đang xem vẫn còn trong danh sách mới (VD: chuyển từ áo sơ mi -> tất cả):
      // Giữ đúng vị trí của sản phẩm đó trong danh mục mới
      const targetId = currentViewedIdRef.current;
      if (targetId) {
        const foundIdx = products.findIndex((p) => p.id === targetId);
        if (foundIdx !== -1) {
          setActiveIndex(foundIdx);
          return;
        }
      }

      // 2. Nếu sản phẩm đang xem không còn trong danh sách mới (VD: chuyển từ áo sơ mi -> quần):
      // Đưa về món đầu tiên an toàn
      setActiveIndex(0);
      currentViewedIdRef.current = products[0]?.id || null;
    }
  }, [products]);

  // Điểm AI Pairing cho món đang chọn
  const activePairing: StylePairingResult | null = useMemo(() => {
    if (!enableAiPairing || !anchorProduct || !activeProduct) return null;
    if (anchorProduct.id === activeProduct.id) return null;
    return evaluateStylePairing(anchorProduct, activeProduct);
  }, [enableAiPairing, anchorProduct, activeProduct]);

  // Điều hướng 1 sản phẩm: Tiến / lùi 1 món
  const handleStepPrev = () => {
    setActiveIndex((prev) => Math.max(0, prev - 1));
    setShowActions(true);
  };

  const handleStepNext = () => {
    setActiveIndex((prev) => Math.min(products.length - 1, prev + 1));
    setShowActions(true);
  };

  // Điều hướng 10 sản phẩm: Tiến / lùi 10 món
  const handleStep10Prev = () => {
    setActiveIndex((prev) => Math.max(0, prev - 10));
    setShowActions(true);
  };

  const handleStep10Next = () => {
    setActiveIndex((prev) => Math.min(products.length - 1, prev + 10));
    setShowActions(true);
  };

  // Phím mũi tên (bỏ qua khi đang nhập trong input/select/textarea)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => Math.max(0, prev - 1));
        setShowActions(true);
      } else if (e.key === 'ArrowRight') {
        setActiveIndex((prev) => Math.min(products.length - 1, prev + 1));
        setShowActions(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [products.length]);

  // Lăn chuột
  const handleWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaX) > 20 || Math.abs(e.deltaY) > 20) {
      if ((e.deltaX || e.deltaY) > 0) {
        handleStepNext();
      } else {
        handleStepPrev();
      }
    }
  };

  // Kéo chuột quán tính như vòng quay (Momentum Spin Drag)
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (spinTimerRef.current) {
      clearTimeout(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    dragStartXRef.current = e.clientX;
    dragDeltaXRef.current = 0;
    lastMouseXRef.current = e.clientX;
    lastMouseTimeRef.current = performance.now();
    currentVelocityRef.current = 0;
    hasDraggedRef.current = false;
  };

  const handleMouseUp = () => {
    if (dragStartXRef.current !== null) {
      const totalDelta = dragDeltaXRef.current;
      const velocity = currentVelocityRef.current; // px / ms
      dragStartXRef.current = null;
      dragDeltaXRef.current = 0;

      const absVelocity = Math.abs(velocity);
      const absDelta = Math.abs(totalDelta);

      // Nếu kéo với vận tốc hoặc khoảng cách đủ lớn -> Trượt quán tính vòng quay tốc độ cao
      if (absVelocity > 0.12 || absDelta > 22) {
        hasDraggedRef.current = true;
        // Hướng quay: Kéo sang trái (dx < 0) -> chuyển món sau (direction = +1)
        // Kéo sang phải (dx > 0) -> chuyển món trước (direction = -1)
        const direction = velocity !== 0 ? (velocity > 0 ? -1 : 1) : (totalDelta > 0 ? -1 : 1);

        // Số bước trượt: Tăng tốc cực mạnh theo tốc độ vuốt chuột (tối đa tới 24 món!)
        const rawSteps = Math.min(
          24,
          Math.max(3, Math.round(absVelocity * 10 + absDelta / 28))
        );

        let step = 0;
        let delay = 16; // Bắt đầu xoay siêu tốc (16ms / món)

        const runSpin = () => {
          setActiveIndex((prev) => {
            const next = prev + direction;
            if (next < 0 || next >= products.length) return prev;
            return next;
          });
          step++;
          if (step < rawSteps) {
            // Gia tốc hãm phanh mượt mà tự nhiên
            if (step > rawSteps * 0.7) {
              delay += 28; // Giai đoạn hãm phanh dừng lại
            } else if (step > rawSteps * 0.4) {
              delay += 12; // Giảm tốc nhẹ
            } else {
              delay += 3; // Lướt nhanh như vòng quay
            }
            spinTimerRef.current = setTimeout(runSpin, delay);
          } else {
            setTimeout(() => {
              hasDraggedRef.current = false;
            }, 80);
          }
        };

        runSpin();
        setShowActions(true);
      } else if (absDelta > 8) {
        hasDraggedRef.current = true;
        if (totalDelta > 0) handleStepPrev();
        else handleStepNext();
        setTimeout(() => {
          hasDraggedRef.current = false;
        }, 80);
      } else {
        setTimeout(() => {
          hasDraggedRef.current = false;
        }, 80);
      }
    }
  };

  // Đăng ký listener toàn cục trên window khi chuột kéo ra ngoài vùng hoặc nhả chuột
  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      if (dragStartXRef.current !== null) {
        const now = performance.now();
        const dt = now - lastMouseTimeRef.current;
        const dx = e.clientX - lastMouseXRef.current;
        dragDeltaXRef.current = e.clientX - dragStartXRef.current;
        if (Math.abs(dragDeltaXRef.current) > 6) {
          hasDraggedRef.current = true;
        }
        if (dt > 8) {
          currentVelocityRef.current = dx / dt; // px / ms
          lastMouseXRef.current = e.clientX;
          lastMouseTimeRef.current = now;
        }
      }
    };

    const onWindowMouseUp = () => {
      if (dragStartXRef.current !== null) {
        handleMouseUp();
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [products.length]);

  if (!products.length) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem 2rem', color: '#64748b' }}>
        <p>Không có sản phẩm nào trên giá treo.</p>
      </div>
    );
  }

  return (
    <div className="vfit-showroom-container">
      {/* Ceiling Ambient Spotlight & Floor Reflection Line */}
      <div className="vfit-showroom-spotlight" />
      <div className="vfit-showroom-floor-line" />

      {/* Top Bar: Thước điều hướng hợp nhất 10 món & số thứ tự món ở giữa (Bỏ chữ Showroom 3D theo yêu cầu) */}
      <div className="vfit-showroom-topbar">
        <div className="vfit-showroom-unified-badge">
          <button
            type="button"
            className="vfit-showroom-nav-step-btn"
            disabled={activeIndex === 0}
            onClick={handleStep10Prev}
            title="Lùi 10 món"
          >
            « 10 món trước
          </button>

          <div className="vfit-showroom-badge-counter">
            <span className="vfit-counter-num">Món {activeIndex + 1} / {products.length}</span>
          </div>

          <button
            type="button"
            className="vfit-showroom-nav-step-btn"
            disabled={activeIndex === products.length - 1}
            onClick={handleStep10Next}
            title="Tiến 10 món"
          >
            10 món sau »
          </button>
        </div>
      </div>

      {/* Chrome Rail Assembly */}
      <div className="vfit-rail-assembly">
        <div className="vfit-rail-mount-left" />
        <div className="vfit-rail-pipe" />
        <div className="vfit-rail-mount-right" />
      </div>

      {/* Step Buttons: ‹ và › (Chuyển từng món) */}
      <button
        type="button"
        className="vfit-rail-nav-btn prev"
        disabled={activeIndex === 0}
        onClick={handleStepPrev}
        style={{ opacity: activeIndex === 0 ? 0.2 : 1 }}
        title="Món trước"
      >
        ‹
      </button>

      <button
        type="button"
        className="vfit-rail-nav-btn next"
        disabled={activeIndex === products.length - 1}
        onClick={handleStepNext}
        style={{ opacity: activeIndex === products.length - 1 ? 0.2 : 1 }}
        title="Món kế tiếp"
      >
        ›
      </button>

      {/* 3D Rail Stage: Dàn Đều Toàn Bộ Cây Sào Kim Loại, Chạy Liên Tục Không Gián Đoạn */}
      <div
        ref={stageRef}
        className="vfit-rail-stage"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onDragStart={(e) => e.preventDefault()}
      >
        {products.map((product, idx) => {
          const isActive = idx === activeIndex;
          const isItemInDock = isInDock(product);
          const isAnchor = anchorProduct?.id === product.id;

          // Tính điểm AI Pairing của từng món đối với anchorProduct
          const itemPairing =
            enableAiPairing && anchorProduct && anchorProduct.id !== product.id
              ? evaluateStylePairing(anchorProduct, product)
              : null;

          // Thuật toán Cover Flow Depth-Stepping dàn đều cây sào:
          const offset = idx - activeIndex;
          const absOffset = Math.abs(offset);
          const sign = Math.sign(offset);

          // 1. Tọa độ X: Dàn trải đều khắp chiều rộng của cây sào bên trên
          // Món active ở chính giữa (0px).
          // Món liền kề (|offset| = 1) tách ra 210px để tôn vinh món active.
          // Các món xa hơn (|offset| >= 2) mỗi bậc trượt thêm 115px, phủ kín hai đầu sào.
          let translateX = 0;
          if (absOffset > 0) {
            translateX = sign * (210 + (absOffset - 1) * 115);
          }

          // 2. Chiều sâu Z:
          // Bám sát cây sào kim loại, giảm độ lùi sâu để các móc áo trông như đang treo thật trên ray
          const translateZ = offset === 0 ? 35 : -Math.min(180, absOffset * 20);

          // 3. Góc xoay Y (Cover Flow tilt tự nhiên):
          const rotateY = offset === 0 ? 0 : sign * -36;

          // 4. Tỉ lệ scale:
          const scale = offset === 0 ? 1.15 : Math.max(0.68, 0.88 - (absOffset - 1) * 0.035);

          // 5. Độ mờ & Tối ưu GPU:
          // Hiển thị đến 9 món mỗi bên (tổng cộng tới 19 món phủ kín toàn bộ cây sào!)
          const opacity = absOffset > 9 ? 0 : Math.max(0.2, 1 - absOffset * 0.08);
          const zIndex = 50 - absOffset;
          const pointerEvents = absOffset > 9 ? 'none' : 'auto';

          return (
            <div
              key={product.id}
              className={`vfit-rail-item ${isActive ? 'active' : ''}`}
              style={{
                transform: `translateX(calc(-50% + ${translateX}px)) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                opacity,
                zIndex,
                pointerEvents,
              }}
              onDragStart={(e) => e.preventDefault()}
              onClick={() => {
                if (hasDraggedRef.current) return;
                if (isActive) {
                  onViewProductDetail && onViewProductDetail(product);
                } else {
                  setActiveIndex(idx);
                  setShowActions(true);
                }
              }}
            >
              {/* Pure CSS Metallic Hook */}
              <div className="vfit-hanger-hook-css" />

              {/* Wooden Hanger Frame */}
              <div className="vfit-hanger-frame" />

              {/* Garment Image */}
              <div className="vfit-garment-body" onDragStart={(e) => e.preventDefault()}>
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  onError={(event) => setProductImageFallback(event.currentTarget, product)}
                  draggable={false}
                  className="vfit-garment-img"
                  style={{
                    filter: isActive
                      ? isAnchor
                        ? 'drop-shadow(0 0 28px rgba(234, 179, 8, 0.95)) drop-shadow(0 20px 30px rgba(124, 58, 237, 0.65))'
                        : itemPairing?.isRecommended
                        ? 'drop-shadow(0 20px 28px rgba(124, 58, 237, 0.45))'
                        : 'drop-shadow(0 20px 28px rgba(30, 20, 10, 0.3))'
                      : isAnchor
                      ? 'drop-shadow(0 0 22px rgba(234, 179, 8, 0.85))'
                      : itemPairing?.isRecommended
                      ? 'drop-shadow(0 10px 16px rgba(124, 58, 237, 0.35))'
                      : 'drop-shadow(0 8px 14px rgba(30, 20, 10, 0.16))',
                  }}
                />

                {/* Badge AI Pairing: Hiển thị độ hợp cạ ngay trên từng chiếc áo */}
                {itemPairing?.isRecommended && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '14px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
                      color: '#ffffff',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      boxShadow: '0 4px 12px rgba(124, 58, 237, 0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.2rem',
                      whiteSpace: 'nowrap',
                      zIndex: 10,
                    }}
                  >
                    <span>✨ {itemPairing.score}% Hợp cạ</span>
                  </div>
                )}

                {/* Badge Món chủ đạo đang chọn (Nổi bật vượt trội) */}
                {isAnchor && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '12px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'linear-gradient(135deg, #1e1b4b 0%, #7c3aed 100%)',
                      border: '1.5px solid #fbbf24',
                      color: '#fef08a',
                      fontSize: '0.72rem',
                      fontWeight: 900,
                      padding: '0.25rem 0.75rem',
                      borderRadius: '9999px',
                      boxShadow: '0 4px 16px rgba(124, 58, 237, 0.6), 0 0 12px rgba(251, 191, 36, 0.6)',
                      zIndex: 14,
                      whiteSpace: 'nowrap',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                    }}
                  >
                    <span>👑 MÓN ĐANG CHỌN</span>
                  </div>
                )}

                {/* Badge Trong khay */}
                {isItemInDock && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '10px',
                      background: '#059669',
                      color: '#ffffff',
                      fontSize: '0.65rem',
                      fontWeight: 800,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                    }}
                  >
                    ✓ Trong khay
                  </span>
                )}
              </div>

              {/* Floor Shadow */}
              {isActive && <div className="vfit-item-floor-shadow" />}
            </div>
          );
        })}
      </div>

      {/* Unified Minimalist Product Info & Actions Cluster (Tự động nâng cao khi có OutfitDockBar) */}
      {activeProduct && (
        <div
          className="vfit-minimal-dock-cluster"
          style={{ bottom: hasDockItems ? '82px' : '20px' }}
        >
          {/* Thông tin sản phẩm (Nhấn vào mở modal chi tiết) */}
          <div
            style={{ textAlign: 'center', cursor: onViewProductDetail ? 'pointer' : 'default' }}
            onClick={() => {
              if (hasDraggedRef.current) return;
              onViewProductDetail && onViewProductDetail(activeProduct);
            }}
            title="Nhấn để xem chi tiết kích cỡ & số đo sản phẩm"
          >
            <h3 className="vfit-minimal-title">
              {activeProduct.name}
            </h3>
            <div className="vfit-minimal-sub">
              <span style={{ color: '#b91c1c', fontWeight: 800, fontSize: '0.98rem' }}>
                {formatMoney(activeProduct.price)}
              </span>
              <span>•</span>
              <span>{activeProduct.categoryLabel}</span>
              <span>•</span>
              <span style={{ color: '#059669', fontWeight: 700 }}>Size {activeProduct.sizes.join(', ')}</span>
              {activeProduct.fittingMode && (
                <>
                  <span>•</span>
                  <span style={{ color: '#0284c7', fontWeight: 700 }}>✓ Sẵn sàng thử 3D</span>
                </>
              )}
              {activePairing?.isRecommended && (
                <>
                  <span>•</span>
                  <span style={{ color: '#7c3aed', fontWeight: 800 }}>
                    ✨ {activePairing.score}% Hợp cạ ({activePairing.tag})
                  </span>
                </>
              )}
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
              (Nhấn vào sản phẩm để xem bảng kích cỡ chi tiết)
            </div>
          </div>

          {/* Floating Action Pill Bar: Hiện thanh nút bấm */}
          {showActions && (
            <div className="vfit-minimal-action-pill">
              {/* 1. Nút Đưa vào khay */}
              <button
                type="button"
                className={`vfit-pill-btn ${isInDock(activeProduct) ? 'active-dock' : 'secondary'}`}
                onClick={() => onToggleDockItem(activeProduct)}
                title={isInDock(activeProduct) ? 'Bấm để gỡ khỏi khay' : 'Thêm vào khay phối đồ'}
              >
                <span>{isInDock(activeProduct) ? '✓ Đã trong khay' : '+ Khay đồ'}</span>
              </button>

              {/* 2. Nút Chọn làm món chủ đạo phối đồ */}
              <button
                type="button"
                className={`vfit-pill-btn ${anchorProduct?.id === activeProduct.id ? 'active-anchor' : 'secondary'}`}
                onClick={() => onSetAnchorProduct(anchorProduct?.id === activeProduct.id ? null : activeProduct)}
                title="Tìm đồ phối cùng món này"
              >
                <span>{anchorProduct?.id === activeProduct.id ? '🎯 Đang phối' : '🎯 Gợi ý phối'}</span>
              </button>

              {/* 4. Nút Tim Yêu thích */}
              <button
                type="button"
                className={`vfit-pill-icon-btn ${isFavorite(activeProduct.id) ? 'fav-active' : ''}`}
                onClick={() => onToggleFavorite(activeProduct.id)}
                title={isFavorite(activeProduct.id) ? 'Bỏ lưu' : 'Lưu vào hàng đợi yêu thích'}
              >
                <span>{isFavorite(activeProduct.id) ? '❤️' : '🤍'}</span>
              </button>

              {/* 5. Nút Thử 3D Ngay */}
              <button
                type="button"
                className="vfit-pill-btn primary"
                onClick={() => onSelectProductForTryOn(activeProduct)}
                title="Vào phòng thử và mặc trang phục này trên 3D ngay"
              >
                <span>🚀 Thử 3D</span>
              </button>

              {/* Nút ẩn thanh nút bấm */}
              <button
                type="button"
                className="vfit-pill-icon-btn"
                style={{ width: '24px', height: '24px', fontSize: '0.7rem', color: '#94a3b8' }}
                onClick={() => setShowActions(false)}
                title="Ẩn thanh nút bấm"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
