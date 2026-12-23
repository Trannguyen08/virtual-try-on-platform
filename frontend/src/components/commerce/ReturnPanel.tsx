import React, { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../api/config';
import { privateFetch } from '../../api/privateClient';
import { OrderDetail } from '../../api/ordersApi';
import { formatMoney } from '../../api/money';

type ReturnRow = {
  id: string;
  status: string;
  reason: string;
  decision_reason: string | null;
  refund_id: string | null;
  tracking_carrier: string | null;
  tracking_number: string | null;
  evidence_images?: string[];
  refund_bank_name?: string | null;
  refund_account_number?: string | null;
  refund_account_holder?: string | null;
  refund_qr_image?: string | null;
  refunded_at?: string | null;
  customer_confirmed_at?: string | null;
  policy_snapshot?: { window_days: number; deadline: string } | null;
  items: ReturnItem[];
};
type ReturnItem = {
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
    by: string | null;
    at: string | null;
    note: string | null;
    source: string;
  } | null;
};
type Policy = { eligible: boolean; reason: string | null; window_days: number; deadline: string | null };
type Pending = {
  key: string;
  body: { reason: string; items: { order_item_id: string; quantity: number }[]; evidence_images?: string[] };
};

function resolveReturnImageUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/')) return `${API_BASE_URL}${url}`;
  return url;
}

function getReturnStatusLabel(row: ReturnRow): { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' } {
  if (row.status === 'requested') return { label: 'Chờ duyệt yêu cầu trả hàng', tone: 'warn' };
  if (row.status === 'approved') {
    return row.tracking_number
      ? { label: 'Đã gửi hàng hoàn · Chờ kho nhận', tone: 'ok' }
      : { label: 'Đã duyệt · Chờ gửi hàng hoàn', tone: 'warn' };
  }
  if (row.status === 'rejected') return { label: 'Đã hủy / Từ chối', tone: 'danger' };
  if (row.status === 'cancelled') return { label: 'Khách đã hủy', tone: 'neutral' };
  if (row.status === 'received') return { label: 'Đã nhận, chờ kiểm định', tone: 'warn' };
  if (row.status === 'refund_requested') return { label: 'Đã duyệt kiểm định · Chờ shop chuyển hoàn', tone: 'warn' };
  if (row.status === 'refunded') return { label: 'Shop đã chuyển hoàn tiền · Vui lòng xác nhận', tone: 'ok' };
  if (row.status === 'completed') return { label: 'Hoàn tất hoàn hàng & hoàn tiền', tone: 'ok' };
  if (row.status === 'inspected') {
    const items = Array.isArray(row.items) ? row.items : [];
    const allRejected =
      items.length > 0 &&
      items.every((it) => it.inspection && it.inspection.rejected === it.quantity);
    if (allRejected) {
      return { label: 'Đã gửi lại hàng cho khách', tone: 'danger' };
    }
    return { label: 'Đã kiểm định, chờ tạo yêu cầu hoàn tiền', tone: 'ok' };
  }
  return { label: row.status, tone: 'neutral' };
}

