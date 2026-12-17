import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';

interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

export interface PayOSCreateLinkResponse {
  payment_id: string;
  order_id: string;
  order_code: number;
  amount: number;
  checkout_url: string;
  qr_code?: string;
  payment_link_id?: string;
  status?: string;
}

export interface PayOSVerifyResponse {
  order_id: string;
  order_number: string;
  order_status: string;
  payment_status: string;
  payos_status: string;
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.error || payload.data === null) {
    throw new Error(payload.error?.message ?? `PayOS yêu cầu thất bại (${res.status})`);
  }
  return payload.data;
}

export const payosApi = {
  async createLink(orderId: string): Promise<PayOSCreateLinkResponse> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/payments/payos/create-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: orderId }),
    });
    return parseEnvelope<PayOSCreateLinkResponse>(res);
  },

  async verifyOrder(orderId: string): Promise<PayOSVerifyResponse> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/payments/payos/verify/${encodeURIComponent(orderId)}`, {
      method: 'POST',
    });
    return parseEnvelope<PayOSVerifyResponse>(res);
  },
};
