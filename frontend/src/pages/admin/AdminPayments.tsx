import React, { useCallback, useEffect, useState } from 'react';
import { OrderDetail, ordersApi } from '../../api/ordersApi';
import { formatMoney } from '../../api/money';
import { PaymentEvent, paymentsApi, Refund } from '../../api/paymentsApi';
import '../../styles/commerce.css';

export function AdminPayments() {
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [selected, setSelected] = useState<OrderDetail | null>(null);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const result = await ordersApi.adminList({ page, page_size: 10, ...(search.trim() ? { order_number: search.trim() } : {}) });
    setOrders(result.items); setTotal(result.total);
  }, [page, search]);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    ordersApi.adminList({ page, page_size: 10, ...(search.trim() ? { order_number: search.trim() } : {}) })
      .then(result => { if (active) { setOrders(result.items); setTotal(result.total); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Không thể tải đơn hàng'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, search]);
  const detail = async (id: string) => {
    setBusy(true); setError('');
    try {
      const order = await ordersApi.adminGet(id); setSelected(order); setReason('');
      if (order.payment_id) { const [history, requests] = await Promise.all([paymentsApi.events(order.payment_id), paymentsApi.refunds(order.payment_id)]); setEvents(history); setRefunds(requests); }
      else { setEvents([]); setRefunds([]); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể tải chi tiết'); } finally { setBusy(false); }
  };
  const confirmCod = async () => {
    if (!selected?.payment_id || !reason.trim() || busy) return;
    if (!window.confirm(`Xác nhận đã thu ${formatMoney(selected.total_amount)} cho đơn ${selected.order_number}?`)) return;
    setBusy(true); setError('');
    try { const result = await ordersApi.adminConfirmCod(selected.payment_id, reason.trim()); setSelected(result); setEvents(await paymentsApi.events(selected.payment_id)); await load(); setReason(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Không thể xác nhận thu tiền'); } finally { setBusy(false); }
  };
  return <div className="commerce-admin"><div className="commerce-card"><h2>Đơn hàng và thanh toán</h2><label>Mã đơn hàng <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>{error && <p role="alert" className="commerce-alert">{error}</p>}
    {loading && <p role="status">Đang tải đơn hàng…</p>}{!loading && !error && !orders.length && <p>Không có đơn hàng phù hợp.</p>}{orders.map(o => <article key={o.id} className="commerce-address"><strong>{o.order_number}</strong> · {o.order_status} · {o.payment_method || 'Chưa xác định'} · {o.payment_status} · {formatMoney(o.total_amount)} <button disabled={busy} onClick={() => void detail(o.id)}>Chi tiết</button></article>)}
    <div className="commerce-actions"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button><span>Trang {page}</span><button disabled={page * 10 >= total} onClick={() => setPage(page + 1)}>Trang sau</button></div></div>
    {selected && <div className="commerce-card"><h2>{selected.order_number}</h2><p>Trạng thái đơn: {selected.order_status} · Thanh toán: {selected.payment_status}</p><p>Phương thức: {selected.payment_method === 'cod' ? 'Thanh toán khi nhận hàng' : selected.payment_method || 'Chưa xác định'}</p><strong>Số tiền: {formatMoney(selected.total_amount)}</strong>
      {selected.payment_method === 'cod' && selected.payment_status === 'unpaid' && selected.order_status === 'delivered' && selected.payment_id && <div><label>Lý do xác nhận <input value={reason} maxLength={180} onChange={e => setReason(e.target.value)} /></label><button disabled={busy || !reason.trim()} onClick={() => void confirmCod()}>{busy ? 'Đang xử lý…' : 'Xác nhận đã thu COD'}</button></div>}
      <h3>Lịch sử thanh toán</h3>{events.length ? events.map(e => <p key={e.id}>{e.old_status} → {e.new_status} · {new Date(e.created_at).toLocaleString('vi-VN')} · {e.reason}</p>) : <p>Chưa có sự kiện.</p>}
      <h3>Yêu cầu hoàn tiền</h3>{refunds.length ? refunds.map(r => <p key={r.id}>{formatMoney(r.amount)} · {r.status} · {r.reason}</p>) : <p>Chưa có yêu cầu hoàn tiền.</p>}
    </div>}
  </div>;
}
