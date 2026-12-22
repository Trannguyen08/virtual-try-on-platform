import React from 'react';
import { Tag, Ticket } from 'lucide-react';
import { formatMoney } from '../../api/money';
import { AppliedVoucherEntry, OrderDetail } from '../../api/ordersApi';

export const OrderAppliedVouchers: React.FC<{ order: OrderDetail; compact?: boolean }> = ({ order, compact = false }) => {
  const snap = order.promotion_snapshot;
  if (!snap) return null;

  const entries: AppliedVoucherEntry[] =
    snap.applied_vouchers && snap.applied_vouchers.length > 0
      ? snap.applied_vouchers
      : snap.code
        ? [
            {
              voucher_id: snap.code,
              code: snap.code,
              kind: 'fixed',
              scope: 'order',
              discount_amount: snap.discount_amount,
            },
          ]
        : [];

  if (entries.length === 0) return null;

  if (compact) {
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
        {entries.map((v) => (
          <span
            key={`${v.voucher_id}-${v.code}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.15rem 0.45rem',
              borderRadius: 6,
              background: v.scope === 'product' ? '#eff6ff' : '#f1f5f9',
              border: `1px solid ${v.scope === 'product' ? '#bfdbfe' : '#cbd5e1'}`,
              color: v.scope === 'product' ? '#1d4ed8' : '#0f172a',
              fontSize: '0.72rem',
              fontWeight: 600,
            }}
          >
            {v.scope === 'product' ? (
              <Tag size={10} className="vfit-svg-visible" />
            ) : (
              <Ticket size={10} className="vfit-svg-visible" />
            )}
            <span>
              {v.code} (-{formatMoney(v.discount_amount)})
            </span>
          </span>
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="order-applied-vouchers"
      style={{
        padding: '0.75rem 0.9rem',
        borderRadius: 10,
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.45rem',
      }}
    >
      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
        <Ticket size={14} color="#2563eb" className="vfit-svg-visible" />
        <span>Voucher đã áp dụng ({entries.length})</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
        {entries.map((v) => (
          <div
            key={`${v.voucher_id}-${v.code}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              fontSize: '0.8rem',
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.14rem 0.45rem',
                  borderRadius: 6,
                  background: v.scope === 'product' ? '#eff6ff' : '#ffffff',
                  border: `1px solid ${v.scope === 'product' ? '#bfdbfe' : '#cbd5e1'}`,
                  color: v.scope === 'product' ? '#1d4ed8' : '#0f172a',
                  fontWeight: 700,
                  fontSize: '0.74rem',
                }}
              >
                {v.scope === 'product' ? (
                  <Tag size={10} className="vfit-svg-visible" />
                ) : (
                  <Ticket size={10} className="vfit-svg-visible" />
                )}
                <span>{v.code}</span>
              </span>
              <span style={{ color: '#64748b', fontSize: '0.74rem' }}>
                {v.scope === 'product' ? 'Giảm riêng sản phẩm' : 'Giảm toàn đơn'}
              </span>
            </div>
            <strong className="tabular-nums" style={{ color: '#15803d' }}>
              -{formatMoney(v.discount_amount)}
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
};
