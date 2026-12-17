/**
 * Number parsing / formatting for the calculator and price displays.
 * Pure functions only — covered by format.test.ts.
 */

export type CalcMode = 'usdt-krw' | 'krw-usdt';

/** Max digits before the decimal point; beyond this numbers stop being meaningful here. */
const MAX_INT_DIGITS = 13;
const MAX_USDT_DECIMALS = 6;

const krw = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
const usdt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export interface SanitizedInput {
  /** What the input box should show (grouped with commas). */
  display: string;
  /** Canonical value without grouping, e.g. "1234.5" — '' when empty. */
  raw: string;
}

/**
 * Filter what the user typed or pasted down to a valid amount.
 * Only digits, one decimal point (USDT mode only) and commas survive; commas are
 * re-generated so the user never has to type them.
 */
export function sanitizeAmount(input: string, mode: CalcMode): SanitizedInput {
  const allowDecimal = mode === 'usdt-krw';
  let intPart = '';
  let fracPart = '';
  let seenDot = false;
  // In KRW mode a pasted fraction ("1,234.56") is cut off instead of being glued onto the integer.
  let ignoreRest = false;

  for (const ch of input) {
    if (ignoreRest) break;
    if (ch === '.' && !allowDecimal) {
      ignoreRest = true;
    } else if (ch >= '0' && ch <= '9') {
      if (seenDot) {
        if (fracPart.length < MAX_USDT_DECIMALS) fracPart += ch;
      } else if (intPart.length < MAX_INT_DIGITS) {
        intPart += ch;
      }
    } else if (ch === '.' && allowDecimal && !seenDot) {
      seenDot = true;
    }
    // everything else (letters, spaces, commas, currency signs) is dropped
  }

  // strip leading zeros but keep a single "0" before a decimal point
  intPart = intPart.replace(/^0+(?=\d)/, '');
  if (seenDot && intPart === '') intPart = '0';

  if (intPart === '' && !seenDot) return { display: '', raw: '' };

  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const raw = seenDot ? `${intPart}.${fracPart}` : intPart;
  const display = seenDot ? `${groupedInt}.${fracPart}` : groupedInt;
  return { display, raw };
}

/** Caret position in the re-formatted string that keeps the caret after the same significant char. */
export function mapCaret(before: string, caret: number, after: string): number {
  const significant = (s: string) => s.replace(/[^0-9.]/g, '').length;
  const target = significant(before.slice(0, caret));
  if (target === 0) return 0;
  let count = 0;
  for (let i = 0; i < after.length; i++) {
    if (/[0-9.]/.test(after[i] ?? '')) count++;
    if (count >= target) return i + 1;
  }
  return after.length;
}

export function parseAmount(raw: string): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Convert an amount in the input currency into the output currency. */
export function convert(amount: number, price: number, mode: CalcMode): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(price) || price <= 0) return null;
  return mode === 'usdt-krw' ? amount * price : amount / price;
}

/** Round to the precision we show: whole won for KRW, cents for USDT. */
export function roundOutput(value: number, mode: CalcMode): number {
  if (mode === 'usdt-krw') return Math.round(value);
  return Math.round(value * 100) / 100;
}

export function formatOutput(value: number, mode: CalcMode): string {
  return mode === 'usdt-krw' ? krw.format(roundOutput(value, mode)) : usdt.format(roundOutput(value, mode));
}

/** Text placed on the clipboard. "plain" keeps it paste-friendly for forms and spreadsheets. */
export function formatForCopy(value: number, mode: CalcMode, style: 'plain' | 'comma'): string {
  const rounded = roundOutput(value, mode);
  if (style === 'comma') return mode === 'usdt-krw' ? grouped.format(rounded) : usdt.format(rounded);
  return mode === 'usdt-krw' ? String(rounded) : rounded.toFixed(2);
}

/** Same value expressed as input text for the opposite mode (used when swapping direction). */
export function toInputText(value: number, mode: CalcMode): string {
  const rounded = roundOutput(value, mode);
  return mode === 'usdt-krw' ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

export function formatKrwPrice(price: number): string {
  // Low-priced quotes (e.g. < 100원) keep two decimals the way exchanges show them.
  if (price < 100) return price.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  return krw.format(price);
}

export function formatChangeRate(rate: number): string {
  const pct = rate * 100;
  const rounded = Math.round(pct * 100) / 100;
  if (rounded === 0) return '0.00%';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}%`;
}

export type Trend = 'rise' | 'fall' | 'even';

export function trendOf(rate: number): Trend {
  const rounded = Math.round(rate * 10000);
  if (rounded > 0) return 'rise';
  if (rounded < 0) return 'fall';
  return 'even';
}

const twoDecimals = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Stock price as the exchanges show it: whole won for KRW, cents for USD. */
export function formatStockPrice(price: number, currency: string): string {
  return currency === 'USD' ? twoDecimals.format(price) : krw.format(price);
}

/** Index points (KOSPI, S&P 500 …) always keep two decimals. */
export function formatIndex(value: number): string {
  return twoDecimals.format(value);
}
