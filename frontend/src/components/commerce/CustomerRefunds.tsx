import React, { useCallback, useEffect, useState } from 'react';
import { CustomerRefund, paymentsApi } from '../../api/paymentsApi';
import { formatMoney } from '../../api/money';

const STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  pending_external: {
    label: 'Yêu cầu hoàn tiền đang chờ xử lý',
    badgeClass: 'ds-badge ds-badge--warning',
  },
  approved: {
    label: 'Đã duyệt yêu cầu, chưa hoàn tiền',
    badgeClass: 'ds-badge ds-badge--info',
  },
  rejected: {
    label: 'Yêu cầu hoàn tiền bị từ chối',
    badgeClass: 'ds-badge ds-badge--error',
  },
  processing: {
    label: 'Đang xử lý, chưa xác nhận đã hoàn tiền',
    badgeClass: 'ds-badge ds-badge--info',
  },
  failed: {
    label: 'Ghi nhận xử lý thất bại',
    badgeClass: 'ds-badge ds-badge--error',
  },
  requires_reconciliation: {
    label: 'Cần đối soát, chưa xác nhận đã hoàn tiền',
    badgeClass: 'ds-badge ds-badge--warning',
  },
};

export function CustomerRefunds({ orderId }: { orderId: string }) {
  const [rows, setRows] = useState<CustomerRefund[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    async (active: () => boolean) => {
      setLoading(true);
      setError('');
      try {
        const data = await paymentsApi.customerRefunds(orderId);
        if (active()) setRows(data);
      } catch {
        if (active()) setError('Không thể tải thông tin hoàn tiền. Vui lòng thử lại.');
      } finally {
        if (active()) setLoading(false);
      }
    },
    [orderId],
  );

  useEffect(() => {
    let live = true;
    void load(() => live);
    return () => {
      live = false;
    };
  }, [load, attempt]);

  return (
    <section className="cm-panel" aria-label="Thông tin hoàn tiền" style={{ marginTop: '0.875rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.5rem' }}>
        <h3 style={{ margin: 0, fontSize: '0.9375rem' }}>Thông tin hoàn tiền</h3>
      </div>

      {loading && (
        <p role="status" style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
          Đang tải thông tin hoàn tiền…
        </p>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="ds-alert ds-alert--error"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}
        >
          <span>{error}</span>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Chưa có yêu cầu hoàn tiền.
        </p>
      )}

      {!loading && !error && rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {rows.map((row) => {
            const meta = STATUS_META[row.status] || {
              label: `Trạng thái: ${row.status}`,
              badgeClass: 'ds-badge ds-badge--neutral',
            };
            return (
              <div
                key={row.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  padding: '0.625rem 0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong className="tabular-nums" style={{ fontSize: '0.9375rem' }}>
                    {formatMoney(row.amount)}
                  </strong>
                  <span className={meta.badgeClass}>{meta.label}</span>
                </div>
                {row.created_at ? (
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                    {new Date(row.created_at).toLocaleString('vi-VN')}
                  </span>
                ) : null}
              </div>
            );
          })}
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
            Lưu ý: Trạng thái chờ xử lý, đang xử lý hoặc cần đối soát không đồng nghĩa tiền đã về tài khoản ngân hàng.
          </p>
        </div>
      )}
    </section>
  );
}
