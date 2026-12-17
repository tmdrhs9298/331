import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { describeError, isTauri, native } from '../../lib/tauri';
import { useStocks } from '../../stocks/store';
import { parseSymbolInput } from '../../stocks/symbols';
import { DEFAULT_INDICES, MAX_WATCHLIST, useSettings } from '../../stores/settings';
import { toast } from '../../stores/toast';
import { symbolCode } from '../Stocks';
import { cx } from '../ui/primitives';

export function WatchlistEditor() {
  const watchlist = useSettings((s) => s.watchlist);
  const add = useSettings((s) => s.addToWatchlist);
  const remove = useSettings((s) => s.removeFromWatchlist);
  const quotes = useStocks((s) => s.quotes);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const available = isTauri();
  const full = watchlist.length >= MAX_WATCHLIST;

  const submit = async () => {
    if (busy || !draft.trim()) return;
    const symbol = parseSymbolInput(draft);
    if (!symbol) {
      setHint('6자리 종목코드나 미국 티커를 입력해 주세요.');
      return;
    }
    if (watchlist.includes(symbol) || (DEFAULT_INDICES as readonly string[]).includes(symbol)) {
      setHint('이미 목록에 있어요.');
      return;
    }
    if (full) {
      setHint(`관심 종목은 최대 ${MAX_WATCHLIST}개까지예요.`);
      return;
    }
    setBusy(true);
    setHint(null);
    try {
      const [outcome] = await native.fetchQuotes([symbol]);
      if (outcome?.quote) {
        useStocks.getState().applyOutcomes([outcome]);
        add(symbol);
        setDraft('');
        toast(`${outcome.quote.name} 추가했어요`, 'success', 1600);
      } else {
        setHint(outcome?.error ?? '찾을 수 없는 종목이에요.');
      }
    } catch (err) {
      setHint(describeError(err, '시세 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-2.5">
      <div className="flex gap-1.5">
        <div
          className={cx(
            'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-black/20 px-2 ring-accent/45 transition-shadow duration-150 ease-out focus-within:ring-1',
            hint && 'ring-1 ring-wait/50',
          )}
        >
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setHint(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            disabled={!available || busy}
            maxLength={13}
            placeholder={full ? `최대 ${MAX_WATCHLIST}개까지 추가했어요` : '005930 또는 NVDA'}
            aria-label="관심 종목 코드"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3/80 disabled:opacity-60"
          />
        </div>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!available || busy || !draft.trim()}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-accent/15 px-2.5 text-[12.5px] font-medium text-accent transition-colors duration-150 ease-out hover:bg-accent/22 disabled:opacity-45"
        >
          <Plus size={14} strokeWidth={2.2} />
          {busy ? '확인 중' : '추가'}
        </button>
      </div>
      {hint && <p className="px-0.5 pt-1 text-[11.5px] text-wait">{hint}</p>}
      {watchlist.length > 0 && (
        <ul aria-label="관심 종목 목록" className="mt-1.5 flex flex-col">
          {watchlist.map((symbol) => {
            const name = quotes[symbol]?.name ?? symbolCode(symbol);
            return (
              <li
                key={symbol}
                className="group/item flex h-8 items-center gap-2 rounded-lg px-1.5 transition-colors duration-150 ease-out hover:bg-fill"
              >
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{name}</span>
                <span className="num shrink-0 text-[11px] text-ink-3">{symbolCode(symbol)}</span>
                <button
                  type="button"
                  onClick={() => remove(symbol)}
                  aria-label={`${name} 삭제`}
                  title="삭제"
                  className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 transition-colors duration-150 ease-out hover:bg-fill-hover hover:text-ink"
                >
                  <X size={13} strokeWidth={2.2} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
