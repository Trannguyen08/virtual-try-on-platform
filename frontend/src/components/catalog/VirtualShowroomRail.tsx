import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Product } from '../../data/mockProducts';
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

const PAGE_SIZE = 10;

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
  // Quản lý trang (10 sản phẩm / trang)
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [showActions, setShowActions] = useState<boolean>(true);

  // Ghi nhớ ID sản phẩm đang xem để không bị nhảy vị trí khi lọc / gợi ý
  const [lastViewedId, setLastViewedId] = useState<string | null>(null);

  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragDeltaX, setDragDeltaX] = useState<number>(0);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));

  // Tự động tìm lại sản phẩm đang xem khi danh sách `products` thay đổi thứ tự
  useEffect(() => {
    if (lastViewedId) {
      const globalIdx = products.findIndex((p) => p.id === lastViewedId);
      if (globalIdx !== -1) {
        const targetPage = Math.floor(globalIdx / PAGE_SIZE);
        const targetPageIdx = globalIdx % PAGE_SIZE;
        setCurrentPage(targetPage);
        setActivePageIndex(targetPageIdx);
        return;
      }
    }

    if (currentPage >= totalPages) {
      setCurrentPage(Math.max(0, totalPages - 1));
      setActivePageIndex(0);
    }
  }, [products, totalPages, currentPage, lastViewedId]);

  // Cắt danh sách sản phẩm cho trang hiện tại (tối đa 10 món)
  const pageProducts = useMemo(() => {
    const start = currentPage * PAGE_SIZE;
    return products.slice(start, start + PAGE_SIZE);
  }, [products, currentPage]);

  // Đảm bảo activePageIndex luôn hợp lệ trong trang
  useEffect(() => {
    if (activePageIndex >= pageProducts.length) {
      setActivePageIndex(Math.max(0, pageProducts.length - 1));
    }
  }, [pageProducts.length, activePageIndex]);

  // Cập nhật lastViewedId khi chọn sản phẩm
  useEffect(() => {
    const active = pageProducts[activePageIndex];
    if (active) {
      setLastViewedId(active.id);
    }
  }, [pageProducts, activePageIndex]);

  const activeProduct = pageProducts[activePageIndex] || null;

  // Điểm AI Pairing cho món đang chọn
  const activePairing: StylePairingResult | null = useMemo(() => {
    if (!enableAiPairing || !anchorProduct || !activeProduct) return null;
    if (anchorProduct.id === activeProduct.id) return null;
    return evaluateStylePairing(anchorProduct, activeProduct);
  }, [enableAiPairing, anchorProduct, activeProduct]);

  // Điều hướng 1 sản phẩm: Tiến / lùi 1 món
  const handleStepPrev = () => {
    if (activePageIndex > 0) {
      setActivePageIndex((prev) => prev - 1);
      setShowActions(true);
    } else if (currentPage > 0) {
      setCurrentPage((prev) => prev - 1);
      setActivePageIndex(PAGE_SIZE - 1);
      setShowActions(true);
    }
  };

  const handleStepNext = () => {
    if (activePageIndex < pageProducts.length - 1) {
      setActivePageIndex((prev) => prev + 1);
      setShowActions(true);
    } else if (currentPage < totalPages - 1) {
      setCurrentPage((prev) => prev + 1);
      setActivePageIndex(0);
      setShowActions(true);
    }
  };

  // Điều hướng 10 sản phẩm (chuyển trang)
  const handlePagePrev = () => {
    if (currentPage > 0) {
      setCurrentPage((prev) => prev - 1);
      setActivePageIndex(0);
      setShowActions(true);
    }
  };

  const handlePageNext = () => {
    if (currentPage < totalPages - 1) {
      setCurrentPage((prev) => prev + 1);
      setActivePageIndex(0);
      setShowActions(true);
    }
  };

  // Phím mũi tên
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        handleStepPrev();
      } else if (e.key === 'ArrowRight') {
        handleStepNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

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

  // Kéo chuột
  const handleMouseDown = (e: React.MouseEvent) => {
    setDragStartX(e.clientX);
    setDragDeltaX(0);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (dragStartX !== null) {
      setDragDeltaX(e.clientX - dragStartX);
    }
  };

  const handleMouseUp = () => {
    if (dragStartX !== null) {
      if (dragDeltaX > 45) {
        handleStepPrev();
      } else if (dragDeltaX < -45) {
        handleStepNext();
      }
      setDragStartX(null);
      setDragDeltaX(0);
    }
  };

  if (!products.length) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem 2rem', color: '#64748b' }}>
        <p>Không có sản phẩm nào trên giá treo.</p>
      </div>
    );
  }

  const globalActiveIndex = currentPage * PAGE_SIZE + activePageIndex + 1;

  return (
    <div className="vfit-showroom-container">
      {/* Ceiling Ambient Spotlight & Floor Reflection Line */}
      <div className="vfit-showroom-spotlight" />
      <div className="vfit-showroom-floor-line" />

      {/* Top Bar: Phân trang 10 sản phẩm & đếm vị trí */}
      <div className="vfit-showroom-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: '#64748b', fontWeight: 700 }}>
          <span>🎪</span>
          <span style={{ textTransform: 'uppercase', letterSpacing: '0.04em', color: '#0f172a' }}>
            Showroom 3D
          </span>
          <span>•</span>
          <span>Món {globalActiveIndex} / {products.length}</span>
        </div>

        {/* Nút phân trang 10 món / trang */}
        {totalPages > 1 && (
          <div className="vfit-showroom-page-badge">
            <button
              type="button"
              className="vfit-showroom-page-btn"
              disabled={currentPage === 0}
              onClick={handlePagePrev}
              title="Lùi 10 sản phẩm (Trang trước)"
            >
              « 10 món trước
            </button>
            <span style={{ color: '#0f172a' }}>
              Trang {currentPage + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="vfit-showroom-page-btn"
              disabled={currentPage === totalPages - 1}
              onClick={handlePageNext}
              title="Tiến 10 sản phẩm (Trang sau)"
            >
              10 món sau »
            </button>
          </div>
        )}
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
        disabled={currentPage === 0 && activePageIndex === 0}
        onClick={handleStepPrev}
        style={{ opacity: currentPage === 0 && activePageIndex === 0 ? 0.2 : 1 }}
        title="Món trước"
      >
        ‹
      </button>

      <button
        type="button"
        className="vfit-rail-nav-btn next"
        disabled={currentPage === totalPages - 1 && activePageIndex === pageProducts.length - 1}
        onClick={handleStepNext}
        style={{ opacity: currentPage === totalPages - 1 && activePageIndex === pageProducts.length - 1 ? 0.2 : 1 }}
        title="Món kế tiếp"
      >
        ›
      </button>

      {/* 3D Rail Stage: Cover Flow Chiều Sâu Đẳng Cấp, Không Bị Chồng Đè & Không Dật Dật */}
      <div
        ref={stageRef}
        className="vfit-rail-stage"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {pageProducts.map((product, idx) => {
          const isActive = idx === activePageIndex;
          const isItemInDock = isInDock(product);
          const isAnchor = anchorProduct?.id === product.id;

          // Tính điểm AI Pairing của từng món đối với anchorProduct
          const itemPairing =
            enableAiPairing && anchorProduct && anchorProduct.id !== product.id
              ? evaluateStylePairing(anchorProduct, product)
              : null;

          // Thuật toán Cover Flow Depth-Stepping:
          // offset = khoảng cách tương đối so với món active ở giữa
          const offset = idx - activePageIndex;
          const absOffset = Math.abs(offset);
          const sign = Math.sign(offset);

          // 1. Tọa độ X:
          // Món active luôn ở chính diện trung tâm (0px).
          // Món kề bên (|offset| = 1) tách ra 230px để chừa không gian thoáng đãng cho món active.
          // Các món xa hơn (|offset| >= 2) mỗi bậc trượt thêm 135px.
          let translateX = 0;
          if (absOffset > 0) {
            translateX = sign * (230 + (absOffset - 1) * 135);
          }

          // 2. Chiều sâu Z:
          // Món active ở mặt trước (+45px).
          // Các món khác lùi sâu vào không gian 3D (-85px mỗi bậc).
          const translateZ = offset === 0 ? 45 : -absOffset * 85;

          // 3. Góc xoay Y (Cover Flow tilt tự nhiên):
          // Món active hướng thẳng (0deg).
          // Các món bên trái xoay mặt sang phải (+34deg).
          // Các món bên phải xoay mặt sang trái (-34deg).
          const rotateY = offset === 0 ? 0 : sign * -34;

          // 4. Tỉ lệ scale:
          // Món active phóng to rõ nét (scale 1.18).
          // Các món xung quanh thu nhỏ tự nhiên (0.86, 0.80, 0.74...).
          const scale = offset === 0 ? 1.18 : Math.max(0.70, 0.86 - (absOffset - 1) * 0.06);

          // 5. Độ mờ & Tối ưu GPU:
          // Hiển thị mượt mà các món trong tầm mắt, món quá xa (absOffset > 4) ẩn hoàn toàn
          const opacity = absOffset > 4 ? 0 : Math.max(0.35, 1 - absOffset * 0.14);
          const zIndex = 40 - absOffset;
          const pointerEvents = absOffset > 4 ? 'none' : 'auto';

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
              onClick={() => {
                setActivePageIndex(idx);
                setShowActions(true);
              }}
            >
              {/* Pure CSS Metallic Hook */}
              <div className="vfit-hanger-hook-css" />

              {/* Wooden Hanger Frame */}
              <div className="vfit-hanger-frame" />

              {/* Garment Image */}
              <div className="vfit-garment-body">
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="vfit-garment-img"
                  style={{
                    filter: isActive
                      ? itemPairing?.isRecommended
                        ? 'drop-shadow(0 20px 28px rgba(124, 58, 237, 0.45))'
                        : 'drop-shadow(0 20px 28px rgba(30, 20, 10, 0.3))'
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

                {/* Badge Món chủ đạo */}
                {isAnchor && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '14px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#7c3aed',
                      color: '#ffffff',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      boxShadow: '0 4px 12px rgba(124, 58, 237, 0.45)',
                      zIndex: 10,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    🎯 Món phối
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
          {/* Thông tin sản phẩm */}
          <div style={{ textAlign: 'center' }}>
            <h3 className="vfit-minimal-title">
              {activeProduct.name}
            </h3>
            <div className="vfit-minimal-sub">
              <span style={{ color: '#080a61', fontWeight: 800 }}>
                {activeProduct.fittingMode ? 'Có sẵn để thử 3D' : `${activeProduct.price.toLocaleString('vi-VN')}₫`}
              </span>
              <span>•</span>
              <span>{activeProduct.categoryLabel}</span>
              <span>•</span>
              <span style={{ color: '#059669', fontWeight: 700 }}>Size {activeProduct.sizes.join(', ')}</span>
              {activePairing?.isRecommended && (
                <>
                  <span>•</span>
                  <span style={{ color: '#7c3aed', fontWeight: 800 }}>
                    ✨ {activePairing.score}% Hợp cạ ({activePairing.tag})
                  </span>
                </>
              )}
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

              {/* 3. Nút AI Size */}
              {onViewProductDetail && (
                <button
                  type="button"
                  className="vfit-pill-btn secondary"
                  onClick={() => onViewProductDetail(activeProduct)}
                  title="Xem bảng kích cỡ & AI gợi ý size"
                >
                  <span>✨ Size</span>
                </button>
              )}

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
