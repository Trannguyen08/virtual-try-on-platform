import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Eye, EyeOff, Plus, RefreshCw, Search, Star, Trash2, Upload, X } from 'lucide-react';
import { AdminReviews } from './AdminReviews';
import {
  adminApi,
  AdminProduct,
  AdminProductColor,
  AdminProductPayload,
  downloadCsv,
  resolveAdminImageUrl,
} from '../../api/adminApi';
import { formatMoney } from '../../api/money';
import { useToast } from '../../context/ToastContext';
import { invalidateCatalogCache } from '../../hooks/useGarmentProducts';

const CATEGORIES = [
  { value: 't_shirt', label: 'Áo thun (t_shirt)' },
  { value: 'shirt', label: 'Áo sơ mi / Polo (shirt)' },
  { value: 'pants', label: 'Quần dài / Jeans (pants)' },
  { value: 'jacket', label: 'Áo khoác / Hoodie (jacket)' },
  { value: 'dress', label: 'Váy / Đầm (dress)' },
];

const GENDERS = [
  { value: 'unisex', label: 'Unisex' },
  { value: 'menswear', label: 'Nam (menswear)' },
  { value: 'womenswear', label: 'Nữ (womenswear)' },
];

const SIZE_METRIC_KEYS = [
  { key: 'bust', label: 'Ngực (cm)' },
  { key: 'waist', label: 'Eo (cm)' },
  { key: 'hip', label: 'Mông (cm)' },
  { key: 'shoulder', label: 'Vai (cm)' },
  { key: 'length', label: 'Dài (cm)' },
  { key: 'inseam', label: 'Ống (cm)' },
] as const;

type SizeChartRow = {
  size: string;
  bust: string;
  waist: string;
  hip: string;
  shoulder: string;
  length: string;
  inseam: string;
};

const DEFAULT_SIZE_ROWS: SizeChartRow[] = [
  { size: 'S', bust: '92', waist: '84', hip: '', shoulder: '42', length: '68', inseam: '' },
  { size: 'M', bust: '98', waist: '90', hip: '', shoulder: '44', length: '70', inseam: '' },
  { size: 'L', bust: '104', waist: '96', hip: '', shoulder: '46', length: '72', inseam: '' },
];

function chartDictToRows(chart: Record<string, Record<string, number>>): SizeChartRow[] {
  const entries = Object.entries(chart || {});
  if (entries.length === 0) return DEFAULT_SIZE_ROWS;
  return entries.map(([size, metrics]) => ({
    size,
    bust: metrics?.bust !== undefined ? String(metrics.bust) : '',
    waist: metrics?.waist !== undefined ? String(metrics.waist) : '',
    hip: metrics?.hip !== undefined ? String(metrics.hip) : '',
    shoulder: metrics?.shoulder !== undefined ? String(metrics.shoulder) : '',
    length: metrics?.length !== undefined ? String(metrics.length) : '',
    inseam: metrics?.inseam !== undefined ? String(metrics.inseam) : '',
  }));
}

function rowsToChartDict(rows: SizeChartRow[]): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    const sizeKey = row.size.trim();
    if (!sizeKey) continue;
    const metrics: Record<string, number> = {};
    for (const { key } of SIZE_METRIC_KEYS) {
      const raw = row[key].trim();
      if (!raw) continue;
      const num = Number(raw);
      if (Number.isFinite(num) && num > 0) {
        metrics[key] = num;
      }
    }
    result[sizeKey] = metrics;
  }
  return result;
}

const DEFAULT_COLORS: AdminProductColor[] = [
  { name: 'Trắng', hex: '#ffffff' },
  { name: 'Đen', hex: '#111111' },
];

const QUICK_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '28', '29', '30', '31', '32', '34'];

interface ProductFormState {
  id: string;
  name: string;
  brand: string;
  category: string;
  gender: 'menswear' | 'womenswear' | 'unisex';
  price: string;
  original_price: string;
  material: string;
  stretch_factor: string;
  available_sizes: string;
  colors: AdminProductColor[];
  size_rows: SizeChartRow[];
  image_url: string;
  asset_3d_id: string;
  fitting_mode: string;
  description: string;
  is_active: boolean;
}

