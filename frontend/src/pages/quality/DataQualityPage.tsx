/** Data quality check of a function, a sub-function or a process: result, checks, processes, findings, activities, Excel report. */
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  FileSpreadsheet,
  Info,
  ListChecks,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { useDataQuality, useTree } from '@/api/hooks';
import type { DataQuality, QualityFinding, Severity } from '@/api/types';
import { usePaged } from '@/components/Pager';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHeader, SearchBox, Select, Stat, Tabs } from '@/components/ui';
import { shown } from '@/lib/codes';
import { downloadFile } from '@/lib/files';

const TONE = { Good: 'ok', Fair: 'warn', 'Needs attention': 'bad', '': 'off' } as const;
const SEVERITY: Record<Severity, { label: string; tone: string; icon: typeof Info }> = {
  high: { label: 'High', tone: 'bad', icon: CircleAlert },
  medium: { label: 'Medium', tone: 'warn', icon: TriangleAlert },
  low: { label: 'Low', tone: 'muted', icon: Info },
};
const STATUS = {
  related: { label: 'Related', tone: 'ok' },
  general: { label: 'General wording', tone: 'muted' },
  check: { label: 'To check', tone: 'bad' },
} as const;
const LEVEL = { 1: 'Function', 2: 'Sub-function', 3: 'Process' } as const;
type Tab = 'checks' | 'processes' | 'findings' | 'activities';

export default function DataQualityPage() {
  const { code } = useParams();
  return code ? <Check code={code} /> : <Choose />;
}

/** The page from the menu: which part of the library to check. */
function Choose() {
  const tree = useTree();
  const nodes = tree.data ?? [];
  const functions = nodes
    .filter((n) => n.level === 1)
    .sort((a, b) => (a.number ?? 99) - (b.number ?? 99) || a.order - b.order);
  const size = new Map<number, number>();
  const parent = new Map(nodes.map((n) => [n.id, n.parent]));
  for (const n of nodes) {
    const fn = n.level === 3 && n.status !== 'Retired' && n.parent !== null ? parent.get(n.parent) : null;
    if (fn) size.set(fn, (size.get(fn) ?? 0) + 1);
  }
  return (
    <>
      <PageHeader
        eyebrow="Data management"
        title="Data Quality Check"
        help="data-quality"
        subtitle="Is the data of the processes complete, valid and consistent? Choose the function to check."
      />
      <ErrorBox error={tree.error} onRetry={tree.refetch} retrying={tree.isFetching} />
      {tree.isLoading && <Loading shape="list" rows={6} label="Loading the functions…" />}
      {tree.data && !functions.length && <Empty>There is no function that you can see yet.</Empty>}
      <div className="dq-choose">
        {functions.map((f) => (
          <Link key={f.id} to={`/data-quality/${f.code}`}>
            <span className="mono">{shown(f.code)}</span>
            <strong>{f.name}</strong>
            <small>{(size.get(f.id) ?? 0).toLocaleString()} processes</small>
          </Link>
        ))}
      </div>
    </>
  );
}

function Check({ code }: { code: string }) {
  const q = useDataQuality(code);
  const d = q.data;
  return (
    <>
      <PageHeader
        eyebrow={d ? `${LEVEL[d.node.level]} ${d.node.shown}` : 'Data management'}
        title="Data Quality Check"
        help="data-quality"
        subtitle={d ? `${d.node.name} · checked ${fmtDateTime(new Date(q.dataUpdatedAt).toISOString())}` : undefined}
        actions={
          <>
            <Link className="btn btn--ghost" to="/data-quality">
              <ListChecks size={15} /> All functions
            </Link>
            <Link className="btn btn--ghost" to={`/library/${code}`}>
              <ArrowLeft size={15} /> Back to {d ? LEVEL[d.node.level].toLowerCase() : 'the repository'}
            </Link>
            <button
              className="btn btn--ghost"
              disabled={q.isFetching}
              aria-busy={q.isFetching}
              onClick={() => void q.refetch()}
            >
              <RefreshCw size={15} /> {q.isFetching ? 'Checking…' : 'Check again'}
            </button>
            <button
              className="btn btn--primary"
              disabled={!d?.totals.processes}
              onClick={() =>
                void downloadFile(`/processes/nodes/${code}/data-quality/excel/`, 'the data quality report')
              }
            >
              <FileSpreadsheet size={15} /> Export to Excel
            </button>
          </>
        }
      />
      <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      {q.isLoading && <Loading shape="figures" chip label="Checking the data…" />}
      {d &&
        (d.totals.processes ? <Result key={d.node.code} d={d} /> : <Empty>There is no process here to check.</Empty>)}
    </>
  );
}

