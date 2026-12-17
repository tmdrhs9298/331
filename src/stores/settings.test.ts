import { describe, expect, it } from 'vitest';
import { DEFAULT_REGION } from '../weather/regions';
import { DEFAULT_INDICES, DEFAULT_SETTINGS, isStockSymbol, MAX_WATCHLIST, normalizeSettings } from './settings';

describe('normalizeSettings — stocks & weather', () => {
  it('defaults: both new modules on, empty watchlist, Seoul', () => {
    const s = normalizeSettings({});
    expect(s.modules.stocks).toBe(true);
    expect(s.modules.weather).toBe(true);
    expect(s.watchlist).toEqual([]);
    expect(s.region).toEqual(DEFAULT_REGION);
    expect(s.collapsed).toEqual({ notes: false, stocks: false, weather: false });
    expect(DEFAULT_SETTINGS.region).toEqual(DEFAULT_REGION);
  });

  it('turns the new modules on for settings saved by an older version', () => {
    const s = normalizeSettings({ modules: { clock: true, notes: false, ticker: true } });
    expect(s.modules).toEqual({ clock: true, notes: false, ticker: true, stocks: true, weather: true });
  });

  it('cleans the watchlist: drops invalid and duplicate symbols, caps the size', () => {
    const many = Array.from({ length: 14 }, (_, i) => `KR:${String(100000 + i)}`);
    const s = normalizeSettings({ watchlist: ['KR:005930', 'bad', 'KR:005930', 42, ...many] });
    expect(s.watchlist[0]).toBe('KR:005930');
    expect(s.watchlist).toHaveLength(MAX_WATCHLIST);
    expect(new Set(s.watchlist).size).toBe(s.watchlist.length);
    expect(s.watchlist.every(isStockSymbol)).toBe(true);
  });

  it('never keeps the default indices inside the watchlist', () => {
    expect(normalizeSettings({ watchlist: ['KR:KOSPI', 'US:NVDA'] }).watchlist).toEqual(['US:NVDA']);
  });

  it('replaces a region outside Korea or with a broken shape', () => {
    expect(normalizeSettings({ region: { label: 'x', lat: 0, lon: 0 } }).region).toEqual(DEFAULT_REGION);
    expect(normalizeSettings({ region: { label: '', lat: 37.38, lon: 127.12 } }).region).toEqual(DEFAULT_REGION);
    expect(normalizeSettings({ region: 'seoul' }).region).toEqual(DEFAULT_REGION);
  });

  it('keeps a valid region', () => {
    const r = { label: '경기 성남시 분당구', lat: 37.383, lon: 127.119 };
    expect(normalizeSettings({ region: r }).region).toEqual(r);
  });
});

describe('isStockSymbol (same rule as the backend)', () => {
  it.each(['KR:KOSPI', 'KR:KOSDAQ', 'KR:005930', 'US:NVDA', 'US:^GSPC', 'US:BRK.B'])('accepts %s', (s) => {
    expect(isStockSymbol(s)).toBe(true);
  });
  it.each(['KR:12345', 'KR:KOSPI2', 'US:nvda', 'US:', 'US:A&B', 'JP:7203', '', 'KR:', 'US:^'])('rejects %s', (s) => {
    expect(isStockSymbol(s)).toBe(false);
  });
});

it('default indices are KOSPI, KOSDAQ, S&P 500, NASDAQ', () => {
  expect(DEFAULT_INDICES).toEqual(['KR:KOSPI', 'KR:KOSDAQ', 'US:^GSPC', 'US:^IXIC']);
});
