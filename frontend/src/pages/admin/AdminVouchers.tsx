import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, RefreshCw, Search, Sparkles, Tag, Ticket, X } from 'lucide-react';
import { adminApi, AdminProduct } from '../../api/adminApi';
import { formatMoney } from '../../api/money';
import { VoucherItem, vouchersApi } from '../../api/storeApi';
import { useToast } from '../../context/ToastContext';
import { AdminPagination } from './AdminPagination';

const PAGE_SIZE = 10;

function digitsOnly(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

function formatThousands(raw: string): string {
  const clean = digitsOnly(raw).replace(/^0+(?=\d)/, '');
  if (!clean) return '';
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function normalizeVi(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminVouchers: React.FC<{ canWrite?: boolean }> = ({ canWrite = true }) => {
  const { showToast } = useToast();
  const [items, setItems] = useState<VoucherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [kind, setKind] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('10');
  const [minSubtotal, setMinSubtotal] = useState('0');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('100');
  const [newUserOnly, setNewUserOnly] = useState(false);
  const [scopeMode, setScopeMode] = useState<'order' | 'product'>('order');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<AdminProduct[]>([]);
  const [startsAt, setStartsAt] = useState(() => toLocalDateTimeInput(new Date()));
  const [endsAt, setEndsAt] = useState(() => {
    const end = new Date();
    end.setDate(end.getDate() + 30);
    return toLocalDateTimeInput(end);
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await vouchersApi.adminList();
      setItems(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách mã giảm giá.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!createOpen || catalogProducts.length > 0) return;
    adminApi
      .listProducts({ page: 1, page_size: 100 })
      .then((res) => setCatalogProducts(res.items || []))
      .catch(() => {});
  }, [createOpen, catalogProducts.length]);

  const filteredCatalog = useMemo(() => {
    const q = normalizeVi(productSearch.trim());
    if (!q) return catalogProducts;
    return catalogProducts.filter(
      (p) => normalizeVi(p.name).includes(q) || normalizeVi(p.brand).includes(q) || normalizeVi(p.id).includes(q),
    );
  }, [catalogProducts, productSearch]);

  const toggleProductId = (pid: string) => {
    setSelectedProductIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((v) => {
      if (statusFilter === 'active' && !v.is_active) return false;
      if (statusFilter === 'inactive' && v.is_active) return false;
      if (q && !v.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, statusFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopeMode === 'product' && selectedProductIds.length === 0) {
      showToast('Vui lòng chọn ít nhất 1 sản phẩm áp dụng mã giảm giá.', 'warning');
      return;
    }
    const cleanVal = digitsOnly(value);
    const cleanMin = digitsOnly(minSubtotal) || '0';
    const cleanMax = digitsOnly(maxDiscount);
    const cleanLimit = Number(digitsOnly(usageLimit) || '0');
    if (!cleanVal || Number(cleanVal) <= 0) {
      showToast('Giá trị giảm phải lớn hơn 0.', 'warning');
      return;
    }
    if (kind === 'percent' && Number(cleanVal) > 100) {
      showToast('Phần trăm giảm không được vượt quá 100%.', 'warning');
      return;
    }
    if (cleanLimit <= 0) {
      showToast('Giới hạn lượt sử dụng phải lớn hơn 0.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await vouchersApi.adminCreate({
        code: code.trim().toUpperCase(),
        kind,
        value: cleanVal,
        minimum_subtotal: cleanMin,
        maximum_discount: cleanMax ? cleanMax : null,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        usage_limit: cleanLimit,
        new_user_only: newUserOnly,
        applicable_product_ids: scopeMode === 'product' ? selectedProductIds : [],
      });
      showToast(`Đã tạo mã giảm giá ${code.trim().toUpperCase()} thành công.`, 'success');
      setCreateOpen(false);
      setCode('');
      setValue('10');
      setMinSubtotal('0');
      setMaxDiscount('');
      setUsageLimit('100');
      setNewUserOnly(false);
      setScopeMode('order');
      setSelectedProductIds([]);
      setProductSearch('');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo mã giảm giá.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (v: VoucherItem) => {
    setBusyId(v.id);
    try {
      await vouchersApi.adminUpdate(v.id, { is_active: !v.is_active });
      showToast(
        v.is_active ? `Đã ẩn mã ${v.code}.` : `Đã kích hoạt lại mã ${v.code}.`,
        'success',
      );
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái mã.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="adm-panel" data-testid="admin-vouchers">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Quản lý Mã giảm giá (Voucher)</h2>
          <p className="adm-panel-sub">
            Tạo chương trình khuyến mãi theo % hoặc số tiền cố định, giới hạn lượt dùng và thời gian áp dụng.
          </p>
        </div>
        <div className="adm-actions">
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="vfit-svg-visible" size={14} />
            <span>Làm mới</span>
          </button>
          {canWrite && (
            <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={() => setCreateOpen(true)}>
              <Plus className="vfit-svg-visible" size={14} />
              <span>Tạo mã mới</span>
            </button>
          )}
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
            placeholder="Tìm theo mã voucher..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className="adm-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
            setPage(1);
          }}
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="inactive">Đã tạm tắt</option>
        </select>
      </div>

      {loading ? (
        <div className="adm-empty-box">Đang tải danh sách mã giảm giá…</div>
      ) : paged.length === 0 ? (
        <div className="adm-empty-box">Chưa có mã giảm giá nào. Nhấn &ldquo;Tạo mã mới&rdquo; để bắt đầu.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Mã Voucher</th>
                <th>Phạm vi & Đối tượng</th>
                <th>Mức giảm</th>
                <th>Đơn tối thiểu</th>
                <th>Lượt dùng</th>
                <th>Hiệu lực</th>
                <th>Trạng thái</th>
                {canWrite ? <th>Thao tác</th> : null}
              </tr>
            </thead>
            <tbody>
              {paged.map((v) => {
                const expired = new Date(v.ends_at).getTime() <= Date.now();
                return (
                  <tr key={v.id} style={!v.is_active ? { opacity: 0.65 } : undefined}>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                        <Ticket className="vfit-svg-visible" size={15} color="#2563eb" />
                        <strong style={{ color: '#0f172a', letterSpacing: '0.03em' }}>{v.code}</strong>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', justifyContent: 'center' }}>
                        <span className={`adm-tag ${v.applicable_product_ids?.length ? 'info' : 'neutral'}`}>
                          <Tag className="vfit-svg-visible" size={11} style={{ marginRight: 3 }} />
                          {v.applicable_product_ids?.length
                            ? `${v.applicable_product_ids.length} sản phẩm`
                            : 'Toàn đơn'}
                        </span>
                        {v.new_user_only ? (
                          <span className="adm-tag warn">
                            <Sparkles className="vfit-svg-visible" size={11} style={{ marginRight: 3 }} />
                            Khách mới
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="tabular-nums">
                      <strong>{v.kind === 'percent' ? `${v.value}%` : formatMoney(v.value)}</strong>
                      {v.maximum_discount ? (
                        <div className="adm-user-email">Tối đa {formatMoney(v.maximum_discount)}</div>
                      ) : null}
                    </td>
                    <td className="tabular-nums">{formatMoney(v.minimum_subtotal)}</td>
                    <td className="tabular-nums">
                      <strong>{v.usage_count}</strong> / {v.usage_limit}
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                      {new Date(v.starts_at).toLocaleDateString('vi-VN')} →{' '}
                      {new Date(v.ends_at).toLocaleDateString('vi-VN')}
                    </td>
                    <td>
                      <span className={`adm-tag ${!v.is_active ? 'neutral' : expired ? 'warn' : 'ok'}`}>
                        {!v.is_active ? 'Tạm tắt' : expired ? 'Hết hạn' : 'Đang bật'}
                      </span>
                    </td>
                    {canWrite ? (
                      <td>
                        <div className="adm-actions">
                          <button
                            type="button"
                            className="adm-icon-btn"
                            disabled={busyId === v.id}
                            onClick={() => void handleToggleActive(v)}
                            title={v.is_active ? 'Ẩn mã giảm giá' : 'Hiện lại mã giảm giá'}
                          >
                            {v.is_active ? (
                              <EyeOff className="vfit-svg-visible" size={15} />
                            ) : (
                              <Eye className="vfit-svg-visible" size={15} />
                            )}
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} testId="admin-vouchers-pagination" />

      {createOpen ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Tạo mã giảm giá mới"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 540 }}>
            <div className="adm-modal-head">
              <h3>Tạo mã giảm giá mới</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setCreateOpen(false)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">Mã code (chữ hoa, số, -, _)</label>
                  <input
                    className="ds-input"
                    required
                    placeholder="VD: SALE20, FREESHIP"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Loại giảm giá</label>
                  <select className="ds-select" value={kind} onChange={(e) => setKind(e.target.value as 'percent' | 'fixed')}>
                    <option value="percent">Theo phần trăm (%)</option>
                    <option value="fixed">Số tiền cố định (VNĐ)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">{kind === 'percent' ? 'Giá trị (%)' : 'Số tiền giảm (VNĐ)'}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="ds-input"
                    required
                    placeholder={kind === 'percent' ? 'VD: 15' : 'VD: 100.000'}
                    value={kind === 'percent' ? digitsOnly(value) : formatThousands(value)}
                    onChange={(e) => setValue(digitsOnly(e.target.value))}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giới hạn lượt sử dụng</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="ds-input"
                    required
                    placeholder="VD: 1.000"
                    value={formatThousands(usageLimit)}
                    onChange={(e) => setUsageLimit(digitsOnly(e.target.value))}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">Đơn tối thiểu (VNĐ)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="ds-input"
                    placeholder="0"
                    value={minSubtotal === '0' ? '0' : formatThousands(minSubtotal)}
                    onChange={(e) => setMinSubtotal(digitsOnly(e.target.value) || '0')}
                  />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Giảm tối đa (VNĐ, tùy chọn)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="ds-input"
                    placeholder="Không giới hạn"
                    value={formatThousands(maxDiscount)}
                    onChange={(e) => setMaxDiscount(digitsOnly(e.target.value))}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="ds-field">
                  <label className="ds-label">Bắt đầu từ</label>
                  <input type="datetime-local" className="ds-input" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                </div>
                <div className="ds-field">
                  <label className="ds-label">Kết thúc lúc</label>
                  <input type="datetime-local" className="ds-input" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  padding: '0.6rem 0.75rem',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: '0.84rem',
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={newUserOnly}
                  onChange={(e) => setNewUserOnly(e.target.checked)}
                />
                <span>
                  <strong>Chỉ dành cho khách hàng mới</strong> (chưa có đơn hàng nào; chỉ hiển thị trên trang chủ cho khách chưa mua)
                </span>
              </label>

              <div className="ds-field">
                <label className="ds-label">Phạm vi áp dụng</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className={`ds-btn ds-btn--sm ${scopeMode === 'order' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                    onClick={() => setScopeMode('order')}
                  >
                    Toàn đơn hàng
                  </button>
                  <button
                    type="button"
                    className={`ds-btn ds-btn--sm ${scopeMode === 'product' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
                    onClick={() => setScopeMode('product')}
                  >
                    Sản phẩm cụ thể ({selectedProductIds.length})
                  </button>
                </div>
              </div>

              {scopeMode === 'product' ? (
                <div
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '0.65rem',
                    background: '#f8fafc',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <input
                    type="text"
                    className="ds-input"
                    placeholder="Tìm tên sản phẩm trong shop (gõ không dấu)..."
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                  />
                  {selectedProductIds.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {selectedProductIds.map((pid) => {
                        const prod = catalogProducts.find((p) => p.id === pid);
                        return (
                          <span
                            key={pid}
                            className="adm-tag info"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.74rem' }}
                          >
                            <span>{prod?.name || pid}</span>
                            <button
                              type="button"
                              onClick={() => toggleProductId(pid)}
                              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', display: 'inline-flex' }}
                              aria-label="Bỏ chọn sản phẩm"
                            >
                              <X size={12} className="vfit-svg-visible" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  <div style={{ maxHeight: 165, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {filteredCatalog.length === 0 ? (
                      <div style={{ fontSize: '0.8rem', color: '#64748b', padding: '0.4rem' }}>Không tìm thấy sản phẩm phù hợp.</div>
                    ) : (
                      filteredCatalog.map((p) => {
                        const checked = selectedProductIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.5rem',
                              padding: '0.35rem 0.5rem',
                              borderRadius: 8,
                              background: checked ? '#eff6ff' : '#ffffff',
                              border: `1px solid ${checked ? '#93c5fd' : '#e2e8f0'}`,
                              fontSize: '0.82rem',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleProductId(p.id)}
                            />
                            <span style={{ flex: 1, fontWeight: checked ? 600 : 400, color: '#0f172a' }}>{p.name}</span>
                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{formatMoney(p.price)}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : null}

              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setCreateOpen(false)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={saving}>
                  {saving ? 'Đang tạo…' : 'Tạo mã giảm giá'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
};
