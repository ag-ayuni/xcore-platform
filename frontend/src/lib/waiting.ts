import { useEffect, useState } from 'react';

/** seconds until a wait is called long, and until reloading is offered */
export const SLOW = 6;
export const VERY_SLOW = 20;

/** Whole seconds since the component appeared; counts on only while `on`. */
export function useSeconds(on = true): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!on) return;
    const start = Date.now();
    setSeconds(0);
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(t);
  }, [on]);
  return seconds;
}

/** Leaving the page now would lose something: the browser asks first. */
export function useStay(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [on]);
}
