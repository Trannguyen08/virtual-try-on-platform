import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  Tag,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../../api/config';
import { Address, AddressInput, addressesApi, Cart, cartApi } from '../../api/shoppingApi';
import {
  CheckoutPreviewResponse,
  OrderApiError,
  OrderDetail,
  OrderStatus,
  ordersApi,
} from '../../api/ordersApi';
import { PaymentAttempt, paymentsApi } from '../../api/paymentsApi';
import { payosApi } from '../../api/payosApi';
import { VoucherItem, vouchersApi } from '../../api/storeApi';
import { formatMoney, parseMoney } from '../../api/money';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../context/ToastContext';
import { emitCartUpdated } from '../../services/cartEvents';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ShipmentPanel } from '../../components/commerce/ShipmentPanel';
import { ReturnPanel } from '../../components/commerce/ReturnPanel';
import { CustomerRefunds } from '../../components/commerce/CustomerRefunds';
import { CheckoutVoucherModal } from '../../components/commerce/CheckoutVoucherModal';
import { OrderAppliedVouchers } from '../../components/commerce/OrderAppliedVouchers';
import '../../styles/commerce.css';

type Mode = 'cart' | 'checkout' | 'orders';
type Props = {
  mode: Mode;
  navigate: (mode: Mode | 'catalog' | 'auth') => void;
  onOpenProductById?: (productId: string) => void;
};

function resolveOrderImg(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/api/')) return `${API_BASE_URL}${url}`;
  return url;
}
type Pending = {
  userId: string;
  addressId: string;
  key: string;
  cartSnapshot?: string;
  voucherCode?: string;
  productVoucherCodes?: string[];
  customerNote?: string;
  selectedItemIds?: string[];
  paymentMethod?: 'cod' | 'online';
};

const SELECTED_CART_KEY = 'vfit-checkout-selected-items';
const PENDING_PRODUCT_VOUCHERS_KEY = 'vfit-pending-product-vouchers';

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

