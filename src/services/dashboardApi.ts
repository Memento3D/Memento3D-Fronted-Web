import { apiClient } from './apiClient';
import type {
  DashboardData,
  DashboardSummary,
  DashboardTimeRange,
  RevenueChartDataPoint,
  OrderStatusDataPoint,
  ReconstructionTierDataPoint,
  MaterialUsageDataPoint,
  PrinterFleetItem,
  FleetMetrics,
  ActivityTimelineItem,
} from '../types/dashboard';
import type { OrderListResponse, OrderResponse } from '../features/orders/types/order.types';
import type { PrintJob } from '../features/printjob/types/printJob.types';
import type { ManagerDashboardData, PageResponse } from '../features/inventory/api/wmsEnterpriseApi';
import { isPaidStatus } from '../features/orders/utils/paymentStatus';

/**
 * ============================================================================
 * BACKEND API STATUS & PROPOSED ENHANCEMENTS:
 * ============================================================================
 * BACKEND_REQUIRED:
 * 1. GET /api/v1/admin/analytics/timeseries?from={date}&to={date}&interval=day
 *    Currently, time-series revenue and order volume are dynamically aggregated
 *    from active backend order records. A dedicated server-side bucketed aggregation
 *    endpoint will improve performance as order count scales above 100,000.
 *
 * 2. GET /api/v1/printers/telemetry
 *    Currently, printer status, online flag, and job history are loaded from
 *    /api/v1/printers and /api/v1/print-jobs. A hardware telemetry endpoint will
 *    supply real-time nozzle temperature, bed temperature, and webcam frame feeds.
 * ============================================================================
 */

export interface BackendAnalyticsDashboard {
  totalScans?: number;
  totalCarts?: number;
  totalOrders?: number;
  paidOrdersCount?: number;
  totalRevenueVnd?: number;
  averageOrderValueVnd?: number;
  digitalOrdersCount?: number;
  physicalOrdersCount?: number;
  previewJobsTotal?: number;
  previewJobsSuccessful?: number;
  premiumJobsTotal?: number;
}

export interface BackendConversionMetrics {
  previewUsersCount?: number;
  convertedPaidUsersCount?: number;
  previewToPaidConversionRatePercent?: number;
}

