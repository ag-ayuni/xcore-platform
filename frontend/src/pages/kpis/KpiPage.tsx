/** One KPI: its run over the periods, its figures, and what it means. */
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { api } from '@/api/client';
import { useAction, useKpi, useKpiBoard, useKpiFigures } from '@/api/hooks';
import type { Kpi, KpiFigure, PeriodLength } from '@/api/types';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable } from '@/lib/useTable';
import { Badge, Empty, ErrorBox, KV, PageHeader, Select, Stat } from '@/components/ui';
import { shown } from '@/lib/codes';
import { confirmAction, notify } from '@/lib/feedback';

import { KpiForm } from './KpiForm';
import { LineChart } from './LineChart';
import {
  amount,
  currentPeriod,
  latest,
  LENGTHS,
  lengthOf,
  levelName,
  movePeriod,
  num,
  periodLabel,
  periodsOf,
  readNumber,
  ROLLUPS,
} from './periods';
import { actualAndTarget } from './series';
import { StatusMark } from './StatusMark';

export default function KpiPage() {
  const { code } = useParams();
  const q = useKpi(code);
  if (q.isLoading) return <Loading shape="page" label="Loading the KPI…" />;
  if (!q.data)
    return (
      <>
        <ErrorBox error={q.error} />
        <Link className="btn btn--ghost" to="/kpis">
          <ArrowLeft size={15} /> All KPIs
        </Link>
      </>
    );
  return <One key={q.data.id} kpi={q.data} />;
}

/** The period lengths a KPI can be shown in: its own and every longer one. */
const lengthsFor = (kpi: Kpi) => LENGTHS.slice(LENGTHS.findIndex((l) => l.id === kpi.interval));
const SHOW: Record<PeriodLength, number> = { month: 24, quarter: 12, half: 8, year: 6 };

