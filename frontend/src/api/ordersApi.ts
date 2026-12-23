import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money, parseMoney } from './money';

export type OrderStatus = 'pending' | 'confirmed' | 'packing' | 'shipping' | 'delivered' | 'cancelled' | 'returned';
export interface CheckoutPreviewRequest {
  address_id: string;
  customer_note?: string | null;
  voucher_code?: string;
  product_voucher_codes?: string[];
  selected_item_ids?: string[];
}
export interface CreateOrderRequest extends CheckoutPreviewRequest {
  cart_snapshot?: string;
  payment_method?: 'cod' | 'online';
}
export interface ShippingSnapshot {
  recipient_name: string; phone: string; province: string; district: string; ward: string; address_detail: string;
}
export interface AppliedVoucherEntry {
  voucher_id: string;
  code: string;
  kind: 'fixed' | 'percent';
  scope: 'order' | 'product';
  discount_amount: Money;
  matched_product_ids?: string[];
  new_user_only?: boolean;
}
export interface CheckoutPreviewResponse {
  items: { product_id?: string; product_name: string; product_image?: string | null; sku: string; size: string; color: string; quantity: number; unit_price: Money; subtotal: Money }[];
  shipping_address: ShippingSnapshot; subtotal: Money; shipping_fee: Money; discount_amount: Money;
  total_amount: Money; warnings: { variant_id: string; code: 'PRICE_CHANGED' | 'STOCK_CHANGED' }[]; checkout_valid: boolean; cart_snapshot: string;
  promotion_snapshot?: { code: string; discount_amount: Money; applied_vouchers?: AppliedVoucherEntry[] } | null;
}
export interface OrderItemSnapshot {
  id: string; variant_id: string; product_id?: string | null; product_image?: string | null; product_name_snapshot: string; sku_snapshot: string; size_snapshot: string;
  color_snapshot: string; unit_price: Money; quantity: number; subtotal: Money;
}
export interface OrderHistoryItem { old_status: OrderStatus | null; new_status: OrderStatus; changed_by: string | null; note: string | null; created_at: string }
export interface OrderSummary {
  id: string; order_number: string; order_status: OrderStatus; payment_status: 'unpaid' | 'pending' | 'paid'; payment_method: 'cod' | 'online' | null; payment_id: string | null; subtotal: Money;
  shipping_fee: Money; discount_amount: Money; total_amount: Money; created_at: string; updated_at: string;
}
export interface OrderDetail extends OrderSummary {
  shipping_address_snapshot: ShippingSnapshot;
  customer_note: string | null;
  promotion_snapshot?: { code: string; discount_amount: Money; applied_vouchers?: AppliedVoucherEntry[] } | null;
  reviewed_product_ids?: string[];
  items: OrderItemSnapshot[];
  history: OrderHistoryItem[];
}
export interface OrderListResponse { items: OrderDetail[]; total: number; page: number; page_size: number }
export interface AdminOrderFilters {
  user_id?: string; order_number?: string; status?: OrderStatus; payment_status?: 'unpaid' | 'pending' | 'paid';
  start?: string; end?: string; page?: number; page_size?: number;
}
interface ApiEnvelope<T> { data: T | null; error: { code: string; message: string } | null }
export class OrderApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

const moneyFields = new Set(['unit_price', 'subtotal', 'shipping_fee', 'discount_amount', 'total_amount']);
function validateMoney(value: unknown): void {
  if (Array.isArray(value)) { value.forEach(validateMoney); return; }
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (moneyFields.has(key)) {
      try { parseMoney(child as string); }
      catch { throw new OrderApiError(502, 'INVALID_MONEY', 'Server amount is invalid'); }
    }
    validateMoney(child);
  }
}

async function request<T>(path: string, method = 'GET', body?: object, key?: string): Promise<T> {
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (key !== undefined) headers.set('Idempotency-Key', key);
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  const envelope = await response.json() as ApiEnvelope<T>;
  if (!response.ok || envelope.error || envelope.data === null) {
    throw new OrderApiError(response.status, envelope.error?.code ?? 'REQUEST_FAILED', envelope.error?.message ?? `Request failed (${response.status})`);
  }
  validateMoney(envelope.data);
  return envelope.data;
}
function query(filters: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== null) params.set(key, String(value));
  const suffix = params.toString();
  return suffix ? `?${suffix}` : '';
}
const id = (value: string) => encodeURIComponent(value);
export const ordersApi = {
  preview: (body: CheckoutPreviewRequest) => request<CheckoutPreviewResponse>('/checkout/preview', 'POST', body),
  create: (body: CreateOrderRequest, idempotencyKey: string) => request<OrderDetail>('/orders', 'POST', body, idempotencyKey),
  list: (filters: Pick<AdminOrderFilters, 'status' | 'page' | 'page_size'> = {}) => request<OrderListResponse>(`/orders${query(filters)}`),
  get: (orderId: string) => request<OrderDetail>(`/orders/${id(orderId)}`),
  byIdempotencyKey: (key: string) => request<OrderDetail>('/orders/by-idempotency-key', 'GET', undefined, key),
  history: (orderId: string) => request<OrderHistoryItem[]>(`/orders/${id(orderId)}/history`),
  cancel: (orderId: string, note?: string) => request<OrderDetail>(`/orders/${id(orderId)}/cancel`, 'POST', { note: note ?? null }),
  adminList: (filters: AdminOrderFilters = {}) => request<OrderListResponse>(`/admin/orders${query(filters)}`),
  adminGet: (orderId: string) => request<OrderDetail>(`/admin/orders/${id(orderId)}`),
  adminHistory: (orderId: string) => request<OrderHistoryItem[]>(`/admin/orders/${id(orderId)}/history`),
  adminConfirmCod: (paymentId: string, reason: string) => request<OrderDetail>(`/admin/payments/${id(paymentId)}/confirm-cod`, 'POST', { reason }),
  adminUpdateStatus: (orderId: string, status: OrderStatus, note?: string) => request<OrderDetail>(`/admin/orders/${id(orderId)}/status`, 'PATCH', { status, note: note ?? null }),
};
