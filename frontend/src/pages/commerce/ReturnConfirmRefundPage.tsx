import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { API_BASE_URL } from '../../api/config';

export const ReturnConfirmRefundPage: React.FC = () => {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Đang xác nhận đã nhận tiền hoàn…');
  const [orderNumber, setOrderNumber] = useState('');

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setStatus('error');
      setMessage('Đường dẫn xác nhận không hợp lệ hoặc thiếu mã token.');
      return;
    }
    fetch(`${API_BASE_URL}/api/v1/returns/confirm-refund?token=${encodeURIComponent(token)}`, {
      method: 'POST',
    })
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok || payload.error) {
          throw new Error(payload.error?.message || 'Không thể xác nhận hoàn tiền.');
        }
        setOrderNumber(payload.data?.order_number || '');
        setStatus('success');
        setMessage('Cảm ơn bạn! Hệ thống đã xác nhận bạn đã nhận đủ tiền hoàn và chuyển đơn hàng sang trạng thái Hoàn hàng.');
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Không thể xác nhận hoàn tiền.');
      });
  }, []);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f8fafc',
        padding: '1.5rem',
      }}
    >
      <div
        style={{
          maxWidth: 480,
          width: '100%',
          background: '#ffffff',
          borderRadius: 16,
          border: '1px solid #e2e8f0',
          boxShadow: '0 10px 30px rgba(15,23,42,0.06)',
          padding: '2rem',
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
          {status === 'loading' ? (
            <Loader2 size={44} color="#2563eb" className="vfit-svg-visible" />
          ) : status === 'success' ? (
            <CheckCircle2 size={48} color="#059669" className="vfit-svg-visible" />
          ) : (
            <AlertCircle size={48} color="#dc2626" className="vfit-svg-visible" />
          )}
        </div>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem', color: '#0f172a' }}>
          {status === 'loading'
            ? 'Đang xác nhận hoàn tiền'
            : status === 'success'
              ? 'Xác nhận nhận tiền hoàn thành công!'
              : 'Không thể xác nhận'}
        </h2>
        {orderNumber ? (
          <div style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 700, marginBottom: '0.6rem' }}>
            Đơn hàng #{orderNumber} · Trạng thái: Hoàn hàng
          </div>
        ) : null}
        <p style={{ margin: '0 0 1.4rem', fontSize: '0.9rem', color: '#475569', lineHeight: 1.6 }}>{message}</p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem' }}>
          <a href="/profile?tab=orders" className="ds-btn ds-btn--primary ds-btn--sm">
            Xem đơn hàng của tôi
          </a>
          <a href="/" className="ds-btn ds-btn--secondary ds-btn--sm">
            Về trang chủ
          </a>
        </div>
      </div>
    </div>
  );
};
