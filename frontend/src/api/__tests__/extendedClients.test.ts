// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressesApi, cartApi } from '../shoppingApi';
import { ordersApi, OrderApiError } from '../ordersApi';
import { getVariants, paymentsApi, PaymentApiError } from '../paymentsApi';
import { payosApi } from '../payosApi';
import { reviewsApi } from '../reviewsApi';
import { tryonApi } from '../tryonApi';
import { favoriteStorage } from '../../services/favoriteStorage';

vi.mock('../authService', () => ({
  authService: { getStoredSession: () => ({ token: 'unit-test-jwt' }) },
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  favoriteStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TC-FE-COV-01: shoppingApi (cart & addresses)', () => {
  it('handles full cart CRUD and normalizes relative API image paths', async () => {
    const sampleCart = {
      id: 'cart-1',
      total: '398000',
      currency: 'VND',
      items: [
        {
          id: 'item-1',
          product_id: 'coolmate-compact-tee',
          variant_id: 'var-1',
          sku: 'CM-M',
          product_name: 'Compact Tee',
          size: 'M',
          color: 'Black',
          image: '/api/v1/products/images/abc.png',
          quantity: 2,
          unit_price: '199000',
          subtotal: '398000',
          added_unit_price: '199000',
          stock_quantity: 10,
          warnings: [],
        },
      ],
    };
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ data: structuredClone(sampleCart), error: null })));
    vi.stubGlobal('fetch', fetchMock);

    const loaded = await cartApi.get();
    expect(loaded.items[0].image).toContain('/api/v1/products/images/abc.png');
    expect(loaded.items[0].image.startsWith('http')).toBe(true);

    await cartApi.update('item-1', 3);
    await cartApi.remove('item-1');
    await cartApi.clear();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('handles address CRUD and surfaces backend errors', async () => {
    const addr = {
      id: 'addr-1',
      recipient_name: 'Nguyen Van A',
      phone: '0912345678',
      province: 'HCM',
      district: 'Q1',
      ward: 'Ben Nghe',
      address_detail: '123 Le Loi',
      is_default: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [addr], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: addr, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: addr, error: null }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: addr, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { deleted: true }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: addr, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'BAD_REQ', message: 'Invalid phone' } }, 422));
    vi.stubGlobal('fetch', fetchMock);

    expect(await addressesApi.list()).toHaveLength(1);
    expect((await addressesApi.get('addr-1')).id).toBe('addr-1');
    await addressesApi.create(addr);
    await addressesApi.update('addr-1', addr);
    expect((await addressesApi.remove('addr-1')).deleted).toBe(true);
    await addressesApi.setDefault('addr-1');
    await expect(addressesApi.get('bad')).rejects.toThrow('Invalid phone');
  });
});

describe('TC-FE-COV-02: ordersApi full client coverage', () => {
  it('covers preview, list, get, history, cancel, admin operations, and invalid money error', async () => {
    const order = {
      id: 'ord-1',
      order_number: 'ORD-001',
      order_status: 'pending',
      payment_status: 'unpaid',
      payment_method: 'cod',
      payment_id: null,
      subtotal: '200000',
      shipping_fee: '0',
      discount_amount: '0',
      total_amount: '200000',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      items: [],
      history: [],
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { items: [], subtotal: '200000', shipping_fee: '0', discount_amount: '0', total_amount: '200000', warnings: [], checkout_valid: true, cart_snapshot: 'abc' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [order], total: 1, page: 1, page_size: 20 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: order, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...order, order_status: 'cancelled' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [order], total: 1, page: 1, page_size: 20 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: order, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: order, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...order, order_status: 'confirmed' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { ...order, total_amount: 'not-money' }, error: null }));
    vi.stubGlobal('fetch', fetchMock);

    expect((await ordersApi.preview({ address_id: 'a1' })).checkout_valid).toBe(true);
    expect((await ordersApi.list({ status: 'pending', page: 1, page_size: 20 })).total).toBe(1);
    expect((await ordersApi.get('ord-1')).id).toBe('ord-1');
    expect(await ordersApi.history('ord-1')).toEqual([]);
    expect((await ordersApi.cancel('ord-1', 'Changed mind')).order_status).toBe('cancelled');
    expect((await ordersApi.adminList({ page: 1, status: 'pending' })).total).toBe(1);
    expect((await ordersApi.adminGet('ord-1')).id).toBe('ord-1');
    expect(await ordersApi.adminHistory('ord-1')).toEqual([]);
    await ordersApi.adminConfirmCod('pay-1', 'Received cash');
    expect((await ordersApi.adminUpdateStatus('ord-1', 'confirmed', 'OK')).order_status).toBe('confirmed');
    await expect(ordersApi.get('ord-bad')).rejects.toBeInstanceOf(OrderApiError);
  });
});

