// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReturnPanel } from './ReturnPanel';
import { privateFetch } from '../../api/privateClient';
import { OrderDetail } from '../../api/ordersApi';

vi.mock('../../api/privateClient', () => ({ privateFetch:vi.fn() }));
const order = { id:'o1', order_status:'delivered', items:[{ id:'i1', product_name_snapshot:'Áo', size_snapshot:'M', color_snapshot:'Đen', quantity:2 }] } as OrderDetail;
const response = (data: unknown) => ({ ok:true, json:async () => ({data, error:null}) } as Response);
beforeEach(() => { sessionStorage.clear(); vi.clearAllMocks(); });
afterEach(() => cleanup());

it('TC-RETURN-UI-01 retries an uncertain partial request with the same key and payload', async () => {
  vi.mocked(privateFetch).mockResolvedValueOnce(response([])).mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce(response({ id:'r1' })).mockResolvedValueOnce(response([]));
  vi.stubGlobal('crypto', { randomUUID:() => 'test-return-key' });
  const component = render(<ReturnPanel order={order} />);
  fireEvent.change(screen.getByLabelText('Lý do'), { target:{ value:'Hỏng' } });
  fireEvent.click(screen.getByRole('button', { name:'Gửi yêu cầu trả hàng' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  component.unmount();
  vi.mocked(privateFetch).mockReset();
  vi.mocked(privateFetch).mockResolvedValueOnce(response([])).mockResolvedValueOnce(response({ id:'r1' })).mockResolvedValueOnce(response([]));
  render(<ReturnPanel order={order} />);
  fireEvent.click(screen.getByRole('button', { name:'Thử lại yêu cầu' }));
  await waitFor(() => expect(sessionStorage.getItem('return-pending:o1')).toBeNull());
  const init = vi.mocked(privateFetch).mock.calls[1][1];
  expect(init?.headers).toMatchObject({ 'Idempotency-Key':'test-return-key' });
  expect(JSON.parse(String(init?.body))).toEqual({ reason:'Hỏng', items:[{ order_item_id:'i1', quantity:1 }] });
  vi.unstubAllGlobals();
});

it('TC-RETURN-UI-02 hides administrative actions without permissions', async () => {
  vi.mocked(privateFetch).mockResolvedValue(response([{ id:'r1', status:'requested', reason:'x', items:[] }]));
  render(<ReturnPanel order={order} admin />);
  expect(await screen.findByText(/Chờ duyệt/)).toBeTruthy();
  expect(screen.queryByRole('button', { name:'Duyệt' })).toBeNull();
});

it('TC-RETURN5A-UI-01 submits explicit sellable/damaged counts without bulk restock', async () => {
  const row = { id:'r1', status:'received', reason:'x', items:[{ id:'ri1', order_item_id:'i1', quantity:2, refund_amount:'2000', restocked:false }] };
  vi.mocked(privateFetch).mockResolvedValueOnce(response([row])).mockResolvedValueOnce(response({ ...row, status:'inspected' }))
    .mockResolvedValueOnce(response([{ ...row, status:'inspected', items:[] }]));
  render(<ReturnPanel order={order} admin canReceive canRefund />);
  fireEvent.change(await screen.findByLabelText('Số lượng bán lại được'), { target:{ value:'1' } });
  fireEvent.change(screen.getByLabelText('Số lượng hàng hỏng'), { target:{ value:'1' } });
  fireEvent.change(screen.getByLabelText('Ghi chú kiểm định'), { target:{ value:'One unit damaged' } });
  expect(screen.queryByRole('button', { name:'Tạo yêu cầu hoàn tiền' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name:'Lưu kiểm định' }));
  await waitFor(() => expect(privateFetch).toHaveBeenCalledTimes(3));
  expect(JSON.parse(String(vi.mocked(privateFetch).mock.calls[1][1]?.body))).toEqual({ sellable:1, damaged:1, rejected:0, note:'One unit damaged' });
  expect(await screen.findByRole('button', { name:'Tạo yêu cầu hoàn tiền' })).toBeTruthy();
});

it('TC-RETURN5A-UI-02 lets the owner cancel an unapproved request with a reason', async () => {
  const row = { id:'r1', status:'requested', reason:'x', items:[] };
  vi.mocked(privateFetch).mockResolvedValueOnce(response([row])).mockResolvedValueOnce(response({ ...row, status:'cancelled' }))
    .mockResolvedValueOnce(response([{ ...row, status:'cancelled' }]));
  render(<ReturnPanel order={order} />);
  fireEvent.change(await screen.findByLabelText('Lý do hủy yêu cầu'), { target:{ value:'Changed mind' } });
  fireEvent.click(screen.getByRole('button', { name:'Hủy yêu cầu trả hàng' }));
  expect(await screen.findByText(/Khách đã hủy/)).toBeTruthy();
  expect(String(vi.mocked(privateFetch).mock.calls[1][0])).toContain('/returns/r1/cancel');
});

it('TC-RETURN5A-UI-03 shows an expired policy and hides new request submission', async () => {
  vi.mocked(privateFetch).mockImplementation(async url => response(String(url).endsWith('/return-policy')
    ? { eligible:false, reason:'RETURN_WINDOW_EXPIRED', window_days:7, deadline:'2026-12-01T00:00:00Z' } : []));
  render(<ReturnPanel order={order} />);
  fireEvent.click(screen.getByRole('button', { name:'Kiểm tra điều kiện trả hàng' }));
  expect(await screen.findByText(/Hiện không đủ điều kiện trả hàng/)).toBeTruthy();
  expect(screen.queryByRole('button', { name:'Gửi yêu cầu trả hàng' })).toBeNull();
});