export interface BackendPrinterResponse {
  id: string;
  name: string;
  serialNumber?: string;
  provider?: string;
  model?: string;
  status: 'OFFLINE' | 'IDLE' | 'PREPARING' | 'PRINTING' | 'PAUSED' | 'ERROR' | 'MAINTENANCE';
  online: boolean;
  agentId?: string;
  agentName?: string;
  lastSeenAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BackendReconstructionJobItem {
  jobId: string;
  scanId: string;
  status: string; // queued, running, done, failed
  tier: 'PREVIEW' | 'HIGH_QUALITY' | string;
  progress?: number;
  createdAt: string;
  updatedAt?: string;
  previewUrl?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Midnight in Vietnam (UTC+7, no daylight saving), so a day here is the same day as on the admin page. */
const startOfVietnamDay = (ms: number) => Math.floor((ms + VIETNAM_OFFSET_MS) / DAY_MS) * DAY_MS - VIETNAM_OFFSET_MS;

const ORDERS_PER_PAGE = 100;
const MAX_ORDER_PAGES = 20;

export const dashboardApi = {
  /**
   * Retrieves overall analytics metrics from Spring Boot backend
   */
  getAnalyticsSummary: async (): Promise<BackendAnalyticsDashboard> => {
    try {
      const res = await apiClient.get<BackendAnalyticsDashboard>('/admin/analytics/dashboard');
      return res.data;
    } catch {
      // Non-blocking fallback if role is Manager rather than Admin
      return {};
    }
  },

  /**
   * Retrieves preview-to-paid conversion funnel metrics
   */
  getConversionMetrics: async (): Promise<BackendConversionMetrics> => {
    try {
      const res = await apiClient.get<BackendConversionMetrics>('/admin/analytics/conversions');
      return res.data;
    } catch {
      return {};
    }
  },

  /**
   * Fetches real printer fleet from backend
   */
  getPrinters: async (): Promise<BackendPrinterResponse[]> => {
    try {
      const res = await apiClient.get<{ content?: BackendPrinterResponse[]; totalElements?: number } | BackendPrinterResponse[]>('/printers', {
        params: { page: 1, limit: 50 },
      });
      if (Array.isArray(res.data)) {
        return res.data;
      }
      return res.data?.content || [];
    } catch (e) {
      console.warn("Could not fetch /printers", e);
      return [];
    }
  },

  /**
   * Fetches real print jobs list from backend
   */
  getPrintJobs: async (): Promise<PrintJob[]> => {
    try {
      const res = await apiClient.get<PageResponse<PrintJob>>('/print-jobs', {
        params: { limit: 100 },
      });
      return res.data?.content || [];
    } catch {
      return [];
    }
  },

  /**
   * Fetches reconstruction jobs list from backend
   */
  getReconstructionJobs: async (): Promise<BackendReconstructionJobItem[]> => {
    try {
      const res = await apiClient.get<{ content?: BackendReconstructionJobItem[] }>('/reconstruction-jobs', {
        params: { page: 1, limit: 100 },
      });
      return res.data?.content || [];
    } catch {
      return [];
    }
  },

  /**
   * Fetches every order from backend (newest first, up to MAX_ORDER_PAGES pages), because revenue is added up from them
   */
  getOrders: async (): Promise<OrderResponse[]> => {
    const getPage = async (page: number) => {
      const res = await apiClient.get<OrderListResponse>('/orders', { params: { page, limit: ORDERS_PER_PAGE } });
      return res.data;
    };
    try {
      const first = await getPage(1);
      const pageCount = Math.min(Math.ceil((first?.total || 0) / ORDERS_PER_PAGE), MAX_ORDER_PAGES);
      const rest = await Promise.all(Array.from({ length: Math.max(pageCount - 1, 0) }, (_, i) => getPage(i + 2)));
      return [first, ...rest].flatMap((data) => data?.orders || []);
    } catch {
      return [];
    }
  },

  /**
   * Fetches warehouse manager dashboard stats
   */
  getManagerStats: async (warehouseId?: string): Promise<Partial<ManagerDashboardData>> => {
    try {
      const res = await apiClient.get<ManagerDashboardData>('/manager/dashboard', {
        params: { warehouseId },
      });
      return res.data;
    } catch {
      return {};
    }
  },

  /**
   * Consolidated aggregation method that computes complete DashboardData
   */
  getDashboardData: async (timeRange: DashboardTimeRange, warehouseId?: string): Promise<DashboardData> => {
    // Execute queries in parallel for high performance
    const [printers, printJobs, reconstructionJobs, orders, managerStats] =
      await Promise.all([
        dashboardApi.getPrinters(),
        dashboardApi.getPrintJobs(),
        dashboardApi.getReconstructionJobs(),
        dashboardApi.getOrders(),
        dashboardApi.getManagerStats(warehouseId),
      ]);

    // Compute Date Range Threshold
    const now = new Date();
    let daysCutoff = 30;
    if (timeRange === 'today') daysCutoff = 1;
    else if (timeRange === '7d') daysCutoff = 7;
    else if (timeRange === '30d') daysCutoff = 30;
    else if (timeRange === '3m') daysCutoff = 90;

    // Whole Vietnamese days, today included: the same periods as the admin page
    const cutoffMs = startOfVietnamDay(now.getTime()) - (daysCutoff - 1) * DAY_MS;

    // Filter orders by time window
    const recentOrders = orders.filter((o) => {
      const ts = new Date(o.createdAt).getTime();
      return isNaN(ts) || ts >= cutoffMs;
    });


    // Every figure below comes from the records loaded above. When there are no records a figure is 0 and a list is
    // empty: the dashboard never fills a gap with sample numbers, because managers act on what it shows.
    const timeOf = (iso?: string) => {
      const t = iso ? new Date(iso).getTime() : NaN;
      return Number.isNaN(t) ? null : t;
    };
    const inWindow = (iso: string | undefined, from: number, to: number) => {
      const t = timeOf(iso);
      return t !== null && t >= from && t < to;
    };
    // Same rule as OrderRepository.IS_REVENUE in the backend: collected, not cancelled, not refunded; dated by paidAt
    const countsAsRevenue = (o: OrderResponse) =>
      isPaidStatus(o.paymentStatus) && o.status !== 'CANCELLED' && o.status !== 'REFUNDED';
    const orderValue = (o: OrderResponse) => o.totalPrice || o.totalAmount || 0;
    const revenueOf = (list: OrderResponse[]) => list.reduce((sum, o) => sum + orderValue(o), 0);
    const pctChange = (current: number, previous: number) =>
      previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : 0;

    const nowMs = now.getTime();
    const windowMs = daysCutoff * DAY_MS;
    const revenueOrders = orders.filter(countsAsRevenue);
    const revenueBetween = (from: number, to: number) => revenueOf(revenueOrders.filter((o) => inWindow(o.paidAt, from, to)));
    // The previous period up to the same time of day, so an unfinished day is not compared with a full one
    const previousOrders = orders.filter((o) => inWindow(o.createdAt, cutoffMs - windowMs, nowMs - windowMs + 1));

    // 1. Revenue & orders
    const totalOrderCount = recentOrders.length;
    const revenueVnd = revenueBetween(cutoffMs, cutoffMs + windowMs);
    const activeCustomers = new Set(recentOrders.map((o) => o.userId).filter(Boolean)).size;
    const previousCustomers = new Set(previousOrders.map((o) => o.userId).filter(Boolean)).size;

    // 3D models & reconstruction jobs
    const isDone = (s: string) => ['done', 'completed', 'succeeded'].includes((s || '').toLowerCase());
    const isFailed = (s: string) => ['failed', 'error'].includes((s || '').toLowerCase());
    const isRunning = (s: string) => ['running', 'processing', 'in_progress'].includes((s || '').toLowerCase());
    const modelsGenerated = reconstructionJobs.filter((j) => isDone(j.status)).length;
    const totalReconstructions = reconstructionJobs.length;

    // Print jobs
    const activePrintJobs = printJobs.filter((p) => p.status === 'PRINTING' || p.status === 'RESERVED' || p.status === 'ISSUED').length;
    const completedPrints = printJobs.filter((p) => p.status === 'COMPLETED').length;
    const failedJobs = printJobs.filter((p) => p.status === 'FAILED').length;
    const totalGramsUsed = printJobs.reduce((acc, pj) => acc + (pj.estimatedGram || 0), 0);

    // Printers
    const onlinePrinters = printers.filter((p) => p.online && p.status !== 'OFFLINE').length;

    // 2. Revenue time series from real orders
    const revenueSeries: RevenueChartDataPoint[] = [];
    const numPoints = daysCutoff === 1 ? 12 : Math.min(daysCutoff, 30);
    const stepMs = windowMs / numPoints;
    for (let i = 0; i < numPoints; i++) {
      const windowStart = cutoffMs + i * stepMs;
      if (windowStart > nowMs) break; // the rest of today has not happened yet
      const windowEnd = windowStart + stepMs;
      const pointTime = new Date(windowStart);
      const windowOrders = orders.filter((o) => inWindow(o.createdAt, windowStart, windowEnd));
      const paidInWindow = revenueOrders.filter((o) => inWindow(o.paidAt, windowStart, windowEnd));
      const pointRevenue = revenueOf(paidInWindow);
      const paidCount = paidInWindow.length;
      revenueSeries.push({
        date: pointTime.getTime(),
        dateLabel: daysCutoff === 1
          ? `${pointTime.getHours()}:00`
          : `${pointTime.getDate()}/${pointTime.getMonth() + 1}`,
        revenue: pointRevenue,
        orders: windowOrders.length,
        aov: paidCount > 0 ? Math.round(pointRevenue / paidCount) : 0,
      });
    }

    // Sparklines: the last seven buckets of the selected range
    const sparkBuckets = 7;
    const sparkStep = windowMs / sparkBuckets;
    const sparkline = <T,>(items: T[], dateOf: (item: T) => string | undefined, measure: (bucket: T[]) => number) =>
      Array.from({ length: sparkBuckets }, (_, i) => {
        const from = cutoffMs + i * sparkStep;
        return measure(items.filter((item) => inWindow(dateOf(item), from, from + sparkStep)));
      });

    // 3. Order status breakdown
    const statusCounts: Record<string, number> = {
      COMPLETED: 0,
      SHIPPED: 0,
      PRINTING: 0,
      PROCESSING: 0,
      PENDING: 0,
      CANCELLED: 0,
    };
    recentOrders.forEach((o) => {
      const s = (o.status || '').toUpperCase();
      if (s === 'COMPLETED' || s === 'DELIVERED') statusCounts.COMPLETED++;
      else if (s === 'SHIPPED' || s === 'READY') statusCounts.SHIPPED++;
      else if (s === 'PRINTING') statusCounts.PRINTING++;
      else if (s === 'PROCESSING' || s === 'CONFIRMED') statusCounts.PROCESSING++;
      else if (s === 'CANCELLED' || s === 'REFUNDED') statusCounts.CANCELLED++;
      else statusCounts.PENDING++;
    });
    const orderStatusTotal = Object.values(statusCounts).reduce((a, b) => a + b, 0);
    const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    const orderStatusSeries: OrderStatusDataPoint[] = [
      { status: 'COMPLETED', statusLabel: 'Hoàn thành', count: statusCounts.COMPLETED, percentage: pct(statusCounts.COMPLETED, orderStatusTotal), color: '#466253' },
      { status: 'SHIPPED', statusLabel: 'Đang giao hàng', count: statusCounts.SHIPPED, percentage: pct(statusCounts.SHIPPED, orderStatusTotal), color: '#7C5CFC' },
      { status: 'PRINTING', statusLabel: 'Đang in 3D', count: statusCounts.PRINTING, percentage: pct(statusCounts.PRINTING, orderStatusTotal), color: '#5F3ADD' },
      { status: 'PROCESSING', statusLabel: 'Đang xử lý', count: statusCounts.PROCESSING, percentage: pct(statusCounts.PROCESSING, orderStatusTotal), color: '#7857F8' },
      { status: 'PENDING', statusLabel: 'Chờ xác nhận/thanh toán', count: statusCounts.PENDING, percentage: pct(statusCounts.PENDING, orderStatusTotal), color: '#FFBFAE' },
      { status: 'CANCELLED', statusLabel: 'Đã hủy', count: statusCounts.CANCELLED, percentage: pct(statusCounts.CANCELLED, orderStatusTotal), color: '#6A6282' },
    ];

    // 4. Reconstruction jobs by status and tier
    const tierCount = (match: (s: string) => boolean, tier: string) =>
      reconstructionJobs.filter((j) => match(j.status) && j.tier === tier).length;
    const isQueued = (s: string) => !isDone(s) && !isFailed(s) && !isRunning(s);
    const reconstructionSeries: ReconstructionTierDataPoint[] = [
      { status: 'QUEUED', statusLabel: 'Chờ xử lý', match: isQueued },
      { status: 'RUNNING', statusLabel: 'Đang tái tạo (GPU)', match: isRunning },
      { status: 'COMPLETED', statusLabel: 'Hoàn tất', match: isDone },
      { status: 'FAILED', statusLabel: 'Thất bại', match: isFailed },
    ].map(({ status, statusLabel, match }) => {
      const preview = tierCount(match, 'PREVIEW');
      const highQuality = tierCount(match, 'HIGH_QUALITY');
      return { status, statusLabel, preview, highQuality, total: preview + highQuality };
    });

    // 5. Material usage from print jobs (cost is not known on the client, so it is 0)
    const materialColors = ['#7C5CFC', '#FFBFAE', '#C9E8D5', '#ECE3FF', '#28243D', '#466253'];
    const gramsByMaterial = new Map<string, number>();
    printJobs.forEach((pj) => {
      const name = pj.materialName || 'Chưa rõ vật liệu';
      gramsByMaterial.set(name, (gramsByMaterial.get(name) || 0) + (pj.estimatedGram || 0));
    });
    const materialUsageSeries: MaterialUsageDataPoint[] = [...gramsByMaterial.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([material, usageGram], idx) => ({
        material,
        materialType: '',
        usageGram: Math.round(usageGram),
        percentage: pct(usageGram, totalGramsUsed),
        costVnd: 0,
        color: materialColors[idx % materialColors.length],
      }));

    // 6. Printer fleet: only what the printers and their jobs report
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const printerFleet: PrinterFleetItem[] = printers.map((p) => {
      const jobs = printJobs.filter((pj) => (pj.printerId && pj.printerId === p.id) || (!pj.printerId && pj.printerName === p.name));
      const done = jobs.filter((pj) => pj.status === 'COMPLETED').length;
      const failed = jobs.filter((pj) => pj.status === 'FAILED').length;
      const current = jobs.find((pj) => pj.status === 'PRINTING');
      const isBusy = p.status === 'PRINTING' || p.status === 'PREPARING';
      return {
        id: p.id,
        name: p.name,
        model: p.model || '',
        serialNumber: p.serialNumber,
        status: p.status,
        online: p.online,
        utilizationRate: isBusy ? 100 : 0,
        successRate: done + failed > 0 ? Math.round((done / (done + failed)) * 100) : 0,
        jobsToday: jobs.filter((pj) => inWindow(pj.createdAt, startOfToday, nowMs + 1)).length,
        completedJobsTotal: done,
        currentJobNumber: current?.jobNumber,
        currentMaterial: current?.materialName,
        lastSeenAt: p.lastSeenAt,
      };
    });

    // 7. Recent activity: real print jobs, orders and stock movements only
    const recentActivities: ActivityTimelineItem[] = [];
    printJobs.slice(0, 3).forEach((pj) => {
      recentActivities.push({
        id: `act-pj-${pj.id}`,
        timestamp: pj.createdAt,
        timeFormatted: new Date(pj.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        type: 'print_job',
        title: `Lệnh in ${pj.jobNumber || pj.id.substring(0, 8)} ${pj.status === 'COMPLETED' ? 'đã hoàn thành' : pj.status === 'PRINTING' ? 'bắt đầu in' : 'đã cập nhật'}`,
        description: `Vật liệu: ${pj.materialName || pj.materialSku}${pj.printerName ? ` • Máy: ${pj.printerName}` : ''}`,
        severity: pj.status === 'COMPLETED' ? 'success' : pj.status === 'FAILED' ? 'error' : 'info',
        referenceId: pj.id,
      });
    });
    orders.slice(0, 3).forEach((ord) => {
      recentActivities.push({
        id: `act-ord-${ord.id}`,
        timestamp: ord.createdAt,
        timeFormatted: new Date(ord.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        type: 'order',
        title: `Đơn hàng mới #${ord.orderCode || ord.id.substring(0, 8)}`,
        description: `Khách: ${ord.recipientName} • Trị giá: ${orderValue(ord).toLocaleString('vi-VN')} ₫`,
        severity: 'info',
        referenceId: ord.id,
      });
    });
    if (managerStats?.recentStockMovements && managerStats.recentStockMovements.length > 0) {
      const mov = managerStats.recentStockMovements[0];
      recentActivities.push({
        id: `act-mov-${mov.id}`,
        timestamp: mov.createdAt,
        timeFormatted: new Date(mov.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        type: 'inventory',
        title: `Biến động kho: ${mov.movementType} ${mov.materialSku}`,
        description: `Kho: ${mov.warehouseName} • SL: ${mov.quantity > 0 ? `+${mov.quantity}` : mov.quantity}`,
        severity: 'warning',
      });
    }
    recentActivities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // 8. Summary
    const summary: DashboardSummary = {
      totalOrders: totalOrderCount,
      revenueVnd,
      activeCustomers,
      modelsGenerated,
      reconstructionJobs: totalReconstructions,
      activePrintJobs,
      completedPrints,
      failedJobs,
      onlinePrinters,
      totalPrinters: printers.length,
      materialUsageGram: totalGramsUsed,

      // Only orders carry dates on both windows here; other deltas are not known and stay 0.
      ordersDeltaPct: pctChange(totalOrderCount, previousOrders.length),
      revenueDeltaPct: pctChange(revenueVnd, revenueBetween(cutoffMs - windowMs, nowMs - windowMs + 1)),
      customersDeltaPct: pctChange(activeCustomers, previousCustomers),
      modelsDeltaPct: 0,
      reconstructionDeltaPct: 0,
      activePrintJobsDeltaPct: 0,
      completedPrintsDeltaPct: 0,
      failedJobsDeltaPct: 0,
      materialUsageDeltaPct: 0,

      ordersSparkline: sparkline(orders, (o) => o.createdAt, (b) => b.length),
      revenueSparkline: sparkline(revenueOrders, (o) => o.paidAt, revenueOf),
      customersSparkline: sparkline(orders, (o) => o.createdAt, (b) => new Set(b.map((o) => o.userId)).size),
      modelsSparkline: sparkline(reconstructionJobs, (j) => j.updatedAt || j.createdAt, (b) => b.filter((j) => isDone(j.status)).length),
      printJobsSparkline: sparkline(printJobs, (pj) => pj.createdAt, (b) => b.length),
    };

    const finishedJobs = completedPrints + failedJobs;
    const fleetMetrics: FleetMetrics = {
      overallUtilization: pct(printers.filter((p) => p.status === 'PRINTING' || p.status === 'PREPARING').length, printers.length),
      successRate: finishedJobs > 0 ? Math.round((completedPrints / finishedJobs) * 1000) / 10 : 0,
      failureRate: finishedJobs > 0 ? Math.round((failedJobs / finishedJobs) * 1000) / 10 : 0,
      avgPrintMinutes: 0,
      totalGramsUsed,
    };

    return {
      summary,
      revenueSeries,
      orderStatusSeries,
      reconstructionSeries,
      materialUsageSeries,
      printerFleet,
      fleetMetrics,
      recentActivities,
      meta: {
        timeRange,
        lastUpdated: new Date().toLocaleTimeString('vi-VN'),
        isRealTime: true,
        warehouseName: managerStats?.totalWarehouses ? 'Toàn bộ xưởng in & kho hàng' : undefined,
      },
    };
  },
};
