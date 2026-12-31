/**
 * What makes the journeys move: every picture is drawn from one number, the seconds since its step began. So a step can be paused,
 * slowed down, repeated and opened in the middle, and always looks the same.
 */
import { useEffect, useRef, useState } from 'react';

/** A movement of the pointer: where to, when, and what happens there. */
export interface Move {
  /** the second in which the pointer sets off */
  at: number;
  /** a CSS selector inside the stage; `button::Offshore` takes the button with that text */
  to: string;
  /** press it (in a drawn scene this is only shown) */
  click?: boolean;
  /** write this into the field */
  type?: string;
  /** only while this is not there */
  unless?: string;
}

export interface Step<S = unknown> {
  id: string;
  /** the part of the journey */
  part: string;
  title: string;
  text: string;
  seconds: number;
  moves: Move[];
  go?: { label: string; to: string };
  scene: S;
}

/** From setting off to pressing, seconds. */
export const TRAVEL = 0.8;

export const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Seconds that run while `playing`; `onEnd` once when the step is over. */
export function useClock(
  run: string,
  seconds: number,
  playing: boolean,
  speed: number,
  whole: boolean,
  onEnd: () => void,
) {
  const [now, setNow] = useState({ run, t: whole ? seconds : 0 });
  // another step: its first picture is drawn at once, never one of the last step
  const current = now.run === run ? now : { run, t: whole ? seconds : 0 };
  if (now.run !== run) setNow(current);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  const t = useRef(current.t);
  t.current = current.t;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = 0;
    let shown = t.current;
    let time = shown;
    const tick = (at: number) => {
      // a page in the background gets no frames: it goes on where it was
      time = Math.min(seconds, time + (Math.min(at - last, 100) / 1000) * speed);
      last = at;
      if (time - shown > 0.03 || time >= seconds) {
        shown = time;
        setNow({ run, t: time });
      }
      if (time >= seconds) end.current();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [run, seconds, playing, speed]);
  const jump = (to: number) => setNow({ run, t: Math.max(0, Math.min(seconds, to)) });
  return [current.t, jump] as const;
}

/** The element of a target such as `.org-choice::Offshore`. */
export function find(root: HTMLElement | null, target: string): Element | null {
  if (!root) return null;
  const [selector, text] = target.split('::');
  if (!text) return root.querySelector(selector);
  const all = [...root.querySelectorAll(selector)];
  const read = (e: Element) => (e.textContent ?? '').trim();
  return all.find((e) => read(e) === text) ?? all.find((e) => read(e).includes(text)) ?? null;
}

// ----------------------------------------------------------------------- small helpers of the drawn scenes

/** The class that lets something appear at a second. */
export const at = (t: number, when: number, until = Infinity) => (t >= when && t < until ? 'is-in' : 'is-out');

/** 0 → 1 between two moments, soft at both ends. */
export function part(t: number, from: number, long: number): number {
  const x = Math.max(0, Math.min(1, (t - from) / long));
  return x * x * (3 - 2 * x);
}

/** The part of a text that is written by now. */
export const written = (text: string, t: number, from: number, speed = 42) =>
  text.slice(0, Math.max(0, Math.floor((t - from) * speed)));