function Result({ d }: { d: DataQuality }) {
  const one = d.node.level === 3;
  const t = d.totals;
  const [tab, setTab] = useState<Tab>('checks');
  const [check, setCheck] = useState('');
  const show = (id: string) => {
    setCheck(id);
    setTab('findings');
  };
  return (
    <>
      <div className="dq-top">
        <div className={`dq-score dq-score--${TONE[d.grade]}`}>
          <svg viewBox="0 0 120 120" role="img" aria-label={`Score ${d.score} of 100`}>
            <circle cx={60} cy={60} r={50} pathLength={100} />
            <circle cx={60} cy={60} r={50} pathLength={100} strokeDasharray={`${d.score} 100`} />
            <text x={60} y={66}>
              {d.score}
            </text>
          </svg>
          <div>
            <strong>{d.grade}</strong>
            <span className="small muted">
              {one ? 'Score of the process' : 'Average score of the processes'}, out of 100
            </span>
          </div>
        </div>
        <div className="stats dq-stats">
          {!one && (
            <Stat
              label={t.processes === 1 ? 'Process' : 'Processes'}
              value={t.processes.toLocaleString()}
              hint={`${t.good} good · ${t.fair} fair · ${t.attention} need attention`}
            />
          )}
          <Stat
            label="TO-BE activities"
            value={t.steps.toLocaleString()}
            hint={t.without_list ? `${t.without_list} without a list` : `${t.related} related`}
          />
          <Stat
            label="Activities to check"
            value={t.check}
            hint="may belong to another process"
            tone={t.check ? 'warn' : 'ok'}
          />
          <Stat
            label="Findings"
            value={(t.high + t.medium + t.low).toLocaleString()}
            hint={`${t.high} high · ${t.medium} medium · ${t.low} low`}
            tone={t.high ? 'bad' : undefined}
          />
        </div>
      </div>
      {d.alerts.map((a) => (
        <div key={a} className="alert alert--error dq-alert" role="note">
          <TriangleAlert size={18} />
          <span>{a}</span>
          <button className="btn btn--sm" onClick={() => show('matched')}>
            Show them
          </button>
        </div>
      ))}
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'checks', label: 'Checks', icon: <ListChecks size={15} /> },
          ...(one ? [] : [{ id: 'processes' as const, label: 'Processes', count: t.processes }]),
          { id: 'findings', label: 'Findings', count: d.findings.length },
          ...(one ? [{ id: 'activities' as const, label: 'TO-BE activities', count: t.steps }] : []),
        ]}
      />
      {tab === 'checks' && <Checks d={d} onShow={show} />}
      {tab === 'processes' && <Processes d={d} />}
      {tab === 'findings' && <Findings d={d} check={check} onCheck={setCheck} />}
      {tab === 'activities' && <Activities d={d} />}
    </>
  );
}

