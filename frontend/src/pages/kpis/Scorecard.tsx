/** The KPIs in rows, the periods of a year in columns. */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useKpiBoard } from '@/api/hooks';
import type { Kpi, KpiCell, PeriodLength } from '@/api/types';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Loading } from '@/components/Loading';
import { usePaged } from '@/components/Pager';
import { Badge, Empty, ErrorBox, SearchBox, Select, Stat } from '@/components/ui';
import { shown } from '@/lib/codes';

import { amount, boardRange, latest, LENGTHS, newestYear, num, STATUS, yearList } from './periods';
import { StatusMark } from './StatusMark';

/** Months are shown on the page of a KPI. */
const VIEWS = LENGTHS.filter((l) => l.id !== 'month');

const unique = (rows: ({ code: string; name: string } | null)[]) =>
  [...new Map(rows.flatMap((r) => (r ? [[r.code, r] as const] : []))).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

const tip = (k: Kpi, c: KpiCell) =>
  [
    `Actual ${amount(c.actual, k.unit)}`,
    c.target !== null && `Target ${amount(c.target, k.unit)}`,
    c.status && STATUS[c.status],
    c.have < c.of && `${c.have} of ${c.of} figures recorded`,
  ]
    .filter(Boolean)
    .join('\n');

export function Scorecard({ kpis, years }: { kpis: Kpi[]; years: number[] }) {
  const navigate = useNavigate();
  const [by, setBy] = useState<PeriodLength>('quarter');
  const [year, setYear] = useState(() => newestYear(years));
  const [fn, setFn] = useState('');
  const [sub, setSub] = useState('');
  const [text, setText] = useState('');
  const board = useKpiBoard({ by, ...boardRange(by, year) });
  const periods = board.data?.periods ?? [];
  const cellsOf = useMemo(() => new Map(board.data?.rows.map((r) => [r.code, r.cells])), [board.data]);

  const rows = useMemo(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return kpis
      .filter((k) => (!fn || k.function?.code === fn) && (!sub || k.sub_function?.code === sub))
      .filter((k) => {
        const hay = [k.code, k.name, k.owner, k.function?.name, k.sub_function?.name, k.process?.code, k.process?.name]
          .join(' ')
          .toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .map((k) => {
        const cells = cellsOf.get(k.code) ?? [];
        return { k, cells, status: latest(cells)?.status ?? '' };
      })
      .sort(
        (a, b) =>
          Number(!a.k.is_active) - Number(!b.k.is_active) ||
          (a.k.function?.name ?? '').localeCompare(b.k.function?.name ?? '') || // the whole company first
          a.k.code.localeCompare(b.k.code, undefined, { numeric: true }),
      );
  }, [kpis, cellsOf, fn, sub, text]);
  const table = useTable<(typeof rows)[number]>(`kpis-${by}`, rows, [
    { id: 'kpi', label: 'KPI', className: 'kpi-table__name', sort: (r) => r.k.name },
    {
      id: 'place',
      label: 'Applies to',
      // the whole company, then the functions with what is in them
      sort: ({ k }) => (k.function ? `1 ${k.function.name} ${(k.process ?? k.sub_function)?.name ?? ''}` : '0'),
    },
    { id: 'target', label: 'Target', className: 'num', sort: (r) => r.k.target },
    ...periods.map(
      (p, i): Column<(typeof rows)[number]> => ({
        id: `p${i}`,
        label: p.label,
        className: `num ${p.key === board.data?.today ? 'is-now' : ''}`,
        sort: (r) => r.cells[i]?.actual,
      }),
    ),
    { id: 'status', label: 'Status', sort: (r) => ({ off: 0, near: 1, good: 2 })[r.status as 'off'] },
  ]);
  const { pageRows, pager } = usePaged(table.rows, 50, `${by}|${year}|${fn}|${sub}|${text}|${table.key}`);
  const count = (status: string) => rows.filter((r) => r.status === status).length;

  return (
    <>
      <div className="stats kpi-stats">
        <Stat label="KPIs" value={rows.length} />
        <Stat label="On target" value={count('good')} tone="ok" />
        <Stat label="Near target" value={count('near')} tone="warn" />
        <Stat label="Off target" value={count('off')} tone="bad" />
      </div>
      <div className="toolbar kpi-bar">
        <SearchBox value={text} onChange={setText} placeholder="Find a KPI…" />
        <Select
          label="Function"
          value={fn}
          onChange={(v) => {
            setFn(v);
            setSub('');
          }}
          options={unique(kpis.map((k) => k.function)).map((f) => ({
            value: f.code,
            label: `${shown(f.code)} · ${f.name}`,
          }))}
        />
        <Select
          label="Sub-function"
          value={sub}
          onChange={setSub}
          options={unique(kpis.filter((k) => !fn || k.function?.code === fn).map((k) => k.sub_function)).map((f) => ({
            value: f.code,
            label: `${f.code} · ${f.name}`,
          }))}
        />
        <Select
          label="Year"
          allLabel={null}
          value={String(year)}
          onChange={(v) => setYear(Number(v))}
          options={yearList(years).map((y) => ({ value: String(y), label: String(y) }))}
        />
        <div className="seg" role="group" aria-label="Period">
          {VIEWS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`seg__btn ${by === l.id ? 'is-on' : ''}`}
              aria-pressed={by === l.id}
              onClick={() => setBy(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox error={board.error} onRetry={board.refetch} retrying={board.isFetching} />
      {board.isLoading ? (
        <Loading shape="table" label="Adding up the figures…" />
      ) : !rows.length ? (
        <Empty>No KPI matches. Clear a filter.</Empty>
      ) : (
        <div className={`card card--flush ${board.isPlaceholderData ? 'is-refreshing' : ''}`}>
          <div className="kpi-scroll">
            <DataTable table={table} className="table--hover kpi-table">
              <tbody>
                {pageRows.map(({ k, cells, status }) => (
                  <tr
                    key={k.code}
                    tabIndex={0}
                    onClick={() => navigate(`/kpis/${k.code}`)}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/kpis/${k.code}`)}
                  >
                    <td className="kpi-table__name">
                      <strong>{k.name}</strong>
                      <small>
                        <span className="mono">{k.code}</span>
                        {k.is_sample && <Badge tone="warn">sample</Badge>}
                        {!k.is_active && <Badge tone="off">not in use</Badge>}
                      </small>
                    </td>
                    <td className="kpi-table__place">
                      {k.function ? k.function.name : 'Whole company'}
                      {(k.process ?? k.sub_function) && <small>{k.process?.name ?? k.sub_function?.name}</small>}
                    </td>
                    <td className="num nowrap">
                      {k.target === null ? '–' : `${k.direction === 'lower' ? '≤' : '≥'} ${amount(k.target, k.unit)}`}
                    </td>
                    {periods.map((p, i) => {
                      const c = cells[i];
                      return (
                        <td key={p.key} className="num">
                          {!c || c.actual === null ? (
                            <span className="muted">–</span>
                          ) : (
                            <span className="kpi-cell" title={tip(k, c)}>
                              <StatusMark status={c.status} />
                              <b className={c.sample ? 'is-sample' : ''}>{num(c.actual)}</b>
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="nowrap">
                      {status ? (
                        <StatusMark status={status} text />
                      ) : (
                        <span className="muted small">No figure yet</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          {pager}
        </div>
      )}
    </>
  );
}
