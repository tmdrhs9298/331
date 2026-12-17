import { beforeEach, describe, expect, it } from 'vitest';
import type { Quote } from '../lib/tauri';
import { nextStocksDelay } from './schedule';
import { useStocks } from './store';
import { parseSymbolInput } from './symbols';

const q = (over: Partial<Quote> = {}): Quote => ({
  name: '삼성전자',
  price: 180800,
  changeRate: 3.91,
  currency: 'KRW',
  marketOpen: false,
  ...over,
});

describe('nextStocksDelay', () => {
  it('polls every 10s while the Korean market is open', () => {
    expect(nextStocksDelay([q({ marketOpen: true }), q({ currency: 'USD', marketOpen: true })], true)).toBe(10_000);
  });
  it('polls every 30s while only the US market is open', () => {
    expect(nextStocksDelay([q(), q({ currency: 'USD', marketOpen: true })], true)).toBe(30_000);
  });
  it('checks every 5 minutes when both markets are closed', () => {
    expect(nextStocksDelay([q(), q({ currency: 'USD' })], true)).toBe(300_000);
    expect(nextStocksDelay([], true)).toBe(300_000);
  });
  it('retries after a minute when the request failed', () => {
    expect(nextStocksDelay([q({ marketOpen: true })], false)).toBe(60_000);
  });
});

describe('useStocks store', () => {
  beforeEach(() => useStocks.setState(useStocks.getInitialState(), true));

  it('stores quotes and clears an earlier error for that symbol', () => {
    useStocks.setState({ errors: { 'KR:005930': '시세를 불러오지 못했어요.' } });
    useStocks.getState().applyOutcomes([{ symbol: 'KR:005930', quote: q(), error: null }]);
    const s = useStocks.getState();
    expect(s.quotes['KR:005930']?.price).toBe(180800);
    expect(s.errors['KR:005930']).toBeUndefined();
    expect(s.settled).toBe(true);
    expect(s.failed).toBe(false);
    expect(s.receivedAt).not.toBeNull();
  });

  it('keeps the last quote when one symbol fails, and records the error', () => {
    useStocks.getState().applyOutcomes([{ symbol: 'KR:005930', quote: q(), error: null }]);
    useStocks.getState().applyOutcomes([
      { symbol: 'KR:005930', quote: null, error: '시세를 불러오지 못했어요.' },
      { symbol: 'US:NVDA', quote: q({ name: 'NVIDIA', currency: 'USD' }), error: null },
    ]);
    const s = useStocks.getState();
    expect(s.quotes['KR:005930']?.price).toBe(180800);
    expect(s.errors['KR:005930']).toBe('시세를 불러오지 못했어요.');
    expect(s.quotes['US:NVDA']?.name).toBe('NVIDIA');
  });

  it('a whole-request failure settles the skeleton but keeps old quotes', () => {
    useStocks.getState().applyOutcomes([{ symbol: 'KR:005930', quote: q(), error: null }]);
    useStocks.getState().markFailed();
    const s = useStocks.getState();
    expect(s.settled).toBe(true);
    expect(s.failed).toBe(true);
    expect(s.quotes['KR:005930']).toBeDefined();
  });

  it('live data replaces cached data and clears the cache flag', () => {
    useStocks.setState({ fromCache: true, settled: true });
    useStocks.getState().applyOutcomes([{ symbol: 'KR:005930', quote: q(), error: null }]);
    expect(useStocks.getState().fromCache).toBe(false);
  });

  it('a successful response after a failure clears the failed flag', () => {
    useStocks.getState().markFailed();
    useStocks.getState().applyOutcomes([{ symbol: 'KR:005930', quote: q(), error: null }]);
    expect(useStocks.getState().failed).toBe(false);
  });
});

describe('parseSymbolInput', () => {
  it.each([
    ['005930', 'KR:005930'],
    [' 005930 ', 'KR:005930'],
    ['nvda', 'US:NVDA'],
    ['brk.b', 'US:BRK.B'],
    ['^gspc', 'US:^GSPC'],
    ['kr:000660', 'KR:000660'],
  ])('%s → %s', (input, expected) => {
    expect(parseSymbolInput(input)).toBe(expected);
  });

  it.each(['', '   ', '12345', '삼성전자', 'A&B', 'TOOLONGTICKER1'])('rejects %j', (input) => {
    expect(parseSymbolInput(input)).toBeNull();
  });
});
