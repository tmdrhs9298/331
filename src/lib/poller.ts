/**
 * Runs `run` on a self-chosen cadence while active. Never overlaps runs, refreshes at once when
 * (re)activated, and backs off for a minute when `run` throws. Used by the stocks and weather
 * modules so they stop all traffic while the widget is hidden.
 */
export interface Poller {
  setActive(active: boolean): void;
  refreshNow(): void;
  stop(): void;
}

export const POLL_RETRY_MS = 60_000;
/** Guards against a hot loop if a run ever returns a nonsense delay. */
const MIN_DELAY_MS = 1_000;

type Timer = ReturnType<typeof globalThis.setTimeout>;

export function createPoller(opts: {
  /** `alive()` turns false once the poller is stopped: check it before storing a result. */
  run: (alive: () => boolean) => Promise<number>;
  setTimeout?: (fn: () => void, ms: number) => Timer;
  clearTimeout?: (t: Timer) => void;
}): Poller {
  const set = opts.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clear = opts.clearTimeout ?? ((t) => globalThis.clearTimeout(t));
  let active = false;
  let stopped = false;
  let running = false;
  let pending = false;
  let timer: Timer | null = null;
  const alive = () => !stopped;

  const cancel = () => {
    if (timer !== null) clear(timer);
    timer = null;
  };

  const schedule = (ms: number) => {
    cancel();
    if (active && !stopped) timer = set(() => void tick(), ms);
  };

  const tick = async () => {
    timer = null;
    if (!active || stopped) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    let delay: number;
    try {
      delay = await opts.run(alive);
    } catch {
      delay = POLL_RETRY_MS;
    }
    running = false;
    if (stopped) return;
    if (pending) {
      pending = false;
      schedule(0);
      return;
    }
    schedule(Number.isFinite(delay) ? Math.max(delay, MIN_DELAY_MS) : POLL_RETRY_MS);
  };

  return {
    setActive(next) {
      if (stopped || next === active) return;
      active = next;
      // A run in flight would cancel a timer set now when it reschedules: queue the refresh instead.
      if (active) {
        if (running) pending = true;
        else schedule(0);
      } else cancel();
    },
    refreshNow() {
      if (!active || stopped) return;
      if (running) pending = true;
      else schedule(0);
    },
    stop() {
      stopped = true;
      active = false;
      pending = false;
      cancel();
    },
  };
}