function One({ kpi }: { kpi: Kpi }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [edit, setEdit] = useState(false);
  const [picked, setPicked] = useState<PeriodLength>(kpi.interval);
  const lengths = lengthsFor(kpi);
  const by = lengths.some((l) => l.id === picked) ? picked : kpi.interval;
  const to = currentPeriod(by);
  const board = useKpiBoard({ by, from: movePeriod(by, to, 1 - SHOW[by]), to, codes: kpi.code });
  const allCells = board.data?.rows[0]?.cells ?? [];
  // start where the figures start
  const first = Math.max(
    0,
    allCells.findIndex((c) => c?.actual != null),
  );
  const cells = allCells.slice(first);
  const periods = (board.data?.periods ?? []).slice(first);
  const now = latest(cells);

  const del = useAction(
    async () => {
      await api.del(`/kpis/${kpi.code}/`);
      cache.removeQueries({ queryKey: ['kpis', kpi.code] }); // it is gone: nothing to ask for again
      navigate('/kpis', { replace: true });
    },
    [['kpis'], ['measures'], ['node'], ['index']],
    {
      done: { title: 'KPI deleted', text: `“${kpi.name}” · ${kpi.code}` },
      failed: 'The KPI was not deleted',
    },
  );
  const askDelete = async () => {
    const yes = await confirmAction({
      tone: 'danger',
      title: 'Delete this KPI?',
      text: `“${kpi.name}” and its ${kpi.figures} recorded figures are deleted${kpi.process && !kpi.off_profile ? `, also on the profile of ${kpi.process.code}` : ''}. This cannot be undone.`,
      confirm: 'Delete KPI',
    });
    if (yes) del.mutate(undefined);
  };
  return (
    <>
      <PageHeader
        eyebrow={`${levelName(kpi.level)} KPI · ${kpi.code}`}
        title={kpi.name}
        help="kpis"
        subtitle={
          <>
            <Place kpi={kpi} /> {kpi.is_sample && <Badge tone="warn">sample</Badge>}{' '}
            {!kpi.is_active && <Badge tone="off">not in use</Badge>}{' '}
            {kpi.off_profile && <Badge tone="warn">no longer on the process profile</Badge>}
          </>
        }
        actions={
          <>
            <Link className="btn btn--ghost" to="/kpis">
              <ArrowLeft size={15} /> All KPIs
            </Link>
            {kpi.can_edit && (
              <>
                <button className="btn" onClick={() => setEdit(true)}>
                  <Pencil size={15} /> Edit
                </button>
                <button
                  className="btn btn--ghost"
                  disabled={del.isPending}
                  aria-busy={del.isPending}
                  onClick={() => void askDelete()}
                >
                  <Trash2 size={15} /> Delete
                </button>
              </>
            )}
          </>
        }
      />
      <div className="stats">
        <Stat
          label="Latest actual"
          value={amount(now?.actual, kpi.unit)}
          hint={now ? `${periodLabel(now.period)}${now.sample ? ' · sample figure' : ''}` : 'No figure yet'}
        />
        <Stat
          label="Target"
          value={now?.target != null ? amount(now.target, kpi.unit) : kpi.target_text || '–'}
          hint={`${kpi.direction === 'lower' ? 'Lower' : 'Higher'} is better`}
        />
        <Stat
          label="Of target"
          value={now?.attainment == null ? '–' : `${num(now.attainment, 1)}%`}
          hint={<StatusMark status={now?.status ?? ''} text />}
          tone={
            now?.status === 'good' ? 'ok' : now?.status === 'near' ? 'warn' : now?.status === 'off' ? 'bad' : undefined
          }
        />
      </div>

      <div className="kpi-page">
        <div>
          <section className="card">
            <div className="card__head">
              <h3>Actual and target</h3>
              <div className="seg" role="group" aria-label="Period">
                {lengths.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className={`seg__btn ${by === l.id ? 'is-on' : ''}`}
                    aria-pressed={by === l.id}
                    onClick={() => setPicked(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
            <ErrorBox error={board.error} />
            {now ? (
              <>
                <ul className="kc-legend">
                  <li className="kc-s--1">
                    <i /> Actual
                  </li>
                  {cells.some((c) => c?.target != null) && (
                    <li className="kc-s--0">
                      <i className="is-dashed" /> Target
                    </li>
                  )}
                </ul>
                <LineChart
                  label={`Actual and target of ${kpi.name} per ${lengthOf(by).one}`}
                  labels={periods.map((p) => p.label)}
                  unit={kpi.unit}
                  series={actualAndTarget(kpi, cells)}
                />
                {now.have < now.of && (
                  <p className="small muted">
                    {periodLabel(now.period)} is not complete: {now.have} of {now.of} {lengthOf(kpi.interval).one}s are
                    recorded. The target counts the same {lengthOf(kpi.interval).one}s.
                  </p>
                )}
              </>
            ) : (
              board.data && <Empty>The chart appears with the first recorded figure.</Empty>
            )}
          </section>
          <Figures kpi={kpi} />
        </div>
        <section className="card">
          <h3>About this KPI</h3>
          <KV
            rows={[
              ['Definition', kpi.description],
              ['How it is calculated', kpi.formula],
              ['Owner', kpi.owner],
              ['Target', kpi.target_text && `${kpi.target_text} per ${lengthOf(kpi.interval).one}`],
              ['Better when', kpi.direction === 'lower' ? 'Lower' : 'Higher'],
              ['Recorded', lengthOf(kpi.interval).label],
              ['Longer periods', ROLLUPS.find((r) => r.id === kpi.rollup)?.label],
            ]}
          />
        </section>
      </div>
      {edit && (
        <KpiForm
          kpi={kpi}
          onClose={() => setEdit(false)}
          onSaved={(k) => k.code !== kpi.code && navigate(`/kpis/${k.code}`, { replace: true })}
        />
      )}
    </>
  );
}

function Place({ kpi }: { kpi: Kpi }) {
  const steps = [kpi.function, kpi.sub_function, kpi.process].filter((s) => s !== null);
  if (!steps.length) return <>Whole company</>;
  return (
    <>
      {steps.map((s, i) => (
        <span key={s.code}>
          {i > 0 && ' › '}
          <Link to={`/library/${s.code}`} title={shown(s.code)}>
            {s.name}
          </Link>
        </span>
      ))}
    </>
  );
}

type Draft = Record<string, { actual?: string; target?: string }>;

/** Target and actual of every period of a year, entered in one go. */
function Figures({ kpi }: { kpi: Kpi }) {
  const q = useKpiFigures(kpi.code);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [draft, setDraft] = useState<Draft>({});
  const have = useMemo(() => new Map((q.data ?? []).map((f) => [f.period, f])), [q.data]);
  const firstYear = Math.min(thisYear - 4, ...(q.data ?? []).map((f) => Number(f.period.slice(0, 4))));
  const lastYear = Math.max(thisYear + 1, ...(q.data ?? []).map((f) => Number(f.period.slice(0, 4))));
  const periods =
    kpi.interval === 'year' ? periodsOf('year', firstYear, lastYear).reverse() : periodsOf(kpi.interval, year, year);
  // by what is saved: a row must not jump away while somebody types in it
  const table = useTable('kpi-figures', periods, [
    { id: 'period', label: 'Period', first: 'desc', sort: (p) => p },
    { id: 'target', label: 'Target', className: 'num', sort: (p) => have.get(p)?.target },
    { id: 'actual', label: 'Actual', className: 'num', sort: (p) => have.get(p)?.actual },
  ]);
  const was = (f: KpiFigure | undefined, k: 'actual' | 'target') =>
    f?.[k] === null || f?.[k] === undefined ? '' : String(f[k]);
  const text = (p: string, k: 'actual' | 'target') => draft[p]?.[k] ?? was(have.get(p), k);
  const set = (p: string, k: 'actual' | 'target', v: string) =>
    setDraft((d) => {
      const row = { ...d[p], [k]: v };
      if (v === was(have.get(p), k)) delete row[k];
      const next = { ...d, [p]: row };
      if (!Object.keys(row).length) delete next[p];
      return next;
    });
  const changed = Object.keys(draft);
  const wrong = (p: string, k: 'actual' | 'target') => readNumber(text(p, k)) === undefined;
  const save = useAction((rows: object[]) => api.put(`/kpis/${kpi.code}/figures/`, rows), [['kpis']], {
    done: {
      title: 'Figures saved',
      text: `${kpi.name}: ${changed.length} ${changed.length === 1 ? 'period' : 'periods'} updated.`,
    },
    failed: 'The figures were not saved',
  });
  const submit = () => {
    if (changed.some((p) => wrong(p, 'actual') || wrong(p, 'target'))) {
      notify.warn({
        key: 'form',
        title: 'Not saved yet',
        text: 'Write numbers only, without the unit. The fields are marked in red.',
      });
      return;
    }
    const rows = changed.map((period) => {
      const d = draft[period];
      return {
        period,
        ...(d.actual !== undefined && { actual: readNumber(d.actual) }),
        ...(d.target !== undefined && { target: readNumber(d.target) }),
      };
    });
    save.mutate(rows, { onSuccess: () => setDraft({}) });
  };
  return (
    <section className="card card--flush">
      <div className="card__head kpi-title">
        <h3>
          Recorded figures{' '}
          <small className="muted">
            {lengthOf(kpi.interval).label.toLowerCase()}
            {kpi.unit && `, in ${kpi.unit}`}
          </small>
        </h3>
        {kpi.interval !== 'year' && (
          <Select
            label="Year"
            allLabel={null}
            value={String(year)}
            onChange={(v) => setYear(Number(v))}
            options={Array.from({ length: lastYear - firstYear + 1 }, (_, i) => String(lastYear - i)).map((y) => ({
              value: y,
              label: y,
            }))}
          />
        )}
      </div>
      <ErrorBox error={q.error} />
      {q.isLoading ? (
        <Loading shape="table" rows={6} label="Loading the figures…" />
      ) : (
        <div className="kpi-scroll">
          <DataTable table={table} className="kpi-figures">
            <tbody>
              {table.rows.map((p) => {
                const f = have.get(p);
                return (
                  <tr key={p} className={draft[p] ? 'is-changed' : ''}>
                    <td className="nowrap">
                      <strong>{periodLabel(p)}</strong> {f?.is_sample && <Badge tone="warn">sample</Badge>}
                      {f?.note && <div className="small muted">{f.note}</div>}
                    </td>
                    {(['target', 'actual'] as const).map((k) => (
                      <td key={k} className="num">
                        {kpi.can_edit ? (
                          <input
                            inputMode="decimal"
                            aria-label={`${k === 'target' ? 'Target' : 'Actual'} ${periodLabel(p)}`}
                            aria-invalid={wrong(p, k) || undefined}
                            value={text(p, k)}
                            placeholder={k === 'target' && kpi.target !== null ? String(kpi.target) : ''}
                            onChange={(e) => set(p, k, e.target.value)}
                          />
                        ) : (
                          num(f?.[k])
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </div>
      )}
      {kpi.can_edit && (
        <div className="kpi-save">
          <span className="small muted">
            {changed.length
              ? `${changed.length} ${changed.length === 1 ? 'period is' : 'periods are'} changed and not saved.`
              : 'An empty target means the target of the KPI. Clear a row to delete its figure.'}
          </span>
          <button className="btn btn--ghost btn--sm" disabled={!changed.length} onClick={() => setDraft({})}>
            Undo
          </button>
          <button
            className="btn btn--primary btn--sm"
            disabled={!changed.length || save.isPending}
            aria-busy={save.isPending}
            onClick={submit}
          >
            Save figures
          </button>
        </div>
      )}
    </section>
  );
}
