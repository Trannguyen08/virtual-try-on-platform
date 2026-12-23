import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money, parseMoney } from './money';

interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

export type AnalyticsPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface AdminAnalyticsResponse {
  days: number;
  period?: AnalyticsPeriod;
  sub?: string;
  period_label?: string;
  commerce: {
    total_orders: number;
    paid_revenue: Money;
    gmv_non_cancelled: Money;
    period_revenue?: Money;
    period_orders?: number;
    cod_confirmed_amount: Money;
    cod_delivered_unpaid_amount: Money;
    pending_refund_request_amount: Money;
    refund_reserved_amount?: Money;
    refund_requires_reconciliation_amount?: Money;
    refund_requires_reconciliation_count?: number;
    refund_by_status?: Record<string, { count: number; amount: Money }>;
    orders_by_status: Record<string, number>;
    daily_series: { date: string; revenue: Money; orders: number }[];
    period_series?: { label: string; date: string; revenue: Money; orders: number }[];
    category_breakdown?: {
      category: string;
      units_sold: number;
      revenue: Money;
      orders_count: number;
      product_count: number;
    }[];
    pending_orders_list?: {
      id: string;
      order_number: string;
      customer_name: string;
      customer_email: string;
      total_amount: Money;
      payment_method: string;
      payment_status: string;
      created_at: string;
    }[];
    top_buyers?: {
      user_id: string;
      name: string;
      email: string;
      orders_count: number;
      total_spent: Money;
    }[];
    top_cart_products?: {
      product_id: string;
      product_name: string;
      category: string;
      cart_adds: number;
      total_quantity: number;
    }[];
    top_favorited_products?: {
      product_id: string;
      product_name: string;
      category: string;
      price: Money;
      favorites_count: number;
    }[];
    top_products: { product_name: string; units_sold: number; revenue: Money }[];
    size_distribution?: { size: string; units_sold: number; revenue: Money }[];
  };
  catalog: {
    total_products: number;
    active_products: number;
    products_with_3d?: number;
    total_variants: number;
    low_stock_variants: number;
    out_of_stock_variants: number;
    low_stock_threshold: number;
  };
  action_center?: {
    pending_orders: number;
    pending_returns: number;
    low_or_out_stock_variants: number;
    locked_users: number;
    reconciliation_refunds: number;
  };
  tryon: {
    bodies_total: number;
    bodies_by_status: Record<string, number>;
    tryon_jobs_total: number;
    tryon_jobs_by_status: Record<string, number>;
    image_tryon_jobs_total: number;
    image_tryon_jobs_by_status: Record<string, number>;
  };
}

export interface AdminProductColor {
  name: string;
  hex: string;
}

export interface AdminProduct {
  id: string;
  name: string;
  brand: string;
  category: string;
  gender: 'menswear' | 'womenswear' | 'unisex';
  price: Money;
  original_price: Money | null;
  material: string;
  stretch_factor: number;
  size_chart: Record<string, Record<string, number>>;
  available_sizes: string[];
  colors: AdminProductColor[];
  image_url: string;
  asset_3d_id: string | null;
  fitting_mode: string;
  description: string | null;
  is_active: boolean;
  variant_count: number;
  total_stock: number;
  created_at: string;
  updated_at: string;
}

export interface AdminProductPayload {
  id?: string;
  name: string;
  brand: string;
  category: string;
  gender: 'menswear' | 'womenswear' | 'unisex';
  price: string;
  original_price: string | null;
  material: string;
  stretch_factor: number;
  size_chart: Record<string, Record<string, number>>;
  available_sizes: string[];
  colors: AdminProductColor[];
  image_url: string;
  asset_3d_id: string | null;
  fitting_mode: string;
  description: string | null;
  is_active: boolean;
}

