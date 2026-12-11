import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, RefreshCw, Search } from 'lucide-react';
import { OrderDetail, OrderStatus, ordersApi } from '../../api/ordersApi';
import { formatMoney } from '../../api/money';
import { PaymentEvent, paymentsApi, Refund } from '../../api/paymentsApi';

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  packing: 'Đang đóng gói',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  pending: 'Đang xử lý',
  paid: 'Đã thanh toán',
  succeeded: 'Đã xác nhận',
  failed: 'Không thành công',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
  requires_reconciliation: 'Cần đối soát',
  late_success_exception: 'Ngoại lệ thanh toán',
};

const NEXT_ORDER_STATUS: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  pending: { next: 'confirmed', label: 'Xác nhận đơn' },
  confirmed: { next: 'packing', label: 'Đóng gói' },
  packing: { next: 'shipping', label: 'Bàn giao vận chuyển' },
  shipping: { next: 'delivered', label: 'Đánh dấu đã giao' },
};

function orderStatusClass(status: string): string {
  if (status === 'delivered') return 'ok';
  if (status === 'cancelled') return 'danger';
  if (status === 'shipping' || status === 'packing' || status === 'confirmed') return 'admin';
  return 'warn';
}

function paymentStatusClass(status: string): string {
  if (status === 'paid' || status === 'succeeded') return 'ok';
  if (status === 'failed' || status === 'cancelled' || status === 'expired') return 'danger';
  return 'neutral';
}

