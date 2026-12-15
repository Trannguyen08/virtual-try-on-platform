import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { Address, AddressInput, addressesApi, Cart, cartApi } from '../../api/shoppingApi';
import {
  CheckoutPreviewResponse,
  OrderApiError,
  OrderDetail,
  OrderStatus,
  ordersApi,
} from '../../api/ordersApi';
import { PaymentAttempt, paymentsApi } from '../../api/paymentsApi';
import { formatMoney } from '../../api/money';
import { useAuth } from '../../hooks/useAuth';
import { emitCartUpdated } from '../../services/cartEvents';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ShipmentPanel } from '../../components/commerce/ShipmentPanel';
import { ReturnPanel } from '../../components/commerce/ReturnPanel';
import { CustomerRefunds } from '../../components/commerce/CustomerRefunds';
import '../../styles/commerce.css';

type Mode = 'cart' | 'checkout' | 'orders';
type Props = { mode: Mode; navigate: (mode: Mode | 'catalog' | 'auth') => void };
type Pending = { userId: string; addressId: string; key: string; cartSnapshot?: string; voucherCode?: string; customerNote?: string };

const pendingKey = 'vfit-checkout-pending-v1';
const emptyAddress: AddressInput = {
  recipient_name: '',
  phone: '',
  province: '',
  district: '',
  ward: '',
  address_detail: '',
  is_default: false,
};

const statuses: { value: OrderStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'pending', label: 'Chờ xác nhận' },
  { value: 'confirmed', label: 'Đã xác nhận' },
  { value: 'packing', label: 'Đang đóng gói' },
  { value: 'shipping', label: 'Đang giao' },
  { value: 'delivered', label: 'Đã giao' },
  { value: 'cancelled', label: 'Đã hủy' },
];

const statusLabel = (status: string) => statuses.find((s) => s.value === status)?.label || status;

const statusBadgeTone = (status: string): string => {
  if (status === 'delivered') return 'ds-badge--success';
  if (status === 'cancelled') return 'ds-badge--danger';
  if (status === 'shipping' || status === 'packing' || status === 'confirmed') return 'ds-badge--accent';
  return 'ds-badge--warning';
};

const paymentLabel = (status: string) =>
  (
    {
      unpaid: 'Chưa thanh toán',
      pending: 'Đang xử lý',
      paid: 'Đã thanh toán',
      succeeded: 'Đã xác nhận',
      failed: 'Không thành công',
      expired: 'Hết hạn',
      cancelled: 'Đã hủy',
      requires_reconciliation: 'Đang đối soát',
      late_success_exception: 'Cần hỗ trợ',
    } as Record<string, string>
  )[status] || status;

const paymentBadgeTone = (status: string): string => {
  if (status === 'paid' || status === 'succeeded') return 'ds-badge--success';
  if (status === 'failed' || status === 'cancelled' || status === 'expired') return 'ds-badge--danger';
  return 'ds-badge--neutral';
};

