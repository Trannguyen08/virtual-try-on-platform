import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Sparkles, Tag, X } from 'lucide-react';
import { formatMoney } from '../../api/money';
import { VoucherItem, vouchersApi } from '../../api/storeApi';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../context/ToastContext';

const DISMISS_KEY = 'vfit-announcement-bar-dismissed';

export const VoucherAnnouncementBar: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useToast();
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === '1');
  const [copiedCode, setCopiedCode] = useState('');

  useEffect(() => {
    if (dismissed) return;
    let active = true;
    vouchersApi
      .listActive()
      .then((data) => {
        if (active) setVouchers(data);
      })
      .catch(() => {
        if (active) setVouchers([]);
      });
    return () => {
      active = false;
    };
  }, [dismissed, isAuthenticated, user?.id]);

  // Prioritize new-user-only voucher (backend already hides these from returning buyers),
  // otherwise pick the best order-wide voucher.
  const featured = useMemo(() => {
    const newUserVoucher = vouchers.find((v) => v.new_user_only);
    if (newUserVoucher) return newUserVoucher;
    return vouchers.find((v) => v.scope === 'order' || !v.applicable_product_ids?.length) ?? null;
  }, [vouchers]);

  if (dismissed || !featured) return null;

  const discountLabel =
    featured.kind === 'percent' ? `giảm ${featured.value}%` : `giảm ${formatMoney(featured.value)}`;
  const minNum = Number(featured.minimum_subtotal || 0);
  const minText = minNum > 0 ? ` cho đơn từ ${formatMoney(featured.minimum_subtotal)}` : '';

  const handleCopy = () => {
    navigator.clipboard?.writeText(featured.code).catch(() => {});
    setCopiedCode(featured.code);
    showToast(`Đã sao chép mã ${featured.code}. Bạn có thể dán hoặc chọn nhanh tại bước Thanh toán.`, 'success');
    window.setTimeout(() => setCopiedCode(''), 2200);
  };

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <div
      data-testid="voucher-announcement-bar"
      style={{
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        fontSize: '0.78rem',
        lineHeight: 1.4,
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div
        style={{
          maxWidth: 1280,
          margin: '0 auto',
          padding: '0.45rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.6rem',
          position: 'relative',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.12rem 0.45rem',
            borderRadius: 999,
            backgroundColor: featured.new_user_only ? 'rgba(250, 204, 21, 0.16)' : 'rgba(59, 130, 246, 0.2)',
            color: featured.new_user_only ? '#fde047' : '#93c5fd',
            fontWeight: 600,
            fontSize: '0.7rem',
            letterSpacing: '0.03em',
            textTransform: 'uppercase',
          }}
        >
          {featured.new_user_only ? (
            <Sparkles size={11} className="vfit-svg-visible" />
          ) : (
            <Tag size={11} className="vfit-svg-visible" />
          )}
          <span>{featured.new_user_only ? 'Ưu đãi khách mới' : 'Ưu đãi hôm nay'}</span>
        </span>

        <span style={{ color: '#e2e8f0' }}>
          Nhập mã <strong style={{ color: '#ffffff', letterSpacing: '0.04em' }}>{featured.code}</strong> {discountLabel}
          {minText}
        </span>

        <button
          type="button"
          onClick={handleCopy}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.28rem',
            padding: '0.16rem 0.55rem',
            borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.22)',
            background: copiedCode === featured.code ? 'rgba(34,197,94,0.22)' : 'rgba(255,255,255,0.08)',
            color: '#ffffff',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {copiedCode === featured.code ? (
            <>
              <Check size={11} className="vfit-svg-visible" />
              <span>Đã chép</span>
            </>
          ) : (
            <>
              <Copy size={11} className="vfit-svg-visible" />
              <span>Sao chép</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Ẩn thanh ưu đãi"
          style={{
            position: 'absolute',
            right: '0.75rem',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            padding: '0.2rem',
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          <X size={14} className="vfit-svg-visible" />
        </button>
      </div>
    </div>
  );
};
