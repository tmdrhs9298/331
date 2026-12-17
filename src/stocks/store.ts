import { create } from 'zustand';
import { appStorage } from '../lib/storage';
import type { Quote, QuoteOutcome } from '../lib/tauri';

export interface StocksState {
  quotes: Record<string, Quote>;
  /** Per-symbol problem from the last response ("찾을 수 없는 종목이에요." …). */
  errors: Record<string, string>;
  receivedAt: number | null;
  /** First load finished (network or cache): stop showing skeletons. */
  settled: boolean;
  /** The last whole request failed (offline, server down). */
  failed: boolean;
  /** Quotes shown came from the disk cache; market open/closed is unknown until live data. */
  fromCache: boolean;
  applyOutcomes: (outcomes: QuoteOutcome[]) => void;
  markFailed: () => void;
}

const CACHE_KEY = 'stocks-cache';
const CACHE_WRITE_MS = 15_000;

export const useStocks = create<StocksState>()((set, get) => ({
  quotes: {},
  errors: {},
  receivedAt: null,
  settled: false,
  failed: false,
  fromCache: false,
  applyOutcomes: (outcomes) => {
    const quotes = { ...get().quotes };
    const errors = { ...get().errors };
    for (const o of outcomes) {
      if (o.quote) {
        quotes[o.symbol] = o.quote;
        delete errors[o.symbol];
      } else if (o.error) {
        errors[o.symbol] = o.error;
      }
    }
    set({ quotes, errors, receivedAt: Date.now(), settled: true, failed: false, fromCache: false });
    scheduleCacheWrite();
  },
  markFailed: () => set({ settled: true, failed: true }),
}));

let cacheTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleCacheWrite() {
  if (cacheTimer) return;
  cacheTimer = setTimeout(() => {
    cacheTimer = null;
    const { quotes, receivedAt } = useStocks.getState();
    if (receivedAt) appStorage.setItem(CACHE_KEY, JSON.stringify({ quotes, receivedAt }));
  }, CACHE_WRITE_MS);
}

function readQuote(v: unknown): Quote | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const price = Number(r.price);
  const changeRate = Number(r.changeRate);
  if (typeof r.name !== 'string' || !Number.isFinite(price) || price <= 0) return null;
  return {
    name: r.name,
    price,
    changeRate: Number.isFinite(changeRate) ? changeRate : 0,
    currency: r.currency === 'USD' ? 'USD' : 'KRW',
    // A cached quote is never "live": the market state is unknown until the next response.
    marketOpen: false,
  };
}

/** Last known quotes on startup, so the module is never empty offline. */
export async function loadCachedQuotes(): Promise<void> {
  try {
    const raw = await appStorage.getItem(CACHE_KEY);
    if (typeof raw !== 'string') return;
    const data = JSON.parse(raw) as { quotes?: unknown; receivedAt?: unknown };
    if (!data.quotes || typeof data.quotes !== 'object') return;
    const quotes: Record<string, Quote> = {};
    for (const [symbol, v] of Object.entries(data.quotes as Record<string, unknown>)) {
      const q = readQuote(v);
      if (q) quotes[symbol] = q;
    }
    if (Object.keys(useStocks.getState().quotes).length > 0 || Object.keys(quotes).length === 0) return;
    useStocks.setState({
      quotes,
      settled: true,
      fromCache: true,
      receivedAt: typeof data.receivedAt === 'number' ? data.receivedAt : null,
    });
  } catch {
    // A broken cache only costs the instant first paint; live data replaces it.
  }
}