function Checks({ d, onShow }: { d: DataQuality; onShow: (id: string) => void }) {
  const areas = [...new Set(d.checks.map((c) => c.area))];
  const one = d.node.level === 3;
  return (
    <>
      <div className="dq-areas">
        {areas.map((area) => {
          const rows = d.checks.filter((c) => c.area === area && c.checked > 0);
          if (!rows.length) return null;
          return (
            <section key={area} className="card">
              <h3>{area}</h3>
              <ul className="dq-checks">
                {rows.map((c) => {
                  const ok = c.passed === c.checked;
                  const Icon = ok ? CircleCheck : SEVERITY[c.severity].icon;
                  return (
                    <li key={c.id} className={ok ? 'is-ok' : `is-${c.severity}`}>
                      <Icon size={17} aria-label={ok ? 'In order' : `${SEVERITY[c.severity].label} weight`} />
                      <span>
                        {c.label}
                        {!one && (
                          <small>
                            {c.passed.toLocaleString()} of {c.checked.toLocaleString()} processes in order
                          </small>
                        )}
                      </span>
                      {!ok && (
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => onShow(c.id)}>
                          Findings
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="small muted dq-note">
        <CircleHelp size={14} />{' '}
        <span>
          The check reads the data and changes nothing. Whether an activity belongs to its process is worked out by
          comparing words, so it points to what is worth a look: you decide. High findings weigh 3, medium 2, low 1. A
          process without a TO-BE list of its own scores 50 at most.
        </span>
      </p>
    </>
  );
}

function Processes({ d }: { d: DataQuality }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [grade, setGrade] = useState('');
  const [sub, setSub] = useState('');
  const subs = [...new Map(d.processes.map((p) => [p.sub_function.code, p.sub_function])).values()];
  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    return d.processes
      .filter((p) => (!grade || p.grade === grade) && (!sub || p.sub_function.code === sub))
      .filter((p) => !t || `${p.code} ${p.name}`.toLowerCase().includes(t))
      .sort((a, b) => a.score - b.score || b.high - a.high || a.code.localeCompare(b.code));
  }, [d.processes, grade, sub, text]);
  const { pageRows, pager } = usePaged(rows, 25, `${text}|${grade}|${sub}`);
  return (
    <>
      <div className="toolbar">
        <SearchBox value={text} onChange={setText} placeholder="Code or name…" />
        {subs.length > 1 && (
          <Select
            label="Sub-function"
            value={sub}
            onChange={setSub}
            options={subs.map((s) => ({ value: s.code, label: `${s.code} · ${s.name}` }))}
          />
        )}
        <Select
          label="Result"
          value={grade}
          onChange={setGrade}
          options={['Good', 'Fair', 'Needs attention'].map((g) => ({ value: g, label: g }))}
        />
        <span className="small muted">Lowest score first</span>
      </div>
      {!rows.length ? (
        <Empty>No process matches.</Empty>
      ) : (
        <div className="card card--flush">
          <div className="kpi-scroll">
            <table className="table table--hover dq-table">
              <thead>
                <tr>
                  <th>Process</th>
                  <th>Sub-function</th>
                  <th className="num">Score</th>
                  <th>Result</th>
                  <th className="num">Activities</th>
                  <th className="num">To check</th>
                  <th className="num">High</th>
                  <th className="num">Medium</th>
                  <th className="num">Low</th>
                  <th>Model</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((p) => (
                  <tr
                    key={p.code}
                    tabIndex={0}
                    onClick={() => navigate(`/data-quality/${p.code}`)}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/data-quality/${p.code}`)}
                  >
                    <td>
                      <strong>{p.name}</strong>
                      <div className="small muted mono">{p.code}</div>
                    </td>
                    <td className="small">{p.sub_function.name}</td>
                    <td className="num">
                      <strong>{p.score}</strong>
                    </td>
                    <td>
                      <Badge tone={TONE[p.grade]}>{p.grade}</Badge>
                    </td>
                    <td className="num">{p.steps}</td>
                    <td className="num">{p.to_check || '–'}</td>
                    <td className="num">{p.high || '–'}</td>
                    <td className="num">{p.medium || '–'}</td>
                    <td className="num">{p.low || '–'}</td>
                    <td className="small">{p.modelled ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pager}
        </div>
      )}
    </>
  );
}

function Findings({ d, check, onCheck }: { d: DataQuality; check: string; onCheck: (id: string) => void }) {
  const one = d.node.level === 3;
  const [severity, setSeverity] = useState('');
  const [text, setText] = useState('');
  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    const rank = { high: 0, medium: 1, low: 2 };
    return d.findings
      .filter((f) => (!check || f.check === check) && (!severity || f.severity === severity))
      .filter((f) => !t || `${f.code} ${f.process} ${f.text} ${f.detail}`.toLowerCase().includes(t))
      .sort(
        (a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code) || (a.step ?? 0) - (b.step ?? 0),
      );
  }, [d.findings, check, severity, text]);
  const { pageRows, pager } = usePaged(rows, 25, `${check}|${severity}|${text}`);
  const kinds = d.checks.filter((c) => c.passed < c.checked);
  if (!d.findings.length)
    return (
      <Empty>
        <CircleCheck size={20} /> Nothing was found. Everything that is checked is in order.
      </Empty>
    );
  return (
    <>
      <div className="toolbar">
        <SearchBox value={text} onChange={setText} placeholder="Find in the findings…" />
        <Select
          label="Weight"
          value={severity}
          onChange={setSeverity}
          options={(['high', 'medium', 'low'] as const).map((s) => ({ value: s, label: SEVERITY[s].label }))}
        />
        <Select
          label="Check"
          value={check}
          onChange={onCheck}
          options={kinds.map((c) => ({ value: c.id, label: `${c.area}: ${c.label}` }))}
        />
      </div>
      {!rows.length ? (
        <Empty>No finding matches. Clear a filter.</Empty>
      ) : (
        <div className="card card--flush">
          <div className="kpi-scroll">
            <table className="table dq-table">
              <thead>
                <tr>
                  <th>Weight</th>
                  {!one && <th>Process</th>}
                  <th>Check</th>
                  <th>Finding</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((f, i) => (
                  <Finding key={`${f.code}|${f.check}|${f.step}|${i}`} f={f} one={one} />
                ))}
              </tbody>
            </table>
          </div>
          {pager}
        </div>
      )}
    </>
  );
}

function Finding({ f, one }: { f: QualityFinding; one: boolean }) {
  return (
    <tr>
      <td>
        <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
      </td>
      {!one && (
        <td className="dq-table__process">
          <Link to={`/data-quality/${f.code}`}>{f.process}</Link>
          <div className="small muted mono">{f.code}</div>
        </td>
      )}
      <td className="small dq-table__check">
        <strong>{f.area}</strong>
        <div>{f.label}</div>
      </td>
      <td>
        {f.step !== null && (
          <div className="dq-step">
            <span>Step {f.step}</span> {f.text}
          </div>
        )}
        {f.detail}
      </td>
    </tr>
  );
}

function Activities({ d }: { d: DataQuality }) {
  const rows = d.activities ?? [];
  if (!rows.length) return <Empty>This process has no TO-BE activities.</Empty>;
  return (
    <div className="card card--flush">
      <div className="kpi-scroll">
        <table className="table dq-table">
          <thead>
            <tr>
              <th className="num">Step</th>
              <th>TO-BE activity</th>
              <th>Belongs to the process?</th>
              <th
                className="num"
                title="Share of its main words that the process, its sub-function and the other processes there use too"
              >
                Words shared
              </th>
              <th>Words fit better</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.no}>
                <td className="num">{a.no}</td>
                <td>{a.text}</td>
                <td>
                  <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
                </td>
                <td className="num">{a.match}%</td>
                <td className="small">{a.closer || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
