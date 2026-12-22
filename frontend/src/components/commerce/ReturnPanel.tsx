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
type Pending = { key: string; body: { reason: string; items: { order_item_id: string; quantity: number }[] } };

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
  if (row.status === 'refund_requested') return { label: 'Đã tạo yêu cầu hoàn tiền (chờ xử lý)', tone: 'ok' };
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

  async function create() {
    const request = pending || { key: crypto.randomUUID(), body: { reason, items: [{ order_item_id: itemId, quantity }] } };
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
