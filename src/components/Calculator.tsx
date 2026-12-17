import { ArrowDownUp, Copy, RotateCw } from 'lucide-react';
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { copyText } from '../lib/clipboard';
import {
  convert,
  formatChangeRate,
  formatForCopy,
  formatKrwPrice,
  formatOutput,
  mapCaret,
  parseAmount,
  sanitizeAmount,
  toInputText,
  trendOf,
  type CalcMode,
} from '../lib/format';
import { formatClock, formatClockSeconds } from '../lib/time';
import { ADAPTERS } from '../market/adapters';
import type { FeedStatus } from '../market/feed';
import { useMarket } from '../market/store';
import { useSettings } from '../stores/settings';
import { toast } from '../stores/toast';
import { cx } from './ui/primitives';

export interface CalculatorHandle {
  focusInput: () => void;
}

const PRESETS: Record<CalcMode, { label: string; value: number }[]> = {
  'usdt-krw': [
    { label: '10', value: 10 },
    { label: '50', value: 50 },
    { label: '100', value: 100 },
    { label: '500', value: 500 },
  ],
  'krw-usdt': [
    { label: '1만', value: 10_000 },
    { label: '5만', value: 50_000 },
    { label: '10만', value: 100_000 },
    { label: '100만', value: 1_000_000 },
  ],
};

const UNITS: Record<CalcMode, { from: string; to: string }> = {
  'usdt-krw': { from: 'USDT', to: '원' },
  'krw-usdt': { from: '원', to: 'USDT' },
};

const STATUS_COPY: Record<FeedStatus, { label: string; dot: string }> = {
  connected: { label: '실시간 연결됨', dot: 'bg-live' },
  connecting: { label: '연결 중', dot: 'bg-wait pulse-dot' },
  reconnecting: { label: '재연결 중', dot: 'bg-wait pulse-dot' },
  offline: { label: '오프라인', dot: 'bg-down' },
};

function StatusLine({ onRetry }: { onRetry: () => void }) {
  const status = useMarket((s) => s.status);
  const receivedAt = useMarket((s) => s.receivedAt);
  const fromCache = useMarket((s) => s.fromCache);
  const exchange = useSettings((s) => s.exchange);
  const copy = STATUS_COPY[status];
  const stale = status === 'offline' || (fromCache && status !== 'connected');
  const when = receivedAt ? formatClockSeconds(new Date(receivedAt)) : null;
  const tooltip = when ? `${copy.label} · 마지막 수신 ${when}` : copy.label;

  return (
    <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-ink-3" title={tooltip}>
      <span className={cx('size-[7px] shrink-0 rounded-full', copy.dot)} aria-hidden />
      <span className="truncate">
        {ADAPTERS[exchange].label} · USDT/KRW
        {stale && receivedAt && <span className="num"> · {formatClock(new Date(receivedAt))} 기준</span>}
      </span>
      {status === 'offline' && (
        <button
          type="button"
          onClick={onRetry}
          title="지금 다시 연결"
          aria-label="지금 다시 연결"
          className="reveal -my-1 grid size-5 place-items-center rounded-md text-ink-3 transition-colors duration-150 ease-out hover:bg-fill-hover hover:text-ink"
        >
          <RotateCw size={11} strokeWidth={2.2} />
        </button>
      )}
      <span className="sr-only" role="status">
        {copy.label}
      </span>
    </div>
  );
}

function RateBadge() {
  const usdt = useMarket((s) => s.tickers.USDT);
  const settled = useMarket((s) => s.settled);

  if (!usdt) {
    return settled ? (
      <div className="text-[12.5px] text-ink-3">시세를 아직 받지 못했어요</div>
    ) : (
      <div className="flex items-center gap-2" aria-label="시세 불러오는 중">
        <div className="skeleton h-[18px] w-36" />
        <div className="skeleton h-[18px] w-12" />
      </div>
    );
  }

  const trend = trendOf(usdt.changeRate);
  return (
    <div className="flex items-baseline justify-between gap-2">
      <div className="num text-[15px] font-semibold tracking-[-0.01em] text-ink">
        <span className="text-ink-2 font-medium">1 USDT =</span> {formatKrwPrice(usdt.price)}
        <span className="ml-0.5 text-[13px] font-medium text-ink-2">원</span>
      </div>
      <span
        className={cx(
          'num shrink-0 rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold',
          trend === 'rise' && 'bg-rise/12 text-rise',
          trend === 'fall' && 'bg-fall/12 text-fall',
          trend === 'even' && 'bg-white/6 text-even',
        )}
        title="전일 종가 대비"
      >
        {formatChangeRate(usdt.changeRate)}
      </span>
    </div>
  );
}

interface CalculatorProps {
  onRetry: () => void;
}

