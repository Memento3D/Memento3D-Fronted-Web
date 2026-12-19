// @vitest-environment jsdom
import { act } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductCard } from '../features/products/components/ProductCard';
import type { Product } from '../features/products/types/product.types';
import { mountPage, setupDom, until } from './domHarness';

const cart = vi.hoisted(() => ({ addToCart: vi.fn() }));
vi.mock('../features/auth/hooks/useAuth', () => ({ useAuth: () => ({
  user: { role: 'ROLE_USER', fullName: 'Customer', email: 'test@example.com' }, isAuthenticated: true,
}) }));
vi.mock('../features/cart/context/CartContext', () => ({ useCart: () => ({ addToCart: cart.addToCart }) }));

const product = (requiresPersonalModel: boolean): Product => ({
  id: 'p-1', name: 'Tượng Chân Dung', slug: 'tuong-chan-dung', price: 350000, images: [],
  active: true, featured: false, availability: 'AVAILABLE', requiresPersonalModel,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
});

let mounted: Awaited<ReturnType<typeof mountPage>> | undefined;
function Destination() { return <output>{useLocation().pathname}</output>; }
beforeEach(() => { setupDom(); cart.addToCart.mockReset(); cart.addToCart.mockResolvedValue(true); });
afterEach(async () => { await mounted?.close(); mounted = undefined; vi.restoreAllMocks(); });

const mainButton = (host: HTMLElement) =>
  [...host.querySelectorAll('button')].find((b) => b.classList.contains('product-add-btn'))!;

describe('product card', () => {
  it('sends a personalized product to model creation instead of the cart', async () => {
    mounted = await mountPage(<><ProductCard product={product(true)} /><Destination /></>, '*');
    const button = mainButton(mounted.host);
    expect(button.textContent).toContain('Tạo mô hình để đặt');

    await act(async () => { button.click(); });

    await until(() => expect(mounted!.host.querySelector('output')?.textContent).toBe('/create-keepsake'));
    expect(cart.addToCart).not.toHaveBeenCalled();
  });

  it('still adds a sold-as-is product to the cart', async () => {
    mounted = await mountPage(<><ProductCard product={product(false)} /><Destination /></>, '*');
    const button = mainButton(mounted.host);
    expect(button.textContent).toContain('Thêm vào giỏ');

    await act(async () => { button.click(); });

    await until(() => expect(cart.addToCart).toHaveBeenCalledTimes(1));
  });
});
