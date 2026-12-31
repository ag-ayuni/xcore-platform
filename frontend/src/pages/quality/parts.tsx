/** Parts of the data quality pages: the percentage, the areas, the ranking chart and the table of functions and sub-functions. */
import { Fragment, useMemo, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, CircleAlert, CircleCheck, TriangleAlert, Trophy } from 'lucide-react';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Link } from 'react-router-dom';

import type { QualityGrade, QualityGroup, QualityShare } from '@/api/types';
import { Empty, Select } from '@/components/ui';

import { AREA_HINT, GRADES, pct, TONE, toneOf } from './grades';

const ICON = { ok: CircleCheck, warn: TriangleAlert, bad: CircleAlert } as const;
const width = (n: number) => ({ '--w': `${n}%` }) as CSSProperties;

/** The percentage as a ring, in the colour of its grade. */
export function QualityRing({ share, note }: { share: QualityShare; note: string }) {
  return (
    <div className={`dq-ring is-${TONE[share.grade]}`}>
      <svg viewBox="0 0 120 120" role="img" aria-label={`Data quality ${pct(share.percent)}`}>
        <circle cx={60} cy={60} r={51} pathLength={100} />
        <circle cx={60} cy={60} r={51} pathLength={100} strokeDasharray={`${share.percent} 100`} />
        <text x={60} y={57}>
          {pct(share.percent)}
        </text>
        <text x={60} y={77} className="dq-ring__small">
          data quality
        </text>
      </svg>
      <div>
        <GradeMark grade={share.grade} />
        <p className="small muted">{note}</p>
      </div>
    </div>
  );
}

export function GradeMark({ grade }: { grade: QualityGrade | '' }) {
  const tone = TONE[grade];
  if (tone === 'off') return null;
  const Icon = ICON[tone];
  return (
    <span className={`dq-grade is-${tone}`}>
      <Icon size={15} aria-hidden /> {grade}
    </span>
  );
}