function readPending(userId: string): Pending | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(`${pendingKey}:${userId}`) || 'null') as Pending | null;
    return data && data.userId === userId && data.addressId && data.key ? data : null;
  } catch {
    return null;
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Không thể tải dữ liệu. Vui lòng thử lại.';

const WARNING_LABELS: Record<string, string> = {
  PRICE_CHANGED: 'Giá đã thay đổi. Vui lòng xác nhận giá mới.',
  STOCK_CHANGED: 'Tồn kho đã thay đổi.',
  INACTIVE: 'Sản phẩm hiện không khả dụng.',
  INSUFFICIENT_STOCK: 'Số lượng vượt quá tồn kho.',
};

export const CommercePage: React.FC<Props> = ({ mode, navigate }) => {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [form, setForm] = useState<AddressInput>(emptyAddress);
  const [editing, setEditing] = useState<string | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [customerNote, setCustomerNote] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [preview, setPreview] = useState<CheckoutPreviewResponse | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [payments, setPayments] = useState<PaymentAttempt[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState<OrderStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitLock = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmClearCart, setConfirmClearCart] = useState(false);
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(false);

  const syncCartState = useCallback((nextCart: Cart) => {
    setCart(nextCart);
    const totalQty = nextCart.items.reduce((sum, item) => sum + item.quantity, 0);
    emitCartUpdated(totalQty);
  }, []);

  const loadCart = useCallback(async () => {
    syncCartState(await cartApi.get());
  }, [syncCartState]);

  const loadAddresses = useCallback(async () => {
    const rows = await addressesApi.list();
    setAddresses(rows);
    if (rows.length === 0) setShowAddressForm(true);
    setAddressId((old) =>
      rows.some((a) => a.id === old) ? old : rows.find((a) => a.is_default)?.id || rows[0]?.id || ''
    );
  }, []);

  const loadOrders = useCallback(async () => {
    const result = await ordersApi.list({
      page,
      page_size: 10,
      ...(filter ? { status: filter } : {}),
    });
    setOrders(result.items);
    setTotal(result.total);
  }, [page, filter]);

  const showOrder = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const [data, attempts] = await Promise.all([ordersApi.get(id), paymentsApi.forOrder(id)]);
      setOrder(data);
      setPayments(attempts);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    let active = true;
    setError('');
    setLoading(true);
    setOrder(null);
    setPreview(null);
    const saved = readPending(user.id);
    setPending(saved);
    if (saved) setAddressId(saved.addressId);
    const action =
      mode === 'orders'
        ? loadOrders()
        : mode === 'checkout'
          ? Promise.all([loadCart(), loadAddresses()])
          : loadCart();
    action
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, isAuthenticated, user?.id, loadCart, loadAddresses, loadOrders]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const changeQuantity = (id: string, quantity: number) =>
    run(async () => {
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) {
        throw new Error('Số lượng phải là số nguyên từ 1 đến 1.000.000.');
      }
      syncCartState(await cartApi.update(id, quantity));
      setPreview(null);
    });

  const saveAddress = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!/^(0[35789]\d{8}|\+84[35789]\d{8})$/.test(form.phone.trim())) {
        throw new Error('Số điện thoại di động Việt Nam không hợp lệ.');
      }
      const cleaned: AddressInput = {
        ...form,
        recipient_name: form.recipient_name.trim(),
        phone: form.phone.trim(),
        province: form.province.trim(),
        district: form.district.trim(),
        ward: form.ward.trim(),
        address_detail: form.address_detail.trim(),
      };
      const saved = editing
        ? await addressesApi.update(editing, cleaned)
        : await addressesApi.create(cleaned);
      await loadAddresses();
      setAddressId(saved.id);
      setForm(emptyAddress);
      setEditing(null);
      setShowAddressForm(false);
      setPreview(null);
      setNotice('Đã lưu địa chỉ giao hàng.');
    });
  };

  const getPreview = () =>
    run(async () => {
      if (!addressId) throw new Error('Vui lòng chọn địa chỉ giao hàng.');
      const normalizedVoucher = voucherCode.trim().toUpperCase();
      const data = await ordersApi.preview({ address_id: addressId, ...(normalizedVoucher ? { voucher_code: normalizedVoucher } : {}) });
      setPreview(data);
    });

  const submit = async () => {
    if (!user || submitLock.current) return;
    if (!pending && (!preview || !addressId)) {
      setError('Vui lòng xem lại đơn hàng trước khi xác nhận.');
      return;
    }
    submitLock.current = true;
    setBusy(true);
    setError('');
    try {
      let request = pending;
      if (!request) {
        if (!preview?.cart_snapshot) throw new Error('Vui lòng xem lại đơn hàng.');
        request = {
          userId: user.id,
          addressId,
          key: crypto.randomUUID(),
          cartSnapshot: preview.cart_snapshot,
          voucherCode: preview.promotion_snapshot?.code,
          customerNote: customerNote.trim(),
        };
        // Persist before the network request: a lost response must retry with the same key.
        sessionStorage.setItem(`${pendingKey}:${user.id}`, JSON.stringify(request));
        setPending(request);
      } else {
        try {
          const existing = await ordersApi.byIdempotencyKey(request.key);
          sessionStorage.removeItem(`${pendingKey}:${user.id}`);
          setPending(null);
          setOrder(existing);
          setPayments([]);
          emitCartUpdated(0);
          setNotice('Đơn hàng đã được ghi nhận.');
          return;
        } catch (lookupError) {
          if (!(lookupError instanceof OrderApiError) || lookupError.status !== 404) {
            throw lookupError;
          }
        }
      }
      const trimmedNote = request.customerNote ?? customerNote.trim();
      const result = await ordersApi.create(
        {
          address_id: request.addressId,
          ...(request.cartSnapshot ? { cart_snapshot: request.cartSnapshot } : {}),
          ...(request.voucherCode ? { voucher_code: request.voucherCode } : {}),
          ...(trimmedNote ? { customer_note: trimmedNote } : {}),
        },
        request.key
      );
      sessionStorage.removeItem(`${pendingKey}:${user.id}`);
      setPending(null);
      setOrder(result);
      setPayments([]);
      emitCartUpdated(0);
      setNotice('Đặt hàng thành công. Thanh toán khi nhận hàng.');
    } catch (e) {
      if (e instanceof OrderApiError && (e.code === 'CART_CHANGED' || e.code === 'CART_SNAPSHOT_REQUIRED')) {
        sessionStorage.removeItem(`${pendingKey}:${user.id}`);
        setPending(null);
        setPreview(null);
        try {
          await loadCart();
        } catch {
          /* Keep the original checkout error visible. */
        }
        setError('Giỏ hàng đã thay đổi. Vui lòng xem lại trước khi đặt hàng.');
      } else if (e instanceof OrderApiError && ['VOUCHER_UNAVAILABLE', 'VOUCHER_MINIMUM', 'VOUCHER_ALREADY_USED'].includes(e.code)) {
        // These responses confirm the order transaction was rejected; allow a new preview.
        sessionStorage.removeItem(`${pendingKey}:${user.id}`);
        setPending(null);
        setPreview(null);
        setError(errorText(e));
      } else {
        setError(
          `${errorText(e)} Nếu chưa rõ kết quả, hãy thử lại bằng nút bên dưới; hệ thống giữ cùng mã yêu cầu.`
        );
      }
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <section className="cm-page" role="status" aria-live="polite">
        <div className="ds-card">Đang kiểm tra đăng nhập…</div>
      </section>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <section className="cm-page">
        <EmptyState
          icon={<ShoppingBag size={24} strokeWidth={1.75} />}
          title="Vui lòng đăng nhập"
          description="Đăng nhập tài khoản để xem giỏ hàng, quản lý địa chỉ giao hàng và theo dõi đơn hàng của bạn."
          action={
            <button
              type="button"
              className="ds-btn ds-btn--primary"
              onClick={() => navigate('auth')}
            >
              Đăng nhập
            </button>
          }
        />
      </section>
    );
  }

  const blocked =
    !cart?.items.length ||
    cart.items.some((i) =>
      i.warnings.some((w) => ['PRICE_CHANGED', 'INACTIVE', 'INSUFFICIENT_STOCK'].includes(w))
    );
  const totalPages = Math.max(1, Math.ceil(total / 10));

  return (
    <section className="cm-page">
      <div className="cm-header">
        <div>
          <div className="cm-breadcrumb">
            <span>AI TRY-ON</span>
            <span aria-hidden="true">/</span>
            <span>Cửa hàng</span>
          </div>
          <h1 className="cm-title">
            {mode === 'cart'
              ? 'Giỏ hàng'
              : mode === 'checkout'
                ? 'Thanh toán đơn hàng'
                : 'Đơn hàng của tôi'}
          </h1>
        </div>

        <nav className="cm-subnav" aria-label="Điều hướng mua hàng">
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--sm"
            onClick={() => navigate('catalog')}
          >
            Tiếp tục mua sắm
          </button>
          <button
            type="button"
            className={`ds-btn ds-btn--sm ${mode === 'cart' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
            aria-current={mode === 'cart' ? 'page' : undefined}
            onClick={() => navigate('cart')}
          >
            Giỏ hàng
          </button>
          <button
            type="button"
            className={`ds-btn ds-btn--sm ${mode === 'orders' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
            aria-current={mode === 'orders' ? 'page' : undefined}
            onClick={() => navigate('orders')}
          >
            Đơn hàng
          </button>
        </nav>
      </div>

      {mode === 'cart' || mode === 'checkout' ? (
        <div className="cm-stepper" aria-label="Tiến trình đặt hàng">
          <div className={`cm-step ${mode === 'cart' ? 'is-active' : 'is-done'}`}>
            <span className="cm-step-num">1</span>
            <span>Kiểm tra giỏ hàng</span>
          </div>
          <div className={`cm-step ${mode === 'checkout' && !order ? 'is-active' : order ? 'is-done' : ''}`}>
            <span className="cm-step-num">2</span>
            <span>Địa chỉ & Xem lại đơn</span>
          </div>
          <div className={`cm-step ${order ? 'is-done' : ''}`}>
            <span className="cm-step-num">3</span>
            <span>Xác nhận đặt hàng COD</span>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="ds-alert ds-alert--error" role="alert" style={{ marginBottom: '1rem' }}>
          <AlertCircle size={18} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="ds-alert ds-alert--success" role="status" style={{ marginBottom: '1rem' }}>
          <CheckCircle2 size={18} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="cm-grid" role="status" aria-live="polite" aria-label="Đang tải…">
          <div className="cm-main-col">
            <div className="cm-panel">
              <div className="ds-skeleton" style={{ height: '18px', width: '40%', marginBottom: '1rem' }} />
              <div className="ds-skeleton" style={{ height: '96px', width: '100%' }} />
            </div>
          </div>
          <div className="cm-panel">
            <div className="ds-skeleton" style={{ height: '18px', width: '50%', marginBottom: '1rem' }} />
            <div className="ds-skeleton" style={{ height: '42px', width: '100%' }} />
          </div>
        </div>
      ) : null}

      {/* ==================================================================
          CART MODE
         ================================================================== */}
      {!loading && mode === 'cart' ? (
        <>
          {pending ? (
            <div className="ds-alert ds-alert--warning" style={{ marginBottom: '1rem' }}>
              <AlertCircle size={18} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
              <span>
                Đơn hàng trước chưa có kết quả rõ ràng. Hãy quay lại bước thanh toán để kiểm tra trước khi sửa giỏ.
              </span>
            </div>
          ) : null}

          {!cart?.items.length ? (
            <EmptyState
              icon={<ShoppingBag size={24} strokeWidth={1.75} />}
              title="Giỏ hàng đang trống"
              description="Hãy chọn sản phẩm yêu thích trong bộ sưu tập, thử phom dáng 3D và thêm vào giỏ hàng."
              action={
                pending ? (
                  <button
                    type="button"
                    className="ds-btn ds-btn--primary"
                    onClick={() => navigate('checkout')}
                  >
                    Kiểm tra yêu cầu đặt hàng
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ds-btn ds-btn--primary"
                    onClick={() => navigate('catalog')}
                  >
                    Khám phá sản phẩm
                  </button>
                )
              }
            />
          ) : (
            <div className="cm-grid">
              <div className="cm-main-col">
                {cart.items.map((item) => {
                  const priceChanged = item.warnings.includes('PRICE_CHANGED');
                  return (
                    <article className="cm-cart-item" key={item.id}>
                      <div className="cm-cart-thumb">
                        {item.image ? (
                          <img src={item.image} alt={item.product_name} />
                        ) : (
                          <ShoppingBag size={24} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </div>

                      <div className="cm-cart-body">
                        <div className="cm-cart-top">
                          <div style={{ minWidth: 0 }}>
                            <h2 className="cm-cart-name">{item.product_name}</h2>
                            <p className="cm-cart-meta">
                              SKU {item.sku} · Size {item.size} · {item.color}
                            </p>
                            <p className="cm-cart-unit">{formatMoney(item.unit_price)} / sản phẩm</p>
                          </div>
                          <span className="cm-cart-subtotal">{formatMoney(item.subtotal)}</span>
                        </div>

                        {item.warnings.map((w) => (
                          <div className="ds-alert ds-alert--warning" key={w} style={{ padding: '0.5rem 0.75rem' }}>
                            <span>{WARNING_LABELS[w] || w}</span>
                          </div>
                        ))}

                        <div className="cm-cart-controls">
                          <div className="cm-qty-group">
                            <button
                              type="button"
                              className="cm-qty-btn"
                              disabled={busy || !!pending || item.quantity <= 1 || priceChanged}
                              aria-label={`Giảm số lượng ${item.product_name}`}
                              onClick={() => changeQuantity(item.id, item.quantity - 1)}
                            >
                              −
                            </button>
                            <label className="cm-qty-label">
                              <span>Số lượng</span>
                              <input
                                type="number"
                                className="cm-qty-input"
                                min="1"
                                max="1000000"
                                disabled={busy || !!pending || priceChanged}
                                defaultValue={item.quantity}
                                key={`${item.id}-${item.quantity}`}
                                onBlur={(e) => {
                                  const value = Number(e.currentTarget.value);
                                  e.currentTarget.value = String(item.quantity);
                                  if (value !== item.quantity) void changeQuantity(item.id, value);
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              className="cm-qty-btn"
                              disabled={busy || !!pending || priceChanged}
                              aria-label={`Tăng số lượng ${item.product_name}`}
                              onClick={() => changeQuantity(item.id, item.quantity + 1)}
                            >
                              +
                            </button>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            {priceChanged ? (
                              <button
                                type="button"
                                className="ds-btn ds-btn--accent ds-btn--sm"
                                disabled={busy || !!pending}
                                onClick={() => changeQuantity(item.id, item.quantity)}
                              >
                                Xác nhận giá mới
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="ds-btn ds-btn--ghost ds-btn--sm"
                              disabled={busy || !!pending}
                              onClick={() =>
                                void run(async () => syncCartState(await cartApi.remove(item.id)))
                              }
                            >
                              <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                              <span>Xóa</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              <aside className="cm-summary-col">
                <div className="cm-panel">
                  <div className="cm-panel-head">
                    <h2 className="cm-panel-title">Tóm tắt đơn hàng</h2>
                    <span className="ds-badge ds-badge--neutral">{cart.items.length} dòng hàng</span>
                  </div>

                  <div className="cm-summary-rows">
                    <div className="cm-summary-row">
                      <span>Tạm tính</span>
                      <strong>{formatMoney(cart.total)}</strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Phí giao hàng</span>
                      <span>Tính ở bước thanh toán</span>
                    </div>
                  </div>

                  <div className="cm-summary-total">
                    <span>Tạm tính</span>
                    <span>{formatMoney(cart.total)}</span>
                  </div>

                  <div className="cm-summary-actions">
                    <button
                      type="button"
                      className="ds-btn ds-btn--primary ds-btn--lg ds-btn--full"
                      disabled={busy || (blocked && !pending)}
                      onClick={() => navigate('checkout')}
                    >
                      {pending ? 'Kiểm tra yêu cầu đặt hàng' : 'Tiếp tục thanh toán'}
                    </button>
                    <button
                      type="button"
                      className="ds-btn ds-btn--danger ds-btn--sm ds-btn--full"
                      disabled={busy || !!pending}
                      onClick={() => setConfirmClearCart(true)}
                    >
                      Xóa giỏ hàng
                    </button>
                  </div>
                </div>
              </aside>
            </div>
          )}
        </>
      ) : null}

      {/* ==================================================================
          CHECKOUT MODE
         ================================================================== */}
      {!loading && mode === 'checkout' && !order ? (
        <div className="cm-grid">
          <div className="cm-main-col">
            <div className="cm-panel">
              <div className="cm-panel-head">
                <h2 className="cm-panel-title">
                  <MapPin size={17} strokeWidth={1.75} aria-hidden="true" />
                  <span>Địa chỉ giao hàng</span>
                </h2>
                {!pending && addresses.length > 0 ? (
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    onClick={() => {
                      setEditing(null);
                      setForm(emptyAddress);
                      setShowAddressForm((v) => !v);
                    }}
                  >
                    <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{showAddressForm ? 'Ẩn biểu mẫu' : 'Thêm địa chỉ mới'}</span>
                  </button>
                ) : null}
              </div>

              {addresses.length > 0 ? (
                <div className="cm-address-list">
                  {addresses.map((a) => (
                    <div
                      className={`cm-address-card ${addressId === a.id ? 'is-selected' : ''}`}
                      key={a.id}
                    >
                      <label className="cm-address-radio">
                        <input
                          type="radio"
                          name="address"
                          checked={addressId === a.id}
                          disabled={!!pending}
                          onChange={() => {
                            setAddressId(a.id);
                            setPreview(null);
                          }}
                        />
                        <span>
                          <strong style={{ color: 'var(--color-text-primary)' }}>
                            {a.recipient_name}
                          </strong>{' '}
                          · <span className="tabular-nums">{a.phone}</span>{' '}
                          {a.is_default ? (
                            <span className="ds-badge ds-badge--accent" style={{ marginLeft: '0.25rem' }}>
                              Mặc định
                            </span>
                          ) : null}
                          <br />
                          {a.address_detail}, {a.ward}, {a.district}, {a.province}
                        </span>
                      </label>
                      <div className="cm-address-actions">
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--sm"
                          disabled={busy || !!pending}
                          onClick={() => {
                            setForm({
                              recipient_name: a.recipient_name,
                              phone: a.phone,
                              province: a.province,
                              district: a.district,
                              ward: a.ward,
                              address_detail: a.address_detail,
                              is_default: a.is_default,
                            });
                            setEditing(a.id);
                            setShowAddressForm(true);
                          }}
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={busy || !!pending || a.is_default}
                          onClick={() =>
                            void run(async () => {
                              await addressesApi.setDefault(a.id);
                              await loadAddresses();
                            })
                          }
                        >
                          Đặt mặc định
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {!pending && (showAddressForm || addresses.length === 0) ? (
                <form className="cm-address-form" onSubmit={saveAddress}>
                  <h3 className="cm-address-form-full" style={{ margin: 0, fontSize: '0.9375rem' }}>
                    {editing ? 'Cập nhật địa chỉ giao hàng' : 'Thêm địa chỉ giao hàng'}
                  </h3>

                  <div className="ds-field">
                    <label htmlFor="addr-recipient" className="ds-label">Người nhận</label>
                    <input
                      id="addr-recipient"
                      className="ds-input"
                      autoComplete="name"
                      required
                      placeholder="Nguyễn Văn A…"
                      value={form.recipient_name}
                      onChange={(e) => setForm({ ...form, recipient_name: e.target.value })}
                    />
                  </div>

                  <div className="ds-field">
                    <label htmlFor="addr-phone" className="ds-label">Số điện thoại</label>
                    <input
                      id="addr-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      className="ds-input"
                      required
                      placeholder="0912345678…"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    />
                  </div>

                  <div className="ds-field">
                    <label htmlFor="addr-province" className="ds-label">Tỉnh / thành phố</label>
                    <input
                      id="addr-province"
                      className="ds-input"
                      autoComplete="address-level1"
                      required
                      value={form.province}
                      onChange={(e) => setForm({ ...form, province: e.target.value })}
                    />
                  </div>

                  <div className="ds-field">
                    <label htmlFor="addr-district" className="ds-label">Quận / huyện</label>
                    <input
                      id="addr-district"
                      className="ds-input"
                      autoComplete="address-level2"
                      required
                      value={form.district}
                      onChange={(e) => setForm({ ...form, district: e.target.value })}
                    />
                  </div>

                  <div className="ds-field">
                    <label htmlFor="addr-ward" className="ds-label">Phường / xã</label>
                    <input
                      id="addr-ward"
                      className="ds-input"
                      required
                      value={form.ward}
                      onChange={(e) => setForm({ ...form, ward: e.target.value })}
                    />
                  </div>

                  <div className="ds-field">
                    <label htmlFor="addr-detail" className="ds-label">Địa chỉ chi tiết</label>
                    <input
                      id="addr-detail"
                      className="ds-input"
                      autoComplete="street-address"
                      required
                      placeholder="Số nhà, tên đường…"
                      value={form.address_detail}
                      onChange={(e) => setForm({ ...form, address_detail: e.target.value })}
                    />
                  </div>

                  <label className="cm-checkbox-row cm-address-form-full">
                    <input
                      type="checkbox"
                      checked={form.is_default}
                      onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                    />
                    <span>Đặt làm địa chỉ mặc định</span>
                  </label>

                  <div className="cm-address-form-full" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button className="ds-btn ds-btn--primary ds-btn--sm" disabled={busy} type="submit">
                      {editing ? 'Lưu thay đổi' : 'Thêm địa chỉ'}
                    </button>
                    {editing ? (
                      <button
                        type="button"
                        className="ds-btn ds-btn--secondary ds-btn--sm"
                        onClick={() => {
                          setEditing(null);
                          setForm(emptyAddress);
                          if (addresses.length > 0) setShowAddressForm(false);
                        }}
                      >
                        Hủy sửa
                      </button>
                    ) : null}
                  </div>
                </form>
              ) : null}
            </div>

            <div className="cm-panel">
              <div className="cm-panel-head">
                <h2 className="cm-panel-title">
                  <Banknote size={17} strokeWidth={1.75} aria-hidden="true" />
                  <span>Phương thức thanh toán</span>
                </h2>
              </div>
              <div className="cm-payment-option">
                <input type="radio" checked readOnly aria-label="Thanh toán khi nhận hàng" style={{ marginTop: '3px' }} />
                <div>
                  <strong>Thanh toán khi nhận hàng (COD)</strong>
                  <p>Kiểm tra kiện hàng và thanh toán trực tiếp cho đơn vị vận chuyển khi nhận sản phẩm.</p>
                </div>
              </div>

              {!pending ? (
                <div className="ds-field" style={{ marginTop: '1rem' }}>
                  <label htmlFor="checkout-note" className="ds-label">
                    Ghi chú giao hàng (không bắt buộc)
                  </label>
                  <input
                    id="checkout-note"
                    type="text"
                    className="ds-input"
                    maxLength={250}
                    placeholder="Ví dụ: Giao giờ hành chính, gọi trước khi giao…"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                  />
                </div>
              ) : null}
            </div>
          </div>

          <aside className="cm-summary-col">
            <div className="cm-panel">
              <div className="cm-panel-head">
                <h2 className="cm-panel-title">Đơn hàng của bạn</h2>
              </div>

              <div className="cm-checkout-mini-list">
                {cart?.items.map((i) => (
                  <div className="cm-checkout-mini-row" key={i.id}>
                    <span>
                      {i.product_name} ({i.size} · {i.color}) × {i.quantity}
                    </span>
                    <strong>{formatMoney(i.subtotal)}</strong>
                  </div>
                ))}
              </div>

              {!pending && <div className="ds-field" style={{ marginBottom: '1rem' }}>
                <label htmlFor="checkout-voucher" className="ds-label">Mã giảm giá</label>
                <input id="checkout-voucher" className="ds-input" value={voucherCode} maxLength={50}
                  onChange={(event) => { setVoucherCode(event.target.value); setPreview(null); }} />
              </div>}

              {pending ? (
                <div className="ds-alert ds-alert--warning" style={{ marginBottom: '0.875rem' }}>
                  <span>
                    Yêu cầu đặt hàng trước đó chưa có kết quả rõ ràng. Hãy thử lại để kiểm tra cùng đơn hàng.
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--full"
                  style={{ marginBottom: '1rem' }}
                  disabled={busy || blocked || !addressId}
                  onClick={getPreview}
                >
                  Xem lại đơn hàng
                </button>
              )}

              {preview && !pending ? (
                <>
                  <div className="cm-summary-rows">
                    <div className="cm-summary-row">
                      <span>Tạm tính</span>
                      <strong>{formatMoney(preview.subtotal)}</strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Phí giao hàng</span>
                      <strong>{formatMoney(preview.shipping_fee)}</strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Giảm giá</span>
                      <strong>{formatMoney(preview.discount_amount)}</strong>
                    </div>
                  </div>
                  <div className="cm-summary-total">
                    <span>Tổng cộng:</span>
                    <span>{formatMoney(preview.total_amount)}</span>
                  </div>
                  {preview.warnings.map((w, idx) => (
                    <div
                      className="ds-alert ds-alert--warning"
                      key={`${w.variant_id}-${idx}`}
                      style={{ marginTop: '0.75rem' }}
                    >
                      <span>
                        {w.code === 'PRICE_CHANGED'
                          ? 'Giá đã thay đổi, vui lòng quay lại giỏ hàng.'
                          : 'Tồn kho đã thay đổi, vui lòng kiểm tra.'}
                      </span>
                    </div>
                  ))}
                </>
              ) : null}

              <div className="cm-summary-actions">
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--lg ds-btn--full"
                  disabled={
                    busy ||
                    (!pending && (!preview || preview.warnings.some((w) => w.code === 'PRICE_CHANGED')))
                  }
                  onClick={() => {
                    if (
                      pending ||
                      window.confirm(
                        `Xác nhận đặt hàng với tổng ${preview ? formatMoney(preview.total_amount) : ''}?`
                      )
                    ) {
                      void submit();
                    }
                  }}
                >
                  {busy
                    ? 'Đang xử lý…'
                    : pending
                      ? 'Thử lại yêu cầu đặt hàng'
                      : 'Xác nhận đặt hàng'}
                </button>
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      {/* ==================================================================
          ORDERS LIST MODE
         ================================================================== */}
      {!loading && mode === 'orders' && !order ? (
        <>
          <div className="cm-toolbar">
            <div className="ds-field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.625rem' }}>
              <label htmlFor="orders-status-filter" className="ds-label">
                Trạng thái
              </label>
              <select
                id="orders-status-filter"
                className="ds-select"
                style={{ width: 'auto', minWidth: '170px' }}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as OrderStatus | '');
                  setPage(1);
                }}
              >
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--sm"
              disabled={busy}
              onClick={() => void run(loadOrders)}
            >
              <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>

          {orders.length === 0 ? (
            <EmptyState
              icon={<Package size={24} strokeWidth={1.75} />}
              title="Chưa có đơn hàng phù hợp"
              description="Các đơn hàng bạn đặt sẽ hiển thị đầy đủ trạng thái vận chuyển và thanh toán tại đây."
              action={
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  onClick={() => navigate('catalog')}
                >
                  Mua sắm ngay
                </button>
              }
            />
          ) : (
            <>
              <div className="cm-orders-list">
                {orders.map((item) => (
                  <article className="cm-order-card" key={item.id}>
                    <div className="cm-order-card-head">
                      <div>
                        <h2 className="cm-order-number">{item.order_number}</h2>
                        <p className="cm-order-meta">
                          {new Date(item.created_at).toLocaleString('vi-VN')} · {item.items.length} sản phẩm ·{' '}
                          {item.payment_method === 'cod'
                            ? 'Thanh toán khi nhận hàng'
                            : item.payment_method || 'Chưa xác định'}
                        </p>
                      </div>
                      <div className="cm-order-badges">
                        <span className={`ds-badge ${statusBadgeTone(item.order_status)}`}>
                          {statusLabel(item.order_status)}
                        </span>
                        <span className={`ds-badge ${paymentBadgeTone(item.payment_status)}`}>
                          {paymentLabel(item.payment_status)}
                        </span>
                      </div>
                    </div>

                    <div className="cm-order-card-foot">
                      <div>
                        <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginRight: '0.5rem' }}>
                          Tổng thanh toán:
                        </span>
                        <strong className="tabular-nums" style={{ fontSize: '1.0625rem' }}>
                          {formatMoney(item.total_amount)}
                        </strong>
                      </div>
                      <button
                        type="button"
                        className="ds-btn ds-btn--secondary ds-btn--sm"
                        disabled={busy}
                        onClick={() => void showOrder(item.id)}
                      >
                        Xem chi tiết
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {totalPages > 1 ? (
                <div className="cm-pagination">
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Trang trước
                  </button>
                  <span style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }} className="tabular-nums">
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
              ) : null}
            </>
          )}
        </>
      ) : null}

      {/* ==================================================================
          ORDER DETAIL VIEW
         ================================================================== */}
      {order ? (
        <OrderDetails
          order={order}
          payments={payments}
          busy={busy}
          onBack={() => {
            setOrder(null);
            if (mode === 'checkout') navigate('orders');
          }}
          onRequestCancel={() => setConfirmCancelOrder(true)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmClearCart}
        title="Xóa toàn bộ giỏ hàng?"
        description="Tất cả sản phẩm hiện có trong giỏ hàng của bạn sẽ bị gỡ bỏ."
        confirmLabel="Xóa giỏ hàng"
        tone="danger"
        busy={busy}
        onCancel={() => setConfirmClearCart(false)}
        onConfirm={() => {
          setConfirmClearCart(false);
          void run(async () => syncCartState(await cartApi.clear()));
        }}
      />

      <ConfirmDialog
        open={confirmCancelOrder}
        title="Hủy đơn hàng này?"
        description="Đơn hàng đang ở trạng thái chờ xác nhận sẽ bị hủy và tồn kho sẽ được hoàn lại hệ thống."
        confirmLabel="Xác nhận hủy đơn"
        tone="danger"
        busy={busy}
        onCancel={() => setConfirmCancelOrder(false)}
        onConfirm={() => {
          if (!order) return;
          setConfirmCancelOrder(false);
          void run(async () => {
            const updated = await ordersApi.cancel(order.id);
            setOrder(updated);
            setNotice('Đã hủy đơn hàng.');
          });
        }}
      />
    </section>
  );
};

function OrderDetails({
  order,
  payments,
  busy,
  onBack,
  onRequestCancel,
}: {
  order: OrderDetail;
  payments: PaymentAttempt[];
  busy: boolean;
  onBack: () => void;
  onRequestCancel: () => void;
}) {
  const a = order.shipping_address_snapshot;
  return (
    <div className="cm-main-col">
      <ShipmentPanel key={order.id} orderId={order.id} orderStatus={order.order_status} />
      <ReturnPanel key={`return-${order.id}`} order={order} />
      <CustomerRefunds key={`refund-${order.id}`} orderId={order.id} />
      <div>
        <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>Danh sách đơn hàng</span>
        </button>
      </div>

      <div className="cm-panel">
        <div className="cm-order-card-head">
          <div>
            <h2 className="cm-order-number">Đơn {order.order_number}</h2>
            <p className="cm-order-meta">
              Đặt lúc {new Date(order.created_at).toLocaleString('vi-VN')} ·{' '}
              {order.payment_method === 'cod'
                ? 'Thanh toán khi nhận hàng'
                : order.payment_method || 'Chưa xác định'}
            </p>
          </div>
          <div className="cm-order-badges">
            <span className={`ds-badge ${statusBadgeTone(order.order_status)}`}>
              {statusLabel(order.order_status)}
            </span>
            <span className={`ds-badge ${paymentBadgeTone(order.payment_status)}`}>
              {paymentLabel(order.payment_status)}
            </span>
          </div>
        </div>

        <div className="cm-detail-grid" style={{ marginTop: '1.25rem' }}>
          <div>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.9375rem' }}>Sản phẩm trong đơn</h3>
            <div className="cm-checkout-mini-list">
              {order.items.map((i) => (
                <div className="cm-checkout-mini-row" key={i.id}>
                  <div>
                    <strong style={{ display: 'block', whiteSpace: 'normal' }}>
                      {i.product_name_snapshot}
                    </strong>
                    <span style={{ color: 'var(--color-text-muted)' }}>
                      SKU {i.sku_snapshot} · {i.size_snapshot} · {i.color_snapshot} × {i.quantity} (
                      {formatMoney(i.unit_price)} / sp)
                    </span>
                  </div>
                  <strong>{formatMoney(i.subtotal)}</strong>
                </div>
              ))}
            </div>

            <div className="cm-summary-rows">
              <div className="cm-summary-row">
                <span>Tạm tính</span>
                <strong>{formatMoney(order.subtotal)}</strong>
              </div>
              <div className="cm-summary-row">
                <span>Phí giao hàng</span>
                <strong>{formatMoney(order.shipping_fee)}</strong>
              </div>
              <div className="cm-summary-row">
                <span>Giảm giá</span>
                <strong>{formatMoney(order.discount_amount)}</strong>
              </div>
            </div>
            <div className="cm-summary-total">
              <span>Tổng cộng</span>
              <span>{formatMoney(order.total_amount)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.9375rem' }}>Địa chỉ giao hàng</h3>
              <p style={{ margin: 0, fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--color-text-secondary)' }}>
                <strong style={{ color: 'var(--color-text-primary)' }}>{a.recipient_name}</strong> · {a.phone}
                <br />
                {a.address_detail}, {a.ward}, {a.district}, {a.province}
              </p>
              {order.customer_note ? (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                  Ghi chú: {order.customer_note}
                </p>
              ) : null}
            </div>

            {order.history.length > 0 ? (
              <div>
                <h3 style={{ margin: '0 0 0.625rem', fontSize: '0.9375rem' }}>Lịch sử trạng thái</h3>
                <ul className="cm-timeline">
                  {order.history.map((h, i) => (
                    <li key={`${h.created_at}-${i}`}>
                      <strong>{statusLabel(h.new_status)}</strong> ·{' '}
                      {new Date(h.created_at).toLocaleString('vi-VN')}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {payments.length > 0 ? (
              <div>
                <h3 style={{ margin: '0 0 0.625rem', fontSize: '0.9375rem' }}>Lịch sử thanh toán</h3>
                <ul className="cm-timeline">
                  {payments.map((p) => (
                    <li key={p.id}>
                      <strong>{paymentLabel(p.status)}</strong> · {formatMoney(p.amount)} ·{' '}
                      {new Date(p.created_at).toLocaleString('vi-VN')}
                      {p.transaction_reference ? ` · …${p.transaction_reference.slice(-6)}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {order.order_status === 'pending' ? (
              <div>
                <button
                  type="button"
                  className="ds-btn ds-btn--danger ds-btn--sm"
                  disabled={busy}
                  onClick={onRequestCancel}
                >
                  Hủy đơn hàng
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
