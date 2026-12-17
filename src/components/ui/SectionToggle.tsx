import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './primitives';

/** Header row of a collapsible module (same look as the memo section). */
export function SectionToggle({
  title,
  collapsed,
  onToggle,
  aside,
}: {
  title: ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  aside?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className="flex h-8 w-full items-center gap-1.5 rounded-lg px-1.5 text-left transition-colors duration-150 ease-out hover:bg-fill"
    >
      <span className="min-w-0 truncate text-[12px] font-semibold text-ink-2">{title}</span>
      <span className="flex-1" />
      {aside}
      <ChevronDown
        size={14}
        strokeWidth={2}
        className={cx('shrink-0 text-ink-3 transition-transform duration-150 ease-out', collapsed && '-rotate-90')}
        aria-hidden
      />
    </button>
  );
}

/** "HH:mm 기준" hint shown when the module is showing older data. */
export function StaleHint({ at }: { at: string }) {
  return <span className="num shrink-0 text-[11px] text-ink-3">{at} 기준</span>;
}
