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

  return (
    <section
      className="cm-panel"
      aria-label="Theo dõi vận chuyển"
      style={{ padding: '1rem 1.15rem', borderRadius: '12px' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem' }}>
        <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: '#0f172a' }}>
          Theo dõi vận chuyển
        </h3>
        {shipment ? (
          <span className="adm-tag admin">{labels[shipment.status]}</span>
        ) : null}
      </div>

      {loading && <p style={{ margin: 0, fontSize: '0.84rem', color: '#64748b' }}>Đang tải vận đơn…</p>}
      {error && (
        <p role="alert" className="ds-alert ds-alert--error" style={{ marginBottom: '0.75rem' }}>
          {error}
        </p>
      )}
      {!loading && !shipment && (
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.83rem', color: '#64748b' }}>
          Chưa có vận đơn. Nhập thông tin đơn vị giao hàng bên dưới để tạo vận đơn.
        </p>
      )}

      {shipment && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              flexWrap: 'wrap',
              padding: '0.65rem 0.85rem',
              borderRadius: '9px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: '0.84rem',
            }}
          >
            <span>
              <strong>Đơn vị:</strong> {shipment.carrier}
            </span>
            <span style={{ color: '#cbd5e1' }}>•</span>
            <span>
              <strong>Mã vận đơn:</strong> <code style={{ fontWeight: 600 }}>{shipment.tracking_number}</code>
            </span>
          </div>

          {shipment.events.length > 0 && (
            <ul className="cm-timeline" style={{ margin: '0.25rem 0 0' }}>
              {shipment.events.map((event, index) => (
                <li key={`${event.created_at}-${index}`} style={{ fontSize: '0.82rem' }}>
                  <strong>{labels[event.status]}</strong> · {new Date(event.created_at).toLocaleString('vi-VN')}
                  {event.note ? ` — ${event.note}` : ''}
                </li>
              ))}
            </ul>
          )}

          {!hideTransitionControls && admin && canWrite && orderStatus !== 'cancelled' && (next[shipment.status]?.length ?? 0) > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.5rem' }}>
              {shipment.status === 'created' && orderStatus !== 'shipping' && (
                <p style={{ fontSize: '0.8rem', color: '#92400e', margin: 0 }}>
                  Cần bấm <strong>Bàn giao vận chuyển</strong> ở phần đơn hàng phía trên trước khi chuyển sang <strong>Đang vận chuyển</strong>.
                </p>
              )}
              <div className="ds-field">
                <label className="ds-label">Ghi chú hiển thị cho khách</label>
                <input className="ds-input" value={note} maxLength={255} onChange={e => setNote(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {next[shipment.status]?.map(status => {
                  const blockedBeforeDispatch = status === 'in_transit' && shipment.status === 'created' && orderStatus !== 'shipping';
                  const blockedVoidAfterDispatch = status === 'voided' && orderStatus === 'shipping';
                  return (
                    <button
                      key={status}
                      type="button"
                      className="ds-btn ds-btn--secondary ds-btn--sm"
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
                })}
              </div>
            </div>
          )}

          {admin && canReconcile && shipment.status === 'delivered' && orderStatus === 'delivered' && paymentMethod === 'cod' && paymentStatus === 'paid' && (
            <form
              onSubmit={e => { e.preventDefault(); void reconcile(); }}
              style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-end', flexWrap: 'wrap', marginTop: '0.5rem' }}
            >
              <div className="ds-field" style={{ flex: '1 1 200px' }}>
                <label className="ds-label">Mã đối soát carrier</label>
                <input className="ds-input" required maxLength={120} value={reference} onChange={e => setReference(e.target.value)} />
              </div>
              <button className="ds-btn ds-btn--primary ds-btn--sm" disabled={busy} type="submit">
                Ghi nhận đối soát thủ công
              </button>
              {reconciled && <span className="adm-tag ok">Đã ghi nhận đối soát thủ công.</span>}
            </form>
          )}
        </div>
      )}

      {admin && canWrite && !loading && !shipment && ['confirmed', 'packing', 'shipping'].includes(orderStatus) && (
        <form
          onSubmit={e => {
            e.preventDefault();
            void submit(endpoint, { carrier, tracking_number: tracking, shipping_fee: '0' });
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}
        >
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Chọn nhanh:</span>
            {['Giao Hàng Nhanh (GHN)', 'GHTK', 'Viettel Post', 'J&T Express', 'SPX Express'].map((preset) => (
              <button
                key={preset}
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                style={{ padding: '0.2rem 0.55rem', fontSize: '0.73rem' }}
                onClick={() => {
                  setCarrier(preset);
                  if (!tracking.trim()) {
                    const prefix = preset.includes('GHN') ? 'GHN' : preset.includes('GHTK') ? 'GHTK' : preset.includes('Viettel') ? 'VTP' : preset.includes('J&T') ? 'JT' : 'SPX';
                    setTracking(`${prefix}${Date.now().toString().slice(-8)}`);
                  }
                }}
              >
                {preset}
              </button>
            ))}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr)) auto',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div className="ds-field">
              <label htmlFor="ship-carrier" className="ds-label">Đơn vị vận chuyển</label>
              <input
                id="ship-carrier"
                className="ds-input"
                required
                maxLength={120}
                placeholder="VD: Giao Hàng Nhanh (GHN)"
                value={carrier}
                onChange={e => setCarrier(e.target.value)}
              />
            </div>
            <div className="ds-field">
              <label htmlFor="ship-tracking" className="ds-label">Mã vận đơn</label>
              <input
                id="ship-tracking"
                className="ds-input"
                required
                maxLength={120}
                placeholder="VD: GHN12345678"
                value={tracking}
                onChange={e => setTracking(e.target.value)}
              />
            </div>
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={busy}
              style={{ height: '38px', whiteSpace: 'nowrap' }}
            >
              {busy ? 'Đang tạo…' : 'Tạo vận đơn'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
