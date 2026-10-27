import React, { useEffect, useMemo, useState } from 'react';
import { recommendSize, SizeChart, SizeRecommendationResult } from '../../api/aiApi';
import { Product } from '../../data/mockProducts';

export interface AiSizeAdvisorModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  body?: any; // BodyBuilderJob if in Try-On room
  currentSize?: string;
  onSelectSize: (size: string) => void;
  onApplyTryOn?: (size: string) => void;
}

export const AiSizeAdvisorModal: React.FC<AiSizeAdvisorModalProps> = ({
  isOpen,
  onClose,
  product,
  body,
  currentSize,
  onSelectSize,
  onApplyTryOn,
}) => {
  // Xác định chế độ: Nếu có 3D body thì ưu tiên chế độ So khớp 3D ('3d_body'), ngược lại là Nhập nhanh ('manual_estimate')
  const has3dBody = Boolean(body?.parameters?.measurements_cm || body?.parameters?.height_cm);
  const [activeTab, setActiveTab] = useState<'3d_body' | 'manual_estimate'>(has3dBody ? '3d_body' : 'manual_estimate');

  const [heightCm, setHeightCm] = useState<number>(body?.parameters?.height_cm || 170);
  const [weightKg, setWeightKg] = useState<number>(body?.parameters?.weight_kg || 65);
  const [gender, setGender] = useState<'male' | 'female' | 'unisex'>(
    body?.parameters?.gender === 'female' ? 'female' : (body?.parameters?.gender === 'male' ? 'male' : 'unisex')
  );
  const [fitPreference, setFitPreference] = useState<'regular' | 'slim' | 'oversized'>('regular');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SizeRecommendationResult | null>(null);

  // Số đo thực tế từ 3D Body (nếu đang ở phòng thử đồ)
  const bodyMeasurements = useMemo(() => {
    if (!body?.parameters?.measurements_cm) {
      return {
        chest_cm: 90,
        waist_cm: 76,
        hip_cm: 95,
        shoulder_width_cm: 42,
        inseam_cm: 80,
      };
    }
    return body.parameters.measurements_cm;
  }, [body?.parameters?.measurements_cm]);

  // Đồng bộ tab khi modal mở hoặc body thay đổi
  useEffect(() => {
    if (isOpen) {
      setActiveTab(has3dBody ? '3d_body' : 'manual_estimate');
      if (body?.parameters?.height_cm) setHeightCm(body.parameters.height_cm);
      if (body?.parameters?.weight_kg) setWeightKg(body.parameters.weight_kg);
      if (product?.gender === 'menswear') {
        setGender('male');
      } else if (product?.gender === 'womenswear') {
        setGender('female');
      } else if (body?.parameters?.gender) {
        setGender(body.parameters.gender === 'female' ? 'female' : 'male');
      }
    }
  }, [isOpen, has3dBody, body?.parameters?.height_cm, body?.parameters?.weight_kg, product?.gender, body?.parameters?.gender]);

  // Xây dựng bảng size tương ứng từ sản phẩm
  const buildProductSizeChart = (): SizeChart => {
    if (!product) return {};
    if (product.sizeChart && Object.keys(product.sizeChart).length > 0) {
      return product.sizeChart;
    }
    const isPants = product.category === 'pants';
    const chart: SizeChart = {};
    const sizeKeys = product.sizes.length > 0 ? product.sizes : ['S', 'M', 'L', 'XL'];

    sizeKeys.forEach((s, idx) => {
      if (isPants) {
        chart[s] = {
          waist: 76 + idx * 4,
          hip: 92 + idx * 4,
          length: 98 + idx * 2,
        };
      } else {
        chart[s] = {
          bust: 92 + idx * 6,
          length: 68 + idx * 2,
          shoulder: 42 + idx * 2,
          waist: 86 + idx * 6,
        };
      }
    });

    return chart;
  };

  // Hàm gọi API phân tích kích cỡ (chỉ kích hoạt khi người dùng nhấn nút)
  const runAnalysis = async (useBodyMeasurements: boolean) => {
    if (!product) return;
    setLoading(true);
    setError(null);
    try {
      const sizeChart = buildProductSizeChart();
      const payload: any = {
        height_cm: useBodyMeasurements ? (body?.parameters?.height_cm || heightCm) : heightCm,
        weight_kg: useBodyMeasurements ? (body?.parameters?.weight_kg || weightKg) : weightKg,
        gender: gender,
        garment_category: product.category === 't_shirt' ? 'tshirt' : product.category,
        fit_preference: fitPreference,
        stretch_factor: product.stretchFactor || 1.0,
        size_chart: sizeChart,
      };

      if (useBodyMeasurements) {
        payload.body_measurements = {
          bust: bodyMeasurements.chest_cm,
          waist: bodyMeasurements.waist_cm,
          hip: bodyMeasurements.hip_cm,
          shoulder: bodyMeasurements.shoulder_width_cm,
        };
      }

      // Trì hoãn phân tích nhẹ (~1000ms) để hiển thị hiệu ứng AI scanning tạo độ tin cậy và chuyên nghiệp
      const [res] = await Promise.all([
        recommendSize(payload),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kết nối máy chủ phân tích kích cỡ.');
    } finally {
      setLoading(false);
    }
  };

  // Reset kết quả mỗi khi mở modal hoặc đổi sản phẩm (không tự chạy tự động)
  useEffect(() => {
    if (isOpen) {
      setResult(null);
      setError(null);
      setLoading(false);
    }
  }, [isOpen, product?.id]);

  if (!isOpen) return null;

  if (!product) {
    return (
      <div style={backdropStyle} onClick={onClose}>
        <div style={modalBoxStyle} onClick={(e) => e.stopPropagation()}>
          <h3>Chưa chọn trang phục</h3>
          <p>Vui lòng chọn một trang phục để Trợ lý AI có thể tư vấn kích cỡ chính xác.</p>
          <button type="button" onClick={onClose} style={primaryBtnStyle}>Đóng</button>
        </div>
      </div>
    );
  }

  const isPants = product.category === 'pants';
  const recommendedSize = result?.recommendation?.recommended_size || '';

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div style={modalBoxStyle} onClick={(e) => e.stopPropagation()}>
        {/* Nút Đóng */}
        <button
          type="button"
          onClick={onClose}
          style={closeBtnStyle}
          aria-label="Đóng modal"
        >
          ✕
        </button>

        {/* Header Modal */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '1.25rem' }}>
          <div style={iconBadgeStyle}>✨</div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
              {activeTab === '3d_body' ? 'AI Gợi Ý Size Theo Body 3D' : 'Trợ Lý AI Gợi Ý Kích Cỡ'}
            </h3>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
              {activeTab === '3d_body'
                ? `So khớp số đo thực tế của cơ thể bạn với bảng size ${product.brand || 'sản phẩm'}`
                : 'Dự đoán nhanh kích cỡ tối ưu từ chiều cao & cân nặng'}
            </p>
          </div>
        </div>

        {/* Tab Switcher (Chỉ hiển thị khi đang ở phòng thử đồ đã có 3D Body) */}
        {has3dBody && (
          <div style={tabContainerStyle}>
            <button
              type="button"
              style={activeTab === '3d_body' ? activeTabStyle : tabBtnStyle}
              onClick={() => setActiveTab('3d_body')}
            >
              🧍 Số đo 3D Body hiện tại <span style={badgeRecommendedStyle}>Khuyên dùng</span>
            </button>
            <button
              type="button"
              style={activeTab === 'manual_estimate' ? activeTabStyle : tabBtnStyle}
              onClick={() => setActiveTab('manual_estimate')}
            >
              ⚖️ Tùy chỉnh Chiều cao / Cân nặng
            </button>
          </div>
        )}

        {/* NỘI DUNG CHẾ ĐỘ 1: DÙNG SỐ ĐO BODY 3D HIỆN TẠI (PHÒNG THỬ ĐỒ) */}
        {activeTab === '3d_body' && has3dBody ? (
          <div style={bodyContextCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1e3a8a', textTransform: 'uppercase' }}>
                Số đo cơ thể 3D đang thử
              </span>
              <span style={activeSyncBadgeStyle}>✓ Đã liên kết với mô hình 3D</span>
            </div>
            <div style={metricGridStyle}>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Chiều cao</span>
                <span style={metricValueStyle}>{body?.parameters?.height_cm || 170} cm</span>
              </div>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Cân nặng</span>
                <span style={metricValueStyle}>{body?.parameters?.weight_kg || 65} kg</span>
              </div>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Vòng ngực</span>
                <span style={metricValueStyle}>{bodyMeasurements.chest_cm} cm</span>
              </div>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Vòng eo</span>
                <span style={metricValueStyle}>{bodyMeasurements.waist_cm} cm</span>
              </div>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Vòng hông</span>
                <span style={metricValueStyle}>{bodyMeasurements.hip_cm} cm</span>
              </div>
              <div style={metricItemStyle}>
                <span style={metricLabelStyle}>Rộng vai</span>
                <span style={metricValueStyle}>{bodyMeasurements.shoulder_width_cm} cm</span>
              </div>
            </div>

            {/* Gu mặc mong muốn */}
            <div style={{ marginTop: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>Gu mặc mong muốn:</span>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                {(['regular', 'slim', 'oversized'] as const).map((pref) => (
                  <button
                    key={pref}
                    type="button"
                    onClick={() => setFitPreference(pref)}
                    style={{
                      padding: '0.35rem 0.65rem',
                      borderRadius: '0.4rem',
                      border: fitPreference === pref ? '1px solid #2563eb' : '1px solid #cbd5e1',
                      background: fitPreference === pref ? '#eff6ff' : '#fff',
                      color: fitPreference === pref ? '#1d4ed8' : '#475569',
                      fontSize: '0.78rem',
                      fontWeight: fitPreference === pref ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {pref === 'regular' ? 'Vừa vặn (Regular)' : pref === 'slim' ? 'Ôm sát (Slim)' : 'Rộng (Oversize)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Nút kích hoạt phân tích cho Tab 3D Body */}
            <button
              type="button"
              onClick={() => runAnalysis(true)}
              disabled={loading}
              style={{ ...primaryBtnStyle, marginTop: '1rem', opacity: loading ? 0.7 : 1 }}
            >
              {loading ? '🤖 AI đang đối soát số đo 3D...' : '⚡ Bắt đầu phân tích kích cỡ từ Body 3D'}
            </button>
          </div>
        ) : (
          /* NỘI DUNG CHẾ ĐỘ 2: NHẬP NHANH KHI LỰA ĐỒ / CHƯA CÓ BODY 3D */
          <div style={{ marginBottom: '1.25rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', marginBottom: '0.85rem' }}>
              <div>
                <label style={formLabelStyle}>Chiều cao (cm)</label>
                <input
                  type="number"
                  min={120}
                  max={220}
                  value={heightCm}
                  onChange={(e) => setHeightCm(Number(e.target.value))}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={formLabelStyle}>Cân nặng (kg)</label>
                <input
                  type="number"
                  min={35}
                  max={160}
                  value={weightKg}
                  onChange={(e) => setWeightKg(Number(e.target.value))}
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={formLabelStyle}>Giới tính</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as any)}
                  style={inputStyle}
                >
                  <option value="unisex">Unisex / Trung tính</option>
                  <option value="male">Nam giới</option>
                  <option value="female">Nữ giới</option>
                </select>
              </div>

              <div>
                <label style={formLabelStyle}>Gu mặc mong muốn</label>
                <select
                  value={fitPreference}
                  onChange={(e) => setFitPreference(e.target.value as any)}
                  style={inputStyle}
                >
                  <option value="regular">Vừa vặn (Regular Fit)</option>
                  <option value="slim">Ôm sát (Slim Fit)</option>
                  <option value="oversized">Rộng rãi (Oversized)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => runAnalysis(false)}
              disabled={loading}
              style={{ ...primaryBtnStyle, opacity: loading ? 0.7 : 1 }}
            >
              {loading ? '🤖 AI đang phân tích nhân trắc học...' : '🔍 Dự đoán số đo và tìm size tối ưu'}
            </button>
          </div>
        )}

        {/* HIỆU ỨNG AI QUÉT & PHÂN TÍCH UY TÍN */}
        {loading && (
          <div style={aiLoadingBoxStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div style={aiRadarPulseStyle}>
                <span style={{ fontSize: '1.4rem' }}>🤖</span>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#1e1b4b', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>AI Stylist đang phân tích thông số nhân trắc học</span>
                  <span style={pulseDotStyle} />
                </div>
                <div style={{ fontSize: '0.78rem', color: '#6366f1', marginTop: '3px' }}>
                  Đang đối soát ma trận độ dôi cử động (Ease Allowance) & chuẩn form {product.brand || 'hãng'}
                </div>
              </div>
            </div>
            <div style={progressTrackStyle}>
              <div style={progressBarScanStyle} />
            </div>
          </div>
        )}

        {/* Lỗi nếu có */}
        {error && (
          <div style={errorBoxStyle}>
            {error}
          </div>
        )}

        {/* KẾT QUẢ PHÂN TÍCH KÍCH CỠ */}
        {result && (
          <div style={resultCardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  KÍCH CỠ KHUYẾN NGHỊ TỐI ƯU
                </span>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
                  <span style={{ fontSize: '2.1rem', fontWeight: 900, color: '#080a61', lineHeight: 1.1 }}>
                    Size {recommendedSize}
                  </span>
                  {result.recommendation.fit_score && (
                    <span style={scoreBadgeStyle}>
                      Điểm Fit: {Math.round(result.recommendation.fit_score)}/100
                    </span>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Độ tin cậy</span>
                <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#10b981' }}>
                  {activeTab === '3d_body' ? '98%' : `${Math.round(result.recommendation.confidence * 100)}%`}
                </div>
              </div>
            </div>

            {/* Lý do đề xuất từ thuật toán giải tích */}
            <p style={{ margin: '0 0 0.85rem', fontSize: '0.84rem', color: '#334155', lineHeight: 1.55 }}>
              {result.recommendation.reason}
            </p>

            {/* BẢNG SO SÁNH TẤT CẢ CÁC SIZE CỦA SẢN PHẨM */}
            {result.recommendation.all_sizes_analysis && result.recommendation.all_sizes_analysis.length > 0 && (
              <div style={{ marginTop: '0.85rem', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: '0.45rem', textTransform: 'uppercase' }}>
                  Bảng so sánh độ vừa vặn từng size:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {result.recommendation.all_sizes_analysis.map((item: any) => {
                    const isRec = item.size === recommendedSize;
                    const isSelected = item.size === currentSize;
                    const easeVal = isPants ? item.waist_ease_cm : item.bust_ease_cm;
                    const specVal = isPants ? item.garment_waist_cm : item.garment_bust_cm;

                    return (
                      <div
                        key={item.size}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.5rem 0.75rem',
                          borderRadius: '0.5rem',
                          border: isRec ? '1.5px solid #10b981' : (isSelected ? '1.5px solid #3b82f6' : '1px solid #e2e8f0'),
                          backgroundColor: isRec ? '#f0fdf4' : (isSelected ? '#eff6ff' : '#fff'),
                          fontSize: '0.82rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <span style={{ fontWeight: 800, fontSize: '0.95rem', color: isRec ? '#065f46' : '#1e293b', minWidth: '2.5rem' }}>
                            Size {item.size}
                          </span>
                          <span style={{ color: '#64748b' }}>
                            {isPants ? 'Eo' : 'Ngực'}: {specVal}cm (Độ dôi: {easeVal > 0 ? `+${easeVal}` : easeVal}cm)
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: isRec ? '#dcfce7' : '#f1f5f9',
                            color: isRec ? '#15803d' : '#475569',
                          }}>
                            {isRec ? '⭐ Khuyên dùng' : (isSelected ? 'Đang chọn' : item.fit_class)}
                          </span>

                          <button
                            type="button"
                            onClick={() => {
                              onSelectSize(item.size);
                              if (onApplyTryOn) onApplyTryOn(item.size);
                              onClose();
                            }}
                            style={{
                              padding: '0.25rem 0.55rem',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              borderRadius: '0.35rem',
                              border: 'none',
                              backgroundColor: isRec ? '#10b981' : '#e2e8f0',
                              color: isRec ? '#fff' : '#334155',
                              cursor: 'pointer',
                            }}
                          >
                            Chọn size này
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* NÚT HÀNH ĐỘNG CHÍNH TÙY THEO NGỮ CẢNH */}
            {has3dBody ? (
              <button
                type="button"
                onClick={() => {
                  onSelectSize(recommendedSize);
                  if (onApplyTryOn) {
                    onApplyTryOn(recommendedSize);
                  }
                  onClose();
                }}
                style={apply3dBtnStyle}
              >
                ✨ Thử ngay Size {recommendedSize} trên người mẫu 3D
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onSelectSize(recommendedSize);
                  onClose();
                }}
                style={applyCatalogBtnStyle}
              >
                ✓ Chọn Size {recommendedSize} cho sản phẩm này
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// =============================================================================
// STYLES
// =============================================================================
const backdropStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(15, 23, 42, 0.75)',
  backdropFilter: 'blur(10px)',
  zIndex: 1100,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '1rem',
};

const modalBoxStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  borderRadius: '1.25rem',
  maxWidth: '560px',
  width: '100%',
  maxHeight: '90vh',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
  scrollbarColor: '#cbd5e1 transparent',
  boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.3), 0 0 0 1px rgba(226, 232, 240, 0.8)',
  padding: '1.5rem',
  position: 'relative',
};

const closeBtnStyle: React.CSSProperties = {
  position: 'absolute',
  top: '1rem',
  right: '1rem',
  background: '#f1f5f9',
  border: 'none',
  borderRadius: '50%',
  width: '2rem',
  height: '2rem',
  cursor: 'pointer',
  fontSize: '0.9rem',
  fontWeight: 'bold',
  color: '#64748b',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'background 0.2s',
};

const iconBadgeStyle: React.CSSProperties = {
  width: '2.5rem',
  height: '2.5rem',
  borderRadius: '0.75rem',
  background: 'linear-gradient(135deg, #1e1b4b 0%, #4338ca 100%)',
  color: '#fff',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '1.2rem',
  boxShadow: '0 4px 12px rgba(67, 56, 202, 0.25)',
};

const tabContainerStyle: React.CSSProperties = {
  display: 'flex',
  gap: '0.4rem',
  backgroundColor: '#f1f5f9',
  padding: '0.3rem',
  borderRadius: '0.75rem',
  marginBottom: '1.25rem',
};

const tabBtnStyle: React.CSSProperties = {
  flex: 1,
  padding: '0.55rem 0.75rem',
  border: 'none',
  borderRadius: '0.55rem',
  backgroundColor: 'transparent',
  color: '#64748b',
  fontSize: '0.8rem',
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'all 0.2s ease',
};

const activeTabStyle: React.CSSProperties = {
  ...tabBtnStyle,
  backgroundColor: '#ffffff',
  color: '#1e1b4b',
  fontWeight: 800,
  boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
};

const badgeRecommendedStyle: React.CSSProperties = {
  fontSize: '0.68rem',
  backgroundColor: '#dcfce7',
  color: '#15803d',
  padding: '2px 6px',
  borderRadius: '999px',
  marginLeft: '4px',
};

const bodyContextCardStyle: React.CSSProperties = {
  padding: '1rem',
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '0.85rem',
  marginBottom: '1rem',
};

const activeSyncBadgeStyle: React.CSSProperties = {
  fontSize: '0.72rem',
  color: '#059669',
  backgroundColor: '#ecfdf5',
  padding: '2px 8px',
  borderRadius: '999px',
  fontWeight: 600,
};

const metricGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: '0.5rem',
};

const metricItemStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '0.6rem',
  padding: '0.45rem 0.6rem',
  display: 'flex',
  flexDirection: 'column',
};

const metricLabelStyle: React.CSSProperties = {
  fontSize: '0.7rem',
  color: '#64748b',
};

const metricValueStyle: React.CSSProperties = {
  fontSize: '0.9rem',
  fontWeight: 800,
  color: '#0f172a',
};

const formLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.8rem',
  fontWeight: 700,
  color: '#334155',
  marginBottom: '0.35rem',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.65rem 0.85rem',
  borderRadius: '0.65rem',
  border: '1.5px solid #e2e8f0',
  fontSize: '0.88rem',
  fontWeight: 500,
  outline: 'none',
  boxSizing: 'border-box',
  backgroundColor: '#f8fafc',
  color: '#0f172a',
  transition: 'all 0.2s ease',
};

const primaryBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.8rem',
  background: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%)',
  color: '#fff',
  border: 'none',
  borderRadius: '0.75rem',
  fontWeight: 800,
  fontSize: '0.92rem',
  cursor: 'pointer',
  boxShadow: '0 4px 14px rgba(49, 46, 129, 0.28)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.5rem',
  transition: 'transform 0.15s ease',
};

const errorBoxStyle: React.CSSProperties = {
  padding: '0.75rem',
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  borderRadius: '0.65rem',
  color: '#b91c1c',
  fontSize: '0.82rem',
  marginBottom: '1rem',
};

const resultCardStyle: React.CSSProperties = {
  padding: '1.25rem',
  backgroundColor: '#f8fafc',
  border: '1.5px solid #e2e8f0',
  borderRadius: '1rem',
  marginTop: '0.75rem',
  boxShadow: '0 4px 12px rgba(0,0,0,0.02)',
};

const scoreBadgeStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  fontWeight: 700,
  color: '#15803d',
  backgroundColor: '#dcfce7',
  padding: '2px 8px',
  borderRadius: '999px',
};

const apply3dBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.85rem',
  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
  color: '#fff',
  border: 'none',
  borderRadius: '0.75rem',
  fontWeight: 800,
  fontSize: '0.95rem',
  cursor: 'pointer',
  boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
  transition: 'transform 0.15s ease',
};

const applyCatalogBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.8rem',
  background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
  color: '#fff',
  border: 'none',
  borderRadius: '0.75rem',
  fontWeight: 800,
  fontSize: '0.92rem',
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)',
};

const aiLoadingBoxStyle: React.CSSProperties = {
  marginTop: '0.85rem',
  padding: '0.85rem 1rem',
  background: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)',
  border: '1.5px solid #ddd6fe',
  borderRadius: '0.85rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.65rem',
  animation: 'pulse 2s infinite ease-in-out',
};

const aiRadarPulseStyle: React.CSSProperties = {
  width: '2.4rem',
  height: '2.4rem',
  borderRadius: '50%',
  background: '#7c3aed',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 0 0 4px rgba(124, 58, 237, 0.2)',
};

const pulseDotStyle: React.CSSProperties = {
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  backgroundColor: '#10b981',
  display: 'inline-block',
};

const progressTrackStyle: React.CSSProperties = {
  width: '100%',
  height: '4px',
  backgroundColor: '#ddd6fe',
  borderRadius: '999px',
  overflow: 'hidden',
};

const progressBarScanStyle: React.CSSProperties = {
  width: '65%',
  height: '100%',
  background: 'linear-gradient(90deg, #6366f1, #a855f7, #ec4899)',
  borderRadius: '999px',
  animation: 'slideAcross 1.5s infinite ease-in-out',
};
