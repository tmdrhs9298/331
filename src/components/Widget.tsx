import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAutoHeight } from '../hooks/useAutoHeight';
import { useWidgetVisible } from '../hooks/useWidgetVisible';
import { requestQuit } from '../lib/quit';
import { onStorageError } from '../lib/storage';
import { describeError, EVENTS, native, onNative, type BackdropState } from '../lib/tauri';
import { useMarketFeed } from '../market/useMarketFeed';
import { useStocksFeed } from '../stocks/useStocksFeed';
import { useSettings } from '../stores/settings';
import { toast } from '../stores/toast';
import { useWeatherFeed } from '../weather/useWeatherFeed';
import { Calculator, type CalculatorHandle } from './Calculator';
import { Header } from './Header';
import { Notes } from './Notes';
import { Settings } from './Settings';
import { Stocks } from './Stocks';
import { Ticker } from './Ticker';
import { ToastHost } from './Toast';
import { Weather } from './Weather';

type View = 'main' | 'settings';

export function Widget() {
  const modules = useSettings((s) => s.modules);
  const exchange = useSettings((s) => s.exchange);
  const alwaysOnTop = useSettings((s) => s.alwaysOnTop);
  const nativeBlur = useSettings((s) => s.nativeBlur);
  const update = useSettings((s) => s.update);
  const watchlist = useSettings((s) => s.watchlist);
  const region = useSettings((s) => s.region);

  const [view, setView] = useState<View>('main');
  const [backdrop, setBackdrop] = useState<BackdropState | null>(null);
  const viewRef = useRef<View>(view);
  viewRef.current = view;

  const headerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const calcRef = useRef<CalculatorHandle>(null);

  const { retry } = useMarketFeed(exchange, modules.ticker);
  const visible = useWidgetVisible();
  useStocksFeed(modules.stocks, watchlist, visible);
  const weatherFeed = useWeatherFeed(modules.weather, region, visible);

  // Show the window only once it has its real size, so it never flashes at the wrong height.
  useAutoHeight(headerRef, contentRef, () => {
    void native.widgetReady();
  });

  useEffect(() => {
    let cancelled = false;
    native
      .setNativeBackdrop(nativeBlur)
      .then((b) => !cancelled && setBackdrop(b))
      .catch(() => !cancelled && setBackdrop({ kind: 'none', osCornerRadius: 0 }));
    return () => {
      cancelled = true;
    };
  }, [nativeBlur]);

  // Apply the saved pin state once on start; afterwards the tray may change it too.
  useEffect(() => {
    native.setAlwaysOnTop(useSettings.getState().alwaysOnTop).catch(() => undefined);
    const offPin = onNative<boolean>(EVENTS.alwaysOnTopChanged, (v) => useSettings.getState().update({ alwaysOnTop: v }));
    const offFocus = onNative(EVENTS.focusCalculator, () => {
      setView('main');
      // Wait a tick so the calculator is mounted when coming from the settings view.
      setTimeout(() => calcRef.current?.focusInput(), 0);
    });
    const offQuit = onNative(EVENTS.quitRequested, () => void requestQuit());
    const offStorage = onStorageError((message) => toast(message, 'error'));
    return () => {
      offPin();
      offFocus();
      offQuit();
      offStorage();
    };
  }, []);

  // Esc: leave settings first; otherwise drop focus and hand it back to the previous window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (viewRef.current === 'settings') {
        setView('main');
        return;
      }
      (document.activeElement as HTMLElement | null)?.blur();
      void native.releaseFocus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [view]);

  const togglePin = useCallback(() => {
    const next = !useSettings.getState().alwaysOnTop;
    update({ alwaysOnTop: next });
    native.setAlwaysOnTop(next).catch((err) => {
      update({ alwaysOnTop: !next });
      toast(describeError(err, '항상 위 고정 설정을 바꾸지 못했어요.'), 'error');
    });
  }, [update]);

  const hide = useCallback(() => {
    native.hideWidget().catch(() => undefined);
  }, []);

  const osFrame = (backdrop?.osCornerRadius ?? 0) > 0;
  const style = { '--panel-radius': osFrame ? `${backdrop?.osCornerRadius}px` : '18px' } as CSSProperties;

  return (
    <div
      className="group/widget h-full"
      data-backdrop={backdrop?.kind ?? 'none'}
      data-os-frame={osFrame}
      style={style}
    >
      <div className="glass relative flex h-full flex-col overflow-hidden">
        <Header
          ref={headerRef}
          showClock={modules.clock}
          showWeather={modules.weather}
          view={view}
          pinned={alwaysOnTop}
          onTogglePin={togglePin}
          onOpenSettings={() => setView('settings')}
          onCloseSettings={() => setView('main')}
          onHide={hide}
        />
        <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div ref={contentRef}>
            {view === 'main' ? (
              <>
                <Calculator ref={calcRef} onRetry={retry} />
                {modules.stocks && <Stocks />}
                {modules.weather && <Weather onRetry={weatherFeed.refresh} />}
                {modules.notes && <Notes />}
                {modules.ticker && <Ticker />}
              </>
            ) : (
              <Settings pinned={alwaysOnTop} onTogglePin={togglePin} backdropAvailable={backdrop?.kind === 'acrylic'} />
            )}
          </div>
        </div>
        <ToastHost />
      </div>
    </div>
  );
}
