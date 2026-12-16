import React, { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../api/config';
import { privateFetch } from '../../api/privateClient';

export type ShipmentStatus = 'created' | 'in_transit' | 'delivery_failed' | 'delivered' | 'returning' | 'returned' | 'voided';
export type ShipmentData = {
  id: string;
  carrier: string;
  tracking_number: string;
  shipping_fee: string;
  status: ShipmentStatus;
  events: { status: ShipmentStatus; note: string | null; created_at: string }[];
};
const labels: Record<ShipmentStatus, string> = { created: 'Đã tạo vận đơn', in_transit: 'Đang vận chuyển',
  delivery_failed: 'Giao không thành công', delivered: 'Đã giao', returning: 'Đang hoàn hàng', returned: 'Đã hoàn hàng', voided: 'Đã hủy vận đơn' };
const next: Partial<Record<ShipmentStatus, ShipmentStatus[]>> = { created: ['in_transit', 'voided'],
  in_transit: ['delivery_failed', 'delivered', 'returning'], delivery_failed: ['in_transit', 'returning'],
  delivered: ['returning'], returning: ['returned'] };

export function ShipmentPanel({ orderId, admin = false, canWrite = false, canReconcile = false, orderStatus, paymentStatus, paymentMethod, totalAmount, onShipmentChange, hideTransitionControls = false }: {
  orderId: string; admin?: boolean; canWrite?: boolean; canReconcile?: boolean; orderStatus: string;
  paymentStatus?: string; paymentMethod?: string | null; totalAmount?: string;
  onShipmentChange?: (shipment: ShipmentData | null) => void;
  hideTransitionControls?: boolean;
}) {
  const [shipment, setShipment] = useState<ShipmentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const [reconciled, setReconciled] = useState(false);
  const endpoint = `/api/v1/${admin ? 'admin/' : ''}orders/${encodeURIComponent(orderId)}/shipment`;
  const onShipmentChangeRef = useRef(onShipmentChange);
  onShipmentChangeRef.current = onShipmentChange;

  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setShipment(null); setReconciled(false);
    onShipmentChangeRef.current?.(null);
    privateFetch(`${API_BASE_URL}${endpoint}`).then(async response => {
      const body = await response.json();
      if (!response.ok || body.error) throw new Error(body.error?.message || 'Không tải được vận đơn.');
      if (active) {
        setShipment(body.data);
        onShipmentChangeRef.current?.(body.data);
      }
    }).catch(err => { if (active) setError(err instanceof Error ? err.message : 'Không tải được vận đơn.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [endpoint]);

  async function submit(path: string, body: object) {
    setBusy(true); setError('');
    try {
      const response = await privateFetch(`${API_BASE_URL}${path}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error?.message || 'Không cập nhật được vận đơn.');
      setShipment(result.data);
      onShipmentChangeRef.current?.(result.data);
      setNote('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Không cập nhật được vận đơn.'); }
    finally { setBusy(false); }
  }

  async function reconcile() {
    if (!shipment || !totalAmount) return;
    setBusy(true); setError('');
    try {
      const response = await privateFetch(`${API_BASE_URL}/api/v1/admin/shipments/${encodeURIComponent(shipment.id)}/cod-reconciliation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference, amount: totalAmount }),
      });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(result.error?.message || 'Không ghi được đối soát.');
      setReconciled(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Không ghi được đối soát.'); }
    finally { setBusy(false); }
  }

  return <section className="cm-panel" aria-label="Theo dõi vận chuyển">
    <h3>Theo dõi vận chuyển</h3>
    {loading && <p>Đang tải vận đơn…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !shipment && <p>Chưa có vận đơn.</p>}
    {shipment && <>
      <p>{shipment.carrier} · Mã vận đơn: {shipment.tracking_number}</p>
      <p style={{ fontWeight: 500 }}>Trạng thái vận chuyển: {labels[shipment.status]}</p>
      <ol>{shipment.events.map((event, index) => <li key={`${event.created_at}-${index}`}>
        {new Date(event.created_at).toLocaleString('vi-VN')} — {labels[event.status]}{event.note ? `: ${event.note}` : ''}
      </li>)}</ol>
      {!hideTransitionControls && admin && canWrite && orderStatus !== 'cancelled' && (next[shipment.status]?.length ?? 0) > 0 && <>
        {shipment.status === 'created' && orderStatus !== 'shipping' && (
          <p style={{ fontSize: '0.8rem', color: '#92400e', margin: '0.4rem 0' }}>
            Cần bấm <strong>Bàn giao vận chuyển</strong> ở phần đơn hàng phía trên trước khi chuyển sang <strong>Đang vận chuyển</strong>.
          </p>
        )}
        <label>Ghi chú hiển thị cho khách <input value={note} maxLength={255} onChange={e => setNote(e.target.value)} /></label>
        <div>{next[shipment.status]?.map(status => {
          const blockedBeforeDispatch = status === 'in_transit' && shipment.status === 'created' && orderStatus !== 'shipping';
          const blockedVoidAfterDispatch = status === 'voided' && orderStatus === 'shipping';
          return (
            <button
              key={status}
              type="button"
              disabled={busy || blockedBeforeDispatch || blockedVoidAfterDispatch}
              title={
                blockedBeforeDispatch
                  ? 'Hãy bấm "Bàn giao vận chuyển" ở trên trước'
                  : blockedVoidAfterDispatch
                    ? 'Đơn đã bàn giao vận chuyển, không thể hủy vận đơn'
                    : undefined
              }
              onClick={() => void submit(`/api/v1/admin/shipments/${encodeURIComponent(shipment.id)}/events`, { status, note: note || null })}
            >
              {labels[status]}
            </button>
          );
        })}</div>
      </>}
      {admin && canReconcile && shipment.status === 'delivered' && orderStatus === 'delivered' && paymentMethod === 'cod' && paymentStatus === 'paid' &&
        <form onSubmit={e => { e.preventDefault(); void reconcile(); }}>
          <label>Mã đối soát carrier <input required maxLength={120} value={reference} onChange={e => setReference(e.target.value)} /></label>
          <button disabled={busy} type="submit">Ghi nhận đối soát thủ công</button>
          {reconciled && <p>Đã ghi nhận đối soát thủ công.</p>}
        </form>}
    </>}
    {admin && canWrite && !loading && !shipment && ['confirmed', 'packing', 'shipping'].includes(orderStatus) &&
      <form onSubmit={e => { e.preventDefault(); void submit(endpoint, { carrier, tracking_number: tracking, shipping_fee: '0' }); }}>
        <label>Đơn vị vận chuyển <input required maxLength={120} value={carrier} onChange={e => setCarrier(e.target.value)} /></label>
        <label>Mã vận đơn <input required maxLength={120} value={tracking} onChange={e => setTracking(e.target.value)} /></label>
        <button type="submit" disabled={busy}>Tạo vận đơn</button>
      </form>}
  </section>;
}
