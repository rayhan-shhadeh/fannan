export type { paths, components, operations } from './generated.js';

export type Money = { amountMinor: number; currency: 'ILS' };

export function formatIls(amountMinor: number, locale: 'ar' | 'en' = 'en'): string {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError('amountMinor must be a safe integer');
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-PS' : 'en-IL', {
    style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}
