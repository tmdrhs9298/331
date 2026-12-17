/**
 * Exchange adapters. Each adapter knows how to subscribe, keep the socket alive and
 * turn raw frames into normalized tickers; the feed (feed.ts) owns everything else.
 *
 * Upbit and Bithumb's current v1 public API speak the same protocol, so they share
 * one implementation with different endpoints.
 */

export type ExchangeId = 'upbit' | 'bithumb';
export type AssetSymbol = 'USDT' | 'BTC' | 'ETH';

export interface Ticker {
  symbol: AssetSymbol;
  price: number;
  /** Signed change vs. previous close, e.g. -0.0080 for -0.80%. */
  changeRate: number;
  /** Exchange timestamp (ms). */
  timestamp: number;
}

export type FrameResult =
  | { kind: 'ticker'; ticker: Ticker }
  | { kind: 'heartbeat' }
  | { kind: 'error'; message: string }
  | { kind: 'ignore' };

export interface ExchangeAdapter {
  id: ExchangeId;
  label: string;
  wsUrl: string;
  /** Keep-alive interval. Upbit drops idle sockets after 120s. */
  pingIntervalMs: number;
  subscribeMessage(symbols: AssetSymbol[]): string;
  pingMessage: string;
  parseFrame(text: string): FrameResult;
}

const CODE_PREFIX = 'KRW-';
const SYMBOLS: readonly AssetSymbol[] = ['USDT', 'BTC', 'ETH'];

export const toMarketCode = (s: AssetSymbol) => `${CODE_PREFIX}${s}`;

export function symbolFromCode(code: unknown): AssetSymbol | null {
  if (typeof code !== 'string' || !code.startsWith(CODE_PREFIX)) return null;
  const sym = code.slice(CODE_PREFIX.length);
  return (SYMBOLS as readonly string[]).includes(sym) ? (sym as AssetSymbol) : null;
}

/** Normalize one Upbit-style ticker object (REST or WebSocket share the field names). */
export function normalizeUpbitTicker(raw: unknown): Ticker | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const symbol = symbolFromCode(r.code ?? r.market);
  const price = Number(r.trade_price);
  const changeRate = Number(r.signed_change_rate);
  const ts = Number(r.trade_timestamp ?? r.timestamp);
  if (!symbol || !Number.isFinite(price) || price <= 0) return null;
  return {
    symbol,
    price,
    changeRate: Number.isFinite(changeRate) ? changeRate : 0,
    timestamp: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
  };
}

let ticketSeq = 0;

function upbitProtocol(id: ExchangeId, label: string, wsUrl: string): ExchangeAdapter {
  return {
    id,
    label,
    wsUrl,
    pingIntervalMs: 60_000,
    pingMessage: 'PING',
    subscribeMessage: (symbols) =>
      JSON.stringify([
        { ticket: `glassdesk-${Date.now().toString(36)}-${++ticketSeq}` },
        { type: 'ticker', codes: symbols.map(toMarketCode) },
        { format: 'DEFAULT' },
      ]),
    parseFrame: (text) => {
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        return { kind: 'ignore' };
      }
      if (!data || typeof data !== 'object') return { kind: 'ignore' };
      const d = data as Record<string, unknown>;
      if (d.status === 'UP') return { kind: 'heartbeat' };
      if (d.error && typeof d.error === 'object') {
        const e = d.error as Record<string, unknown>;
        return { kind: 'error', message: String(e.message ?? e.name ?? 'unknown') };
      }
      if (d.type !== 'ticker') return { kind: 'ignore' };
      const ticker = normalizeUpbitTicker(d);
      return ticker ? { kind: 'ticker', ticker } : { kind: 'ignore' };
    },
  };
}

export const ADAPTERS: Record<ExchangeId, ExchangeAdapter> = {
  upbit: upbitProtocol('upbit', '업비트', 'wss://api.upbit.com/websocket/v1'),
  bithumb: upbitProtocol('bithumb', '빗썸', 'wss://ws-api.bithumb.com/websocket/v1'),
};