export const CommercePage: React.FC<Props> = ({ mode, navigate, onOpenProductById }) => {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [cart, setCart] = useState<Cart | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'online'>('cod');
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [form, setForm] = useState<AddressInput>(emptyAddress);
  const [editing, setEditing] = useState<string | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [customerNote, setCustomerNote] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState('');
  const [appliedProductVouchers, setAppliedProductVouchers] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(PENDING_PRODUCT_VOUCHERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      /* ignore */
    }
    return [];
  });
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [activeVouchers, setActiveVouchers] = useState<VoucherItem[]>([]);
  const [preview, setPreview] = useState<CheckoutPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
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
  const [confirmSubmitOrder, setConfirmSubmitOrder] = useState(false);

  const syncCartState = useCallback((nextCart: Cart) => {
    setCart(nextCart);
    const allIds = nextCart.items.map((item) => item.id);
    setSelectedItemIds((prev) => {
      try {
        const storedRaw = sessionStorage.getItem(SELECTED_CART_KEY);
        if (storedRaw) {
          const parsed = JSON.parse(storedRaw) as string[];
          const valid = parsed.filter((id) => allIds.includes(id));
          if (valid.length > 0) return valid;
        }
      } catch {
        /* ignore */
      }
      if (prev.length > 0) {
        const kept = prev.filter((id) => allIds.includes(id));
        if (kept.length > 0) return kept;
      }
      return allIds;
    });
    const totalQty = nextCart.items.reduce((sum, item) => sum + item.quantity, 0);
    emitCartUpdated(totalQty);
  }, []);

  // Handle PayOS redirect callback (?payos=success|cancel&orderId=...)
  useEffect(() => {
    if (!isAuthenticated || mode !== 'checkout') return;
    const params = new URLSearchParams(window.location.search);
    const payosStatus = params.get('payos');
    const orderIdParam = params.get('orderId');
    if (!payosStatus || !orderIdParam) return;
    window.history.replaceState(null, '', '/checkout');
    void (async () => {
      try {
        const res = await payosApi.verifyOrder(orderIdParam);
        if (res.payment_status === 'paid' || res.payos_status === 'PAID') {
          showToast(`Thanh toán PayOS thành công cho đơn ${res.order_number}!`, 'success', 5000);
        } else if (payosStatus === 'cancel') {
          showToast('Bạn đã hủy thanh toán PayOS. Đơn hàng vẫn ở trạng thái chờ thanh toán.', 'warning', 5000);
        } else {
          showToast('Đang chờ PayOS xác nhận giao dịch.', 'info', 4000);
        }
        const detail = await ordersApi.get(orderIdParam);
        setOrder(detail);
      } catch (err) {
        showToast(errorText(err), 'error', 5000);
      }
    })();
  }, [isAuthenticated, mode, showToast]);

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

  // Load public active vouchers on checkout
  useEffect(() => {
    if (mode !== 'checkout') return;
    vouchersApi.listActive().then(setActiveVouchers).catch(() => {});
  }, [mode]);

  // Auto-load checkout preview whenever address, selected items, or applied vouchers change
  useEffect(() => {
    if (mode !== 'checkout' || !isAuthenticated || pending || order) return;
    if (!addressId || selectedItemIds.length === 0) {
      setPreview(null);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    ordersApi
      .preview({
        address_id: addressId,
        selected_item_ids: selectedItemIds,
        ...(appliedVoucher ? { voucher_code: appliedVoucher } : {}),
        ...(appliedProductVouchers.length > 0 ? { product_voucher_codes: appliedProductVouchers } : {}),
      })
      .then((data) => {
        if (active) {
          setPreview(data);
          setError('');
        }
      })
      .catch((err) => {
        if (active) {
          setPreview(null);
          if (appliedVoucher || appliedProductVouchers.length > 0) {
            showToast(errorText(err), 'error');
            setAppliedVoucher('');
            setAppliedProductVouchers([]);
            sessionStorage.removeItem(PENDING_PRODUCT_VOUCHERS_KEY);
          }
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [addressId, appliedVoucher, appliedProductVouchers, isAuthenticated, mode, order, pending, selectedItemIds, showToast]);

  const applyVoucher = () => {
    const normalized = voucherCode.trim().toUpperCase();
    setAppliedVoucher(normalized);
  };

  const submit = async () => {
    if (!user || submitLock.current) return;
    if (!pending && (!preview || !addressId)) {
      const msg = 'Vui lòng xem lại đơn hàng trước khi xác nhận.';
      setError(msg);
      showToast(msg, 'warning');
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
          voucherCode: appliedVoucher || undefined,
          productVoucherCodes: appliedProductVouchers.length > 0 ? appliedProductVouchers : undefined,
          customerNote: customerNote.trim(),
          selectedItemIds: selectedItemIds.length > 0 ? selectedItemIds : undefined,
          paymentMethod,
        };
        sessionStorage.setItem(`${pendingKey}:${user.id}`, JSON.stringify(request));
        setPending(request);
      } else {
        try {
          const existing = await ordersApi.byIdempotencyKey(request.key);
          sessionStorage.removeItem(`${pendingKey}:${user.id}`);
          sessionStorage.removeItem(SELECTED_CART_KEY);
          setPending(null);
          setOrder(existing);
          setPayments([]);
          await loadCart().catch(() => {});
          showToast('Đơn hàng đã được ghi nhận.', 'success');
          return;
        } catch (lookupError) {
          if (!(lookupError instanceof OrderApiError) || lookupError.status !== 404) {
            throw lookupError;
          }
        }
      }
      const trimmedNote = request.customerNote ?? customerNote.trim();
      const chosenMethod = request.paymentMethod ?? paymentMethod;
      const result = await ordersApi.create(
        {
          address_id: request.addressId,
          payment_method: chosenMethod,
          ...(request.selectedItemIds ? { selected_item_ids: request.selectedItemIds } : {}),
          ...(request.cartSnapshot ? { cart_snapshot: request.cartSnapshot } : {}),
          ...(request.voucherCode ? { voucher_code: request.voucherCode } : {}),
          ...(request.productVoucherCodes?.length ? { product_voucher_codes: request.productVoucherCodes } : {}),
          ...(trimmedNote ? { customer_note: trimmedNote } : {}),
        },
        request.key
      );
      sessionStorage.removeItem(`${pendingKey}:${user.id}`);
      sessionStorage.removeItem(SELECTED_CART_KEY);
      sessionStorage.removeItem(PENDING_PRODUCT_VOUCHERS_KEY);
      setPending(null);
      await loadCart().catch(() => {});

      if (chosenMethod === 'online') {
        showToast('Đang tạo cổng thanh toán PayOS…', 'info', 3000);
        const link = await payosApi.createLink(result.id);
        if (link.checkout_url) {
          window.location.href = link.checkout_url;
          return;
        }
      }

      setOrder(result);
      setPayments([]);
      showToast('Đặt hàng thành công! Thanh toán khi nhận hàng (COD).', 'success', 4500);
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
        const msg = 'Giỏ hàng đã thay đổi. Vui lòng xem lại trước khi đặt hàng.';
        setError(msg);
        showToast(msg, 'error');
      } else if (e instanceof OrderApiError && ['VOUCHER_UNAVAILABLE', 'VOUCHER_MINIMUM', 'VOUCHER_ALREADY_USED'].includes(e.code)) {
        sessionStorage.removeItem(`${pendingKey}:${user.id}`);
        setPending(null);
        setPreview(null);
        const msg = errorText(e);
        setError(msg);
        showToast(msg, 'error');
      } else {
        const msg = `${errorText(e)} Nếu chưa rõ kết quả, hãy thử lại bằng nút bên dưới; hệ thống giữ cùng mã yêu cầu.`;
        setError(msg);
        showToast(errorText(e), 'error');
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

  const selectedItems = (cart?.items ?? []).filter((i) => selectedItemIds.includes(i.id));
  const selectedSubtotalBigInt = selectedItems.reduce((sum, i) => sum + parseMoney(i.subtotal), 0n);
  const selectedSubtotalStr = selectedSubtotalBigInt.toString();
  const allCartSelected = Boolean(cart?.items.length) && selectedItems.length === (cart?.items.length ?? 0);

  const toggleSelectItem = (itemId: string) => {
    setSelectedItemIds((prev) => {
      const next = prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId];
      sessionStorage.setItem(SELECTED_CART_KEY, JSON.stringify(next));
      return next;
    });
    setPreview(null);
  };

  const toggleSelectAll = () => {
    if (!cart) return;
    const next = allCartSelected ? [] : cart.items.map((i) => i.id);
    setSelectedItemIds(next);
    sessionStorage.setItem(SELECTED_CART_KEY, JSON.stringify(next));
    setPreview(null);
  };

  const blocked =
    !selectedItems.length ||
    selectedItems.some((i) =>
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
            <span>Xác nhận & Thanh toán</span>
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
                <div
                  className="cm-panel"
                  style={{
                    padding: '0.75rem 1rem',
                    marginBottom: '0.75rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', fontSize: '0.88rem', fontWeight: 600, color: '#0f172a' }}>
                    <input
                      type="checkbox"
                      checked={allCartSelected}
                      disabled={busy || !!pending}
                      onChange={toggleSelectAll}
                      style={{ width: 17, height: 17, accentColor: '#0f172a', cursor: 'pointer' }}
                      data-testid="cart-select-all"
                    />
                    <span>Chọn tất cả ({selectedItems.length}/{cart.items.length} sản phẩm)</span>
                  </label>
                </div>

                {cart.items.map((item) => {
                  const priceChanged = item.warnings.includes('PRICE_CHANGED');
                  const isChecked = selectedItemIds.includes(item.id);
                  return (
                    <article
                      className="cm-cart-item"
                      key={item.id}
                      style={!isChecked ? { opacity: 0.65 } : undefined}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', paddingRight: '0.25rem' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={busy || !!pending}
                          onChange={() => toggleSelectItem(item.id)}
                          aria-label={`Chọn ${item.product_name}`}
                          style={{ width: 18, height: 18, accentColor: '#0f172a', cursor: 'pointer' }}
                          data-testid={`cart-select-${item.id}`}
                        />
                      </div>
                      <div
                        className="cm-cart-thumb"
                        style={onOpenProductById ? { cursor: 'pointer' } : undefined}
                        onClick={() => onOpenProductById?.(item.product_id)}
                        title="Xem chi tiết sản phẩm"
                      >
                        {item.image ? (
                          <img src={item.image} alt={item.product_name} />
                        ) : (
                          <ShoppingBag size={24} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </div>

                      <div className="cm-cart-body">
                        <div className="cm-cart-top">
                          <div style={{ minWidth: 0 }}>
                            <h2
                              className="cm-cart-name"
                              style={onOpenProductById ? { cursor: 'pointer' } : undefined}
                              onClick={() => onOpenProductById?.(item.product_id)}
                            >
                              {item.product_name}
                            </h2>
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
                    <span className="ds-badge ds-badge--neutral">{selectedItems.length} đã chọn</span>
                  </div>

                  <div className="cm-summary-rows">
                    <div className="cm-summary-row">
                      <span>Tạm tính ({selectedItems.length} dòng)</span>
                      <strong>{formatMoney(selectedSubtotalStr)}</strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Phí giao hàng</span>
                      <span>Tính ở bước thanh toán</span>
                    </div>
                  </div>

                  <div className="cm-summary-total">
                    <span>Tạm tính</span>
                    <span>{formatMoney(selectedSubtotalStr)}</span>
                  </div>

                  <div className="cm-summary-actions">
                    <button
                      type="button"
                      className="ds-btn ds-btn--primary ds-btn--lg ds-btn--full"
                      disabled={busy || (blocked && !pending)}
                      onClick={() => {
                        sessionStorage.setItem(SELECTED_CART_KEY, JSON.stringify(selectedItemIds));
                        navigate('checkout');
                      }}
                    >
                      {pending
                        ? 'Kiểm tra yêu cầu đặt hàng'
                        : selectedItems.length === 0
                          ? 'Chọn sản phẩm để thanh toán'
                          : `Tiếp tục thanh toán (${selectedItems.length})`}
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
                  <Banknote size={17} strokeWidth={1.75} className="vfit-svg-visible" aria-hidden="true" />
                  <span>Phương thức thanh toán</span>
                </h2>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.85rem 1rem',
                    borderRadius: '11px',
                    border: `1.5px solid ${paymentMethod === 'cod' ? '#0f172a' : '#e2e8f0'}`,
                    background: paymentMethod === 'cod' ? '#f8fafc' : '#ffffff',
                    cursor: pending ? 'not-allowed' : 'pointer',
                    fontSize: '0.88rem',
                  }}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    checked={paymentMethod === 'cod'}
                    disabled={!!pending}
                    onChange={() => setPaymentMethod('cod')}
                  />
                  <Banknote size={18} className="vfit-svg-visible" color="#0f172a" />
                  <div>
                    <strong style={{ color: '#0f172a', display: 'block' }}>Thanh toán khi nhận hàng (COD)</strong>
                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      Kiểm tra kiện hàng và thanh toán tiền mặt cho đơn vị vận chuyển khi nhận hàng.
                    </span>
                  </div>
                </label>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.85rem 1rem',
                    borderRadius: '11px',
                    border: `1.5px solid ${paymentMethod === 'online' ? '#2563eb' : '#e2e8f0'}`,
                    background: paymentMethod === 'online' ? '#eff6ff' : '#ffffff',
                    cursor: pending ? 'not-allowed' : 'pointer',
                    fontSize: '0.88rem',
                  }}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    checked={paymentMethod === 'online'}
                    disabled={!!pending}
                    onChange={() => setPaymentMethod('online')}
                  />
                  <CreditCard size={18} className="vfit-svg-visible" color="#2563eb" />
                  <div>
                    <strong style={{ color: '#1e40af', display: 'block' }}>Thanh toán online qua PayOS</strong>
                    <span style={{ fontSize: '0.78rem', color: '#475569' }}>
                      Quét mã VietQR / Chuyển khoản ngân hàng, xác nhận giao dịch tự động.
                    </span>
                  </div>
                </label>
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
                <span className="ds-badge ds-badge--neutral">{selectedItems.length} sản phẩm</span>
              </div>

              <div className="cm-checkout-mini-list">
                {selectedItems.map((i) => (
                  <div className="cm-checkout-mini-row" key={i.id} style={{ alignItems: 'center', gap: '0.65rem' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.65rem',
                        minWidth: 0,
                        flex: 1,
                        cursor: onOpenProductById ? 'pointer' : 'default',
                      }}
                      onClick={() => onOpenProductById?.(i.product_id)}
                      title="Xem chi tiết sản phẩm"
                    >
                      <div
                        style={{
                          width: 44,
                          height: 54,
                          borderRadius: 8,
                          overflow: 'hidden',
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {i.image ? (
                          <img src={i.image} alt={i.product_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <ShoppingBag size={16} color="#94a3b8" className="vfit-svg-visible" />
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, color: '#0f172a', fontSize: '0.85rem', lineHeight: 1.35 }}>
                          {i.product_name}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.15rem' }}>
                          Size {i.size} · {i.color} × {i.quantity}
                        </div>
                      </div>
                    </div>
                    <strong className="tabular-nums" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {formatMoney(i.subtotal)}
                    </strong>
                  </div>
                ))}
              </div>

              {!pending && (
                <div className="ds-field" style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                    <label htmlFor="checkout-voucher" className="ds-label" style={{ margin: 0 }}>
                      Mã giảm giá
                    </label>
                    {activeVouchers.length > 0 ? (
                      <button
                        type="button"
                        data-testid="open-voucher-picker-btn"
                        onClick={() => setVoucherModalOpen(true)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          background: 'transparent',
                          border: 'none',
                          color: '#2563eb',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        <Ticket size={13} className="vfit-svg-visible" />
                        <span>Chọn mã ({activeVouchers.length} khả dụng)</span>
                        <ChevronRight size={13} className="vfit-svg-visible" />
                      </button>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <input
                      id="checkout-voucher"
                      className="ds-input"
                      placeholder="Nhập mã voucher…"
                      value={voucherCode}
                      maxLength={50}
                      onChange={(event) => {
                        setVoucherCode(event.target.value);
                        if (!event.target.value.trim()) setAppliedVoucher('');
                      }}
                    />
                    <button
                      type="button"
                      className="ds-btn ds-btn--secondary ds-btn--sm"
                      disabled={previewLoading || !voucherCode.trim()}
                      onClick={applyVoucher}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      Áp dụng
                    </button>
                  </div>

                  {(appliedVoucher || appliedProductVouchers.length > 0) ? (
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                      {appliedProductVouchers.map((code) => (
                        <span
                          key={`pv-${code}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            padding: '0.2rem 0.5rem',
                            borderRadius: 7,
                            background: '#eff6ff',
                            border: '1px solid #bfdbfe',
                            color: '#1d4ed8',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                          }}
                        >
                          <Tag size={11} className="vfit-svg-visible" />
                          <span>{code}</span>
                          <button
                            type="button"
                            aria-label={`Gỡ mã ${code}`}
                            onClick={() => {
                              const next = appliedProductVouchers.filter((c) => c !== code);
                              setAppliedProductVouchers(next);
                              if (next.length === 0) sessionStorage.removeItem(PENDING_PRODUCT_VOUCHERS_KEY);
                            }}
                            style={{ background: 'none', border: 'none', color: '#1d4ed8', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                          >
                            <X size={11} className="vfit-svg-visible" />
                          </button>
                        </span>
                      ))}
                      {appliedVoucher ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            padding: '0.2rem 0.5rem',
                            borderRadius: 7,
                            background: '#f1f5f9',
                            border: '1px solid #cbd5e1',
                            color: '#0f172a',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                          }}
                        >
                          <Ticket size={11} className="vfit-svg-visible" />
                          <span>{appliedVoucher}</span>
                          <button
                            type="button"
                            aria-label={`Gỡ mã ${appliedVoucher}`}
                            onClick={() => {
                              setAppliedVoucher('');
                              setVoucherCode('');
                            }}
                            style={{ background: 'none', border: 'none', color: '#475569', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                          >
                            <X size={11} className="vfit-svg-visible" />
                          </button>
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <CheckoutVoucherModal
                    open={voucherModalOpen}
                    vouchers={activeVouchers}
                    productsInCheckout={selectedItems.map((it) => ({
                      product_id: it.product_id,
                      product_name: it.product_name,
                      subtotalNum: Number(parseMoney(it.subtotal)),
                    }))}
                    orderSubtotal={Number(parseMoney(selectedSubtotalStr))}
                    selectedOrderVoucher={appliedVoucher}
                    selectedProductVouchers={appliedProductVouchers}
                    onClose={() => setVoucherModalOpen(false)}
                    onApply={(ordCode, prodCodes) => {
                      setAppliedVoucher(ordCode);
                      setVoucherCode(ordCode);
                      setAppliedProductVouchers(prodCodes);
                      if (prodCodes.length > 0) {
                        sessionStorage.setItem(PENDING_PRODUCT_VOUCHERS_KEY, JSON.stringify(prodCodes));
                      } else {
                        sessionStorage.removeItem(PENDING_PRODUCT_VOUCHERS_KEY);
                      }
                    }}
                  />
                </div>
              )}

              {pending ? (
                <div className="ds-alert ds-alert--warning" style={{ marginBottom: '0.875rem' }}>
                  <span>
                    Yêu cầu đặt hàng trước đó chưa có kết quả rõ ràng. Hãy thử lại để kiểm tra cùng đơn hàng.
                  </span>
                </div>
              ) : null}

              {!pending ? (
                <>
                  <div className="cm-summary-rows">
                    <div className="cm-summary-row">
                      <span>Tạm tính</span>
                      <strong className="tabular-nums">
                        {formatMoney(preview?.subtotal ?? selectedSubtotalStr)}
                      </strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Phí giao hàng</span>
                      <strong className="tabular-nums">
                        {preview ? formatMoney(preview.shipping_fee) : '0 đ'}
                      </strong>
                    </div>
                    <div className="cm-summary-row">
                      <span>Giảm giá</span>
                      <strong className="tabular-nums">
                        {preview ? formatMoney(preview.discount_amount) : '0 đ'}
                      </strong>
                    </div>
                  </div>
                  <div className="cm-summary-total">
                    <span>Tổng cộng</span>
                    <span className="tabular-nums">
                      {formatMoney(preview?.total_amount ?? selectedSubtotalStr)}
                    </span>
                  </div>
                  {preview?.warnings.map((w, idx) => (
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
                    previewLoading ||
                    (!pending && (!preview || !addressId || preview.warnings.some((w) => w.code === 'PRICE_CHANGED')))
                  }
                  onClick={() => {
                    if (pending) {
                      void submit();
                    } else {
                      setConfirmSubmitOrder(true);
                    }
                  }}
                >
                  {busy
                    ? 'Đang xử lý…'
                    : pending
                      ? 'Thử lại yêu cầu đặt hàng'
                      : paymentMethod === 'online'
                        ? 'Thanh toán ngay qua PayOS'
                        : 'Xác nhận đặt hàng (COD)'}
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
          onOpenProductById={onOpenProductById}
          onBack={() => {
            setOrder(null);
            if (mode === 'checkout') navigate('orders');
          }}
          onRequestCancel={() => setConfirmCancelOrder(true)}
          onRetryPayOS={async (orderId) => {
            setBusy(true);
            try {
              showToast('Đang tạo cổng thanh toán PayOS…', 'info', 2500);
              const link = await payosApi.createLink(orderId);
              if (link.checkout_url) {
                window.location.href = link.checkout_url;
              }
            } catch (err) {
              showToast(errorText(err), 'error');
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmSubmitOrder}
        title={paymentMethod === 'online' ? 'Xác nhận thanh toán qua PayOS?' : 'Xác nhận đặt hàng COD?'}
        description={`Tổng thanh toán cho đơn hàng của bạn là ${preview ? formatMoney(preview.total_amount) : '0 đ'}. ${
          paymentMethod === 'online'
            ? 'Bạn sẽ được chuyển sang cổng thanh toán QR PayOS ngay sau khi xác nhận.'
            : 'Bạn sẽ thanh toán tiền mặt khi nhận hàng.'
        }`}
        confirmLabel={paymentMethod === 'online' ? 'Tiếp tục sang PayOS' : 'Đặt hàng ngay'}
        tone="primary"
        busy={busy}
        onCancel={() => setConfirmSubmitOrder(false)}
        onConfirm={() => {
          setConfirmSubmitOrder(false);
          void submit();
        }}
      />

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
  onRetryPayOS,
  onOpenProductById,
}: {
  order: OrderDetail;
  payments: PaymentAttempt[];
  busy: boolean;
  onBack: () => void;
  onRequestCancel: () => void;
  onRetryPayOS: (orderId: string) => Promise<void>;
  onOpenProductById?: (productId: string) => void;
}) {
  const a = order.shipping_address_snapshot;
  const isUnpaidOnline =
    order.payment_method === 'online' &&
    order.payment_status !== 'paid' &&
    order.order_status !== 'cancelled';
  const isPaidOnline = order.payment_method === 'online' && order.payment_status === 'paid';

  return (
    <div className="cm-main-col" style={{ gap: '1.15rem' }}>
      <div>
        <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={1.75} className="vfit-svg-visible" aria-hidden="true" />
          <span>Danh sách đơn hàng</span>
        </button>
      </div>

      {/* Clean Payment Status Banner for Online PayOS Orders */}
      {isUnpaidOnline ? (
        <div
          className="cm-panel"
          style={{
            borderColor: '#fde68a',
            background: 'linear-gradient(135deg, #fffbeb 0%, #ffffff 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: '#fef3c7',
                color: '#d97706',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertCircle size={22} className="vfit-svg-visible" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#92400e' }}>
                Đơn hàng chưa hoàn tất thanh toán PayOS
              </h3>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#78350f' }}>
                Đơn <strong>{order.order_number}</strong> đã được giữ chỗ. Bạn có thể thanh toán lại ngay qua QR PayOS hoặc thanh toán sau trong mục Hồ sơ → Đơn hàng.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="ds-btn ds-btn--primary ds-btn--sm"
            disabled={busy}
            onClick={() => void onRetryPayOS(order.id)}
          >
            <CreditCard size={15} className="vfit-svg-visible" />
            <span>{busy ? 'Đang mở PayOS…' : 'Thanh toán lại qua PayOS'}</span>
          </button>
        </div>
      ) : null}

      {isPaidOnline ? (
        <div
          className="cm-panel"
          style={{
            borderColor: '#a7f3d0',
            background: 'linear-gradient(135deg, #ecfdf5 0%, #ffffff 100%)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.85rem',
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: '#d1fae5',
              color: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={22} className="vfit-svg-visible" />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#065f46' }}>
              Thanh toán PayOS thành công!
            </h3>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#047857' }}>
              Cảm ơn bạn đã đặt hàng. Đơn <strong>{order.order_number}</strong> đã được xác nhận thanh toán.
            </p>
          </div>
        </div>
      ) : null}

      <div className="cm-panel">
        <div className="cm-order-card-head">
          <div>
            <h2 className="cm-order-number">Đơn {order.order_number}</h2>
            <p className="cm-order-meta">
              Đặt lúc {new Date(order.created_at).toLocaleString('vi-VN')} ·{' '}
              {order.payment_method === 'cod'
                ? 'Thanh toán khi nhận hàng (COD)'
                : order.payment_method === 'online'
                  ? 'Thanh toán online (PayOS)'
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

        <div className="cm-detail-grid" style={{ marginTop: '1.25rem', gap: '1.5rem' }}>
          <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <h3 style={{ margin: '0 0 0.85rem', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
              Sản phẩm trong đơn ({order.items.length})
            </h3>
            <div className="cm-checkout-mini-list">
              {order.items.map((i) => {
                const imgUrl = resolveOrderImg(i.product_image);
                return (
                  <div
                    className="cm-checkout-mini-row"
                    key={i.id}
                    style={{
                      padding: '0.65rem 0.75rem',
                      borderRadius: '9px',
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      marginBottom: '0.5rem',
                      alignItems: 'center',
                      gap: '0.75rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.65rem',
                        minWidth: 0,
                        flex: 1,
                        cursor: i.product_id && onOpenProductById ? 'pointer' : 'default',
                      }}
                      onClick={() => {
                        if (i.product_id) onOpenProductById?.(i.product_id);
                      }}
                      title={i.product_id ? 'Xem chi tiết sản phẩm' : undefined}
                    >
                      <div
                        style={{
                          width: 44,
                          height: 54,
                          borderRadius: 8,
                          overflow: 'hidden',
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {imgUrl ? (
                          <img src={imgUrl} alt={i.product_name_snapshot} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <ShoppingBag size={16} color="#94a3b8" className="vfit-svg-visible" />
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', whiteSpace: 'normal', color: '#0f172a', fontSize: '0.88rem' }}>
                          {i.product_name_snapshot}
                        </strong>
                        <span style={{ color: '#64748b', fontSize: '0.78rem' }}>
                          Size {i.size_snapshot} · {i.color_snapshot} × {i.quantity} ({formatMoney(i.unit_price)} / sp)
                        </span>
                      </div>
                    </div>
                    <strong className="tabular-nums" style={{ color: '#0f172a', whiteSpace: 'nowrap' }}>
                      {formatMoney(i.subtotal)}
                    </strong>
                  </div>
                );
              })}
            </div>

            <div className="cm-summary-rows" style={{ marginTop: '0.75rem' }}>
              <div className="cm-summary-row">
                <span>Tạm tính</span>
                <strong className="tabular-nums">{formatMoney(order.subtotal)}</strong>
              </div>
              <div className="cm-summary-row">
                <span>Phí giao hàng</span>
                <strong className="tabular-nums">{formatMoney(order.shipping_fee)}</strong>
              </div>
              <div className="cm-summary-row">
                <span>Giảm giá</span>
                <strong className="tabular-nums">{formatMoney(order.discount_amount)}</strong>
              </div>
            </div>
            {order.promotion_snapshot ? (
              <div style={{ marginTop: '0.65rem' }}>
                <OrderAppliedVouchers order={order} />
              </div>
            ) : null}
            <div className="cm-summary-total" style={{ marginTop: '0.65rem', paddingTop: '0.75rem', borderTop: '1px solid #cbd5e1' }}>
              <span>Tổng cộng</span>
              <span className="tabular-nums" style={{ color: '#0f172a' }}>{formatMoney(order.total_amount)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <h3 style={{ margin: '0 0 0.55rem', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
                Địa chỉ giao hàng
              </h3>
              <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: 1.6, color: '#475569' }}>
                <strong style={{ color: '#0f172a' }}>{a.recipient_name}</strong> · <span className="tabular-nums">{a.phone}</span>
                <br />
                {a.address_detail}, {a.ward}, {a.district}, {a.province}
              </p>
              {order.customer_note ? (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Ghi chú: {order.customer_note}
                </p>
              ) : null}
            </div>

            {order.history.length > 0 ? (
              <div style={{ padding: '1rem 1.15rem', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <h3 style={{ margin: '0 0 0.65rem', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a' }}>
                  Lịch sử trạng thái
                </h3>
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

            {['pending', 'confirmed', 'packing'].includes(order.order_status) &&
            order.payment_status !== 'paid' ? (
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

      {order.order_status !== 'pending' && order.order_status !== 'cancelled' ? (
        <>
          <ShipmentPanel key={order.id} orderId={order.id} orderStatus={order.order_status} />
          <ReturnPanel key={`return-${order.id}`} order={order} />
          <CustomerRefunds key={`refund-${order.id}`} orderId={order.id} />
        </>
      ) : null}
    </div>
  );
}
