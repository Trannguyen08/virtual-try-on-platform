// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdminPayments } from './AdminPayments';
import { ordersApi } from '../../api/ordersApi';
import { PaymentApiError, paymentsApi } from '../../api/paymentsApi';

vi.mock('../../api/ordersApi', () => ({ ordersApi: { adminList:vi.fn(), adminGet:vi.fn(), adminConfirmCod:vi.fn() } }));
vi.mock('../../api/paymentsApi', async original => ({ ...(await original<typeof import('../../api/paymentsApi')>()), paymentsApi: { events:vi.fn(), refunds:vi.fn(), createRefund:vi.fn(), refundByKey:vi.fn(), adminListRefunds:vi.fn(), refundEvents:vi.fn() } }));
vi.mock('../../api/authService', () => ({ authService: { getStoredSession: () => ({ user:{ id:'admin-1' }, token:null }) } }));
const order = { id:'order-1', order_number:'ORD-1', order_status:'delivered', payment_status:'unpaid', payment_method:'cod', payment_id:'payment-1', total_amount:'10000' };
beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear(); vi.stubGlobal('confirm', vi.fn(() => true));
  vi.stubGlobal('crypto', { randomUUID:vi.fn().mockReturnValueOnce('refund-key-1').mockReturnValue('refund-key-2') });
  vi.mocked(ordersApi.adminList).mockResolvedValue({ items:[order], total:1, page:1, page_size:10 } as never);
  vi.mocked(ordersApi.adminGet).mockResolvedValue(order as never);
  vi.mocked(paymentsApi.events).mockResolvedValue([]);
  vi.mocked(paymentsApi.refunds).mockResolvedValue([]);
  vi.mocked(ordersApi.adminConfirmCod).mockResolvedValue({ ...order, payment_status:'paid' } as never);
  vi.mocked(paymentsApi.refundByKey).mockRejectedValue(new PaymentApiError(404, 'REFUND_NOT_FOUND', 'Not found'));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('TC-WEB-44-ADMIN: requires reason before confirming delivered COD and refreshes state', async () => {
  render(<AdminPayments canWriteOrders canWritePayments />);
  fireEvent.click(await screen.findByRole('button', { name: /Chi .*ORD-1/ }));
  const button = await screen.findByRole('button', { name:'Xác nhận đã thu COD' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Lý do xác nhận'), { target: { value:'Đã thu tiền' } });
  fireEvent.click(button);
  await waitFor(() => expect(ordersApi.adminConfirmCod).toHaveBeenCalledWith('payment-1', 'Đã thu tiền'));
  await waitFor(() => expect(screen.queryByRole('button', { name:'Xác nhận đã thu COD' })).toBeNull());
});

it('TC-RBAC-WEB-01: hides payment actions without write permission', async () => {
  render(<AdminPayments />);
  fireEvent.click(await screen.findByRole('button', { name: /Chi .*ORD-1/ }));
  await screen.findByText('ORD-1', { selector: 'h2' });
  expect(screen.queryByRole('button', { name: 'Xác nhận đã thu COD' })).toBeNull();
  expect(screen.queryByLabelText('Lý do xác nhận')).toBeNull();
});

async function openPaidRefund() {
  vi.mocked(ordersApi.adminGet).mockResolvedValue({ ...order, payment_status:'paid' } as never);
  const component = render(<AdminPayments canWriteOrders canWritePayments />);
  fireEvent.click(await screen.findByRole('button', { name: /Chi .*ORD-1/ }));
  await screen.findByLabelText('Số tiền hoàn (VND)');
  return component;
}
function fillRefund() {
  fireEvent.change(screen.getByLabelText('Số tiền hoàn (VND)'), { target:{ value:'1000' } });
  fireEvent.change(screen.getByLabelText('Lý do hoàn tiền'), { target:{ value:'Synthetic reason' } });
}

it('TC-CRITICAL-WEB-01 recovers a committed refund after response loss and remount', async () => {
  vi.mocked(paymentsApi.createRefund).mockRejectedValueOnce(new TypeError('response lost'));
  const first = await openPaidRefund(); fillRefund();
  fireEvent.click(screen.getByRole('button', { name:'Tạo hoàn tiền' }));
  await waitFor(() => expect(paymentsApi.createRefund).toHaveBeenCalledTimes(1));
  await screen.findByText('response lost'); first.unmount();
  vi.mocked(paymentsApi.refundByKey).mockResolvedValue({ id:'r1' } as never);
  await openPaidRefund();
  fireEvent.click(screen.getByRole('button', { name:'Kiểm tra / thử lại yêu cầu hoàn tiền' }));
  await waitFor(() => expect(screen.getByRole('button', { name:'Tạo hoàn tiền' })).toBeTruthy());
  expect(paymentsApi.refundByKey).toHaveBeenCalledWith('payment-1', 'refund-key-1');
  expect(paymentsApi.createRefund).toHaveBeenCalledTimes(1);
});

it('TC-CRITICAL-WEB-02 retries the same payload/key, blocks double submit and allows a later intent', async () => {
  vi.mocked(paymentsApi.createRefund).mockRejectedValueOnce(new TypeError('timeout')).mockResolvedValue({ id:'r1' } as never);
  await openPaidRefund(); fillRefund();
  const submit = screen.getByRole('button', { name:'Tạo hoàn tiền' });
  fireEvent.click(submit); fireEvent.click(submit);
  await screen.findByText('timeout');
  expect(paymentsApi.createRefund).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name:'Kiểm tra / thử lại yêu cầu hoàn tiền' }));
  await waitFor(() => expect((screen.getByLabelText('Lý do hoàn tiền') as HTMLInputElement).value).toBe(''));
  expect(vi.mocked(paymentsApi.createRefund).mock.calls[0]).toEqual(vi.mocked(paymentsApi.createRefund).mock.calls[1]);
  fillRefund(); fireEvent.click(screen.getByRole('button', { name:'Tạo hoàn tiền' }));
  await waitFor(() => expect(paymentsApi.createRefund).toHaveBeenCalledTimes(3));
  expect(vi.mocked(paymentsApi.createRefund).mock.calls[2][3]).not.toBe(vi.mocked(paymentsApi.createRefund).mock.calls[0][3]);
});

