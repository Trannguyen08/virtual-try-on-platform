import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { adminApi, AdminInventoryItem, AdminProduct, downloadCsv } from '../../api/adminApi';
import { formatMoney } from '../../api/money';
import {
  CashflowPeriod,
  ExcelPreviewResponse,
  warehouseApi,
  WarehouseCashflowResponse,
  WarehouseLedgerItem,
  WarehouseLedgerSource,
  WarehousePaymentStatus,
  WarehouseReceipt,
  WarehouseReceiptKind,
} from '../../api/warehouseApi';
import { useToast } from '../../context/ToastContext';
import { AdminPagination } from './AdminPagination';
import { AdminTimeFilterBar, defaultTimeFilter, TimeFilterState, toTimeQueryParams } from './AdminTimeFilterBar';

const PAGE_SIZE = 10;

const SOURCE_LABELS: Record<WarehouseLedgerSource, { label: string; cls: string }> = {
  import: { label: 'Nhập lô kho', cls: 'ok' },
  export: { label: 'Xuất kho thủ công', cls: 'fail' },
  order_sale: { label: 'Xuất bán đơn hàng', cls: 'info' },
  order_cancel: { label: 'Hủy đơn hoàn kho', cls: 'warn' },
  return_restock: { label: 'Trả hàng nhập kho', cls: 'admin' },
  manual_adjust: { label: 'Điều chỉnh kho', cls: 'neutral' },
};

function formatSignedVnd(raw: string): string {
  if (raw.startsWith('-')) return `-${formatMoney(raw.slice(1))}`;
  return formatMoney(raw);
}

function digitsOnly(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

function formatThousands(rawDigits: string): string {
  const clean = digitsOnly(rawDigits).replace(/^0+(?=\d)/, '');
  if (!clean) return '';
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseFormattedInt(raw: string): number {
  const clean = digitsOnly(raw);
  return clean ? Number.parseInt(clean, 10) : 0;
}

function normalizeVi(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

type ProductTemplateEntry = {
  product_id: string;
  product_name: string;
  sizes: string[];
  colors: string[];
};

function todayLocalStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateOnly(iso?: string | null): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function parseVnDateToIso(display: string): string | null {
  const m = display.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > 2100) return null;
  const d = new Date(yyyy, mm - 1, dd);
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
  return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

const STANDARD_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '28', '29', '30', '31', '32', '33', '34', 'FreeSize'];
const STANDARD_COLORS = ['Đen', 'Trắng', 'Xám', 'Xanh Navy', 'Be', 'Nâu', 'Đỏ Đô', 'Xanh Rêu', 'Hồng', 'Vàng'];

type ImportVariantLine = {
  size: string;
  customSize: boolean;
  color: string;
  customColor: boolean;
  quantity: string;
  unit_cost: string;
};

type ImportProductBlock = {
  key: string;
  product_id: string | null;
  product_name: string;
  searchOpen: boolean;
  variants: ImportVariantLine[];
};

const VnDateInput: React.FC<{
  value: string;
  onChange: (iso: string) => void;
  max?: string;
  required?: boolean;
}> = ({ value, onChange, max, required }) => {
  const [text, setText] = useState(() => (value ? formatDateOnly(value) : ''));
  const nativeRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setText(value ? formatDateOnly(value) : '');
  }, [value]);

  const handleTextChange = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    setText(formatted);
    if (formatted.length === 10) {
      const iso = parseVnDateToIso(formatted);
      if (iso) onChange(iso);
    }
  };

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <input
        type="text"
        inputMode="numeric"
        className="ds-input"
        required={required}
        placeholder="dd/mm/yyyy"
        value={text}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={() => {
          const iso = parseVnDateToIso(text);
          if (iso) {
            onChange(iso);
          } else if (value) {
            setText(formatDateOnly(value));
          }
        }}
        style={{ paddingRight: '2.2rem', width: '100%' }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Chọn ngày từ lịch"
        onClick={() => {
          const el = nativeRef.current;
          if (!el) return;
          if (typeof el.showPicker === 'function') {
            el.showPicker();
          } else {
            el.focus();
            el.click();
          }
        }}
        style={{
          position: 'absolute',
          right: '0.45rem',
          background: 'transparent',
          border: 'none',
          color: '#64748b',
          cursor: 'pointer',
          padding: '0.2rem',
          display: 'inline-flex',
          alignItems: 'center',
        }}
      >
        <Calendar size={15} className="vfit-svg-visible" />
      </button>
      <input
        ref={nativeRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        max={max}
        value={value}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value);
            setText(formatDateOnly(e.target.value));
          }
        }}
        style={{
          position: 'absolute',
          opacity: 0,
          pointerEvents: 'none',
          width: 1,
          height: 1,
          right: 0,
          bottom: 0,
        }}
      />
    </div>
  );
};

function readInitialSubPage(): number {
  const p = Number(new URLSearchParams(window.location.search).get('page'));
  return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
}

/* ============================================================================
 * 1. PHIẾU NHẬP / XUẤT KHO (LÔ HÀNG + IMPORT EXCEL CÓ PREVIEW)
 * ========================================================================== */
