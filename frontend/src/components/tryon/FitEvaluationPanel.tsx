import React, { useEffect, useMemo, useState } from 'react';
import { BodyBuilderJob } from '../../api/bodyBuilderApi';
import { aiApi, FitEvaluationResult } from '../../api/aiApi';
import '../../styles/fitEvaluation.css';

interface ActiveGarmentItem {
  slot: string;
  name: string;
  category: string;
  size: string;
}

interface FitEvaluationPanelProps {
  body: BodyBuilderJob | null;
  garments: ActiveGarmentItem[];
  onOpenAdvisor?: () => void;
}

interface GarmentSizeSpecs {
  chest_cm?: number;
  waist_cm?: number;
  hip_cm?: number;
  shoulder_width_cm?: number;
  length_cm?: number;
  inseam_cm?: number;
}

// Bảng Size Chart may đo chuẩn đồng bộ với hệ thống Garment M2 (garment/size_chart/charts)
const SIZE_CHARTS: Record<string, Record<string, GarmentSizeSpecs>> = {
  t_shirt: {
    XS: { chest_cm: 84.0, waist_cm: 80.0, shoulder_width_cm: 40.0, length_cm: 63.0 },
    S: { chest_cm: 92.0, waist_cm: 88.0, shoulder_width_cm: 42.0, length_cm: 66.0 },
    M: { chest_cm: 100.0, waist_cm: 96.0, shoulder_width_cm: 44.0, length_cm: 69.0 },
    L: { chest_cm: 108.0, waist_cm: 104.0, shoulder_width_cm: 46.0, length_cm: 72.0 },
    XL: { chest_cm: 116.0, waist_cm: 112.0, shoulder_width_cm: 48.0, length_cm: 75.0 },
    XXL: { chest_cm: 124.0, waist_cm: 120.0, shoulder_width_cm: 50.0, length_cm: 78.0 },
  },
  shirt: {
    XS: { chest_cm: 88.0, waist_cm: 82.0, shoulder_width_cm: 41.0, length_cm: 68.0 },
    S: { chest_cm: 96.0, waist_cm: 90.0, shoulder_width_cm: 43.0, length_cm: 70.0 },
    M: { chest_cm: 104.0, waist_cm: 98.0, shoulder_width_cm: 45.0, length_cm: 72.0 },
    L: { chest_cm: 112.0, waist_cm: 106.0, shoulder_width_cm: 47.0, length_cm: 74.0 },
    XL: { chest_cm: 120.0, waist_cm: 114.0, shoulder_width_cm: 49.0, length_cm: 76.0 },
    XXL: { chest_cm: 128.0, waist_cm: 122.0, shoulder_width_cm: 51.0, length_cm: 78.0 },
  },
  pants: {
    XS: { waist_cm: 68.0, hip_cm: 86.0, inseam_cm: 71.0, length_cm: 96.0, shoulder_width_cm: 40.0, chest_cm: 86.0 },
    S: { waist_cm: 74.0, hip_cm: 92.0, inseam_cm: 72.0, length_cm: 98.0, shoulder_width_cm: 42.0, chest_cm: 92.0 },
    M: { waist_cm: 80.0, hip_cm: 98.0, inseam_cm: 73.0, length_cm: 100.0, shoulder_width_cm: 44.0, chest_cm: 100.0 },
    L: { waist_cm: 86.0, hip_cm: 104.0, inseam_cm: 74.0, length_cm: 102.0, shoulder_width_cm: 46.0, chest_cm: 108.0 },
    XL: { waist_cm: 92.0, hip_cm: 110.0, inseam_cm: 75.0, length_cm: 104.0, shoulder_width_cm: 48.0, chest_cm: 116.0 },
    XXL: { waist_cm: 98.0, hip_cm: 116.0, inseam_cm: 76.0, length_cm: 106.0, shoulder_width_cm: 50.0, chest_cm: 124.0 },
  },
  jacket: {
    S: { chest_cm: 102.0, waist_cm: 96.0, shoulder_width_cm: 45.0, length_cm: 68.0 },
    M: { chest_cm: 110.0, waist_cm: 104.0, shoulder_width_cm: 47.0, length_cm: 70.0 },
    L: { chest_cm: 118.0, waist_cm: 112.0, shoulder_width_cm: 49.0, length_cm: 72.0 },
    XL: { chest_cm: 126.0, waist_cm: 120.0, shoulder_width_cm: 51.0, length_cm: 74.0 },
  },
  dress: {
    S: { chest_cm: 88.0, waist_cm: 70.0, hip_cm: 94.0, length_cm: 95.0, shoulder_width_cm: 40.0 },
    M: { chest_cm: 94.0, waist_cm: 76.0, hip_cm: 100.0, length_cm: 98.0, shoulder_width_cm: 42.0 },
    L: { chest_cm: 100.0, waist_cm: 82.0, hip_cm: 106.0, length_cm: 101.0, shoulder_width_cm: 44.0 },
    XL: { chest_cm: 106.0, waist_cm: 88.0, hip_cm: 112.0, length_cm: 104.0, shoulder_width_cm: 46.0 },
  },
};

