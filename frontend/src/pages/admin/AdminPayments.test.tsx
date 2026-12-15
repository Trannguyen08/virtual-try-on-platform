// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdminPayments } from './AdminPayments';
import { ordersApi } from '../../api/ordersApi';
import { paymentsApi } from '../../api/paymentsApi';

vi.mock('../../api/ordersApi', () => ({ ordersApi: { adminList:vi.fn(), adminGet:vi.fn(), adminConfirmCod:vi.fn() } }));
vi.mock('../../api/paymentsApi', () => ({ paymentsApi: { events:vi.fn(), refunds:vi.fn() } }));
const order = { id:'order-1', order_number:'ORD-1', order_status:'delivered', payment_status:'unpaid', payment_method:'cod', payment_id:'payment-1', total_amount:'10000' };
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('confirm', vi.fn(() => true));
  vi.mocked(ordersApi.adminList).mockResolvedValue({ items:[order], total:1, page:1, page_size:10 } as never);
  vi.mocked(ordersApi.adminGet).mockResolvedValue(order as never);
  vi.mocked(paymentsApi.events).mockResolvedValue([]);
  vi.mocked(paymentsApi.refunds).mockResolvedValue([]);
  vi.mocked(ordersApi.adminConfirmCod).mockResolvedValue({ ...order, payment_status:'paid' } as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('TC-WEB-44-ADMIN: requires reason before confirming delivered COD and refreshes state', async () => {
  render(<AdminPayments />);
  fireEvent.click(await screen.findByRole('button', { name:'Chi tiết' }));
  const button = await screen.findByRole('button', { name:'Xác nhận đã thu COD' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Lý do xác nhận'), { target: { value:'Đã thu tiền' } });
  fireEvent.click(button);
  await waitFor(() => expect(ordersApi.adminConfirmCod).toHaveBeenCalledWith('payment-1', 'Đã thu tiền'));
  await waitFor(() => expect(screen.queryByRole('button', { name:'Xác nhận đã thu COD' })).toBeNull());
});
