/**
 * Real-time price feed over one WebSocket.
 *
 * Responsibilities:
 * - subscribe through an exchange adapter and emit normalized tickers (coalesced)
 * - keep-alive PING every adapter.pingIntervalMs
 * - watchdog: no frame (data or PONG) for STALE_MS -> reconnect
 * - exponential backoff reconnect 1s -> 2s -> 4s ... capped at 30s
 * - detect OS sleep/resume (timer gap) and the browser online/offline events
 *
 * Framework-free so it can be unit tested with a fake socket and clock.
 */
import type { AssetSymbol, ExchangeAdapter, Ticker } from './adapters';

export type FeedStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface SocketLike {
  binaryType: string;
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export interface FeedEnv {
  createSocket(url: string): SocketLike;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
  isOnline(): boolean;
}

export interface FeedOptions {
  adapter: ExchangeAdapter;
  symbols: AssetSymbol[];
  onTickers: (tickers: Ticker[]) => void;
  onStatus: (status: FeedStatus) => void;
  /** Called after a wake-up or reconnect so the owner can refresh via REST. */
  onResync?: () => void;
  env?: FeedEnv;
}

export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_MAX_MS = 30_000;
/** Consecutive failures after which we stop saying "reconnecting" and say "offline". */
export const OFFLINE_AFTER_FAILURES = 4;
const STALE_MS = 90_000;
const WATCHDOG_MS = 10_000;
const SLEEP_GAP_MS = 20_000;
const FLUSH_MS = 250;
const CONNECT_TIMEOUT_MS = 10_000;

export function backoffDelay(failures: number): number {
  return Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, failures), BACKOFF_MAX_MS);
}

const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function frameToText(data: unknown): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer && decoder) return decoder.decode(data);
  if (ArrayBuffer.isView(data) && decoder) return decoder.decode(data);
  return null;
}

export function browserEnv(): FeedEnv {
  return {
    createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    isOnline: () => navigator.onLine,
  };
}

export class MarketFeed {
  private readonly opts: FeedOptions;
  private readonly env: FeedEnv;
  private socket: SocketLike | null = null;
  private failures = 0;
  private status: FeedStatus | null = null;
  private running = false;
  private lastFrameAt = 0;
  private lastTickAt = 0;
  private reconnectTimer: unknown = null;
  private connectTimer: unknown = null;
  private pingTimer: unknown = null;
  private watchdogTimer: unknown = null;
  private flushTimer: unknown = null;
  private buffer = new Map<AssetSymbol, Ticker>();
  private symbols: AssetSymbol[];

  constructor(opts: FeedOptions) {
    this.opts = opts;
    this.env = opts.env ?? browserEnv();
    this.symbols = [...opts.symbols];
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTickAt = this.env.now();
    this.watchdogTimer = this.env.setInterval(() => this.watchdog(), WATCHDOG_MS);
    this.connect();
  }

  stop() {
    this.running = false;
    this.teardownSocket();
    this.clearReconnect();
    if (this.watchdogTimer !== null) this.env.clearInterval(this.watchdogTimer);
    if (this.flushTimer !== null) this.env.clearTimeout(this.flushTimer);
    this.watchdogTimer = null;
    this.flushTimer = null;
    this.buffer.clear();
  }

  /** Change the subscribed symbols; resubscribes on the live socket without reconnecting. */
  setSymbols(symbols: AssetSymbol[]) {
    const next = [...new Set(symbols)];
    if (next.length === this.symbols.length && next.every((s) => this.symbols.includes(s))) return;
    this.symbols = next;
    if (this.socket && this.socket.readyState === 1) {
      this.safeSend(this.opts.adapter.subscribeMessage(this.symbols));
    }
  }

  /** Drop the current socket and reconnect immediately (network came back, user asked, ...). */
  reconnectNow() {
    if (!this.running) return;
    this.failures = 0;
    this.clearReconnect();
    this.teardownSocket();
    this.connect();
  }

  handleOnline() {
    this.reconnectNow();
  }

  handleOffline() {
    this.setStatus('offline');
  }

