import React, { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../api/config';
import { privateFetch } from '../../api/privateClient';
import { OrderDetail } from '../../api/ordersApi';
import { formatMoney } from '../../api/money';

type ReturnRow = { id: string; status: string; reason: string; decision_reason: string | null; refund_id: string | null;
  tracking_carrier: string | null; tracking_number: string | null;
  policy_snapshot?: { window_days: number; deadline: string } | null;
  items: ReturnItem[] };
type ReturnItem = { id: string; order_item_id: string; quantity: number; refund_amount: string; restocked: boolean;
  eligible_refund_amount?: string | null;
  inspection?: { sellable: number; damaged: number; rejected: number; by: string | null; at: string | null; note: string | null; source: string } | null };
type Policy = { eligible: boolean; reason: string | null; window_days: number; deadline: string | null };
type Pending = { key: string; body: { reason: string; items: { order_item_id: string; quantity: number }[] } };
const labels: Record<string, string> = { requested:'Chờ duyệt', approved:'Đã duyệt', rejected:'Từ chối', cancelled:'Khách đã hủy', received:'Đã nhận, chờ kiểm định', inspected:'Đã kiểm định', refund_requested:'Chờ xử lý hoàn tiền bên ngoài' };

export function ReturnPanel({ order, admin = false, canDecide = false, canReceive = false, canRefund = false }: {
  order: OrderDetail; admin?: boolean; canDecide?: boolean; canReceive?: boolean; canRefund?: boolean;
}) {
  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [reason, setReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [itemId, setItemId] = useState(order.items?.[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const actionLock = useRef(false);
  const [cancelReason, setCancelReason] = useState('');
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [pending, setPending] = useState<Pending | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(`return-pending:${order.id}`) || 'null'); } catch { return null; }
  });
  const path = `/api/v1/${admin ? 'admin/' : ''}orders/${encodeURIComponent(order.id)}/returns`;
  async function call(url: string, method = 'GET', body?: object, key?: string) {
    const response = await privateFetch(`${API_BASE_URL}${url}`, { method, headers: {
      ...(body ? { 'Content-Type':'application/json' } : {}), ...(key ? { 'Idempotency-Key':key } : {}),
    }, body: body ? JSON.stringify(body) : undefined });
    const payload = await response.json();
    if (!response.ok || payload.error) {
      const failure = new Error(payload.error?.message || 'Không xử lý được yêu cầu.');
      Object.assign(failure, { status:response.status });
      throw failure;
    }
    return payload.data;
  }
  async function load() { setRows(await call(path)); }
  useEffect(() => { let active = true; call(path).then(data => { if (active) setRows(data); })
    .catch(err => { if (active) setError(err.message); }); return () => { active = false; }; }, [path]);
  async function action(fn: () => Promise<unknown>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Không xử lý được yêu cầu.'); }
    finally { actionLock.current = false; setBusy(false); }
  }
  async function create() {
    const request = pending || { key:crypto.randomUUID(), body:{ reason, items:[{ order_item_id:itemId, quantity }] } };
    sessionStorage.setItem(`return-pending:${order.id}`, JSON.stringify(request)); setPending(request);
    try {
      await call(path, 'POST', request.body, request.key);
      sessionStorage.removeItem(`return-pending:${order.id}`); setPending(null); setReason('');
    } catch (err) {
      if ([409, 422].includes((err as { status?: number }).status || 0)) {
        sessionStorage.removeItem(`return-pending:${order.id}`); setPending(null);
      }
      throw err;
    }
  }
  return <section className="cm-panel" aria-label="Trả hàng và hoàn tiền">
    <h3>Trả hàng và hoàn tiền</h3>
    {!admin && <button type="button" disabled={busy} onClick={() => void action(async () => setPolicy(await call(`/api/v1/orders/${encodeURIComponent(order.id)}/return-policy`)))}>Kiểm tra điều kiện trả hàng</button>}
    {policy && <p>Thời hạn: {policy.window_days} ngày từ khi giao hàng{policy.deadline ? `, đến ${new Date(policy.deadline).toLocaleString('vi-VN')}` : ''}. {policy.eligible ? 'Đủ điều kiện tạo yêu cầu.' : 'Hiện không đủ điều kiện trả hàng.'} Giảm giá gốc được giữ nguyên, không tự hoàn lượt voucher hoặc phí vận chuyển.</p>}
    {error && <p role="alert">{error}</p>}
    {rows.length === 0 && <p>Chưa có yêu cầu trả hàng.</p>}
    {rows.map(row => <div key={row.id}>
      <p>{labels[row.status] || row.status} · Lý do: {row.reason}</p>
      {row.decision_reason && <p>Lý do xử lý: {row.decision_reason}</p>}
      {row.policy_snapshot && <p>Hạn tạo yêu cầu theo chính sách {row.policy_snapshot.window_days} ngày: {new Date(row.policy_snapshot.deadline).toLocaleString('vi-VN')}</p>}
      <ul>{row.items.map(item => <li key={item.order_item_id}>
        {order.items?.find(original => original.id === item.order_item_id)?.product_name_snapshot || 'Sản phẩm'} · Số lượng {item.quantity} · Dự kiến {formatMoney(item.refund_amount)}
        {item.inspection && <p>Bán lại được: {item.inspection.sellable} · Hỏng: {item.inspection.damaged} · Từ chối: {item.inspection.rejected}
          {item.inspection.at ? ` · Kiểm tra lúc ${new Date(item.inspection.at).toLocaleString('vi-VN')}` : ' · Ghi nhận nhập kho lịch sử, chưa có thời gian kiểm định'}
          {item.inspection.note ? ` · ${item.inspection.note}` : ''}
          {item.eligible_refund_amount != null ? ` · Đủ điều kiện đề nghị hoàn ${formatMoney(item.eligible_refund_amount)}` : ''}</p>}
        {admin && canReceive && row.status === 'received' && !item.inspection && <InspectionForm item={item} busy={busy}
          submit={payload => action(() => call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/items/${encodeURIComponent(item.id)}/inspection`, 'POST', payload))} />}
      </li>)}</ul>
      {!admin && row.status === 'requested' && <form onSubmit={e => { e.preventDefault(); void action(() => call(`/api/v1/returns/${encodeURIComponent(row.id)}/cancel`, 'POST', { reason:cancelReason })); }}>
        <label>Lý do hủy yêu cầu <input required value={cancelReason} maxLength={255} onChange={e => setCancelReason(e.target.value)} /></label>
        <button disabled={busy}>Hủy yêu cầu trả hàng</button>
      </form>}
      {row.tracking_number && <p>Vận chuyển hoàn: {row.tracking_carrier} · {row.tracking_number}</p>}
      {!admin && ['requested','approved'].includes(row.status) && <form onSubmit={e => { e.preventDefault(); void action(() => call(`/api/v1/returns/${encodeURIComponent(row.id)}/tracking`, 'PATCH', { carrier, tracking_number:tracking })); }}>
        <label>Đơn vị hoàn <input required value={carrier} onChange={e => setCarrier(e.target.value)} /></label>
        <label>Mã vận đơn hoàn <input required value={tracking} onChange={e => setTracking(e.target.value)} /></label>
        <button disabled={busy}>Lưu vận đơn hoàn</button>
      </form>}
      {admin && canDecide && row.status === 'requested' && <div>
        <label>Lý do duyệt hoặc từ chối <input value={decisionReason} maxLength={255} onChange={e => setDecisionReason(e.target.value)} /></label>
        {(['approved','rejected'] as const).map(decision => <button key={decision} disabled={busy || !decisionReason.trim()} onClick={() => void action(() => call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/decision`, 'POST', { decision, reason:decisionReason }))}>{decision === 'approved' ? 'Duyệt' : 'Từ chối'}</button>)}
      </div>}
      {admin && canReceive && row.status === 'approved' && <div>
        <button disabled={busy} onClick={() => void action(() => call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/receive`, 'POST', { restock:false }))}>Xác nhận đã nhận hàng, chờ kiểm định</button>
      </div>}
      {admin && canRefund && row.status === 'inspected' && <button disabled={busy} onClick={() => void action(() => call(`/api/v1/admin/returns/${encodeURIComponent(row.id)}/refund`, 'POST'))}>Tạo yêu cầu hoàn tiền</button>}
    </div>)}
    {!admin && order.order_status === 'delivered' && (pending || policy?.eligible !== false) && <form onSubmit={e => { e.preventDefault(); void action(create); }}>
      {pending ? <p>Yêu cầu trước chưa rõ kết quả; gửi lại sẽ dùng cùng mã yêu cầu.</p> : <>
        <label>Sản phẩm <select value={itemId} onChange={e => setItemId(e.target.value)}>{order.items.map(item => <option key={item.id} value={item.id}>{item.product_name_snapshot} · {item.size_snapshot} · {item.color_snapshot}</option>)}</select></label>
        <label>Số lượng <input type="number" min={1} max={order.items.find(item => item.id === itemId)?.quantity || 1} value={quantity} onChange={e => setQuantity(Number(e.target.value))} required /></label>
        <label>Lý do <input required maxLength={255} value={reason} onChange={e => setReason(e.target.value)} /></label>
      </>}
      <button type="submit" disabled={busy}>{pending ? 'Thử lại yêu cầu' : 'Gửi yêu cầu trả hàng'}</button>
    </form>}
  </section>;
}

function InspectionForm({ item, busy, submit }: { item: ReturnItem; busy: boolean;
  submit: (body: { sellable: number; damaged: number; rejected: number; note: string }) => Promise<void> }) {
  const [counts, setCounts] = useState({ sellable:0, damaged:0, rejected:0 });
  const [note, setNote] = useState('');
  const total = counts.sellable + counts.damaged + counts.rejected;
  return <form aria-label="Kiểm định sản phẩm trả" onSubmit={e => { e.preventDefault(); void submit({ ...counts, note }); }}>
    <p>Phân loại đủ {item.quantity} sản phẩm. Chỉ hàng bán lại được mới nhập tồn bán.</p>
    {([['sellable','Số lượng bán lại được'],['damaged','Số lượng hàng hỏng'],['rejected','Số lượng từ chối']] as const).map(([key,label]) =>
      <label key={key}>{label} <input type="number" required min={0} max={item.quantity} step={1} value={counts[key]}
        onChange={e => setCounts(current => ({ ...current, [key]:Number(e.target.value) }))} /></label>)}
    <label>Ghi chú kiểm định <input required value={note} maxLength={255} onChange={e => setNote(e.target.value)} /></label>
    <button disabled={busy || total !== item.quantity || !note.trim()}>Lưu kiểm định</button>
  </form>;
}
