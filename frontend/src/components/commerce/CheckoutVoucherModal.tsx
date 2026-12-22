import React, { useEffect, useMemo, useState } from 'react';
import { Check, Sparkles, Tag, Ticket, X } from 'lucide-react';
import { formatMoney } from '../../api/money';
import { VoucherItem } from '../../api/storeApi';

export interface CheckoutProductSummary {
  product_id: string;
  product_name: string;
  subtotalNum: number;
}

interface CheckoutVoucherModalProps {
  open: boolean;
  vouchers: VoucherItem[];
  productsInCheckout: CheckoutProductSummary[];
  orderSubtotal: number;
  selectedOrderVoucher: string;
  selectedProductVouchers: string[];
  onClose: () => void;
  onApply: (orderCode: string, productCodes: string[]) => void;
}

function estimateDiscount(v: VoucherItem, base: number): number {
  if (base <= 0) return 0;
  const val = Number(v.value || 0);
  const raw = v.kind === 'fixed' ? val : Math.floor((base * val) / 100);
  const maxCap = v.maximum_discount ? Number(v.maximum_discount) : base;
  return Math.max(0, Math.min(raw, base, maxCap));
}

export const CheckoutVoucherModal: React.FC<CheckoutVoucherModalProps> = ({
  open,
  vouchers,
  productsInCheckout,
  orderSubtotal,
  selectedOrderVoucher,
  selectedProductVouchers,
  onClose,
  onApply,
}) => {
  const [draftOrderCode, setDraftOrderCode] = useState(selectedOrderVoucher);
  const [draftProductCodes, setDraftProductCodes] = useState<string[]>(selectedProductVouchers);

  useEffect(() => {
    if (open) {
      setDraftOrderCode(selectedOrderVoucher);
      setDraftProductCodes(selectedProductVouchers);
    }
  }, [open, selectedOrderVoucher, selectedProductVouchers]);

  const productMap = useMemo(() => {
    const map = new Map<string, CheckoutProductSummary>();
    for (const p of productsInCheckout) {
      const existing = map.get(p.product_id);
      if (existing) {
        existing.subtotalNum += p.subtotalNum;
      } else {
        map.set(p.product_id, { ...p });
      }
    }
    return map;
  }, [productsInCheckout]);

  const productVouchers = useMemo(() => {
    return vouchers
      .filter((v) => v.applicable_product_ids && v.applicable_product_ids.length > 0)
      .map((v) => {
        const matchedProducts = v.applicable_product_ids
          .map((pid) => productMap.get(pid))
          .filter((p): p is CheckoutProductSummary => Boolean(p));
        const eligibleSubtotal = matchedProducts.reduce((sum, p) => sum + p.subtotalNum, 0);
        const minSub = Number(v.minimum_subtotal || 0);
        const eligible = matchedProducts.length > 0 && eligibleSubtotal >= minSub;
        const saving = eligible ? estimateDiscount(v, eligibleSubtotal) : 0;
        return { voucher: v, matchedProducts, eligibleSubtotal, minSub, eligible, saving };
      })
      .filter((entry) => entry.matchedProducts.length > 0)
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.saving - a.saving);
  }, [vouchers, productMap]);

  const draftProductDiscount = useMemo(() => {
    return productVouchers
      .filter((e) => draftProductCodes.includes(e.voucher.code))
      .reduce((sum, e) => sum + e.saving, 0);
  }, [productVouchers, draftProductCodes]);

  const remainingForOrder = Math.max(0, orderSubtotal - draftProductDiscount);

  const orderVouchers = useMemo(() => {
    const list = vouchers
      .filter((v) => !v.applicable_product_ids || v.applicable_product_ids.length === 0)
      .map((v) => {
        const minSub = Number(v.minimum_subtotal || 0);
        const eligible = orderSubtotal >= minSub;
        const saving = eligible ? estimateDiscount(v, remainingForOrder) : 0;
        return { voucher: v, minSub, eligible, saving };
      })
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.saving - a.saving);
    return list;
  }, [vouchers, orderSubtotal, remainingForOrder]);

  const bestOrderCode = useMemo(() => {
    const best = orderVouchers.find((e) => e.eligible && e.saving > 0);
    return best?.voucher.code ?? '';
  }, [orderVouchers]);

  const draftOrderDiscount = useMemo(() => {
    const found = orderVouchers.find((e) => e.voucher.code === draftOrderCode);
    return found?.eligible ? found.saving : 0;
  }, [orderVouchers, draftOrderCode]);

  const toggleProductVoucher = (code: string, matchedProductIds: string[]) => {
    setDraftProductCodes((prev) => {
      if (prev.includes(code)) {
        return prev.filter((c) => c !== code);
      }
      // Enforce max 1 product voucher per product: remove any existing voucher overlapping these products
      const nonConflicting = prev.filter((existingCode) => {
        const found = productVouchers.find((e) => e.voucher.code === existingCode);
        if (!found) return false;
        const existingPids = found.matchedProducts.map((p) => p.product_id);
        return !existingPids.some((pid) => matchedProductIds.includes(pid));
      });
      return [...nonConflicting, code];
    });
  };

  if (!open) return null;

  const totalSaving = draftProductDiscount + draftOrderDiscount;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chọn mã giảm giá"
      data-testid="checkout-voucher-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        zIndex: 1000,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '85vh',
          backgroundColor: '#ffffff',
          borderRadius: 16,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: '#0f172a' }}>
              Chọn mã giảm giá
            </h3>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.76rem', color: '#64748b' }}>
              Áp dụng tối đa 1 mã riêng cho mỗi sản phẩm + 1 mã toàn đơn hàng
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 8,
              width: 32,
              height: 32,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#475569',
            }}
          >
            <X size={16} className="vfit-svg-visible" />
          </button>
        </div>

        <div style={{ padding: '1rem 1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          {/* Section 1: Product-specific vouchers */}
          {productVouchers.length > 0 ? (
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.55rem' }}>
                Mã dành riêng cho sản phẩm ({productVouchers.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {productVouchers.map(({ voucher: v, matchedProducts, eligibleSubtotal, minSub, eligible, saving }) => {
                  const selected = draftProductCodes.includes(v.code);
                  const matchedIds = matchedProducts.map((p) => p.product_id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={!eligible}
                      onClick={() => toggleProductVoucher(v.code, matchedIds)}
                      style={{
                        textAlign: 'left',
                        width: '100%',
                        padding: '0.75rem 0.9rem',
                        borderRadius: 12,
                        border: `1.5px solid ${selected ? '#2563eb' : '#e2e8f0'}`,
                        background: selected ? '#eff6ff' : '#ffffff',
                        opacity: eligible ? 1 : 0.55,
                        cursor: eligible ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                      }}
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          background: selected ? '#2563eb' : '#f1f5f9',
                          color: selected ? '#ffffff' : '#2563eb',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Tag size={18} className="vfit-svg-visible" />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <strong style={{ color: '#0f172a', fontSize: '0.88rem' }}>{v.code}</strong>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#2563eb' }}>
                            {v.kind === 'percent' ? `Giảm ${v.value}%` : `Giảm ${formatMoney(v.value)}`}
                          </span>
                          {v.new_user_only ? (
                            <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem', borderRadius: 999, background: '#fef9c3', color: '#854d0e', fontWeight: 600 }}>
                              Khách mới
                            </span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '0.15rem' }}>
                          Chỉ áp dụng cho: <strong>{matchedProducts.map((p) => p.product_name).join(', ')}</strong>
                        </div>
                        <div style={{ fontSize: '0.73rem', color: eligible ? '#15803d' : '#b45309', marginTop: '0.15rem' }}>
                          {eligible
                            ? `Tiết kiệm ngay ${formatMoney(String(saving))}`
                            : `Mua thêm ${formatMoney(String(Math.max(0, minSub - eligibleSubtotal)))} sản phẩm này để áp dụng`}
                        </div>
                      </div>
                      <div
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 6,
                          border: `1.5px solid ${selected ? '#2563eb' : '#cbd5e1'}`,
                          background: selected ? '#2563eb' : '#ffffff',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {selected ? <Check size={13} className="vfit-svg-visible" /> : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Section 2: Order-wide vouchers */}
          <div>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.55rem' }}>
              Mã giảm giá toàn đơn hàng ({orderVouchers.length})
            </div>
            {orderVouchers.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: '#64748b', padding: '0.75rem', borderRadius: 10, background: '#f8fafc', border: '1px dashed #cbd5e1' }}>
                Hiện chưa có mã giảm giá toàn đơn nào khả dụng.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {orderVouchers.map(({ voucher: v, minSub, eligible, saving }) => {
                  const selected = draftOrderCode === v.code;
                  const isBest = v.code === bestOrderCode;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={!eligible}
                      onClick={() => setDraftOrderCode(selected ? '' : v.code)}
                      style={{
                        textAlign: 'left',
                        width: '100%',
                        padding: '0.75rem 0.9rem',
                        borderRadius: 12,
                        border: `1.5px solid ${selected ? '#0f172a' : '#e2e8f0'}`,
                        background: selected ? '#f8fafc' : '#ffffff',
                        opacity: eligible ? 1 : 0.55,
                        cursor: eligible ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                      }}
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          background: selected ? '#0f172a' : '#f1f5f9',
                          color: selected ? '#ffffff' : '#0f172a',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Ticket size={18} className="vfit-svg-visible" />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <strong style={{ color: '#0f172a', fontSize: '0.88rem' }}>{v.code}</strong>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>
                            {v.kind === 'percent' ? `Giảm ${v.value}%` : `Giảm ${formatMoney(v.value)}`}
                          </span>
                          {isBest ? (
                            <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem', borderRadius: 999, background: '#dcfce7', color: '#166534', fontWeight: 700 }}>
                              Tốt nhất
                            </span>
                          ) : null}
                          {v.new_user_only ? (
                            <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem', borderRadius: 999, background: '#fef9c3', color: '#854d0e', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                              <Sparkles size={10} className="vfit-svg-visible" /> Khách mới
                            </span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.15rem' }}>
                          Đơn tối thiểu {formatMoney(v.minimum_subtotal)}
                          {v.maximum_discount ? ` · Tối đa ${formatMoney(v.maximum_discount)}` : ''}
                          {' · HSD '}
                          {new Date(v.ends_at).toLocaleDateString('vi-VN')}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: eligible ? '#15803d' : '#b45309', marginTop: '0.15rem' }}>
                          {eligible
                            ? `Tiết kiệm ngay ${formatMoney(String(saving))}`
                            : `Mua thêm ${formatMoney(String(Math.max(0, minSub - orderSubtotal)))} để áp dụng`}
                        </div>
                      </div>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: `2px solid ${selected ? '#0f172a' : '#cbd5e1'}`,
                          background: selected ? '#0f172a' : '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {selected ? <Check size={11} color="#ffffff" className="vfit-svg-visible" /> : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div
          style={{
            padding: '0.85rem 1.25rem',
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#475569' }}>
            Đã chọn <strong>{draftProductCodes.length + (draftOrderCode ? 1 : 0)}</strong> mã
            {totalSaving > 0 ? (
              <span style={{ color: '#15803d', fontWeight: 700 }}> · Tiết kiệm {formatMoney(String(totalSaving))}</span>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="ds-btn ds-btn--secondary ds-btn--sm" onClick={onClose}>
              Hủy
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--primary ds-btn--sm"
              onClick={() => {
                onApply(draftOrderCode, draftProductCodes);
                onClose();
              }}
            >
              Áp dụng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