function InspectionForm({
  item,
  busy,
  submit,
}: {
  item: ReturnItem;
  busy: boolean;
  submit: (body: { sellable: number; damaged: number; rejected: number; note: string }) => Promise<void>;
}) {
  const [counts, setCounts] = useState({ sellable: 0, damaged: 0, rejected: 0 });
  const [note, setNote] = useState('');
  const total = counts.sellable + counts.damaged + counts.rejected;

  return (
    <form
      aria-label="Kiểm định sản phẩm trả"
      onSubmit={(e) => {
        e.preventDefault();
        void submit({ ...counts, note: note.trim() });
      }}
      style={{
        marginTop: '0.5rem',
        padding: '0.65rem',
        borderRadius: 6,
        border: '1px solid #cbd5e1',
        backgroundColor: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.45rem',
      }}
    >
      <p style={{ margin: 0, fontSize: '0.78rem', color: '#334155' }}>
        Phân loại đủ {item.quantity} sản phẩm. Chỉ hàng bán lại được mới nhập tồn bán.
      </p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(
          [
            ['sellable', 'Số lượng bán lại được'],
            ['damaged', 'Số lượng hàng hỏng'],
            ['rejected', 'Số lượng từ chối'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            {label}
            <input
              type="number"
              className="ds-input"
              required
              min={0}
              max={item.quantity}
              step={1}
              value={counts[key]}
              onChange={(e) => setCounts((current) => ({ ...current, [key]: Number(e.target.value) }))}
            />
          </label>
        ))}
      </div>
      <label style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
        Ghi chú kiểm định
        <input
          className="ds-input"
          required
          value={note}
          maxLength={255}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div>
        <button
          type="submit"
          className="ds-btn ds-btn--primary ds-btn--sm"
          disabled={busy || total !== item.quantity || !note.trim()}
        >
          Lưu kiểm định
        </button>
      </div>
    </form>
  );
}

