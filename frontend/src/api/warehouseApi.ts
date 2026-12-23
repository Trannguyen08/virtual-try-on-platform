import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';
import { Money } from './money';

interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

export type WarehouseReceiptKind = 'import' | 'export';
export type WarehousePaymentStatus = 'paid' | 'unpaid';
export type WarehouseLedgerSource = 'import' | 'export' | 'order_sale' | 'order_cancel' | 'return_restock' | 'manual_adjust';
export type CashflowPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface WarehouseReceiptItem {
  id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  size: string;
  color: string;
  quantity: number;
  unit_cost: Money;
  subtotal: Money;
}

export interface WarehouseReceipt {
  id: string;
  receipt_code: string;
  kind: WarehouseReceiptKind;
  supplier_name: string;
  recipient_phone?: string | null;
  recipient_email?: string | null;
  recipient_address?: string | null;
  linked_order_id?: string | null;
  batch_code: string | null;
  receipt_date: string;
  total_quantity: number;
  total_cost: Money;
  payment_status: WarehousePaymentStatus;
  paid_at: string | null;
  note: string | null;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  items?: WarehouseReceiptItem[];
}

export interface WarehouseReceiptListResponse {
  items: WarehouseReceipt[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface WarehouseLedgerItem {
  id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  size: string;
  color: string;
  quantity: number;
  balance_after: number;
  reason: string;
  order_number?: string | null;
  source: WarehouseLedgerSource;
  receipt_id: string | null;
  actor_name: string;
  created_at: string;
}

export interface WarehouseLedgerResponse {
  items: WarehouseLedgerItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface PaginatedAnalyticsTable<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface FastestSelloutItem {
  product_id: string;
  product_name: string;
  first_import_date: string | null;
  sold_out_date: string | null;
  days_to_sell_out: number | null;
  units_sold: number;
  revenue: Money;
  stock_quantity: number;
}

export interface SlowestMovingItem {
  product_id: string;
  product_name: string;
  first_import_date: string | null;
  days_in_stock: number | null;
  units_sold: number;
  stock_quantity: number;
  stock_value: Money;
}

export interface HighestProfitItem {
  product_id: string;
  product_name: string;
  units_sold: number;
  revenue: Money;
  cogs: Money;
  gross_profit: string;
  margin_pct: number;
}

export interface WarehouseCashflowResponse {
  period: CashflowPeriod;
  sub?: string;
  period_label?: string;
  revenue_inflow: Money;
  import_outflow_paid: Money;
  import_payable_unpaid: Money;
  export_loss_cost: Money;
  net_cashflow: string;
  inventory_valuation: Money;
  total_units_in_stock: number;
  estimated_cogs: Money;
  estimated_gross_profit: string;
  series: { label: string; date: string; inflow: Money; outflow: Money }[];
  fastest_sellout?: PaginatedAnalyticsTable<FastestSelloutItem>;
  slowest_moving?: PaginatedAnalyticsTable<SlowestMovingItem>;
  highest_profit?: PaginatedAnalyticsTable<HighestProfitItem>;
}

export interface ExcelPreviewValidItem {
  row: number;
  variant_id: string;
  is_new_variant?: boolean;
  product_id?: string;
  sku: string;
  product_name: string;
  size: string;
  color: string;
  current_stock: number;
  quantity: number;
  unit_cost: Money;
  subtotal: Money;
}

export interface ExcelPreviewResponse {
  valid_items: ExcelPreviewValidItem[];
  errors: { row: number; sku: string; message: string }[];
  valid_count: number;
  error_count: number;
  total_quantity: number;
  total_cost: Money;
  suggested_receipt_date?: string;
  suggested_supplier?: string;
  suggested_recipient_phone?: string;
  suggested_recipient_email?: string;
  suggested_recipient_address?: string;
  suggested_note?: string;
  can_import: boolean;
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.error || payload.data === null) {
    throw new Error(payload.error?.message ?? `Yêu cầu thất bại (${res.status})`);
  }
  return payload.data;
}

export const warehouseApi = {
  async listReceipts(params: {
    kind?: WarehouseReceiptKind;
    payment_status?: WarehousePaymentStatus;
    search?: string;
    page?: number;
    page_size?: number;
  } = {}): Promise<WarehouseReceiptListResponse> {
    const qs = new URLSearchParams();
    if (params.kind) qs.set('kind', params.kind);
    if (params.payment_status) qs.set('payment_status', params.payment_status);
    if (params.search) qs.set('search', params.search);
    qs.set('page', String(params.page ?? 1));
    qs.set('page_size', String(params.page_size ?? 10));
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/receipts?${qs.toString()}`);
    return parseEnvelope<WarehouseReceiptListResponse>(res);
  },

  async getReceipt(receiptId: string): Promise<WarehouseReceipt> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/receipts/${encodeURIComponent(receiptId)}`);
    return parseEnvelope<WarehouseReceipt>(res);
  },

  async createReceipt(body: {
    kind: WarehouseReceiptKind;
    supplier_name: string;
    recipient_phone?: string | null;
    recipient_email?: string | null;
    recipient_address?: string | null;
    receipt_date?: string | null;
    payment_status?: WarehousePaymentStatus;
    note?: string | null;
    items: {
      variant_id?: string;
      product_id?: string;
      product_name?: string;
      size?: string;
      color?: string;
      sku?: string;
      quantity: number;
      unit_cost?: number | null;
    }[];
  }): Promise<WarehouseReceipt> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parseEnvelope<WarehouseReceipt>(res);
  },