function normalizeCategory(rawCat: string, slot?: string): string {
  const c = (rawCat || '').toLowerCase();
  if (c.includes('pant') || c.includes('trouser') || c.includes('jean') || slot === 'bottom') return 'pants';
  if (c.includes('jacket') || c.includes('coat') || c.includes('hoodie')) return 'jacket';
  if (c.includes('dress') || slot === 'dress') return 'dress';
  if (c.includes('shirt') && !c.includes('t_shirt') && !c.includes('tshirt')) return 'shirt';
  return 't_shirt';
}

function getGarmentSpecs(category: string, size: string): GarmentSizeSpecs {
  const normCat = normalizeCategory(category);
  const chart = SIZE_CHARTS[normCat] || SIZE_CHARTS.t_shirt;
  const upperSize = (size || 'M').toUpperCase();
  if (chart[upperSize]) {
    return chart[upperSize];
  }
  // Nếu size không nằm trong chart tiêu chuẩn, dùng size M làm mốc tính nội suy
  const baseM = chart.M || { chest_cm: 100, waist_cm: 96, shoulder_width_cm: 44 };
  const sizeOffsets: Record<string, number> = { XS: -8, S: -4, M: 0, L: 4, XL: 8, XXL: 12 };
  const offset = sizeOffsets[upperSize] || 0;
  return {
    chest_cm: baseM.chest_cm ? baseM.chest_cm + offset : undefined,
    waist_cm: baseM.waist_cm ? baseM.waist_cm + offset : undefined,
    hip_cm: baseM.hip_cm ? baseM.hip_cm + offset : undefined,
    shoulder_width_cm: baseM.shoulder_width_cm ? baseM.shoulder_width_cm + offset * 0.25 : undefined,
  };
}

