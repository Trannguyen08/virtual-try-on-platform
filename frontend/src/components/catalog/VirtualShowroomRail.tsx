import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Product } from '../../data/mockProducts';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import '../../styles/showroomRail.css';

interface VirtualShowroomRailProps {
  products: Product[];
  anchorProduct: Product | null;
  enableAiPairing: boolean;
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
  onSelectProductForTryOn,
  onViewProductDetail,
  onToggleDockItem,
  isInDock,
  isFavorite,
  onToggleFavorite,
  onSetAnchorProduct,
}) => {
  // Quản lý trang (mỗi trang 10 sản phẩm)
  const [currentPage, setCurrentPage] = useState<number>(0);
  // Vị trí active bên trong trang hiện tại (0 đến Math.min(9, pageProducts.length - 1))
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  // Điều khiển thanh nút bấm: chỉ hiện khi click vào sản phẩm
  const [showActions, setShowActions] = useState<boolean>(true);

  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragDeltaX, setDragDeltaX] = useState<number>(0);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));

  // Tự động điều chỉnh trang nếu vượt quá giới hạn
  useEffect(() => {
    if (currentPage >= totalPages) {
      setCurrentPage(Math.max(0, totalPages - 1));
      setActivePageIndex(0);
    }
  }, [products.length, totalPages, currentPage]);

  // Cắt danh sách sản phẩm cho trang hiện tại (tối đa 10 món)
  const pageProducts = useMemo(() => {
    const start = currentPage * PAGE_SIZE;
    return products.slice(start, start + PAGE_SIZE);
  }, [products, currentPage]);

  // Đảm bảo activePageIndex luôn hợp lệ
  useEffect(() => {
    if (activePageIndex >= pageProducts.length) {
      setActivePageIndex(Math.max(0, pageProducts.length - 1));
    }
  }, [pageProducts.length, activePageIndex]);

  // Nếu có anchorProduct mới, tự động nhảy trang & trượt đến món đó
  useEffect(() => {
    if (anchorProduct) {
      const globalIdx = products.findIndex((p) => p.id === anchorProduct.id);
      if (globalIdx !== -1) {
        const targetPage = Math.floor(globalIdx / PAGE_SIZE);
        const targetPageIdx = globalIdx % PAGE_SIZE;
        setCurrentPage(targetPage);
        setActivePageIndex(targetPageIdx);
        setShowActions(true);
      }
    }
  }, [anchorProduct, products]);

  const activeProduct = pageProducts[activePageIndex] || null;

  // Tính điểm AI Pairing cho món đang chọn
  const activePairing: StylePairingResult | null = useMemo(() => {
    if (!enableAiPairing || !anchorProduct || !activeProduct) return null;
    if (anchorProduct.id === activeProduct.id) return null;
    return evaluateStylePairing(anchorProduct, activeProduct);
  }, [enableAiPairing, anchorProduct, activeProduct]);

  // Điều hướng 1 sản phẩm: Tiến/lùi 1 món
  const handleStepPrev = () => {
    if (activePageIndex > 0) {
      setActivePageIndex((prev) => prev - 1);
    } else if (currentPage > 0) {
      setCurrentPage((prev) => prev - 1);
      setActivePageIndex(PAGE_SIZE - 1);
    }
  };

  const handleStepNext = () => {
    if (activePageIndex < pageProducts.length - 1) {
      setActivePageIndex((prev) => prev + 1);
    } else if (currentPage < totalPages - 1) {
      setCurrentPage((prev) => prev + 1);
      setActivePageIndex(0);
    }
  };

  // Điều hướng 10 sản phẩm (chuyển trang)
  const handlePagePrev = () => {
    if (currentPage > 0) {
      setCurrentPage((prev) => prev - 1);
      setActivePageIndex(0);
    }
  };

  const handlePageNext = () => {
    if (currentPage < totalPages - 1) {
      setCurrentPage((prev) => prev + 1);
      setActivePageIndex(0);
    }
  };

  // Bàn phím: Mũi tên trái / phải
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

  // Lăn chuột: lướt từng sản phẩm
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
      {/* Ambient Spotlight */}
      <div className="vfit-showroom-spotlight" />

      {/* Top Bar: Phân trang 10 sản phẩm & đếm vị trí */}
      <div className="vfit-showroom-topbar">
        {/* Nhãn showroom */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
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

      {/* Minimalist Metallic Chrome Rail */}
      <div className="vfit-rail-assembly">
        <div className="vfit-rail-mount-left" />
        <div className="vfit-rail-pipe" />
        <div className="vfit-rail-mount-right" />
      </div>

      {/* Step Buttons: ‹ và › (Chuyển từng sản phẩm một) */}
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

      {/* 3D Rail Stage */}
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
          const offset = idx - activePageIndex;

          // Virtualization: Chỉ hiển thị trong khoảng +-4 sản phẩm quanh tâm điểm
          if (Math.abs(offset) > 4) return null;

          const isActive = offset === 0;
          const isItemInDock = isInDock(product);
          const isAnchor = anchorProduct?.id === product.id;

          // Tính toán không gian 3D
          let translateX = offset * 135;
          if (offset > 0) translateX += 45;
          if (offset < 0) translateX -= 45;

          const translateZ = -Math.abs(offset) * 85;
          const rotateY = offset === 0 ? 0 : offset > 0 ? -50 : 50;
          const scale = isActive ? 1.08 : Math.max(0.72, 1 - Math.abs(offset) * 0.08);
          const opacity = isActive ? 1 : Math.max(0.3, 1 - Math.abs(offset) * 0.18);
          const zIndex = 20 - Math.abs(offset);

          return (
            <div
              key={product.id}
              className="vfit-rail-item"
              style={{
                transform: `translateX(calc(-50% + ${translateX}px)) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                opacity,
                zIndex,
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
                      ? 'drop-shadow(0 16px 24px rgba(15, 23, 42, 0.22))'
                      : 'drop-shadow(0 8px 12px rgba(15, 23, 42, 0.12))',
                  }}
                />

                {/* Badges nhỏ gọn gắn trực tiếp trên áo */}
                {isItemInDock && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '12px',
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

                {isAnchor && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '16px',
                      background: '#7c3aed',
                      color: '#ffffff',
                      fontSize: '0.65rem',
                      fontWeight: 800,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                    }}
                  >
                    🎯 Món phối
                  </span>
                )}
              </div>

              {/* Floor Shadow */}
              {isActive && <div className="vfit-item-floor-shadow" />}
            </div>
          );
        })}
      </div>

      {/* Thông tin tối giản dưới chân sản phẩm tâm điểm (Không có bất kỳ box nền nào) */}
      {activeProduct && (
        <div className="vfit-minimal-product-info">
          <h3 className="vfit-minimal-title">
            {activeProduct.name}
          </h3>
          <div className="vfit-minimal-sub">
            <span style={{ color: '#0f172a', fontWeight: 800 }}>
              {activeProduct.fittingMode ? 'Có sẵn để thử 3D' : `${activeProduct.price.toLocaleString('vi-VN')}₫`}
            </span>
            <span>•</span>
            <span>{activeProduct.categoryLabel}</span>
            <span>•</span>
            <span style={{ color: '#059669' }}>Size {activeProduct.sizes.join(', ')}</span>
            {activePairing?.isRecommended && (
              <>
                <span>•</span>
                <span style={{ color: '#7c3aed', fontWeight: 700 }}>
                  ✨ {activePairing.score}% Hợp cạ
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Action Pill Bar: Chỉ xuất hiện khi click vào sản phẩm */}
      {activeProduct && showActions && (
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

          {/* 5. Nút Thử 3D Ngay (Nút chính) */}
          <button
            type="button"
            className="vfit-pill-btn primary"
            onClick={() => onSelectProductForTryOn(activeProduct)}
            title="Vào phòng thử và mặc trang phục này trên 3D ngay"
          >
            <span>🚀 Thử 3D</span>
          </button>

          {/* Nút ẩn thanh hành động nếu muốn ngắm thoáng */}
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
  );
};
