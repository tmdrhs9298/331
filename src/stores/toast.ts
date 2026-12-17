import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  toast: Toast | null;
  show: (message: string, tone?: ToastTone, durationMs?: number) => void;
  dismiss: () => void;
}

let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

export const useToast = create<ToastState>()((set) => ({
  toast: null,
  show: (message, tone = 'info', durationMs = tone === 'error' ? 4000 : 1200) => {
    if (timer) clearTimeout(timer);
    const id = ++seq;
    set({ toast: { id, message, tone } });
    timer = setTimeout(() => {
      set((s) => (s.toast?.id === id ? { toast: null } : s));
    }, durationMs);
  },
  dismiss: () => set({ toast: null }),
}));

export const toast = (message: string, tone?: ToastTone, durationMs?: number) =>
  useToast.getState().show(message, tone, durationMs);
