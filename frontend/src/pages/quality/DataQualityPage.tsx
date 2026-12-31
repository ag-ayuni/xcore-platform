/** Data quality: the percentage of every function and sub-function, and the check of one of them or of a process with its Excel report. */
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChartBar,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  FileSpreadsheet,
  Info,
  ListChecks,
  Puzzle,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { useDataQuality, useQualityOverview } from '@/api/hooks';
import type { DataQuality, QualityFinding, Severity } from '@/api/types';
import { usePaged } from '@/components/Pager';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHeader, SearchBox, Select, Stat, Tabs } from '@/components/ui';
import { notify } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';

import { pct, TONE, toneOf } from './grades';
import { AreaBars, GradeSplit, GroupTable, LibraryRanking, QualityRing, Ranking } from './parts';
import { Relevance } from './Relevance';

const SEVERITY: Record<Severity, { label: string; tone: string; icon: typeof Info }> = {
  high: { label: 'High', tone: 'bad', icon: CircleAlert },
  medium: { label: 'Medium', tone: 'warn', icon: TriangleAlert },
  low: { label: 'Low', tone: 'muted', icon: Info },
};
const LEVEL = { 1: 'Function', 2: 'Sub-function', 3: 'Process' } as const;
type Tab = 'groups' | 'checks' | 'relevance' | 'processes' | 'findings';

export default function DataQualityPage() {
  const { code } = useParams();
  return code ? <Check code={code} /> : <Library />;
}

/** The page from the menu: how good the data of the whole library is, and where. */
function Library() {
  const q = useQualityOverview();
  const d = q.data;
  const groups = d?.groups ?? [];
  const best = groups[0];
  const last = groups[groups.length - 1];
  return (
    <>
      <PageHeader
        eyebrow="Data management"
        title="Data Quality Check"
        help="data-quality"
        subtitle="Is the data of the processes complete, valid, consistent and does it belong together? Select a function or sub-function for the details."
        actions={<Again q={q} />}
      />
      <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      {q.isLoading && <Loading shape="figures" chip label="Checking every process…" />}
      {d && !groups.length && <Empty>There is no process that you can see yet.</Empty>}
      {d && best && last && (
        <>
          <div className="dq-hero">
            <section className="card dq-hero__main">
              <QualityRing
                share={d}
                note={`${d.size.processes.toLocaleString()} processes in ${groups.length} ${groups.length === 1 ? 'function' : 'functions'}`}
              />
              <GradeSplit size={d.size} />
            </section>
            <AreaBars areas={d.areas} />
          </div>
          <div className="stats dq-stats">
            {groups.length > 1 && (
              <>
                <Stat label="Best function" value={pct(best.percent)} hint={best.name} tone="ok" />
                <Stat
                  label="Lowest function"
                  value={pct(last.percent)}
                  hint={last.name}
                  tone={TONE[last.grade] === 'ok' ? undefined : TONE[last.grade]}
                />
              </>
            )}
            {d.match !== null && (
              <Stat
                label="Context match"
                value={pct(d.match)}
                hint="activities, details and tasks that fit their process"
              />
            )}
            <Stat
              label="High findings"
              value={d.size.high.toLocaleString()}
              hint={`${d.size.attention.toLocaleString()} processes need attention`}
              tone={d.size.high ? 'bad' : 'ok'}
            />
          </div>
          <LibraryRanking groups={groups} total={d.percent} />
          <GroupTable groups={groups} label="Percentages by function, sub-function and area" />
          <Method />
        </>
      )}
    </>
  );
}

function Again({ q }: { q: { isFetching: boolean; refetch: () => Promise<unknown> } }) {
  return (
    <button
      className="btn btn--ghost"
      disabled={q.isFetching}
      aria-busy={q.isFetching}
      onClick={() =>
        void q.refetch().then((r) => {
          if (!(r as { isError: boolean }).isError)
            notify.success({ title: 'The data was checked', text: 'The percentages are up to date.', key: 'dq' });
        })
      }
    >
      <RefreshCw size={15} /> {q.isFetching ? 'Checking…' : 'Check again'}
    </button>
  );
}

function Method() {
  return (
    <p className="small muted dq-note">
      <CircleHelp size={14} />
      <span>
        The percentage of a process is the share of its checks in order: high weighs 3, medium 2, low 1. A process
        without a TO-BE list of its own reaches 50% at most. A function or sub-function has the average of its
        processes. Whether parts belong together is worked out by comparing words, so it points to what is worth a look:
        you decide. The check changes nothing.
      </span>
    </p>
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
            <Again q={q} />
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
  const [tab, setTab] = useState<Tab>(d.groups.length > 1 ? 'groups' : 'checks');
  const [check, setCheck] = useState('');
  const [grade, setGrade] = useState('');
  const show = (id: string) => {
    setCheck(id);
    setTab('findings');
  };
  return (
    <>
      <div className="dq-hero">
        <section className="card dq-hero__main">
          <QualityRing
            share={d}
            note={one ? 'share of the checks in order' : `average of ${t.processes.toLocaleString()} processes`}
          />
          {!one && (
            <GradeSplit
              size={d.size}
              onPick={(g) => {
                setGrade(g);
                setTab('processes');
              }}
            />
          )}
        </section>
        <AreaBars areas={d.areas} />
      </div>
      <div className="stats dq-stats">
        <Stat
          label="Context match"
          value={d.match === null ? '–' : one ? `${d.match}%` : pct(d.match)}
          hint="activities, details and tasks that fit the process"
          tone={d.match === null ? undefined : toneOf(d.match)}
        />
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
          ...(d.groups.length > 1
            ? [{ id: 'groups' as const, label: 'Sub-functions', count: d.groups.length, icon: <ChartBar size={15} /> }]
            : []),
          { id: 'checks', label: 'Checks', icon: <ListChecks size={15} /> },
          ...(one ? [{ id: 'relevance' as const, label: 'Context match', icon: <Puzzle size={15} /> }] : []),
          ...(one ? [] : [{ id: 'processes' as const, label: 'Processes', count: t.processes }]),
          { id: 'findings', label: 'Findings', count: d.findings.length },
        ]}
      />
      {tab === 'groups' && (
        <>
          <section className="card dq-chart">
            <div className="card__head">
              <h3>Which sub-functions have the best data?</h3>
            </div>
            <Ranking rows={d.groups} total={d.percent} whole={d.node.name} what="sub-functions" />
          </section>
          <GroupTable groups={d.groups} label="Percentages by sub-function and area" />
        </>
      )}
      {tab === 'checks' && <Checks d={d} onShow={show} />}
      {tab === 'processes' && <Processes d={d} grade={grade} onGrade={setGrade} />}
      {tab === 'findings' && <Findings d={d} check={check} onCheck={setCheck} />}
      {tab === 'relevance' && <Relevance d={d} />}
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
              <h3>
                {area}
                <Area share={d.areas.find((a) => a.area === area)?.percent} />
              </h3>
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
      <Method />
    </>
  );
}