export const Calculator = forwardRef<CalculatorHandle, CalculatorProps>(function Calculator({ onRetry }, ref) {
  const mode = useSettings((s) => s.calcMode);
  const copyFormat = useSettings((s) => s.copyFormat);
  const updateSettings = useSettings((s) => s.update);
  const price = useMarket((s) => s.tickers.USDT?.price ?? null);

  const [raw, setRaw] = useState('');
  const [display, setDisplay] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({
    focusInput: () => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.select();
    },
  }));

  const amount = parseAmount(raw);
  const result = useMemo(
    () => (amount !== null && price !== null ? convert(amount, price, mode) : null),
    [amount, price, mode],
  );
  const units = UNITS[mode];

  const setValue = (text: string, m: CalcMode = mode) => {
    const next = sanitizeAmount(text, m);
    setRaw(next.raw);
    setDisplay(next.display);
    return next;
  };

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const typed = e.target.value;
    const caret = e.target.selectionStart ?? typed.length;
    const next = setValue(typed);
    // Keep the caret next to the digit the user just typed once commas are regrouped.
    const pos = mapCaret(typed, caret, next.display);
    if (next.display === display) {
      // Rejected keystroke: React restores the old value and would throw the caret to the end.
      const el = e.target;
      requestAnimationFrame(() => el.setSelectionRange(pos, pos));
    } else {
      pendingCaret.current = pos;
    }
  };

  useLayoutEffect(() => {
    const el = inputRef.current;
    const pos = pendingCaret.current;
    pendingCaret.current = null;
    if (el && pos !== null && document.activeElement === el) el.setSelectionRange(pos, pos);
  }, [display]);

  const switchMode = () => {
    const nextMode: CalcMode = mode === 'usdt-krw' ? 'krw-usdt' : 'usdt-krw';
    // Carry the pair over: "30 USDT → 40,890원" becomes "40,890원 → 30 USDT".
    if (result !== null && amount !== null && amount > 0) {
      setValue(toInputText(result, mode), nextMode);
    } else {
      setValue(raw, nextMode);
    }
    updateSettings({ calcMode: nextMode });
  };

  const copyResult = async () => {
    if (result === null || amount === null || amount === 0) {
      toast(price === null ? '시세를 받은 뒤에 복사할 수 있어요' : '먼저 금액을 입력해 주세요', 'info', 1600);
      return;
    }
    const text = formatForCopy(result, mode, copyFormat);
    const ok = await copyText(text);
    toast(ok ? `복사됨 · ${text}` : '클립보드에 복사하지 못했어요. 다시 시도해 주세요.', ok ? 'success' : 'error');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      switchMode();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void copyResult();
    }
  };

  const applyPreset = (value: number, e: MouseEvent) => {
    const base = e.shiftKey && amount !== null ? amount : 0;
    const total = Math.round((base + value) * 1e6) / 1e6;
    setValue(String(total));
    inputRef.current?.focus({ preventScroll: true });
  };

  const hasResult = result !== null && amount !== null && amount > 0;

  return (
    <section aria-label="USDT 환산 계산기" className="px-3 pt-1 pb-3">
      <div className="flex flex-col gap-1.5 px-1 pb-2.5">
        <StatusLine onRetry={onRetry} />
        <RateBadge />
      </div>

      <div className="relative flex flex-col gap-1">
        <label className="group/input flex h-12 items-center gap-2 rounded-xl bg-black/25 px-3.5 ring-1 ring-white/6 transition-shadow duration-150 ease-out focus-within:ring-accent/55">
          <input
            ref={inputRef}
            value={display}
            onChange={onChange}
            onKeyDown={onKeyDown}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            placeholder="0"
            aria-label={`${units.from} 금액`}
            className="num min-w-0 flex-1 bg-transparent text-[22px] font-semibold tracking-[-0.02em] text-ink outline-none placeholder:text-ink-3/60"
          />
          <span className="shrink-0 text-[13px] font-medium text-ink-2">{units.from}</span>
        </label>

        <button
          type="button"
          onClick={switchMode}
          title="변환 방향 바꾸기 (Tab)"
          aria-label="변환 방향 바꾸기"
          className="absolute top-1/2 left-1/2 z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/12 bg-slate-800 text-ink-2 shadow-md shadow-black/30 transition-colors duration-150 ease-out hover:bg-slate-700 hover:text-ink active:bg-slate-600"
        >
          <ArrowDownUp size={13} strokeWidth={2.2} />
        </button>

        <button
          type="button"
          onClick={() => void copyResult()}
          title={hasResult ? '클릭하여 복사 (Enter)' : undefined}
          aria-label={hasResult ? `결과 ${formatOutput(result, mode)} ${units.to} 복사` : '환산 결과'}
          className="group/result flex h-12 items-center gap-2 rounded-xl bg-white/[0.035] px-3.5 text-left transition-colors duration-150 ease-out hover:bg-white/[0.07] active:bg-white/[0.1]"
        >
          <span
            className={cx(
              'num min-w-0 flex-1 truncate text-[22px] font-semibold tracking-[-0.02em]',
              hasResult ? 'text-accent' : 'text-ink-3/60',
            )}
          >
            {hasResult ? formatOutput(result, mode) : price === null ? '—' : '0'}
          </span>
          {hasResult && (
            <Copy
              size={13}
              strokeWidth={2}
              className="shrink-0 text-ink-3 opacity-0 transition-opacity duration-150 ease-out group-hover/result:opacity-100"
              aria-hidden
            />
          )}
          <span className="shrink-0 text-[13px] font-medium text-ink-2">{units.to}</span>
        </button>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="빠른 금액">
        {PRESETS[mode].map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={(e) => applyPreset(p.value, e)}
            title={`${p.label} ${units.from} 입력 · Shift+클릭으로 더하기`}
            className="num h-7 rounded-lg bg-fill text-[12px] font-medium text-ink-2 transition-colors duration-150 ease-out hover:bg-fill-hover hover:text-ink active:bg-fill-press"
          >
            {p.label}
          </button>
        ))}
      </div>
    </section>
  );
});
