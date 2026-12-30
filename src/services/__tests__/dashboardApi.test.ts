import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('../apiClient', () => ({ apiClient: { get: (...args: unknown[]) => get(...args) } }));

import { dashboardApi } from '../dashboardApi';

const respond = (byPath: Record<string, unknown>) => {
  get.mockImplementation((path: string) => {
    if (path in byPath) return Promise.resolve({ data: byPath[path] });
    return Promise.reject(new Error(`no ${path}`));
  });
};

describe('dashboardApi.getDashboardData', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('shows zeros and empty lists when there is no data, never sample figures', async () => {
    respond({
      '/printers': { content: [] },
      '/print-jobs': { content: [] },
      '/reconstruction-jobs': { content: [] },
      '/orders': { orders: [] },
      '/manager/dashboard': {},
    });

    const data = await dashboardApi.getDashboardData('today');

    expect(data.summary).toMatchObject({
      totalOrders: 0,
      revenueVnd: 0,
      activeCustomers: 0,
      modelsGenerated: 0,
      activePrintJobs: 0,
      completedPrints: 0,
      failedJobs: 0,
      onlinePrinters: 0,
      totalPrinters: 0,
      materialUsageGram: 0,
      ordersDeltaPct: 0,
      revenueDeltaPct: 0,
    });
    expect(data.printerFleet).toEqual([]);
    expect(data.materialUsageSeries).toEqual([]);
    expect(data.recentActivities).toEqual([]);
    expect(data.orderStatusSeries.every((s) => s.count === 0)).toBe(true);
    expect(data.revenueSeries.every((p) => p.revenue === 0 && p.orders === 0)).toBe(true);
    expect(data.summary.revenueSparkline.every((v) => v === 0)).toBe(true);
  });

  it('still shows zeros when every endpoint fails', async () => {
    respond({});

    const data = await dashboardApi.getDashboardData('7d');

    expect(data.summary.totalPrinters).toBe(0);
    expect(data.summary.activePrintJobs).toBe(0);
    expect(data.printerFleet).toEqual([]);
  });

  it('counts only real records, and revenue only from paid orders', async () => {
    const recent = new Date().toISOString();
    respond({
      '/printers': {
        content: [
          { id: 'p1', name: 'Saturn #1', status: 'PRINTING', online: true },
          { id: 'p2', name: 'Saturn #2', status: 'OFFLINE', online: false },
        ],
      },
      '/print-jobs': {
        content: [
          { id: 'j1', jobNumber: 'PJ-1', status: 'PRINTING', printerId: 'p1', materialName: 'Resin', estimatedGram: 40, createdAt: recent },
          { id: 'j2', jobNumber: 'PJ-2', status: 'COMPLETED', printerId: 'p1', materialName: 'Resin', estimatedGram: 60, createdAt: recent },
        ],
      },
      '/reconstruction-jobs': { content: [] },
      '/orders': {
        orders: [
          { id: 'o1', userId: 'u1', totalPrice: 350000, paymentStatus: 'PAID', status: 'CONFIRMED', createdAt: recent, paidAt: recent, recipientName: 'A' },
          { id: 'o2', userId: 'u2', totalPrice: 700000, paymentStatus: 'PENDING', status: 'PENDING', createdAt: recent, recipientName: 'B' },
        ],
      },
      '/manager/dashboard': {},
    });

    const data = await dashboardApi.getDashboardData('today');

    expect(data.summary.totalOrders).toBe(2);
    expect(data.summary.revenueVnd).toBe(350000);
    expect(data.summary.totalPrinters).toBe(2);
    expect(data.summary.onlinePrinters).toBe(1);
    expect(data.summary.activePrintJobs).toBe(1);
    expect(data.summary.completedPrints).toBe(1);
    expect(data.summary.materialUsageGram).toBe(100);
    expect(data.printerFleet.map((p) => p.name)).toEqual(['Saturn #1', 'Saturn #2']);
    expect(data.printerFleet[0].currentJobNumber).toBe('PJ-1');
  });

  // Same five orders as RevenueQueryTest in the backend: both pages must show 100,000.
  it('counts only collected money that is not to be given back', async () => {
    const now = new Date().toISOString();
    const order = (id: string, status: string, paymentStatus: string, paidAt?: string) => ({
      id, userId: id, totalPrice: 100000, status, paymentStatus, paidAt, createdAt: now, recipientName: id,
    });
    respond({
      '/orders': {
        orders: [
          order('paid', 'CONFIRMED', 'PAID', now),
          order('unpaid', 'PENDING', 'PENDING'),
          order('cod', 'SHIPPED', 'PENDING'),
          order('paid-then-cancelled', 'CANCELLED', 'PAID', now),
          order('refunded', 'REFUNDED', 'REFUNDED', now),
        ],
      },
    });

    const data = await dashboardApi.getDashboardData('today');

    expect(data.summary.revenueVnd).toBe(100000);
    expect(data.summary.totalOrders).toBe(5);
    expect(data.revenueSeries.reduce((sum, p) => sum + p.revenue, 0)).toBe(100000);
    expect(data.summary.revenueSparkline.reduce((sum, v) => sum + v, 0)).toBe(100000);
  });

  it('dates revenue by the day it was paid in Vietnam', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T01:00:00Z'), toFake: ['Date'] }); // 08:00 on 30/12 in Vietnam
    try {
      const order = (id: string, createdAt: string, paidAt: string, totalPrice: number) => ({
        id, userId: id, totalPrice, status: 'DELIVERED', paymentStatus: 'PAID', createdAt, paidAt, recipientName: id,
      });
      respond({
        '/orders': {
          orders: [
            order('ordered-before-paid-today', '2026-12-20T03:00:00Z', '2026-12-29T17:00:00Z', 1000), // 00:00 on 30/12
            order('paid-yesterday', '2026-12-29T16:00:00Z', '2026-12-29T16:59:59Z', 20000), // 23:59 on 29/12
          ],
        },
      });

      expect((await dashboardApi.getDashboardData('today')).summary.revenueVnd).toBe(1000);
      expect((await dashboardApi.getDashboardData('7d')).summary.revenueVnd).toBe(21000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('adds up every page of orders, not only the first hundred', async () => {
    const now = new Date().toISOString();
    const page = (n: number, count: number) => Array.from({ length: count }, (_, i) => ({
      id: `o${n}-${i}`, userId: 'u', totalPrice: 1000, status: 'COMPLETED', paymentStatus: 'PAID', createdAt: now, paidAt: now, recipientName: 'A',
    }));
    get.mockImplementation((path: string, config?: { params?: { page?: number } }) => {
      if (path !== '/orders') return Promise.reject(new Error(`no ${path}`));
      const n = config?.params?.page ?? 1;
      return Promise.resolve({ data: { orders: page(n, n < 3 ? 100 : 50), page: n, limit: 100, total: 250 } });
    });

    const data = await dashboardApi.getDashboardData('today');

    expect(data.summary.totalOrders).toBe(250);
    expect(data.summary.revenueVnd).toBe(250000);
  });
});
