import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

interface Options {
  /** the element that carries the size as a CSS variable */
  box: RefObject<HTMLElement | null>;
  variable: string;
  storageKey: string;
  initial: number;
  min: number;
  /** the most it can take now, e.g. from the width of the window */
  max: () => number;
  /** x: a border between left and right · y: between above and below */
  axis?: 'x' | 'y';
  /** pushed well below the smallest size: close the panel */
  onClose?: () => void;
  /** the size that fits the content (double-click); without it a double-click goes back to the first size */
  fit?: () => number;
  label: string;
}

/**
 * A border people can move: the size of a panel, remembered in this browser. While it moves the size is written straight to
 * the page, once per frame, so nothing is drawn again by React and the border stays under the pointer.
 */
export function useSplitter({
  box,
  variable,
  storageKey,
  initial,
  min,
  max,
  axis = 'x',
  onClose,
  fit,
  label,
}: Options) {
  const clamp = useCallback((v: number) => Math.round(Math.max(min, Math.min(v, Math.max(min, max())))), [min, max]);
  const [size, setSize] = useState(() => {
    try {
      return Number(localStorage.getItem(storageKey)) || initial;
    } catch {
      return initial;
    }
  });
  const now = useRef(size);
  const frame = useRef(0);
  const drag = useRef<{ at: number; from: number } | null>(null);
  const [state, setState] = useState<'' | 'move' | 'close'>('');

  const show = useCallback(
    (v: number) => {
      now.current = v;
      box.current?.style.setProperty(variable, `${v}px`);
    },
    [box, variable],
  );
  const keep = useCallback(
    (v: number) => {
      const w = clamp(v);
      show(w);
      setSize(w);
      try {
        localStorage.setItem(storageKey, String(w));
      } catch {
        /* storage may be unavailable */
      }
    },
    [clamp, show, storageKey],
  );
  // what was kept on a large screen may be too much for this one; it comes back when the window is large again
  useEffect(() => {
    const apply = () => show(clamp(size));
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [clamp, show, size]);
  const finish = useCallback(() => {
    cancelAnimationFrame(frame.current);
    drag.current = null;
    setState('');
    document.body.classList.remove('is-resizing', 'is-resizing--y');
  }, []);
  useEffect(() => finish, [finish]);

  const place = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current!;
    return d.from + (axis === 'x' ? e.clientX : e.clientY) - d.at;
  };
  const handle = {
    role: 'separator',
    'aria-orientation': axis === 'x' ? ('vertical' as const) : ('horizontal' as const),
    'aria-valuenow': size,
    'aria-valuemin': min,
    'aria-valuemax': Math.max(min, Math.round(max())),
    'aria-label': label,
    tabIndex: 0,
    'data-state': state || undefined,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.focus({ preventScroll: true });
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { at: axis === 'x' ? e.clientX : e.clientY, from: now.current };
      setState('move');
      document.body.classList.add('is-resizing');
      if (axis === 'y') document.body.classList.add('is-resizing--y');
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const v = place(e);
      setState(onClose && v < min * 0.6 ? 'close' : 'move');
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => show(clamp(v)));
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const v = place(e);
      const moved = Math.abs(v - drag.current.from) > 2;
      finish();
      if (onClose && v < min * 0.6) {
        show(clamp(size));
        onClose();
      } else if (moved) keep(v);
    },
    onPointerCancel: () => {
      finish();
      show(clamp(size));
    },
    onDoubleClick: () => keep(fit?.() ?? initial),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 80 : 20;
      const [less, more] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      if (e.key === less) keep(now.current - step);
      else if (e.key === more) keep(now.current + step);
      else if (e.key === 'Home') keep(min);
      else if (e.key === 'End') keep(max());
      else if (e.key === 'Enter') keep(fit?.() ?? initial);
      else return;
      e.preventDefault();
    },
  };
  return { size, handle, keep };
}
