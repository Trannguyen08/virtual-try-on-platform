// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AdminRefundActions } from './AdminRefundActions';
import { PaymentApiError, paymentsApi } from '../../api/paymentsApi';

vi.mock('../../api/paymentsApi', async (original) => ({
  ...(await original<typeof import('../../api/paymentsApi')>()),
  paymentsApi: {
    transitionRefund: vi.fn(),
    recordManualEvidence: vi.fn(),
  },
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const refund = { id: 'r1', amount: '100', currency: 'VND', status: 'pending_external', reason: 'x', created_at: '' };

it('TC-REFUND-ACTION-01 hides approval when permission is missing', () => {
  render(<AdminRefundActions refund={refund} actorId="admin" permissions={[]} onUpdate={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
});

it('TC-REFUND-ACTION-02 retries network failure with the same operation key', async () => {
  vi.stubGlobal('crypto', { randomUUID: () => 'operation-1' });
  vi.mocked(paymentsApi.transitionRefund).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(refund);
  render(<AdminRefundActions refund={refund} actorId="admin" permissions={['refund.approve']} onUpdate={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Reviewed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại thao tác' }));
  await waitFor(() => expect(paymentsApi.transitionRefund).toHaveBeenCalledTimes(2));
  expect(vi.mocked(paymentsApi.transitionRefund).mock.calls[0]).toEqual(vi.mocked(paymentsApi.transitionRefund).mock.calls[1]);
});

it('TC-REFUND-ACTION-03 clears pending draft on 403 permission denial', async () => {
  vi.stubGlobal('crypto', { randomUUID: () => 'op-403' });
  vi.mocked(paymentsApi.transitionRefund).mockRejectedValueOnce(new PaymentApiError(403, 'FORBIDDEN', 'Permission denied'));
  render(<AdminRefundActions refund={refund} actorId="admin" permissions={['refund.approve']} onUpdate={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Check' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  expect(await screen.findByText(/Không đủ quyền thực hiện thao tác/)).toBeTruthy();
  expect(sessionStorage.getItem('vfit-refund-transition:admin:r1')).toBeNull();
});

it('TC-REFUND-ACTION-04 offers reload and safe discard on 409 conflict without losing audit control', async () => {
  vi.stubGlobal('crypto', { randomUUID: () => 'op-409' });
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  vi.mocked(paymentsApi.transitionRefund).mockRejectedValueOnce(
    new PaymentApiError(409, 'INVALID_REFUND_TRANSITION', 'Refund transition not permitted'),
  );
  render(<AdminRefundActions refund={refund} actorId="admin" permissions={['refund.approve']} onUpdate={onUpdate} />);
  fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Approve' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  expect(await screen.findByText(/Vui lòng tải lại trạng thái/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Tải lại & đối chiếu trạng thái' }));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole('button', { name: 'Hủy nháp thao tác này' }));
  expect(sessionStorage.getItem('vfit-refund-transition:admin:r1')).toBeNull();
  expect(screen.getByLabelText('Ghi chú xử lý')).toBeTruthy();
});

it('TC-REFUND-ACTION-05 submits COD manual evidence without storing raw reference or exposing completed button', async () => {
  vi.stubGlobal('crypto', { randomUUID: () => 'ev-key-1' });
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  vi.mocked(paymentsApi.recordManualEvidence)
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({
      refund: { ...refund, status: 'requires_reconciliation' },
      evidence_status: 'manual_recorded_unverified',
    });

  render(
    <AdminRefundActions
      refund={{ ...refund, status: 'processing', payment_method: 'cod', approved_by: 'admin-approver' }}
      actorId="admin-reconciler"
      permissions={['refund.reconcile', 'refund.process']}
      onUpdate={onUpdate}
    />,
  );

  expect(screen.queryByRole('button', { name: /hoàn tất|completed/i })).toBeNull();

  const rawRef = 'BANK_REF_20261214_SECRET';
  fireEvent.change(screen.getByLabelText('Mã chứng từ chuyển khoản'), { target: { value: rawRef } });
  fireEvent.change(screen.getByLabelText('Thời điểm chuyển khoản'), { target: { value: '2026-12-10T10:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận chứng từ (chưa xác minh)' }));

  expect(await screen.findByRole('alert')).toBeTruthy();
  const stored = sessionStorage.getItem('vfit-refund-evidence:admin-reconciler:r1') || '';
  expect(stored).toContain('ev-key-1');
  expect(stored).not.toContain(rawRef);

  fireEvent.click(screen.getByRole('button', { name: 'Thử lại ghi nhận chứng từ' }));
  await waitFor(() => expect(paymentsApi.recordManualEvidence).toHaveBeenCalledTimes(2));
  expect(vi.mocked(paymentsApi.recordManualEvidence).mock.calls[0][3]).toBe('ev-key-1');
  expect(vi.mocked(paymentsApi.recordManualEvidence).mock.calls[1][3]).toBe('ev-key-1');
  expect(onUpdate).toHaveBeenCalledTimes(1);
});
