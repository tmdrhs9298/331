import { formatChangeRate, formatKrwPrice, trendOf } from '../lib/format';
import type { AssetSymbol } from '../market/adapters';
import { useMarket } from '../market/store';
import { cx } from './ui/primitives';

function Coin({ symbol }: { symbol: AssetSymbol }) {
  const t = useMarket((s) => s.tickers[symbol]);
  const settled = useMarket((s) => s.settled);
  const trend = t ? trendOf(t.changeRate) : 'even';
  return (
    <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
      <span className="text-[11px] font-semibold text-ink-3">{symbol}</span>
      {t ? (
        <>
          <span className="num truncate text-[12.5px] font-medium text-ink">{formatKrwPrice(t.price)}</span>
          <span
            className={cx(
              'num shrink-0 text-[11px] font-medium',
              trend === 'rise' && 'text-rise',
              trend === 'fall' && 'text-fall',
              trend === 'even' && 'text-even',
            )}
          >
            {formatChangeRate(t.changeRate)}
          </span>
        </>
      ) : settled ? (
        <span className="text-[12px] text-ink-3">—</span>
      ) : (
        <span className="skeleton h-3.5 w-20 self-center" aria-label="불러오는 중" />
      )}
    </div>
  );
}

/** One-line BTC / ETH bar in KRW. */
export function Ticker() {
  return (
    <section aria-label="코인 시세" className="flex h-10 items-center gap-3 border-t border-line px-4">
      <Coin symbol="BTC" />
      <span className="h-3.5 w-px shrink-0 bg-line-strong" aria-hidden />
      <Coin symbol="ETH" />
    </section>
  );
}