/** How many processes are good, fair or need attention: one bar, the numbers as its legend. */
export function GradeSplit({ size, onPick }: { size: QualityShare['size']; onPick?: (grade: QualityGrade) => void }) {
  return (
    <div className="dq-split">
      <div className="dq-split__bar" aria-hidden>
        {GRADES.map((g) =>
          size[g.key] ? <i key={g.key} className={`is-${TONE[g.grade]}`} style={{ flexGrow: size[g.key] }} /> : null,
        )}
      </div>
      <ul>
        {GRADES.map((g) => {
          const text = (
            <>
              <i className={`is-${TONE[g.grade]}`} /> <strong>{size[g.key].toLocaleString()}</strong> {g.grade}{' '}
              <small>{g.range}</small>
            </>
          );
          return (
            <li key={g.key}>
              {onPick && size[g.key] ? (
                <button type="button" onClick={() => onPick(g.grade)} title="Show these processes">
                  {text}
                </button>
              ) : (
                <span>{text}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** How far each area is in order. */
export function AreaBars({ areas, title = 'By area' }: { areas: QualityShare['areas']; title?: string }) {
  return (
    <section className="card dq-areabars">
      <h3>{title}</h3>
      <ul>
        {areas.map((a) => (
          <li key={a.area} title={AREA_HINT[a.area]}>
            <span>{a.area}</span>
            <i className={`dq-bar is-${toneOf(a.percent)}`} style={width(a.percent)} />
            <strong>{pct(a.percent)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Row = QualityGroup & { of?: string };
const ORDERS = [
  { value: 'best', label: 'Best 10' },
  { value: 'lowest', label: 'Lowest 10' },
];

/** Ranked bars from 0 to 100 %, best first, with a line at the percentage of the whole. */
export function Ranking({ rows, total, whole, what }: { rows: Row[]; total: number; whole: string; what: string }) {
  const [order, setOrder] = useState('');
  const long = rows.length > 25;
  const pick = order || (long ? 'best' : '');
  const sorted = useMemo(() => [...rows].sort((a, b) => b.percent - a.percent || a.code.localeCompare(b.code)), [rows]);
  const best = sorted[0]?.percent;
  const cup = sorted.filter((r) => r.percent === best).length <= 3; // a cup for everybody says nothing
  const list = sorted.map((r) => ({ ...r, rank: 1 + sorted.findIndex((x) => x.percent === r.percent) }));
  const shown = pick === 'best' ? list.slice(0, 10) : pick === 'lowest' ? list.slice(-10).reverse() : list;
  if (!rows.length) return <Empty>There is nothing to compare here.</Empty>;
  return (
    <>
      {rows.length > 10 && (
        <div className="seg dq-show" role="group" aria-label="Show">
          {[...ORDERS, { value: 'all', label: `All ${rows.length}` }].map((o) => {
            const on = (pick || 'all') === o.value;
            return (
              <button
                key={o.value}
                type="button"
                className={`seg__btn ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => setOrder(o.value)}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
      <ol
        className="dq-rank"
        style={{ '--total': total / 100 } as CSSProperties}
        aria-label={`Data quality of the ${what}`}
      >
        {shown.map((r) => {
          const gap = Math.round((r.percent - total) * 10) / 10;
          return (
            <li key={r.code} className={r.percent === best ? 'is-best' : ''}>
              <Link to={`/data-quality/${r.code}`}>
                <span className="dq-rank__n">
                  {cup && r.percent === best ? <Trophy size={15} aria-label="Best" /> : r.rank}
                </span>
                <span className="dq-rank__name">
                  <strong>{r.name}</strong>
                  <small>
                    {r.shown}
                    {r.of ? ` · ${r.of}` : ''}
                  </small>
                </span>
                <span className="dq-rank__track">
                  <i className={`dq-bar is-${TONE[r.grade]}`} style={width(r.percent)} />
                </span>
                <strong className="dq-rank__value">{pct(r.percent)}</strong>
                <small className="dq-rank__gap" title={`Difference to ${whole}`}>
                  {gap > 0 ? '+' : gap < 0 ? '−' : '±'}
                  {Math.abs(gap).toFixed(1)}
                </small>
                <span className="dq-tip" role="tooltip">
                  <b>{pct(r.percent)}</b> {r.grade} · {r.size.processes}{' '}
                  {r.size.processes === 1 ? 'process' : 'processes'}
                  <br />
                  {r.size.good} good · {r.size.fair} fair · {r.size.attention} need attention
                  <br />
                  {r.size.high} high findings
                </span>
              </Link>
            </li>
          );
        })}
        <li className="dq-rank__axis" aria-hidden>
          <span>
            {[0, 25, 50, 75, 100].map((n) => (
              <i key={n} style={{ left: `${n}%` }}>
                {n}%
              </i>
            ))}
          </span>
        </li>
      </ol>
      <div className="dq-legend">
        {GRADES.map((g) => (
          <span key={g.key}>
            <i className={`is-${TONE[g.grade]}`} /> {g.grade} <small>{g.range}</small>
          </span>
        ))}
        <span>
          <i className="dq-legend__line" /> {whole} {pct(total)}
        </span>
      </div>
    </>
  );
}

/** The ranking with the choice between functions and all sub-functions. */
export function LibraryRanking({ groups, total }: { groups: QualityGroup[]; total: number }) {
  const [level, setLevel] = useState<1 | 2>(1);
  const [fn, setFn] = useState('');
  const subs = groups
    .filter((g) => !fn || g.code === fn)
    .flatMap((g) => (g.groups ?? []).map((s) => ({ ...s, of: g.name })));
  return (
    <section className="card dq-chart">
      <div className="card__head">
        <div>
          <h3>Which {level === 1 ? 'functions' : 'sub-functions'} have the best data?</h3>
          <p className="small muted">
            Percentage of the data that is in order, best first. Select a bar to see the details.
          </p>
        </div>
        <div className="dq-chart__tools">
          {level === 2 && (
            <Select
              label="Function"
              value={fn}
              onChange={setFn}
              options={[...groups]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((g) => ({ value: g.code, label: g.name }))}
            />
          )}
          <div className="seg" role="group" aria-label="Compare">
            {([1, 2] as const).map((l) => (
              <button
                key={l}
                type="button"
                className={`seg__btn ${level === l ? 'is-on' : ''}`}
                aria-pressed={level === l}
                onClick={() => setLevel(l)}
              >
                {l === 1 ? 'Functions' : 'Sub-functions'}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Ranking
        key={`${level}${fn}`}
        rows={level === 1 ? groups : subs}
        total={total}
        whole="Whole library"
        what={level === 1 ? 'functions' : 'sub-functions'}
      />
    </section>
  );
}

const at = (g: QualityShare, area: string) => g.areas.find((a) => a.area === area)?.percent ?? null;

function Cells({ g, areas }: { g: QualityGroup; areas: string[] }) {
  return (
    <>
      <td className="num">
        <span className={`dq-cell is-strong is-${TONE[g.grade]}`}>{pct(g.percent)}</span>
      </td>
      {areas.map((a) => {
        const v = at(g, a);
        return (
          <td key={a} className="num">
            {v === null ? (
              <span className="muted">–</span>
            ) : (
              <span className={`dq-cell is-${toneOf(v)}`}>{pct(v)}</span>
            )}
          </td>
        );
      })}
      <td className="num">{g.size.processes}</td>
      <td className="num">{g.size.attention || '–'}</td>
      <td className="num">{g.size.high || '–'}</td>
    </>
  );
}

/** Every function with its sub-functions and areas in numbers. The heads sort. */
export function GroupTable({ groups, label }: { groups: QualityGroup[]; label: string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const areas = Object.keys(AREA_HINT).filter((a) => groups.some((g) => at(g, a) !== null));
  const nested = groups.some((g) => g.groups?.length);
  // the lowest first when an area is chosen: that is where the work is
  const table = useTable<QualityGroup>(nested ? 'quality-functions' : 'quality-subs', groups, [
    { id: 'name', label: nested ? 'Function / sub-function' : 'Sub-function', sort: (g) => g.name },
    {
      id: 'percent',
      label: 'Data quality',
      className: 'num',
      title: AREA_HINT['Data quality'],
      sort: (g) => g.percent,
    },
    ...areas.map(
      (a): Column<QualityGroup> => ({
        id: a,
        label: a,
        className: 'num',
        first: 'asc',
        title: AREA_HINT[a],
        sort: (g) => at(g, a),
      }),
    ),
    { id: 'processes', label: 'Processes', className: 'num', sort: (g) => g.size.processes },
    {
      id: 'attention',
      label: 'Attention',
      className: 'num',
      title: 'Processes that need attention',
      sort: (g) => g.size.attention,
    },
    { id: 'high', label: 'High', className: 'num', title: 'Findings of high weight', sort: (g) => g.size.high },
  ]);
  const all = open.size === groups.length;
  const flip = (code: string) => {
    const next = new Set(open);
    if (!next.delete(code)) next.add(code);
    setOpen(next);
  };
  return (
    <section className="card card--flush dq-groups">
      <div className="card__head">
        <div>
          <h3>{label}</h3>
          <p className="small muted">
            {table.sort ? 'Sorted by the marked column' : 'Best first'}. Select the head of a column to sort by it.
          </p>
        </div>
        {nested && (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setOpen(all ? new Set() : new Set(groups.map((g) => g.code)))}
          >
            {all ? 'Close all' : 'Open all sub-functions'}
          </button>
        )}
      </div>
      <div className="kpi-scroll">
        <DataTable table={table} className="dq-table">
          <tbody>
            {table.rows.map((g) => (
              <Fragment key={g.code}>
                <tr>
                  <td>
                    <div className="dq-groups__name">
                      {g.groups && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-expanded={open.has(g.code)}
                          aria-label={`Sub-functions of ${g.name}`}
                          onClick={() => flip(g.code)}
                        >
                          {open.has(g.code) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                      )}
                      <Link to={`/data-quality/${g.code}`}>
                        <strong>{g.name}</strong> <small className="mono muted">{g.shown}</small>
                      </Link>
                    </div>
                  </td>
                  <Cells g={g} areas={areas} />
                </tr>
                {open.has(g.code) &&
                  table.order(g.groups ?? []).map((s) => (
                    <tr key={s.code} className="dq-groups__sub">
                      <td>
                        <Link to={`/data-quality/${s.code}`}>
                          {s.name} <small className="mono muted">{s.shown}</small>
                        </Link>
                      </td>
                      <Cells g={s} areas={areas} />
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </DataTable>
      </div>
    </section>
  );
}
