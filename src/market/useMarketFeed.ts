import { useEffect, useRef } from 'react';
import { ADAPTERS, type AssetSymbol, type ExchangeId } from './adapters';
import { MarketFeed } from './feed';
import { fetchSnapshot, loadCachedPrices, useMarket } from './store';

/**
 * Owns the live feed for the whole app. BTC/ETH are only subscribed while the
 * ticker module is visible, which keeps idle traffic and CPU close to zero.
 */
export function useMarketFeed(exchange: ExchangeId, withCoins: boolean) {
  const feedRef = useRef<MarketFeed | null>(null);
  const symbolsRef = useRef<AssetSymbol[]>([]);
  symbolsRef.current = withCoins ? ['USDT', 'BTC', 'ETH'] : ['USDT'];

  useEffect(() => {
    const store = useMarket.getState();
    store.resetFor(exchange);
    let cancelled = false;

    const resync = () => {
      void fetchSnapshot(exchange, symbolsRef.current);
    };

    const feed = new MarketFeed({
      adapter: ADAPTERS[exchange],
      symbols: symbolsRef.current,
      onTickers: (tickers) => {
        if (!cancelled) useMarket.getState().applyTickers(tickers);
      },
      onStatus: (status) => {
        if (cancelled) return;
        useMarket.getState().setStatus(status);
        if (status === 'offline') useMarket.getState().markSettled();
      },
      onResync: resync,
    });
    feedRef.current = feed;

    void loadCachedPrices(exchange);
    // Always ask REST for the full set so the ticker has data the moment it is enabled.
    void fetchSnapshot(exchange, ['USDT', 'BTC', 'ETH']).then((ok) => {
      if (!ok && !cancelled) {
        // Keep the skeleton only while the socket is still trying for the first time.
        setTimeout(() => !cancelled && useMarket.getState().markSettled(), 6_000);
      }
    });
    feed.start();

    const online = () => feed.handleOnline();
    const offline = () => feed.handleOffline();
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      feed.stop();
      feedRef.current = null;
    };
  }, [exchange]);

  useEffect(() => {
    feedRef.current?.setSymbols(withCoins ? ['USDT', 'BTC', 'ETH'] : ['USDT']);
  }, [withCoins]);

  return {
    retry: () => {
      feedRef.current?.reconnectNow();
      void fetchSnapshot(exchange, ['USDT', 'BTC', 'ETH']);
    },
  };
}
