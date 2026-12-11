import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money, parseMoney } from './money';

export interface Variant { id: string; size: string; color: string; sku: string; price: Money; available: boolean; stock_quantity: number }
export interface PaymentAttempt { id: string; order_id: string; provider: string | null; payment_method: string; status: string; amount: Money; currency: string; transaction_reference: string | null; created_at: string }
export interface PaymentEvent { id: string; old_status: string; new_status: string; reason: string; created_at: string }
export interface Refund { id: string; amount: Money; currency: string; status: string; reason: string; created_at: string }

async function get<T>(path: string): Promise<T> {
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`);
  const envelope = await response.json();
  if (!response.ok || envelope.error || envelope.data == null) throw new Error(envelope.error?.message || 'Không thể tải dữ liệu');
  return envelope.data as T;
}
export async function getVariants(productId: string): Promise<Variant[]> {
  const rows = await get<Variant[]>(`/products/${encodeURIComponent(productId)}/variants`);
  rows.forEach(row => parseMoney(row.price));
  return rows;
}
export const paymentsApi = {
  forOrder: async (orderId: string) => {
    const rows = await get<PaymentAttempt[]>(`/orders/${encodeURIComponent(orderId)}/payments`);
    rows.forEach(row => parseMoney(row.amount));
    return rows;
  },
  events: (id: string) => get<PaymentEvent[]>(`/admin/payments/${encodeURIComponent(id)}/events`),
  refunds: async (id: string) => {
    const rows = await get<Refund[]>(`/admin/payments/${encodeURIComponent(id)}/refunds`);
    rows.forEach(row => parseMoney(row.amount));
    return rows;
  },
};
