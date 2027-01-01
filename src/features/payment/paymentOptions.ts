import type { PaymentMethod } from '../orders/types/order.types';

/** Build with VITE_VNPAY_ENABLED=false to sell with cash on delivery only (no approved VNPAY account yet). */
export const VNPAY_ENABLED = (import.meta.env.VITE_VNPAY_ENABLED ?? '').trim().toLowerCase() !== 'false';

export const DEFAULT_PAYMENT_METHOD: PaymentMethod = VNPAY_ENABLED ? 'VNPAY' : 'CASH';
