import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  children: ReactNode;
}

/** 28px square icon button with a tooltip and accessible label. */
export function IconButton({ label, active, className, children, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx(
        'grid size-7 shrink-0 place-items-center rounded-lg transition-colors duration-150 ease-out',
        active ? 'text-accent hover:bg-fill-hover' : 'text-ink-2 hover:bg-fill-hover hover:text-ink',
        'active:bg-fill-press',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

/** Full-width settings row with a toggle switch; the whole row is the hit target. */
export function SwitchRow({ checked, onChange, label, description, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ease-out',
        'hover:bg-fill disabled:opacity-45 disabled:hover:bg-transparent',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-3">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          'relative h-[18px] w-8 shrink-0 rounded-full transition-colors duration-150 ease-out',
          checked ? 'bg-accent-strong' : 'bg-white/15',
        )}
      >
        <span
          className={cx(
            'absolute top-[2px] left-[2px] size-[14px] rounded-full bg-white shadow-sm transition-transform duration-150 ease-out',
            checked && 'translate-x-[14px]',
          )}
        />
      </span>
    </button>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}

export function Segmented<T extends string>({ value, options, onChange, label }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-black/25 p-0.5">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            className={cx(
              'num flex-1 rounded-md px-2 py-1 text-[12px] transition-colors duration-150 ease-out',
              selected ? 'bg-white/14 text-ink shadow-sm' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-3 pb-1 text-[11px] font-medium tracking-wide text-ink-3">{children}</div>;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'default' | 'danger' | 'accent';
  children: ReactNode;
}

export function Button({ tone = 'default', className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium',
        'transition-colors duration-150 ease-out disabled:opacity-45',
        tone === 'default' && 'bg-fill text-ink hover:bg-fill-hover active:bg-fill-press',
        tone === 'accent' && 'bg-accent/15 text-accent hover:bg-accent/22 active:bg-accent/30',
        tone === 'danger' && 'bg-down/15 text-down hover:bg-down/22 active:bg-down/30',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
