import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Copy, Image as ImageIcon, PackageCheck, RefreshCw, RotateCcw, Search, Truck, X, XCircle } from 'lucide-react';
import { API_BASE_URL } from '../../api/config';
import { formatMoney } from '../../api/money';
import { AdminReturnRow, adminReturnsApi } from '../../api/storeApi';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../context/ToastContext';
import { AdminPagination } from './AdminPagination';

function resolveReturnImageUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/')) return `${API_BASE_URL}${url}`;
  return url;
}

const PAGE_SIZE = 10;

const RETURN_STATUS_META: Record<string, { label: string; cls: string }> = {
  requested: { label: '1. Chờ duyệt', cls: 'warn' },
  approved: { label: '2. Đã duyệt', cls: 'admin' },
  rejected: { label: 'Từ chối', cls: 'fail' },
  cancelled: { label: 'Khách đã hủy', cls: 'neutral' },
  received: { label: '3. Đã nhận kho', cls: 'admin' },
  inspected: { label: '4. Đã kiểm định', cls: 'info' },
  refund_requested: { label: '4. Chờ chuyển hoàn', cls: 'warn' },
  refunded: { label: '5. Đã chuyển hoàn · Chờ khách XN', cls: 'ok' },
  completed: { label: '6. Hoàn tất (Hoàn hàng)', cls: 'ok' },
};

