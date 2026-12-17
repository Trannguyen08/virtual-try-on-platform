// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CommercePage } from './CommercePage';
import { cartApi, addressesApi } from '../../api/shoppingApi';
import { OrderApiError, ordersApi } from '../../api/ordersApi';
import { ToastProvider } from '../../context/ToastContext';
import { ToastContainer } from '../../components/common/ToastContainer';

const renderWithToast = (ui: React.ReactElement) => render(<ToastProvider>{ui}<ToastContainer /></ToastProvider>);

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' }, isAuthenticated: true, isLoading: false }) }));
vi.mock('../../api/shoppingApi', () => ({ cartApi: { get: vi.fn(), update: vi.fn(), remove: vi.fn(), clear: vi.fn() }, addressesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), setDefault: vi.fn() } }));
vi.mock('../../api/ordersApi', async importOriginal => ({ ...(await importOriginal<typeof import('../../api/ordersApi')>()), ordersApi: { preview: vi.fn(), create: vi.fn(), byIdempotencyKey: vi.fn(), list: vi.fn(), get: vi.fn(), cancel: vi.fn() } }));
vi.mock('../../api/paymentsApi', () => ({ paymentsApi: { forOrder: vi.fn() } }));
const address = { id:'a1', recipient_name:'Test', phone:'0912345678', province:'T', district:'D', ward:'W', address_detail:'Street', is_default:true, created_at:'', updated_at:'' };
const item = { id:'i1', product_id:'p1', variant_id:'v1', sku:'SKU1', product_name:'Áo thử', size:'M', color:'Đen', image:'', quantity:1, unit_price:'9007199254740993', subtotal:'9007199254740993', added_unit_price:'9007199254740993', stock_quantity:2, warnings:[] };
const cart = { id:'cart', items:[item], total:'9007199254740993', currency:'VND' };
const preview = { items:[], shipping_address: address, subtotal:cart.total, shipping_fee:'0', discount_amount:'0', total_amount:cart.total, warnings:[], checkout_valid:true, cart_snapshot:'a'.repeat(64) };
const order = { id:'o1', order_number:'ORD1', order_status:'pending', payment_status:'unpaid', payment_method:'cod', payment_id:'pay1', subtotal:cart.total, shipping_fee:'0', discount_amount:'0', total_amount:cart.total, created_at:'2026-12-10T00:00:00Z', updated_at:'2026-12-10T00:00:00Z', shipping_address_snapshot:address, customer_note:null, items:[], history:[] };

async function confirmCodOrder() {
  const submit = await screen.findByRole('button', { name: 'Xác nhận đặt hàng (COD)' });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  fireEvent.click(await screen.findByRole('button', { name: 'Đặt hàng ngay' }));
}

beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear();
  vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('crypto', { randomUUID: () => 'unique-checkout-key', subtle: { digest: async (_algorithm: string, data: Uint8Array) => data.slice().buffer } });
  vi.mocked(cartApi.get).mockResolvedValue(cart as never);
  vi.mocked(addressesApi.list).mockResolvedValue([address]);
  vi.mocked(ordersApi.preview).mockResolvedValue(preview as never);
  vi.mocked(ordersApi.byIdempotencyKey).mockRejectedValue(new OrderApiError(404, 'ORDER_NOT_FOUND', 'Not found'));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('TC-WEB-44 commerce UI', () => {
  it('retains the voucher and note when retrying an uncertain order after remount', async () => {
    vi.mocked(ordersApi.preview).mockResolvedValue({ ...preview, promotion_snapshot: { code: 'SAVE' } } as never);
    vi.mocked(ordersApi.create).mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(order as never);
    const first = renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Mã giảm giá'), { target: { value: 'save' } });
    fireEvent.change(screen.getByLabelText(/Ghi chú giao hàng/), { target: { value: 'Please call' } });
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
    await waitFor(() => expect(ordersApi.preview).toHaveBeenCalledWith(expect.objectContaining({ address_id: 'a1', voucher_code: 'SAVE', selected_item_ids: ['i1'] })));
    await confirmCodOrder();
    await screen.findByText(/N\u1ebfu ch\u01b0a r\u00f5 k\u1ebft qu\u1ea3/);
    first.unmount();
    renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại yêu cầu đặt hàng' }));
    await screen.findByText(/Đặt hàng thành công/);
    expect(vi.mocked(ordersApi.create).mock.calls[0]).toEqual(vi.mocked(ordersApi.create).mock.calls[1]);
    expect(vi.mocked(ordersApi.create).mock.calls[1][0]).toMatchObject({ voucher_code: 'SAVE', customer_note: 'Please call' });
  });
  it('shows price warning and requires explicit acknowledgement before checkout', async () => {
    vi.mocked(cartApi.get).mockResolvedValue({ ...cart, items:[{ ...item, warnings:['PRICE_CHANGED'] }] } as never);
    vi.mocked(cartApi.update).mockResolvedValue(cart as never);
    renderWithToast(<CommercePage mode="cart" navigate={vi.fn()} />);
    expect(await screen.findByText(/Giá đã thay đổi/)).toBeTruthy();
    expect((screen.getByRole('button', { name:/Ti\u1ebfp t\u1ee5c thanh to\u00e1n/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name:'Xác nhận giá mới' }));
    await waitFor(() => expect(cartApi.update).toHaveBeenCalledWith('i1', 1));
    await waitFor(() => expect((screen.getByRole('button', { name:/Ti\u1ebfp t\u1ee5c thanh to\u00e1n/ }) as HTMLButtonElement).disabled).toBe(false));
  });
  it('reuses the same checkout key after a network failure and only shows success after response', async () => {
    vi.mocked(ordersApi.create).mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(order as never);
    renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    await confirmCodOrder();
    expect(await screen.findByText(/Nếu chưa rõ kết quả/)).toBeTruthy();
    expect(screen.queryByText(/Đặt hàng thành công/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name:'Thử lại yêu cầu đặt hàng' }));
    await screen.findByText(/Đặt hàng thành công/);
    expect(ordersApi.create).toHaveBeenCalledTimes(2);
    expect(vi.mocked(ordersApi.create).mock.calls[0][1]).toBe(vi.mocked(ordersApi.create).mock.calls[1][1]);
    expect(vi.mocked(ordersApi.create).mock.calls[0][0]).toEqual({
      address_id:'a1', cart_snapshot:'a'.repeat(64), payment_method:'cod', selected_item_ids:['i1'],
    });
  });
  it('blocks retry if the cart changed after an uncertain request', async () => {
    vi.mocked(ordersApi.create).mockRejectedValueOnce(new TypeError('network')).mockRejectedValueOnce(new OrderApiError(409, 'CART_CHANGED', 'Changed'));
    renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    await confirmCodOrder();
    await screen.findByText(/N\u1ebfu ch\u01b0a r\u00f5 k\u1ebft qu\u1ea3/);
    vi.mocked(cartApi.get).mockResolvedValue({ ...cart, items:[{ ...item, quantity:2 }] } as never);
    fireEvent.click(screen.getByRole('button', { name:'Thử lại yêu cầu đặt hàng' }));
    expect(await screen.findByText(/Giỏ hàng đã thay đổi. Vui lòng xem lại/)).toBeTruthy();
    expect(ordersApi.create).toHaveBeenCalledTimes(2);
  });
  it('restores an uncertain checkout after the component remounts', async () => {
    vi.mocked(ordersApi.create).mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(order as never);
    const first = renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    await confirmCodOrder();
    await screen.findByText(/N\u1ebfu ch\u01b0a r\u00f5 k\u1ebft qu\u1ea3/);
    first.unmount();
    renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name:'Thử lại yêu cầu đặt hàng' }));
    await screen.findByText(/Đặt hàng thành công/);
    expect(vi.mocked(ordersApi.create).mock.calls[0][1]).toBe(vi.mocked(ordersApi.create).mock.calls[1][1]);
  });
  it('recovers a committed order by key before attempting a new checkout', async () => {
    vi.mocked(ordersApi.create).mockRejectedValueOnce(new TypeError('response lost'));
    vi.mocked(ordersApi.byIdempotencyKey).mockResolvedValue(order as never);
    renderWithToast(<CommercePage mode="checkout" navigate={vi.fn()} />);
    await confirmCodOrder();
    await screen.findByText(/N\u1ebfu ch\u01b0a r\u00f5 k\u1ebft qu\u1ea3/);
    fireEvent.click(screen.getByRole('button', { name:'Thử lại yêu cầu đặt hàng' }));
    await screen.findByText(/Đơn hàng đã được ghi nhận/);
    expect(ordersApi.byIdempotencyKey).toHaveBeenCalledWith('unique-checkout-key');
    expect(ordersApi.create).toHaveBeenCalledTimes(1);
  });
});
