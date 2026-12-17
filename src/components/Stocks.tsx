import { formatChangeRate, formatIndex, formatStockPrice, trendOf } from '../lib/format';
import { formatClock } from '../lib/time';
import { useStocks } from '../stocks/store';
import { DEFAULT_INDICES, useSettings } from '../stores/settings';
import { cx } from './ui/primitives';
import { SectionToggle, StaleHint } from './ui/SectionToggle';

const INDEX_NAMES: Record<string, string> = {
  'KR:KOSPI': '코스피',
  'KR:KOSDAQ': '코스닥',
  'US:^GSPC': 'S&P 500',
  'US:^IXIC': '나스닥',
};

const isIndex = (symbol: string) => symbol in INDEX_NAMES;
/** "KR:005930" → "005930", "US:NVDA" → "NVDA" */
export const symbolCode = (symbol: string) => symbol.slice(3);

function Row({ symbol }: { symbol: string }) {
  const quote = useStocks((s) => s.quotes[symbol]);
  const error = useStocks((s) => s.errors[symbol]);
  const settled = useStocks((s) => s.settled);
  const live = useStocks((s) => !s.fromCache && !s.failed);
  const name = INDEX_NAMES[symbol] ?? quote?.name ?? symbolCode(symbol);
  const rate = quote ? quote.changeRate / 100 : 0;
  const trend = trendOf(rate);

  return (
    <li className="flex h-7 items-center gap-2 px-1.5" title={error ?? undefined}>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-[12.5px] text-ink-2">{name}</span>
        {quote && live && !quote.marketOpen && (
          <span className="shrink-0 rounded bg-white/6 px-1 text-[10px] leading-4 text-ink-3">마감</span>
        )}
      </span>
      {quote ? (
        <>
          <span className="num shrink-0 text-[12.5px] font-medium text-ink">
            {isIndex(symbol) ? formatIndex(quote.price) : formatStockPrice(quote.price, quote.currency)}
          </span>
          <span
            className={cx(
              'num w-[58px] shrink-0 text-right text-[11.5px] font-medium',
              trend === 'rise' && 'text-rise',
              trend === 'fall' && 'text-fall',
              trend === 'even' && 'text-even',
            )}
          >
            {formatChangeRate(rate)}
          </span>
        </>
      ) : error ? (
        <span className="shrink-0 text-[11.5px] text-ink-3">불러올 수 없음</span>
      ) : settled ? (
        <span className="shrink-0 text-[12px] text-ink-3">—</span>
      ) : (
        <span className="skeleton h-3.5 w-24 shrink-0" aria-label="불러오는 중" />
      )}
    </li>
  );
}

/** Market indices plus the user's watchlist. */
export function Stocks() {
  const watchlist = useSettings((s) => s.watchlist);
  const collapsed = useSettings((s) => s.collapsed.stocks);
  const toggleCollapsed = useSettings((s) => s.toggleCollapsed);
  const failed = useStocks((s) => s.failed);
  const fromCache = useStocks((s) => s.fromCache);
  const receivedAt = useStocks((s) => s.receivedAt);
  const stale = (failed || fromCache) && receivedAt !== null;

  return (
    <section aria-label="주식 시세" className="border-t border-line px-3 pt-1.5 pb-2">
      <SectionToggle
        title="주식"
        collapsed={collapsed}
        onToggle={() => toggleCollapsed('stocks')}
        aside={stale && receivedAt ? <StaleHint at={formatClock(new Date(receivedAt))} /> : undefined}
      />
      {!collapsed && (
        <>
          <ul aria-label="지수" className="flex flex-col">
            {DEFAULT_INDICES.map((s) => (
              <Row key={s} symbol={s} />
            ))}
          </ul>
          {watchlist.length > 0 ? (
            <ul aria-label="관심 종목" className="mt-1 flex flex-col border-t border-line pt-1">
              {watchlist.map((s) => (
                <Row key={s} symbol={s} />
              ))}
            </ul>
          ) : (
            <p className="px-1.5 pt-1 text-[11.5px] text-ink-3">설정에서 관심 종목을 추가할 수 있어요.</p>
          )}
        </>
      )}
    </section>
  );
}
