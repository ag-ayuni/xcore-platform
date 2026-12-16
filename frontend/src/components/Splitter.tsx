import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * A width people can drag (a side panel next to the main content), remembered in this browser.
 * Returns the width and the props of the drag handle (pointer, keyboard ← → and double-click to reset).
 */
export function useResizableWidth(storageKey: string, initial: number, min: number, max: number) {
  const clamp = useCallback(
    (w: number) => Math.round(Math.min(Math.max(w, min), Math.max(min, Math.min(max, window.innerWidth - 520)))),
    [min, max],
  );
  const [width, setWidth] = useState(() => {
    try {
      const v = Number(localStorage.getItem(storageKey));
      return v ? clamp(v) : initial;
    } catch {
      return initial;
    }
  });
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const persist = useCallback(
    (w: number) => {
      try {
        localStorage.setItem(storageKey, String(w));
      } catch {
        /* storage may be unavailable */
      }
    },
    [storageKey],
  );

  useEffect(() => {
    const onResize = () => setWidth((w) => clamp(w));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clamp]);

  const handle = {
    role: 'separator',
    'aria-orientation': 'vertical' as const,
    'aria-valuenow': width,
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-label': 'Resize the panel — drag, or use the arrow keys; double-click to reset',
    title: 'Drag to resize · double-click to reset',
    tabIndex: 0,
    'data-dragging': dragging || undefined,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, w: width };
      setDragging(true);
      document.body.classList.add('is-resizing');
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      setWidth(clamp(drag.current.w + e.clientX - drag.current.x));
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      e.currentTarget.releasePointerCapture(e.pointerId);
      drag.current = null;
      setDragging(false);
      document.body.classList.remove('is-resizing');
      setWidth((w) => {
        persist(w);
        return w;
      });
    },
    onDoubleClick: () => {
      setWidth(initial);
      persist(initial);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 60 : 20;
      const next = e.key === 'ArrowLeft' ? width - step : e.key === 'ArrowRight' ? width + step : null;
      if (next === null) return;
      e.preventDefault();
      const w = clamp(next);
      setWidth(w);
      persist(w);
    },
  };
  return { width, handle };
}
