// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomPrintOrderModal } from '../features/reconstruction/components/CustomPrintOrderModal';
import { CustomPrintDesignPanel } from '../features/orders/components/CustomPrintDesignPanel';
import {
  readChoiceForScan, readPendingChoice, saveChoiceForScan, startModelForProduct, suggestedHeight,
  type ProductChoice,
} from '../features/products/utils/productChoice';
import type { Product } from '../features/products/types/product.types';
import type { OrderResponse } from '../features/orders/types/order.types';
import type { CustomizationDraft, CustomizationScene } from '../services/modelCustomizationService';
import { mountPage, setupDom, until } from './domHarness';

const api = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../features/orders/api/orderApi', () => ({ orderApi: { create: api.create } }));
vi.mock('../features/orders/api/customPrintApi', () => ({ customPrintApi: { get: () => new Promise(() => {}) } }));

const product: Product = {
  id: 'p-1', name: 'Tượng Đôi (16cm)', slug: 'tuong-doi', price: 520000, images: [], active: true, featured: false,
  availability: 'AVAILABLE', requiresPersonalModel: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};
const choice: ProductChoice = {
  productId: 'p-1', name: product.name, listedPrice: 520000, quantity: 2, size: 'Museum Monument (20-24cm)', note: 'Khắc 10 năm',
};
const scene = { modelOutputId: 'out-1', fitResultId: 'fit-1', assets: [] } as unknown as CustomizationScene;
const draft = { revision: 3, selection: {} } as unknown as CustomizationDraft;

let mounted: Awaited<ReturnType<typeof mountPage>> | undefined;
beforeEach(() => { setupDom(); sessionStorage.clear(); localStorage.clear(); api.create.mockReset(); });
afterEach(async () => { await mounted?.close(); mounted = undefined; vi.restoreAllMocks(); });

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
async function type(id: string, value: string) {
  const field = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submitOrder() {
  await type('recipientName', 'Khách'); await type('phone', '0901234567'); await type('shippingAddress', 'Địa chỉ');
  await act(async () => { document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click(); });
  await act(async () => { button('Gửi yêu cầu đặt sản xuất').click(); });
}

describe('product choice storage', () => {
  it('keeps the choice for the product named in the URL only', () => {
    expect(startModelForProduct(product, { quantity: 2 })).toBe('/create-keepsake?product=p-1');
    expect(readPendingChoice('p-1')).toMatchObject({ name: 'Tượng Đôi (16cm)', listedPrice: 520000, quantity: 2 });
    expect(readPendingChoice('p-2')).toBeNull();
    expect(readPendingChoice(null)).toBeNull();
  });
  it('ignores a damaged stored choice', () => {
    localStorage.setItem('memento3d:product-choice:s-1', '{"productId":1}');
    expect(readChoiceForScan('s-1')).toBeNull();
  });
  it('suggests a printable height from the size, then the product name', () => {
    expect(suggestedHeight(choice)).toEqual({ heightCm: 20, outOfRange: false });
    expect(suggestedHeight({ ...choice, size: undefined })).toEqual({ heightCm: 16, outOfRange: false });
    expect(suggestedHeight({ ...choice, size: 'Mini Charm (5-6cm)' })).toEqual({ heightCm: 12, outOfRange: true });
    expect(suggestedHeight(null)).toEqual({ heightCm: 12, outOfRange: false });
  });
});

describe('custom print order', () => {
  it('sends the chosen product without its client-side name or price', async () => {
    saveChoiceForScan('s-1', choice); api.create.mockResolvedValue({ id: 'o-1' });
    mounted = await mountPage(<CustomPrintOrderModal scene={scene} draft={draft} scanId="s-1" onClose={() => {}} />, '*');
    expect(document.body.textContent).toContain('Món đã chọn: Tượng Đôi (16cm), số lượng 2');
    await submitOrder();
    await until(() => expect(api.create).toHaveBeenCalledTimes(1));
    const payload = JSON.parse(JSON.stringify(api.create.mock.calls[0][0]));
    expect(payload.requestedHeightCm).toBe(20);
    expect(payload.requestedProduct).toEqual({ productId: 'p-1', quantity: 2, size: 'Museum Monument (20-24cm)', note: 'Khắc 10 năm' });
  });
  it('lets the customer drop the product', async () => {
    saveChoiceForScan('s-1', choice); api.create.mockResolvedValue({ id: 'o-1' });
    mounted = await mountPage(<CustomPrintOrderModal scene={scene} draft={draft} scanId="s-1" onClose={() => {}} />, '*');
    await act(async () => { button('Bỏ món này').click(); });
    await submitOrder();
    await until(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0].requestedProduct).toBeUndefined();
    expect(readChoiceForScan('s-1')).toBeNull();
  });
  it('can still be sent after the product stopped being sold', async () => {
    saveChoiceForScan('s-1', choice);
    api.create.mockRejectedValueOnce({ status: 400, data: { errorCode: 'PRODUCT_INACTIVE' } }).mockResolvedValue({ id: 'o-1' });
    mounted = await mountPage(<CustomPrintOrderModal scene={scene} draft={draft} scanId="s-1" onClose={() => {}} />, '*');
    await submitOrder();
    await until(() => expect(document.body.textContent).toContain('đã ngừng bán'));
    await act(async () => { button('Gửi yêu cầu đặt sản xuất').click(); });
    await until(() => expect(api.create).toHaveBeenCalledTimes(2));
    expect(api.create.mock.calls[1][0].requestedProduct).toBeUndefined();
  });
  it('shows the chosen product to the workshop', async () => {
    const order = { id: 'o-1', totalPrice: 0, items: [{ customization: { kind: 'CUSTOM_PRINT_V1', requestedProduct: choice } }] };
    mounted = await mountPage(<CustomPrintDesignPanel order={order as unknown as OrderResponse} manager />, '*');
    expect(mounted.host.textContent).toContain('Món đã chọn: Tượng Đôi (16cm), số lượng 2');
    expect(mounted.host.textContent).toContain('chỉ để tham khảo');
  });
});
