import { useEffect, useMemo, useRef } from 'react';
import { createPoller, type Poller } from '../lib/poller';
import { isTauri, native } from '../lib/tauri';
import { DEFAULT_INDICES } from '../stores/settings';
import { nextStocksDelay } from './schedule';
import { loadCachedQuotes, useStocks } from './store';

/** Keeps quotes fresh for the default indices + watchlist while the module is on and visible. */
export function useStocksFeed(enabled: boolean, watchlist: string[], visible: boolean) {
  const symbols = useMemo(() => [...DEFAULT_INDICES, ...watchlist], [watchlist]);
  const symbolsRef = useRef(symbols);
  symbolsRef.current = symbols;
  const pollerRef = useRef<Poller | null>(null);

  useEffect(() => {
    void loadCachedQuotes();
    const poller = createPoller({
      run: async (alive) => {
        const store = useStocks.getState();
        if (!isTauri()) {
          store.markFailed();
          return 300_000;
        }
        try {
          const outcomes = await native.fetchQuotes(symbolsRef.current);
          if (alive()) store.applyOutcomes(outcomes);
          const quotes = outcomes.flatMap((o) => (o.quote ? [o.quote] : []));
          return nextStocksDelay(quotes, quotes.length > 0);
        } catch {
          if (alive()) store.markFailed();
          return nextStocksDelay([], false);
        }
      },
    });
    pollerRef.current = poller;
    return () => poller.stop();
  }, []);

  useEffect(() => {
    pollerRef.current?.setActive(enabled && visible);
  }, [enabled, visible]);

  useEffect(() => {
    pollerRef.current?.refreshNow();
  }, [symbols]);

  return { refresh: () => pollerRef.current?.refreshNow() };
}
