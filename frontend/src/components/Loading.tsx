/**
 * Everything the application shows while people wait — one design for all pages.
 *
 *  <Loading shape label>   the outline of what is coming: no jump when it arrives
 *  <Spinner label>         a small wait inside a panel or a dialog
 *  <JobProgress …>         a long action: its steps, how far it is, the time so far
 *  <ActivityBar>           a thin line under the header while data is fetched or saved
 *  <Splash>                opening the application (same look as in index.html)
 *
 * A short wait shows nothing at all (it would only flicker); a long one says so and offers to reload.
 */
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { Check, Info, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import type { Progress } from '@/api/client';
import { SLOW, useSeconds, VERY_SLOW } from '@/lib/waiting';

/** One outline follows another (the file of a page, then its data): the second one goes on without a gap. */
let lastSeen = 0;
function useFollowsOn(): boolean {
  const [follows] = useState(() => performance.now() - lastSeen < 400);
  useLayoutEffect(() => {
    const start = performance.now();
    return () => {
      if (follows || performance.now() - start > 180) lastSeen = performance.now();
    };
  }, [follows]);
  return follows;
}

function LongWait() {
  const seconds = useSeconds();
  if (seconds < SLOW) return null;
  const very = seconds >= VERY_SLOW;
  return (
    <div className="long-wait">
      <Info size={16} aria-hidden />
      <span>
        <strong>Still loading.</strong>{' '}
        {very
          ? 'The server may be busy or your connection slow. You can keep waiting, or reload the page.'
          : 'This takes a little longer than usual.'}
      </span>
      {very && (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => window.location.reload()}>
          <RotateCcw size={13} /> Reload
        </button>
      )}
    </div>
  );
}

/** A grey bar in place of a text or a picture. */
function Bone({ w, h, r, className = '' }: { w?: number | string; h?: number; r?: number; className?: string }) {
  return <i className={`bone ${className}`} style={{ width: w, height: h, borderRadius: r }} />;
}
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
/** different lengths that look like text, the same at every drawing */
const LENGTHS = ['72%', '54%', '86%', '61%', '78%', '47%', '69%', '58%'];
const length = (i: number) => LENGTHS[i % LENGTHS.length];