export function AdminPayments() {
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [selected, setSelected] = useState<OrderDetail | null>(null);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await ordersApi.adminList({
      page,
      page_size: 10,
      ...(search.trim() ? { order_number: search.trim() } : {}),
      ...(statusFilter ? { order_status: statusFilter } : {}),
    });
    setOrders(result.items);
    setTotal(result.total);
  }, [page, search, statusFilter]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    ordersApi
      .adminList({
        page,
        page_size: 10,
        ...(search.trim() ? { order_number: search.trim() } : {}),
        ...(statusFilter ? { order_status: statusFilter } : {}),
      })
      .then((result) => {
        if (active) {
          setOrders(result.items);
          setTotal(result.total);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Không thể tải đơn hàng');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, search, statusFilter]);

  const detail = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const order = await ordersApi.adminGet(id);
      setSelected(order);
      setReason('');
      if (order.payment_id) {
        const [history, requests] = await Promise.all([
          paymentsApi.events(order.payment_id),
          paymentsApi.refunds(order.payment_id),
        ]);
        setEvents(history);
        setRefunds(requests);
      } else {
        setEvents([]);
        setRefunds([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải chi tiết');
    } finally {
      setBusy(false);
    }
  };

  const confirmCod = async () => {
    if (!selected?.payment_id || !reason.trim() || busy) return;
    if (!window.confirm(`Xác nhận đã thu ${formatMoney(selected.total_amount)} cho đơn ${selected.order_number}?`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await ordersApi.adminConfirmCod(selected.payment_id, reason.trim());
      setSelected(result);
      setEvents(await paymentsApi.events(selected.payment_id));
      await load();
      setReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể xác nhận thu tiền');
    } finally {
      setBusy(false);
    }
  };

  const advanceOrderStatus = async (nextStatus: OrderStatus) => {
    if (!selected || busy || typeof ordersApi.adminUpdateStatus !== 'function') return;
    setBusy(true);
    setError('');
    try {
      const updated = await ordersApi.adminUpdateStatus(selected.id, nextStatus);
      setSelected(updated);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể cập nhật trạng thái đơn hàng');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 10));
  const nextTransition = selected ? NEXT_ORDER_STATUS[selected.order_status] : undefined;

  return (
    <div className="adm-payments-layout">
      <div className="adm-panel">
        <div className="adm-panel-header">
          <div>
            <h2 className="adm-panel-title">Đơn hàng và thanh toán</h2>
            <p className="adm-panel-sub">Quản lý vòng đời đơn hàng, đối soát và xác nhận thu tiền COD.</p>
          </div>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={busy || loading}
            onClick={() => void load()}
          >
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>

        <div className="adm-toolbar" style={{ padding: '0 1.25rem 1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}>
          <div className="ds-field" style={{ flex: '1 1 220px', maxWidth: '300px' }}>
            <label htmlFor="adm-order-search" className="ds-label">
              Mã đơn hàng
            </label>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)', pointerEvents: 'none' }}
              />
              <input
                id="adm-order-search"
                className="ds-input"
                style={{ paddingLeft: '2.125rem' }}
                placeholder="Nhập mã đơn hàng…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="ds-field" style={{ minWidth: '170px' }}>
            <label htmlFor="adm-order-status-filter" className="ds-label">
              Trạng thái đơn
            </label>
            <select
              id="adm-order-status-filter"
              className="ds-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as OrderStatus | '');
                setPage(1);
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {Object.entries(ORDER_STATUS_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? (
          <div style={{ padding: '0 1.25rem 1rem' }}>
            <p role="alert" className="ds-alert ds-alert--error" style={{ margin: 0 }}>
              {error}
            </p>
          </div>
        ) : null}

        {loading ? (
          <p role="status" style={{ padding: '1rem 1.25rem', color: 'var(--color-text-secondary)', margin: 0 }}>
            Đang tải đơn hàng…
          </p>
        ) : !error && !orders.length ? (
          <div className="adm-empty-box" style={{ margin: '0 1.25rem 1.25rem' }}>
            Không có đơn hàng phù hợp.
          </div>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Mã đơn hàng</th>
                  <th>Trạng thái đơn</th>
                  <th>Phương thức</th>
                  <th>Thanh toán</th>
                  <th>Tổng tiền</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong className="tabular-nums">{o.order_number}</strong>
                    </td>
                    <td>
                      <span className={`adm-tag ${orderStatusClass(o.order_status)}`}>
                        {ORDER_STATUS_LABELS[o.order_status] || o.order_status}
                      </span>
                    </td>
                    <td>
                      {o.payment_method === 'cod'
                        ? 'COD'
                        : o.payment_method || 'Chưa xác định'}
                    </td>
                    <td>
                      <span className={`adm-tag ${paymentStatusClass(o.payment_status)}`}>
                        {PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status}
                      </span>
                    </td>
                    <td className="tabular-nums" style={{ fontWeight: 700 }}>
                      {formatMoney(o.total_amount)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ds-btn ds-btn--secondary ds-btn--sm"
                        disabled={busy}
                        onClick={() => void detail(o.id)}
                      >
                        <Eye size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span>Chi tiết</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="adm-pagination" style={{ padding: '1rem 1.25rem' }}>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Trang trước
          </button>
          <span className="tabular-nums" style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
            Trang {page} / {totalPages}
          </span>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={page * 10 >= total}
            onClick={() => setPage(page + 1)}
          >
            Trang sau
          </button>
        </div>
      </div>

      {selected ? (
        <div className="adm-panel" style={{ padding: '1.375rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1rem', borderBottom: '1px solid var(--color-border)' }}>
            <div>
              <h2 className="adm-panel-title" style={{ margin: 0 }}>
                {selected.order_number}
              </h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                Phương thức: {selected.payment_method === 'cod' ? 'Thanh toán khi nhận hàng' : selected.payment_method || 'Chưa xác định'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <span className={`adm-tag ${orderStatusClass(selected.order_status)}`}>
                {ORDER_STATUS_LABELS[selected.order_status] || selected.order_status}
              </span>
              <span className={`adm-tag ${paymentStatusClass(selected.payment_status)}`}>
                {PAYMENT_STATUS_LABELS[selected.payment_status] || selected.payment_status}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', margin: '1rem 0' }}>
            <strong className="tabular-nums" style={{ fontSize: '1.125rem' }}>
              Số tiền: {formatMoney(selected.total_amount)}
            </strong>

            {nextTransition && typeof ordersApi.adminUpdateStatus === 'function' ? (
              <button
                type="button"
                className="ds-btn ds-btn--accent ds-btn--sm"
                disabled={busy}
                onClick={() => void advanceOrderStatus(nextTransition.next)}
              >
                {nextTransition.label}
              </button>
            ) : null}
          </div>

          {selected.shipping_address_snapshot ? (
            <div style={{ padding: '0.875rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', marginBottom: '1rem', fontSize: '0.875rem' }}>
              <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Người nhận & Địa chỉ</strong>
              <span>
                {selected.shipping_address_snapshot.recipient_name} · {selected.shipping_address_snapshot.phone}
                <br />
                {selected.shipping_address_snapshot.address_detail}, {selected.shipping_address_snapshot.ward},{' '}
                {selected.shipping_address_snapshot.district}, {selected.shipping_address_snapshot.province}
              </span>
            </div>
          ) : null}

          {selected.items && selected.items.length > 0 ? (
            <div style={{ marginBottom: '1rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>Sản phẩm ({selected.items.length})</h3>
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                {selected.items.map((item) => (
                  <li key={item.id}>
                    <strong>{item.product_name_snapshot}</strong> ({item.size_snapshot} · {item.color_snapshot}) × {item.quantity} — {formatMoney(item.subtotal)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {selected.payment_method === 'cod' &&
          selected.payment_status === 'unpaid' &&
          selected.order_status === 'delivered' &&
          selected.payment_id ? (
            <div style={{ padding: '1rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-success-bg)', border: '1px solid var(--color-success-border)', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
              <div className="ds-field">
                <label htmlFor="adm-cod-reason" className="ds-label">
                  Lý do xác nhận
                </label>
                <input
                  id="adm-cod-reason"
                  className="ds-input"
                  value={reason}
                  maxLength={180}
                  placeholder="Ví dụ: Đối soát bưu tá đã thu đủ tiền mặt…"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <div>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={busy || !reason.trim()}
                  onClick={() => void confirmCod()}
                >
                  <CheckCircle2 size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{busy ? 'Đang xử lý…' : 'Xác nhận đã thu COD'}</span>
                </button>
              </div>
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
            <div>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>Lịch sử thanh toán</h3>
              {events.length ? (
                <ul className="cm-timeline">
                  {events.map((e) => (
                    <li key={e.id}>
                      {PAYMENT_STATUS_LABELS[e.old_status] || e.old_status} →{' '}
                      {PAYMENT_STATUS_LABELS[e.new_status] || e.new_status} ·{' '}
                      {new Date(e.created_at).toLocaleString('vi-VN')}
                      {e.reason ? ` · ${e.reason}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Chưa có sự kiện.</p>
              )}
            </div>

            <div>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>Yêu cầu hoàn tiền</h3>
              {refunds.length ? (
                <ul className="cm-timeline">
                  {refunds.map((r) => (
                    <li key={r.id}>
                      {formatMoney(r.amount)} · {r.status} · {r.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                  Chưa có yêu cầu hoàn tiền.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
