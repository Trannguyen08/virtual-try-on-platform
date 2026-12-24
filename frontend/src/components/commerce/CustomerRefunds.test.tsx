// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CustomerRefunds } from './CustomerRefunds';
import { paymentsApi } from '../../api/paymentsApi';

vi.mock('../../api/paymentsApi', () => ({ paymentsApi: { customerRefunds: vi.fn() } }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('TC-REFUND-UI-01 shows pending as uncompleted using the current order id', async () => {
  vi.mocked(paymentsApi.customerRefunds).mockResolvedValue([{ id:'r', amount:'100000', currency:'VND', status:'pending_external', created_at:'' }]);
  render(<CustomerRefunds orderId="own-order" />);
  expect(await screen.findByText(/Yêu cầu hoàn tiền đang chờ xử lý/)).toBeTruthy();
  expect(screen.queryByText(/Đã hoàn tiền/)).toBeNull();
  expect(paymentsApi.customerRefunds).toHaveBeenCalledWith('own-order');
});

it('TC-REFUND-UI-02 retries after an unavailable response', async () => {
  vi.mocked(paymentsApi.customerRefunds).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce([]);
  render(<CustomerRefunds orderId="own-order" />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name:'Thử lại' }));
  expect(await screen.findByText('Chưa có yêu cầu hoàn tiền.')).toBeTruthy();
});

it('TC-REFUND-UI-03 distinguishes all 6 statuses and never claims completed settlement', async () => {
  vi.mocked(paymentsApi.customerRefunds).mockResolvedValue([
    { id: 'r1', amount: '10000', currency: 'VND', status: 'pending_external', created_at: '' },
    { id: 'r2', amount: '20000', currency: 'VND', status: 'approved', created_at: '' },
    { id: 'r3', amount: '30000', currency: 'VND', status: 'rejected', created_at: '' },
    { id: 'r4', amount: '40000', currency: 'VND', status: 'processing', created_at: '' },
    { id: 'r5', amount: '50000', currency: 'VND', status: 'failed', created_at: '' },
    { id: 'r6', amount: '60000', currency: 'VND', status: 'requires_reconciliation', created_at: '' },
  ]);
  render(<CustomerRefunds orderId="order-all" />);
  expect(await screen.findByText('Yêu cầu hoàn tiền đang chờ xử lý')).toBeTruthy();
  expect(screen.getByText('Đã duyệt yêu cầu, chưa hoàn tiền')).toBeTruthy();
  expect(screen.getByText('Yêu cầu hoàn tiền bị từ chối')).toBeTruthy();
  expect(screen.getByText('Đang xử lý, chưa xác nhận đã hoàn tiền')).toBeTruthy();
  expect(screen.getByText('Ghi nhận xử lý thất bại')).toBeTruthy();
  expect(screen.getByText('Cần đối soát, chưa xác nhận đã hoàn tiền')).toBeTruthy();
  expect(screen.queryByText(/Đã hoàn tiền/)).toBeNull();
});
