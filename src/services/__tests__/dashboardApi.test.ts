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
    const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString();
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
          { id: 'o1', userId: 'u1', totalPrice: 350000, paymentStatus: 'PAID', status: 'CONFIRMED', createdAt: recent, recipientName: 'A' },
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
});
