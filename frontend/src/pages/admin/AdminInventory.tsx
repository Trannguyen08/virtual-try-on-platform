import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownUp, Download, Edit3, History, Plus, RefreshCw, Search, X } from 'lucide-react';
import {
  adminApi,
  AdminInventoryItem,
  AdminProduct,
  downloadCsv,
  InventoryMovementItem,
} from '../../api/adminApi';
import { formatMoney } from '../../api/money';
import { useToast } from '../../context/ToastContext';
import { AdminPagination } from './AdminPagination';
import { WarehouseCashflowTab, WarehouseLedgerTab, WarehouseReceiptsTab } from './AdminWarehousePanels';

type WarehouseSubTab = 'stock' | 'receipts' | 'ledger' | 'cashflow';

function readInitialSubTab(): WarehouseSubTab {
  const params = new URLSearchParams(window.location.search);
  const t = params.get('tab');
  if (t === 'receipts' || t === 'ledger' || t === 'cashflow' || t === 'stock') return t;
  return 'stock';
}

function readInitialPage(): number {
  const params = new URLSearchParams(window.location.search);
  const p = Number(params.get('page'));
  return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
}

function syncWarehouseUrl(tab: WarehouseSubTab, pageNum: number): void {
  const params = new URLSearchParams();
  params.set('tab', tab);
  if (tab !== 'cashflow' && pageNum > 1) {
    params.set('page', String(pageNum));
  }
  const nextUrl = `/admin/inventory?${params.toString()}`;
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, '', nextUrl);
  }
}

