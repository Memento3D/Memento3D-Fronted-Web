import { expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('../../../services/apiClient', () => ({ apiClient: { get: (...args: unknown[]) => get(...args) } }));

import { adminApi } from './adminApi';

it('turns the days sent by the backend into the points the revenue chart draws', async () => {
  get.mockResolvedValue({
    data: { period: '7d', totalRevenue: 100000, totalOrders: 1, points: [{ date: '2026-12-30', revenue: 100000, orders: 1 }] },
  });

  await expect(adminApi.getRevenueTrend('7d')).resolves.toEqual({
    period: '7d',
    totalRevenue: 100000,
    totalOrders: 1,
    dataPoints: [{ period: '2026-12-30', revenue: 100000, orderCount: 1 }],
  });
});