describe('TC-FE-COV-03: paymentsApi & payosApi full coverage', () => {
  it('covers all paymentsApi methods and error handling', async () => {
    const refund = { id: 'ref-1', amount: '100000', currency: 'VND', status: 'pending_external', reason: 'Damaged', created_at: '2026-01-01T00:00:00Z' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'v1', size: 'M', color: 'Black', sku: 'SKU1', price: '199000', available: true, stock_quantity: 5 }], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: refund, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [refund], total: 1, page: 1, page_size: 20 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { refund, events: [], evidence: null, return_request: null }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { refund, evidence_status: 'manual_recorded_unverified' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'ref-1', amount: '100000', currency: 'VND', status: 'approved', created_at: '2026-01-01T00:00:00Z' }], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'p1', order_id: 'o1', provider: 'cod', payment_method: 'cod', status: 'paid', amount: '100000', currency: 'VND', transaction_reference: null, created_at: '2026-01-01T00:00:00Z' }], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'ev-1', old_status: 'pending', new_status: 'paid', reason: 'ok', created_at: '2026-01-01T00:00:00Z' }], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [refund], error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [{ id: 'p1', amount: '100000' }], total: 1, page: 1, page_size: 20 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: refund, error: null }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'ERR', message: 'Failed post' } }, 400));
    vi.stubGlobal('fetch', fetchMock);

    expect(await getVariants('prod-1')).toHaveLength(1);
    expect((await paymentsApi.transitionRefund('ref-1', 'approved', 'OK', 'k1')).id).toBe('ref-1');
    expect((await paymentsApi.adminListRefunds({ status: 'approved', order_number: 'ORD1', date_from: '2026-01-01', date_to: '2026-12-31', page: 1, page_size: 10 })).total).toBe(1);
    expect((await paymentsApi.refundEvents('ref-1')).refund.id).toBe('ref-1');
    expect((await paymentsApi.recordManualEvidence('ref-1', 'REF123456789', '2026-01-01T00:00:00Z', 'k2')).evidence_status).toBe('manual_recorded_unverified');
    expect(await paymentsApi.customerRefunds('o1')).toHaveLength(1);
    expect(await paymentsApi.forOrder('o1')).toHaveLength(1);
    expect(await paymentsApi.events('p1')).toHaveLength(1);
    expect(await paymentsApi.refunds('p1')).toHaveLength(1);
    expect((await paymentsApi.reconciliation(1, 20)).total).toBe(1);
    expect((await paymentsApi.createRefund('p1', '100000', 'Damaged', 'k3')).id).toBe('ref-1');
    await expect(paymentsApi.createRefund('p1', '100000', 'Damaged', 'k4')).rejects.toBeInstanceOf(PaymentApiError);
  });

  it('covers payosApi createLink, verifyOrder, and error path', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { payment_id: 'p1', order_id: 'o1', order_code: 123, amount: 100000, checkout_url: 'https://pay.example' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { order_id: 'o1', order_number: 'ORD1', order_status: 'confirmed', payment_status: 'paid', payos_status: 'PAID' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'PAYOS_ERR', message: 'Gateway down' } }, 502));
    vi.stubGlobal('fetch', fetchMock);

    expect((await payosApi.createLink('o1')).checkout_url).toBe('https://pay.example');
    expect((await payosApi.verifyOrder('o1')).payos_status).toBe('PAID');
    await expect(payosApi.verifyOrder('o2')).rejects.toThrow('Gateway down');
  });
});

describe('TC-FE-COV-04: reviewsApi full coverage', () => {
  it('covers public list, create, mine, admin moderation, and error handling', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { items: [], total: 0, page: 1, page_size: 5, total_pages: 1, average_rating: 0, total_reviews: 0, rating_counts: {} }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'rev-1', rating: 5, comment: 'Great' }, error: null }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [], total: 0, page: 1, page_size: 10, total_pages: 1 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { items: [], total: 0, page: 1, page_size: 10, total_pages: 1 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'rev-1', is_hidden: true }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { deleted: true, id: 'rev-1' }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'NOT_FOUND', message: 'Review missing' } }, 404));
    vi.stubGlobal('fetch', fetchMock);

    expect((await reviewsApi.listByProduct('p1', { rating: 5, page: 1, page_size: 5 })).total).toBe(0);
    expect((await reviewsApi.create({ product_id: 'p1', order_id: 'o1', rating: 5, comment: 'Great' })).id).toBe('rev-1');
    expect((await reviewsApi.listMine(1, 10)).total).toBe(0);
    expect((await reviewsApi.adminList({ search: 'tee', rating: 5, product_id: 'p1', user_id: 'u1', page: 1, page_size: 10 })).total).toBe(0);
    expect((await reviewsApi.adminSetHidden('rev-1', true)).is_hidden).toBe(true);
    expect((await reviewsApi.adminDelete('rev-1')).deleted).toBe(true);
    await expect(reviewsApi.adminDelete('missing')).rejects.toThrow('Review missing');
  });
});

