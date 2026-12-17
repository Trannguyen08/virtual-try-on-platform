import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money, parseMoney } from './money';

export interface Variant { id: string; size: string; color: string; sku: string; price: Money; available: boolean; stock_quantity: number }
export interface PaymentAttempt { id: string; order_id: string; provider: string | null; payment_method: string; status: string; amount: Money; currency: string; transaction_reference: string | null; created_at: string }
export interface PaymentEvent { id: string; old_status: string; new_status: string; reason: string; created_at: string }
export interface Refund { id: string; amount: Money; currency: string; status: string; reason: string; created_at: string; payment_id?: string; updated_at?: string; requested_by?: string; refund_reference?: string }
export interface CustomerRefund { id: string; amount: Money; currency: string; status: string; created_at: string }

export interface AdminRefundItem extends Refund {
  payment_id: string;
  refund_reference: string;
  requested_by: string;
  updated_at: string;
  order_id: string;
  order_number: string;
  payment_method: string;
  payment_status: string;
  return_request_id: string | null;
  return_status: string | null;
  evidence_recorded: boolean;
  evidence_status: 'manual_recorded_unverified' | null;
  approved_by: string | null;
}

export interface AdminRefundListResponse {
  items: AdminRefundItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface RefundWorkflowEvent {
  id: string;
  actor_id: string;
  actor_email: string | null;
  old_status: string;
  new_status: string;
  note: string;
  created_at: string;
}

export interface RefundEvidenceSummary {
  id: string;
  recorded_by: string;
  recorded_by_email: string | null;
  transfer_recorded_at: string;
  recorded_at: string;
  evidence_status: 'manual_recorded_unverified';
}

export interface RefundReturnSummary {
  id: string;
  order_id: string;
  status: string;
  reason: string;
  created_at: string;
}

export interface AdminRefundEventsResponse {
  refund: AdminRefundItem;
  events: RefundWorkflowEvent[];
  evidence: RefundEvidenceSummary | null;
  return_request: RefundReturnSummary | null;
}

export interface ManualEvidenceResponse {
  refund: Refund;
  evidence_status: 'manual_recorded_unverified';
}

export interface ReconciliationQueueResponse {
  items: PaymentAttempt[];
  total: number;
  page: number;
  page_size: number;
}

export class PaymentApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

async function get<T>(path: string, key?: string): Promise<T> {
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`, key ? { headers: { 'Idempotency-Key': key } } : undefined);
  const envelope = await response.json();
  if (!response.ok || envelope.error || envelope.data == null) throw new PaymentApiError(response.status, envelope.error?.code || 'REQUEST_FAILED', envelope.error?.message || 'Không thể tải dữ liệu');
  return envelope.data as T;
}

async function post<T>(path: string, body: object, idempotencyKey?: string): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const envelope = await response.json();
  if (!response.ok || envelope.error || envelope.data == null) {
    throw new PaymentApiError(response.status, envelope.error?.code || 'REQUEST_FAILED', envelope.error?.message || 'Không thể thực hiện yêu cầu');
  }
  return envelope.data as T;
}
export async function getVariants(productId: string): Promise<Variant[]> {
  const rows = await get<Variant[]>(`/products/${encodeURIComponent(productId)}/variants`);
  rows.forEach(row => parseMoney(row.price));
  return rows;
}
export const paymentsApi = {
  transitionRefund: (id: string, status: string, note: string, key: string) =>
    post<Refund>(`/admin/refunds/${encodeURIComponent(id)}/transition`, { status, note }, key),
  adminListRefunds: async (params: {
    status?: string;
    order_number?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    page_size?: number;
  } = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.order_number) qs.set('order_number', params.order_number);
    if (params.date_from) qs.set('date_from', params.date_from);
    if (params.date_to) qs.set('date_to', params.date_to);
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const data = await get<AdminRefundListResponse>(`/admin/refunds${query}`);
    data.items.forEach(row => parseMoney(row.amount));
    return data;
  },
  refundEvents: async (refundId: string) => {
    const data = await get<AdminRefundEventsResponse>(`/admin/refunds/${encodeURIComponent(refundId)}/events`);
    parseMoney(data.refund.amount);
    return data;
  },
  recordManualEvidence: async (
    refundId: string,
    reference: string,
    transferAt: string,
    idempotencyKey: string,
  ) => {
    const data = await post<ManualEvidenceResponse>(
      `/admin/refunds/${encodeURIComponent(refundId)}/manual-evidence`,
      { reference, transfer_at: transferAt },
      idempotencyKey,
    );
    parseMoney(data.refund.amount);
    return data;
  },
  customerRefunds: async (orderId: string) => {
    const rows = await get<CustomerRefund[]>(`/orders/${encodeURIComponent(orderId)}/refunds`);
    rows.forEach(row => parseMoney(row.amount));
    return rows;
  },
  refundByKey: async (id: string, key: string) => {
    const row = await get<Refund>(`/admin/payments/${encodeURIComponent(id)}/refunds/by-idempotency-key`, key);
    parseMoney(row.amount);
    return row;
  },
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
  reconciliation: async (page = 1, pageSize = 20) => {
    const data = await get<ReconciliationQueueResponse>(
      `/admin/payments/reconciliation?page=${page}&page_size=${pageSize}`,
    );
    data.items.forEach(row => parseMoney(row.amount));
    return data;
  },
  createRefund: async (paymentId: string, amount: string, reason: string, idempotencyKey: string) => {
    const row = await post<Refund>(
      `/admin/payments/${encodeURIComponent(paymentId)}/refunds`,
      { amount, reason },
      idempotencyKey,
    );
    parseMoney(row.amount);
    return row;
  },
};
