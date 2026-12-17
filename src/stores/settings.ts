import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { CalcMode } from '../lib/format';
import { appStorage } from '../lib/storage';
import type { ExchangeId } from '../market/adapters';
import { DEFAULT_REGION, type Region } from '../weather/regions';

export type ModuleId = 'clock' | 'notes' | 'ticker' | 'stocks' | 'weather';

/** Always shown at the top of the stocks module. */
export const DEFAULT_INDICES = ['KR:KOSPI', 'KR:KOSDAQ', 'US:^GSPC', 'US:^IXIC'] as const;
export const MAX_WATCHLIST = 12;

// Same rule as `valid_symbol` in src-tauri/src/stocks.rs.
const SYMBOL_RE = /^(KR:(KOSPI|KOSDAQ|\d{6})|US:\^?[A-Z0-9][A-Z0-9.-]{0,9})$/;
export const isStockSymbol = (s: string): boolean => SYMBOL_RE.test(s);
export type CopyFormat = 'plain' | 'comma';

export interface Settings {
  modules: Record<ModuleId, boolean>;
  collapsed: { notes: boolean; stocks: boolean; weather: boolean };
  /** Extra symbols after the default indices, e.g. "KR:005930", "US:NVDA". */
  watchlist: string[];
  region: Region;
  exchange: ExchangeId;
  copyFormat: CopyFormat;
  alwaysOnTop: boolean;
  nativeBlur: boolean;
  calcMode: CalcMode;
}

export const DEFAULT_SETTINGS: Settings = {
  modules: { clock: true, notes: true, ticker: false, stocks: true, weather: true },
  collapsed: { notes: false, stocks: false, weather: false },
  watchlist: [],
  region: DEFAULT_REGION,
  exchange: 'upbit',
  copyFormat: 'plain',
  alwaysOnTop: false,
  nativeBlur: true,
  calcMode: 'usdt-krw',
};

interface SettingsActions {
  setModule: (id: ModuleId, on: boolean) => void;
  toggleCollapsed: (id: keyof Settings['collapsed']) => void;
  update: (patch: Partial<Settings>) => void;
  replaceAll: (next: Settings) => void;
  addToWatchlist: (symbol: string) => void;
  removeFromWatchlist: (symbol: string) => void;
  setRegion: (region: Region) => void;
}

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d;

const INDEX_SET = new Set<string>(DEFAULT_INDICES);

function normalizeWatchlist(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const s of v) {
    if (typeof s !== 'string' || !isStockSymbol(s) || INDEX_SET.has(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length === MAX_WATCHLIST) break;
  }
  return out;
}

function normalizeRegion(v: unknown): Region {
  if (!v || typeof v !== 'object') return DEFAULT_REGION;
  const r = v as Record<string, unknown>;
  const { label, lat, lon } = r;
  const inKorea =
    typeof lat === 'number' && typeof lon === 'number' && lat >= 33 && lat <= 39 && lon >= 124 && lon <= 132;
  if (typeof label !== 'string' || !label.trim() || label.length > 40 || !inKorea) return DEFAULT_REGION;
  return { label: label.trim(), lat, lon };
}

/** Accept anything (old versions, hand-edited or imported files) and return a valid Settings. */
export function normalizeSettings(input: unknown): Settings {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const m = (s.modules && typeof s.modules === 'object' ? s.modules : {}) as Record<string, unknown>;
  const c = (s.collapsed && typeof s.collapsed === 'object' ? s.collapsed : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    modules: {
      clock: bool(m.clock, d.modules.clock),
      notes: bool(m.notes, d.modules.notes),
      ticker: bool(m.ticker, d.modules.ticker),
      stocks: bool(m.stocks, d.modules.stocks),
      weather: bool(m.weather, d.modules.weather),
    },
    collapsed: {
      notes: bool(c.notes, d.collapsed.notes),
      stocks: bool(c.stocks, d.collapsed.stocks),
      weather: bool(c.weather, d.collapsed.weather),
    },
    watchlist: normalizeWatchlist(s.watchlist),
    region: normalizeRegion(s.region),
    exchange: oneOf(s.exchange, ['upbit', 'bithumb'] as const, d.exchange),
    copyFormat: oneOf(s.copyFormat, ['plain', 'comma'] as const, d.copyFormat),
    alwaysOnTop: bool(s.alwaysOnTop, d.alwaysOnTop),
    nativeBlur: bool(s.nativeBlur, d.nativeBlur),
    calcMode: oneOf(s.calcMode, ['usdt-krw', 'krw-usdt'] as const, d.calcMode),
  };
}

export const useSettings = create<Settings & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setModule: (id, on) => set((s) => ({ modules: { ...s.modules, [id]: on } })),
      toggleCollapsed: (id) => set((s) => ({ collapsed: { ...s.collapsed, [id]: !s.collapsed[id] } })),
      update: (patch) => set(patch),
      replaceAll: (next) => set(normalizeSettings(next)),
      addToWatchlist: (symbol) =>
        set((s) => ({ watchlist: normalizeWatchlist([...s.watchlist, symbol]) })),
      removeFromWatchlist: (symbol) => set((s) => ({ watchlist: s.watchlist.filter((x) => x !== symbol) })),
      setRegion: (region) => set({ region: normalizeRegion(region) }),
    }),
    {
      name: 'settings',
      version: 2,
      storage: createJSONStorage(() => appStorage),
      partialize: (s): Settings => ({
        modules: s.modules,
        collapsed: s.collapsed,
        watchlist: s.watchlist,
        region: s.region,
        exchange: s.exchange,
        copyFormat: s.copyFormat,
        alwaysOnTop: s.alwaysOnTop,
        nativeBlur: s.nativeBlur,
        calcMode: s.calcMode,
      }),
      merge: (persisted, current) => ({ ...current, ...normalizeSettings(persisted) }),
      migrate: (persisted) => normalizeSettings(persisted),
    },
  ),
);