export const WarehouseReceiptsTab: React.FC<{
  canWrite: boolean;
  onStockMutated?: () => void;
  onPageSync?: (page: number) => void;
}> = ({
  canWrite,
  onStockMutated,
  onPageSync,
}) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<WarehouseReceipt[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState<number>(readInitialSubPage);
  const [kindFilter, setKindFilter] = useState<WarehouseReceiptKind | ''>('');
  const [payFilter, setPayFilter] = useState<WarehousePaymentStatus | ''>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Edit modal
  const [editRec, setEditRec] = useState<WarehouseReceipt | null>(null);
  const [editSupplier, setEditSupplier] = useState('');
  const [editReceiptDate, setEditReceiptDate] = useState(() => todayLocalStr());
  const [editPayStatus, setEditPayStatus] = useState<WarehousePaymentStatus>('paid');
  const [editNote, setEditNote] = useState('');
  const [editItemCosts, setEditItemCosts] = useState<Record<string, string>>({});

  // Manual receipt modal (shared multi-product builder for both import & export)
  const [createKind, setCreateKind] = useState<WarehouseReceiptKind | null>(null);
  const [allVariants, setAllVariants] = useState<AdminInventoryItem[]>([]);
  const [supplierName, setSupplierName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [receiptDate, setReceiptDate] = useState(() => todayLocalStr());
  const [paymentStatus, setPaymentStatus] = useState<WarehousePaymentStatus>('paid');
  const [note, setNote] = useState('');
  const [importProducts, setImportProducts] = useState<ImportProductBlock[]>([]);
  const [saving, setSaving] = useState(false);

  // Excel import/export modal
  const [excelOpen, setExcelOpen] = useState(false);
  const [excelMode, setExcelMode] = useState<WarehouseReceiptKind>('import');
  const [excelCatalog, setExcelCatalog] = useState<AdminProduct[]>([]);
  const [includeExisting, setIncludeExisting] = useState(true);
  const [includeNew, setIncludeNew] = useState(false);
  const [newSkuCount, setNewSkuCount] = useState('5');
  const [askSkuCountOpen, setAskSkuCountOpen] = useState(false);
  const [askSkuCountVal, setAskSkuCountVal] = useState('5');
  const [prodSearch, setProdSearch] = useState('');
  const [prodDropdownOpen, setProdDropdownOpen] = useState(false);
  const [activeProduct, setActiveProduct] = useState<AdminProduct | null>(null);
  const [activeSizes, setActiveSizes] = useState<string[]>([]);
  const [activeColors, setActiveColors] = useState<string[]>([]);
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [customColorInput, setCustomColorInput] = useState('');
  const [tplSelections, setTplSelections] = useState<ProductTemplateEntry[]>([]);
  const [excelSupplier, setExcelSupplier] = useState('');
  const [excelRecipientPhone, setExcelRecipientPhone] = useState('');
  const [excelRecipientEmail, setExcelRecipientEmail] = useState('');
  const [excelRecipientAddress, setExcelRecipientAddress] = useState('');
  const [excelReceiptDate, setExcelReceiptDate] = useState(() => todayLocalStr());
  const [excelPayStatus, setExcelPayStatus] = useState<WarehousePaymentStatus>('paid');
  const [excelNote, setExcelNote] = useState('');
  const [excelPreview, setExcelPreview] = useState<ExcelPreviewResponse | null>(null);
  const [excelLoading, setExcelLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await warehouseApi.listReceipts({
        kind: kindFilter || undefined,
        payment_status: payFilter || undefined,
        search: search.trim() || undefined,
        page,
        page_size: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách phiếu kho.', 'error');
    } finally {
      setLoading(false);
    }
  }, [kindFilter, page, payFilter, search, showToast]);

  useEffect(() => {
    void load();
    onPageSync?.(page);
  }, [load, onPageSync, page]);

  const ensureVariants = useCallback(async () => {
    if (allVariants.length > 0) return allVariants;
    try {
      const first = await adminApi.listInventory({ page: 1, page_size: 100 });
      let combined = [...first.items];
      const totalPages = Math.min(5, Math.ceil((first.total || first.items.length) / 100));
      for (let p = 2; p <= totalPages; p += 1) {
        const nextPage = await adminApi.listInventory({ page: p, page_size: 100 });
        combined = combined.concat(nextPage.items);
      }
      setAllVariants(combined);
      return combined;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách SKU.', 'error');
      return [];
    }
  }, [allVariants, showToast]);

  const ensureCatalog = useCallback(async () => {
    if (excelCatalog.length > 0) return excelCatalog;
    try {
      const res = await adminApi.listProducts({ page: 1, page_size: 100 });
      const list = res.items || [];
      setExcelCatalog(list);
      return list;
    } catch {
      return [];
    }
  }, [excelCatalog]);

  const makeEmptyImportProduct = (): ImportProductBlock => ({
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    product_id: null,
    product_name: '',
    searchOpen: false,
    variants: [{ size: 'M', customSize: false, color: 'Đen', customColor: false, quantity: '10', unit_cost: '' }],
  });

  const openCreateModal = async (kind: WarehouseReceiptKind) => {
    setCreateKind(kind);
    setSupplierName('');
    setRecipientPhone('');
    setRecipientEmail('');
    setRecipientAddress('');
    setReceiptDate(todayLocalStr());
    setPaymentStatus('paid');
    setNote('');
    setImportProducts([makeEmptyImportProduct()]);
    void ensureCatalog();
    void ensureVariants();
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createKind) return;
    if (receiptDate > todayLocalStr()) {
      showToast('Ngày nhập/xuất không được lớn hơn ngày hiện tại.', 'warning');
      return;
    }
    if (createKind === 'export' && !recipientAddress.trim()) {
      showToast('Vui lòng nhập địa chỉ người nhận hàng.', 'warning');
      return;
    }
    if (importProducts.length === 0) {
      showToast(`Vui lòng thêm ít nhất 1 sản phẩm để ${createKind === 'import' ? 'nhập' : 'xuất'} kho.`, 'warning');
      return;
    }

    const payloadItems: {
      variant_id?: string;
      product_id?: string;
      product_name?: string;
      size?: string;
      color?: string;
      quantity: number;
      unit_cost?: number | null;
    }[] = [];

    const seenCombos = new Set<string>();
    for (let pIdx = 0; pIdx < importProducts.length; pIdx += 1) {
      const pb = importProducts[pIdx];
      const pname = pb.product_name.trim();
      if (!pname) {
        showToast(`Sản phẩm #${pIdx + 1}: Vui lòng chọn hoặc nhập tên sản phẩm.`, 'warning');
        return;
      }
      if (createKind === 'export' && !pb.product_id) {
        showToast(`"${pname}": Phiếu xuất kho chỉ được chọn sản phẩm có sẵn trong hệ thống.`, 'warning');
        return;
      }
      if (pb.variants.length === 0) {
        showToast(`"${pname}": Vui lòng thêm ít nhất 1 dòng Size / Màu.`, 'warning');
        return;
      }
      for (let vIdx = 0; vIdx < pb.variants.length; vIdx += 1) {
        const v = pb.variants[vIdx];
        const sz = v.size.trim();
        const clr = v.color.trim();
        const qty = parseFormattedInt(v.quantity);
        const cost = parseFormattedInt(v.unit_cost);
        if (!sz) {
          showToast(`"${pname}" dòng ${vIdx + 1}: Vui lòng chọn hoặc nhập Size.`, 'warning');
          return;
        }
        if (!clr) {
          showToast(`"${pname}" dòng ${vIdx + 1}: Vui lòng chọn hoặc nhập Màu.`, 'warning');
          return;
        }
        if (qty <= 0) {
          showToast(`"${pname}" (${sz}/${clr}): Số lượng phải là số nguyên dương (> 0).`, 'warning');
          return;
        }
        if (cost <= 0) {
          showToast(`"${pname}" (${sz}/${clr}): ${createKind === 'import' ? 'Đơn giá vốn' : 'Đơn giá xuất'} phải lớn hơn 0 đ.`, 'warning');
          return;
        }
        const comboKey = `${(pb.product_id || pname).toLowerCase()}::${sz.toLowerCase()}::${clr.toLowerCase()}`;
        if (seenCombos.has(comboKey)) {
          showToast(`Trùng biến thể "${pname}" (${sz} / ${clr}) trong cùng phiếu.`, 'warning');
          return;
        }
        seenCombos.add(comboKey);
        payloadItems.push({
          product_id: pb.product_id || undefined,
          product_name: pb.product_id ? undefined : pname,
          size: sz,
          color: clr,
          quantity: qty,
          unit_cost: cost,
        });
      }
    }

    setSaving(true);
    try {
      const res = await warehouseApi.createReceipt({
        kind: createKind,
        supplier_name: supplierName.trim(),
        recipient_phone: createKind === 'export' ? recipientPhone.trim() || null : null,
        recipient_email: createKind === 'export' ? recipientEmail.trim() || null : null,
        recipient_address: createKind === 'export' ? recipientAddress.trim() || null : null,
        receipt_date: receiptDate || todayLocalStr(),
        payment_status: createKind === 'import' ? paymentStatus : 'paid',
        note: note.trim() || null,
        items: payloadItems,
      });
      const extraMsg = createKind === 'export' ? ' (đã tự động ghi nhận Đơn hàng & Doanh thu)' : '';
      showToast(`Đã tạo phiếu ${res.receipt_code} (Lô ${res.batch_code}) thành công${extraMsg}.`, 'success', 4500);
      setCreateKind(null);
      setExcelCatalog([]);
      setAllVariants([]);
      await load();
      onStockMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo phiếu kho.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openExcelModal = async (mode: WarehouseReceiptKind = 'import') => {
    setExcelMode(mode);
    setExcelPreview(null);
    setExcelReceiptDate(todayLocalStr());
    setAskSkuCountOpen(false);
    if (mode === 'export') {
      setIncludeExisting(true);
      setIncludeNew(false);
    }
    setExcelOpen(true);
    void ensureCatalog();
  };

  const handleAddProductSelection = () => {
    if (!activeProduct) {
      showToast('Vui lòng chọn 1 sản phẩm trước.', 'warning');
      return;
    }
    if (activeSizes.length === 0) {
      showToast(`Vui lòng chọn hoặc thêm ít nhất 1 Size cho "${activeProduct.name}".`, 'warning');
      return;
    }
    if (activeColors.length === 0) {
      showToast(`Vui lòng chọn hoặc thêm ít nhất 1 Màu cho "${activeProduct.name}".`, 'warning');
      return;
    }
    setTplSelections((prev) => {
      const idx = prev.findIndex((x) => x.product_id === activeProduct.id);
      const nextEntry: ProductTemplateEntry = {
        product_id: activeProduct.id,
        product_name: activeProduct.name,
        sizes: Array.from(new Set(activeSizes)),
        colors: Array.from(new Set(activeColors)),
      };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = nextEntry;
        return copy;
      }
      return [...prev, nextEntry];
    });
    setActiveProduct(null);
    setProdSearch('');
    setActiveSizes([]);
    setActiveColors([]);
    setCustomSizeInput('');
    setCustomColorInput('');
    showToast(`Đã thêm "${activeProduct.name}" vào danh sách sinh file Excel.`, 'success');
  };

  const triggerDownloadTemplate = async (opts: {
    selections?: ProductTemplateEntry[];
    incExisting: boolean;
    incNew: boolean;
    newCount: number;
  }) => {
    if (excelReceiptDate > todayLocalStr()) {
      showToast('Ngày nhập/xuất trong file mẫu không được lớn hơn ngày hiện tại.', 'warning');
      return;
    }
    try {
      await warehouseApi.downloadImportTemplate({
        kind: excelMode,
        selections:
          opts.incExisting && opts.selections && opts.selections.length > 0
            ? opts.selections.map((s) => ({
                product_id: s.product_id,
                sizes: s.sizes,
                colors: s.colors,
              }))
            : undefined,
        include_existing: excelMode === 'export' ? true : opts.incExisting && Boolean(opts.selections && opts.selections.length > 0),
        include_new: excelMode === 'import' && opts.incNew,
        new_sku_count: excelMode === 'import' && opts.incNew ? opts.newCount : 0,
        receipt_date: excelReceiptDate || todayLocalStr(),
        supplier_name: excelSupplier.trim() || undefined,
        recipient_phone: excelMode === 'export' ? excelRecipientPhone.trim() || undefined : undefined,
        recipient_email: excelMode === 'export' ? excelRecipientEmail.trim() || undefined : undefined,
        recipient_address: excelMode === 'export' ? excelRecipientAddress.trim() || undefined : undefined,
        note: excelNote.trim() || undefined,
      });
      setAskSkuCountOpen(false);
      showToast(
        excelMode === 'export'
          ? 'Đã sinh & tải file Excel mẫu Xuất kho (mau-xuat-kho-vfit.xlsx).'
          : 'Đã sinh & tải file Excel mẫu Nhập kho (kèm cột Ngày nhập & SKU duy nhất).',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải file mẫu Excel.', 'error');
    }
  };

  const handleDownloadTemplate = async () => {
    if (excelMode === 'export') {
      await triggerDownloadTemplate({
        selections: tplSelections,
        incExisting: true,
        incNew: false,
        newCount: 0,
      });
      return;
    }
    if (!includeExisting && !includeNew) {
      showToast('Vui lòng tick chọn "Nhập thêm" hoặc "Nhập mới" (hoặc cả hai).', 'warning');
      return;
    }
    const parsedNewCount = parseFormattedInt(newSkuCount);
    if (includeNew && parsedNewCount <= 0) {
      showToast('Vui lòng nhập số lượng dòng SKU mới (> 0).', 'warning');
      return;
    }
    if (includeExisting && tplSelections.length === 0 && !includeNew) {
      setAskSkuCountVal('5');
      setAskSkuCountOpen(true);
      return;
    }
    await triggerDownloadTemplate({
      selections: tplSelections,
      incExisting: includeExisting,
      incNew: includeNew,
      newCount: parsedNewCount,
    });
  };

  const handleUploadExcel = async (file: File) => {
    setExcelLoading(true);
    setExcelPreview(null);
    try {
      const data = await warehouseApi.previewImportExcel(file, excelMode);
      setExcelPreview(data);
      if (data.suggested_supplier && !excelSupplier.trim()) setExcelSupplier(data.suggested_supplier);
      if (data.suggested_recipient_phone && !excelRecipientPhone.trim()) setExcelRecipientPhone(data.suggested_recipient_phone);
      if (data.suggested_recipient_email && !excelRecipientEmail.trim()) setExcelRecipientEmail(data.suggested_recipient_email);
      if (data.suggested_recipient_address && !excelRecipientAddress.trim()) setExcelRecipientAddress(data.suggested_recipient_address);
      if (data.suggested_receipt_date) setExcelReceiptDate(data.suggested_receipt_date);
      if (data.suggested_note && !excelNote.trim()) setExcelNote(data.suggested_note);
      if (data.error_count > 0) {
        showToast(`Phát hiện ${data.error_count} dòng lỗi trong file Excel. Vui lòng kiểm tra trước khi xác nhận.`, 'warning');
      } else {
        showToast(`File hợp lệ: ${data.valid_count} SKU (${data.total_quantity} sản phẩm).`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đọc file Excel.', 'error');
    } finally {
      setExcelLoading(false);
    }
  };

  const handleConfirmExcelImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excelPreview || !excelPreview.can_import) return;
    if (excelReceiptDate > todayLocalStr()) {
      showToast('Ngày nhập/xuất không được lớn hơn ngày hiện tại.', 'warning');
      return;
    }
    if (excelMode === 'export' && !excelRecipientAddress.trim()) {
      showToast('Vui lòng nhập địa chỉ người nhận hàng.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await warehouseApi.createReceipt({
        kind: excelMode,
        supplier_name: excelSupplier.trim(),
        recipient_phone: excelMode === 'export' ? excelRecipientPhone.trim() || null : null,
        recipient_email: excelMode === 'export' ? excelRecipientEmail.trim() || null : null,
        recipient_address: excelMode === 'export' ? excelRecipientAddress.trim() || null : null,
        receipt_date: excelReceiptDate || todayLocalStr(),
        payment_status: excelMode === 'import' ? excelPayStatus : 'paid',
        note: excelNote.trim() || (excelMode === 'export' ? 'Xuất kho nhanh từ file Excel' : 'Nhập lô hàng từ file Excel'),
        items: excelPreview.valid_items.map((it) => ({
          variant_id: it.variant_id || undefined,
          product_id: it.is_new_variant ? it.product_id : undefined,
          size: it.is_new_variant ? it.size : undefined,
          color: it.is_new_variant ? it.color : undefined,
          sku: it.is_new_variant ? it.sku : undefined,
          quantity: it.quantity,
          unit_cost: Number(it.unit_cost),
        })),
      });
      showToast(
        excelMode === 'export'
          ? `Xuất kho từ Excel thành công! Mã phiếu: ${res.receipt_code} (đã ghi nhận Đơn hàng & Doanh thu)`
          : `Nhập kho từ Excel thành công! Mã phiếu: ${res.receipt_code} · Lô: ${res.batch_code}`,
        'success',
        4500,
      );
      setExcelOpen(false);
      setExcelPreview(null);
      setExcelSupplier('');
      setExcelRecipientPhone('');
      setExcelRecipientAddress('');
      setExcelReceiptDate(todayLocalStr());
      setExcelNote('');
      await load();
      onStockMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo phiếu kho từ Excel.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (rec: WarehouseReceipt) => {
    setBusyId(rec.id);
    try {
      await warehouseApi.markReceiptPaid(rec.id);
      showToast(`Đã xác nhận thanh toán công nợ phiếu ${rec.receipt_code}.`, 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật thanh toán.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = async (rec: WarehouseReceipt) => {
    try {
      const full = await warehouseApi.getReceipt(rec.id);
      setEditRec(full);
      setEditSupplier(full.supplier_name);
      setEditReceiptDate(full.receipt_date || full.created_at.slice(0, 10));
      setEditPayStatus(full.payment_status);
      setEditNote(full.note || '');
      const costs: Record<string, string> = {};
      for (const it of full.items || []) {
        costs[it.id] = digitsOnly(String(it.unit_cost));
      }
      setEditItemCosts(costs);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể mở form sửa phiếu.', 'error');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRec) return;
    if (editReceiptDate > todayLocalStr()) {
      showToast('Ngày nhập/xuất không được lớn hơn ngày hiện tại.', 'warning');
      return;
    }
    const itemUpdates = (editRec.items || []).map((it) => ({
      id: it.id,
      unit_cost: parseFormattedInt(editItemCosts[it.id] || '0'),
    }));
    if (editRec.kind === 'import' && itemUpdates.some((x) => x.unit_cost <= 0)) {
      showToast('Đơn giá nhập kho phải lớn hơn 0 đ.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await warehouseApi.updateReceipt(editRec.id, {
        supplier_name: editSupplier.trim(),
        receipt_date: editReceiptDate,
        payment_status: editRec.kind === 'import' ? editPayStatus : undefined,
        note: editNote.trim() || null,
        items: itemUpdates,
      });
      showToast(`Đã cập nhật phiếu ${editRec.receipt_code} thành công.`, 'success');
      setEditRec(null);
      await load();
      onStockMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật phiếu kho.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="warehouse-receipts-tab">
      <div className="adm-toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', flex: 1 }}>
          <div className="adm-search-wrap" style={{ minWidth: 220 }}>
            <span className="adm-search-icon">
              <Search className="vfit-svg-visible" size={15} />
            </span>
            <input
              type="text"
              className="adm-input"
              placeholder="Tìm mã phiếu, NCC, mã lô, hoặc ngày (23/12, 23.12)..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className="adm-select"
            value={kindFilter}
            onChange={(e) => {
              setKindFilter(e.target.value as WarehouseReceiptKind | '');
              setPage(1);
            }}
          >
            <option value="">Tất cả loại phiếu</option>
            <option value="import">Phiếu nhập lô (PN)</option>
            <option value="export">Phiếu xuất kho (PX)</option>
          </select>
          <select
            className="adm-select"
            value={payFilter}
            onChange={(e) => {
              setPayFilter(e.target.value as WarehousePaymentStatus | '');
              setPage(1);
            }}
          >
            <option value="">Tất cả thanh toán</option>
            <option value="paid">Đã thanh toán</option>
            <option value="unpaid">Công nợ NCC</option>
          </select>
        </div>

        <div className="adm-actions">
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="vfit-svg-visible" size={14} />
          </button>
          {canWrite ? (
            <>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => void openExcelModal('import')}
              >
                <FileSpreadsheet className="vfit-svg-visible" size={14} />
                <span>Nhập / Xuất Excel</span>
              </button>
              <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={() => void openCreateModal('import')}>
                <ArrowDownLeft className="vfit-svg-visible" size={14} />
                <span>Tạo phiếu nhập</span>
              </button>
              <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void openCreateModal('export')}>
                <ArrowUpRight className="vfit-svg-visible" size={14} />
                <span>Tạo phiếu xuất</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="adm-empty-box">Đang tải danh sách phiếu nhập/xuất…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Chưa có phiếu nhập/xuất kho nào. Bấm &ldquo;Tạo phiếu nhập&rdquo; hoặc &ldquo;Nhập nhanh Excel&rdquo;.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Mã phiếu</th>
                <th>Loại</th>
                <th>Nhà cung cấp / Đối tượng</th>
                <th>Mã lô</th>
                <th>Tổng SL</th>
                <th>Tổng giá trị</th>
                <th>Thanh toán NCC</th>
                <th>Ngày nhập</th>
                <th>Ngày tạo</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong style={{ color: '#0f172a' }}>{r.receipt_code}</strong>
                  </td>
                  <td>
                    <span className={`adm-tag ${r.kind === 'import' ? 'ok' : 'fail'}`}>
                      {r.kind === 'import' ? 'Nhập kho' : 'Xuất kho'}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.82rem', color: '#334155' }}>{r.supplier_name}</td>
                  <td style={{ fontSize: '0.78rem', color: '#64748b' }}>{r.batch_code || '—'}</td>
                  <td className="tabular-nums">
                    <strong>{r.total_quantity}</strong>
                  </td>
                  <td className="tabular-nums">
                    <strong>{formatMoney(r.total_cost)}</strong>
                  </td>
                  <td>
                    {r.kind === 'import' ? (
                      <span className={`adm-tag ${r.payment_status === 'paid' ? 'ok' : 'warn'}`}>
                        {r.payment_status === 'paid' ? 'Đã thanh toán' : 'Công nợ'}
                      </span>
                    ) : (
                      <span className="adm-tag neutral">Nội bộ</span>
                    )}
                  </td>
                  <td style={{ fontSize: '0.78rem', color: '#0f172a', fontWeight: 500, whiteSpace: 'nowrap' }}>
                    {formatDateOnly(r.receipt_date)}
                  </td>
                  <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                    {new Date(r.created_at).toLocaleDateString('vi-VN')}
                  </td>
                  <td>
                    <div className="adm-actions">
                      {canWrite ? (
                        <button type="button" className="adm-icon-btn" onClick={() => void openEdit(r)} title="Sửa phiếu kho & đơn giá">
                          <Edit3 className="vfit-svg-visible" size={15} />
                        </button>
                      ) : null}
                      {canWrite && r.kind === 'import' && r.payment_status === 'unpaid' ? (
                        <button
                          type="button"
                          className="adm-icon-btn success"
                          disabled={busyId === r.id}
                          onClick={() => void handleMarkPaid(r)}
                          title="Xác nhận đã thanh toán công nợ NCC"
                        >
                          <CheckCircle2 className="vfit-svg-visible" size={15} />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} testId="warehouse-receipts-pagination" />

      {/* Edit Receipt Modal */}
      {editRec ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditRec(null);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 660 }}>
            <div className="adm-modal-head">
              <h3>Sửa phiếu {editRec.receipt_code}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setEditRec(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">Nhà cung cấp / Đối tượng</label>
                  <input className="ds-input" required value={editSupplier} onChange={(e) => setEditSupplier(e.target.value)} />
                </div>
                <div className="ds-field">
                  <label className="ds-label">{editRec.kind === 'import' ? 'Ngày nhập kho (dd/mm/yyyy) *' : 'Ngày xuất kho (dd/mm/yyyy) *'}</label>
                  <VnDateInput required max={todayLocalStr()} value={editReceiptDate} onChange={setEditReceiptDate} />
                </div>
              </div>
              {editRec.kind === 'import' ? (
                <div className="ds-field">
                  <label className="ds-label">Thanh toán NCC</label>
                  <select className="ds-select" value={editPayStatus} onChange={(e) => setEditPayStatus(e.target.value as WarehousePaymentStatus)}>
                    <option value="paid">Đã thanh toán</option>
                    <option value="unpaid">Công nợ NCC</option>
                  </select>
                </div>
              ) : null}
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Sản phẩm & SKU</th>
                      <th>SL</th>
                      <th>Đơn giá vốn (₫)</th>
                      <th>Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(editRec.items || []).map((it) => {
                      const uc = parseFormattedInt(editItemCosts[it.id] || '0');
                      return (
                        <tr key={it.id}>
                          <td style={{ textAlign: 'left', fontSize: '0.8rem' }}>
                            <strong>{it.product_name}</strong> ({it.size}/{it.color})
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}><code>{it.sku}</code></div>
                          </td>
                          <td className="tabular-nums"><strong>{it.quantity}</strong></td>
                          <td style={{ width: 150 }}>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="ds-input"
                              value={formatThousands(editItemCosts[it.id] || '')}
                              onChange={(e) =>
                                setEditItemCosts((prev) => ({ ...prev, [it.id]: digitsOnly(e.target.value) }))
                              }
                            />
                          </td>
                          <td className="tabular-nums"><strong>{formatMoney(String(it.quantity * uc))}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="ds-field">
                <label className="ds-label">Ghi chú</label>
                <textarea className="ds-input" rows={2} value={editNote} onChange={(e) => setEditNote(e.target.value)} />
              </div>
              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setEditRec(null)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={saving}>
                  {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Manual Create Receipt Modal */}
      {createKind ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateKind(null);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 780 }}>
            <div className="adm-modal-head">
              <h3>{createKind === 'import' ? 'Tạo Phiếu Nhập Lô Hàng (PN)' : 'Tạo Phiếu Xuất Kho (PX)'}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setCreateKind(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateManual(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">{createKind === 'import' ? 'Nhà cung cấp / Xưởng may *' : 'Tên người nhận / Khách sỉ *'}</label>
                  <input className="ds-input" required placeholder={createKind === 'import' ? 'VD: Xưởng May Coolmate' : 'VD: Nguyễn Văn A / Shop đối tác'} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
                </div>
                <div className="ds-field">
                  <label className="ds-label">{createKind === 'import' ? 'Ngày nhập kho (dd/mm/yyyy) *' : 'Ngày xuất kho (dd/mm/yyyy) *'}</label>
                  <VnDateInput required max={todayLocalStr()} value={receiptDate} onChange={setReceiptDate} />
                </div>
              </div>

              {createKind === 'import' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div className="ds-field">
                    <label className="ds-label">Thanh toán nhà cung cấp</label>
                    <select className="ds-select" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as WarehousePaymentStatus)}>
                      <option value="paid">Đã thanh toán ngay</option>
                      <option value="unpaid">Ghi công nợ NCC</option>
                    </select>
                  </div>
                  <div className="ds-field">
                    <label className="ds-label">Ghi chú</label>
                    <input className="ds-input" placeholder="Ghi chú nhập lô..." value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div className="ds-field">
                      <label className="ds-label">Số điện thoại người nhận</label>
                      <input className="ds-input" placeholder="VD: 0901234567" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} />
                    </div>
                    <div className="ds-field">
                      <label className="ds-label">Email người nhận</label>
                      <input type="email" className="ds-input" placeholder="VD: khachsi@gmail.com" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} />
                    </div>
                  </div>
                  <div className="ds-field">
                    <label className="ds-label">Địa chỉ giao / nhận hàng *</label>
                    <input className="ds-input" required placeholder="VD: 123 Lê Lợi, Q.1, TP.HCM" value={recipientAddress} onChange={(e) => setRecipientAddress(e.target.value)} />
                  </div>
                  <div className="ds-field">
                    <label className="ds-label">Ghi chú xuất kho</label>
                    <input className="ds-input" placeholder="VD: Xuất đơn sỉ, xuất đại lý... (tự động tạo Đơn hàng & tính vào Doanh thu)" value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                </>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <strong style={{ fontSize: '0.84rem', color: '#0f172a' }}>
                    {createKind === 'import' ? 'Sản phẩm nhập kho' : 'Sản phẩm xuất kho'} ({importProducts.length} sản phẩm · {importProducts.reduce((s, p) => s + p.variants.length, 0)} dòng SKU)
                  </strong>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    onClick={() => setImportProducts((prev) => [...prev, makeEmptyImportProduct()])}
                  >
                    <Plus size={13} className="vfit-svg-visible" />
                    <span>Thêm sản phẩm</span>
                  </button>
                </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', maxHeight: 330, overflowY: 'auto', paddingRight: '0.15rem' }}>
                    {importProducts.map((pb, pIdx) => {
                      const matchedProd = pb.product_id ? excelCatalog.find((x) => x.id === pb.product_id) : null;
                      const sizeOptions = Array.from(new Set([...(matchedProd?.available_sizes || []), ...STANDARD_SIZES]));
                      const colorOptions = Array.from(
                        new Set([
                          ...((matchedProd?.colors || []).map((c) => c.name).filter(Boolean)),
                          ...STANDARD_COLORS,
                        ]),
                      );
                      const filteredCatalog = excelCatalog.filter((p) => {
                        const q = normalizeVi(pb.product_name.trim());
                        if (!q) return true;
                        return normalizeVi(p.name).includes(q) || normalizeVi(p.brand).includes(q);
                      });

                      return (
                        <div
                          key={pb.key}
                          style={{
                            padding: '0.7rem 0.8rem',
                            borderRadius: 10,
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.55rem',
                          }}
                        >
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <div style={{ position: 'relative', flex: 1 }}>
                              <input
                                type="text"
                                className="ds-input"
                                required
                                placeholder="Chọn sản phẩm có sẵn hoặc nhập tên sản phẩm mới..."
                                value={pb.product_name}
                                onFocus={() =>
                                  setImportProducts((prev) =>
                                    prev.map((it, i) => (i === pIdx ? { ...it, searchOpen: true } : { ...it, searchOpen: false })),
                                  )
                                }
                                onBlur={() =>
                                  window.setTimeout(
                                    () =>
                                      setImportProducts((prev) =>
                                        prev.map((it, i) => (i === pIdx ? { ...it, searchOpen: false } : it)),
                                      ),
                                    160,
                                  )
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const exact = excelCatalog.find((p) => p.name.toLowerCase() === val.trim().toLowerCase());
                                  setImportProducts((prev) =>
                                    prev.map((it, i) =>
                                      i === pIdx
                                        ? { ...it, product_name: val, product_id: exact ? exact.id : null, searchOpen: true }
                                        : it,
                                    ),
                                  );
                                }}
                              />
                              {pb.searchOpen && filteredCatalog.length > 0 ? (
                                <div
                                  style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: 0,
                                    right: 0,
                                    maxHeight: 160,
                                    overflowY: 'auto',
                                    background: '#ffffff',
                                    border: '1px solid #cbd5e1',
                                    borderRadius: 8,
                                    boxShadow: '0 8px 20px rgba(15,23,42,0.12)',
                                    zIndex: 30,
                                    marginTop: 3,
                                  }}
                                >
                                  {filteredCatalog.slice(0, 12).map((p) => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onMouseDown={(ev) => {
                                        ev.preventDefault();
                                        const defaultSz = p.available_sizes?.[0] || 'M';
                                        const defaultClr = p.colors?.[0]?.name || 'Đen';
                                        setImportProducts((prev) =>
                                          prev.map((it, i) =>
                                            i === pIdx
                                              ? {
                                                  ...it,
                                                  product_id: p.id,
                                                  product_name: p.name,
                                                  searchOpen: false,
                                                  variants: it.variants.map((v, vi) =>
                                                    vi === 0 && !v.customSize && !v.customColor
                                                      ? { ...v, size: defaultSz, color: defaultClr }
                                                      : v,
                                                  ),
                                                }
                                              : it,
                                          ),
                                        );
                                      }}
                                      style={{
                                        width: '100%',
                                        textAlign: 'left',
                                        padding: '0.42rem 0.65rem',
                                        border: 'none',
                                        borderBottom: '1px solid #f1f5f9',
                                        background: pb.product_id === p.id ? '#eff6ff' : '#ffffff',
                                        fontSize: '0.79rem',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                      }}
                                    >
                                      <span style={{ fontWeight: 500, color: '#0f172a' }}>{p.name}</span>
                                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{p.brand}</span>
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                            <span className={`adm-tag ${pb.product_id ? 'ok' : 'warn'}`} style={{ whiteSpace: 'nowrap' }}>
                              {pb.product_id ? 'Có sẵn' : 'SP mới'}
                            </span>
                            <button
                              type="button"
                              className="adm-icon-btn danger"
                              disabled={importProducts.length <= 1}
                              onClick={() => setImportProducts((prev) => prev.filter((_, i) => i !== pIdx))}
                              title="Xóa sản phẩm này"
                            >
                              <Trash2 size={14} className="vfit-svg-visible" />
                            </button>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 0.75fr 1fr auto', gap: '0.4rem', fontSize: '0.72rem', fontWeight: 600, color: '#64748b', padding: '0 0.1rem' }}>
                              <span>Size *</span>
                              <span>Màu sắc *</span>
                              <span>Số lượng *</span>
                              <span>{createKind === 'import' ? 'Giá vốn (₫) *' : 'Đơn giá xuất (₫) *'}</span>
                              <span style={{ width: 28 }} />
                            </div>
                            {pb.variants.map((v, vIdx) => (
                              <div key={vIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 0.75fr 1fr auto', gap: '0.4rem', alignItems: 'center' }}>
                                {v.customSize ? (
                                  <div style={{ display: 'flex', gap: '0.2rem' }}>
                                    <input
                                      type="text"
                                      className="ds-input"
                                      required
                                      placeholder="Size mới"
                                      value={v.size}
                                      onChange={(e) =>
                                        setImportProducts((prev) =>
                                          prev.map((it, i) =>
                                            i === pIdx
                                              ? {
                                                  ...it,
                                                  variants: it.variants.map((vr, j) => (j === vIdx ? { ...vr, size: e.target.value } : vr)),
                                                }
                                              : it,
                                          ),
                                        )
                                      }
                                      style={{ padding: '0.35rem 0.45rem', fontSize: '0.8rem' }}
                                    />
                                    <button
                                      type="button"
                                      className="adm-icon-btn"
                                      style={{ width: 28, height: 32 }}
                                      title="Quay lại chọn Size"
                                      onClick={() =>
                                        setImportProducts((prev) =>
                                          prev.map((it, i) =>
                                            i === pIdx
                                              ? {
                                                  ...it,
                                                  variants: it.variants.map((vr, j) =>
                                                    j === vIdx ? { ...vr, customSize: false, size: sizeOptions[0] || 'M' } : vr,
                                                  ),
                                                }
                                              : it,
                                          ),
                                        )
                                      }
                                    >
                                      <X size={12} className="vfit-svg-visible" />
                                    </button>
                                  </div>
                                ) : (
                                  <select
                                    className="ds-select"
                                    value={v.size}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setImportProducts((prev) =>
                                        prev.map((it, i) =>
                                          i === pIdx
                                            ? {
                                                ...it,
                                                variants: it.variants.map((vr, j) =>
                                                  j === vIdx
                                                    ? val === '__NEW__'
                                                      ? { ...vr, customSize: true, size: '' }
                                                      : { ...vr, size: val }
                                                    : vr,
                                                ),
                                              }
                                            : it,
                                        ),
                                      );
                                    }}
                                  >
                                    {Array.from(new Set([v.size, ...sizeOptions].filter(Boolean))).map((sz) => (
                                      <option key={sz} value={sz}>
                                        {sz}
                                      </option>
                                    ))}
                                    <option value="__NEW__">+ Nhập size mới…</option>
                                  </select>
                                )}

                                {v.customColor ? (
                                  <div style={{ display: 'flex', gap: '0.2rem' }}>
                                    <input
                                      type="text"
                                      className="ds-input"
                                      required
                                      placeholder="Màu mới"
                                      value={v.color}
                                      onChange={(e) =>
                                        setImportProducts((prev) =>
                                          prev.map((it, i) =>
                                            i === pIdx
                                              ? {
                                                  ...it,
                                                  variants: it.variants.map((vr, j) => (j === vIdx ? { ...vr, color: e.target.value } : vr)),
                                                }
                                              : it,
                                          ),
                                        )
                                      }
                                      style={{ padding: '0.35rem 0.45rem', fontSize: '0.8rem' }}
                                    />
                                    <button
                                      type="button"
                                      className="adm-icon-btn"
                                      style={{ width: 28, height: 32 }}
                                      title="Quay lại chọn Màu"
                                      onClick={() =>
                                        setImportProducts((prev) =>
                                          prev.map((it, i) =>
                                            i === pIdx
                                              ? {
                                                  ...it,
                                                  variants: it.variants.map((vr, j) =>
                                                    j === vIdx ? { ...vr, customColor: false, color: colorOptions[0] || 'Đen' } : vr,
                                                  ),
                                                }
                                              : it,
                                          ),
                                        )
                                      }
                                    >
                                      <X size={12} className="vfit-svg-visible" />
                                    </button>
                                  </div>
                                ) : (
                                  <select
                                    className="ds-select"
                                    value={v.color}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setImportProducts((prev) =>
                                        prev.map((it, i) =>
                                          i === pIdx
                                            ? {
                                                ...it,
                                                variants: it.variants.map((vr, j) =>
                                                  j === vIdx
                                                    ? val === '__NEW__'
                                                      ? { ...vr, customColor: true, color: '' }
                                                      : { ...vr, color: val }
                                                    : vr,
                                                ),
                                              }
                                            : it,
                                        ),
                                      );
                                    }}
                                  >
                                    {Array.from(new Set([v.color, ...colorOptions].filter(Boolean))).map((clr) => (
                                      <option key={clr} value={clr}>
                                        {clr}
                                      </option>
                                    ))}
                                    <option value="__NEW__">+ Nhập màu mới…</option>
                                  </select>
                                )}

                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="ds-input"
                                  required
                                  placeholder="SL (>0)"
                                  value={formatThousands(v.quantity)}
                                  onChange={(e) => {
                                    const clean = digitsOnly(e.target.value);
                                    setImportProducts((prev) =>
                                      prev.map((it, i) =>
                                        i === pIdx
                                          ? {
                                              ...it,
                                              variants: it.variants.map((vr, j) => (j === vIdx ? { ...vr, quantity: clean } : vr)),
                                            }
                                          : it,
                                      ),
                                    );
                                  }}
                                />

                                <input
                                  type="text"
                                  inputMode="numeric"
                                  className="ds-input"
                                  required
                                  placeholder={createKind === 'import' ? 'Giá vốn (₫) *' : 'Đơn giá xuất (₫) *'}
                                  value={formatThousands(v.unit_cost)}
                                  onChange={(e) => {
                                    const clean = digitsOnly(e.target.value);
                                    setImportProducts((prev) =>
                                      prev.map((it, i) =>
                                        i === pIdx
                                          ? {
                                              ...it,
                                              variants: it.variants.map((vr, j) => (j === vIdx ? { ...vr, unit_cost: clean } : vr)),
                                            }
                                          : it,
                                      ),
                                    );
                                  }}
                                />

                                <button
                                  type="button"
                                  className="adm-icon-btn danger"
                                  disabled={pb.variants.length <= 1}
                                  onClick={() =>
                                    setImportProducts((prev) =>
                                      prev.map((it, i) =>
                                        i === pIdx ? { ...it, variants: it.variants.filter((_, j) => j !== vIdx) } : it,
                                      ),
                                    )
                                  }
                                  title="Xóa dòng Size/Màu"
                                >
                                  <Trash2 size={13} className="vfit-svg-visible" />
                                </button>
                              </div>
                            ))}
                          </div>

                          <div>
                            <button
                              type="button"
                              className="ds-btn ds-btn--secondary ds-btn--sm"
                              style={{ padding: '0.24rem 0.6rem', fontSize: '0.75rem' }}
                              onClick={() => {
                                const last = pb.variants[pb.variants.length - 1];
                                const nextSz = sizeOptions.find((s) => !pb.variants.some((vr) => vr.size === s)) || last?.size || 'L';
                                setImportProducts((prev) =>
                                  prev.map((it, i) =>
                                    i === pIdx
                                      ? {
                                          ...it,
                                          variants: [
                                            ...it.variants,
                                            {
                                              size: nextSz,
                                              customSize: false,
                                              color: last?.color || colorOptions[0] || 'Đen',
                                              customColor: false,
                                              quantity: last?.quantity || '10',
                                              unit_cost: last?.unit_cost || '',
                                            },
                                          ],
                                        }
                                      : it,
                                  ),
                                );
                              }}
                            >
                              <Plus size={12} className="vfit-svg-visible" />
                              <span>Thêm Size / Màu</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#334155', marginTop: '0.55rem', padding: '0.45rem 0.65rem', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <span>
                      Tổng SL:{' '}
                      <strong>
                        {importProducts
                          .reduce((s, p) => s + p.variants.reduce((sv, v) => sv + parseFormattedInt(v.quantity), 0), 0)
                          .toLocaleString('vi-VN')}
                      </strong>{' '}
                      sp
                    </span>
                    <span>
                      Tổng tiền:{' '}
                      <strong style={{ color: '#0f172a' }}>
                        {formatMoney(
                          String(
                            importProducts.reduce(
                              (s, p) =>
                                s + p.variants.reduce((sv, v) => sv + parseFormattedInt(v.quantity) * parseFormattedInt(v.unit_cost), 0),
                              0,
                            ),
                          ),
                        )}
                      </strong>
                    </span>
                  </div>
                </div>

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setCreateKind(null)}>
                  Hủy
                </button>
                <button
                  type="submit"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={saving || importProducts.length === 0}
                >
                  {saving ? 'Đang lưu…' : createKind === 'import' ? 'Xác nhận nhập kho' : 'Xác nhận xuất kho & tạo đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Excel Batch Import / Export Modal with Preview */}
      {excelOpen ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExcelOpen(false);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 740 }}>
            <div className="adm-modal-head">
              <h3>{excelMode === 'export' ? 'Xuất kho nhanh bằng Excel (.xlsx)' : 'Nhập lô hàng nhanh bằng Excel (.xlsx)'}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setExcelOpen(false)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleConfirmExcelImport(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <button
                  type="button"
                  className={`ds-btn ds-btn--sm ${excelMode === 'import' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                  onClick={() => {
                    setExcelMode('import');
                    setExcelPreview(null);
                  }}
                >
                  Nhập kho Excel (PN)
                </button>
                <button
                  type="button"
                  className={`ds-btn ds-btn--sm ${excelMode === 'export' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                  onClick={() => {
                    setExcelMode('export');
                    setIncludeExisting(true);
                    setIncludeNew(false);
                    setExcelPreview(null);
                  }}
                >
                  Xuất kho Excel (PX · Tính doanh thu)
                </button>
              </div>

              <div style={{ padding: '0.9rem 1rem', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ fontSize: '0.82rem', color: '#0f172a' }}>
                    <strong>Bước 1:</strong>{' '}
                    {excelMode === 'export'
                      ? 'Sinh file mẫu Xuất kho (có sẵn tồn kho, cột Ngày xuất, Người nhận, SĐT, Địa chỉ).'
                      : 'Cấu hình file mẫu Nhập kho (mỗi sản phẩm chọn riêng Size & Màu; tự tra hoặc tự sinh SKU duy nhất).'}
                  </div>
                  <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={() => void handleDownloadTemplate()}>
                    <Download size={14} className="vfit-svg-visible" />
                    <span>{excelMode === 'export' ? 'Sinh & Tải file Xuất kho' : 'Sinh & Tải file Nhập kho'}</span>
                  </button>
                </div>

                {excelMode === 'import' ? (
                  <div style={{ display: 'flex', gap: '1.1rem', flexWrap: 'wrap', alignItems: 'center', padding: '0.45rem 0.65rem', borderRadius: 8, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="checkbox" checked={includeExisting} onChange={(e) => setIncludeExisting(e.target.checked)} />
                      <span>Nhập thêm (sản phẩm có sẵn)</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="checkbox" checked={includeNew} onChange={(e) => setIncludeNew(e.target.checked)} />
                      <span>Nhập mới (sinh dòng SKU mới)</span>
                    </label>
                    {includeNew ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span style={{ fontSize: '0.75rem', color: '#475569' }}>Số dòng SKU mới:</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          className="ds-input"
                          style={{ width: 70, padding: '0.2rem 0.45rem', fontSize: '0.78rem' }}
                          value={formatThousands(newSkuCount)}
                          onChange={(e) => setNewSkuCount(digitsOnly(e.target.value))}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                    <div className="ds-field">
                      <label className="ds-label">SĐT người nhận</label>
                      <input className="ds-input" placeholder="VD: 0901234567" value={excelRecipientPhone} onChange={(e) => setExcelRecipientPhone(e.target.value)} />
                    </div>
                    <div className="ds-field">
                      <label className="ds-label">Email người nhận</label>
                      <input type="email" className="ds-input" placeholder="VD: khachsi@gmail.com" value={excelRecipientEmail} onChange={(e) => setExcelRecipientEmail(e.target.value)} />
                    </div>
                    <div className="ds-field" style={{ gridColumn: '1 / -1' }}>
                      <label className="ds-label">Địa chỉ nhận hàng *</label>
                      <input className="ds-input" placeholder="VD: 123 Lê Lợi, Q.1, TP.HCM" value={excelRecipientAddress} onChange={(e) => setExcelRecipientAddress(e.target.value)} />
                    </div>
                  </div>
                )}

                {askSkuCountOpen ? (
                  <div style={{ padding: '0.65rem 0.85rem', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8rem' }}>
                    <span>Bạn chưa chọn sản phẩm nào. Nhập số lượng dòng SKU muốn sinh file mẫu:</span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="ds-input"
                        style={{ width: 70, padding: '0.2rem 0.45rem', fontSize: '0.8rem' }}
                        value={formatThousands(askSkuCountVal)}
                        onChange={(e) => setAskSkuCountVal(digitsOnly(e.target.value))}
                      />
                      <button
                        type="button"
                        className="ds-btn ds-btn--primary ds-btn--sm"
                        onClick={() => {
                          const cnt = parseFormattedInt(askSkuCountVal);
                          if (cnt <= 0) {
                            showToast('Số lượng SKU phải > 0.', 'warning');
                            return;
                          }
                          void triggerDownloadTemplate({ selections: [], incExisting: false, incNew: true, newCount: cnt });
                        }}
                      >
                        Sinh {parseFormattedInt(askSkuCountVal) || 0} dòng
                      </button>
                      <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setAskSkuCountOpen(false)}>
                        Đóng
                      </button>
                    </div>
                  </div>
                ) : null}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  <div className="ds-field">
                    <label className="ds-label">Ngày nhập (dd/mm/yyyy) *</label>
                    <VnDateInput required max={todayLocalStr()} value={excelReceiptDate} onChange={setExcelReceiptDate} />
                  </div>
                  <div className="ds-field">
                    <label className="ds-label">Nguồn nhập / Nhà cung cấp</label>
                    <input className="ds-input" placeholder="VD: Xưởng May Coolmate" value={excelSupplier} onChange={(e) => setExcelSupplier(e.target.value)} />
                  </div>
                </div>

                {/* Per-product searchable select + independent Size & Color picker */}
                {includeExisting ? (
                  <div style={{ padding: '0.75rem', borderRadius: 8, background: '#ffffff', border: '1px solid #cbd5e1', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div className="ds-field" style={{ position: 'relative' }}>
                      <label className="ds-label">Tìm & chọn sản phẩm (hỗ trợ gõ không dấu realtime)</label>
                      <input
                        className="ds-input"
                        placeholder="Gõ tên sản phẩm (VD: ao so mi, quan jeans)..."
                        value={prodSearch}
                        onFocus={() => setProdDropdownOpen(true)}
                        onChange={(e) => {
                          setProdSearch(e.target.value);
                          setProdDropdownOpen(true);
                        }}
                      />
                      {prodDropdownOpen ? (
                        <div
                          style={{
                            position: 'absolute',
                            top: '100%',
                            left: 0,
                            right: 0,
                            maxHeight: 170,
                            overflowY: 'auto',
                            background: '#ffffff',
                            border: '1px solid #cbd5e1',
                            borderRadius: 8,
                            boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
                            zIndex: 20,
                            marginTop: 4,
                          }}
                        >
                          {excelCatalog
                            .filter((p) => {
                              const q = normalizeVi(prodSearch.trim());
                              if (!q) return true;
                              return normalizeVi(p.name).includes(q) || normalizeVi(p.brand).includes(q) || normalizeVi(p.id).includes(q);
                            })
                            .map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setActiveProduct(p);
                                  setProdSearch(p.name);
                                  setProdDropdownOpen(false);
                                  setActiveSizes([]);
                                  setActiveColors([]);
                                }}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '0.45rem 0.65rem',
                                  border: 'none',
                                  borderBottom: '1px solid #f1f5f9',
                                  background: activeProduct?.id === p.id ? '#eff6ff' : '#ffffff',
                                  fontSize: '0.8rem',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                }}
                              >
                                <span style={{ fontWeight: 500, color: '#0f172a' }}>{p.name}</span>
                                <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{p.brand}</span>
                              </button>
                            ))}
                        </div>
                      ) : null}
                    </div>

                    {activeProduct ? (
                      <div style={{ padding: '0.65rem', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1d4ed8' }}>
                          Chọn Size & Màu riêng cho: {activeProduct.name}
                        </div>
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 600 }}>Size *:</span>
                          {Array.from(new Set([...(activeProduct.available_sizes || []), ...activeSizes])).map((sz) => {
                            const on = activeSizes.includes(sz);
                            return (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setActiveSizes((prev) => (prev.includes(sz) ? prev.filter((x) => x !== sz) : [...prev, sz]))}
                                style={{
                                  padding: '0.16rem 0.48rem',
                                  borderRadius: 6,
                                  border: `1px solid ${on ? '#0f172a' : '#cbd5e1'}`,
                                  background: on ? '#0f172a' : '#ffffff',
                                  color: on ? '#ffffff' : '#334155',
                                  fontSize: '0.72rem',
                                  cursor: 'pointer',
                                }}
                              >
                                {sz}
                              </button>
                            );
                          })}
                          <input
                            className="ds-input"
                            style={{ width: 85, padding: '0.2rem 0.4rem', fontSize: '0.74rem' }}
                            placeholder="Size mới"
                            value={customSizeInput}
                            onChange={(e) => setCustomSizeInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="ds-btn ds-btn--secondary ds-btn--sm"
                            style={{ padding: '0.18rem 0.45rem', minHeight: 'auto', fontSize: '0.72rem' }}
                            onClick={() => {
                              const val = customSizeInput.trim().toUpperCase();
                              if (val && !activeSizes.includes(val)) setActiveSizes((prev) => [...prev, val]);
                              setCustomSizeInput('');
                            }}
                          >
                            + Size
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 600 }}>Màu *:</span>
                          {Array.from(
                            new Set([
                              ...((activeProduct.colors || []).map((c) => c.name).filter(Boolean)),
                              ...activeColors,
                            ]),
                          ).map((clr) => {
                            const on = activeColors.includes(clr);
                            return (
                              <button
                                key={clr}
                                type="button"
                                onClick={() => setActiveColors((prev) => (prev.includes(clr) ? prev.filter((x) => x !== clr) : [...prev, clr]))}
                                style={{
                                  padding: '0.16rem 0.48rem',
                                  borderRadius: 6,
                                  border: `1px solid ${on ? '#0f172a' : '#cbd5e1'}`,
                                  background: on ? '#0f172a' : '#ffffff',
                                  color: on ? '#ffffff' : '#334155',
                                  fontSize: '0.72rem',
                                  cursor: 'pointer',
                                }}
                              >
                                {clr}
                              </button>
                            );
                          })}
                          <input
                            className="ds-input"
                            style={{ width: 95, padding: '0.2rem 0.4rem', fontSize: '0.74rem' }}
                            placeholder="Màu mới"
                            value={customColorInput}
                            onChange={(e) => setCustomColorInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="ds-btn ds-btn--secondary ds-btn--sm"
                            style={{ padding: '0.18rem 0.45rem', minHeight: 'auto', fontSize: '0.72rem' }}
                            onClick={() => {
                              const val = customColorInput.trim();
                              if (val && !activeColors.includes(val)) setActiveColors((prev) => [...prev, val]);
                              setCustomColorInput('');
                            }}
                          >
                            + Màu
                          </button>
                        </div>

                        <div>
                          <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={handleAddProductSelection}>
                            <Plus size={13} className="vfit-svg-visible" />
                            <span>Thêm sản phẩm này vào file Excel ({activeSizes.length * activeColors.length} SKU)</span>
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {tplSelections.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0f172a' }}>
                          Danh sách sản phẩm sẽ sinh vào Excel ({tplSelections.length} sản phẩm ·{' '}
                          {tplSelections.reduce((s, e) => s + e.sizes.length * e.colors.length, 0)} dòng SKU):
                        </div>
                        {tplSelections.map((entry) => (
                          <div
                            key={entry.product_id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.5rem',
                              padding: '0.4rem 0.6rem',
                              borderRadius: 7,
                              background: '#eff6ff',
                              border: '1px solid #bfdbfe',
                              fontSize: '0.76rem',
                            }}
                          >
                            <div>
                              <strong style={{ color: '#0f172a' }}>{entry.product_name}</strong> · Size:{' '}
                              <strong>{entry.sizes.join(', ')}</strong> · Màu: <strong>{entry.colors.join(', ')}</strong>
                            </div>
                            <button
                              type="button"
                              className="adm-icon-btn danger"
                              style={{ width: 24, height: 24 }}
                              onClick={() => setTplSelections((prev) => prev.filter((x) => x.product_id !== entry.product_id))}
                              title="Gỡ sản phẩm này"
                            >
                              <X size={12} className="vfit-svg-visible" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Larger full-width Notes textarea at the bottom of Step 1 */}
                <div className="ds-field">
                  <label className="ds-label">Ghi chú lô nhập</label>
                  <textarea
                    className="ds-input"
                    rows={3}
                    placeholder="Ghi chú chi tiết về lô hàng nhập, hóa đơn chứng từ, điều kiện bảo quản..."
                    value={excelNote}
                    onChange={(e) => setExcelNote(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ padding: '0.8rem 1rem', borderRadius: 10, background: '#eff6ff', border: '1px dashed #93c5fd', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ fontSize: '0.82rem', color: '#1e3a8a' }}>
                  <strong>Bước 2:</strong> Tải file Excel đã điền lên để hệ thống kiểm tra và xem trước (chưa cộng kho ngay).
                </div>
                <label className="ds-btn ds-btn--primary ds-btn--sm" style={{ cursor: 'pointer' }}>
                  <Upload size={14} className="vfit-svg-visible" />
                  <span>{excelLoading ? 'Đang kiểm tra…' : 'Chọn file .xlsx'}</span>
                  <input
                    type="file"
                    accept=".xlsx"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadExcel(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {excelPreview ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
                    <span className="adm-tag ok">Hợp lệ: {excelPreview.valid_count} SKU ({excelPreview.total_quantity} sp)</span>
                    <span className="adm-tag info">Tổng tiền nhập: {formatMoney(excelPreview.total_cost)}</span>
                    {excelPreview.error_count > 0 ? (
                      <span className="adm-tag fail">Lỗi: {excelPreview.error_count} dòng</span>
                    ) : null}
                  </div>

                  {excelPreview.errors.length > 0 ? (
                    <div style={{ padding: '0.65rem 0.85rem', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', fontSize: '0.78rem', color: '#991b1b', maxHeight: 130, overflowY: 'auto' }}>
                      {excelPreview.errors.map((err, i) => (
                        <div key={i}>
                          • Dòng {err.row} ({err.sku || 'Trống'}): {err.message}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {excelPreview.valid_items.length > 0 ? (
                    <div className="adm-table-wrap" style={{ maxHeight: 170, overflowY: 'auto' }}>
                      <table className="adm-table">
                        <thead>
                          <tr>
                            <th>SKU</th>
                            <th>Sản phẩm</th>
                            <th>SL nhập</th>
                            <th>Giá vốn</th>
                            <th>Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {excelPreview.valid_items.map((it) => (
                            <tr key={`${it.row}-${it.sku}`}>
                              <td>
                                <code>{it.sku}</code>
                                {it.is_new_variant ? <span className="adm-tag warn" style={{ marginLeft: 4 }}>SKU mới</span> : null}
                              </td>
                              <td style={{ textAlign: 'left', fontSize: '0.8rem' }}>{it.product_name} ({it.size}/{it.color})</td>
                              <td className="tabular-nums"><strong>+{it.quantity}</strong></td>
                              <td className="tabular-nums">{formatMoney(it.unit_cost)}</td>
                              <td className="tabular-nums"><strong>{formatMoney(it.subtotal)}</strong></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  {excelPreview.can_import ? (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.65rem' }}>
                      <div className="ds-field">
                        <label className="ds-label">Nhà cung cấp *</label>
                        <input className="ds-input" required placeholder="Tên xưởng / NCC" value={excelSupplier} onChange={(e) => setExcelSupplier(e.target.value)} />
                      </div>
                      <div className="ds-field">
                        <label className="ds-label">Ngày nhập (dd/mm/yyyy) *</label>
                        <VnDateInput required max={todayLocalStr()} value={excelReceiptDate} onChange={setExcelReceiptDate} />
                      </div>
                      <div className="ds-field">
                        <label className="ds-label">Thanh toán</label>
                        <select className="ds-select" value={excelPayStatus} onChange={(e) => setExcelPayStatus(e.target.value as WarehousePaymentStatus)}>
                          <option value="paid">Đã thanh toán</option>
                          <option value="unpaid">Công nợ NCC</option>
                        </select>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setExcelOpen(false)}>
                  Đóng
                </button>
                <button
                  type="submit"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={saving || !excelPreview?.can_import || !excelSupplier.trim()}
                >
                  {saving ? 'Đang nhập kho…' : 'Bước 3: Xác nhận tạo Phiếu nhập'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
};

/* ============================================================================
 * 2. SỔ CÁI NHẬP – XUẤT KHO (UNIFIED AUDIT TRAIL)
 * ========================================================================== */
export const WarehouseLedgerTab: React.FC<{ onPageSync?: (page: number) => void }> = ({ onPageSync }) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<WarehouseLedgerItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState<number>(readInitialSubPage);
  const [source, setSource] = useState<Exclude<WarehouseLedgerSource, 'manual_adjust'> | ''>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await warehouseApi.listLedger({
        source: source || undefined,
        search: search.trim() || undefined,
        page,
        page_size: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải sổ cái kho.', 'error');
    } finally {
      setLoading(false);
    }
  }, [page, search, showToast, source]);

  useEffect(() => {
    void load();
    onPageSync?.(page);
  }, [load, onPageSync, page]);

  const handleExportCsv = () => {
    downloadCsv(
      `so-cai-kho-trang-${page}.csv`,
      ['Thời gian', 'SKU', 'Sản phẩm', 'Phân loại', 'Biến động', 'Tồn sau GD', 'Lý do', 'Người thực hiện'],
      items.map((it) => [
        new Date(it.created_at).toLocaleString('vi-VN'),
        it.sku,
        `${it.product_name} (${it.size}/${it.color})`,
        SOURCE_LABELS[it.source]?.label || it.source,
        String(it.quantity),
        String(it.balance_after),
        it.reason,
        it.actor_name,
      ]),
    );
  };

  return (
    <div data-testid="warehouse-ledger-tab">
      <div className="adm-toolbar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', flex: 1 }}>
          <div className="adm-search-wrap" style={{ minWidth: 220 }}>
            <span className="adm-search-icon">
              <Search className="vfit-svg-visible" size={15} />
            </span>
            <input
              type="text"
              className="adm-input"
              placeholder="Tìm SKU, sản phẩm, mã phiếu, hoặc ngày (23/12, 23.12)..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className="adm-select"
            value={source}
            onChange={(e) => {
              setSource(e.target.value as Exclude<WarehouseLedgerSource, 'manual_adjust'> | '');
              setPage(1);
            }}
          >
            <option value="">Tất cả nguồn biến động</option>
            <option value="import">Nhập lô kho</option>
            <option value="order_sale">Xuất bán đơn hàng</option>
            <option value="order_cancel">Hủy đơn hoàn kho</option>
            <option value="return_restock">Trả hàng nhập kho</option>
            <option value="export">Xuất kho thủ công</option>
          </select>
        </div>
        <div className="adm-actions">
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={handleExportCsv} disabled={items.length === 0}>
            <Download size={14} className="vfit-svg-visible" />
            <span>Xuất CSV</span>
          </button>
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className="vfit-svg-visible" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="adm-empty-box">Đang tải sổ cái nhập xuất…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Chưa có biến động tồn kho nào phù hợp.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>SKU & Sản phẩm</th>
                <th>Nguồn</th>
                <th>Biến động</th>
                <th>Tồn sau GD</th>
                <th>Chứng từ / Lý do</th>
                <th>Người thao tác</th>
                <th>Thời gian</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const meta = SOURCE_LABELS[it.source] || { label: it.source, cls: 'neutral' };
                return (
                  <tr key={it.id}>
                    <td>
                      <div className="adm-user-name">{it.product_name}</div>
                      <div className="adm-user-email">
                        <code>{it.sku}</code> · {it.size} / {it.color}
                      </div>
                    </td>
                    <td>
                      <span className={`adm-tag ${meta.cls}`}>{meta.label}</span>
                    </td>
                    <td className="tabular-nums">
                      <strong style={{ color: it.quantity > 0 ? '#15803d' : '#dc2626' }}>
                        {it.quantity > 0 ? `+${it.quantity}` : it.quantity}
                      </strong>
                    </td>
                    <td className="tabular-nums"><strong>{it.balance_after}</strong></td>
                    <td style={{ fontSize: '0.78rem', color: '#475569' }}>
                      {(() => {
                        const ordMatch = it.reason.match(/^order:([0-9a-f-]{8,}):/i);
                        if (ordMatch) {
                          const oid = ordMatch[1];
                          const labelCode = it.order_number || `#${oid.slice(0, 8).toUpperCase()}`;
                          const queryTarget = it.order_number ? `search=${encodeURIComponent(it.order_number)}` : `order=${encodeURIComponent(oid)}`;
                          return (
                            <a
                              href={`/admin/payments?${queryTarget}`}
                              style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'underline' }}
                              title={`Lọc đúng đơn hàng ${labelCode}`}
                            >
                              Đơn {labelCode}
                            </a>
                          );
                        }
                        return it.reason;
                      })()}
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#334155' }}>{it.actor_name}</td>
                    <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                      {new Date(it.created_at).toLocaleString('vi-VN')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} testId="warehouse-ledger-pagination" />
    </div>
  );
};

/* ============================================================================
 * 3. DÒNG TIỀN & GIÁ TRỊ KHO (CASHFLOW + 3 BẢNG HIỆU SUẤT SẢN PHẨM)
 * ========================================================================== */
const ANALYTICS_PAGE_SIZE = 7;

export const WarehouseCashflowTab: React.FC = () => {
  const { showToast } = useToast();
  const [timeFilter, setTimeFilter] = useState<TimeFilterState>(() => defaultTimeFilter('week'));
  const [fastestPage, setFastestPage] = useState(1);
  const [slowestPage, setSlowestPage] = useState(1);
  const [profitPage, setProfitPage] = useState(1);
  const [data, setData] = useState<WarehouseCashflowResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(
        await warehouseApi.getCashflow({
          ...toTimeQueryParams(timeFilter),
          fastest_page: fastestPage,
          slowest_page: slowestPage,
          profit_page: profitPage,
          table_page_size: ANALYTICS_PAGE_SIZE,
        }),
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải báo cáo dòng tiền kho.', 'error');
    } finally {
      setLoading(false);
    }
  }, [fastestPage, profitPage, showToast, slowestPage, timeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTimeChange = (next: TimeFilterState) => {
    setTimeFilter(next);
    setFastestPage(1);
    setSlowestPage(1);
    setProfitPage(1);
  };

  const series = data?.series || [];
  const maxVal = Math.max(
    1,
    ...series.map((s) => Math.max(Number(s.inflow || 0), Number(s.outflow || 0))),
  );
  const svgW = 960;
  const svgH = 248;
  const padX = 48;
  const padTop = 20;
  const padBottom = 34;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padTop - padBottom;

  const toCoords = (getter: (s: (typeof series)[number]) => number) =>
    series.map((s, idx) => {
      const x = padX + (series.length > 1 ? (idx / (series.length - 1)) * plotW : plotW / 2);
      const y = padTop + plotH - (getter(s) / maxVal) * plotH;
      return { x, y, s, val: getter(s) };
    });

  const inflowPts = toCoords((s) => Number(s.inflow || 0));
  const outflowPts = toCoords((s) => Number(s.outflow || 0));

  return (
    <div data-testid="warehouse-cashflow-tab" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <AdminTimeFilterBar
        state={timeFilter}
        onChange={handleTimeChange}
        periodLabel={data?.period_label}
        onRefresh={() => void load()}
        loading={loading}
      />

      {loading && !data ? (
        <div className="adm-empty-box">Đang tổng hợp dòng tiền kho…</div>
      ) : !data ? (
        <div className="adm-empty-box">Không có dữ liệu dòng tiền.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.85rem' }}>
            <div style={{ padding: '1rem', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                <TrendingUp size={14} color="#16a34a" className="vfit-svg-visible" />
                <span>Tiền thu bán hàng (Đã TT)</span>
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800, color: '#15803d', marginTop: '0.35rem' }}>
                {formatMoney(data.revenue_inflow)}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.2rem' }}>
                Lãi gộp ước tính: <strong>{formatSignedVnd(data.estimated_gross_profit)}</strong>
              </div>
            </div>

            <div style={{ padding: '1rem', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Wallet size={14} color="#2563eb" className="vfit-svg-visible" />
                <span>Tiền chi nhập kho (Đã trả)</span>
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800, color: '#1d4ed8', marginTop: '0.35rem' }}>
                {formatMoney(data.import_outflow_paid)}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#b45309', marginTop: '0.2rem' }}>
                Công nợ NCC chưa trả: <strong>{formatMoney(data.import_payable_unpaid)}</strong>
              </div>
            </div>

            <div style={{ padding: '1rem', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>Dòng tiền ròng (Thu - Chi nhập)</div>
              <div
                className="tabular-nums"
                style={{
                  fontSize: '1.25rem',
                  fontWeight: 800,
                  color: data.net_cashflow.startsWith('-') ? '#dc2626' : '#0f172a',
                  marginTop: '0.35rem',
                }}
              >
                {formatSignedVnd(data.net_cashflow)}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.2rem' }}>
                Xuất kho nội bộ / hao hụt: {formatMoney(data.export_loss_cost)}
              </div>
            </div>

            <div style={{ padding: '1rem', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b' }}>Giá trị hàng đang tồn kho</div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', marginTop: '0.35rem' }}>
                {formatMoney(data.inventory_valuation)}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.2rem' }}>
                Tổng <strong>{data.total_units_in_stock.toLocaleString('vi-VN')}</strong> sản phẩm đang lưu kho
              </div>
            </div>
          </div>

          <div style={{ padding: '1rem 1.15rem', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>
                Biểu đồ Dòng tiền ({data.period_label || data.period})
              </strong>
              <div style={{ display: 'flex', gap: '1rem', fontSize: '0.76rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#15803d', fontWeight: 600 }}>
                  <span style={{ width: 10, height: 3, background: '#16a34a', display: 'inline-block' }} /> Tiền thu bán hàng
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#1d4ed8', fontWeight: 600 }}>
                  <span style={{ width: 10, height: 3, background: '#2563eb', display: 'inline-block' }} /> Tiền chi nhập kho
                </span>
              </div>
            </div>
            <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: '100%', height: 'auto', maxHeight: 260, display: 'block' }}>
              <line x1={padX} y1={padTop + plotH} x2={svgW - padX} y2={padTop + plotH} stroke="#cbd5e1" strokeWidth="1" />
              <line x1={padX} y1={padTop + plotH / 2} x2={svgW - padX} y2={padTop + plotH / 2} stroke="#f1f5f9" strokeDasharray="4 4" />
              <line x1={padX} y1={padTop} x2={svgW - padX} y2={padTop} stroke="#f1f5f9" strokeDasharray="4 4" />
              {inflowPts.map((p) => (
                <line
                  key={`grid-${p.s.date}`}
                  x1={p.x}
                  y1={padTop}
                  x2={p.x}
                  y2={padTop + plotH}
                  stroke="#f8fafc"
                  strokeWidth="1"
                />
              ))}
              {series.length > 0 ? (
                <>
                  <polyline
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="2.5"
                    points={inflowPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                  />
                  <polyline
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2.5"
                    points={outflowPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                  />
                  {inflowPts.map((p) => (
                    <circle key={`in-${p.s.date}`} cx={p.x} cy={p.y} r="4.2" fill="#16a34a" stroke="#ffffff" strokeWidth="1.5">
                      <title>{`${p.s.label}: Thu ${formatMoney(p.s.inflow)}`}</title>
                    </circle>
                  ))}
                  {outflowPts.map((p) => (
                    <circle key={`out-${p.s.date}`} cx={p.x} cy={p.y} r="4.2" fill="#2563eb" stroke="#ffffff" strokeWidth="1.5">
                      <title>{`${p.s.label}: Chi nhập ${formatMoney(p.s.outflow)}`}</title>
                    </circle>
                  ))}
                  {inflowPts.map((p) => (
                    <text
                      key={`lbl-${p.s.date}`}
                      x={p.x}
                      y={svgH - 10}
                      textAnchor="middle"
                      fontSize="12"
                      fill="#64748b"
                    >
                      {p.s.label}
                    </text>
                  ))}
                </>
              ) : null}
            </svg>
          </div>

          {/* 3 Paginated Product Performance Tables (7 items/page) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Table 1: Fastest Sellout */}
            <div style={{ padding: '1rem 1.15rem', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ marginBottom: '0.65rem' }}>
                <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>
                  Mặt hàng bán chạy nhất (Thời gian nhập kho → Sold out ngắn nhất)
                </strong>
                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                  Ưu tiên các mặt hàng sold out nhanh nhất kể từ ngày nhập kho đầu tiên, tiếp theo theo số lượng bán trong kỳ.
                </div>
              </div>
              {!data.fastest_sellout || data.fastest_sellout.items.length === 0 ? (
                <div className="adm-empty-box">Chưa có dữ liệu bán hàng trong kỳ đã chọn.</div>
              ) : (
                <>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Sản phẩm</th>
                          <th>Ngày nhập đầu</th>
                          <th>Ngày Sold out</th>
                          <th>Thời gian bán hết</th>
                          <th>Đã bán (kỳ)</th>
                          <th>Doanh thu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.fastest_sellout.items.map((it) => (
                          <tr key={it.product_id}>
                            <td style={{ textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>{it.product_name}</td>
                            <td style={{ fontSize: '0.78rem', color: '#475569' }}>{formatDateOnly(it.first_import_date)}</td>
                            <td style={{ fontSize: '0.78rem', color: '#475569' }}>{formatDateOnly(it.sold_out_date)}</td>
                            <td>
                              {it.days_to_sell_out !== null ? (
                                <span className="adm-tag ok">
                                  Sold out sau {it.days_to_sell_out} ngày
                                </span>
                              ) : (
                                <span className="adm-tag neutral">Đang bán (còn {it.stock_quantity})</span>
                              )}
                            </td>
                            <td className="tabular-nums"><strong>{it.units_sold}</strong></td>
                            <td className="tabular-nums"><strong>{formatMoney(it.revenue)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <AdminPagination
                    page={data.fastest_sellout.page}
                    pageSize={ANALYTICS_PAGE_SIZE}
                    total={data.fastest_sellout.total}
                    onPageChange={setFastestPage}
                    testId="cashflow-fastest-pagination"
                  />
                </>
              )}
            </div>

            {/* Table 2: Slowest Moving */}
            <div style={{ padding: '1rem 1.15rem', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ marginBottom: '0.65rem' }}>
                <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>Mặt hàng bán chậm nhất</strong>
                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                  Xếp hạng các mặt hàng bán ít nhất và lưu kho lâu nhất để kịp thời xả kho / tạo voucher kích cầu.
                </div>
              </div>
              {!data.slowest_moving || data.slowest_moving.items.length === 0 ? (
                <div className="adm-empty-box">Không có mặt hàng tồn kho chậm luân chuyển.</div>
              ) : (
                <>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Sản phẩm</th>
                          <th>Ngày nhập đầu</th>
                          <th>Lưu kho</th>
                          <th>Đã bán (kỳ)</th>
                          <th>Tồn kho</th>
                          <th>Giá trị tồn</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.slowest_moving.items.map((it) => (
                          <tr key={it.product_id}>
                            <td style={{ textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>{it.product_name}</td>
                            <td style={{ fontSize: '0.78rem', color: '#475569' }}>{formatDateOnly(it.first_import_date)}</td>
                            <td>
                              {it.days_in_stock !== null ? (
                                <span className={`adm-tag ${it.days_in_stock >= 30 ? 'warn' : 'neutral'}`}>
                                  {it.days_in_stock} ngày
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="tabular-nums">{it.units_sold}</td>
                            <td className="tabular-nums"><strong>{it.stock_quantity}</strong></td>
                            <td className="tabular-nums">{formatMoney(it.stock_value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <AdminPagination
                    page={data.slowest_moving.page}
                    pageSize={ANALYTICS_PAGE_SIZE}
                    total={data.slowest_moving.total}
                    onPageChange={setSlowestPage}
                    testId="cashflow-slowest-pagination"
                  />
                </>
              )}
            </div>

            {/* Table 3: Highest Profit (Revenue - COGS) */}
            <div style={{ padding: '1rem 1.15rem', borderRadius: 12, background: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ marginBottom: '0.65rem' }}>
                <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>
                  Mặt hàng lợi nhuận cao nhất (Doanh thu − Tiền vốn nhập)
                </strong>
                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                  Lợi nhuận gộp thực tế sau khi trừ giá vốn nhập kho bình quân trong kỳ đang xem.
                </div>
              </div>
              {!data.highest_profit || data.highest_profit.items.length === 0 ? (
                <div className="adm-empty-box">Chưa có dữ liệu lợi nhuận trong kỳ đã chọn.</div>
              ) : (
                <>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Sản phẩm</th>
                          <th>Đã bán</th>
                          <th>Doanh thu</th>
                          <th>Tiền vốn nhập</th>
                          <th>Lợi nhuận gộp</th>
                          <th>Biên LN</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.highest_profit.items.map((it) => (
                          <tr key={it.product_id}>
                            <td style={{ textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>{it.product_name}</td>
                            <td className="tabular-nums">{it.units_sold}</td>
                            <td className="tabular-nums">{formatMoney(it.revenue)}</td>
                            <td className="tabular-nums" style={{ color: '#64748b' }}>{formatMoney(it.cogs)}</td>
                            <td className="tabular-nums">
                              <strong style={{ color: it.gross_profit.startsWith('-') ? '#dc2626' : '#15803d' }}>
                                {formatSignedVnd(it.gross_profit)}
                              </strong>
                            </td>
                            <td>
                              <span className={`adm-tag ${it.margin_pct >= 30 ? 'ok' : it.margin_pct >= 15 ? 'info' : 'warn'}`}>
                                {it.margin_pct}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <AdminPagination
                    page={data.highest_profit.page}
                    pageSize={ANALYTICS_PAGE_SIZE}
                    total={data.highest_profit.total}
                    onPageChange={setProfitPage}
                    testId="cashflow-profit-pagination"
                  />
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
