import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appStorage } from '../lib/storage';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
}

export interface NotesData {
  memo: string;
  items: ChecklistItem[];
}

interface NotesActions {
  setMemo: (memo: string) => void;
  addItem: (text: string) => void;
  toggleItem: (id: string) => void;
  editItem: (id: string, text: string) => void;
  removeItem: (id: string) => void;
  clearDone: () => void;
  replaceAll: (data: NotesData) => void;
}

export const MAX_ITEM_LENGTH = 200;
export const MAX_MEMO_LENGTH = 20_000;
const MAX_ITEMS = 300;

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_LENGTH);

/** Validate untrusted data (disk, imported backup) into NotesData, dropping malformed entries. */
export function normalizeNotes(input: unknown): NotesData {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const memo = typeof o.memo === 'string' ? o.memo.slice(0, MAX_MEMO_LENGTH) : '';
  const rawItems = Array.isArray(o.items) ? o.items : [];
  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const it of rawItems) {
    if (!it || typeof it !== 'object') continue;
    const r = it as Record<string, unknown>;
    const text = typeof r.text === 'string' ? clean(r.text) : '';
    if (!text) continue;
    let id = typeof r.id === 'string' && r.id ? r.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    items.push({
      id,
      text,
      done: r.done === true,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return { memo, items };
}

export const useNotes = create<NotesData & NotesActions>()(
  persist(
    (set) => ({
      memo: '',
      items: [],
      setMemo: (memo) => set({ memo: memo.slice(0, MAX_MEMO_LENGTH) }),
      addItem: (text) => {
        const t = clean(text);
        if (!t) return;
        set((s) =>
          s.items.length >= MAX_ITEMS
            ? s
            : { items: [...s.items, { id: newId(), text: t, done: false, createdAt: Date.now() }] },
        );
      },
      toggleItem: (id) =>
        set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) })),
      editItem: (id, text) => {
        const t = clean(text);
        set((s) => ({
          items: t ? s.items.map((i) => (i.id === id ? { ...i, text: t } : i)) : s.items.filter((i) => i.id !== id),
        }));
      },
      removeItem: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      clearDone: () => set((s) => ({ items: s.items.filter((i) => !i.done) })),
      replaceAll: (data) => set(normalizeNotes(data)),
    }),
    {
      name: 'notes',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s): NotesData => ({ memo: s.memo, items: s.items }),
      merge: (persisted, current) => ({ ...current, ...normalizeNotes(persisted) }),
      migrate: (persisted) => normalizeNotes(persisted),
    },
  ),
);

export const NOTES_LIMITS = { MAX_ITEMS };
