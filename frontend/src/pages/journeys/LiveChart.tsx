/** The real organization chart, worked by the journey: it presses the real buttons, so what is shown is what they do. */
import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';

import type { OrganizationData } from '@/api/types';
import { Structure } from '@/pages/organization/OrganizationPage';

import { find, TRAVEL, type Move, type Step } from './clock';
import type { OrgScene } from './organizationJourney';

const Chart = memo(Structure);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Write into a field as a person does, so that React hears it. */
function write(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Bring a choice into sight inside its own list, without moving the page. */
function bring(el: Element, smooth: boolean) {
  const list = el.closest('.org-filters__body');
  if (!list) return;
  const a = el.getBoundingClientRect();
  const b = list.getBoundingClientRect();
  if (a.top > b.top + 30 && a.bottom < b.bottom - 30) return;
  list.scrollTo({ top: list.scrollTop + a.top - b.top - b.height / 3, behavior: smooth ? 'smooth' : 'auto' });
}

export default function LiveChart({
  data,
  step,
  take,
  t,
  stage,
  active,
}: {
  data: OrganizationData;
  step: Step<OrgScene>;
  take: number;
  t: number;
  stage: RefObject<HTMLDivElement>;
  active: boolean;
}) {
  const demo = useMemo(() => ({ ...step.scene, n: take }), [step, take]);
  const now = useRef({ take: 0, t: 0, done: 0, brought: -1, busy: false });
  useEffect(() => {
    const s = now.current;
    if (s.take !== take) now.current = { take, t, done: 0, brought: -1, busy: false };
    const run = now.current;
    run.t = t;
    if (!active) return;
    const whole = t >= step.seconds; // opened at its end: everything at once
    const next = step.moves.findIndex((m, i) => i > run.brought && m.at <= t);
    if (next >= 0) {
      run.brought = next;
      const el = find(stage.current, step.moves[next].to);
      if (el) bring(el, !whole);
    }
    const act = async (m: Move) => {
      if (m.unless && find(stage.current, m.unless)) return;
      const el = find(stage.current, m.to);
      if (!el) return;
      if (whole) bring(el, false);
      if (m.click) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      if (m.type && el instanceof HTMLInputElement)
        for (let i = whole ? m.type.length : 1; i <= m.type.length; i += 1) {
          if (now.current !== run) return;
          write(el, m.type.slice(0, i));
          if (!whole) await wait(110);
        }
    };
    const work = async () => {
      if (run.busy) return;
      run.busy = true;
      while (now.current === run && run.done < step.moves.length && step.moves[run.done].at + TRAVEL <= run.t) {
        await act(step.moves[run.done]);
        run.done += 1;
        await wait(whole ? 90 : 0);
      }
      run.busy = false;
    };
    void work();
  }, [t, take, step, stage, active]);
  return <Chart data={data} demo={demo} />;
}
