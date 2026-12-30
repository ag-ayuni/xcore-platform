/** Lines over periods: crosshair with one readout for all lines, keyboard, and a table view beside it on every page that uses it. */
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { num, ticks } from './periods';

export interface Series {
  id: string;
  name: string;
  /** 1–6: keeps its colour whatever else is shown; 0 is the grey line of the targets */
  slot: number;
  values: (number | null)[];
  dashed?: boolean;
  /** what the readout says instead of the plain number */
  text?: (i: number) => string;
}

const lastKnown = (values: (number | null)[]) => values.reduce<number>((at, v, i) => (v === null ? at : i), -1);

const PAD = { top: 14, bottom: 26 };

export function LineChart({
  labels,
  series,
  unit = '',
  reference,
  height = 280,
  label,
  signed = false,
}: {
  labels: string[];
  series: Series[];
  unit?: string;
  /** a line across the whole chart, e.g. the target at 100 % */
  reference?: { value: number; label: string };
  height?: number;
  label: string;
  signed?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = () => setWidth(Math.max(220, el.clientWidth));
    see();
    const o = new ResizeObserver(see);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const steps = ticks(reference ? [...all, reference.value] : all);
  const lo = steps[0];
  const hi = steps[steps.length - 1];
  const say = (v: number) => `${signed && v > 0 ? '+' : ''}${num(v)}${unit === '%' ? '%' : ''}`;
  const left = 14 + Math.max(...steps.map((s) => say(s).length)) * 7;
  // the last points carry the names of up to four lines, where there is room for them
  const named = series.filter((s) => s.values.some((v) => v !== null));
  const direct = named.length > 1 && named.length <= 4 && width > 520;
  const right = direct ? 84 : 18;
  const w = width - left - right;
  const h = height - PAD.top - PAD.bottom;
  const x = (i: number) => left + (labels.length === 1 ? w / 2 : (w * i) / (labels.length - 1));
  const y = (v: number) => PAD.top + h - (h * (v - lo)) / (hi - lo);
  const every = Math.max(1, Math.ceil((labels.length * 62) / Math.max(w, 1)));

  const ends = named
    .map((s) => {
      const i = lastKnown(s.values);
      return { s, i, y: y(s.values[i]!) };
    })
    .sort((a, b) => a.y - b.y);
  // names that would cover each other move apart
  const spots = ends.map((e) => e.y);
  for (let i = 1; i < spots.length; i += 1) spots[i] = Math.max(spots[i], spots[i - 1] + 14);
  const over = spots.length ? spots[spots.length - 1] - (PAD.top + h) : 0;
  if (over > 0) for (let i = 0; i < spots.length; i += 1) spots[i] -= over;

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = labels.length === 1 ? 0 : Math.round(((e.clientX - r.left - left) / w) * (labels.length - 1));
    setAt(Math.min(labels.length - 1, Math.max(0, i)));
  };
  const key = (e: KeyboardEvent) => {
    const now = at ?? -1;
    if (e.key === 'ArrowRight') setAt(Math.min(labels.length - 1, now + 1));
    else if (e.key === 'ArrowLeft') setAt(Math.max(0, now < 0 ? labels.length - 1 : now - 1));
    else if (e.key === 'Escape') setAt(null);
    else return;
    e.preventDefault();
  };
  const flip = at !== null && x(at) > width * 0.6;
  return (
    <div className="kc" ref={box}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        aria-describedby={at !== null ? id : undefined}
        tabIndex={0}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
      >
        {steps.map((s) => (
          <g key={s}>
            <line
              className={`kc-grid ${s === 0 && lo < 0 ? 'is-zero' : ''}`}
              x1={left}
              x2={left + w}
              y1={y(s)}
              y2={y(s)}
            />
            <text className="kc-axis" x={left - 8} y={y(s) + 4} textAnchor="end">
              {say(s)}
            </text>
          </g>
        ))}
        {labels.map(
          (l, i) =>
            i % every === 0 && (
              <text
                key={l}
                className="kc-axis"
                x={x(i)}
                y={height - 7}
                textAnchor={
                  labels.length > 1 && i === 0
                    ? 'start'
                    : labels.length > 1 && i === labels.length - 1 && !direct
                      ? 'end'
                      : 'middle'
                }
              >
                {l}
              </text>
            ),
        )}
        {reference && (
          <g>
            <line className="kc-ref" x1={left} x2={left + w} y1={y(reference.value)} y2={y(reference.value)} />
            <text className="kc-axis kc-axis--ref" x={left + 4} y={y(reference.value) - 5}>
              {reference.label}
            </text>
          </g>
        )}
        {at !== null && <line className="kc-cross" x1={x(at)} x2={x(at)} y1={PAD.top} y2={PAD.top + h} />}
        {series.map((s) => (
          <g key={s.id} className={`kc-s kc-s--${s.slot}`}>
            <path className={`kc-line ${s.dashed ? 'is-dashed' : ''}`} d={path(s.values, x, y)} />
            {!s.dashed &&
              s.values.map(
                (v, i) =>
                  v !== null &&
                  (at === i || labels.length <= 14) && (
                    <circle key={i} className="kc-dot" cx={x(i)} cy={y(v)} r={at === i ? 5.5 : 4} />
                  ),
              )}
          </g>
        ))}
        {direct &&
          ends.map((e, i) => (
            <text key={e.s.id} className="kc-end" x={x(e.i) + 10} y={spots[i] + 4}>
              {e.s.id}
            </text>
          ))}
      </svg>
      {at !== null && (
        <div
          id={id}
          className="kc-tip"
          role="status"
          style={flip ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}
        >
          <strong>{labels[at]}</strong>
          {series.map((s) => (
            <span key={s.id} className={`kc-s--${s.slot}`}>
              <i className={s.dashed ? 'is-dashed' : ''} />
              <b>{s.values[at] === null ? '–' : (s.text?.(at) ?? say(s.values[at]!))}</b>
              <em>{s.name}</em>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A line with a gap where nothing is recorded. */
function path(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let pen = false;
  return values
    .map((v, i) => {
      if (v === null) {
        pen = false;
        return '';
      }
      const step = `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
      return step;
    })
    .join('');
}
