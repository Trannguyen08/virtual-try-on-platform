import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money, parseMoney } from './money';

export interface CartItem {
  id: string; product_id: string; variant_id: string; sku: string;
  product_name: string; size: string; color: string; image: string;
  quantity: number; unit_price: Money; subtotal: Money; added_unit_price: Money;
  stock_quantity: number; warnings: ('PRICE_CHANGED' | 'STOCK_CHANGED' | 'INACTIVE' | 'INSUFFICIENT_STOCK')[];
}
export interface Cart { id: string; items: CartItem[]; total: Money; currency: 'VND' }
export interface AddressInput {
  recipient_name: string; phone: string; province: string; district: string;
  ward: string; address_detail: string; is_default: boolean;
}
export interface Address extends AddressInput { id: string; created_at: string; updated_at: string }

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const envelope = await response.json();
  if (!response.ok || envelope.error) throw new Error(envelope.error?.message || `Request failed (${response.status})`);
  if (path.startsWith('/cart')) {
    parseMoney(envelope.data.total);
    for (const item of envelope.data.items) {
      parseMoney(item.unit_price); parseMoney(item.subtotal); parseMoney(item.added_unit_price);
      if (typeof item.image === 'string' && item.image.startsWith('/api/')) {
        item.image = `${API_BASE_URL}${item.image}`;
      }
    }
  }
  return envelope.data as T;
}

export const cartApi = {
  get: () => request<Cart>('/cart'),
  add: (variant_id: string, quantity: number) => request<Cart>('/cart/items', 'POST', { variant_id, quantity }),
  update: (id: string, quantity: number) => request<Cart>(`/cart/items/${encodeURIComponent(id)}`, 'PATCH', { quantity }),
  remove: (id: string) => request<Cart>(`/cart/items/${encodeURIComponent(id)}`, 'DELETE'),
  clear: () => request<Cart>('/cart/items', 'DELETE'),
};
export const addressesApi = {
  list: () => request<Address[]>('/addresses'),
  get: (id: string) => request<Address>(`/addresses/${encodeURIComponent(id)}`),
  create: (body: AddressInput) => request<Address>('/addresses', 'POST', body),
  update: (id: string, body: AddressInput) => request<Address>(`/addresses/${encodeURIComponent(id)}`, 'PUT', body),
  remove: (id: string) => request<{ deleted: boolean }>(`/addresses/${encodeURIComponent(id)}`, 'DELETE'),
  setDefault: (id: string) => request<Address>(`/addresses/${encodeURIComponent(id)}/default`, 'PATCH'),
};
