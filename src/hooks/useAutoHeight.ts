import { useLayoutEffect, useRef, type RefObject } from 'react';
import { native } from '../lib/tauri';

/**
 * Sizes the native window to its content: header + modules (+ border), clamped by
 * the backend to 240–640px. Uses timers rather than requestAnimationFrame because
 * the window starts hidden and hidden webviews do not run animation frames.
 */
export function useAutoHeight(
  header: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
  onFirstFit: () => void,
) {
  const firstFit = useRef(onFirstFit);
  firstFit.current = onFirstFit;

  useLayoutEffect(() => {
    const h = header.current;
    const c = content.current;
    if (!h || !c) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = -1;
    let fitted = false;

    const apply = () => {
      timer = null;
      const height = Math.ceil(h.getBoundingClientRect().height + c.getBoundingClientRect().height + 2);
      if (height === last) return;
      last = height;
      native
        .resizeWidget(height)
        .catch(() => undefined)
        .finally(() => {
          if (!fitted) {
            fitted = true;
            firstFit.current();
          }
        });
    };
    const schedule = () => {
      if (timer === null) timer = setTimeout(apply, 16);
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(h);
    ro.observe(c);
    schedule();
    return () => {
      ro.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, [header, content]);
}