export const AdminReturns: React.FC<{ canWrite?: boolean }> = ({ canWrite = true }) => {
  const { showToast } = useToast();
  const [rows, setRows] = useState<AdminReturnRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [decisionTarget, setDecisionTarget] = useState<{ row: AdminReturnRow; decision: 'approved' | 'rejected' } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [receiveTarget, setReceiveTarget] = useState<AdminReturnRow | null>(null);

  // Inspection modal state (Step 4: received -> inspected)
  const [inspectTarget, setInspectTarget] = useState<AdminReturnRow | null>(null);
  const [evidencePreview, setEvidencePreview] = useState<{ code: string; images: string[] } | null>(null);
  const [inspectDrafts, setInspectDrafts] = useState<
    Record<string, { sellable: number; damaged: number; rejected: number; note: string }>
  >({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminReturnsApi.list(1, 100);
      setRows(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải danh sách yêu cầu đổi trả.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopyOrderCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast(`Đã copy mã đơn ${code}`, 'success', 2500);
    } catch {
      showToast('Không thể copy mã đơn vào clipboard.', 'warning');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const normDateQ = q.replace(/\./g, '/').replace(/-/g, '/');
    return rows.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (q) {
        const dStr = new Date(r.created_at).toLocaleDateString('vi-VN'); // dd/mm/yyyy
        const matchText =
          r.order_id.toLowerCase().includes(q) ||
          (r.order_number || '').toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q) ||
          (r.tracking_number || '').toLowerCase().includes(q) ||
          dStr.includes(normDateQ);
        if (!matchText) return false;
      }
      return true;
    });
  }, [rows, search, statusFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const handleDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    setBusyId(decisionTarget.row.id);
    try {
      await adminReturnsApi.decide(
        decisionTarget.row.id,
        decisionTarget.decision,
        decisionReason.trim() ||
          (decisionTarget.decision === 'approved' ? 'Chấp nhận yêu cầu đổi trả' : 'Từ chối yêu cầu đổi trả'),
      );
      showToast(
        decisionTarget.decision === 'approved'
          ? 'Đã duyệt yêu cầu đổi trả. Đang chờ khách gửi hàng & cập nhật mã vận đơn.'
          : 'Đã từ chối yêu cầu đổi trả.',
        'success',
      );
      setDecisionTarget(null);
      setDecisionReason('');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật quyết định.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReceive = async (row: AdminReturnRow) => {
    setBusyId(row.id);
    try {
      // Backend enforces receiving without auto-restock; stock is restored explicitly during inspection.
      await adminReturnsApi.receive(row.id, false);
      setReceiveTarget(null);
      showToast('Đã xác nhận nhận hàng hoàn về kho. Tiếp theo hãy kiểm định tình trạng hàng.', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xác nhận nhận hàng hoàn.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openInspectModal = (row: AdminReturnRow) => {
    const initial: Record<string, { sellable: number; damaged: number; rejected: number; note: string }> = {};
    for (const it of row.items) {
      if (!it.inspection) {
        initial[it.id] = { sellable: it.quantity, damaged: 0, rejected: 0, note: 'Hàng nguyên vẹn, đủ tem mác' };
      }
    }
    setInspectDrafts(initial);
    setInspectTarget(row);
  };

  const handleSubmitInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget) return;
    const uninspected = inspectTarget.items.filter((it) => !it.inspection);
    for (const it of uninspected) {
      const d = inspectDrafts[it.id];
      if (!d || d.sellable + d.damaged + d.rejected !== it.quantity || !d.note.trim()) {
        showToast(`Vui lòng phân loại đủ ${it.quantity} sản phẩm và nhập ghi chú kiểm định.`, 'warning');
        return;
      }
    }
    setBusyId(inspectTarget.id);
    try {
      for (const it of uninspected) {
        const d = inspectDrafts[it.id];
        await adminReturnsApi.inspectItem(inspectTarget.id, it.id, {
          sellable: d.sellable,
          damaged: d.damaged,
          rejected: d.rejected,
          note: d.note.trim(),
        });
      }
      showToast('Đã hoàn tất kiểm định & cộng tồn kho phần bán lại được. Có thể tạo hoàn tiền ngay.', 'success');
      setInspectTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu kết quả kiểm định.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkRefunded = async (row: AdminReturnRow) => {
    setBusyId(row.id);
    try {
      await adminReturnsApi.markRefunded(row.id);
      showToast('Đã đánh dấu chuyển hoàn tiền và gửi email kèm nút xác nhận tới khách hàng!', 'success', 5000);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đánh dấu đã hoàn tiền.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="adm-panel" data-testid="admin-returns">
      <div className="adm-panel-head">
        <div>
          <h2 className="adm-panel-title">Quản lý Đổi trả & Kiểm định hàng hoàn</h2>
          <p className="adm-panel-sub">
            Quy trình 5 bước: Khách gửi yêu cầu → Admin duyệt → Khách gửi hàng & điền vận đơn → Admin nhận kho & kiểm định → Tạo hoàn tiền.
          </p>
        </div>
        <div className="adm-actions">
          <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="vfit-svg-visible" size={14} />
            <span>Làm mới</span>
          </button>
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
            placeholder="Tìm mã đơn, mã phiếu, vận đơn, lý do hoặc ngày (22/12, 22.12)..."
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
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {Object.entries(RETURN_STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="adm-empty-box">Đang tải yêu cầu đổi trả…</div>
      ) : paged.length === 0 ? (
        <div className="adm-empty-box">Hiện chưa có yêu cầu đổi trả nào.</div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Mã phiếu / Đơn hàng</th>
                <th>Lý do trả hàng</th>
                <th>Ảnh hàng lỗi</th>
                <th>TK / QR Hoàn tiền</th>
                <th>Số lượng & Tiền hoàn</th>
                <th>Vận đơn khách gửi trả</th>
                <th>Trạng thái</th>
                <th>Ngày tạo</th>
                {canWrite ? <th>Thao tác</th> : null}
              </tr>
            </thead>
            <tbody>
              {paged.map((r) => {
                const meta =
                  r.status === 'approved'
                    ? r.tracking_number
                      ? { label: '2. Khách đã gửi hàng', cls: 'info' }
                      : { label: '2. Chờ khách gửi hàng', cls: 'warn' }
                    : (RETURN_STATUS_META[r.status] ?? { label: r.status, cls: 'neutral' });
                const totalQty = r.items.reduce((acc, it) => acc + it.quantity, 0);
                const totalRefund = r.items.reduce(
                  (acc, it) => acc + Number(it.eligible_refund_amount ?? it.refund_amount ?? 0),
                  0,
                );
                const orderCode = r.order_number || r.order_id;
                const imgs = r.evidence_images || [];
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="adm-user-name">#{r.id.slice(0, 8).toUpperCase()}</div>
                      <div className="adm-user-email" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <a
                          href={`/admin/payments?search=${encodeURIComponent(orderCode)}`}
                          style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'underline' }}
                          title={`Lọc đúng đơn ${orderCode} ở trang Đơn hàng`}
                        >
                          {orderCode.length > 16 ? `${orderCode.slice(0, 14)}…` : orderCode}
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyOrderCode(orderCode)}
                          title={`Copy mã đơn ${orderCode}`}
                          aria-label={`Copy mã đơn ${orderCode}`}
                          style={{
                            border: '1px solid #cbd5e1',
                            background: '#ffffff',
                            borderRadius: 5,
                            padding: '2px 4px',
                            cursor: 'pointer',
                            color: '#475569',
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          <Copy size={11} className="vfit-svg-visible" />
                        </button>
                      </div>
                    </td>
                    <td style={{ maxWidth: 200, textAlign: 'left', fontSize: '0.8rem', color: '#334155' }}>
                      {r.reason}
                    </td>
                    <td>
                      {imgs.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setEvidencePreview({ code: `Ảnh hàng lỗi — Đơn ${orderCode}`, images: imgs })}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: 8,
                            padding: '3px 6px',
                            cursor: 'pointer',
                          }}
                          title="Nhấn để phóng to ảnh minh chứng hàng lỗi"
                        >
                          <img
                            src={resolveReturnImageUrl(imgs[0])}
                            alt="Ảnh hàng lỗi"
                            style={{ width: 28, height: 28, objectFit: 'cover', borderRadius: 4, display: 'block' }}
                          />
                          <span style={{ fontSize: '0.73rem', fontWeight: 600, color: '#0f172a' }}>
                            {imgs.length} ảnh
                          </span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>—</span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.76rem', color: '#334155', textAlign: 'left', maxWidth: 190 }}>
                      {r.refund_bank_name || r.refund_account_number || r.refund_qr_image ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                          {r.refund_bank_name ? <strong style={{ color: '#0f172a' }}>{r.refund_bank_name}</strong> : null}
                          {r.refund_account_number ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <code>{r.refund_account_number}</code>
                              <button
                                type="button"
                                onClick={() => void handleCopyOrderCode(r.refund_account_number || '')}
                                title="Copy số tài khoản"
                                style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: '#2563eb' }}
                              >
                                <Copy size={11} className="vfit-svg-visible" />
                              </button>
                            </span>
                          ) : null}
                          {r.refund_account_holder ? <span style={{ color: '#64748b' }}>{r.refund_account_holder}</span> : null}
                          {r.refund_qr_image ? (
                            <button
                              type="button"
                              onClick={() => setEvidencePreview({ code: `Mã QR chuyển khoản — Đơn ${orderCode}`, images: [r.refund_qr_image!] })}
                              className="ds-btn ds-btn--secondary ds-btn--sm"
                              style={{ padding: '2px 6px', fontSize: '0.71rem', width: 'fit-content' }}
                            >
                              Xem mã QR
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Chưa cung cấp</span>
                      )}
                    </td>
                    <td className="tabular-nums">
                      <strong>{totalQty} sp</strong>
                      <div className="adm-user-email">{formatMoney(String(totalRefund))}</div>
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#334155' }}>
                      {r.tracking_number ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0369a1', fontWeight: 600 }}>
                          <Truck size={13} className="vfit-svg-visible" />
                          <span>
                            {r.tracking_carrier || 'ĐVVC'}: {r.tracking_number}
                          </span>
                        </span>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Chưa gửi mã</span>
                      )}
                    </td>
                    <td>
                      <span className={`adm-tag ${meta.cls}`}>{meta.label}</span>
                    </td>
                    <td style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                      {new Date(r.created_at).toLocaleDateString('vi-VN')}
                    </td>
                    {canWrite ? (
                      <td>
                        <div className="adm-actions">
                          {r.status === 'requested' ? (
                            <>
                              <button
                                type="button"
                                className="adm-icon-btn success"
                                disabled={busyId === r.id}
                                onClick={() => {
                                  setDecisionTarget({ row: r, decision: 'approved' });
                                  setDecisionReason('Chấp nhận yêu cầu đổi trả theo chính sách');
                                }}
                                title="Duyệt yêu cầu"
                              >
                                <CheckCircle2 className="vfit-svg-visible" size={15} />
                              </button>
                              <button
                                type="button"
                                className="adm-icon-btn danger"
                                disabled={busyId === r.id}
                                onClick={() => {
                                  setDecisionTarget({ row: r, decision: 'rejected' });
                                  setDecisionReason('');
                                }}
                                title="Từ chối yêu cầu"
                              >
                                <XCircle className="vfit-svg-visible" size={15} />
                              </button>
                            </>
                          ) : null}
                          {r.status === 'approved' ? (
                            <button
                              type="button"
                              className="adm-icon-btn"
                              disabled={busyId === r.id}
                              onClick={() => setReceiveTarget(r)}
                              title="Xác nhận đã nhận hàng hoàn về kho"
                            >
                              <PackageCheck className="vfit-svg-visible" size={15} />
                            </button>
                          ) : null}
                          {r.status === 'received' ? (
                            <button
                              type="button"
                              className="adm-icon-btn success"
                              disabled={busyId === r.id}
                              onClick={() => openInspectModal(r)}
                              title="Kiểm định hàng hoàn & nhập kho"
                            >
                              <ClipboardCheck className="vfit-svg-visible" size={15} />
                            </button>
                          ) : null}
                          {(r.status === 'inspected' || r.status === 'refund_requested') && totalRefund > 0 ? (
                            <button
                              type="button"
                              className="ds-btn ds-btn--primary ds-btn--sm"
                              style={{ padding: '0.22rem 0.55rem', fontSize: '0.72rem', whiteSpace: 'nowrap' }}
                              disabled={busyId === r.id}
                              onClick={() => void handleMarkRefunded(r)}
                              title="Xác nhận đã chuyển hoàn tiền & gửi email cho khách hàng"
                            >
                              <RotateCcw className="vfit-svg-visible" size={13} />
                              <span>Đã hoàn tiền</span>
                            </button>
                          ) : null}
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

      <AdminPagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} testId="admin-returns-pagination" />

      {/* Decision Modal (Approve / Reject) */}
      {decisionTarget ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDecisionTarget(null);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 460 }}>
            <div className="adm-modal-head">
              <h3>{decisionTarget.decision === 'approved' ? 'Duyệt yêu cầu đổi trả' : 'Từ chối yêu cầu đổi trả'}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setDecisionTarget(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleDecision(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div className="ds-field">
                <label className="ds-label">Ghi chú / Lý do phản hồi khách hàng</label>
                <textarea
                  className="ds-input"
                  rows={3}
                  required
                  placeholder={decisionTarget.decision === 'approved' ? 'VD: Đồng ý đổi trả, vui lòng gửi hàng về kho...' : 'VD: Sản phẩm đã qua sử dụng...'}
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                />
              </div>
              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setDecisionTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={Boolean(busyId)}>
                  {decisionTarget.decision === 'approved' ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Inspection Modal (Step 4: received -> inspected) */}
      {inspectTarget ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectTarget(null);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 560 }}>
            <div className="adm-modal-head">
              <h3>Kiểm định hàng hoàn #{inspectTarget.id.slice(0, 8).toUpperCase()}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setInspectTarget(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitInspection(e)} className="adm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#475569' }}>
                Phân loại thực tế sau khi mở hộp. Chỉ số lượng <strong>Bán lại được</strong> mới tự động cộng lại tồn kho; tiền hoàn tính trên <strong>Bán lại được + Hư hỏng</strong>.
              </p>
              {inspectTarget.items.map((it) => {
                if (it.inspection) {
                  return (
                    <div key={it.id} style={{ padding: '0.7rem', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
                      <strong>Item #{it.order_item_id.slice(0, 8)}</strong> (×{it.quantity}): Đã kiểm định — Bán lại: {it.inspection.sellable}, Hỏng: {it.inspection.damaged}, Từ chối: {it.inspection.rejected}
                    </div>
                  );
                }
                const d = inspectDrafts[it.id] || { sellable: it.quantity, damaged: 0, rejected: 0, note: '' };
                const sum = d.sellable + d.damaged + d.rejected;
                return (
                  <div key={it.id} style={{ padding: '0.8rem', borderRadius: 10, background: '#f8fafc', border: '1px solid #cbd5e1', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                      <strong>Sản phẩm #{it.order_item_id.slice(0, 8)} (SL trả: {it.quantity})</strong>
                      <span style={{ color: sum === it.quantity ? '#15803d' : '#dc2626', fontWeight: 600 }}>
                        Đã phân loại: {sum}/{it.quantity}
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                      <div className="ds-field">
                        <label className="ds-label">Bán lại được</label>
                        <input
                          type="number"
                          className="ds-input"
                          min={0}
                          max={it.quantity}
                          value={d.sellable}
                          onChange={(e) =>
                            setInspectDrafts((prev) => ({
                              ...prev,
                              [it.id]: { ...d, sellable: Number(e.target.value) },
                            }))
                          }
                        />
                      </div>
                      <div className="ds-field">
                        <label className="ds-label">Hư hỏng</label>
                        <input
                          type="number"
                          className="ds-input"
                          min={0}
                          max={it.quantity}
                          value={d.damaged}
                          onChange={(e) =>
                            setInspectDrafts((prev) => ({
                              ...prev,
                              [it.id]: { ...d, damaged: Number(e.target.value) },
                            }))
                          }
                        />
                      </div>
                      <div className="ds-field">
                        <label className="ds-label">Từ chối</label>
                        <input
                          type="number"
                          className="ds-input"
                          min={0}
                          max={it.quantity}
                          value={d.rejected}
                          onChange={(e) =>
                            setInspectDrafts((prev) => ({
                              ...prev,
                              [it.id]: { ...d, rejected: Number(e.target.value) },
                            }))
                          }
                        />
                      </div>
                    </div>
                    <div className="ds-field">
                      <label className="ds-label">Ghi chú kiểm định</label>
                      <input
                        className="ds-input"
                        required
                        value={d.note}
                        onChange={(e) =>
                          setInspectDrafts((prev) => ({
                            ...prev,
                            [it.id]: { ...d, note: e.target.value },
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
              <div className="adm-modal-foot">
                <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setInspectTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={Boolean(busyId)}>
                  Lưu kiểm định & Cập nhật kho
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Evidence Images Lightbox Modal */}
      {evidencePreview ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEvidencePreview(null);
          }}
        >
          <div className="adm-modal" style={{ maxWidth: 760 }}>
            <div className="adm-modal-head">
              <h3>{evidencePreview.code}</h3>
              <button type="button" className="adm-icon-btn" onClick={() => setEvidencePreview(null)} aria-label="Đóng">
                <X className="vfit-svg-visible" size={16} />
              </button>
            </div>
            <div
              className="adm-modal-body"
              style={{
                display: 'grid',
                gridTemplateColumns: evidencePreview.images.length === 1 ? '1fr' : 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '0.75rem',
                maxHeight: '78vh',
                overflowY: 'auto',
              }}
            >
              {evidencePreview.images.map((imgUrl, idx) => (
                <a
                  key={idx}
                  href={resolveReturnImageUrl(imgUrl)}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: '1px solid #cbd5e1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#f8fafc',
                    padding: '0.5rem',
                  }}
                  title="Nhấn để mở ảnh gốc trong tab mới"
                >
                  <img
                    src={resolveReturnImageUrl(imgUrl)}
                    alt={`Ảnh minh chứng ${idx + 1}`}
                    style={{ maxWidth: '100%', maxHeight: '65vh', width: 'auto', height: 'auto', objectFit: 'contain', display: 'block' }}
                  />
                </a>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(receiveTarget)}
        title="Xác nhận đã nhận hàng hoàn về kho?"
        description={
          receiveTarget
            ? receiveTarget.tracking_number
              ? `Xác nhận kho đã nhận gói hàng hoàn #${receiveTarget.id.slice(0, 8).toUpperCase()} (Vận đơn ${receiveTarget.tracking_carrier || ''}: ${receiveTarget.tracking_number})? Sau bước này bạn sẽ kiểm định tình trạng sản phẩm trước khi cộng kho.`
              : `Khách chưa nhập mã vận đơn cho phiếu #${receiveTarget.id.slice(0, 8).toUpperCase()}. Chỉ xác nhận nếu bạn đã nhận hàng trực tiếp tại kho/cửa hàng.`
            : ''
        }
        confirmLabel="Xác nhận đã nhận kho"
        busy={Boolean(busyId)}
        onCancel={() => setReceiveTarget(null)}
        onConfirm={() => {
          if (receiveTarget) void handleReceive(receiveTarget);
        }}
      />
    </div>
  );
};