describe('TC-FE-COV-05: tryonApi analyze & fitAndPoll', () => {
  it('analyzes body image and polls running -> completed job', async () => {
    vi.useFakeTimers();
    const fitResult = {
      source: 'mock',
      method: 'mock',
      notes: [],
      body_id: 'b1',
      garment_id: 'g1',
      size: 'M',
      recommendation: { source: 'mock', method: 'mock', size: 'M', confidence: null, notes: [] },
      overall: { source: 'mock', method: 'mock', score: null, label: 'good', confidence: null },
      regions: [],
      assets: { body_mesh: null, garment_mesh: null, tryon_mesh: null },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { body_id: 'b1', source: 'mock', method: 'mock', notes: [], measurements: { height_cm: 170, chest_cm: 92, waist_cm: 78, hip_cm: 94, shoulder_width_cm: 43 }, confidence: null, mesh: null }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { job_id: 'job-1', status: 'pending', result: null, error: null }, error: null }, 202))
      .mockResolvedValueOnce(jsonResponse({ data: { job_id: 'job-1', status: 'running', result: null, error: null }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { job_id: 'job-1', status: 'completed', result: fitResult, error: null }, error: null }));
    vi.stubGlobal('fetch', fetchMock);

    const body = await tryonApi.analyze(new Blob(['img'], { type: 'image/png' }), 170);
    expect(body.body_id).toBe('b1');

    const progress = vi.fn();
    const pollPromise = tryonApi.fitAndPoll('b1', 'g1', 'M', progress);
    await vi.advanceTimersByTimeAsync(2000);
    const result = await pollPromise;
    expect(result.size).toBe('M');
    expect(progress).toHaveBeenCalledTimes(2);
  });

  it('throws cleanly on failed job and HTTP error', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'BAD_IMAGE', message: 'Invalid image' } }, 400))
      .mockResolvedValueOnce(jsonResponse({ data: { job_id: 'job-2', status: 'pending', result: null, error: null }, error: null }, 202))
      .mockResolvedValueOnce(jsonResponse({ data: { job_id: 'job-2', status: 'failed', result: null, error: { code: 'FAIL', message: 'Sim failed' } }, error: null }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(tryonApi.analyze(new Blob(['bad']), 170)).rejects.toThrow('Invalid image');

    const failedPromise = tryonApi.fitAndPoll('b1', 'g1', 'M');
    const expectation = expect(failedPromise).rejects.toThrow('Sim failed');
    await vi.advanceTimersByTimeAsync(1000);
    await expectation;
  });
});

describe('TC-FE-COV-06: favoriteStorage sync & optimistic toggles', () => {
  it('syncs, toggles, subscribes, and rolls back on failure', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { product_ids: ['p1'], count: 1 }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { product_ids: ['p1', 'p2'], count: 2, is_favorite: true }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: { product_ids: ['p1'], count: 1, is_favorite: false }, error: null }))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'UNAUTH', message: 'Login required' } }, 401))
      .mockResolvedValueOnce(jsonResponse({ data: null, error: { code: 'UNAUTH', message: 'Login required' } }, 401));
    vi.stubGlobal('fetch', fetchMock);

    const listener = vi.fn();
    const unsub = favoriteStorage.subscribe(listener);

    expect(await favoriteStorage.syncFromServer()).toEqual(['p1']);
    expect(favoriteStorage.isFavorite('p1')).toBe(true);
    expect(favoriteStorage.getFavorites()).toEqual(['p1']);

    expect(await favoriteStorage.toggleFavoriteAsync('p2')).toBe(true);
    favoriteStorage.addFavorite('p2');
    favoriteStorage.removeFavorite('p2');
    await Promise.resolve();

    await expect(favoriteStorage.toggleFavoriteAsync('p3')).rejects.toThrow('Login required');
    expect(await favoriteStorage.syncFromServer()).toEqual([]);
    expect(listener).toHaveBeenCalled();
    unsub();
  });
});
