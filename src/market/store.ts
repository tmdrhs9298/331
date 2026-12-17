import { create } from 'zustand';
import { appStorage } from '../lib/storage';
import { isTauri, native } from '../lib/tauri';
import { normalizeUpbitTicker, toMarketCode, type AssetSymbol, type ExchangeId, type Ticker } from './adapters';
import type { FeedStatus } from './feed';

export interface MarketState {
  exchange: ExchangeId;
  tickers: Partial<Record<AssetSymbol, Ticker>>;
  status: FeedStatus;
  /** When the last price arrived on this device (ms), for the "last updated" hint. */
  receivedAt: number | null;
  /** Prices shown came from the on-disk cache and have not been refreshed yet. */
  fromCache: boolean;
  /** First load finished (REST, socket or cache) — used to stop showing the skeleton. */
  settled: boolean;
  applyTickers: (tickers: Ticker[]) => void;
  setStatus: (status: FeedStatus) => void;
  resetFor: (exchange: ExchangeId) => void;
  markSettled: () => void;
}

const CACHE_KEY = 'market-cache';
const CACHE_WRITE_MS = 15_000;

export const useMarket = create<MarketState>()((set, get) => ({
  exchange: 'upbit',
  tickers: {},
  status: 'connecting',
  receivedAt: null,
  fromCache: false,
  settled: false,
  applyTickers: (incoming) => {
    if (incoming.length === 0) return;
    const next = { ...get().tickers };
    let changed = false;
    for (const t of incoming) {
      const prev = next[t.symbol];
      if (prev && !get().fromCache && prev.timestamp > t.timestamp) continue; // stale REST after socket
      if (!prev || prev.price !== t.price || prev.changeRate !== t.changeRate || prev.timestamp !== t.timestamp) {
        next[t.symbol] = t;
        changed = true;
      }
    }
    set({ tickers: changed ? next : get().tickers, receivedAt: Date.now(), fromCache: false, settled: true });
    scheduleCacheWrite();
  },
  setStatus: (status) => set({ status }),
  resetFor: (exchange) => set({ exchange, tickers: {}, receivedAt: null, fromCache: false, settled: false, status: 'connecting' }),
  markSettled: () => set({ settled: true }),
}));

let cacheTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleCacheWrite() {
  if (cacheTimer) return;
  cacheTimer = setTimeout(() => {
    cacheTimer = null;
    const { exchange, tickers, receivedAt } = useMarket.getState();
    if (!receivedAt) return;
    appStorage.setItem(CACHE_KEY, JSON.stringify({ exchange, tickers, receivedAt }));
  }, CACHE_WRITE_MS);
}

/** Show the last known prices immediately on startup (also the offline fallback). */
export async function loadCachedPrices(exchange: ExchangeId): Promise<void> {
  try {
    const raw = await appStorage.getItem(CACHE_KEY);
    if (typeof raw !== 'string') return;
    const data = JSON.parse(raw) as { exchange?: unknown; tickers?: unknown; receivedAt?: unknown };
    if (data.exchange !== exchange || !data.tickers || typeof data.tickers !== 'object') return;
    const tickers: Partial<Record<AssetSymbol, Ticker>> = {};
    for (const [sym, t] of Object.entries(data.tickers as Record<string, unknown>)) {
      if (!t || typeof t !== 'object') continue;
      const r = t as Record<string, unknown>;
      const price = Number(r.price);
      const changeRate = Number(r.changeRate);
      const timestamp = Number(r.timestamp);
      if ((sym === 'USDT' || sym === 'BTC' || sym === 'ETH') && Number.isFinite(price) && price > 0) {
        tickers[sym] = {
          symbol: sym,
          price,
          changeRate: Number.isFinite(changeRate) ? changeRate : 0,
          timestamp: Number.isFinite(timestamp) ? timestamp : 0,
        };
      }
    }
    const state = useMarket.getState();
    // Only fill in if nothing live has arrived in the meantime.
    if (Object.keys(state.tickers).length === 0 && Object.keys(tickers).length > 0 && state.exchange === exchange) {
      useMarket.setState({
        tickers,
        fromCache: true,
        settled: true,
        receivedAt: typeof data.receivedAt === 'number' ? data.receivedAt : null,
      });
    }
  } catch {
    // A corrupt cache is not worth bothering the user about; live data replaces it.
  }
}

/** One-shot REST snapshot (via Rust to avoid CORS). Silently ignored when offline. */
export async function fetchSnapshot(exchange: ExchangeId, symbols: AssetSymbol[]): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const raw = await native.fetchTickers(exchange, symbols.map(toMarketCode));
    if (useMarket.getState().exchange !== exchange) return false;
    const tickers = raw.map(normalizeUpbitTicker).filter((t): t is Ticker => t !== null);
    useMarket.getState().applyTickers(tickers);
    return tickers.length > 0;
  } catch {
    return false;
  }
}
