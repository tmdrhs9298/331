import { create } from 'zustand';
import { appStorage } from '../lib/storage';
import type { Weather } from '../lib/tauri';

export interface WeatherState {
  data: Weather | null;
  /** Region the data belongs to; data for another region is never shown. */
  regionLabel: string | null;
  receivedAt: number | null;
  settled: boolean;
  failed: boolean;
  apply: (data: Weather, regionLabel: string) => void;
  markFailed: () => void;
  resetFor: (regionLabel: string) => void;
}

const CACHE_KEY = 'weather-cache';

/** The stored weather, but only if it belongs to `regionLabel` (hides the old region right after a change). */
export function weatherFor(state: Pick<WeatherState, 'data' | 'regionLabel'>, regionLabel: string): Weather | null {
  return state.regionLabel === regionLabel ? state.data : null;
}

export const useWeather = create<WeatherState>()((set) => ({
  data: null,
  regionLabel: null,
  receivedAt: null,
  settled: false,
  failed: false,
  apply: (data, regionLabel) => {
    const receivedAt = Date.now();
    set({ data, regionLabel, receivedAt, settled: true, failed: false });
    appStorage.setItem(CACHE_KEY, JSON.stringify({ data, regionLabel, receivedAt }));
  },
  markFailed: () => set({ settled: true, failed: true }),
  resetFor: (regionLabel) => set({ data: null, regionLabel, receivedAt: null, settled: false, failed: false }),
}));

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optNum = (v: unknown): number | null => (isNum(v) ? v : null);

function readWeather(v: unknown): Weather | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!isNum(r.temperature) || !isNum(r.apparent) || !isNum(r.code) || !isNum(r.todayMax) || !isNum(r.todayMin)) {
    return null;
  }
  return {
    temperature: r.temperature,
    apparent: r.apparent,
    code: r.code,
    isDay: r.isDay !== false,
    todayMax: r.todayMax,
    todayMin: r.todayMin,
    precipProb: optNum(r.precipProb),
    pm10: optNum(r.pm10),
    pm25: optNum(r.pm25),
  };
}

/** Show the last weather for this region at once (also the offline fallback). */
export async function loadCachedWeather(regionLabel: string): Promise<void> {
  try {
    const raw = await appStorage.getItem(CACHE_KEY);
    if (typeof raw !== 'string') return;
    const parsed = JSON.parse(raw) as { data?: unknown; regionLabel?: unknown; receivedAt?: unknown };
    const data = readWeather(parsed.data);
    const state = useWeather.getState();
    if (!data || parsed.regionLabel !== regionLabel || state.data || state.regionLabel !== regionLabel) return;
    useWeather.setState({
      data,
      settled: true,
      receivedAt: typeof parsed.receivedAt === 'number' ? parsed.receivedAt : null,
    });
  } catch {
    // Ignore a broken cache; the next request fills it again.
  }
}
