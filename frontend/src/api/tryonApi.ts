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

    const res = await privateFetch(`${API_BASE}/api/tryon/analyze`, {
      method: 'POST',
      body: formData,
    });
    await checkResponse(res);
    const json: ApiResponse<BodyData> = await res.json();
    if (!json.data) {
      throw new BackendResponseError(json.error?.message || 'Chưa tạo được body từ luồng thử đồ legacy.');
    }
    return json.data;
  },

  async fitAndPoll(
    bodyId: string,
    garmentId: string,
    size: string,
    onProgress?: (msg: string) => void
  ): Promise<FitResult> {
    const fitRes = await privateFetch(`${API_BASE}/api/tryon/fit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body_id: bodyId, garment_id: garmentId, size }),
    });
    await checkResponse(fitRes);
    const fitJson: ApiResponse<JobData> = await fitRes.json();
    const jobId = fitJson.data?.job_id;
    if (!jobId) {
      throw new BackendResponseError(fitJson.error?.message || 'Chưa tạo được tác vụ fit legacy.');
    }

    onProgress?.('Đang kết nối mô hình xử lý 3D...');
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 800));
      const jobRes = await privateFetch(`${API_BASE}/api/jobs/${jobId}`);
      await checkResponse(jobRes);
      const jobJson: ApiResponse<JobData> = await jobRes.json();
      if (!jobJson.data) {
        throw new BackendResponseError(jobJson.error?.message || 'Không đọc được tác vụ fit.');
      }
      if (jobJson.data.status === 'completed' && jobJson.data.result) {
        return jobJson.data.result;
      }
      if (jobJson.data.status === 'running') {
        onProgress?.('Đang xử lý kết quả thử đồ...');
      }
      if (jobJson.data.status === 'failed') {
        throw new BackendResponseError(jobJson.data.error?.message || 'Xử lý thử đồ thất bại');
      }
    }
    throw new BackendResponseError('Hết thời gian chờ kết quả thử đồ');
  },
};