function Area({ share }: { share: number | undefined }) {
  return share === undefined ? null : <span className={`dq-cell is-${toneOf(share)}`}>{pct(share)}</span>;
}

type Checked = DataQuality['processes'][number];
const PROCESSES: Column<Checked>[] = [
  { id: 'process', label: 'Process', sort: (p) => p.name },
  { id: 'sub', label: 'Sub-function', sort: (p) => p.sub_function.name },
  { id: 'score', label: 'Data quality', className: 'num', first: 'asc', sort: (p) => p.score },
  { id: 'grade', label: 'Result', sort: (p) => p.score },
  {
    id: 'match',
    label: 'Context',
    className: 'num',
    first: 'asc',
    title: 'Activities, details and tasks that fit the process',
    sort: (p) => p.match,
  },
  { id: 'steps', label: 'Activities', className: 'num', sort: (p) => p.steps },
  { id: 'check', label: 'To check', className: 'num', sort: (p) => p.to_check },
  { id: 'high', label: 'High', className: 'num', sort: (p) => p.high },
  { id: 'medium', label: 'Medium', className: 'num', sort: (p) => p.medium },
  { id: 'low', label: 'Low', className: 'num', sort: (p) => p.low },
  { id: 'model', label: 'Model', first: 'desc', sort: (p) => p.modelled },
];

function Processes({ d, grade, onGrade }: { d: DataQuality; grade: string; onGrade: (g: string) => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [sub, setSub] = useState('');
  const subs = [...new Map(d.processes.map((p) => [p.sub_function.code, p.sub_function])).values()];
  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    return d.processes
      .filter((p) => (!grade || p.grade === grade) && (!sub || p.sub_function.code === sub))
      .filter((p) => !t || `${p.code} ${p.name}`.toLowerCase().includes(t))
      .sort((a, b) => a.score - b.score || b.high - a.high || a.code.localeCompare(b.code));
  }, [d.processes, grade, sub, text]);
  const table = useTable('quality-processes', rows, PROCESSES);
  const { pageRows, pager } = usePaged(table.rows, 25, `${text}|${grade}|${sub}|${table.key}`);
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
          onChange={onGrade}
          options={['Good', 'Fair', 'Needs attention'].map((g) => ({ value: g, label: g }))}
        />
        {!table.sort && <span className="small muted">Lowest percentage first</span>}
      </div>
      {!rows.length ? (
        <Empty>No process matches.</Empty>
      ) : (
        <div className="card card--flush">
          <div className="kpi-scroll">
            <DataTable table={table} className="table--hover dq-table">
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
                      <strong>{p.score}%</strong>
                    </td>
                    <td>
                      <Badge tone={TONE[p.grade]}>{p.grade}</Badge>
                    </td>
                    <td className="num">{p.match === null ? '–' : `${p.match}%`}</td>
                    <td className="num">{p.steps}</td>
                    <td className="num">{p.to_check || '–'}</td>
                    <td className="num">{p.high || '–'}</td>
                    <td className="num">{p.medium || '–'}</td>
                    <td className="num">{p.low || '–'}</td>
                    <td className="small">{p.modelled ? 'Yes' : 'No'}</td>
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

const WEIGHT = { high: 3, medium: 2, low: 1 };
const FINDINGS: Column<QualityFinding>[] = [
  { id: 'weight', label: 'Weight', first: 'desc', sort: (f) => WEIGHT[f.severity] },
  { id: 'process', label: 'Process', sort: (f) => f.process },
  { id: 'check', label: 'Check', sort: (f) => `${f.area} ${f.label}` },
  { id: 'finding', label: 'Finding', sort: (f) => (f.step === null ? f.detail : `Step ${f.step} ${f.text}`) },
];
const FINDINGS_OF_ONE = FINDINGS.filter((c) => c.id !== 'process');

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
  const table = useTable(one ? 'findings-one' : 'findings', rows, one ? FINDINGS_OF_ONE : FINDINGS);
  const { pageRows, pager } = usePaged(table.rows, 25, `${check}|${severity}|${text}|${table.key}`);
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
            <DataTable table={table} className="dq-table">
              <tbody>
                {pageRows.map((f, i) => (
                  <Finding key={`${f.code}|${f.check}|${f.step}|${i}`} f={f} one={one} />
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
