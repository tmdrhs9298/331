import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPoller } from './poller';

describe('createPoller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once immediately when activated, then on the delay run() returns', async () => {
    const run = vi.fn(async () => 1000);
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it('does nothing while inactive and refreshes at once when reactivated', async () => {
    const run = vi.fn(async () => 1000);
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    p.setActive(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).toHaveBeenCalledTimes(1);
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it('never overlaps runs: refreshNow during a run is folded into one follow-up', async () => {
    let release: (v: number) => void = () => undefined;
    const run = vi.fn(() => new Promise<number>((r) => (release = r)));
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    p.refreshNow();
    p.refreshNow();
    expect(run).toHaveBeenCalledTimes(1);
    release(60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it('retries after a minute when run() throws', async () => {
    const run = vi.fn(async () => {
      throw new Error('offline');
    });
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it('refreshNow while inactive does not run', async () => {
    const run = vi.fn(async () => 1000);
    const p = createPoller({ run });
    p.refreshNow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).not.toHaveBeenCalled();
    p.stop();
  });

  it('stop() cancels everything, even a result arriving later', async () => {
    let release: (v: number) => void = () => undefined;
    const run = vi.fn(() => new Promise<number>((r) => (release = r)));
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    p.stop();
    release(10);
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('hiding and re-showing during a run still refreshes right after that run', async () => {
    let release: (v: number) => void = () => undefined;
    const run = vi.fn(() => new Promise<number>((r) => (release = r)));
    const p = createPoller({ run });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    p.setActive(false);
    p.setActive(true);
    release(900_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it('tells a run that finishes after stop() that its result is no longer wanted', async () => {
    let release: (v: number) => void = () => undefined;
    let wanted: (() => boolean) | null = null;
    const p = createPoller({
      run: (alive) => {
        wanted = alive;
        return new Promise<number>((r) => (release = r));
      },
    });
    p.setActive(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(wanted!()).toBe(true);
    p.stop();
    expect(wanted!()).toBe(false);
    release(10);
  });
});
