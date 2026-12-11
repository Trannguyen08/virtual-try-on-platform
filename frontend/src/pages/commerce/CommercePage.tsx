import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Address, AddressInput, addressesApi, Cart, cartApi } from '../../api/shoppingApi';
import { CheckoutPreviewResponse, OrderDetail, OrderStatus, ordersApi } from '../../api/ordersApi';
import { PaymentAttempt, paymentsApi } from '../../api/paymentsApi';
import { formatMoney } from '../../api/money';
import { useAuth } from '../../hooks/useAuth';
import '../../styles/commerce.css';

type Mode = 'cart' | 'checkout' | 'orders';
type Props = { mode: Mode; navigate: (mode: Mode | 'catalog' | 'auth') => void };
type Pending = { userId: string; addressId: string; key: string; cartDigest: string };
const pendingKey = 'vfit-checkout-pending-v1';
const emptyAddress: AddressInput = { recipient_name: '', phone: '', province: '', district: '', ward: '', address_detail: '', is_default: false };
const statuses: { value: OrderStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' }, { value: 'pending', label: 'Chờ xác nhận' }, { value: 'confirmed', label: 'Đã xác nhận' },
  { value: 'packing', label: 'Đang đóng gói' }, { value: 'shipping', label: 'Đang giao' }, { value: 'delivered', label: 'Đã giao' }, { value: 'cancelled', label: 'Đã hủy' },
];
const statusLabel = (status: string) => statuses.find(s => s.value === status)?.label || status;
const paymentLabel = (status: string) => ({ unpaid: 'Chưa thanh toán', pending: 'Đang xử lý', paid: 'Đã thanh toán', succeeded: 'Đã xác nhận', failed: 'Không thành công', expired: 'Hết hạn', cancelled: 'Đã hủy', requires_reconciliation: 'Đang đối soát', late_success_exception: 'Cần hỗ trợ' } as Record<string, string>)[status] || status;
function readPending(userId: string): Pending | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(`${pendingKey}:${userId}`) || 'null') as Pending | null;
    return data && data.userId === userId && data.addressId && data.key ? data : null;
  } catch { return null; }
}
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Không thể tải dữ liệu. Vui lòng thử lại.';
async function cartDigest(cart: Cart): Promise<string> {
  const items = cart.items.map(i => [i.id, i.variant_id, i.quantity, i.unit_price, i.added_unit_price])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(items)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const CommercePage: React.FC<Props> = ({ mode, navigate }) => {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [form, setForm] = useState<AddressInput>(emptyAddress);
  const [editing, setEditing] = useState<string | null>(null);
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

  const loadCart = useCallback(async () => { setCart(await cartApi.get()); }, []);
  const loadAddresses = useCallback(async () => {
    const rows = await addressesApi.list(); setAddresses(rows);
    setAddressId(old => rows.some(a => a.id === old) ? old : rows.find(a => a.is_default)?.id || rows[0]?.id || '');
  }, []);
  const loadOrders = useCallback(async () => {
    const result = await ordersApi.list({ page, page_size: 10, ...(filter ? { status: filter } : {}) });
    setOrders(result.items); setTotal(result.total);
  }, [page, filter]);
  const showOrder = async (id: string) => {
    setBusy(true); setError('');
    try { const [data, attempts] = await Promise.all([ordersApi.get(id), paymentsApi.forOrder(id)]); setOrder(data); setPayments(attempts); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    let active = true;
    setError(''); setLoading(true); setOrder(null); setPreview(null);
    const saved = readPending(user.id);
    setPending(saved);
    if (saved) setAddressId(saved.addressId);
    const action = mode === 'orders' ? loadOrders() : mode === 'checkout' ? Promise.all([loadCart(), loadAddresses()]) : loadCart();
    action.catch(e => { if (active) setError(errorText(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mode, isAuthenticated, user?.id, loadCart, loadAddresses, loadOrders]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const changeQuantity = (id: string, quantity: number) => run(async () => {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) throw new Error('Số lượng phải là số nguyên từ 1 đến 1.000.000.');
    setCart(await cartApi.update(id, quantity)); setPreview(null);
  });
  const saveAddress = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!/^(0[35789]\d{8}|\+84[35789]\d{8})$/.test(form.phone)) throw new Error('Số điện thoại di động Việt Nam không hợp lệ.');
      const saved = editing ? await addressesApi.update(editing, form) : await addressesApi.create(form);
      await loadAddresses(); setAddressId(saved.id); setForm(emptyAddress); setEditing(null); setPreview(null); setNotice('Đã lưu địa chỉ.');
    });
  };
  const getPreview = () => run(async () => {
    if (!addressId) throw new Error('Vui lòng chọn địa chỉ giao hàng.');
    const data = await ordersApi.preview({ address_id: addressId }); setPreview(data);
  });
  const submit = async () => {
    if (!user || submitLock.current) return;
    if (!pending && (!preview || !addressId)) { setError('Vui lòng xem lại đơn hàng trước khi xác nhận.'); return; }
    submitLock.current = true; setBusy(true); setError('');
    try {
      let request = pending;
      if (!request) {
        if (!cart) throw new Error('Không thể xác nhận giỏ hàng.');
        const fresh = await cartApi.get();
        const expected = await cartDigest(cart);
        if (await cartDigest(fresh) !== expected) { setCart(fresh); setPreview(null); throw new Error('Giỏ hàng đã thay đổi. Vui lòng xem lại đơn hàng.'); }
        request = { userId: user.id, addressId, key: crypto.randomUUID(), cartDigest: expected };
        // Persist before the network request: a lost response must retry with the same key.
        sessionStorage.setItem(`${pendingKey}:${user.id}`, JSON.stringify(request)); setPending(request);
      } else {
        const fresh = await cartApi.get();
        if (fresh.items.length && (!request.cartDigest || await cartDigest(fresh) !== request.cartDigest)) {
          throw new Error('Giỏ hàng đã thay đổi trong khi đơn chưa rõ kết quả. Vui lòng kiểm tra đơn hàng hoặc liên hệ hỗ trợ trước khi thử lại.');
        }
      }
      const result = await ordersApi.create({ address_id: request.addressId }, request.key);
      sessionStorage.removeItem(`${pendingKey}:${user.id}`); setPending(null); setOrder(result); setPayments([]); setNotice('Đặt hàng thành công. Thanh toán khi nhận hàng.');
    } catch (e) { setError(`${errorText(e)} Nếu chưa rõ kết quả, hãy thử lại bằng nút bên dưới; hệ thống giữ cùng mã yêu cầu.`); }
    finally { submitLock.current = false; setBusy(false); }
  };
  if (authLoading) return <section className="commerce-page" role="status">Đang kiểm tra đăng nhập…</section>;
  if (!isAuthenticated || !user) return <section className="commerce-page"><h1>Vui lòng đăng nhập</h1><p>Đăng nhập để xem giỏ hàng và đơn hàng của bạn.</p><button onClick={() => navigate('auth')}>Đăng nhập</button></section>;
  const blocked = !cart?.items.length || cart.items.some(i => i.warnings.some(w => ['PRICE_CHANGED', 'INACTIVE', 'INSUFFICIENT_STOCK'].includes(w)));
  return <section className="commerce-page">
    <div className="commerce-heading"><div><p className="commerce-eyebrow">AI TRY-ON / CỬA HÀNG</p><h1>{mode === 'cart' ? 'Giỏ hàng' : mode === 'checkout' ? 'Thanh toán' : 'Đơn hàng của tôi'}</h1></div><nav aria-label="Điều hướng mua hàng"><button onClick={() => navigate('catalog')}>Tiếp tục mua sắm</button><button onClick={() => navigate('cart')}>Giỏ hàng</button><button onClick={() => navigate('orders')}>Đơn hàng</button></nav></div>
    {error && <p className="commerce-alert" role="alert">{error}</p>}{notice && <p className="commerce-success" role="status">{notice}</p>}
    {loading && <p role="status">Đang tải…</p>}
    {!loading && mode === 'cart' && <>
      {pending && <p className="commerce-warning">Đơn hàng trước chưa có kết quả rõ ràng. Hãy quay lại bước thanh toán để kiểm tra trước khi sửa giỏ.</p>}
      {!cart?.items.length ? <div className="commerce-card"><h2>Giỏ hàng đang trống</h2>{pending ? <button onClick={() => navigate('checkout')}>Kiểm tra yêu cầu đặt hàng</button> : <p>Hãy chọn sản phẩm trong bộ sưu tập.</p>}</div> : <div className="commerce-grid"><div>{cart.items.map(item => <article className="commerce-card commerce-item" key={item.id}>
        {item.image && <img src={item.image} alt="" />}<div><h2>{item.product_name}</h2><p>SKU {item.sku} · {item.size} · {item.color}</p><p>{formatMoney(item.unit_price)} / sản phẩm</p><strong>{formatMoney(item.subtotal)}</strong>
        {item.warnings.map(w => <p className="commerce-warning" key={w}>{({ PRICE_CHANGED: 'Giá đã thay đổi. Vui lòng xác nhận giá mới.', STOCK_CHANGED: 'Tồn kho đã thay đổi.', INACTIVE: 'Sản phẩm hiện không khả dụng.', INSUFFICIENT_STOCK: 'Số lượng vượt quá tồn kho.' } as Record<string, string>)[w]}</p>)}
        <div className="commerce-actions"><button disabled={busy || !!pending || item.quantity <= 1 || item.warnings.includes('PRICE_CHANGED')} aria-label={`Giảm số lượng ${item.product_name}`} onClick={() => changeQuantity(item.id, item.quantity - 1)}>−</button><label>Số lượng <input type="number" min="1" max="1000000" disabled={busy || !!pending || item.warnings.includes('PRICE_CHANGED')} defaultValue={item.quantity} key={`${item.id}-${item.quantity}`} onBlur={e => { const value = Number(e.currentTarget.value); e.currentTarget.value = String(item.quantity); if (value !== item.quantity) void changeQuantity(item.id, value); }} /></label><button disabled={busy || !!pending || item.warnings.includes('PRICE_CHANGED')} aria-label={`Tăng số lượng ${item.product_name}`} onClick={() => changeQuantity(item.id, item.quantity + 1)}>+</button><button disabled={busy || !!pending} onClick={() => void run(async () => setCart(await cartApi.remove(item.id)))}>Xóa</button></div>
        {item.warnings.includes('PRICE_CHANGED') && <button disabled={busy || !!pending} onClick={() => changeQuantity(item.id, item.quantity)}>Xác nhận giá mới</button>}</div></article>)}</div>
        <aside className="commerce-card"><h2>Tạm tính</h2><strong>{formatMoney(cart.total)}</strong><p>Phí giao hàng được tính ở bước tiếp theo.</p><button disabled={busy || (blocked && !pending)} onClick={() => navigate('checkout')}>{pending ? 'Kiểm tra yêu cầu đặt hàng' : 'Tiếp tục thanh toán'}</button><button disabled={busy || !!pending} onClick={() => { if (window.confirm('Xóa tất cả sản phẩm trong giỏ hàng?')) void run(async () => setCart(await cartApi.clear())); }}>Xóa giỏ hàng</button></aside></div>}
    </>}
    {!loading && mode === 'checkout' && !order && <div className="commerce-grid"><div>
      <div className="commerce-card"><h2>Địa chỉ giao hàng</h2>{addresses.map(a => <div className="commerce-address" key={a.id}><label><input type="radio" name="address" checked={addressId === a.id} disabled={!!pending} onChange={() => { setAddressId(a.id); setPreview(null); }} /> <strong>{a.recipient_name}</strong> · {a.phone} {a.is_default && '(Mặc định)'}<br />{a.address_detail}, {a.ward}, {a.district}, {a.province}</label><div><button disabled={busy || !!pending} onClick={() => { setForm({ recipient_name:a.recipient_name, phone:a.phone, province:a.province, district:a.district, ward:a.ward, address_detail:a.address_detail, is_default:a.is_default }); setEditing(a.id); }}>Sửa</button><button disabled={busy || !!pending || a.is_default} onClick={() => void run(async () => { await addressesApi.setDefault(a.id); await loadAddresses(); })}>Đặt mặc định</button></div></div>)}
      {!pending && <form className="commerce-form" onSubmit={saveAddress}><h3>{editing ? 'Sửa địa chỉ' : 'Thêm địa chỉ'}</h3>{([['recipient_name','Người nhận'],['phone','Số điện thoại'],['province','Tỉnh / thành phố'],['district','Quận / huyện'],['ward','Phường / xã'],['address_detail','Địa chỉ chi tiết']] as const).map(([key,label]) => <label key={key}>{label}<input required value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></label>)}<label><input type="checkbox" checked={form.is_default} onChange={e => setForm({ ...form, is_default:e.target.checked })} /> Đặt làm mặc định</label><button disabled={busy} type="submit">{editing ? 'Lưu thay đổi' : 'Thêm địa chỉ'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(emptyAddress); }}>Hủy sửa</button>}</form>}</div>
      <div className="commerce-card"><h2>Phương thức thanh toán</h2><label><input type="radio" checked readOnly /> Thanh toán khi nhận hàng</label><p>Bạn thanh toán khi nhận sản phẩm.</p></div>
    </div><aside className="commerce-card"><h2>Đơn hàng</h2>{cart?.items.map(i => <p key={i.id}>{i.product_name} · {i.size} · {i.color} × {i.quantity}<br /><strong>{formatMoney(i.subtotal)}</strong></p>)}
      {pending ? <p className="commerce-warning">Yêu cầu đặt hàng trước đó chưa có kết quả rõ ràng. Hãy thử lại để kiểm tra cùng đơn hàng.</p> : <button disabled={busy || blocked || !addressId} onClick={getPreview}>Xem lại đơn hàng</button>}
      {preview && !pending && <><p>Tạm tính: {formatMoney(preview.subtotal)}</p><p>Phí giao hàng: {formatMoney(preview.shipping_fee)}</p><p>Giảm giá: {formatMoney(preview.discount_amount)}</p><strong>Tổng cộng: {formatMoney(preview.total_amount)}</strong>{preview.warnings.map((w,i) => <p className="commerce-warning" key={`${w.variant_id}-${i}`}>{w.code === 'PRICE_CHANGED' ? 'Giá đã thay đổi, vui lòng quay lại giỏ hàng.' : 'Tồn kho đã thay đổi, vui lòng kiểm tra.'}</p>)}</>}
      <button disabled={busy || (!pending && (!preview || preview.warnings.some(w => w.code === 'PRICE_CHANGED')))} onClick={() => { if (pending || window.confirm(`Xác nhận đặt hàng với tổng ${preview ? formatMoney(preview.total_amount) : ''}?`)) void submit(); }}>{busy ? 'Đang xử lý…' : pending ? 'Thử lại yêu cầu đặt hàng' : 'Xác nhận đặt hàng'}</button>
    </aside></div>}
    {!loading && mode === 'orders' && !order && <><div className="commerce-actions"><label>Trạng thái <select value={filter} onChange={e => { setFilter(e.target.value as OrderStatus | ''); setPage(1); }}>{statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label><button disabled={busy} onClick={() => void run(loadOrders)}>Làm mới</button></div>{orders.length === 0 ? <p>Chưa có đơn hàng phù hợp.</p> : orders.map(item => <article className="commerce-card" key={item.id}><h2>{item.order_number}</h2><p>{new Date(item.created_at).toLocaleString('vi-VN')} · {statusLabel(item.order_status)}</p><p>{item.items.length} sản phẩm · {item.payment_method === 'cod' ? 'Thanh toán khi nhận hàng' : item.payment_method || 'Chưa xác định'} · {paymentLabel(item.payment_status)}</p><strong>{formatMoney(item.total_amount)}</strong><div><button disabled={busy} onClick={() => void showOrder(item.id)}>Xem chi tiết</button></div></article>)}<div className="commerce-actions"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button><span>Trang {page}</span><button disabled={page * 10 >= total} onClick={() => setPage(page + 1)}>Trang sau</button></div></>}
    {order && <OrderDetails order={order} payments={payments} busy={busy} onBack={() => { setOrder(null); if (mode === 'checkout') navigate('orders'); }} onCancel={() => { if (window.confirm('Bạn muốn hủy đơn hàng này?')) void run(async () => { const updated = await ordersApi.cancel(order.id); setOrder(updated); setNotice('Đã hủy đơn hàng.'); }); }} />}
  </section>;
};

