import { API_BASE_URL } from './config';
import { FitZoneData } from '../components/tryon/OutfitViewer';

export interface FitMeasurement {
  value: number;
  unit: 'cm';
  kind: 'circumference' | 'linear_length';
  position: string;
  method: string;
  provenance: 'user_entered' | 'body_builder_target' | 'body_builder_estimated';
}

export type FitMeasurements = Record<string, FitMeasurement>;
export type DemoFabricGroup = 'knit' | 'woven' | 'denim' | 'stretch' | 'sport' | 'jacket';

export interface ProductFit {
  assessment_id?: string;
  geometry_unavailable?: string;
  geometry?: {
    fit_score: number;
    heatmap: { distances: number[]; primitives: { node: string; offset: number; vertex_count: number }[] };
  };
  status?: string;
  missing_data?: string[];
  fit_score: number | null;
  fit_class: string | null;
  regions?: Record<string, { score: number; label: string; ease_cm?: number }>;
  recommendation?: { status?: string; recommended_size: string | null; alternative_sizes: string[];
    ranked_sizes?: string[]; closest_available_size?: string | null; closest_size_reasons?: string[];
    score_by_size?: Record<string, number | null>; reasons?: Record<string, string[]>;
    fit_class_by_size?: Record<string, string | null>;
    region_evaluations?: Record<string, Record<string, { score: number; label: string }>>;
    recommendation_reason?: string };
  ml?: { status: 'applied' | 'fallback' | 'insufficient_data'; version?: string };
  fabric_source?: string | null;
  data_quality?: { measurement_coverage: number; source_verification: string; calibration_status: string;
    body_measurement_provenance?: Record<string, string> };
  material_adjustment?: string;
  fit_preference?: string;
  chart?: { source: string; size: string; version?: string; verified?: boolean | null; url?: string };
  source: string;
  method: string;
  body_measurements: Record<string, number>;
  garment_specs: Record<string, number>;
  garment_measurement_sources?: Record<string, string>;
  region_evaluations: Record<string, string>;
  diagnostics: Record<string, number>;
  notes: string[];
}

export async function evaluateProductFit(bodyId: string, productId: string, size: string, signal: AbortSignal,
    bodyMeasurements: FitMeasurements, preference: string): Promise<ProductFit> {
  const response = await fetch(API_BASE_URL + '/api/fit/v2/evaluate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body_id: bodyId, product_id: productId, size,
      body_measurements: bodyMeasurements, use_body_model: true, fit_preference: preference }), signal,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || 'Chưa đủ dữ liệu đánh giá');
  return payload.data;
}

export function productFitZones(fit?: ProductFit): FitZoneData[] {
  if (!fit) return [];
  const locations: Record<string, [string, number]> = {
    chest: ['Vòng ngực', 0.745], shoulder: ['Vai', 0.815],
    waist: ['Vòng eo', 0.625], hip: ['Vòng hông', 0.52],
    bicep: ['Bắp tay', 0.74], sleeve_length: ['Dài tay', 0.70],
    garment_length: ['Dài thân áo', 0.59], hem: ['Lai', 0.57],
    thigh: ['Đùi', 0.45], knee: ['Đầu gối', 0.31],
    inseam: ['Dài trong', 0.28], outseam: ['Dài ngoài', 0.20],
  };
  const regions = fit.regions ? Object.entries(fit.regions).map(([key, region]) => ({
    id: key === 'bust' ? 'chest' : key, label: region.label, score: region.score, ease: region.ease_cm,
  })) : Object.entries(fit.region_evaluations).map(([id, label]) => ({ id, label, score: undefined, ease: undefined }));
  return regions.flatMap(({ id, label, score, ease }) => {
    const key = id === 'chest' ? 'bust' : id;
    if (!locations[id] || fit.garment_specs[key] == null || fit.body_measurements[key] == null) return [];
    const status = label === 'Too Tight' || label === 'Too Short' ? 'tight'
      : label === 'Too Loose' || label === 'Too Long' ? 'loose' : 'good';
    return [{
      id, name: locations[id][0], yRatio: locations[id][1], rx: 0.15, rz: 0.12,
      bodyCm: fit.body_measurements[key], garmentCm: fit.garment_specs[key],
      easeCm: ease ?? fit.diagnostics[id + '_ease_cm'], status, score,
      statusLabel: label === 'Too Short' ? 'Ngắn' : label === 'Too Long' ? 'Dài'
        : status === 'tight' ? 'Chật' : status === 'loose' ? 'Rộng' : 'Vừa',
    } satisfies FitZoneData];
  });
}

export async function evaluateImageGeometry(bodyId: string, assetUrl: string, signal: AbortSignal): Promise<ProductFit> {
  const assetName = new URL(assetUrl, API_BASE_URL).pathname.split('/').pop();
  const response = await fetch(API_BASE_URL + '/api/fit/geometry', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body_id: bodyId, asset_name: assetName }), signal,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || 'Chưa đánh giá được mesh');
  return payload.data;
}

export async function evaluateExternalFit(bodyId: string, category: string, size: string,
    signal: AbortSignal, bodyMeasurements: FitMeasurements, preference: string,
    sizeChart?: Record<string, FitMeasurements>, chartProductId?: string,
    fabricGroup?: DemoFabricGroup): Promise<ProductFit> {
  const response = await fetch(API_BASE_URL + '/api/fit/v2/external', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body_id: bodyId, category, size, size_chart: sizeChart,
      body_measurements: bodyMeasurements, use_body_model: true, fit_preference: preference,
      allow_demo_chart: !sizeChart && !chartProductId, chart_product_id: chartProductId,
      demo_fabric_group: fabricGroup }), signal,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || 'Chưa đủ dữ liệu đánh giá');
  return payload.data;
}

export interface FitComparison {
  product_id: string;
  name: string;
  brand: string;
  recommendation: NonNullable<ProductFit['recommendation']>;
}

export async function compareProductFits(bodyId: string, category: string, preference: string): Promise<FitComparison[]> {
  const response = await fetch(API_BASE_URL + '/api/fit/v2/compare', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body_id: bodyId, category, fit_preference: preference }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || 'Không thể so sánh size');
  return payload.data;
}