const Head = () => (
  <div className="sk-head">
    <Bone w={120} h={10} />
    <Bone w={300} h={26} r={8} />
    <Bone w="46%" h={12} />
  </div>
);
const Stats = ({ n = 4 }: { n?: number }) => (
  <div className="stats">
    {times(n, (i) => (
      <div key={i} className="stat sk-stat">
        <Bone w={64} h={24} r={7} />
        <Bone w="62%" h={11} />
      </div>
    ))}
  </div>
);
const Table = ({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) => (
  <div className="card card--flush sk-table" style={{ '--cols': cols } as CSSProperties}>
    <div className="sk-row sk-row--head">
      {times(cols, (i) => (
        <Bone key={i} w={i ? '46%' : '60%'} h={10} />
      ))}
    </div>
    {times(rows, (r) => (
      <div key={r} className="sk-row">
        {times(cols, (c) => (
          <Bone key={c} w={length(r + c * 3)} h={12} />
        ))}
      </div>
    ))}
  </div>
);
const Lines = ({ rows = 5 }: { rows?: number }) => (
  <div className="sk-lines">
    {times(rows, (i) => (
      <Bone key={i} w={length(i)} h={12} />
    ))}
  </div>
);
const List = ({ rows = 4 }: { rows?: number }) => (
  <div className="sk-list">
    {times(rows, (i) => (
      <div key={i} className="sk-item">
        <Bone w={34} h={34} r={10} />
        <div>
          <Bone w={length(i)} h={13} />
          <Bone w={length(i + 3)} h={10} />
        </div>
      </div>
    ))}
  </div>
);
const Form = ({ rows = 3 }: { rows?: number }) => (
  <div className="card sk-form">
    {times(rows * 2, (i) => (
      <div key={i}>
        <Bone w={length(i + 5)} h={11} className="sk-form__label" />
        <Bone w="100%" h={36} r={9} />
      </div>
    ))}
  </div>
);
const Detail = () => (
  <>
    <div className="card sk-hero">
      <Bone w="42%" h={11} />
      <div className="sk-hero__row">
        <Bone w={56} h={56} r={14} />
        <div>
          <Bone w={150} h={12} />
          <Bone w="58%" h={24} r={8} />
          <Bone w={210} h={14} />
        </div>
      </div>
      <div className="sk-pills">
        {[142, 156, 128, 118].map((w) => (
          <Bone key={w} w={w} h={34} r={9} />
        ))}
      </div>
    </div>
    <div className="sk-pills sk-tabs">
      {[118, 190, 74, 80, 88].map((w) => (
        <Bone key={w} w={w} h={16} />
      ))}
    </div>
    <div className="card">
      <Lines rows={6} />
    </div>
  </>
);
const Library = () => (
  <div className="library">
    <div className="card sk-tree">
      <Bone w={150} h={16} />
      <Bone w="100%" h={36} r={9} />
      {times(12, (i) => (
        <div key={i} className="sk-tree__row">
          <Bone w={24} h={24} r={7} />
          <Bone w={length(i)} h={12} />
        </div>
      ))}
    </div>
    <div>
      <Detail />
    </div>
  </div>
);
const Home = () => (
  <>
    <Bone w="100%" h={172} r={20} />
    <div className="work-strip">
      {times(4, (i) => (
        <div key={i} className="work-tile">
          <Bone w={38} h={38} r={10} />
          <div className="sk-grow">
            <Bone w={46} h={18} />
            <Bone w="80%" h={10} />
          </div>
        </div>
      ))}
    </div>
    <div className="card">
      <Bone w={190} h={16} />
      <Bars />
    </div>
    <Table rows={5} />
  </>
);
const HEIGHTS = [38, 62, 48, 80, 56, 92, 70, 44, 76, 58, 86, 66];
const Bars = () => (
  <div className="sk-bars">
    {HEIGHTS.map((h, i) => (
      <i key={i} className="bone" style={{ height: `${h}%` }} />
    ))}
  </div>
);
/** cards of an organization chart, joined by lines */
const Org = () => (
  <div className="sk-org">
    <Bone w={230} h={70} r={12} />
    <span className="sk-org__line" />
    <div className="sk-org__row">
      {times(4, (i) => (
        <div key={i}>
          <Bone w="100%" h={62} r={12} />
          <Bone w="84%" h={40} r={10} />
          <Bone w="84%" h={40} r={10} />
        </div>
      ))}
    </div>
  </div>
);
/** swimlanes with activities */
const Model = () => (
  <div className="sk-model">
    {[
      [6, 26, 64],
      [16, 46],
      [36, 56, 80],
    ].map((boxes, lane) => (
      <div key={lane} className="sk-model__lane">
        {boxes.map((x) => (
          <i key={x} className="bone" style={{ left: `${x}%` }} />
        ))}
      </div>
    ))}
  </div>
);

const SHAPES = {
  page: () => (
    <>
      <Head />
      <Stats />
      <Table />
    </>
  ),
  home: Home,
  library: Library,
  detail: Detail,
  organization: () => (
    <>
      <div className="org-levels">
        {times(5, (i) => (
          <div key={i} className="stat sk-stat">
            <Bone w={56} h={20} />
            <Bone w="60%" h={10} />
          </div>
        ))}
      </div>
      <div className="sk-pills">
        <Bone w={92} h={36} r={9} />
        <Bone w={330} h={36} r={9} />
        <Bone w={240} h={36} r={9} />
      </div>
      <div className="org-canvas sk-canvas">
        <Org />
      </div>
    </>
  ),
  table: Table,
  stats: () => (
    <>
      <Stats />
      <Table rows={6} />
    </>
  ),
  figures: () => (
    <>
      <Stats />
      <div className="card">
        <Bone w={190} h={16} />
        <Bars />
      </div>
      <Table rows={4} />
    </>
  ),
  list: List,
  lines: Lines,
  form: Form,
  settings: () => (
    <>
      <Head />
      <div className="sk-pills sk-tabs">
        {[92, 118, 84, 130, 76].map((w) => (
          <Bone key={w} w={w} h={16} />
        ))}
      </div>
      <Form rows={5} />
    </>
  ),
  split: () => (
    <div className="gov-layout">
      <List rows={5} />
      <div className="card">
        <Bone w="52%" h={20} />
        <Lines rows={7} />
      </div>
    </div>
  ),
  model: Model,
} as const;
export type Shape = keyof typeof SHAPES;

/** The outline of what is coming. `chip` shows the label on it, for something that is being drawn or worked out. */
export function Loading({
  shape = 'lines',
  label = 'Loading…',
  rows,
  cols,
  chip = false,
  height,
}: {
  shape?: Shape;
  label?: string;
  rows?: number;
  cols?: number;
  chip?: boolean;
  height?: number;
}) {
  const follows = useFollowsOn();
  const Drawing = SHAPES[shape] as (p: { rows?: number; cols?: number }) => ReactNode;
  return (
    <div
      className={`loading loading--${shape} ${follows ? 'is-on' : ''}`}
      role="status"
      aria-busy="true"
      style={height ? { height } : undefined}
    >
      {chip ? (
        <div className="loading__chip">
          <i className="ring" /> {label}
        </div>
      ) : (
        <span className="sr-only">{label}</span>
      )}
      <LongWait />
      <div className="loading__shape" aria-hidden>
        <Drawing rows={rows} cols={cols} />
      </div>
    </div>
  );
}

/** A small wait inside a panel or a dialog. */
export function Spinner({ label = 'Loading…' }: { label?: string }) {
  const seconds = useSeconds();
  return (
    <div className="spinner" role="status">
      <i className="ring" aria-hidden />
      <span>
        {label}
        {seconds >= SLOW && <small>This takes a little longer than usual.</small>}
      </span>
    </div>
  );
}

/** The whole window, while the session is checked. The look is in index.html, which shows it before this file is here. */
export function Splash() {
  return (
    <div className="splash" role="status">
      <img src="/hub-mark.svg" alt="" width={72} height={72} />
      <strong>Business Process Hub</strong>
      <span className="splash__bar" aria-hidden>
        <i />
      </span>
      <span>Opening…</span>
      <small>Still opening. Check your connection, or reload the page.</small>
    </div>
  );
}

/** Data is on its way or being saved: a thin line under the header, never in the way. */
export function ActivityBar() {
  const on = useIsFetching() + useIsMutating() > 0;
  return <div className={`activity-bar ${on ? 'is-on' : ''}`} aria-hidden />;
}

/** A bar from 0 to 100; without a percentage it moves to show that work goes on. */
export function Bar({ percent, label }: { percent?: number; label: string }) {
  const known = percent !== undefined;
  return (
    <div
      className={`bar ${known ? '' : 'bar--open'}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(percent) : undefined}
    >
      <i style={known ? { transform: `scaleX(${Math.min(100, Math.max(0, percent)) / 100})` } : undefined} />
    </div>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export interface JobStep {
  key: string;
  label: string;
}

/** A long action: what is done, what goes on now, how far it is and the time so far. */
export function JobProgress({
  title,
  steps,
  progress,
  unit = 'rows',
  note,
}: {
  title: string;
  /** in their order; none for an action that is one step */
  steps?: JobStep[];
  progress?: Progress | null;
  /** what is counted: “1,200 of 3,865 rows” */
  unit?: string;
  note?: ReactNode;
}) {
  const seconds = useSeconds();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // in a long dialog too; no value is given back: browsers answer with a promise, React takes that for a clean-up
    void box.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, []);
  const at = steps ? steps.findIndex((s) => s.key === progress?.step) : -1;
  const now = Math.max(0, at);
  // never backwards, whatever arrives
  const most = useRef(0);
  const percent = progress?.percent;
  if (percent !== undefined) most.current = Math.max(most.current, percent);
  const count =
    progress?.total && progress.done !== undefined
      ? `${progress.done.toLocaleString()} of ${progress.total.toLocaleString()} ${unit}`
      : '';
  return (
    <div className="job" ref={box}>
      <div className="job__head">
        <i className="ring ring--big" aria-hidden />
        <div>
          <strong>{title}</strong>
          <span className="small muted">
            Time so far <time>{clock(seconds)}</time>
          </span>
        </div>
        {percent !== undefined && <b className="job__percent">{Math.round(most.current)}%</b>}
      </div>
      <Bar percent={percent === undefined ? undefined : most.current} label={title} />
      {steps && (
        <ol className="job__steps">
          {steps.map((s, i) => (
            <li
              key={s.key}
              className={i < now ? 'is-done' : i === now ? 'is-now' : ''}
              aria-current={i === now ? 'step' : undefined}
            >
              <span className="job__mark" aria-hidden>
                {i < now ? <Check size={13} strokeWidth={3} /> : i === now ? <i className="ring" /> : null}
              </span>
              <span>{s.label}</span>
              {i === now && count && <small>{count}</small>}
            </li>
          ))}
        </ol>
      )}
      <span className="sr-only" role="status">
        {title} {steps?.[now]?.label}
      </span>
      {note && <p className="job__note">{note}</p>}
    </div>
  );
}
