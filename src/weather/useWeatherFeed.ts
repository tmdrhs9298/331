import { useEffect, useRef } from 'react';
import { createPoller, POLL_RETRY_MS, type Poller } from '../lib/poller';
import { isTauri, native } from '../lib/tauri';
import type { Region } from './regions';
import { loadCachedWeather, useWeather } from './store';

const WEATHER_MS = 15 * 60_000;

/** Weather for the chosen region every 15 minutes while the module is on and visible. */
export function useWeatherFeed(enabled: boolean, region: Region, visible: boolean) {
  const regionRef = useRef(region);
  regionRef.current = region;
  const pollerRef = useRef<Poller | null>(null);

  useEffect(() => {
    const poller = createPoller({
      run: async (alive) => {
        const target = regionRef.current;
        const store = useWeather.getState();
        if (!isTauri()) {
          store.markFailed();
          return WEATHER_MS;
        }
        try {
          const data = await native.fetchWeather(target.lat, target.lon);
          // The region may have changed while the request was in flight.
          if (alive() && regionRef.current.label === target.label) useWeather.getState().apply(data, target.label);
          return WEATHER_MS;
        } catch {
          if (alive() && regionRef.current.label === target.label) useWeather.getState().markFailed();
          return POLL_RETRY_MS;
        }
      },
    });
    pollerRef.current = poller;
    return () => poller.stop();
  }, []);

  useEffect(() => {
    useWeather.getState().resetFor(region.label);
    void loadCachedWeather(region.label);
    pollerRef.current?.refreshNow();
  }, [region.label, region.lat, region.lon]);

  useEffect(() => {
    pollerRef.current?.setActive(enabled && visible);
  }, [enabled, visible]);

  return { refresh: () => pollerRef.current?.refreshNow() };
}
