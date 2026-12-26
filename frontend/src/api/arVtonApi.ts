import { privateFetch } from './privateClient';
import { API_BASE_URL } from './config';
import { ApiResponse } from './types';

export interface ArVtonStatus {
  ready: boolean;
  pipeline_loaded: boolean;
  gpu_available: boolean;
  gpu_name: string | null;
  vram_gb: number;
  cuda_version: string | null;
  torch_installed: boolean;
  diffusers_installed: boolean;
  accelerate_installed: boolean;
  catvton_repo_present: boolean;
  catvton_repo_dir: string;
  setup_script: string;
  license?: string;
}

export interface ArVtonResult {
  image_data_url: string;
  elapsed_sec: number;
  resolution: [number, number];
  inference_resolution: [number, number];
  steps: number;
  device: string;
}

export const arVtonApi = {
  async getStatus(signal?: AbortSignal): Promise<ArVtonStatus> {
    const res = await privateFetch(`${API_BASE_URL}/api/ar-vton/status`, { signal });
    const payload: ApiResponse<ArVtonStatus> = await res.json();
    if (!res.ok || !payload.data) {
      throw new Error(payload.error?.message || `Không kiểm tra được trạng thái AI (${res.status})`);
    }
    return payload.data;
  },

  async runTryOn(params: {
    personBlob: Blob;
    garmentId?: string;
    garmentBlob?: Blob;
    maskBlob?: Blob | null;
    numSteps?: number;
    seed?: number;
    signal?: AbortSignal;
  }): Promise<ArVtonResult> {
    const form = new FormData();
    form.append('person_image', params.personBlob, 'webcam_person.png');
    if (params.garmentId) {
      form.append('garment_id', params.garmentId);
    }
    if (params.garmentBlob) {
      form.append('garment_image', params.garmentBlob, 'garment.png');
    }
    if (params.maskBlob) {
      form.append('cloth_mask', params.maskBlob, 'cloth_mask.png');
    }
    form.append('num_steps', String(params.numSteps ?? 18));
    form.append('seed', String(params.seed ?? 42));

    const res = await privateFetch(`${API_BASE_URL}/api/ar-vton/tryon`, {
      method: 'POST',
      body: form,
      signal: params.signal,
    });
    const payload: ApiResponse<ArVtonResult> = await res.json();
    if (!res.ok || !payload.data) {
      const err: any = new Error(payload.error?.message || `Chạy AI Try-On thất bại (${res.status})`);
      err.code = payload.error?.code;
      err.details = payload.error?.details;
      throw err;
    }
    return payload.data;
  },
};