export function ReturnPanel({
  order,
  admin = false,
  canDecide = false,
  canReceive = false,
  canRefund = false,
  onRequireCodConfirm,
}: {
  order: OrderDetail;
  admin?: boolean;
  canDecide?: boolean;
  canReceive?: boolean;
  canRefund?: boolean;
  onRequireCodConfirm?: () => void;
}) {
  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [reason, setReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [sendBackReason, setSendBackReason] = useState('');
  const [itemId, setItemId] = useState(order.items?.[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [evidenceImages, setEvidenceImages] = useState<string[]>([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [refundBankName, setRefundBankName] = useState('');
  const [refundAccountNumber, setRefundAccountNumber] = useState('');
  const [refundAccountHolder, setRefundAccountHolder] = useState('');
  const [refundQrImage, setRefundQrImage] = useState('');
  const [uploadingQr, setUploadingQr] = useState(false);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const actionLock = useRef(false);
  const [cancelReason, setCancelReason] = useState('');
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(`return-pending:${order.id}`) || 'null');
    } catch {
      return null;
    }
  });
  const path = `/api/v1/${admin ? 'admin/' : ''}orders/${encodeURIComponent(order.id)}/returns`;

  async function call(url: string, method = 'GET', body?: object, key?: string) {
    const response = await privateFetch(`${API_BASE_URL}${url}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json();
    if (!response.ok || payload.error) {
      const failure = new Error(payload.error?.message || 'Không xử lý được yêu cầu.');
      Object.assign(failure, { status: response.status });
      throw failure;
    }
    return payload.data;
  }

  async function load() {
    const data = await call(path);
    setRows(Array.isArray(data) ? data : []);
  }

  useEffect(() => {
    let active = true;
    call(path)
      .then((data) => {
        if (active) setRows(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [path]);

  async function action(fn: () => Promise<unknown>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xử lý được yêu cầu.');
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  async function handleUploadEvidence(files: FileList | null) {
    if (!files || files.length === 0) return;
    const remaining = Math.max(0, 5 - evidenceImages.length);
    if (remaining <= 0) {
      setError('Tối đa 5 ảnh minh chứng cho mỗi yêu cầu đổi trả.');
      return;
    }
    setUploadingEvidence(true);
    setError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await privateFetch(`${API_BASE_URL}/api/v1/returns/evidence-image`, {
          method: 'POST',
          body: fd,
        });
        const payload = await res.json();
        if (!res.ok || payload.error || !payload.data?.image_url) {
          throw new Error(payload.error?.message || 'Không thể tải ảnh minh chứng.');
        }
        uploaded.push(String(payload.data.image_url));
      }
      setEvidenceImages((prev) => [...prev, ...uploaded].slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải ảnh minh chứng.');
    } finally {
      setUploadingEvidence(false);
    }
  }

  async function handleUploadQr(file: File | null) {
    if (!file) return;
    setUploadingQr(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await privateFetch(`${API_BASE_URL}/api/v1/returns/evidence-image`, {
        method: 'POST',
        body: fd,
      });
      const payload = await res.json();
      if (!res.ok || payload.error || !payload.data?.image_url) {
        throw new Error(payload.error?.message || 'Không thể tải ảnh mã QR.');
      }
      setRefundQrImage(String(payload.data.image_url));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải ảnh mã QR.');
    } finally {
      setUploadingQr(false);
    }
  }

  async function create() {
    const request = pending || {
      key: crypto.randomUUID(),
      body: {
        reason,
        items: [{ order_item_id: itemId, quantity }],
        ...(evidenceImages.length > 0 ? { evidence_images: evidenceImages } : {}),
        ...(refundBankName.trim() ? { refund_bank_name: refundBankName.trim() } : {}),
        ...(refundAccountNumber.trim() ? { refund_account_number: refundAccountNumber.trim() } : {}),
        ...(refundAccountHolder.trim() ? { refund_account_holder: refundAccountHolder.trim() } : {}),
        ...(refundQrImage ? { refund_qr_image: refundQrImage } : {}),
      },
    };
    sessionStorage.setItem(`return-pending:${order.id}`, JSON.stringify(request));
    setPending(request);
    try {
      await call(path, 'POST', request.body, request.key);
      sessionStorage.removeItem(`return-pending:${order.id}`);
      setPending(null);
      setReason('');
    } catch (err) {
      if ([409, 422].includes((err as { status?: number }).status || 0)) {
        sessionStorage.removeItem(`return-pending:${order.id}`);
        setPending(null);
      }
      throw err;
    }
  }

  async function handleAcceptReturnAndRefund(row: ReturnRow) {
    if (row.status === 'approved') {
      await call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/receive`, 'POST', { restock: false });
    }
    const items = Array.isArray(row.items) ? row.items : [];
    for (const item of items) {
      if (!item.inspection) {
        await call(
          `/api/v1/admin/returns/${encodeURIComponent(row.id)}/items/${encodeURIComponent(item.id)}/inspection`,
          'POST',
          {
            sellable: item.quantity,
            damaged: 0,
            rejected: 0,
            note: 'Đã nhận hàng hoàn nguyên vẹn',
          },
        );
      }
    }
    if (canRefund && order.payment_status === 'paid') {
      await call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/refund`, 'POST');
      setNotice('Đã nhận hàng, nhập lại kho và tạo yêu cầu hoàn tiền (chờ đối soát).');
    } else if (order.payment_status !== 'paid') {
      setNotice('Đã nhận hàng & nhập lại kho. Hãy xác nhận đã thu tiền COD ở khung màu xanh bên dưới để tạo yêu cầu hoàn tiền.');
      onRequireCodConfirm?.();
    } else {
      setNotice('Đã nhận hàng & nhập lại kho thành công.');
    }
  }

  async function handleSendBackToCustomer(row: ReturnRow) {
    const cleanReason = sendBackReason.trim();
    if (!cleanReason) return;
    if (row.status === 'approved') {
      await call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/receive`, 'POST', { restock: false });
    }
    const items = Array.isArray(row.items) ? row.items : [];
    for (const item of items) {
      if (!item.inspection) {
        await call(
          `/api/v1/admin/returns/${encodeURIComponent(row.id)}/items/${encodeURIComponent(item.id)}/inspection`,
          'POST',
          {
            sellable: 0,
            damaged: 0,
            rejected: item.quantity,
            note: `Gửi lại khách: ${cleanReason}`,
          },
        );
      }
    }
    setSendBackReason('');
    setNotice(`Đã ghi nhận gửi lại hàng cho khách (${cleanReason}).`);
  }

  const safeRows = Array.isArray(rows) ? rows : [];

  return (
    <section className="cm-panel" aria-label="Trả hàng và hoàn tiền">
      <h3>Trả hàng và hoàn tiền</h3>
      {!admin && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void action(async () =>
              setPolicy(await call(`/api/v1/orders/${encodeURIComponent(order.id)}/return-policy`)),
            )
          }
        >
          Kiểm tra điều kiện trả hàng
        </button>
      )}
      {policy && (
        <p>
          Thời hạn: {policy.window_days} ngày từ khi giao hàng
          {policy.deadline ? `, đến ${new Date(policy.deadline).toLocaleString('vi-VN')}` : ''}.{' '}
          {policy.eligible ? 'Đủ điều kiện tạo yêu cầu.' : 'Hiện không đủ điều kiện trả hàng.'}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: '#be123c', fontSize: '0.84rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" style={{ color: '#047857', fontSize: '0.84rem', fontWeight: 600 }}>
          {notice}
        </p>
      )}
      {safeRows.length === 0 && <p>Chưa có yêu cầu trả hàng.</p>}

      {safeRows.map((row) => {
        const items = Array.isArray(row.items) ? row.items : [];
        const badge = getReturnStatusLabel(row);
        const allRejected =
          items.length > 0 &&
          items.every((it) => it.inspection && it.inspection.rejected === it.quantity);
        const canTriggerRefund =
          row.status === 'inspected' &&
          !allRejected &&
          (items.length === 0 ||
            items.some((it) =>
              it.eligible_refund_amount != null
                ? Number(it.eligible_refund_amount) > 0
                : Number(it.refund_amount || '0') > 0,
            ));

        return (
          <div
            key={row.id}
            style={{
              padding: '0.85rem',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              backgroundColor: '#f8fafc',
              marginBottom: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.4rem' }}>
              <span className={`adm-tag ${badge.tone}`}>{badge.label}</span>
              <span style={{ fontSize: '0.8rem', color: '#475569' }}>
                Lý do khách trả: <strong>{row.reason}</strong>
              </span>
            </div>

            {row.decision_reason && (
              <p style={{ margin: '0.25rem 0', fontSize: '0.82rem', color: '#334155' }}>
                Phản hồi người bán: {row.decision_reason}
              </p>
            )}

            {Array.isArray(row.evidence_images) && row.evidence_images.length > 0 && (
              <div style={{ margin: '0.45rem 0' }}>
                <div style={{ fontSize: '0.76rem', color: '#475569', marginBottom: '0.3rem', fontWeight: 600 }}>
                  Ảnh minh chứng hàng lỗi ({row.evidence_images.length}):
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {row.evidence_images.map((imgUrl, idx) => (
                    <a
                      key={`${row.id}-img-${idx}`}
                      href={resolveReturnImageUrl(imgUrl)}
                      target="_blank"
                      rel="noreferrer"
                      style={{ display: 'inline-block', borderRadius: 6, overflow: 'hidden', border: '1px solid #cbd5e1' }}
                    >
                      <img
                        src={resolveReturnImageUrl(imgUrl)}
                        alt={`Ảnh minh chứng ${idx + 1}`}
                        style={{ width: 64, height: 64, objectFit: 'cover', display: 'block' }}
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {(row.refund_bank_name || row.refund_account_number || row.refund_qr_image) && (
              <div style={{ margin: '0.45rem 0', padding: '0.5rem 0.65rem', borderRadius: 8, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: '0.78rem', color: '#334155' }}>
                <strong>Thông tin nhận tiền hoàn:</strong>{' '}
                {[row.refund_bank_name, row.refund_account_number, row.refund_account_holder].filter(Boolean).join(' · ') || 'Theo mã QR đính kèm'}
                {row.refund_qr_image ? (
                  <div style={{ marginTop: '0.35rem' }}>
                    <a href={resolveReturnImageUrl(row.refund_qr_image)} target="_blank" rel="noreferrer">
                      <img src={resolveReturnImageUrl(row.refund_qr_image)} alt="Mã QR nhận hoàn tiền" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6, border: '1px solid #cbd5e1' }} />
                    </a>
                  </div>
                ) : null}
              </div>
            )}

            {!admin && row.status === 'refunded' && (
              <div style={{ margin: '0.6rem 0', padding: '0.75rem 0.9rem', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ fontSize: '0.82rem', color: '#065f46' }}>
                  <strong>Shop đã chuyển hoàn tiền!</strong> Vui lòng kiểm tra tài khoản ngân hàng và xác nhận để hoàn tất đơn hoàn hàng.
                </div>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      await call(`/api/v1/returns/${encodeURIComponent(row.id)}/confirm-refund`, 'POST');
                      setNotice('Đã xác nhận nhận tiền hoàn! Đơn hàng đã chuyển sang trạng thái Hoàn hàng.');
                    })
                  }
                >
                  Xác nhận đã nhận tiền hoàn
                </button>
              </div>
            )}

            {!admin && row.status === 'approved' && !row.tracking_number ? (
              <div
                style={{
                  margin: '0.5rem 0',
                  padding: '0.65rem 0.8rem',
                  borderRadius: 8,
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  fontSize: '0.8rem',
                  color: '#1e3a8a',
                  lineHeight: 1.5,
                }}
              >
                <strong>Hướng dẫn gửi hàng hoàn:</strong> Vui lòng đóng gói sản phẩm gửi về{' '}
                <strong>Kho AI TRY-ON — 123 Lê Lợi, Q.1, TP.HCM (SĐT: 1900 6868)</strong>, sau đó nhập{' '}
                <strong>Đơn vị vận chuyển & Mã vận đơn</strong> bên dưới để shop xác nhận bạn đã gửi hàng.
              </div>
            ) : null}

            <ul style={{ margin: '0.4rem 0', paddingLeft: '1.15rem', fontSize: '0.82rem' }}>
              {items.map((item) => (
                <li key={item.order_item_id}>
                  <strong>
                    {order.items?.find((original) => original.id === item.order_item_id)?.product_name_snapshot || 'Sản phẩm'}
                  </strong>{' '}
                  × {item.quantity} · Dự kiến hoàn {formatMoney(item.refund_amount)}
                  {item.inspection ? (
                    <div style={{ color: '#475569', fontSize: '0.78rem' }}>
                      Bán lại được: {item.inspection.sellable} · Hỏng: {item.inspection.damaged} · Từ chối: {item.inspection.rejected}
                      {item.inspection.note ? ` · ${item.inspection.note}` : ''}
                      {item.eligible_refund_amount != null
                        ? ` · Đủ điều kiện đề nghị hoàn ${formatMoney(item.eligible_refund_amount)}`
                        : ''}
                    </div>
                  ) : null}
                  {admin && canReceive && row.status === 'received' && !item.inspection && (
                    <InspectionForm
                      item={item}
                      busy={busy}
                      submit={(payload) =>
                        action(() =>
                          call(
                            `/api/v1/admin/returns/${encodeURIComponent(row.id)}/items/${encodeURIComponent(item.id)}/inspection`,
                            'POST',
                            payload,
                          ),
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>

            {row.tracking_number && (
              <p style={{ margin: '0.25rem 0', fontSize: '0.8rem', color: '#475569' }}>
                Vận chuyển hoàn: {row.tracking_carrier} · {row.tracking_number}
              </p>
            )}

            {/* Khách hàng hủy ticket khi đang chờ duyệt */}
            {!admin && row.status === 'requested' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void action(() =>
                    call(`/api/v1/returns/${encodeURIComponent(row.id)}/cancel`, 'POST', { reason: cancelReason }),
                  );
                }}
              >
                <label>
                  Lý do hủy yêu cầu{' '}
                  <input required value={cancelReason} maxLength={255} onChange={(e) => setCancelReason(e.target.value)} />
                </label>
                <button disabled={busy}>Hủy yêu cầu trả hàng</button>
              </form>
            )}

            {/* Khách hàng gửi mã vận đơn hoàn */}
            {!admin && ['requested', 'approved'].includes(row.status) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void action(() =>
                    call(`/api/v1/returns/${encodeURIComponent(row.id)}/tracking`, 'PATCH', {
                      carrier,
                      tracking_number: tracking,
                    }),
                  );
                }}
              >
                <label>
                  Đơn vị hoàn <input required value={carrier} onChange={(e) => setCarrier(e.target.value)} />
                </label>
                <label>
                  Mã vận đơn hoàn <input required value={tracking} onChange={(e) => setTracking(e.target.value)} />
                </label>
                <button disabled={busy}>Lưu vận đơn hoàn</button>
              </form>
            )}

            {/* Bước 2 (Admin): Chấp nhận / Hủy ticket trả hàng */}
            {admin && canDecide && row.status === 'requested' && (
              <div style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="ds-field">
                  <label className="ds-label">
                    Lý do duyệt hoặc từ chối
                    <input
                      className="ds-input"
                      value={decisionReason}
                      maxLength={255}
                      placeholder="Ví dụ: Đồng ý trả hàng / Không đủ điều kiện đổi trả…"
                      onChange={(e) => setDecisionReason(e.target.value)}
                    />
                  </label>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="ds-btn ds-btn--primary ds-btn--sm"
                    disabled={busy || !decisionReason.trim()}
                    onClick={() =>
                      void action(() =>
                        call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/decision`, 'POST', {
                          decision: 'approved',
                          reason: decisionReason.trim(),
                        }),
                      )
                    }
                  >
                    Duyệt
                  </button>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    style={{ color: '#be123c', borderColor: '#fda4af' }}
                    disabled={busy || !decisionReason.trim()}
                    onClick={() =>
                      void action(() =>
                        call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/decision`, 'POST', {
                          decision: 'rejected',
                          reason: decisionReason.trim(),
                        }),
                      )
                    }
                  >
                    Từ chối
                  </button>
                </div>
              </div>
            )}

            {/* Bước 3 (Admin): Nhận hàng chờ kiểm định chi tiết HOẶC thao tác nhanh nguyên vẹn */}
            {admin && canReceive && row.status === 'approved' && (
              <div style={{ marginTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.65rem', paddingTop: '0.65rem', borderTop: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={busy}
                    onClick={() =>
                      void action(() =>
                        call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/receive`, 'POST', { restock: false }),
                      )
                    }
                  >
                    Xác nhận đã nhận hàng, chờ kiểm định
                  </button>
                  <button
                    type="button"
                    className="ds-btn ds-btn--primary ds-btn--sm"
                    disabled={busy}
                    onClick={() => void action(() => handleAcceptReturnAndRefund(row))}
                  >
                    Nhận nguyên vẹn &amp; tạo yêu cầu hoàn tiền
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
                  <div className="ds-field" style={{ flex: '1 1 220px' }}>
                    <label className="ds-label">
                      Hoặc gửi lại cho khách (nhập lý do bắt buộc)
                      <input
                        className="ds-input"
                        value={sendBackReason}
                        maxLength={220}
                        placeholder="Ví dụ: Sản phẩm đã qua sử dụng / rách tem mác…"
                        onChange={(e) => setSendBackReason(e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    style={{ color: '#be123c', borderColor: '#fda4af' }}
                    disabled={busy || !sendBackReason.trim()}
                    onClick={() => void action(() => handleSendBackToCustomer(row))}
                  >
                    Gửi lại hàng
                  </button>
                </div>
              </div>
            )}

            {/* Trường hợp đã kiểm định nhưng chưa tạo yêu cầu hoàn tiền */}
            {admin && canRefund && canTriggerRefund && (
              <div style={{ marginTop: '0.6rem' }}>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    void action(() => call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/refund`, 'POST'))
                  }
                >
                  Tạo yêu cầu hoàn tiền
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Bước 1 (Người mua): Tạo ticket trả hàng */}
      {!admin && order.order_status === 'delivered' && (pending || policy?.eligible !== false) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action(create);
          }}
        >
          {pending ? (
            <p>Yêu cầu trước chưa rõ kết quả; gửi lại sẽ dùng cùng mã yêu cầu.</p>
          ) : (
            <>
              <label>
                Sản phẩm{' '}
                <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
                  {order.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.product_name_snapshot} · {item.size_snapshot} · {item.color_snapshot}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số lượng{' '}
                <input
                  type="number"
                  min={1}
                  max={order.items.find((item) => item.id === itemId)?.quantity || 1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Lý do <input required maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div style={{ marginTop: '0.5rem', marginBottom: '0.5rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: '0.3rem' }}>
                  Hình ảnh hàng lỗi / minh chứng (tùy chọn, tối đa 5 ảnh)
                </div>
                <label
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  style={{ cursor: uploadingEvidence ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <span>{uploadingEvidence ? 'Đang tải ảnh…' : '+ Chọn ảnh minh chứng'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    style={{ display: 'none' }}
                    disabled={uploadingEvidence || evidenceImages.length >= 5}
                    onChange={(e) => {
                      void handleUploadEvidence(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
                {evidenceImages.length > 0 ? (
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                    {evidenceImages.map((imgUrl, idx) => (
                      <div key={imgUrl + idx} style={{ position: 'relative', width: 62, height: 62, borderRadius: 6, overflow: 'hidden', border: '1px solid #cbd5e1' }}>
                        <img
                          src={resolveReturnImageUrl(imgUrl)}
                          alt={`Minh chứng ${idx + 1}`}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                        <button
                          type="button"
                          aria-label="Xóa ảnh"
                          onClick={() => setEvidenceImages((prev) => prev.filter((_, i) => i !== idx))}
                          style={{
                            position: 'absolute',
                            top: 2,
                            right: 2,
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'rgba(15,23,42,0.75)',
                            color: '#ffffff',
                            fontSize: '0.7rem',
                            cursor: 'pointer',
                            lineHeight: 1,
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
              <div style={{ marginTop: '0.6rem', marginBottom: '0.6rem', padding: '0.75rem', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}>
                  Thông tin nhận tiền hoàn (Tài khoản ngân hàng hoặc ảnh mã QR)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.45rem' }}>
                  <input className="ds-input" placeholder="Tên ngân hàng (VD: Vietcombank, MB)" value={refundBankName} onChange={(e) => setRefundBankName(e.target.value)} />
                  <input className="ds-input" placeholder="Số tài khoản" value={refundAccountNumber} onChange={(e) => setRefundAccountNumber(e.target.value)} />
                  <input className="ds-input" placeholder="Tên chủ tài khoản" value={refundAccountHolder} onChange={(e) => setRefundAccountHolder(e.target.value)} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <label className="ds-btn ds-btn--secondary ds-btn--sm" style={{ cursor: uploadingQr ? 'wait' : 'pointer' }}>
                    <span>{uploadingQr ? 'Đang tải QR…' : '+ Tải ảnh mã QR ngân hàng'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      disabled={uploadingQr}
                      onChange={(e) => {
                        void handleUploadQr(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {refundQrImage ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <img src={resolveReturnImageUrl(refundQrImage)} alt="QR hoàn tiền" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, border: '1px solid #cbd5e1' }} />
                      <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={() => setRefundQrImage('')}>
                        Xóa QR
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          )}
          <button type="submit" disabled={busy}>
            {pending ? 'Thử lại yêu cầu' : 'Gửi yêu cầu trả hàng'}
          </button>
        </form>
      )}
    </section>
  );
}
