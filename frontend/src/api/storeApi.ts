import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';

interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

export interface VoucherItem {
  id: string;
  code: string;
  kind: 'fixed' | 'percent';
  scope: 'order' | 'product';
  value: string;
  minimum_subtotal: string;
  maximum_discount: string | null;
  starts_at: string;
  ends_at: string;
  usage_count: number;
  usage_limit: number;
  is_active: boolean;
  new_user_only: boolean;
  applicable_product_ids: string[];
}

export interface VoucherCreateInput {
  code: string;
  kind: 'fixed' | 'percent';
  value: string;
  minimum_subtotal: string;
  maximum_discount?: string | null;
  starts_at: string;
  ends_at: string;
  usage_limit: number;
  new_user_only?: boolean;
  applicable_product_ids?: string[];
}

export interface AdminReturnItemRow {
  id: string;
  order_item_id: string;
  quantity: number;
  refund_amount: string;
  restocked: boolean;
  eligible_refund_amount?: string | null;
  inspection?: {
    sellable: number;
    damaged: number;
    rejected: number;
    note: string | null;
  } | null;
}

export interface AdminReturnRow {
  id: string;
  order_id: string;
  order_number?: string;
  user_id: string;
  status: string;
  reason: string;
  decision_reason: string | null;
  tracking_carrier: string | null;
  tracking_number: string | null;
  evidence_images?: string[];
  refund_bank_name?: string | null;
  refund_account_number?: string | null;
  refund_account_holder?: string | null;
  refund_qr_image?: string | null;
  refunded_at?: string | null;
  customer_confirmed_at?: string | null;
  refund_id: string | null;
  created_at: string;
  updated_at: string;
  items: AdminReturnItemRow[];
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.error || payload.data === null) {
    throw new Error(payload.error?.message ?? `Yêu cầu thất bại (${res.status})`);
  }
  return payload.data;
}

export const vouchersApi = {
  async listActive(productId?: string): Promise<VoucherItem[]> {
    const qs = productId ? `?product_id=${encodeURIComponent(productId)}` : '';
    const res = await privateFetch(`${API_BASE_URL}/api/v1/vouchers/active${qs}`);
    return parseEnvelope<VoucherItem[]>(res);
  },

  async adminList(): Promise<VoucherItem[]> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/vouchers`);
    return parseEnvelope<VoucherItem[]>(res);
  },

  async adminCreate(body: VoucherCreateInput): Promise<VoucherItem> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/vouchers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parseEnvelope<VoucherItem>(res);
  },

  async adminUpdate(
    voucherId: string,
    body: { is_active?: boolean; usage_limit?: number; ends_at?: string; new_user_only?: boolean; applicable_product_ids?: string[] },
  ): Promise<VoucherItem> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/vouchers/${encodeURIComponent(voucherId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parseEnvelope<VoucherItem>(res);
  },
};

export const adminReturnsApi = {
  async list(page = 1, pageSize = 50): Promise<AdminReturnRow[]> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/returns?page=${page}&page_size=${pageSize}`);
    return parseEnvelope<AdminReturnRow[]>(res);
  },

  async decide(returnId: string, decision: 'approved' | 'rejected', reason: string): Promise<AdminReturnRow> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/returns/${encodeURIComponent(returnId)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason }),
    });
    return parseEnvelope<AdminReturnRow>(res);
  },

  async receive(returnId: string, restock = false): Promise<AdminReturnRow> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/returns/${encodeURIComponent(returnId)}/receive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restock }),
    });
    return parseEnvelope<AdminReturnRow>(res);
  },

  async inspectItem(
    returnId: string,
    itemId: string,
    body: { sellable: number; damaged: number; rejected: number; note: string },
  ): Promise<AdminReturnRow> {
    const res = await privateFetch(
      `${API_BASE_URL}/api/v1/admin/returns/${encodeURIComponent(returnId)}/items/${encodeURIComponent(itemId)}/inspection`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    return parseEnvelope<AdminReturnRow>(res);
  },

  async requestRefund(returnId: string): Promise<AdminReturnRow> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/returns/${encodeURIComponent(returnId)}/refund`, {
      method: 'POST',
    });
    return parseEnvelope<AdminReturnRow>(res);
  },

  async markRefunded(returnId: string): Promise<AdminReturnRow> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/returns/${encodeURIComponent(returnId)}/mark-refunded`, {
      method: 'POST',
    });
    return parseEnvelope<AdminReturnRow>(res);
  },
};
