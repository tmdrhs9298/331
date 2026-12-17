import type { Quote } from '../lib/tauri';

const KR_OPEN_MS = 10_000;
const US_OPEN_MS = 30_000;
const CLOSED_MS = 300_000;
const FAILED_MS = 60_000;

/** How long to wait before the next quote request, from what the last one returned. */
export function nextStocksDelay(quotes: Quote[], ok: boolean): number {
  if (!ok) return FAILED_MS;
  if (quotes.some((q) => q.marketOpen && q.currency === 'KRW')) return KR_OPEN_MS;
  if (quotes.some((q) => q.marketOpen)) return US_OPEN_MS;
  return CLOSED_MS;
}