function OrderDetails({ order, payments, busy, onBack, onCancel }: { order: OrderDetail; payments: PaymentAttempt[]; busy: boolean; onBack: () => void; onCancel: () => void }) {
  const a = order.shipping_address_snapshot;
  return <div className="commerce-card"><button onClick={onBack}>← Danh sách đơn hàng</button><h2>Đơn {order.order_number}</h2><p>{new Date(order.created_at).toLocaleString('vi-VN')} · {statusLabel(order.order_status)}</p><p>{order.payment_method === 'cod' ? 'Thanh toán khi nhận hàng' : order.payment_method || 'Chưa xác định'} · {paymentLabel(order.payment_status)}</p>
    {order.items.map(i => <p key={i.id}><strong>{i.product_name_snapshot}</strong> · SKU {i.sku_snapshot} · {i.size_snapshot} · {i.color_snapshot} × {i.quantity}<br />{formatMoney(i.unit_price)} / sản phẩm · {formatMoney(i.subtotal)}</p>)}<p>Tạm tính: {formatMoney(order.subtotal)} · Giao hàng: {formatMoney(order.shipping_fee)} · Giảm giá: {formatMoney(order.discount_amount)}</p><h3>Tổng cộng: {formatMoney(order.total_amount)}</h3><h3>Giao đến</h3><p>{a.recipient_name} · {a.phone}<br />{a.address_detail}, {a.ward}, {a.district}, {a.province}</p>{order.customer_note && <p>Ghi chú: {order.customer_note}</p>}
    <h3>Lịch sử đơn hàng</h3>{order.history.map((h,i) => <p key={`${h.created_at}-${i}`}>{new Date(h.created_at).toLocaleString('vi-VN')} · {statusLabel(h.new_status)}</p>)}
    {payments.length > 0 && <><h3>Lịch sử thanh toán</h3>{payments.map(p => <p key={p.id}>{paymentLabel(p.status)} · {formatMoney(p.amount)} · {new Date(p.created_at).toLocaleString('vi-VN')} {p.transaction_reference && `· …${p.transaction_reference.slice(-6)}`}</p>)}</>}
    {order.order_status === 'pending' && <button disabled={busy} onClick={onCancel}>Hủy đơn hàng</button>}
  </div>;
}
