import { ArrowRight, FilePen, Inbox, Library, ListTree, Send, ShieldCheck, Sparkles, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useOverview, useSettings } from '@/api/hooks';
import type { Overview } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Donut, HBars, Ring } from '@/components/charts';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Loading } from '@/components/Loading';
import { usePaged } from '@/components/Pager';
import { ErrorBox } from '@/components/ui';
import { shown } from '@/lib/codes';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const PALETTE = [
  'var(--l0)',
  'var(--l1)',
  'var(--l2)',
  'var(--gold)',
  'var(--l4)',
  'var(--ok)',
  'var(--warn)',
  'var(--bad)',
];

type Reached = Overview['functions'][number];
const COVERAGE: Column<Reached>[] = [
  { id: 'function', label: 'Function', sort: (f) => f.name },
  { id: 'processes', label: 'Processes', className: 'num', sort: (f) => f.processes },
  { id: 'complete', label: 'Profile complete', first: 'desc', sort: (f) => f.complete },
  { id: 'detailed', label: 'Detailing started', first: 'desc', sort: (f) => f.detailed },
  { id: 'as_is', label: 'Approved As-Is', first: 'desc', sort: (f) => f.as_is },
  { id: 'to_be', label: 'Approved To-Be', first: 'desc', sort: (f) => f.to_be },
];

