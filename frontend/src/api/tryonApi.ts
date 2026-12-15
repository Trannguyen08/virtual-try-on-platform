import { privateFetch } from './privateClient';
import { ApiResponse } from './types';
import { API_BASE_URL } from './config';

export interface BodyMeasurement {
  height_cm: number;
  chest_cm: number;
  waist_cm: number;
  hip_cm: number;
  shoulder_width_cm: number;
}

export interface BodyAsset {
  source: string;
  method: string;
  format: string;
  url: string;
  notes: string[];
}

export interface BodyData {
  body_id: string;
  source: string;
  method: string;
  notes: string[];
  measurements: BodyMeasurement;
  confidence: number | null;
  mesh: BodyAsset | null;
}

export interface FitResult {
  source: string;
  method: string;
  notes: string[];
  body_id: string;
  garment_id: string;
  size: string;
  recommendation: {
    source: string;
    method: string;
    size: string;
    confidence: number | null;
    notes: string[];
  };
  overall: {
    source: string;
    method: string;
    score: number | null;
    label: 'tight' | 'good' | 'loose' | 'unknown';
    confidence: number | null;
  };
  regions: {
    region: 'chest' | 'waist' | 'hip' | 'shoulder';
    score: number | null;
    label: 'tight' | 'good' | 'loose' | 'unknown';
    confidence: number | null;
  }[];
  assets: {
    body_mesh: BodyAsset | null;
    garment_mesh: BodyAsset | null;
    tryon_mesh: BodyAsset | null;
  };
}

export interface JobData {
  job_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  result: FitResult | null;
  error: { code: string; message: string } | null;
}

const API_BASE = API_BASE_URL;

class BackendResponseError extends Error {}

async function checkResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const payload = await response.json().catch(() => null);
  throw new BackendResponseError(payload?.error?.message || `Yêu cầu thất bại (${response.status})`);
}

export const tryonApi = {
  async analyze(imageFile: File | Blob, heightCm: number): Promise<BodyData> {
    const formData = new FormData();
    formData.append('image', imageFile, 'photo.jpg');
    formData.append('height_cm', heightCm.toString());
    const response = await fetch(`${API_BASE}/api/tryon/analyze`, {
      method: 'POST',
      body: formData,
    });
    const result: ApiResponse<BodyData> = await response.json();
    if (!response.ok || !result.data) {
      throw new Error(result.error?.message || 'Chưa tạo được body từ luồng thử đồ legacy.');
    }
    return result.data;
  },

  async fitAndPoll(
    bodyId: string,
    garmentId: string,
    size: string,
    onProgress?: (msg: string) => void
  ): Promise<FitResult> {
    const response = await fetch(`${API_BASE}/api/tryon/fit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body_id: bodyId, garment_id: garmentId, size }),
    });
    const started: ApiResponse<JobData> = await response.json();
    if (!response.ok || !started.data?.job_id) {
      throw new Error(started.error?.message || 'Chưa tạo được tác vụ fit legacy.');
    }
    onProgress?.('Đang chờ kết quả thử đồ...');
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 800));
      const poll = await fetch(`${API_BASE}/api/jobs/${started.data.job_id}`);
      const result: ApiResponse<JobData> = await poll.json();
      if (!poll.ok || !result.data) {
        throw new Error(result.error?.message || 'Không đọc được tác vụ fit.');
      }
      if (result.data.status === 'failed') {
        throw new Error(result.data.error?.message || 'Tác vụ fit thất bại.');
      }
      if (result.data.status === 'completed' && result.data.result) return result.data.result;
    }
    throw new Error('Tác vụ fit chưa hoàn thành trong thời gian chờ.');
  },
};