  private connect() {
    if (!this.running) return;
    this.setStatus(this.failures === 0 && this.status !== 'offline' ? 'connecting' : this.failingStatus());
    let socket: SocketLike;
    try {
      socket = this.env.createSocket(this.opts.adapter.wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;

    this.connectTimer = this.env.setTimeout(() => {
      // Handshake hanging (captive portal, half-open network): give up and retry.
      if (this.socket === socket && socket.readyState !== 1) this.onSocketDown(socket);
    }, CONNECT_TIMEOUT_MS);

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.clearConnectTimer();
      this.lastFrameAt = this.env.now();
      this.safeSend(this.opts.adapter.subscribeMessage(this.symbols));
      this.pingTimer = this.env.setInterval(() => this.safeSend(this.opts.adapter.pingMessage), this.opts.adapter.pingIntervalMs);
    };
    socket.onmessage = (ev) => {
      if (this.socket !== socket) return;
      const text = frameToText(ev.data);
      if (text === null) return;
      this.lastFrameAt = this.env.now();
      const result = this.opts.adapter.parseFrame(text);
      if (result.kind === 'ticker') {
        const wasConnected = this.status === 'connected';
        const recovered = this.failures > 0;
        this.failures = 0;
        this.setStatus('connected');
        this.enqueue(result.ticker);
        if (!wasConnected && recovered) this.opts.onResync?.();
      } else if (result.kind === 'error') {
        // Server rejected the request (bad codes, rate limit): back off and retry.
        this.onSocketDown(socket);
      }
    };
    socket.onerror = () => {
      // onclose always follows; handled there.
    };
    socket.onclose = () => this.onSocketDown(socket);
  }

  private onSocketDown(socket: SocketLike) {
    if (this.socket !== socket) return;
    this.teardownSocket();
    if (this.running) this.scheduleReconnect();
  }

  private scheduleReconnect() {
    this.clearReconnect();
    const delay = this.env.isOnline() ? backoffDelay(this.failures) : BACKOFF_MAX_MS;
    this.failures += 1;
    this.setStatus(this.failingStatus());
    this.reconnectTimer = this.env.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private failingStatus(): FeedStatus {
    return !this.env.isOnline() || this.failures >= OFFLINE_AFTER_FAILURES ? 'offline' : 'reconnecting';
  }

  private watchdog() {
    const now = this.env.now();
    const gap = now - this.lastTickAt;
    this.lastTickAt = now;
    if (gap > SLEEP_GAP_MS) {
      // The machine was asleep: sockets are almost certainly dead even if they look open.
      this.opts.onResync?.();
      this.reconnectNow();
      return;
    }
    if (this.socket && this.socket.readyState === 1 && now - this.lastFrameAt > STALE_MS) {
      this.onSocketDown(this.socket);
    }
  }

  private enqueue(t: Ticker) {
    const prev = this.buffer.get(t.symbol);
    if (!prev || prev.timestamp <= t.timestamp) this.buffer.set(t.symbol, t);
    if (this.flushTimer === null) {
      this.flushTimer = this.env.setTimeout(() => {
        this.flushTimer = null;
        if (this.buffer.size === 0) return;
        const batch = [...this.buffer.values()];
        this.buffer.clear();
        this.opts.onTickers(batch);
      }, FLUSH_MS);
    }
  }

  private safeSend(data: string) {
    try {
      if (this.socket && this.socket.readyState === 1) this.socket.send(data);
    } catch {
      if (this.socket) this.onSocketDown(this.socket);
    }
  }

  private setStatus(s: FeedStatus) {
    if (this.status === s) return;
    this.status = s;
    this.opts.onStatus(s);
  }

  private clearConnectTimer() {
    if (this.connectTimer !== null) this.env.clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearReconnect() {
    if (this.reconnectTimer !== null) this.env.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private teardownSocket() {
    this.clearConnectTimer();
    if (this.pingTimer !== null) this.env.clearInterval(this.pingTimer);
    this.pingTimer = null;
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onopen = s.onmessage = s.onerror = s.onclose = null;
      try {
        s.close(1000, 'client reconnect');
      } catch {
        // already closed
      }
    }
  }
}