export interface AdminProductListResponse {
  items: AdminProduct[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminInventoryItem {
  id: string;
  product_id: string;
  product_name?: string;
  product_brand?: string;
  sku: string;
  size: string;
  color: string;
  price: Money;
  price_override: Money | null;
  currency: string;
  is_active: boolean;
  stock_quantity: number;
  available: boolean;
}

export interface AdminInventoryListResponse {
  items: AdminInventoryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminVariantInput {
  sku: string;
  size: string;
  color: string;
  price_override: string | null;
  is_active: boolean;
}

export interface InventoryMovementItem {
  id: string;
  quantity: number;
  balance_after: number;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export type AdminJobKind = 'image_tryon' | 'tryon' | 'body';

export interface AdminJobItem {
  id: string;
  kind: AdminJobKind;
  body_id: string;
  status: string;
  source: string;
  method: string;
  attempt_count: number;
  duration_ms: number | null;
  error: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface AdminJobListResponse {
  items: AdminJobItem[];
  total: number;
  page: number;
  page_size: number;
  kind: AdminJobKind;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  provider: 'local' | 'google';
  is_verified: boolean;
  is_active: boolean;
  body_profile: Record<string, unknown> | null;
  created_at: string;
  last_login_at: string | null;
  orders_count: number;
  total_spent: Money;
  recent_orders: {
    id: string;
    order_number: string;
    order_status: string;
    payment_status: string;
    total_amount: Money;
    created_at: string;
  }[];
  addresses: {
    id: string;
    recipient_name: string;
    phone: string;
    full_address: string;
    is_default: boolean;
  }[];
}

async function adminRequest<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const headers = new Headers();
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await privateFetch(`${API_BASE_URL}/api/v1${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const envelope = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || envelope.error || envelope.data === null) {
    throw new Error(envelope.error?.message ?? `Yêu cầu thất bại (${response.status})`);
  }
  return envelope.data;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): void {
  const escapeCell = (value: string | number | boolean | null | undefined): string => {
    const raw = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };
  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface AdminStorageDirStat {
  path: string;
  file_count: number;
  total_bytes: number;
  total_mb: number;
}

export interface AdminStorageSummary {
  outputs: AdminStorageDirStat;
  assets: AdminStorageDirStat;
  total_mb: number;
}

export interface AdminCreateUserPayload {
  full_name: string;
  email: string;
  password: string;
  role: 'user' | 'admin';
  is_verified: boolean;
}

export function resolveAdminImageUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/')) {
    return `${API_BASE_URL}${url}`;
  }
  return url;
}

export const adminApi = {
  getAnalytics: async (
    days = 14,
    period: AnalyticsPeriod = 'week',
    extra?: { ref_date?: string; year?: number; quarter?: number; month?: number; sub?: string },
  ): Promise<AdminAnalyticsResponse> => {
    const data = await adminRequest<AdminAnalyticsResponse>(
      `/admin/analytics${buildQuery({ days, period, ...extra })}`,
    );
    parseMoney(data.commerce.paid_revenue);
    parseMoney(data.commerce.gmv_non_cancelled);
    if (data.commerce.pending_refund_request_amount !== undefined) {
      parseMoney(data.commerce.pending_refund_request_amount);
    }
    if (data.commerce.refund_reserved_amount !== undefined) {
      parseMoney(data.commerce.refund_reserved_amount);
    }
    if (data.commerce.refund_requires_reconciliation_amount !== undefined) {
      parseMoney(data.commerce.refund_requires_reconciliation_amount);
    }
    return data;
  },

  listProducts: (params: {
    search?: string;
    category?: string;
    brand?: string;
    is_active?: boolean;
    page?: number;
    page_size?: number;
  } = {}) => adminRequest<AdminProductListResponse>(`/admin/products${buildQuery(params)}`),

  createProduct: (payload: AdminProductPayload) =>
    adminRequest<AdminProduct>('/admin/products', 'POST', payload),

  updateProduct: (productId: string, payload: Omit<AdminProductPayload, 'id'>) =>
    adminRequest<AdminProduct>(`/admin/products/${encodeURIComponent(productId)}`, 'PUT', payload),

  toggleProductStatus: (productId: string, is_active: boolean) =>
    adminRequest<AdminProduct>(`/admin/products/${encodeURIComponent(productId)}/status`, 'PATCH', { is_active }),

  uploadProductImage: async (file: File): Promise<{ filename: string; image_url: string; byte_size: number }> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await privateFetch(`${API_BASE_URL}/api/v1/admin/products/upload-image`, {
      method: 'POST',
      body: formData,
    });
    const envelope = (await response.json()) as ApiEnvelope<{
      filename: string;
      image_url: string;
      byte_size: number;
    }>;
    if (!response.ok || envelope.error || envelope.data === null) {
      throw new Error(envelope.error?.message ?? `Tải ảnh thất bại (${response.status})`);
    }
    return envelope.data;
  },

  getStorageSummary: () => adminRequest<AdminStorageSummary>('/admin/storage'),

  retryImageTryOnJob: (jobId: string) =>
    adminRequest<{ job_id: string; status: string }>(`/admin/jobs/image_tryon/${encodeURIComponent(jobId)}/retry`, 'POST'),

  cancelImageTryOnJob: (jobId: string) =>
    adminRequest<{ job_id: string; status: string }>(`/admin/jobs/image_tryon/${encodeURIComponent(jobId)}/cancel`, 'POST'),

  createUser: (payload: AdminCreateUserPayload) =>
    adminRequest<{
      id: string;
      email: string;
      name: string;
      role: 'user' | 'admin';
      is_verified: boolean;
      is_active: boolean;
    }>('/admin/users', 'POST', payload),

  listInventory: (params: {
    search?: string;
    product_id?: string;
    low_stock?: boolean;
    page?: number;
    page_size?: number;
  } = {}) => adminRequest<AdminInventoryListResponse>(`/admin/inventory${buildQuery(params)}`),

  createVariant: (productId: string, payload: AdminVariantInput) =>
    adminRequest<AdminInventoryItem>(`/admin/products/${encodeURIComponent(productId)}/variants`, 'POST', payload),

  updateVariant: (variantId: string, payload: AdminVariantInput) =>
    adminRequest<AdminInventoryItem>(`/admin/variants/${encodeURIComponent(variantId)}`, 'PUT', payload),

  adjustInventory: (variantId: string, quantity: number, reason: string) =>
    adminRequest<{ stock_quantity: number }>(`/admin/variants/${encodeURIComponent(variantId)}/inventory`, 'POST', {
      quantity,
      reason,
    }),

  bulkAdjustInventory: (variantIds: string[], quantity: number, reason: string) =>
    adminRequest<{ updated_count: number; items: { variant_id: string; stock_quantity: number }[] }>(
      '/admin/inventory/bulk-adjust',
      'POST',
      { variant_ids: variantIds, quantity, reason },
    ),

  list3DAssets: async (): Promise<{ id: string; name: string; category?: string; available?: boolean; thumbnail_url?: string }[]> => {
    try {
      const response = await privateFetch(`${API_BASE_URL}/api/body-builder/garments`);
      const envelope = (await response.json()) as ApiEnvelope<
        { garment_id?: string; id?: string; name?: string; category?: string; available?: boolean; thumbnail_url?: string }[]
      >;
      if (!response.ok || envelope.error || !Array.isArray(envelope.data)) return [];
      return envelope.data
        .map((g) => ({
          id: String(g.garment_id || g.id || ''),
          name: String(g.name || g.garment_id || g.id || ''),
          category: g.category,
          available: g.available,
          thumbnail_url: g.thumbnail_url,
        }))
        .filter((g) => g.id.length > 0);
    } catch {
      return [];
    }
  },

  inventoryHistory: (variantId: string, page = 1) =>
    adminRequest<InventoryMovementItem[]>(
      `/admin/variants/${encodeURIComponent(variantId)}/inventory-history${buildQuery({ page })}`,
    ),

  listJobs: (params: {
    kind: AdminJobKind;
    status?: string;
    page?: number;
    page_size?: number;
  }) => adminRequest<AdminJobListResponse>(`/admin/jobs${buildQuery(params)}`),

  getUserSummary: (userId: string) =>
    adminRequest<AdminUserSummary>(`/admin/users/${encodeURIComponent(userId)}/summary`),

  updateUserRole: (userId: string, role: 'user' | 'admin') =>
    adminRequest<{ id: string; email: string; name: string; role: 'user' | 'admin' }>(
      `/admin/users/${encodeURIComponent(userId)}/role`,
      'PATCH',
      { role },
    ),
};
