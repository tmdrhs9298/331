import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MAX_ITEM_LENGTH, MAX_MEMO_LENGTH, NOTES_LIMITS, useNotes, type ChecklistItem } from '../stores/notes';
import { useSettings } from '../stores/settings';
import { toast } from '../stores/toast';
import { cx } from './ui/primitives';

const MEMO_MIN_PX = 44;
const MEMO_MAX_PX = 156;

function ItemRow({ item }: { item: ChecklistItem }) {
  const toggle = useNotes((s) => s.toggleItem);
  const edit = useNotes((s) => s.editItem);
  const remove = useNotes((s) => s.removeItem);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    edit(item.id, draft);
    setEditing(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      // Cancel the edit only; do not let the widget-level Esc release focus.
      e.preventDefault();
      e.stopPropagation();
      setDraft(item.text);
      setEditing(false);
    }
  };

  return (
    <li className="group/item flex min-h-8 items-center gap-2 rounded-lg px-1.5 transition-colors duration-150 ease-out hover:bg-fill">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.done ? `${item.text} 완료 취소` : `${item.text} 완료`}
        onClick={() => toggle(item.id)}
        className={cx(
          'grid size-4 shrink-0 place-items-center rounded-[5px] border transition-colors duration-150 ease-out',
          item.done ? 'border-accent-strong bg-accent-strong text-slate-900' : 'border-white/25 hover:border-white/45',
        )}
      >
        {item.done && <Check size={11} strokeWidth={3.2} />}
      </button>
      {editing ? (
        <input
          ref={inputRef}
          value={draft}
          maxLength={MAX_ITEM_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
          aria-label="할 일 수정"
          className="min-w-0 flex-1 rounded bg-black/30 px-1.5 py-0.5 text-[13px] text-ink outline-none ring-1 ring-accent/50"
        />
      ) : (
        <span
          onDoubleClick={() => {
            setDraft(item.text);
            setEditing(true);
          }}
          title="더블클릭하여 수정"
          className={cx(
            'min-w-0 flex-1 truncate py-1 text-[13px] transition-colors duration-150 ease-out',
            item.done ? 'text-ink-3 line-through decoration-white/30' : 'text-ink',
          )}
        >
          {item.text}
        </span>
      )}
      {!editing && (
        <button
          type="button"
          aria-label={`${item.text} 삭제`}
          title="삭제"
          onClick={() => remove(item.id)}
          className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity duration-150 ease-out group-hover/item:opacity-100 hover:bg-fill-hover hover:text-ink focus-visible:opacity-100"
        >
          <X size={13} strokeWidth={2.2} />
        </button>
      )}
    </li>
  );
}

function MemoField() {
  const memo = useNotes((s) => s.memo);
  const setMemo = useNotes((s) => s.setMemo);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the text up to a cap, then scroll inside.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, MEMO_MIN_PX), MEMO_MAX_PX)}px`;
  }, [memo]);

  return (
    <textarea
      ref={ref}
      value={memo}
      maxLength={MAX_MEMO_LENGTH}
      onChange={(e) => setMemo(e.target.value)}
      placeholder="메모를 적어 두세요"
      aria-label="메모"
      spellCheck={false}
      className="thin-scroll block w-full resize-none rounded-lg bg-black/20 px-2.5 py-2 text-[13px] leading-[1.55] text-ink outline-none ring-1 ring-white/5 transition-shadow duration-150 ease-out placeholder:text-ink-3/70 focus:ring-accent/45"
    />
  );
}

export function Notes() {
  const items = useNotes((s) => s.items);
  const addItem = useNotes((s) => s.addItem);
  const clearDone = useNotes((s) => s.clearDone);
  const collapsed = useSettings((s) => s.collapsed.notes);
  const toggleCollapsed = useSettings((s) => s.toggleCollapsed);
  const [draft, setDraft] = useState('');

  const remaining = items.filter((i) => !i.done).length;
  const done = items.length - remaining;

  const submit = () => {
    if (!draft.trim()) return;
    if (items.length >= NOTES_LIMITS.MAX_ITEMS) {
      toast(`할 일은 최대 ${NOTES_LIMITS.MAX_ITEMS}개까지 둘 수 있어요. 완료 항목을 정리해 주세요.`, 'error');
      return;
    }
    addItem(draft);
    setDraft('');
  };

  return (
    <section aria-label="퀵 메모" className="border-t border-line px-3 pt-1.5 pb-3">
      <button
        type="button"
        onClick={() => toggleCollapsed('notes')}
        aria-expanded={!collapsed}
        className="flex h-8 w-full items-center gap-1.5 rounded-lg px-1.5 text-left transition-colors duration-150 ease-out hover:bg-fill"
      >
        <span className="text-[12px] font-semibold text-ink-2">메모</span>
        {remaining > 0 && (
          <span className="num rounded-full bg-white/8 px-1.5 text-[11px] leading-[18px] text-ink-2">{remaining}</span>
        )}
        <span className="flex-1" />
        <ChevronDown
          size={14}
          strokeWidth={2}
          className={cx('text-ink-3 transition-transform duration-150 ease-out', collapsed && '-rotate-90')}
          aria-hidden
        />
      </button>

      {!collapsed && (
        <div className="mt-1 flex flex-col gap-2">
          <div>
            {items.length > 0 && (
              <ul className="mb-1 flex flex-col" aria-label="할 일 목록">
                {items.map((item) => (
                  <ItemRow key={item.id} item={item} />
                ))}
              </ul>
            )}
            <div className="flex h-8 items-center gap-2 rounded-lg px-1.5 ring-accent/45 transition-shadow duration-150 ease-out focus-within:bg-black/20 focus-within:ring-1">
              <Plus size={14} strokeWidth={2.2} className="shrink-0 text-ink-3" aria-hidden />
              <input
                value={draft}
                maxLength={MAX_ITEM_LENGTH}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={items.length === 0 ? '할 일을 추가해 보세요 (Enter)' : '할 일 추가'}
                aria-label="할 일 추가"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3/80"
              />
            </div>
            {done > 0 && (
              <div className="flex justify-end px-1 pt-0.5">
                <button
                  type="button"
                  onClick={clearDone}
                  className="rounded px-1 text-[11.5px] text-ink-3 transition-colors duration-150 ease-out hover:text-ink-2"
                >
                  완료 {done}개 지우기
                </button>
              </div>
            )}
          </div>
          <MemoField />
        </div>
      )}
    </section>
  );
}