const EMPTY_FORM: ProductFormState = {
  id: '',
  name: '',
  brand: 'Coolmate',
  category: 't_shirt',
  gender: 'unisex',
  price: '299000',
  original_price: '',
  material: '100% Cotton',
  stretch_factor: '1.1',
  available_sizes: 'S, M, L',
  colors: DEFAULT_COLORS,
  size_rows: DEFAULT_SIZE_ROWS,
  image_url: '/images/makehuman/toigo_basic_tucked_t-shirt.png',
  asset_3d_id: '',
  fitting_mode: 'body_refit',
  description: '',
  is_active: true,
};

export const AdminProducts: React.FC<{ canWrite?: boolean }> = ({ canWrite = false }) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<AdminProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [reviewProduct, setReviewProduct] = useState<AdminProduct | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [assets3d, setAssets3d] = useState<{ id: string; name: string; category?: string; available?: boolean; thumbnail_url?: string }[]>([]);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    adminApi.list3DAssets().then(setAssets3d).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.listProducts({
        page,
        page_size: 12,
        search: search.trim() || undefined,
        category: categoryFilter || undefined,
        is_active: activeFilter === 'all' ? undefined : activeFilter === 'active',
      });
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải danh sách sản phẩm');
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryFilter, activeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (p: AdminProduct) => {
    setEditingId(p.id);
    setForm({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      gender: p.gender,
      price: String(p.price),
      original_price: p.original_price ? String(p.original_price) : '',
      material: p.material,
      stretch_factor: String(p.stretch_factor),
      available_sizes: p.available_sizes.join(', '),
      colors: p.colors.length > 0 ? p.colors.map((c) => ({ ...c })) : DEFAULT_COLORS,
      size_rows: chartDictToRows(p.size_chart),
      image_url: p.image_url,
      asset_3d_id: p.asset_3d_id || '',
      fitting_mode: p.fitting_mode,
      description: p.description || '',
      is_active: p.is_active,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setFormError('');
    try {
      const uploaded = await adminApi.uploadProductImage(file);
      setForm((prev) => ({ ...prev, image_url: uploaded.image_url }));
      showToast('Đã tải ảnh sản phẩm lên máy chủ.', 'success', 3000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Tải ảnh lên thất bại.');
    } finally {
      setUploadingImage(false);
    }
  };

  const updateSizeRow = (index: number, field: keyof SizeChartRow, value: string) => {
    setForm((prev) => {
      const next = prev.size_rows.map((r, i) => (i === index ? { ...r, [field]: value } : r));
      return { ...prev, size_rows: next };
    });
  };

  const addSizeRow = () => {
    setForm((prev) => ({
      ...prev,
      size_rows: [
        ...prev.size_rows,
        { size: '', bust: '', waist: '', hip: '', shoulder: '', length: '', inseam: '' },
      ],
    }));
  };

  const removeSizeRow = (index: number) => {
    setForm((prev) => ({
      ...prev,
      size_rows: prev.size_rows.filter((_, i) => i !== index),
    }));
  };

  const toggleQuickSize = (sz: string) => {
    setForm((prev) => {
      const current = prev.available_sizes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const exists = current.includes(sz);
      const next = exists ? current.filter((s) => s !== sz) : [...current, sz];
      return { ...prev, available_sizes: next.join(', ') };
    });
  };

  const updateColorRow = (index: number, field: keyof AdminProductColor, value: string) => {
    setForm((prev) => ({
      ...prev,
      colors: prev.colors.map((c, i) => (i === index ? { ...c, [field]: value } : c)),
    }));
  };

  const addColorRow = () => {
    setForm((prev) => ({
      ...prev,
      colors: [...prev.colors, { name: '', hex: '#2563eb' }],
    }));
  };

  const removeColorRow = (index: number) => {
    setForm((prev) => ({
      ...prev,
      colors: prev.colors.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const parsedChart = rowsToChartDict(form.size_rows);
    const sizes = form.available_sizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (sizes.length === 0) {
      setFormError('Vui lòng nhập ít nhất 1 size.');
      return;
    }

    const stretch = Number(form.stretch_factor);
    if (!Number.isFinite(stretch) || stretch < 0.5 || stretch > 2.0) {
      setFormError('Hệ số co giãn vải (stretch_factor) phải nằm trong khoảng 0.5 đến 2.0.');
      return;
    }

    const cleanedColors = form.colors
      .map((c) => ({
        name: c.name.trim(),
        hex: /^#[0-9A-Fa-f]{3,8}$/.test(c.hex.trim()) ? c.hex.trim() : '#1e293b',
      }))
      .filter((c) => c.name.length > 0);
    if (cleanedColors.length === 0) {
      setFormError('Vui lòng thêm ít nhất 1 màu sắc (có tên màu).');
      return;
    }

    const basePayload: Omit<AdminProductPayload, 'id'> = {
      name: form.name.trim(),
      brand: form.brand.trim(),
      category: form.category.trim(),
      gender: form.gender,
      price: form.price.trim(),
      original_price: form.original_price.trim() ? form.original_price.trim() : null,
      material: form.material.trim(),
      stretch_factor: stretch,
      size_chart: parsedChart,
      available_sizes: sizes,
      colors: cleanedColors,
      image_url: form.image_url.trim(),
      asset_3d_id: form.asset_3d_id.trim() || null,
      fitting_mode: form.fitting_mode.trim() || 'body_refit',
      description: form.description.trim() || null,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editingId) {
        await adminApi.updateProduct(editingId, basePayload);
        showToast(`Đã cập nhật sản phẩm "${basePayload.name}".`, 'success', 3500);
      } else {
        await adminApi.createProduct({ id: form.id.trim(), ...basePayload });
        showToast(`Đã tạo sản phẩm "${basePayload.name}".`, 'success', 3500);
      }
      invalidateCatalogCache();
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lưu sản phẩm thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (p: AdminProduct) => {
    setBusyId(p.id);
    try {
      await adminApi.toggleProductStatus(p.id, !p.is_active);
      showToast(
        p.is_active ? `Đã ẩn sản phẩm "${p.name}".` : `Đã mở bán lại "${p.name}".`,
        'success',
        3000,
      );
      invalidateCatalogCache();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Đổi trạng thái thất bại.', 'error', 4000);
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const allItems: AdminProduct[] = [];
      let curPage = 1;
      let expectedTotal = 1;
      while (allItems.length < expectedTotal && curPage <= 50) {
        const res = await adminApi.listProducts({
          page: curPage,
          page_size: 100,
          search: search.trim() || undefined,
          category: categoryFilter || undefined,
          is_active: activeFilter === 'all' ? undefined : activeFilter === 'active',
        });
        allItems.push(...res.items);
        expectedTotal = res.total;
        if (res.items.length < 100) break;
        curPage += 1;
      }
      downloadCsv(
        `products-all-${allItems.length}.csv`,
        ['ID', 'Tên sản phẩm', 'Thương hiệu', 'Loại', 'Giới tính', 'Giá (VND)', 'Co giãn', 'Asset 3D', 'Biến thể', 'Tổng tồn', 'Trạng thái'],
        allItems.map((p) => [
          p.id,
          p.name,
          p.brand,
          p.category,
          p.gender,
          p.price,
          p.stretch_factor,
          p.asset_3d_id || '',
          p.variant_count,
          p.total_stock,
          p.is_active ? 'Đang bán' : 'Đã ẩn',
        ]),
      );
      showToast(`Đã xuất toàn bộ ${allItems.length} sản phẩm ra CSV.`, 'success', 3000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xuất CSV thất bại.', 'error', 3500);
    } finally {
      setExportingCsv(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Quản lý Sản phẩm & Size Chart 3D</h2>
          <p className="adm-panel-sub">
            Thêm/sửa sản phẩm thương mại, bảng số đo theo cm, hệ số co giãn vải và liên kết mesh 3D MPFB.
          </p>
        </div>
        <div className="adm-actions">
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void handleExportCsv()} disabled={!items.length || exportingCsv}>
            <Download size={14} aria-hidden="true" />
            <span>{exportingCsv ? 'Đang xuất…' : 'Xuất CSV'}</span>
          </button>
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          {canWrite && <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={openCreate}>
            <Plus size={14} aria-hidden="true" />
            <span>Thêm sản phẩm</span>
          </button>}
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-search-wrap">
          <span className="adm-search-icon">
            <Search className="vfit-svg-visible" size={15} />
          </span>
          <input
            type="text"
            className="adm-input"
            placeholder="Tìm theo mã, tên sản phẩm hoặc thương hiệu..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <select
            className="adm-select"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả loại</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <select
            className="adm-select"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="active">Đang bán</option>
            <option value="inactive">Đã ẩn</option>
          </select>
        </div>
      </div>

      {error ? (
        <p role="alert" className="ds-alert ds-alert--error" style={{ marginBottom: '1rem' }}>
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="adm-empty-box">Đang tải danh sách sản phẩm…</div>
      ) : items.length === 0 ? (
        <div className="adm-empty-box">Không có sản phẩm phù hợp.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th>Loại / Hãng</th>
                <th>Giá bán</th>
                <th>Size & 3D Asset</th>
                <th>Kho (SKU)</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="adm-user-cell">
                      <img
                        src={resolveAdminImageUrl(p.image_url)}
                        alt={p.name}
                        className="adm-thumb"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
                        }}
                      />
                      <div>
                        <div className="adm-user-name">{p.name}</div>
                        <div className="adm-user-email"><code>{p.id}</code></div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div>{p.brand}</div>
                    <div className="adm-user-email">{p.category} · {p.gender}</div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                    <div>{formatMoney(p.price)}</div>
                    {p.original_price ? (
                      <div className="adm-user-email" style={{ textDecoration: 'line-through' }}>
                        {formatMoney(p.original_price)}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div style={{ fontSize: '0.8rem' }}>Size: {p.available_sizes.join(', ')}</div>
                    <div className="adm-user-email">
                      3D: {p.asset_3d_id ? <code>{p.asset_3d_id}</code> : 'Chưa gắn'} · Co giãn {p.stretch_factor}x
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div><strong>{p.total_stock}</strong> sp</div>
                    <div className="adm-user-email">{p.variant_count} SKU</div>
                  </td>
                  <td>
                    <span className={`adm-tag ${p.is_active ? 'ok' : 'neutral'}`}>
                      {p.is_active ? 'Đang bán' : 'Đã ẩn'}
                    </span>
                  </td>
                  <td>
                    <div className="adm-actions">
                      <button
                        type="button"
                        className="adm-icon-btn"
                        onClick={() => setReviewProduct(p)}
                        title="Xem đánh giá sản phẩm"
                        aria-label={`Đánh giá ${p.name}`}
                      >
                        <Star className="vfit-svg-visible" size={15} />
                      </button>
                      {canWrite && <button
                        type="button"
                        className="adm-icon-btn"
                        onClick={() => openEdit(p)}
                        title="Chỉnh sửa sản phẩm"
                        aria-label={`Sửa ${p.name}`}
                      >
                        <Edit3 className="vfit-svg-visible" size={15} />
                      </button>}
                      {canWrite && <button
                        type="button"
                        className={`adm-icon-btn ${p.is_active ? 'warn' : 'success'}`}
                        disabled={busyId === p.id}
                        onClick={() => void handleToggleStatus(p)}
                        title={p.is_active ? 'Ẩn sản phẩm' : 'Mở bán lại'}
                        aria-label={p.is_active ? `Ẩn ${p.name}` : `Mở bán ${p.name}`}
                      >
                        {p.is_active ? (
                          <EyeOff className="vfit-svg-visible" size={15} />
                        ) : (
                          <Eye className="vfit-svg-visible" size={15} />
                        )}
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="adm-pagination">
        <div className="adm-pagination-info">
          Tổng <strong>{total}</strong> sản phẩm · Trang <strong>{page}</strong> / {totalPages}
        </div>
        <div className="adm-pagination-controls">
          <button type="button" className="adm-page-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Trước
          </button>
          <button type="button" className="adm-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Sau
          </button>
        </div>
      </div>

      {modalOpen ? (
        <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label={editingId ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}>
          <div className="adm-modal adm-modal--wide">
            <div className="adm-modal-head">
              <h3>{editingId ? `Chỉnh sửa sản phẩm: ${editingId}` : 'Thêm sản phẩm mới'}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setModalOpen(false)} aria-label="Đóng">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="adm-modal-body">
              {formError ? <p className="ds-alert ds-alert--error">{formError}</p> : null}

              {/* Live Storefront & 3D Asset Preview */}
              <div className="adm-preview-card" aria-label="Xem trước sản phẩm">
                <img
                  src={resolveAdminImageUrl(form.image_url)}
                  alt={form.name || 'Xem trước'}
                  className="adm-preview-img"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.opacity = '0.2';
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span className="adm-tag neutral">{form.brand || 'Thương hiệu'}</span>
                    {form.asset_3d_id ? (
                      <span className="adm-tag admin">3D Ready: {form.asset_3d_id}</span>
                    ) : (
                      <span className="adm-tag neutral">Chưa gắn 3D</span>
                    )}
                    <span className={`adm-tag ${form.is_active ? 'ok' : 'warn'}`}>
                      {form.is_active ? 'Đang bán' : 'Đang ẩn'}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a', marginTop: '0.3rem' }}>
                    {form.name || 'Tên sản phẩm xem trước'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.2rem' }}>
                    <strong style={{ color: '#1d4ed8', fontSize: '0.95rem' }}>
                      {/^(0|[1-9][0-9]*)$/.test(form.price.trim()) ? formatMoney(form.price.trim()) : '—'}
                    </strong>
                    {form.original_price.trim() && /^(0|[1-9][0-9]*)$/.test(form.original_price.trim()) ? (
                      <span style={{ fontSize: '0.78rem', color: '#94a3b8', textDecoration: 'line-through' }}>
                        {formatMoney(form.original_price.trim())}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                    {form.colors.filter((c) => c.name.trim()).map((c, idx) => (
                      <span
                        key={idx}
                        title={c.name}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          fontSize: '0.72rem',
                          padding: '0.1rem 0.4rem',
                          borderRadius: 999,
                          border: '1px solid #e2e8f0',
                          backgroundColor: '#ffffff',
                        }}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            backgroundColor: /^#[0-9A-Fa-f]{3,8}$/.test(c.hex) ? c.hex : '#1e293b',
                            border: '1px solid #cbd5e1',
                          }}
                        />
                        {c.name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="adm-form-grid">
                <div className="ds-field">
                  <label className="ds-label">Mã sản phẩm (slug)</label>
                  <input
                    className="ds-input"
                    required
                    disabled={Boolean(editingId)}
                    placeholder="vd: coolmate-polo-basic"
                    value={form.id}
                    onChange={(e) => setForm({ ...form, id: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Tên sản phẩm</label>
                  <input
                    className="ds-input"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Thương hiệu</label>
                  <input
                    className="ds-input"
                    required
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Loại trang phục</label>
                  <select
                    className="ds-select"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giới tính</label>
                  <select
                    className="ds-select"
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value as 'menswear' | 'womenswear' | 'unisex' })}
                  >
                    {GENDERS.map((g) => (
                      <option key={g.value} value={g.value}>{g.label}</option>
                    ))}
                  </select>
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giá bán (VND)</label>
                  <input
                    className="ds-input"
                    required
                    pattern="^(0|[1-9][0-9]*)$"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giá gốc (VND, tùy chọn)</label>
                  <input
                    className="ds-input"
                    pattern="^(0|[1-9][0-9]*)$"
                    value={form.original_price}
                    onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Chất liệu</label>
                  <input
                    className="ds-input"
                    required
                    value={form.material}
                    onChange={(e) => setForm({ ...form, material: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Hệ số co giãn vải (0.5 - 2.0)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.5"
                    max="2.0"
                    className="ds-input"
                    required
                    value={form.stretch_factor}
                    onChange={(e) => setForm({ ...form, stretch_factor: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Các size (cách nhau dấu phẩy)</label>
                  <input
                    className="ds-input"
                    required
                    placeholder="S, M, L, XL"
                    value={form.available_sizes}
                    onChange={(e) => setForm({ ...form, available_sizes: e.target.value })}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Ảnh đại diện (Upload hoặc nhập URL)</label>
                  <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                    {form.image_url ? (
                      <img
                        src={resolveAdminImageUrl(form.image_url)}
                        alt="Xem trước"
                        className="adm-thumb"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
                        }}
                      />
                    ) : null}
                    <input
                      className="ds-input"
                      required
                      value={form.image_url}
                      onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    />
                    <label
                      className="ds-btn ds-btn--secondary ds-btn--sm"
                      style={{ cursor: uploadingImage ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}
                    >
                      <Upload size={14} aria-hidden="true" />
                      <span>{uploadingImage ? 'Đang tải…' : 'Tải ảnh'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        disabled={uploadingImage}
                        onChange={(e) => void handleUploadImage(e)}
                      />
                    </label>
                  </div>
                </div>
                <div className="ds-field">
                  <label className="ds-label">Asset 3D (MPFB Catalog)</label>
                  {assets3d.length > 0 ? (
                    <select
                      className="ds-select"
                      value={form.asset_3d_id}
                      onChange={(e) => setForm({ ...form, asset_3d_id: e.target.value })}
                    >
                      <option value="">— Chưa gắn Asset 3D —</option>
                      {form.asset_3d_id && !assets3d.some((a) => a.id === form.asset_3d_id) ? (
                        <option value={form.asset_3d_id}>{form.asset_3d_id} (tùy chỉnh)</option>
                      ) : null}
                      {assets3d.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.id}){a.available === false ? ' [thiếu file]' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="ds-input"
                      placeholder="vd: toigo_basic_tucked_t-shirt"
                      value={form.asset_3d_id}
                      onChange={(e) => setForm({ ...form, asset_3d_id: e.target.value })}
                    />
                  )}
                </div>
              </div>

              <div className="ds-field" style={{ marginTop: '0.75rem' }}>
                <label className="ds-label">Chọn nhanh Size (bấm để bật/tắt)</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {QUICK_SIZES.map((sz) => {
                    const active = form.available_sizes
                      .split(',')
                      .map((s) => s.trim())
                      .includes(sz);
                    return (
                      <button
                        key={sz}
                        type="button"
                        className={`adm-subtab${active ? ' active' : ''}`}
                        style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
                        onClick={() => toggleQuickSize(sz)}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ds-field" style={{ marginTop: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                  <label className="ds-label" style={{ margin: 0 }}>Màu sắc sản phẩm</label>
                  <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={addColorRow}>
                    <Plus size={13} aria-hidden="true" />
                    <span>Thêm màu</span>
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {form.colors.map((c, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <input
                        type="color"
                        value={/^#[0-9A-Fa-f]{6}$/.test(c.hex) ? c.hex : '#1e293b'}
                        onChange={(e) => updateColorRow(idx, 'hex', e.target.value)}
                        title="Chọn mã màu"
                        style={{ width: 38, height: 34, padding: 2, border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer', background: '#fff' }}
                      />
                      <input
                        className="ds-input"
                        style={{ flex: 1 }}
                        placeholder="Tên màu (VD: Đen Huyền Bí)"
                        value={c.name}
                        onChange={(e) => updateColorRow(idx, 'name', e.target.value)}
                      />
                      <input
                        className="ds-input"
                        style={{ width: 108, fontFamily: 'monospace' }}
                        placeholder="#111111"
                        value={c.hex}
                        onChange={(e) => updateColorRow(idx, 'hex', e.target.value)}
                      />
                      <button
                        type="button"
                        className="adm-icon-btn danger"
                        disabled={form.colors.length <= 1}
                        onClick={() => removeColorRow(idx)}
                        title="Xóa màu"
                        aria-label="Xóa màu"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="ds-field" style={{ marginTop: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                  <label className="ds-label" style={{ margin: 0 }}>Bảng Size Chart (đơn vị: cm)</label>
                  <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={addSizeRow}>
                    <Plus size={13} aria-hidden="true" />
                    <span>Thêm dòng size</span>
                  </button>
                </div>
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th style={{ width: 72 }}>Size</th>
                        {SIZE_METRIC_KEYS.map((m) => (
                          <th key={m.key}>{m.label}</th>
                        ))}
                        <th style={{ width: 42 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.size_rows.map((row, idx) => (
                        <tr key={idx}>
                          <td>
                            <input
                              className="ds-input"
                              style={{ padding: '0.3rem 0.45rem', minWidth: 56 }}
                              placeholder="M"
                              value={row.size}
                              onChange={(e) => updateSizeRow(idx, 'size', e.target.value)}
                            />
                          </td>
                          {SIZE_METRIC_KEYS.map((m) => (
                            <td key={m.key}>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                className="ds-input"
                                style={{ padding: '0.3rem 0.45rem', minWidth: 64 }}
                                placeholder="—"
                                value={row[m.key]}
                                onChange={(e) => updateSizeRow(idx, m.key, e.target.value)}
                              />
                            </td>
                          ))}
                          <td>
                            <button
                              type="button"
                              className="adm-icon-btn danger"
                              onClick={() => removeSizeRow(idx)}
                              title="Xóa dòng"
                              aria-label="Xóa dòng size"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ds-field" style={{ marginTop: '0.75rem' }}>
                <label className="ds-label">Mô tả sản phẩm</label>
                <textarea
                  className="ds-input"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', fontSize: '0.85rem' }}>
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                />
                <span>Hiển thị đang bán trên cửa hàng</span>
              </label>

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setModalOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={saving}>
                  {saving ? 'Đang lưu…' : editingId ? 'Lưu thay đổi' : 'Tạo sản phẩm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {reviewProduct ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Đánh giá của ${reviewProduct.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewProduct(null);
          }}
        >
          <div className="adm-modal adm-modal--wide">
            <div className="adm-modal-head">
              <h3>Đánh giá sản phẩm: {reviewProduct.name}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setReviewProduct(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <div className="adm-modal-body">
              <AdminReviews productId={reviewProduct.id} compact canWrite={canWrite} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