export const AdminInventory: React.FC<{
  canEditSku?: boolean;
  canAdjust?: boolean;
  initialLowStock?: boolean;
}> = ({ canEditSku = false, canAdjust = false, initialLowStock = false }) => {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<WarehouseSubTab>(readInitialSubTab);
  const [items, setItems] = useState<AdminInventoryItem[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState<number>(readInitialPage);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(initialLowStock);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkQty, setBulkQty] = useState('20');
  const [bulkReason, setBulkReason] = useState('Nhập kho hàng loạt');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLowStockOnly(initialLowStock);
    setPage(1);
  }, [initialLowStock]);

  useEffect(() => {
    syncWarehouseUrl(subTab, subTab === 'stock' ? page : 1);
  }, [subTab, page]);

  // Variant create/edit modal
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const [editingVariant, setEditingVariant] = useState<AdminInventoryItem | null>(null);
  const [vProductId, setVProductId] = useState('');
  const [vSku, setVSku] = useState('');
  const [vSize, setVSize] = useState('M');
  const [vColor, setVColor] = useState('Đen');
  const [vPriceOverride, setVPriceOverride] = useState('');
  const [vActive, setVActive] = useState(true);
  const [savingVariant, setSavingVariant] = useState(false);

  // Stock adjustment modal
  const [adjustTarget, setAdjustTarget] = useState<AdminInventoryItem | null>(null);
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('Nhập kho bổ sung');
  const [adjusting, setAdjusting] = useState(false);

  // Movement history modal
  const [historyTarget, setHistoryTarget] = useState<AdminInventoryItem | null>(null);
  const [historyRows, setHistoryRows] = useState<InventoryMovementItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.listInventory({
        page,
        page_size: 10,
        search: search.trim() || undefined,
        low_stock: lowStockOnly || undefined,
      });
      setItems(data.items);
      setTotal(data.total ?? data.items.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải danh sách tồn kho');
    } finally {
      setLoading(false);
    }
  }, [page, search, lowStockOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    adminApi
      .listProducts({ page: 1, page_size: 100 })
      .then((res) => {
        setProducts(res.items);
        if (res.items.length > 0 && !vProductId) {
          setVProductId(res.items[0].id);
        }
      })
      .catch(() => {
        /* ignore */
      });
  }, [vProductId]);

  const selectedProduct = products.find((p) => p.id === vProductId) || null;
  const productSizes = selectedProduct?.available_sizes ?? [];
  const productColors = (selectedProduct?.colors ?? []).map((c) => c.name);

  const openCreateVariant = () => {
    setEditingVariant(null);
    const defaultProduct = products.find((p) => p.id === vProductId) || products[0] || null;
    if (defaultProduct && !vProductId) {
      setVProductId(defaultProduct.id);
    }
    setVSku('');
    setVSize(defaultProduct?.available_sizes?.[0] || 'M');
    setVColor(defaultProduct?.colors?.[0]?.name || 'Mặc định');
    setVPriceOverride('');
    setVActive(true);
    setVariantModalOpen(true);
  };

  const openEditVariant = (item: AdminInventoryItem) => {
    setEditingVariant(item);
    setVProductId(item.product_id);
    setVSku(item.sku);
    setVSize(item.size);
    setVColor(item.color);
    setVPriceOverride(item.price_override ? String(item.price_override) : '');
    setVActive(item.is_active);
    setVariantModalOpen(true);
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVariant(true);
    try {
      const payload = {
        sku: vSku.trim().toUpperCase(),
        size: vSize.trim(),
        color: vColor.trim(),
        price_override: vPriceOverride.trim() ? vPriceOverride.trim() : null,
        is_active: vActive,
      };
      if (editingVariant) {
        await adminApi.updateVariant(editingVariant.id, payload);
        showToast(`Đã cập nhật SKU ${payload.sku}.`, 'success', 3000);
      } else {
        if (!vProductId) throw new Error('Vui lòng chọn sản phẩm.');
        await adminApi.createVariant(vProductId, payload);
        showToast(`Đã tạo SKU mới ${payload.sku}.`, 'success', 3000);
      }
      setVariantModalOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lưu biến thể thất bại.', 'error', 4000);
    } finally {
      setSavingVariant(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const qty = Number.parseInt(adjustQty, 10);
    if (!Number.isFinite(qty) || qty === 0) {
      showToast('Số lượng điều chỉnh phải là số nguyên khác 0.', 'error', 3500);
      return;
    }
    setAdjusting(true);
    try {
      const res = await adminApi.adjustInventory(adjustTarget.id, qty, adjustReason.trim());
      showToast(
        `Đã cập nhật kho ${adjustTarget.sku}: tồn mới ${res.stock_quantity}.`,
        'success',
        3500,
      );
      setAdjustTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Điều chỉnh kho thất bại.', 'error', 4000);
    } finally {
      setAdjusting(false);
    }
  };

  const openHistory = async (item: AdminInventoryItem) => {
    setHistoryTarget(item);
    setHistoryRows([]);
    setLoadingHistory(true);
    try {
      const rows = await adminApi.inventoryHistory(item.id, 1);
      setHistoryRows(rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải lịch sử kho.', 'error', 3500);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const allItems: AdminInventoryItem[] = [];
      let curPage = 1;
      let expectedTotal = 1;
      while (allItems.length < expectedTotal && curPage <= 50) {
        const res = await adminApi.listInventory({
          page: curPage,
          page_size: 100,
          search: search.trim() || undefined,
          low_stock: lowStockOnly || undefined,
        });
        allItems.push(...res.items);
        expectedTotal = res.total ?? allItems.length;
        if (res.items.length < 100) break;
        curPage += 1;
      }
      downloadCsv(
        `inventory-all-${allItems.length}.csv`,
        ['SKU', 'Sản phẩm', 'Thương hiệu', 'Size', 'Màu', 'Giá bán (VND)', 'Tồn kho', 'Trạng thái'],
        allItems.map((it) => [
          it.sku,
          it.product_name || it.product_id,
          it.product_brand || '',
          it.size,
          it.color,
          it.price,
          it.stock_quantity,
          it.is_active ? 'Đang bán' : 'Tạm ngưng',
        ]),
      );
      showToast(`Đã xuất toàn bộ ${allItems.length} SKU ra CSV.`, 'success', 3000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xuất CSV thất bại.', 'error', 3500);
    } finally {
      setExportingCsv(false);
    }
  };

  const toggleSelectAllOnPage = (checked: boolean) => {
    const pageIds = items.map((it) => it.id);
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const qty = Number.parseInt(bulkQty, 10);
    if (!Number.isFinite(qty) || qty === 0) {
      showToast('Số lượng điều chỉnh phải là số nguyên khác 0.', 'error', 3500);
      return;
    }
    setBulkSaving(true);
    try {
      const res = await adminApi.bulkAdjustInventory(selectedIds, qty, bulkReason.trim());
      showToast(`Đã cập nhật kho thành công cho ${res.updated_count} SKU (${qty > 0 ? `+${qty}` : qty}).`, 'success', 4000);
      setBulkModalOpen(false);
      setSelectedIds([]);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Điều chỉnh kho hàng loạt thất bại.', 'error', 4000);
    } finally {
      setBulkSaving(false);
    }
  };

  const allOnPageSelected = items.length > 0 && items.every((it) => selectedIds.includes(it.id));

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Quản lý Kho hàng, Lô Nhập/Xuất & Dòng tiền</h2>
          <p className="adm-panel-sub">
            Theo dõi tồn kho SKU, lập phiếu nhập/xuất theo lô (hỗ trợ Excel), sổ cái biến động và dòng tiền kho.
          </p>
        </div>
        {subTab === 'stock' ? (
          <div className="adm-actions">
            <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void handleExportCsv()} disabled={!items.length || exportingCsv}>
              <Download size={14} aria-hidden="true" />
              <span>{exportingCsv ? 'Đang xuất…' : 'Xuất CSV'}</span>
            </button>
            <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
            {canEditSku && <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={openCreateVariant}>
              <Plus size={14} aria-hidden="true" />
              <span>Thêm SKU</span>
            </button>}
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '1rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.75rem' }}>
        {(
          [
            ['stock', 'Tồn kho & Biến thể'],
            ['receipts', 'Phiếu Nhập / Xuất (Lô)'],
            ['ledger', 'Sổ cái Nhập – Xuất'],
            ['cashflow', 'Dòng tiền & Giá trị kho'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            data-testid={`warehouse-subtab-${key}`}
            className={`ds-btn ds-btn--sm ${subTab === key ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
            onClick={() => {
              setSubTab(key);
              syncWarehouseUrl(key, 1);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'receipts' ? (
        <WarehouseReceiptsTab
          canWrite={canAdjust}
          onStockMutated={() => void load()}
          onPageSync={(p) => syncWarehouseUrl('receipts', p)}
        />
      ) : null}

      {subTab === 'ledger' ? (
        <WarehouseLedgerTab onPageSync={(p) => syncWarehouseUrl('ledger', p)} />
      ) : null}

      {subTab === 'cashflow' ? <WarehouseCashflowTab /> : null}

      {subTab === 'stock' ? (
        <>

      <div className="adm-toolbar">
        <div className="adm-search-wrap">
          <span className="adm-search-icon">
            <Search className="vfit-svg-visible" size={15} />
          </span>
          <input
            type="text"
            className="adm-input"
            placeholder="Tìm theo SKU, tên sản phẩm hoặc màu sắc..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => {
              setLowStockOnly(e.target.checked);
              setPage(1);
            }}
          />
          <span>Chỉ hiện SKU sắp hết / hết hàng (≤ 5)</span>
        </label>
      </div>

      <div
        style={{
          marginBottom: '0.75rem',
          padding: '0.55rem 0.85rem',
          borderRadius: 8,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          fontSize: '0.8rem',
          color: '#475569',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <span>
          Tồn kho được cập nhật tự động qua <strong>Phiếu Nhập / Xuất (Lô)</strong> và đơn hàng (không sửa tay trực tiếp để đảm bảo đối soát dòng tiền).
        </span>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          onClick={() => {
            setSubTab('receipts');
            syncWarehouseUrl('receipts', 1);
          }}
        >
          Mở Phiếu Nhập / Xuất →
        </button>
      </div>

      {error ? <p className="ds-alert ds-alert--error">{error}</p> : null}

      {loading ? (
        <div className="adm-empty-box">Đang tải dữ liệu kho…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Chưa có biến thể SKU nào phù hợp.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>SKU</th>
                <th style={{ textAlign: 'left' }}>Sản phẩm</th>
                <th>Size / Màu</th>
                <th>Giá bán</th>
                <th>Tồn kho</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const stockBadge =
                  it.stock_quantity === 0 ? 'fail' : it.stock_quantity <= 5 ? 'warn' : 'ok';
                const stockLabel =
                  it.stock_quantity === 0
                    ? 'Hết hàng (0)'
                    : it.stock_quantity <= 5
                      ? `Sắp hết (${it.stock_quantity})`
                      : `${it.stock_quantity}`;
                return (
                  <tr key={it.id}>
                    <td style={{ textAlign: 'left' }}><code>{it.sku}</code></td>
                    <td style={{ textAlign: 'left' }}>
                      <div className="adm-user-name">{it.product_name || it.product_id}</div>
                      {it.product_brand ? <div className="adm-user-email">{it.product_brand}</div> : null}
                    </td>
                    <td>
                      <span className="adm-tag neutral">{it.size}</span>{' '}
                      <span style={{ fontSize: '0.82rem', color: '#475569' }}>{it.color}</span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                      {formatMoney(it.price)}
                      {it.price_override ? <div className="adm-user-email">Giá riêng</div> : null}
                    </td>
                    <td>
                      <span className={`adm-tag ${stockBadge}`}>{stockLabel}</span>
                    </td>
                    <td>
                      <span className={`adm-tag ${it.is_active ? 'ok' : 'neutral'}`}>
                        {it.is_active ? 'Đang bán' : 'Tạm ngưng'}
                      </span>
                    </td>
                    <td>
                      <div className="adm-actions">
                        <button
                          type="button"
                          className="adm-icon-btn"
                          onClick={() => void openHistory(it)}
                          title="Lịch sử biến động kho"
                          aria-label={`Lịch sử kho ${it.sku}`}
                        >
                          <History className="vfit-svg-visible" size={15} />
                        </button>
                        {canEditSku && <button
                          type="button"
                          className="adm-icon-btn"
                          onClick={() => openEditVariant(it)}
                          title="Chỉnh sửa biến thể"
                          aria-label={`Sửa ${it.sku}`}
                        >
                          <Edit3 className="vfit-svg-visible" size={15} />
                        </button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination page={page} pageSize={10} total={total} disabled={loading} onPageChange={setPage} testId="admin-inventory-pagination" />

      {/* Create / Edit Variant Modal */}
      {variantModalOpen ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Biến thể SKU">
          <div className="adm-modal">
            <div className="adm-modal-head">
              <h3>{editingVariant ? `Chỉnh sửa SKU: ${editingVariant.sku}` : 'Thêm biến thể SKU mới'}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setVariantModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveVariant(e)} className="adm-modal-body">
              {!editingVariant ? (
                <div className="ds-field">
                  <label className="ds-label">Sản phẩm</label>
                  <select
                    className="ds-select"
                    value={vProductId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setVProductId(nextId);
                      const nextProduct = products.find((p) => p.id === nextId);
                      if (nextProduct) {
                        if (nextProduct.available_sizes?.length) {
                          setVSize(nextProduct.available_sizes[0]);
                        }
                        if (nextProduct.colors?.length) {
                          setVColor(nextProduct.colors[0].name);
                        }
                      }
                    }}
                    required
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.brand})</option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="adm-form-grid" style={{ marginTop: '0.6rem' }}>
                <div className="ds-field">
                  <label className="ds-label">Mã SKU (in hoa, A-Z 0-9 - _)</label>
                  <input
                    className="ds-input"
                    required
                    disabled={Boolean(editingVariant)}
                    placeholder="VD: CM-TEE-BLK-M"
                    value={vSku}
                    onChange={(e) => setVSku(e.target.value.toUpperCase())}
                    title={editingVariant ? 'Mã SKU không thể sửa sau khi tạo' : undefined}
                  />
                  {editingVariant ? (
                    <span style={{ fontSize: '0.73rem', color: '#64748b' }}>
                      Mã SKU cố định sau khi tạo để đảm bảo đối soát kho; nếu cần đổi mã hãy tắt SKU này và tạo SKU mới.
                    </span>
                  ) : null}
                </div>
                <div className="ds-field">
                  <label className="ds-label">Size (khớp sản phẩm)</label>
                  {productSizes.length > 0 ? (
                    <select className="ds-select" value={vSize} onChange={(e) => setVSize(e.target.value)} required>
                      {!productSizes.includes(vSize) && vSize ? (
                        <option value={vSize}>{vSize} (không khớp SP)</option>
                      ) : null}
                      {productSizes.map((sz) => (
                        <option key={sz} value={sz}>{sz}</option>
                      ))}
                    </select>
                  ) : (
                    <input className="ds-input" required value={vSize} onChange={(e) => setVSize(e.target.value)} />
                  )}
                </div>
                <div className="ds-field">
                  <label className="ds-label">Màu sắc (khớp sản phẩm)</label>
                  {productColors.length > 0 ? (
                    <select className="ds-select" value={vColor} onChange={(e) => setVColor(e.target.value)} required>
                      {!productColors.includes(vColor) && vColor ? (
                        <option value={vColor}>{vColor} (không khớp SP)</option>
                      ) : null}
                      {productColors.map((col) => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                  ) : (
                    <input className="ds-input" required value={vColor} onChange={(e) => setVColor(e.target.value)} />
                  )}
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giá riêng (VND, để trống dùng giá SP)</label>
                  <input
                    className="ds-input"
                    pattern="^(0|[1-9][0-9]*)$"
                    value={vPriceOverride}
                    onChange={(e) => setVPriceOverride(e.target.value)}
                  />
                </div>
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={vActive} onChange={(e) => setVActive(e.target.checked)} />
                <span>Đang mở bán SKU này</span>
              </label>

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setVariantModalOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={savingVariant}>
                  {savingVariant ? 'Đang lưu…' : 'Lưu SKU'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Bulk Adjust Stock Modal */}
      {bulkModalOpen ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Điều chỉnh tồn kho hàng loạt">
          <div className="adm-modal">
            <div className="adm-modal-head">
              <h3>Nhập / Xuất kho hàng loạt ({selectedIds.length} SKU)</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setBulkModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleBulkAdjust(e)} className="adm-modal-body">
              <p className="adm-panel-sub" style={{ marginBottom: '0.75rem' }}>
                Áp dụng cùng mức thay đổi tồn kho cho toàn bộ <strong>{selectedIds.length}</strong> SKU đã chọn trong 1 giao dịch an toàn.
              </p>
              <div className="ds-field">
                <label className="ds-label">Số lượng thay đổi (+/-)</label>
                <input
                  type="number"
                  className="ds-input"
                  required
                  value={bulkQty}
                  onChange={(e) => setBulkQty(e.target.value)}
                />
              </div>
              <div className="ds-field" style={{ marginTop: '0.65rem' }}>
                <label className="ds-label">Lý do điều chỉnh</label>
                <input
                  className="ds-input"
                  required
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                />
              </div>
              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setBulkModalOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={bulkSaving}>
                  {bulkSaving ? 'Đang cập nhật…' : `Cập nhật ${selectedIds.length} SKU`}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Adjust Stock Modal */}
      {adjustTarget ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Điều chỉnh tồn kho">
          <div className="adm-modal">
            <div className="adm-modal-head">
              <h3>Nhập / Xuất kho: {adjustTarget.sku}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setAdjustTarget(null)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleAdjustStock(e)} className="adm-modal-body">
              <p className="adm-panel-sub" style={{ marginBottom: '0.75rem' }}>
                Tồn kho hiện tại: <strong>{adjustTarget.stock_quantity}</strong>. Nhập số dương (+10) để nhập kho hoặc số âm (-3) để xuất/kiểm kê.
              </p>
              <div className="ds-field">
                <label className="ds-label">Số lượng thay đổi (+/-)</label>
                <input
                  type="number"
                  className="ds-input"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                />
              </div>
              <div className="ds-field" style={{ marginTop: '0.65rem' }}>
                <label className="ds-label">Lý do điều chỉnh</label>
                <input
                  className="ds-input"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                />
              </div>
              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setAdjustTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={adjusting}>
                  {adjusting ? 'Đang cập nhật…' : 'Xác nhận kho'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* History Modal */}
      {historyTarget ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Lịch sử kho">
          <div className="adm-modal adm-modal--wide">
            <div className="adm-modal-head">
              <h3>Lịch sử kho: {historyTarget.sku}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setHistoryTarget(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="adm-modal-body">
              {loadingHistory ? (
                <div className="adm-empty-box">Đang tải lịch sử…</div>
              ) : historyRows.length === 0 ? (
                <div className="adm-empty-box">Chưa có biến động kho nào.</div>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Biến động</th>
                        <th>Tồn sau điều chỉnh</th>
                        <th>Lý do</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyRows.map((row) => (
                        <tr key={row.id}>
                          <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#64748b' }}>
                            {new Date(row.created_at).toLocaleString('vi-VN')}
                          </td>
                          <td>
                            <span className={`adm-tag ${row.quantity > 0 ? 'ok' : 'warn'}`}>
                              {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
                            </span>
                          </td>
                          <td style={{ fontWeight: 600 }}>{row.balance_after}</td>
                          <td>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
        </>
      ) : null}
    </div>
  );
};
