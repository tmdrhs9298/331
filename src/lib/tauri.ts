/**
 * Thin, typed bridge to the Rust backend.
 *
 * Every call is guarded so the UI can also run in a plain browser (vite dev)
 * for layout work: native-only features simply become no-ops there.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export const isTauri = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Events emitted by the Rust side. Keep in sync with `src-tauri/src/events.rs`. */
export const EVENTS = {
  focusCalculator: 'glassdesk://focus-calculator',
  alwaysOnTopChanged: 'glassdesk://always-on-top-changed',
  autostartChanged: 'glassdesk://autostart-changed',
  quitRequested: 'glassdesk://quit-requested',
  widgetVisibility: 'glassdesk://widget-visibility',
} as const;

export type BackdropKind = 'acrylic' | 'none';

export interface BackdropState {
  kind: BackdropKind;
  /** Corner radius (logical px) the OS applies to the window, 0 when the OS does not round it. */
  osCornerRadius: number;
}

export interface ShortcutStatus {
  registered: boolean;
  accelerator: string;
  error: string | null;
}

export interface RawTicker {
  code: string;
  trade_price: number;
  signed_change_rate: number;
  change: string;
  timestamp: number;
}

/** One stock quote, normalised by the backend (Naver Finance / Yahoo Finance). */
export interface Quote {
  name: string;
  price: number;
  /** Percent change against the previous close, negative when falling. */
  changeRate: number;
  currency: 'KRW' | 'USD' | string;
  marketOpen: boolean;
}

export interface QuoteOutcome {
  symbol: string;
  quote: Quote | null;
  error: string | null;
}

export interface Weather {
  temperature: number;
  apparent: number;
  /** WMO weather interpretation code. */
  code: number;
  isDay: boolean;
  todayMax: number;
  todayMin: number;
  precipProb: number | null;
  pm10: number | null;
  pm25: number | null;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(cmd, args);
}

export const native = {
  widgetReady: () => (isTauri() ? call<void>('widget_ready') : Promise.resolve()),
  resizeWidget: (height: number) => {
    if (isTauri()) return call<void>('resize_widget', { height });
    // Browser preview: emulate the native window so layout work matches the app.
    document.documentElement.dataset.preview = 'true';
    document.documentElement.style.setProperty('--preview-height', `${Math.min(Math.max(height, 240), 640)}px`);
    return Promise.resolve();
  },
  setAlwaysOnTop: (enabled: boolean) =>
    isTauri() ? call<void>('set_always_on_top', { enabled }) : Promise.resolve(),
  getAutostart: () => (isTauri() ? call<boolean>('get_autostart') : Promise.resolve(false)),
  setAutostart: (enabled: boolean) =>
    isTauri() ? call<boolean>('set_autostart', { enabled }) : Promise.resolve(enabled),
  resetPosition: () => (isTauri() ? call<void>('reset_position') : Promise.resolve()),
  hideWidget: () => (isTauri() ? call<void>('hide_widget') : Promise.resolve()),
  releaseFocus: () => (isTauri() ? call<void>('release_focus') : Promise.resolve()),
  setNativeBackdrop: (enabled: boolean) =>
    isTauri()
      ? call<BackdropState>('set_native_backdrop', { enabled })
      : Promise.resolve<BackdropState>({ kind: 'none', osCornerRadius: 0 }),
  getShortcutStatus: () =>
    isTauri()
      ? call<ShortcutStatus>('get_shortcut_status')
      : Promise.resolve<ShortcutStatus>({ registered: false, accelerator: 'Alt+Shift+U', error: null }),
  fetchTickers: (exchange: string, codes: string[]) =>
    call<RawTicker[]>('fetch_tickers', { exchange, codes }),
  fetchQuotes: (symbols: string[]) => call<QuoteOutcome[]>('fetch_quotes', { symbols }),
  fetchWeather: (lat: number, lon: number) => call<Weather>('fetch_weather', { lat, lon }),
  storeLoad: (key: string) => call<string | null>('store_load', { key }),
  storeSave: (key: string, value: string) => call<void>('store_save', { key, value }),
  exportBackup: (contents: string, fileName: string) =>
    call<string | null>('export_backup', { contents, fileName }),
  importBackup: () => call<string | null>('import_backup'),
  quitApp: () => (isTauri() ? call<void>('quit_app') : Promise.resolve()),
  appVersion: () => (isTauri() ? call<string>('app_version') : Promise.resolve('dev')),
};

/** Subscribe to a backend event; returns a synchronous disposer safe to call from effects. */
export function onNative<T>(event: string, handler: (payload: T) => void): () => void {
  if (!isTauri()) return () => undefined;
  let disposed = false;
  let unlisten: UnlistenFn | null = null;
  listen<T>(event, (e) => handler(e.payload))
    .then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
    .catch(() => undefined);
  return () => {
    disposed = true;
    unlisten?.();
  };
}

/** Turn whatever the backend or the platform threw into a sentence a person can act on. */
export function describeError(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim()) return err;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}
