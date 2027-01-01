import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (value: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_VNPAY_ENABLED', value);
  return import('./paymentOptions');
};

afterEach(() => vi.unstubAllEnvs());

describe('payment options', () => {
  it.each(['', 'true'])('offers VNPAY first when the flag is "%s"', async (value) => {
    const options = await load(value);
    expect(options.VNPAY_ENABLED).toBe(true);
    expect(options.DEFAULT_PAYMENT_METHOD).toBe('VNPAY');
  });

  it('falls back to cash on delivery when VNPAY is off', async () => {
    const options = await load('false');
    expect(options.VNPAY_ENABLED).toBe(false);
    expect(options.DEFAULT_PAYMENT_METHOD).toBe('CASH');
  });
});
