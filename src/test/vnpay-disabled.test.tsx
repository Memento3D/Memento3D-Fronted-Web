// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider } from '../features/cart/context/CartContext';
import { CartPage } from '../features/cart/pages/CartPage';
import { CheckoutPage } from '../features/orders/pages/CheckoutPage';
import { CustomerOrderDetailPage } from '../features/orders/pages/CustomerOrderDetailPage';
import { mountPage, setupDom, until } from './domHarness';

const api = vi.hoisted(() => ({ getCart: vi.fn(), post: vi.fn(), order: vi.fn() }));
vi.mock('../features/payment/paymentOptions', () => ({ VNPAY_ENABLED: false, DEFAULT_PAYMENT_METHOD: 'CASH' }));
vi.mock('../features/cart/api/cartApi', () => ({ cartApi: { getCart: api.getCart } }));
vi.mock('../services/apiClient', () => ({ apiClient: { post: api.post }, BASE_URL: 'https://test.invalid' }));
vi.mock('../features/orders/api/orderApi', () => ({ orderApi: { getById: api.order } }));
vi.mock('../features/orders/api/paymentApi', () => ({ paymentApi: { getOrderPayments: async () => [] } }));
vi.mock('../shared/realtime', () => ({ useEventSubscription() {} }));
vi.mock('../features/auth/hooks/useAuth', () => ({ useAuth: () => ({
  user: { id: 'customer-1', role: 'ROLE_USER', fullName: 'Customer Test' }, isAuthenticated: true,
}) }));
vi.mock('../features/home/components/Navbar', () => ({ Navbar: () => null }));
vi.mock('../features/home/components/Footer', () => ({ Footer: () => null }));

const cart = { id: 'cart-1', userId: 'customer-1', totalItems: 1, subtotal: 100000, discount: 0, shippingFee: 0,
  total: 100000, items: [{ id: 'i1', productId: 'p1', productName: 'Móc khóa', productSlug: 'moc-khoa', quantity: 1,
    unitPrice: 100000, subtotal: 100000, available: true }] };
let mounted: Awaited<ReturnType<typeof mountPage>> | undefined;
beforeEach(() => { vi.resetAllMocks(); setupDom(); api.getCart.mockResolvedValue(cart); });
afterEach(async () => { await mounted?.close(); mounted = undefined; });

describe('shop without VNPAY', () => {
  it('checkout offers cash on delivery only, already selected', async () => {
    mounted = await mountPage(<CartProvider><CheckoutPage /></CartProvider>);
    await until(() => expect(mounted!.host.textContent).toContain('Thanh toán khi nhận hàng (COD)'));
    expect(mounted.host.textContent).not.toContain('VNPAY');
    const radios = [...mounted.host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((radio) => [radio.value, radio.checked])).toEqual([['CASH', true]]);
  });

  it('cart does not promise VNPAY', async () => {
    mounted = await mountPage(<CartProvider><CartPage /></CartProvider>);
    await until(() => expect(mounted!.host.textContent).toContain('Móc khóa'));
    expect(mounted.host.textContent).not.toContain('VNPAY');
  });

  it.each([
    ['ACCEPTED', 'Chọn thanh toán khi nhận hàng'],
    ['QUOTED', 'nút thanh toán sẽ khả dụng tại đây'],
  ])('order detail with a %s quote does not mention VNPAY', async (feasibilityStatus, text) => {
    api.order.mockResolvedValue({
      id: 'order-1', orderCode: 'ORD-1', userId: 'customer-1', status: 'PENDING_PAYMENT', paymentStatus: 'PENDING',
      totalPrice: 120000, totalAmount: 120000, subtotal: 120000, paidAmount: 0, remainingAmount: 120000, currency: 'VND',
      scanId: 'scan-1', feasibilityStatus, customerAcceptedAt: feasibilityStatus === 'ACCEPTED' ? '2027-01-01T00:00:00Z' : undefined,
      createdAt: '2027-01-01T00:00:00Z',
      items: [{ id: 'i1', productName: 'Tượng', productNameSnapshot: 'Tượng', quantity: 1, unitPrice: 120000, subtotal: 120000 }],
    });
    mounted = await mountPage(<CustomerOrderDetailPage />);
    await until(() => expect(mounted!.host.textContent).toContain(text));
    expect(mounted.host.textContent).not.toContain('VNPAY');
  });
});
