/**
 * Persistence backend for zustand `persist`.
 *
 * - In the app, data goes through Rust (`store_load` / `store_save`), which writes
 *   atomically (temp file + rename) and keeps the previous good copy as a backup.
 * - In a plain browser (vite dev) it falls back to localStorage.
 *
 * Writes are debounced per key (300ms) so typing in the memo does not hit the disk
 * on every keystroke. `flushStorage()` forces pending writes out (used before quit).
 */
import type { StateStorage } from 'zustand/middleware';
import { describeError, isTauri, native } from './tauri';

const DEBOUNCE_MS = 300;

type Pending = { value: string; timer: ReturnType<typeof setTimeout> };
const pending = new Map<string, Pending>();
const inflight = new Set<Promise<void>>();

type SaveErrorListener = (message: string) => void;
const errorListeners = new Set<SaveErrorListener>();

export function onStorageError(listener: SaveErrorListener): () => void {
  errorListeners.add(listener);
  return () => errorListeners.delete(listener);
}

function reportError(err: unknown) {
  const message = describeError(err, '변경 내용을 저장하지 못했어요. 디스크 공간과 권한을 확인해 주세요.');
  errorListeners.forEach((l) => l(message));
}

async function writeNow(key: string, value: string): Promise<void> {
  if (isTauri()) {
    await native.storeSave(key, value);
  } else {
    window.localStorage.setItem(`glassdesk:${key}`, value);
  }
}

function track(p: Promise<void>) {
  inflight.add(p);
  p.finally(() => inflight.delete(p)).catch(() => undefined);
}

function scheduleWrite(key: string, value: string) {
  const existing = pending.get(key);
  if (existing) clearTimeout(existing.timer);
  const timer = setTimeout(() => {
    pending.delete(key);
    track(writeNow(key, value).catch(reportError));
  }, DEBOUNCE_MS);
  pending.set(key, { value, timer });
}

/** Write everything that is still waiting in the debounce queue. */
export async function flushStorage(): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const [key, entry] of pending) {
    clearTimeout(entry.timer);
    jobs.push(writeNow(key, entry.value).catch(reportError));
  }
  pending.clear();
  await Promise.all([...jobs, ...inflight]);
}

export const appStorage: StateStorage = {
  getItem: async (key) => {
    // A value still waiting to be written is newer than what is on disk.
    const queued = pending.get(key);
    if (queued) return queued.value;
    try {
      if (isTauri()) return await native.storeLoad(key);
      return window.localStorage.getItem(`glassdesk:${key}`);
    } catch (err) {
      reportError(describeError(err, '저장된 데이터를 읽지 못했어요. 기본값으로 시작합니다.'));
      return null;
    }
  },
  setItem: (key, value) => {
    scheduleWrite(key, value);
  },
  removeItem: (key) => {
    const queued = pending.get(key);
    if (queued) clearTimeout(queued.timer);
    pending.delete(key);
    if (!isTauri()) window.localStorage.removeItem(`glassdesk:${key}`);
  },
};

if (typeof window !== 'undefined') {
  // Last-chance flush when the webview is torn down (reload, OS shutdown).
  window.addEventListener('pagehide', () => {
    void flushStorage();
  });
}
