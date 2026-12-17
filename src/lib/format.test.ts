import { describe, expect, it } from 'vitest';
import {
  convert,
  formatChangeRate,
  formatForCopy,
  formatIndex,
  formatOutput,
  mapCaret,
  sanitizeAmount,
  formatStockPrice,
  toInputText,
  trendOf,
} from './format';

describe('sanitizeAmount', () => {
  it('groups digits and drops junk', () => {
    expect(sanitizeAmount('12a34 USDT', 'usdt-krw')).toEqual({ display: '1,234', raw: '1234' });
  });
  it('keeps a single decimal point in USDT mode', () => {
    expect(sanitizeAmount('1,234.5.6', 'usdt-krw')).toEqual({ display: '1,234.56', raw: '1234.56' });
  });
  it('keeps a trailing dot while typing', () => {
    expect(sanitizeAmount('30.', 'usdt-krw')).toEqual({ display: '30.', raw: '30.' });
  });
  it('prefixes a bare dot with zero', () => {
    expect(sanitizeAmount('.5', 'usdt-krw')).toEqual({ display: '0.5', raw: '0.5' });
  });
  it('cuts a pasted fraction in KRW mode instead of merging it', () => {
    expect(sanitizeAmount('1,234.56', 'krw-usdt')).toEqual({ display: '1,234', raw: '1234' });
  });
  it('strips leading zeros', () => {
    expect(sanitizeAmount('000120', 'krw-usdt')).toEqual({ display: '120', raw: '120' });
  });
  it('returns empty for nothing valid', () => {
    expect(sanitizeAmount('abc', 'usdt-krw')).toEqual({ display: '', raw: '' });
  });
  it('limits integer length and decimals', () => {
    expect(sanitizeAmount('99999999999999999', 'krw-usdt').raw).toBe('9999999999999');
    expect(sanitizeAmount('1.1234567', 'usdt-krw').raw).toBe('1.123456');
  });
});

describe('mapCaret', () => {
  it('keeps caret after the same digit when commas appear', () => {
    // typed "1234|" -> "1,234|"
    expect(mapCaret('1234', 4, '1,234')).toBe(5);
    // caret after "12" in "1234" -> after "12" in "1,234"
    expect(mapCaret('1234', 2, '1,234')).toBe(3);
  });
  it('handles caret at start', () => {
    expect(mapCaret('1234', 0, '1,234')).toBe(0);
  });
});

describe('convert / format', () => {
  it('converts both directions', () => {
    expect(convert(30, 1363, 'usdt-krw')).toBe(40890);
    expect(convert(40890, 1363, 'krw-usdt')).toBeCloseTo(30);
  });
  it('rejects invalid prices', () => {
    expect(convert(30, 0, 'usdt-krw')).toBeNull();
    expect(convert(30, Number.NaN, 'usdt-krw')).toBeNull();
  });
  it('formats output with the right precision', () => {
    expect(formatOutput(40890.4, 'usdt-krw')).toBe('40,890');
    expect(formatOutput(29.996, 'krw-usdt')).toBe('30.00');
    expect(formatOutput(1234.5, 'krw-usdt')).toBe('1,234.50');
  });
  it('formats copy text', () => {
    expect(formatForCopy(40890.4, 'usdt-krw', 'plain')).toBe('40890');
    expect(formatForCopy(40890.4, 'usdt-krw', 'comma')).toBe('40,890');
    expect(formatForCopy(1234.5, 'krw-usdt', 'plain')).toBe('1234.50');
    expect(formatForCopy(1234.5, 'krw-usdt', 'comma')).toBe('1,234.50');
  });
  it('turns a result into input text for the swapped mode', () => {
    expect(toInputText(40890.4, 'usdt-krw')).toBe('40890');
    expect(toInputText(30, 'krw-usdt')).toBe('30');
    expect(toInputText(29.5, 'krw-usdt')).toBe('29.5');
  });
});

describe('change rate', () => {
  it('signs and rounds', () => {
    expect(formatChangeRate(0.0012)).toBe('+0.12%');
    expect(formatChangeRate(-0.0080058224)).toBe('-0.80%');
    expect(formatChangeRate(0.00001)).toBe('0.00%');
  });
  it('maps trend with the same rounding as the label', () => {
    expect(trendOf(0.0012)).toBe('rise');
    expect(trendOf(-0.0012)).toBe('fall');
    expect(trendOf(0.00001)).toBe('even');
  });
});

describe('stock prices', () => {
  it('formats KRW stocks as whole won with commas', () => {
    expect(formatStockPrice(180800, 'KRW')).toBe('180,800');
  });
  it('formats USD prices with two decimals', () => {
    expect(formatStockPrice(123.28, 'USD')).toBe('123.28');
    expect(formatStockPrice(23448.498, 'USD')).toBe('23,448.50');
    expect(formatStockPrice(5, 'USD')).toBe('5.00');
  });
  it('formats index points with two decimals', () => {
    expect(formatIndex(5153.66)).toBe('5,153.66');
    expect(formatIndex(743.4)).toBe('743.40');
  });
});
