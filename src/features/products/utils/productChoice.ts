import type { Product } from '../types/product.types';
import type { RequestedProduct } from '../../orders/types/order.types';

/**
 * What the customer picked on a product page before being sent to create a 3D model. It is kept in the browser until
 * the custom order is sent: first for the tab (login may happen in between), then under the scan it was started for.
 */
export interface ProductChoice extends RequestedProduct {
  name: string;
  listedPrice: number;
}

const PENDING_KEY = 'memento3d:pending-product-choice';
const scanKey = (scanId: string) => `memento3d:product-choice:${scanId}`;
const MIN_HEIGHT_CM = 8;
const MAX_HEIGHT_CM = 20;
const DEFAULT_HEIGHT_CM = 12;

function parse(raw: string | null): ProductChoice | null {
  try {
    const value = JSON.parse(raw ?? 'null');
    return typeof value?.productId === 'string' && typeof value.name === 'string'
      && typeof value.listedPrice === 'number' && Number.isInteger(value.quantity) ? value : null;
  } catch { return null; }
}

/** Remembers the choice and returns the model creation URL. The URL names the product so a stale choice is never reused. */
export function startModelForProduct(product: Product, options: Partial<Omit<RequestedProduct, 'productId'>> = {}): string {
  const choice: ProductChoice = {
    ...options, productId: product.id, quantity: options.quantity ?? 1, name: product.name, listedPrice: product.price,
  };
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(choice)); } catch { /* The customer can still describe it in the order note. */ }
  return `/create-keepsake?product=${encodeURIComponent(product.id)}`;
}

export function readPendingChoice(productId: string | null): ProductChoice | null {
  if (!productId) return null;
  try {
    const choice = parse(sessionStorage.getItem(PENDING_KEY));
    return choice?.productId === productId ? choice : null;
  } catch { return null; }
}

export function saveChoiceForScan(scanId: string, choice: ProductChoice | null) {
  try {
    if (choice) localStorage.setItem(scanKey(scanId), JSON.stringify(choice));
    else localStorage.removeItem(scanKey(scanId));
  } catch { /* Storage may be disabled; ordering still works without the choice. */ }
}

export function readChoiceForScan(scanId: string | undefined): ProductChoice | null {
  if (!scanId) return null;
  try { return parse(localStorage.getItem(scanKey(scanId))); } catch { return null; }
}

/** Only the fields the server accepts: it takes the name and listed price from the catalog itself. */
export function toRequestedProduct({ productId, quantity, size, material, base, note }: ProductChoice): RequestedProduct {
  return { productId, quantity, size, material, base, note };
}

/** First centimetre value of the chosen size, or else of the product name, when a custom print can be that tall. */
export function suggestedHeight(choice: ProductChoice | null): { heightCm: number; outOfRange: boolean } {
  const match = /(\d+(?:[.,]\d+)?)(?:\s*-\s*\d+(?:[.,]\d+)?)?\s*cm/i.exec(choice?.size ?? choice?.name ?? '');
  if (!match) return { heightCm: DEFAULT_HEIGHT_CM, outOfRange: false };
  const height = Math.round(Number(match[1].replace(',', '.')));
  const outOfRange = height < MIN_HEIGHT_CM || height > MAX_HEIGHT_CM;
  return { heightCm: outOfRange ? DEFAULT_HEIGHT_CM : height, outOfRange };
}
