import { AlertCircle, Check, Info } from 'lucide-react';
import { useToast } from '../stores/toast';
import { cx } from './ui/primitives';

/** Single toast pill anchored to the bottom of the widget. */
export function ToastHost() {
  const t = useToast((s) => s.toast);
  if (!t) return <div role="status" aria-live="polite" className="sr-only" />;
  const Icon = t.tone === 'success' ? Check : t.tone === 'error' ? AlertCircle : Info;
  return (
    <div
      key={t.id}
      role={t.tone === 'error' ? 'alert' : 'status'}
      aria-live={t.tone === 'error' ? 'assertive' : 'polite'}
      className={cx(
        'pointer-events-none absolute bottom-3 left-1/2 z-50 flex max-w-[calc(100%-24px)] items-start gap-1.5 rounded-xl px-3 py-2',
        'border border-white/12 bg-slate-900/95 text-[12.5px] leading-snug shadow-lg shadow-black/40',
        'animate-[toast-in_150ms_ease-out_both]',
        t.tone === 'error' ? 'text-red-200' : 'text-ink',
      )}
      style={{ transform: 'translateX(-50%)' }}
    >
      <Icon
        size={14}
        strokeWidth={2.4}
        className={cx(
          'mt-px shrink-0',
          t.tone === 'success' && 'text-accent',
          t.tone === 'error' && 'text-down',
          t.tone === 'info' && 'text-ink-2',
        )}
      />
      <span className="num">{t.message}</span>
    </div>
  );
}
