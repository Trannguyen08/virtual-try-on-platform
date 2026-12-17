// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProductDetailModal } from './ProductDetailModal';
import { Product } from '../../data/mockProducts';
import { cartApi } from '../../api/shoppingApi';
import { getVariants } from '../../api/paymentsApi';
import { ToastProvider } from '../../context/ToastContext';

const renderWithToast = (ui: React.ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated:true, user:{ id:'user-1' } }) }));
vi.mock('../../api/shoppingApi', () => ({ cartApi: { add:vi.fn() } }));
vi.mock('../../api/paymentsApi', () => ({ getVariants:vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); sessionStorage.clear(); });

it('TC-WEB-44-CART: adds the matching available variant through the real cart client', async () => {
  const product: Product = { id:'product-1', name:'Áo kiểm thử', category:'t_shirt', categoryLabel:'Áo', tagline:'', price:'1000', material:'Vải', imageUrl:'', gender:'unisex', sizes:['M'], colors:[{name:'Đen',hex:'#000000'}] };
  vi.mocked(getVariants).mockResolvedValue([{ id:'variant-1', size:product.sizes[0], color:product.colors[0].name, sku:'SKU', price:'1000', available:true, stock_quantity:2 }]);
  vi.mocked(cartApi.add).mockResolvedValue({} as never);
  renderWithToast(<ProductDetailModal product={product} onClose={vi.fn()} onSelectProductForTryOn={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name:/Thêm vào giỏ/ }));
  await waitFor(() => expect(cartApi.add).toHaveBeenCalledWith('variant-1', 1));
});

it('TC-WEB-44-CART-ERROR: does not claim an API failure is out of stock', async () => {
  const product: Product = { id:'product-2', name:'Áo kiểm thử', category:'t_shirt', categoryLabel:'Áo', tagline:'', price:'1000', material:'Vải', imageUrl:'', gender:'unisex', sizes:['M'], colors:[{name:'Đen',hex:'#000000'}] };
  vi.mocked(getVariants).mockRejectedValue(new Error('offline'));
  renderWithToast(<ProductDetailModal product={product} onClose={vi.fn()} onSelectProductForTryOn={vi.fn()} />);
  const button = await screen.findByRole('button', { name:'Không thể kiểm tra hàng' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(cartApi.add).not.toHaveBeenCalled();
});