it('TC-CRITICAL-WEB-03 preserves the intent when lookup cannot establish the result', async () => {
  vi.mocked(paymentsApi.createRefund).mockRejectedValueOnce(new TypeError('timeout'));
  await openPaidRefund(); fillRefund();
  fireEvent.click(screen.getByRole('button', { name:'Tạo hoàn tiền' })); await screen.findByText('timeout');
  vi.mocked(paymentsApi.refundByKey).mockRejectedValue(new PaymentApiError(403, 'FORBIDDEN', 'Forbidden'));
  fireEvent.click(screen.getByRole('button', { name:'Kiểm tra / thử lại yêu cầu hoàn tiền' }));
  await screen.findByText('Forbidden');
  expect(paymentsApi.createRefund).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('vfit-admin-refund-v1:admin-1:payment-1')).toContain('refund-key-1');
});

it('TC-REFUND-QUEUE-01 loads system-wide refund queue with server-side filters and event detail drawer', async () => {
  const refundItem = {
    id: 'ref-100',
    payment_id: 'payment-1',
    refund_reference: 'refhash1234567890',
    amount: '150000',
    currency: 'VND',
    status: 'requires_reconciliation',
    reason: 'Sản phẩm lỗi',
    requested_by: 'admin-1',
    created_at: '2026-12-14T02:00:00Z',
    updated_at: '2026-12-14T03:00:00Z',
    order_id: 'order-1',
    order_number: 'ORD-100',
    payment_method: 'cod',
    payment_status: 'paid',
    return_request_id: 'ret-abc-123456',
    return_status: 'refund_pending',
    evidence_recorded: true,
    evidence_status: 'manual_recorded_unverified' as const,
    approved_by: 'admin-approver',
  };
  vi.mocked(paymentsApi.adminListRefunds).mockResolvedValue({
    items: [refundItem],
    total: 1,
    page: 1,
    page_size: 10,
  });
  vi.mocked(paymentsApi.refundEvents).mockResolvedValue({
    refund: refundItem,
    events: [
      {
        id: 'ev-1',
        actor_id: 'admin-approver',
        actor_email: 'approver@example.com',
        old_status: 'pending_external',
        new_status: 'approved',
        note: 'Đã duyệt',
        created_at: '2026-12-14T02:30:00Z',
      },
    ],
    evidence: {
      id: 'e-1',
      recorded_by: 'admin-2',
      recorded_by_email: 'reconciler@example.com',
      transfer_recorded_at: '2026-12-14T02:45:00Z',
      recorded_at: '2026-12-14T02:50:00Z',
      evidence_status: 'manual_recorded_unverified',
    },
    return_request: {
      id: 'ret-abc-123456',
      order_id: 'order-1',
      status: 'refund_pending',
      reason: 'defective',
      created_at: '2026-12-14T01:00:00Z',
    },
  });

  render(<AdminPayments canWriteOrders canWritePayments refundPermissions={['refund.approve', 'refund.process', 'refund.reconcile']} />);
  fireEvent.click(await screen.findByRole('button', { name: /Yêu cầu hoàn tiền/ }));
  expect(await screen.findByText('ORD-100')).toBeTruthy();
  expect(screen.getByText(/Đã ghi nhận \(chưa xác minh\)/)).toBeTruthy();

  fireEvent.change(screen.getByLabelText('Trạng thái hoàn tiền'), { target: { value: 'requires_reconciliation' } });
  await waitFor(() =>
    expect(paymentsApi.adminListRefunds).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'requires_reconciliation', page: 1, page_size: 10 }),
    ),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Chi tiết hoàn tiền' }));
  expect(await screen.findByText(/approver@example.com/)).toBeTruthy();
  expect(screen.getByText(/reconciler@example.com/)).toBeTruthy();
  expect(screen.getByText(/Liên kết Yêu cầu Trả hàng/)).toBeTruthy();
});