/** What each function has reached, ten functions to a page. */
function Coverage({ functions }: { functions: Overview['functions'] }) {
  const table = useTable('coverage', functions, COVERAGE);
  const { pageRows, pager } = usePaged(table.rows, 10, table.key);
  return (
    <section className="card card--flush coverage-card">
      <div className="card__head">
        <h3>Coverage by function</h3>
        <Link to="/index" className="small">
          Process Index <ArrowRight size={12} />
        </Link>
      </div>
      <div className="table-wrap">
        <DataTable table={table} className="coverage-table">
          <tbody>
            {pageRows.map((f) => (
              <tr key={f.code}>
                <td>
                  <strong className="mono">{shown(f.code)}</strong> <span className="muted">· {f.name}</span>
                </td>
                <td className="num">{f.processes.toLocaleString()}</td>
                {[
                  [f.complete, 'var(--l1)'],
                  [f.detailed, 'var(--l2)'],
                  [f.as_is, 'var(--l0)'],
                  [f.to_be, 'var(--gold)'],
                ].map(([n, color], i) => (
                  <td key={i}>
                    <div className="cov-meter" title={`${n} of ${f.processes}`}>
                      <span className="cov-meter__bar">
                        <span style={{ width: `${pct(Number(n), f.processes)}%`, background: String(color) }} />
                      </span>
                      <span className="cov-meter__n">{n}</span>
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>
      {pager}
    </section>
  );
}

export default function OverviewPage() {
  const { data, isLoading, isFetching, error, refetch } = useOverview();
  const org = useSettings().data?.settings.organization;
  const { user } = useAuth();
  if (isLoading) return <Loading shape="home" label="Loading the overview…" />;
  if (error || !data) return <ErrorBox error={error} onRetry={refetch} retrying={isFetching} />;

  const procs = data.nodes['3'] ?? 0;
  const step = (name: string) => data.journey.find((j) => j.name === name)?.count ?? 0;
  const complete = step('Profile complete');
  const detailing = step('Detailing (L4 / L5)');
  const toBe = step('Approved To-Be');
  const toSlices = (rec: Record<string, number>, colors?: Record<string, string>) =>
    Object.entries(rec)
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({ label, value, color: colors?.[label] ?? PALETTE[i % PALETTE.length] }));
  const JOURNEY_COLOR = ['var(--l0)', 'var(--l1)', 'var(--l2)', 'var(--warn)', 'var(--ok)'];
  const JOURNEY_HINT = [
    'L3 processes in your scope',
    'Every required field of the profile filled',
    'Activities (L4) & tasks (L5) started',
    'Waiting for approval',
    'Target model approved',
  ];

  return (
    <div className="home">
      <section className="hero hero--compact">
        <div className="hero__glow" aria-hidden />
        <div className="hero__text">
          <div className="hero__eyebrow">
            <Sparkles size={14} /> {org?.name || 'Al-Ayuni'} · {org?.platform_name || 'Business Process Hub'}
          </div>
          <h1>
            {greeting()}, {user?.display_name || user?.username}
          </h1>
          <p>
            Every function, sub-function and process of the Al-Ayuni Business Process Index — profiled, detailed into
            activities and tasks, modelled and approved in one place.
          </p>
          <div className="hero__actions">
            <Link className="btn btn--hero" to="/index">
              <ListTree size={16} /> Process Index
            </Link>
            <Link className="btn btn--glass" to="/library">
              <Library size={16} /> Process Repository
            </Link>
          </div>
        </div>
        <div className="hero__kpis">
          {/* light colours in every theme: the banner is always dark */}
          {(
            [
              ['Profiles complete', complete, '#22d3ee'],
              ['Detailing started', detailing, '#a78bfa'],
              ['Approved To-Be', toBe, '#e0b45a'],
            ] as const
          ).map(([label, n, color]) => (
            <div key={label} className="hero__kpi">
              <Ring
                value={procs ? (100 * n) / procs : 0}
                size={76}
                color={color}
                text={n > 0 && n / procs < 0.005 ? '<1%' : `${pct(n, procs)}%`}
              />
              <span>{label}</span>
              <small>
                {n.toLocaleString()} of {procs.toLocaleString()}
              </small>
            </div>
          ))}
        </div>
      </section>

      <section className="work-strip">
        <Link to="/approvals" className={`work-tile ${data.approvals.for_me ? 'work-tile--hot' : ''}`}>
          <Inbox size={20} />
          <div>
            <strong>{data.approvals.for_me}</strong>
            <span>Waiting for my decision</span>
          </div>
        </Link>
        <Link to="/approvals" className="work-tile">
          <Send size={20} />
          <div>
            <strong>{data.approvals.mine}</strong>
            <span>My submissions in review</span>
          </div>
        </Link>
        <Link to="/index" className="work-tile">
          <FilePen size={20} />
          <div>
            <strong>{data.my_drafts}</strong>
            <span>Open drafts in my scope</span>
          </div>
        </Link>
        <Link to="/approvals" className="work-tile">
          <ShieldCheck size={20} />
          <div>
            <strong>{data.approvals.pending}</strong>
            <span>Pending approvals</span>
          </div>
        </Link>
      </section>

      <section className="strip">
        {[
          { n: data.nodes['1'] ?? 0, l: 'Functions', lvl: 1 },
          { n: data.nodes['2'] ?? 0, l: 'Sub-functions', lvl: 2 },
          { n: procs, l: 'Processes', lvl: 3 },
          { n: data.activities, l: 'Activities', lvl: 4 },
          { n: data.tasks, l: 'Tasks', lvl: 5 },
        ].map((s, i) => (
          <div key={s.l} className="strip__item">
            <span className={`lvl lvl--${Math.min(s.lvl, 4)}`}>L{s.lvl}</span>
            <div>
              <strong>{s.n.toLocaleString()}</strong>
              <span>{s.l}</span>
            </div>
            {i < 4 && <ArrowRight size={16} className="strip__arrow" />}
          </div>
        ))}
      </section>

      <section className="card journey-card">
        <div className="card__head">
          <h3>Process journey</h3>
          <span className="small muted">From the index to an approved target model</span>
        </div>
        <ol className="journey">
          {data.journey.map((j, i) => (
            <li key={j.name} className="journey__step">
              <span className="journey__num" style={{ background: JOURNEY_COLOR[i] }}>
                {i + 1}
              </span>
              <div className="journey__body">
                <div className="journey__top">
                  <strong>{j.name}</strong>
                  <span className="journey__count">
                    {j.count.toLocaleString()}
                    <small> · {pct(j.count, procs)}%</small>
                  </span>
                </div>
                <div className="journey__bar">
                  <span style={{ width: `${pct(j.count, procs)}%`, background: JOURNEY_COLOR[i] }} />
                </div>
                <span className="small muted">{JOURNEY_HINT[i]}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <Coverage functions={data.functions} />

      <div className="dash-grid dash-grid--4">
        <section className="card dash-card">
          <div className="card__head">
            <h3>Profile completeness</h3>
          </div>
          <HBars
            data={Object.entries(data.profile_buckets).map(([label, value], i) => ({
              label,
              value,
              color: ['var(--bad)', 'var(--warn)', 'var(--l1)', 'var(--ok)'][i],
            }))}
          />
        </section>

        <section className="card dash-card">
          <div className="card__head">
            <h3>Activity automation (L4)</h3>
          </div>
          <Donut
            data={toSlices(data.automation, {
              Automated: 'var(--ok)',
              Assisted: 'var(--l1)',
              Workflow: 'var(--l2)',
              Manual: 'var(--warn)',
            })}
            sub="activities"
          />
        </section>

        <section className="card dash-card">
          <div className="card__head">
            <h3>Process automation level</h3>
          </div>
          <Donut
            data={toSlices(data.automation_levels, {
              'Fully Automated': 'var(--ok)',
              'Partially Automated': 'var(--l1)',
              Manual: 'var(--warn)',
              'Not set': 'var(--off)',
            })}
            sub="processes"
          />
        </section>

        <section className="card dash-card">
          <div className="card__head">
            <h3>Approvals</h3>
            <Link to="/approvals" className="small">
              Open <ArrowRight size={12} />
            </Link>
          </div>
          <Donut
            data={toSlices(data.approvals_by_status, {
              pending: 'var(--warn)',
              approved: 'var(--ok)',
              rejected: 'var(--bad)',
              withdrawn: 'var(--off)',
            })}
            sub="requests"
          />
        </section>
      </div>

      {procs === 0 && (
        <section className="card empty-start">
          <Workflow size={28} />
          <div>
            <h3>Start building the index</h3>
            <p className="small muted">
              Open the Process Repository, choose your sub-function and add the first process — or download the process
              register from the Process Index and fill it with your team.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