export const FitEvaluationPanel: React.FC<FitEvaluationPanelProps> = ({
  body,
  garments,
  onOpenAdvisor,
}) => {
  const [selectedGarmentIdx, setSelectedGarmentIdx] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [fitResult, setFitResult] = useState<FitEvaluationResult | null>(null);

  // Lấy số đo thực tế từ cơ thể 3D (hoặc số đo nhân trắc tiêu chuẩn)
  const measurements = useMemo(() => {
    return body?.parameters?.measurements_cm || {
      chest_cm: 90,
      waist_cm: 76,
      hip_cm: 95,
      shoulder_width_cm: 42,
      inseam_cm: 80,
    };
  }, [body?.parameters?.measurements_cm]);

  const currentGarment = garments[selectedGarmentIdx] || garments[0] || null;
  const normCategory = currentGarment ? normalizeCategory(currentGarment.category, currentGarment.slot) : 't_shirt';
  const isPants = normCategory === 'pants';

  // Lấy thông số may đo thực tế của size đang mặc từ bảng size chuẩn
  const garmentSpecs = useMemo(() => {
    if (!currentGarment) return null;
    return getGarmentSpecs(currentGarment.category, currentGarment.size);
  }, [currentGarment?.category, currentGarment?.size]);

  // Tìm kích cỡ tối ưu (AI Optimal Recommendation) dựa trên số đo cơ thể
  const optimalRecommendation = useMemo(() => {
    const chart = SIZE_CHARTS[normCategory] || SIZE_CHARTS.t_shirt;
    const sizes = Object.keys(chart);
    let bestSize = 'M';
    let bestScore = -1;

    for (const sz of sizes) {
      const sp = chart[sz];
      let score = 50;
      if (isPants && sp.waist_cm) {
        const ease = sp.waist_cm - measurements.waist_cm;
        score = 100 - Math.abs(ease - 4.0) * 10;
        if (ease < 0) score -= 30;
      } else if (sp.chest_cm) {
        const ease = sp.chest_cm - measurements.chest_cm;
        score = 100 - Math.abs(ease - 6.0) * 8;
        if (ease < 0) score -= 40;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSize = sz;
      }
    }

    return { size: bestSize, score: Math.round(Math.max(60, Math.min(99, bestScore))) };
  }, [normCategory, isPants, measurements.chest_cm, measurements.waist_cm]);

  useEffect(() => {
    if (!currentGarment || !garmentSpecs) return;

    let cancelled = false;
    setLoading(true);

    const bodyPayload = {
      bust: measurements.chest_cm,
      waist: measurements.waist_cm,
      hip: measurements.hip_cm,
      shoulder: measurements.shoulder_width_cm,
    };

    const garmentPayload: Record<string, number> = {};
    if (garmentSpecs.chest_cm) garmentPayload.bust = garmentSpecs.chest_cm;
    if (garmentSpecs.waist_cm) garmentPayload.waist = garmentSpecs.waist_cm;
    if (garmentSpecs.hip_cm) garmentPayload.hip = garmentSpecs.hip_cm;
    if (garmentSpecs.shoulder_width_cm) garmentPayload.shoulder = garmentSpecs.shoulder_width_cm;

    aiApi
      .evaluateFit({
        body_measurements: bodyPayload,
        garment_specs: garmentPayload,
        garment_category: normCategory,
      })
      .then((res) => {
        if (!cancelled) {
          setFitResult(res);
          setLoading(false);
        }
      })
      .catch(() => {
        // Fallback giải tích nội bộ nếu API AI tạm thời gián đoạn
        if (!cancelled) {
          let score = 85;
          let chestStatus = 'Good';
          let waistStatus = 'Good';
          let hipStatus = 'Good';
          let shoulderStatus = 'Good';

          if (isPants) {
            const wEase = (garmentSpecs.waist_cm || 80) - measurements.waist_cm;
            const hEase = (garmentSpecs.hip_cm || 98) - measurements.hip_cm;
            waistStatus = wEase < 1 ? 'Too Tight' : wEase > 8 ? 'Too Loose' : 'Good';
            hipStatus = hEase < 2 ? 'Too Tight' : hEase > 10 ? 'Too Loose' : 'Good';
            const easeDiff = Math.abs(wEase - 4.0);
            score = Math.max(50, Math.min(99, Math.round(97 - easeDiff * 6)));
            if (wEase < 0) score = Math.max(30, score - 25);
          } else {
            const bEase = (garmentSpecs.chest_cm || 100) - measurements.chest_cm;
            const wEase = (garmentSpecs.waist_cm || 96) - measurements.waist_cm;
            const sEase = (garmentSpecs.shoulder_width_cm || 44) - measurements.shoulder_width_cm;
            chestStatus = bEase < 2 ? 'Too Tight' : bEase > 14 ? 'Too Loose' : 'Good';
            waistStatus = wEase < 2 ? 'Too Tight' : wEase > 18 ? 'Too Loose' : 'Good';
            shoulderStatus = sEase < -1 ? 'Too Tight' : sEase > 4 ? 'Too Loose' : 'Good';
            const easeDiff = Math.abs(bEase - 6.0);
            score = Math.max(50, Math.min(99, Math.round(98 - easeDiff * 5)));
            if (bEase < 0) score = Math.max(30, score - 30);
          }

          const isTight = chestStatus === 'Too Tight' || waistStatus === 'Too Tight' || hipStatus === 'Too Tight';
          const isLoose = chestStatus === 'Too Loose' || waistStatus === 'Too Loose';

          setFitResult({
            status: 'success',
            fit_score: score,
            fit_class: isTight ? 'Too Tight' : isLoose ? 'Too Loose' : 'Good',
            region_evaluations: {
              chest: chestStatus,
              waist: waistStatus,
              shoulder: shoulderStatus,
              hip: hipStatus,
            },
            diagnostics: {
              bust_ease_cm: (garmentSpecs.chest_cm || 100) - measurements.chest_cm,
              waist_ease_cm: (garmentSpecs.waist_cm || 96) - measurements.waist_cm,
            },
          });
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentGarment?.size,
    currentGarment?.category,
    currentGarment?.slot,
    garmentSpecs,
    normCategory,
    isPants,
    measurements.chest_cm,
    measurements.waist_cm,
    measurements.hip_cm,
    measurements.shoulder_width_cm,
  ]);

  if (!garments.length) return null;

  const score = fitResult ? Math.round(fitResult.fit_score) : 92;
  const fitClass = fitResult?.fit_class || (score >= 80 ? 'Good' : score < 65 ? 'Too Tight' : 'Too Loose');
  const classLabel = fitClass === 'Good' ? 'Vừa vặn' : fitClass === 'Too Tight' ? 'Hơi chật' : 'Hơi rộng';
  const classKey = fitClass === 'Good' ? 'good' : fitClass === 'Too Tight' ? 'tight' : 'loose';

  // Độ dôi thực tế từng vùng để hiển thị chi tiết (đơn vị: cm)
  const chestGarment = garmentSpecs?.chest_cm ?? 100;
  const waistGarment = garmentSpecs?.waist_cm ?? 96;
  const hipGarment = garmentSpecs?.hip_cm ?? 98;
  const shoulderGarment = garmentSpecs?.shoulder_width_cm ?? 44;

  const chestEase = Math.round((chestGarment - measurements.chest_cm) * 10) / 10;
  const waistEase = Math.round((waistGarment - measurements.waist_cm) * 10) / 10;
  const hipEase = Math.round((hipGarment - measurements.hip_cm) * 10) / 10;
  const shoulderEase = Math.round((shoulderGarment - measurements.shoulder_width_cm) * 10) / 10;

  const currentSizeUpper = (currentGarment?.size || 'M').toUpperCase();
  const isOptimal = currentSizeUpper === optimalRecommendation.size;

  return (
    <div className="vfit-m4-panel">
      {/* Header */}
      <div className="vfit-m4-header">
        <div>
          <span className="vfit-m4-badge">
            <svg width="12" height="12" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
            </svg>
            Module M4 • Đánh giá độ vừa AI
          </span>
          <h3 className="vfit-m4-title">Phân tích độ vừa vặn trang phục</h3>
        </div>
        {onOpenAdvisor && (
          <button
            type="button"
            onClick={onOpenAdvisor}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: 'linear-gradient(135deg, #4f46e5, #7c3aed)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '9999px',
              padding: '0.4rem 0.85rem',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(79, 70, 229, 0.25)',
            }}
          >
            <span>✨ AI Gợi ý Size</span>
          </button>
        )}
      </div>

      {/* Selector khi mặc nhiều món (Áo và Quần) */}
      {garments.length > 1 && (
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
          {garments.map((g, idx) => (
            <button
              key={g.slot + idx}
              type="button"
              onClick={() => setSelectedGarmentIdx(idx)}
              style={{
                padding: '0.3rem 0.65rem',
                borderRadius: '8px',
                fontSize: '0.75rem',
                fontWeight: 600,
                border: selectedGarmentIdx === idx ? '2px solid #6366f1' : '1px solid #cbd5e1',
                background: selectedGarmentIdx === idx ? '#eef2ff' : '#ffffff',
                color: selectedGarmentIdx === idx ? '#4338ca' : '#475569',
                cursor: 'pointer',
              }}
            >
              {g.slot === 'top' ? '👕 ' : g.slot === 'bottom' ? '👖 ' : '👗 '}
              {g.name} (Size {g.size})
            </button>
          ))}
        </div>
      )}

      {/* Fit Score Banner */}
      <div className="vfit-m4-score-banner">
        <div>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Điểm số vừa vặn (Fit Score)
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', marginTop: '0.2rem' }}>
            <span className="vfit-m4-score-number">{loading ? '…' : score}</span>
            <span className="vfit-m4-score-max">/100</span>
          </div>
          <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.8rem', color: '#64748b' }}>
            {isPants
              ? `Đánh giá form quần dựa trên eo (${measurements.waist_cm} cm) & hông (${measurements.hip_cm} cm)`
              : `So sánh áo size ${currentGarment?.size} (ngực ${chestGarment} cm) với số đo bạn (${measurements.chest_cm} cm)`}
          </p>
        </div>

        <div style={{ textAlign: 'right' }}>
          <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'block' }}>
            Độ vừa tổng thể
          </span>
          <span className={`vfit-m4-class-badge ${classKey}`}>
            {classLabel}
          </span>
          <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', fontWeight: 600, color: '#334155' }}>
            Size đang thử: <strong>{currentGarment?.size || 'M'}</strong>
          </div>
        </div>
      </div>

      {/* 4 Tension Zones Grid */}
      <div style={{ marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          4 Phân vùng giải phẫu (Tension Zones)
        </span>
        <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
          Đơn vị: centimet (cm)
        </span>
      </div>

      <div className="vfit-m4-zones-grid">
        {/* Ngực */}
        <div className="vfit-m4-zone-card">
          <div className="vfit-m4-zone-name">Vòng ngực</div>
          <div className="vfit-m4-zone-val">{measurements.chest_cm} cm</div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
            {isPants ? 'Chuẩn form' : `Áo: ${chestGarment} cm (${chestEase >= 0 ? '+' : ''}${chestEase} cm)`}
          </div>
          <span className={`vfit-m4-zone-tag ${fitResult?.region_evaluations?.chest === 'Too Tight' ? 'tight' : fitResult?.region_evaluations?.chest === 'Too Loose' ? 'loose' : 'good'}`}>
            {fitResult?.region_evaluations?.chest === 'Too Tight' ? 'Hơi chật' : fitResult?.region_evaluations?.chest === 'Too Loose' ? 'Hơi rộng' : 'Vừa vặn'}
          </span>
        </div>

        {/* Eo */}
        <div className="vfit-m4-zone-card">
          <div className="vfit-m4-zone-name">Vòng eo</div>
          <div className="vfit-m4-zone-val">{measurements.waist_cm} cm</div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
            Đồ: {waistGarment} cm ({waistEase >= 0 ? '+' : ''}${waistEase} cm)
          </div>
          <span className={`vfit-m4-zone-tag ${fitResult?.region_evaluations?.waist === 'Too Tight' ? 'tight' : fitResult?.region_evaluations?.waist === 'Too Loose' ? 'loose' : 'good'}`}>
            {fitResult?.region_evaluations?.waist === 'Too Tight' ? 'Hơi chật' : fitResult?.region_evaluations?.waist === 'Too Loose' ? 'Hơi rộng' : 'Vừa vặn'}
          </span>
        </div>

        {/* Hông */}
        <div className="vfit-m4-zone-card">
          <div className="vfit-m4-zone-name">Vòng hông</div>
          <div className="vfit-m4-zone-val">{measurements.hip_cm} cm</div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
            Đồ: {hipGarment} cm ({hipEase >= 0 ? '+' : ''}${hipEase} cm)
          </div>
          <span className={`vfit-m4-zone-tag ${fitResult?.region_evaluations?.hip === 'Too Tight' ? 'tight' : fitResult?.region_evaluations?.hip === 'Too Loose' ? 'loose' : 'good'}`}>
            {fitResult?.region_evaluations?.hip === 'Too Tight' ? 'Hơi chật' : fitResult?.region_evaluations?.hip === 'Too Loose' ? 'Hơi rộng' : 'Vừa vặn'}
          </span>
        </div>

        {/* Vai */}
        <div className="vfit-m4-zone-card">
          <div className="vfit-m4-zone-name">Rộng vai</div>
          <div className="vfit-m4-zone-val">{measurements.shoulder_width_cm} cm</div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
            {isPants ? 'Khớp vai' : `Áo: ${shoulderGarment} cm (${shoulderEase >= 0 ? '+' : ''}${shoulderEase} cm)`}
          </div>
          <span className={`vfit-m4-zone-tag ${fitResult?.region_evaluations?.shoulder === 'Too Tight' ? 'tight' : fitResult?.region_evaluations?.shoulder === 'Too Loose' ? 'loose' : 'good'}`}>
            {fitResult?.region_evaluations?.shoulder === 'Too Tight' ? 'Hơi chật' : fitResult?.region_evaluations?.shoulder === 'Too Loose' ? 'Hơi rộng' : 'Khớp vai'}
          </span>
        </div>
      </div>

      {/* AI Recommendation Box */}
      <div className="vfit-m4-rec-box">
        <div>
          <div className="vfit-m4-rec-title">
            ✨ AI Khuyến nghị kích cỡ tối ưu
          </div>
          <p className="vfit-m4-rec-desc">
            {isOptimal ? (
              <>
                Kích cỡ <strong>Size {currentSizeUpper}</strong> đang thử là lựa chọn tối ưu nhất cho vóc dáng của bạn
                (Fit Score {score}/100, độ cử động thoải mái chuẩn may đo).
              </>
            ) : (
              <>
                Bạn đang thử Size {currentSizeUpper} ({classLabel.toLowerCase()}). AI khuyến nghị bạn nên chọn{' '}
                <strong>Size {optimalRecommendation.size}</strong> để đạt độ ôm vừa vặn và tôn dáng chuẩn nhất.
              </>
            )}
          </p>
        </div>
        <div className="vfit-m4-rec-size">
          Size {optimalRecommendation.size}
        </div>
      </div>
    </div>
  );
};

export default FitEvaluationPanel;
