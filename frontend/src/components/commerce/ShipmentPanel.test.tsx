// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShipmentPanel } from './ShipmentPanel';
import { privateFetch } from '../../api/privateClient';

vi.mock('../../api/privateClient', () => ({ privateFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('TC-SHIP-UI-01 displays customer tracking without management controls', async () => {
  vi.mocked(privateFetch).mockResolvedValue({ ok: true, json: async () => ({ data: {
    id: 's1', carrier: 'Carrier', tracking_number: 'T1', shipping_fee: '1000', status: 'in_transit',
    events: [{ status: 'in_transit', note: null, created_at: '2026-12-13T00:00:00Z' }],
  }, error: null }) } as Response);
  render(<ShipmentPanel orderId="o1" orderStatus="shipping" />);
  expect(await screen.findByText('T1', { selector: 'code' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đã giao' })).toBeNull();
});

it('TC-SHIP-UI-02 sends a manual delivery failure event as admin', async () => {
  const shipment = { id:'s1', carrier:'Carrier', tracking_number:'T1', shipping_fee:'1000', status:'in_transit', events:[] };
  vi.mocked(privateFetch).mockResolvedValueOnce({ ok:true, json:async () => ({ data:shipment, error:null }) } as Response)
    .mockResolvedValueOnce({ ok:true, json:async () => ({ data:{ ...shipment, status:'delivery_failed' }, error:null }) } as Response);
  render(<ShipmentPanel orderId="o1" orderStatus="shipping" admin canWrite />);
  fireEvent.click(await screen.findByRole('button', { name:'Giao không thành công' }));
  await waitFor(() => expect(privateFetch).toHaveBeenCalledTimes(2));
  expect(vi.mocked(privateFetch).mock.calls[1][1]?.body).toContain('delivery_failed');
  expect(await screen.findByText('Giao không thành công', { selector: '.adm-tag' })).toBeTruthy();
});
