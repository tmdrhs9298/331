import { isStockSymbol } from '../stores/settings';

/** "005930" → "KR:005930", "nvda" → "US:NVDA"; null when it cannot be a symbol. */
export function parseSymbolInput(text: string): string | null {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  // Digits only means a Korean code; a wrong length is a typo, not a US ticker.
  if (/^\d+$/.test(t) && t.length !== 6) return null;
  const candidate = t.startsWith('KR:') || t.startsWith('US:') ? t : /^\d{6}$/.test(t) ? `KR:${t}` : `US:${t}`;
  return isStockSymbol(candidate) ? candidate : null;
}
