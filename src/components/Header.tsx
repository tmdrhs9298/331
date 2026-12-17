import { ArrowLeft, Minus, Pin, PinOff, Settings2 } from 'lucide-react';
import { forwardRef } from 'react';
import { useMinuteClock } from '../hooks/useClock';
import { formatClock, formatDate } from '../lib/time';
import { cx, IconButton } from './ui/primitives';
import { WeatherChip } from './Weather';

interface HeaderProps {
  showClock: boolean;
  showWeather: boolean;
  view: 'main' | 'settings';
  pinned: boolean;
  onTogglePin: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onHide: () => void;
}

function Clock() {
  const now = useMinuteClock();
  return (
    <div data-tauri-drag-region className="flex min-w-0 items-baseline gap-2">
      <span data-tauri-drag-region className="num text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink">
        {formatClock(now)}
      </span>
      <span data-tauri-drag-region className="num text-[12px] leading-none text-ink-3">
        {formatDate(now)}
      </span>
    </div>
  );
}

/** Top bar: clock + drag handle; controls fade in on hover. */
export const Header = forwardRef<HTMLElement, HeaderProps>(function Header(
  { showClock, showWeather, view, pinned, onTogglePin, onOpenSettings, onCloseSettings, onHide },
  ref,
) {
  const inSettings = view === 'settings';
  return (
    <header
      ref={ref}
      data-tauri-drag-region
      className={cx(
        'flex shrink-0 items-center gap-1 pr-2',
        showClock || inSettings ? 'h-[52px] pl-4' : showWeather ? 'h-10 pl-3' : 'h-9 pl-3',
      )}
    >
      {inSettings ? (
        <div data-tauri-drag-region className="-ml-2 flex min-w-0 flex-1 items-center gap-1">
          <IconButton label="뒤로 (Esc)" onClick={onCloseSettings}>
            <ArrowLeft size={16} strokeWidth={2} />
          </IconButton>
          <span data-tauri-drag-region className="text-[14px] font-semibold text-ink">
            설정
          </span>
        </div>
      ) : (
        <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center">
          {showClock && <Clock />}
          <span data-tauri-drag-region className="h-full min-w-0 flex-1" />
          {showWeather && <WeatherChip />}
        </div>
      )}

      <div className="flex items-center gap-0.5">
        <IconButton
          label={pinned ? '항상 위 고정 해제' : '항상 위에 고정'}
          active={pinned}
          onClick={onTogglePin}
          // A pinned widget keeps a faint pin visible so the state is never a surprise.
          className="reveal"
          data-persist={pinned}
        >
          {pinned ? <Pin size={15} strokeWidth={2} className="fill-current" /> : <PinOff size={15} strokeWidth={2} />}
        </IconButton>
        {!inSettings && (
          <IconButton label="설정" onClick={onOpenSettings} className="reveal">
            <Settings2 size={15} strokeWidth={2} />
          </IconButton>
        )}
        <IconButton label="숨기기 (Alt+Shift+U로 다시 열기)" onClick={onHide} className="reveal">
          <Minus size={16} strokeWidth={2} />
        </IconButton>
      </div>
    </header>
  );
});
