/** Small dependency-free SVG charts that follow the theme tokens. */
import type { ReactNode } from 'react';

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Donut chart with a centre label and a legend. */
export function Donut({
  data,
  size = 150,
  thickness = 20,
  center,
  sub,
}: {
  data: Slice[];
  size?: number;
  thickness?: number;
  center?: ReactNode;
  sub?: string;
}) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={data.map((d) => `${d.label} ${d.value}`).join(', ')}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={thickness} />
        {total > 0 &&
          data.map((d) => {
            const len = (d.value / total) * c;
            const el = (
              <circle
                key={d.label}
                className="donut__seg"
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={thickness}
                strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              >
                <title>{`${d.label}: ${d.value}`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
        <text x="50%" y="48%" textAnchor="middle" className="donut__value">
          {center ?? total}
        </text>
        {sub && (
          <text x="50%" y="62%" textAnchor="middle" className="donut__sub">
            {sub}
          </text>
        )}
      </svg>
      <ul className="legend legend--col">
        {data.map((d) => (
          <li key={d.label}>
            <i style={{ background: d.color }} />
            {d.label} <strong>{d.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Radial gauge 0–100 with a colour band. */
export function Gauge({ value, size = 180, label }: { value: number; size?: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const stroke = 16;
  const r = (size - stroke) / 2;
  const half = Math.PI * r;
  const color = v >= 80 ? 'var(--ok)' : v >= 50 ? 'var(--warn)' : 'var(--bad)';
  return (
    <svg
      width={size}
      height={size / 2 + 34}
      viewBox={`0 0 ${size} ${size / 2 + 34}`}
      className="gauge"
      role="img"
      aria-label={`${label ?? 'Score'} ${v}%`}
    >
      <path
        d={`M ${stroke / 2} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke / 2} ${size / 2}`}
        fill="none"
        stroke="var(--surface-2)"
        strokeWidth={stroke}
        strokeLinecap="round"
      />
      <path
        className="gauge__arc"
        d={`M ${stroke / 2} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke / 2} ${size / 2}`}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(v / 100) * half} ${half}`}
      />
      <text x="50%" y={size / 2 - 4} textAnchor="middle" className="gauge__value">
        {Math.round(v)}%
      </text>
      {label && (
        <text x="50%" y={size / 2 + 22} textAnchor="middle" className="gauge__label">
          {label}
        </text>
      )}
    </svg>
  );
}

/** Small circular progress ring (for cards). */
export function Ring({
  value,
  size = 54,
  color,
  text = `${Math.round(value)}%`,
}: {
  value: number;
  size?: number;
  color?: string;
  text?: string;
}) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const col = color ?? (v >= 80 ? 'var(--ok)' : v >= 50 ? 'var(--warn)' : 'var(--bad)');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="pct-ring" role="img" aria-label={text}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
      {v > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={col}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="pct-ring__arc"
        />
      )}
      <text x="50%" y="56%" textAnchor="middle" className="pct-ring__value">
        {text}
      </text>
    </svg>
  );
}

/** Horizontal bars with labels. */
export function HBars({ data, max }: { data: Slice[]; max?: number }) {
  const m = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="hbars">
      {data.map((d) => (
        <div key={d.label} className="hbars__row">
          <span className="hbars__label">{d.label}</span>
          <div className="hbars__track">
            <span style={{ width: `${(d.value / m) * 100}%`, background: d.color }} />
          </div>
          <span className="hbars__value">{d.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Grouped vertical columns, one group per category (e.g. coverage by domain). */
export function GroupedColumns({
  groups,
  series,
  height = 190,
}: {
  groups: { label: string; title?: string; values: number[]; total?: number }[];
  series: { label: string; color: string }[];
  height?: number;
}) {
  const max = Math.max(1, ...groups.flatMap((g) => [g.total ?? 0, ...g.values]));
  return (
    <div className="gcols">
      <div className="gcols__plot" style={{ height }}>
        {groups.map((g) => (
          <div key={g.label} className="gcols__group" title={g.title ?? g.label}>
            <div className="gcols__bars">
              {g.values.map((v, i) => (
                <span
                  key={series[i].label}
                  className="gcols__bar"
                  style={{ height: `${(v / max) * 100}%`, background: series[i].color }}
                  title={`${series[i].label}: ${v}${g.total !== undefined ? ` of ${g.total}` : ''}`}
                >
                  {v > 0 && <em>{v}</em>}
                </span>
              ))}
            </div>
            <span className="gcols__label">{g.label}</span>
          </div>
        ))}
      </div>
      <ul className="legend">
        {series.map((s) => (
          <li key={s.label}>
            <i style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Daily trend: one line (with a soft area under the first series) per series, x = days. */
export function TrendChart({
  points,
  series,
  height = 220,
}: {
  points: { label: string; values: number[] }[];
  series: { label: string; color: string }[];
  height?: number;
}) {
  const w = 1200;
  const pad = { l: 34, r: 14, t: 10, b: 24 };
  const max = Math.max(1, ...points.flatMap((p) => p.values));
  const nice = max <= 5 ? 5 : Math.ceil(max / 5) * 5;
  const x = (i: number) => pad.l + (points.length < 2 ? 0 : (i * (w - pad.l - pad.r)) / (points.length - 1));
  const y = (v: number) => pad.t + (1 - v / nice) * (height - pad.t - pad.b);
  const ticks = [0, nice / 2, nice];
  const every = Math.max(1, Math.ceil(points.length / 8));
  return (
    <div className="trend">
      <svg viewBox={`0 0 ${w} ${height}`} role="img" aria-label={series.map((s) => s.label).join(', ')}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="trend__grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="trend__tick">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % every === 0 ? (
            <text key={p.label} x={x(i)} y={height - 6} textAnchor="middle" className="trend__tick">
              {p.label}
            </text>
          ) : null,
        )}
        {series.map((s, si) => {
          const line = points
            .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.values[si] ?? 0).toFixed(1)}`)
            .join(' ');
          return (
            <g key={s.label}>
              {si === 0 && points.length > 1 && (
                <path d={`${line} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={s.color} opacity={0.12} />
              )}
              <path d={line} fill="none" stroke={s.color} strokeWidth={2.2} strokeLinejoin="round" />
              {points.map((p, i) => (
                <circle key={i} cx={x(i)} cy={y(p.values[si] ?? 0)} r={2.4} fill={s.color}>
                  <title>{`${p.label} · ${s.label}: ${p.values[si] ?? 0}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="trend__legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}
