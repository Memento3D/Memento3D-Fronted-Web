// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocation } from 'react-router-dom';
import { NotificationCenter } from '../components/notifications/NotificationCenter';
import { VnpayReturnPage } from '../features/payment/pages/VnpayReturnPage';
import { mountPage, setupDom, until } from './domHarness';

const api = vi.hoisted(() => ({ verify: vi.fn(), list: vi.fn(), read: vi.fn() }));
vi.mock('../features/orders/api/paymentApi', () => ({ paymentApi: { verifyVnpayReturn: api.verify } }));
vi.mock('../features/home/components/Navbar', () => ({ Navbar: () => null }));
vi.mock('../features/home/components/Footer', () => ({ Footer: () => null }));
// The real list draws nothing in jsdom, where every element is 0px high.
vi.mock('../components/ui/VirtualList', () => ({
  VirtualList: ({ items, renderItem }: { items: never[]; renderItem: (item: never) => ReactNode }) => <>{items.map(renderItem)}</>,
}));
vi.mock('../services/notificationService', () => ({
  notificationService: { getUnreadCount: async () => 1, getNotifications: api.list, markAsRead: api.read, markAllAsRead: vi.fn() },
}));
vi.mock('../shared/realtime', () => ({ useRealTime: () => ({ connectionStatus: 'CONNECTED' }), useEventSubscription: () => {} }));

let mounted: Awaited<ReturnType<typeof mountPage>> | undefined;
beforeEach(() => { setupDom(); vi.clearAllMocks(); });
afterEach(async () => { await mounted?.close(); mounted = undefined; vi.restoreAllMocks(); });

const Path = () => <output>{useLocation().pathname}</output>;

describe('payment status', () => {
  it.each(['PAID', 'SUCCESS'])('shows the VNPAY return page as successful for %s', async (status) => {
    api.verify.mockResolvedValue({ orderId: 'o-1', transactionRef: 'T1', status, message: '', amount: 1000 });
    mounted = await mountPage(<VnpayReturnPage />, '*');
    await until(() => expect(document.body.textContent).toContain('Thanh toán thành công'));
  });
  it('does not show a failed payment as successful', async () => {
    api.verify.mockResolvedValue({ orderId: 'o-1', transactionRef: 'T1', status: 'FAILED', message: '', amount: 1000 });
    mounted = await mountPage(<VnpayReturnPage />, '*');
    await until(() => expect(document.body.textContent).not.toContain('Đang xác nhận thanh toán'));
    expect(document.body.textContent).not.toContain('Thanh toán thành công');
  });
});

describe('notification bell', () => {
  it('opens the order of a payment notification and marks it read', async () => {
    api.read.mockResolvedValue(undefined);
    api.list.mockResolvedValue({ content: [{ id: 'n-1', userId: 'u', title: 'Đã trả tiền', message: 'm', type: 'PAYMENT_SUCCESS',
      referenceId: 'o-1', referenceType: 'ORDER', isRead: false, createdAt: '2026-12-26T00:00:00Z' }] });
    mounted = await mountPage(<><NotificationCenter /><Path /></>, '*');
    await act(async () => { document.querySelector('button')!.click(); });
    await until(() => expect(document.querySelector('[aria-label="credit-card"]')).not.toBeNull());
    await act(async () => { [...document.querySelectorAll('span')].find((s) => s.textContent === 'Đã trả tiền')!.click(); });
    expect(document.querySelector('output')!.textContent).toBe('/orders/o-1');
    expect(api.read).toHaveBeenCalled();
  });
});
