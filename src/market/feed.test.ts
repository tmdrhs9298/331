import { describe, expect, it } from 'vitest';
import { ADAPTERS } from './adapters';
import { BACKOFF_MAX_MS, backoffDelay, MarketFeed, type FeedEnv, type FeedStatus, type SocketLike } from './feed';

class FakeSocket implements SocketLike {
  binaryType = 'blob';
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(obj: unknown) {
    this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(obj)).buffer });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }
}

function makeEnv() {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  const sockets: FakeSocket[] = [];
  let online = true;
  const env: FeedEnv = {
    createSocket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    now: () => now,
    setTimeout: (fn, ms) => {
      timers.set(++seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout: (id) => timers.delete(id as number),
    setInterval: (fn, ms) => {
      timers.set(++seq, { at: now + ms, fn, every: ms });
      return seq;
    },
    clearInterval: (id) => timers.delete(id as number),
    isOnline: () => online,
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      let nextId: number | null = null;
      let next: { at: number; fn: () => void; every?: number } | null = null;
      for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.at)) [nextId, next] = [id, t];
      if (!next || nextId === null) break;
      now = next.at;
      if (next.every) next.at += next.every;
      else timers.delete(nextId);
      next.fn();
    }
    now = end;
  };
  /** Jump the wall clock without running timers (what happens across OS sleep). */
  const jump = (ms: number) => {
    now += ms;
    for (const t of timers.values()) t.at += ms;
  };
  return { env, sockets, advance, jump, setOnline: (v: boolean) => (online = v) };
}

const ticker = (price: number, ts = 1) => ({
  type: 'ticker',
  code: 'KRW-USDT',
  trade_price: price,
  signed_change_rate: -0.008,
  timestamp: ts,
});

function setup() {
  const h = makeEnv();
  const statuses: FeedStatus[] = [];
  const prices: number[] = [];
  let resyncs = 0;
  const feed = new MarketFeed({
    adapter: ADAPTERS.upbit,
    symbols: ['USDT'],
    onTickers: (ts) => ts.forEach((t) => prices.push(t.price)),
    onStatus: (s) => statuses.push(s),
    onResync: () => resyncs++,
    env: h.env,
  });
  return { ...h, feed, statuses, prices, resyncs: () => resyncs };
}

describe('backoffDelay', () => {
  it('doubles up to the cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map(backoffDelay)).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
    ]);
    expect(backoffDelay(50)).toBe(BACKOFF_MAX_MS);
  });
});

describe('MarketFeed', () => {
  it('subscribes on open and emits coalesced tickers', () => {
    const t = setup();
    t.feed.start();
    const s = t.sockets[0]!;
    expect(s.binaryType).toBe('arraybuffer');
    s.open();
    expect(s.sent[0]).toContain('"codes":["KRW-USDT"]');
    s.receive(ticker(1360, 1));
    s.receive(ticker(1361, 2));
    s.receive(ticker(1362, 3));
    expect(t.prices).toEqual([]);
    t.advance(300);
    expect(t.prices).toEqual([1362]);
    expect(t.statuses).toEqual(['connecting', 'connected']);
    t.feed.stop();
  });

  it('pings every 60 seconds', () => {
    const t = setup();
    t.feed.start();
    const s = t.sockets[0]!;
    s.open();
    s.receive(ticker(1360));
    t.advance(60_000);
    expect(s.sent.filter((m) => m === 'PING')).toHaveLength(1);
    s.receive({ status: 'UP' });
    t.advance(60_000);
    expect(s.sent.filter((m) => m === 'PING')).toHaveLength(2);
    t.feed.stop();
  });

  it('reconnects with exponential backoff and reports offline after repeated failures', () => {
    const t = setup();
    t.feed.start();
    t.sockets[0]!.drop(); // failure 1 -> wait 1s
    expect(t.statuses.at(-1)).toBe('reconnecting');
    t.advance(999);
    expect(t.sockets).toHaveLength(1);
    t.advance(1);
    expect(t.sockets).toHaveLength(2);
    t.sockets[1]!.drop(); // wait 2s
    t.advance(2000);
    expect(t.sockets).toHaveLength(3);
    t.sockets[2]!.drop(); // wait 4s
    t.advance(4000);
    t.sockets[3]!.drop(); // 4 failures -> offline, wait 8s
    expect(t.statuses.at(-1)).toBe('offline');
    t.advance(8000);
    const s = t.sockets[4]!;
    s.open();
    s.receive(ticker(1370));
    expect(t.statuses.at(-1)).toBe('connected');
    expect(t.resyncs()).toBe(1);
    t.feed.stop();
  });

  it('reconnects when the socket goes silent', () => {
    const t = setup();
    t.feed.start();
    const s = t.sockets[0]!;
    s.open();
    s.receive(ticker(1360));
    t.advance(105_000); // pings are sent but nothing comes back
    expect(s.closed).toBe(true);
    expect(t.sockets.length).toBeGreaterThan(1);
    t.feed.stop();
  });

  it('forces a reconnect and resync after OS sleep', () => {
    const t = setup();
    t.feed.start();
    t.sockets[0]!.open();
    t.sockets[0]!.receive(ticker(1360));
    t.jump(10 * 60_000);
    t.advance(10_000);
    expect(t.resyncs()).toBe(1);
    expect(t.sockets).toHaveLength(2);
    t.feed.stop();
  });

  it('goes offline when the network drops and reconnects immediately when it returns', () => {
    const t = setup();
    t.feed.start();
    t.sockets[0]!.open();
    t.sockets[0]!.receive(ticker(1360));
    t.setOnline(false);
    t.feed.handleOffline();
    t.sockets[0]!.drop();
    expect(t.statuses.at(-1)).toBe('offline');
    t.setOnline(true);
    t.feed.handleOnline();
    expect(t.sockets).toHaveLength(2);
    expect(t.statuses.at(-1)).toBe('reconnecting');
    t.feed.stop();
  });

  it('stops cleanly without reconnecting', () => {
    const t = setup();
    t.feed.start();
    t.sockets[0]!.open();
    t.feed.stop();
    expect(t.sockets[0]!.closed).toBe(true);
    t.advance(120_000);
    expect(t.sockets).toHaveLength(1);
  });
});