  async updateReceipt(
    receiptId: string,
    body: {
      supplier_name?: string;
      recipient_phone?: string | null;
      recipient_email?: string | null;
      recipient_address?: string | null;
      receipt_date?: string | null;
      payment_status?: WarehousePaymentStatus;
      note?: string | null;
      items?: { id: string; unit_cost: number }[];
    },
  ): Promise<WarehouseReceipt> {
    const res = await privateFetch(
      `${API_BASE_URL}/api/v1/admin/warehouse/receipts/${encodeURIComponent(receiptId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    return parseEnvelope<WarehouseReceipt>(res);
  },

  async markReceiptPaid(receiptId: string): Promise<WarehouseReceipt> {
    const res = await privateFetch(
      `${API_BASE_URL}/api/v1/admin/warehouse/receipts/${encodeURIComponent(receiptId)}/payment`,
      { method: 'PATCH' },
    );
    return parseEnvelope<WarehouseReceipt>(res);
  },

  async listLedger(params: {
    source?: Exclude<WarehouseLedgerSource, 'manual_adjust'>;
    search?: string;
    page?: number;
    page_size?: number;
  } = {}): Promise<WarehouseLedgerResponse> {
    const qs = new URLSearchParams();
    if (params.source) qs.set('source', params.source);
    if (params.search) qs.set('search', params.search);
    qs.set('page', String(params.page ?? 1));
    qs.set('page_size', String(params.page_size ?? 10));
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/ledger?${qs.toString()}`);
    return parseEnvelope<WarehouseLedgerResponse>(res);
  },

  async getCashflow(params: {
    period?: CashflowPeriod;
    ref_date?: string;
    year?: number;
    quarter?: number;
    month?: number;
    sub?: string;
    fastest_page?: number;
    slowest_page?: number;
    profit_page?: number;
    table_page_size?: number;
  } = {}): Promise<WarehouseCashflowResponse> {
    const qs = new URLSearchParams();
    qs.set('period', params.period ?? 'week');
    if (params.ref_date) qs.set('ref_date', params.ref_date);
    if (params.year) qs.set('year', String(params.year));
    if (params.quarter) qs.set('quarter', String(params.quarter));
    if (params.month) qs.set('month', String(params.month));
    if (params.sub) qs.set('sub', params.sub);
    if (params.fastest_page) qs.set('fastest_page', String(params.fastest_page));
    if (params.slowest_page) qs.set('slowest_page', String(params.slowest_page));
    if (params.profit_page) qs.set('profit_page', String(params.profit_page));
    qs.set('table_page_size', String(params.table_page_size ?? 7));
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/cashflow?${qs.toString()}`);
    return parseEnvelope<WarehouseCashflowResponse>(res);
  },

  async downloadImportTemplate(options?: {
    kind?: WarehouseReceiptKind;
    selections?: { product_id: string; sizes: string[]; colors: string[] }[];
    include_existing?: boolean;
    include_new?: boolean;
    new_sku_count?: number;
    product_ids?: string[];
    sizes?: string[];
    colors?: string[];
    receipt_date?: string;
    supplier_name?: string;
    recipient_phone?: string;
    recipient_email?: string;
    recipient_address?: string;
    note?: string;
  }): Promise<void> {
    const isExp = options?.kind === 'export';
    const res = options
      ? await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/import-template`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        })
      : await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/import-template`);
    if (!res.ok) throw new Error('Không thể tải file mẫu Excel.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isExp ? 'mau-xuat-kho-vfit.xlsx' : 'mau-nhap-kho-vfit.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async previewImportExcel(file: File, kind: WarehouseReceiptKind = 'import'): Promise<ExcelPreviewResponse> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/warehouse/import-preview?kind=${encodeURIComponent(kind)}`, {
      method: 'POST',
      body: fd,
    });
    return parseEnvelope<ExcelPreviewResponse>(res);
  },
};
