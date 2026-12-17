// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cartApi } from './shoppingApi';
import { OrderApiError, ordersApi } from './ordersApi';
import { PaymentApiError, paymentsApi } from './paymentsApi';

vi.mock('./authService', () => ({ authService: { getStoredSession: () => ({ token: 'test-session' }) } }));

afterEach(() => vi.unstubAllGlobals());
describe('TC-CLIENT-32: commerce API requests', () => {
  it('TC-CRITICAL-CLIENT-01 looks up a refund using a private header and validates money', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ data:{ id:'r1', amount:'9007199254740993' }, error:null }), { status:200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data:null, error:{ code:'REFUND_NOT_FOUND', message:'Not found' } }), { status:404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data:{ id:'r2', amount:1000 }, error:null }), { status:200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await paymentsApi.refundByKey('p1', 'intent-private')).amount).toBe('9007199254740993');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('intent-private');
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('intent-private');
    await expect(paymentsApi.refundByKey('p1', 'missing')).rejects.toBeInstanceOf(PaymentApiError);
    await expect(paymentsApi.refundByKey('p1', 'bad')).rejects.toThrow();
  });
  it('sends authenticated cart item without client price', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { items: [], total: '0' }, error: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await cartApi.add('sku-1', 2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/api/v1/cart/items');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ variant_id: 'sku-1', quantity: 2 });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-session');
  });
  it('forwards idempotency key and exposes backend conflict', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'CONFLICT', message: 'Conflict' } }), { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ordersApi.create({ address_id: 'address' }, 'request-key')).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    const init = fetchMock.mock.calls[0][1];
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('request-key');
    expect(JSON.parse(init.body)).toEqual({ address_id: 'address' });
  });
  it('looks up orders by header without exposing the key in the URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { id: 'order-1' }, error: null }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await ordersApi.byIdempotencyKey('private-key')).id).toBe('order-1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/orders/by-idempotency-key');
    expect(url).not.toContain('private-key');
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('private-key');
  });
  it('rejects unsafe money and propagates a network failure', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ data: { subtotal: 9007199254740992 }, error: null }), { status: 200 })).mockRejectedValueOnce(new TypeError('network'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ordersApi.get('id')).rejects.toBeInstanceOf(OrderApiError);
    await expect(cartApi.get()).rejects.toThrow('network');
  });
  it('preserves exact decimal string above Number safe integer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { subtotal: '9007199254740993' }, error: null }), { status: 200 })));
    expect((await ordersApi.get('id')).subtotal).toBe('9007199254740993');
  });
  it('rejects malformed decimal money', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { subtotal: '1e9' }, error: null }), { status: 200 })));
    await expect(ordersApi.get('id')).rejects.toMatchObject({ code: 'INVALID_MONEY' });
  });
  it.each([401, 403, 404, 409, 422])('preserves error status %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'API_ERROR', message: 'Denied' } }), { status })));
    await expect(ordersApi.get('id')).rejects.toMatchObject({ status, code: 'API_ERROR' });
  });
  it('propagates an aborted request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError')));
    await expect(ordersApi.get('id')).rejects.toMatchObject({ name: 'AbortError' });
  });
});
