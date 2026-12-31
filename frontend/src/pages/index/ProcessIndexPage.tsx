import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, ListTree, Upload } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { api, type Progress } from '@/api/client';
import { notify } from '@/lib/feedback';
import { downloadFile, notifySaved, saveFile } from '@/lib/files';
import { useProcessIndex, useTree } from '@/api/hooks';
import { FilterPanel } from '@/components/FilterPanel';
import { usePaged } from '@/components/Pager';
import { useAuth } from '@/auth/AuthContext';
import type { IndexRow, ModelRef } from '@/api/types';
import { DataTable, SortBy } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { ImportErrors } from '@/components/ImportErrors';
import { JobProgress, Loading, type JobStep } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDate, Modal, PageHeader, Stat } from '@/components/ui';
import { shown as shownCode } from '@/lib/codes';
import { useQueryClient } from '@tanstack/react-query';

import { useL3Labels } from '../library/finalL3Data';

type ModelFilter = '' | 'no_as_is' | 'no_to_be' | 'open';

/** The stages of a process, in order; the filter offers those that occur. */
const STAGES = [
  'Identify',
  'Define L3',
  'Model L4',
  'Detail L5',
  'Review and approve',
  'Publish',
  'Execute and monitor',
  'Improve',
];
/** Processes no longer in use: outside the list, unless asked for. */
const RETIRED = 'retired';

function ModelCell({ m, open }: { m: ModelRef | null; open?: ModelRef & { kind: string } }) {
  return (
    <div className="model-cell">
      {m ? <Badge tone="ok">v{m.version}</Badge> : <Badge tone="off">none</Badge>}
      {open && (
        <Badge tone={open.status === 'In review' ? 'warn' : 'muted'}>
          v{open.version} {open.status === 'In review' ? 'in review' : 'draft'}
        </Badge>
      )}
    </div>
  );
}

/** approved, in review, draft, none */
function modelRank(r: IndexRow, kind: 'As-Is' | 'To-Be') {
  if (kind === 'As-Is' ? r.models.as_is : r.models.to_be) return 3;
  const open = r.models.open.find((o) => o.kind === kind);
  return !open ? 0 : open.status === 'In review' ? 2 : 1;
}

function toCsv(rows: IndexRow[]): string {
  // the process profile columns, then the model and quality status
  const head = [
    'Process ID (Code)',
    'Standard Process Name',
    'Function',
    'Sub-Function',
    'Process SME',
    'Process Owner',
    'Job Family',
    'Sub-Job Family',
    'Applicable Entities',
    'Applicable Domain',
    'Applicable in Projects',
    'Offshore / Onshore',
    'Executing Systems',
    'Automation Level',
    'Frequency',
    'Volume',
    'Prioritization Score',
    'State',
    'Version',
    'Status',
    'Last Status Date',
    'Approved As-Is',
    'Approved To-Be',
    'Activities (L4)',
    'Tasks (L5)',
    'KPIs',
    'Stage',
    'Required checks failing',
    'Profile %',
    'Required fields still empty',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.code,
      r.name,
      r.function ? `${shownCode(r.function.code)} - ${r.function.name}` : '',
      r.sub_function ? `${r.sub_function.code} - ${r.sub_function.name}` : '',
      r.sme,
      r.owner,
      r.job_family,
      r.sub_job_family,
      r.entities.join(', '),
      r.domains.join(', '),
      r.in_projects === null ? '' : r.in_projects ? 'Yes' : 'No',
      r.delivery_location,
      r.systems,
      r.automation_level,
      r.frequency,
      r.volume,
      r.priority.so_far ?? '',
      r.state,
      r.version,
      r.doc_status,
      r.status_date ? r.status_date.slice(0, 10) : '',
      r.models.as_is?.version ?? '',
      r.models.to_be?.version ?? '',
      r.activities,
      r.tasks,
      r.kpis,
      r.stage.name,
      r.checks_failing,
      r.main_data_complete,
      r.missing.join('; '),
    ]
      .map(esc)
      .join(','),
  );
  return [head.join(','), ...lines].join('\r\n');
}

/** Every name once, in order, as choices. */
const names = (list: string[]) =>
  [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((x) => ({ value: x, label: x }));

const COLUMNS: Column<IndexRow>[] = [
  { id: 'code', label: 'Code', sort: (r) => r.code },
  { id: 'name', label: 'Process', sort: (r) => r.name },
  {
    id: 'function',
    label: 'Function / Job family',
    sort: (r) => `${shownCode(r.function?.code)} ${r.sub_function?.name ?? ''}`,
  },
  { id: 'owner', label: 'Owner / SME', sort: (r) => r.owner || r.sme },
  { id: 'entities', label: 'Entities', sort: (r) => r.entities.join(' ') },
  {
    id: 'priority',
    label: 'Priority',
    first: 'desc',
    // fully scored processes above all others, then by the score so far
    sort: (r) => (r.priority.percent === null ? r.priority.so_far : 1000 + r.priority.percent),
  },
  { id: 'as_is', label: 'As-Is', first: 'desc', sort: (r) => modelRank(r, 'As-Is') },
  { id: 'to_be', label: 'To-Be', first: 'desc', sort: (r) => modelRank(r, 'To-Be') },
  { id: 'size', label: 'L4 / L5', className: 'num', sort: (r) => r.activities * 10_000 + r.tasks },
  { id: 'stage', label: 'Stage', sort: (r) => r.stage.index },
  { id: 'checks', label: 'Checks', sort: (r) => r.checks_failing },
  { id: 'profile', label: 'Profile', first: 'desc', sort: (r) => r.main_data_complete },
  { id: 'updated', label: 'Updated', first: 'desc', sort: (r) => r.updated_at },
];

export default function ProcessIndexPage() {
  const { data, isLoading, isFetching, error, refetch } = useProcessIndex();
  const labels = useL3Labels();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [fn, setFn] = useState('');
  const [model, setModel] = useState<ModelFilter>('');
  const [profile, setProfile] = useState('');
  const [params] = useSearchParams();
  const [stage, setStage] = useState(params.get('stage') ?? '');
  const [importing, setImporting] = useState(false);
  const { user } = useAuth();

  const all = useMemo(() => data ?? [], [data]);
  const rows = useMemo(() => all.filter((r) => r.status !== 'Retired'), [all]);
  const retired = all.length - rows.length;
  const tree = useTree().data ?? [];
  const [sub, setSub] = useState('');
  const [family, setFamily] = useState('');
  const [job, setJob] = useState('');
  // L1 functions in their numbered order; sub-functions of the chosen function
  const functions = tree
    .filter((n) => n.level === 1)
    .sort((a, b) => (a.number ?? 99) - (b.number ?? 99) || a.order - b.order);
  const fnNode = tree.find((n) => n.level === 1 && n.code === fn);
  const subs = tree
    .filter((n) => n.level === 2 && (!fnNode || n.parent === fnNode.id))
    .sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));

  // the job families in use; the sub-job families of the chosen one
  const families = useMemo(() => names(all.map((r) => r.job_family)), [all]);
  const jobs = useMemo(
    () => names(all.filter((r) => !family || r.job_family === family).map((r) => r.sub_job_family)),
    [all, family],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (stage === RETIRED ? all : rows).filter((r) => {
      if (stage === RETIRED ? r.status !== 'Retired' : stage && r.stage.name !== stage) return false;
      if (entity && !r.entities.includes(entity)) return false;
      if (fn && r.function?.code !== fn) return false;
      if (sub && r.sub_function?.code !== sub) return false;
      if (family && r.job_family !== family) return false;
      if (job && r.sub_job_family !== job) return false;
      if (model === 'no_as_is' && r.models.as_is) return false;
      if (model === 'no_to_be' && r.models.to_be) return false;
      if (model === 'open' && !r.models.open.length) return false;
      if (profile && (profile === 'complete') !== !r.missing.length) return false;
      if (!needle) return true;
      return [
        r.code,
        r.name,
        r.owner,
        r.sme,
        r.systems,
        r.sub_function?.name,
        r.function?.name,
        r.job_family,
        r.sub_job_family,
        ...r.domains,
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [all, rows, q, entity, fn, sub, family, job, model, profile, stage]);
  const table = useTable('index', shown, COLUMNS);
  const { pageRows, pager } = usePaged(
    table.rows,
    20,
    `${q}|${entity}|${fn}|${sub}|${family}|${job}|${model}|${profile}|${stage}|${table.key}`,
  );

  const clear = () => {
    [setQ, setEntity, setFn, setSub, setFamily, setJob, setProfile, setStage].forEach((set) => set(''));
    setModel('');
  };
  const exportCsv = () => {
    const blob = new Blob(['﻿' + toCsv(table.rows)], { type: 'text/csv;charset=utf-8' });
    const name = `process-index-${new Date().toISOString().slice(0, 10)}.csv`;
    saveFile(name, blob);
    notifySaved(name);
  };

  if (isLoading) return <Loading shape="page" rows={10} label="Loading the process index…" />;
  if (error) return <ErrorBox error={error} onRetry={refetch} retrying={isFetching} />;

  const withAsIs = rows.filter((r) => r.models.as_is).length;
  const withToBe = rows.filter((r) => r.models.to_be).length;
  const inReview = rows.filter((r) => r.models.open.some((o) => o.status === 'In review')).length;
  const complete = rows.filter((r) => !r.missing.length).length;

  return (
    <div className="page">
      <PageHeader
        help="index"
        eyebrow="Process architecture"
        title="Business Process Index"
        subtitle="Every process in your scope, with its profile, score and models."
        actions={
          <>
            <button className="btn btn--ghost" onClick={exportCsv} disabled={!shown.length}>
              <Download size={15} /> CSV
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => void downloadFile('/processes/workbook/', 'the process register')}
            >
              <FileSpreadsheet size={15} /> Process register (Excel)
            </button>
            {user?.can_model && (
              <button className="btn btn--primary" onClick={() => setImporting(true)}>
                <Upload size={15} /> Import Excel
              </button>
            )}
          </>
        }
      />
      <div className="stats">
        <Stat label="Processes" value={rows.length.toLocaleString()} />
        <Stat label="Approved As-Is" value={withAsIs} hint={`${rows.length - withAsIs} missing`} />
        <Stat label="Approved To-Be" value={withToBe} hint={`${rows.length - withToBe} missing`} tone="ok" />
        <Stat label="In review" value={inReview} tone={inReview ? 'warn' : undefined} />
        <Stat label="Profiles complete" value={complete} hint={`of ${rows.length}`} />
        <Stat
          label="Ready to submit"
          value={rows.filter((r) => r.checks_failing === 0).length}
          hint="all required checks pass"
          tone="ok"
        />
      </div>

      <FilterPanel
        storageKey="hub.index.filters"
        search={q}
        onSearch={setQ}
        placeholder="Search code, name, owner, system…"
        sort={<SortBy table={table} natural="Process ID" />}
        fields={[
          {
            id: 'function',
            label: 'Function',
            value: fn,
            onChange: (v) => {
              setFn(v);
              setSub('');
            },
            options: functions.map((d) => ({
              value: d.code,
              label: `${d.number ?? ''} ${shownCode(d.code)} · ${d.name}`.trim(),
            })),
          },
          {
            id: 'sub',
            label: 'Sub-function',
            value: sub,
            onChange: setSub,
            options: subs.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
          },
          {
            id: 'family',
            label: 'Job family',
            value: family,
            onChange: (v) => {
              setFamily(v);
              setJob('');
            },
            options: families,
          },
          { id: 'job', label: 'Sub-job family', value: job, onChange: setJob, options: jobs },
          { id: 'entity', label: 'Entity', value: entity, onChange: setEntity, options: labels.entities },
          {
            id: 'model',
            label: 'Models',
            value: model,
            onChange: (v) => setModel(v as ModelFilter),
            options: [
              { value: 'no_as_is', label: 'No approved As-Is' },
              { value: 'no_to_be', label: 'No approved To-Be' },
              { value: 'open', label: 'Draft or in review' },
            ],
          },
          {
            id: 'profile',
            label: 'Profile',
            value: profile,
            onChange: setProfile,
            options: [
              { value: 'complete', label: 'Complete' },
              { value: 'open', label: 'Fields still empty' },
            ],
          },
          {
            id: 'stage',
            label: 'Stage',
            value: stage,
            onChange: setStage,
            options: [
              ...STAGES.filter((x) => x === stage || rows.some((r) => r.stage.name === x)).map((x) => ({
                value: x,
                label: x,
              })),
              ...(retired ? [{ value: RETIRED, label: `Retired (${retired})` }] : []),
            ],
          },
        ]}
        count={
          <>
            <strong>{shown.length.toLocaleString()}</strong>{' '}
            {stage === RETIRED
              ? 'retired processes'
              : shown.length === rows.length
                ? 'processes'
                : `of ${rows.length.toLocaleString()} processes`}
          </>
        }
        onClear={clear}
      />

      {!shown.length ? (
        <Empty>
          <ListTree size={20} /> No process matches.{' '}
          {rows.length ? 'Clear a filter.' : 'Add processes in the Process Repository.'}
        </Empty>
      ) : (
        <div className="card card--flush">
          <DataTable table={table} className="table--hover index-table">
            <tbody>
              {pageRows.map((r) => {
                const openAs = r.models.open.find((o) => o.kind === 'As-Is');
                const openTo = r.models.open.find((o) => o.kind === 'To-Be');
                return (
                  <tr
                    key={r.code}
                    onClick={() => navigate(`/library/${r.code}`)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/library/${r.code}`)}
                  >
                    <td>
                      <span className="lvl lvl--3">L3</span> <strong className="mono">{r.code}</strong>
                    </td>
                    <td className="index-table__name">{r.name}</td>
                    <td className="small">
                      <span className="crumbs">
                        <span title={r.function?.name}>{shownCode(r.function?.code)}</span>
                        <span title={r.sub_function?.name}>{r.sub_function?.name}</span>
                      </span>
                      {r.job_family && (
                        <div className="muted" title="Job family › Sub-job family">
                          {[r.job_family, r.sub_job_family].filter(Boolean).join(' › ')}
                        </div>
                      )}
                    </td>
                    <td className="small">
                      {r.owner || <span className="muted">—</span>}
                      {r.sme && <div className="muted">SME · {r.sme}</div>}
                    </td>
                    <td className="small">{r.entities.join(' · ') || <span className="muted">—</span>}</td>
                    <td>
                      {r.priority.percent !== null ? (
                        <Badge tone={r.priority.percent >= 75 ? 'ok' : r.priority.percent >= 40 ? 'warn' : 'muted'}>
                          {Math.round(r.priority.percent)}%
                        </Badge>
                      ) : (
                        <span className="muted small" title="Criteria scored so far">
                          {r.priority.so_far !== null && <strong>{Math.round(r.priority.so_far)}% · </strong>}
                          {r.priority.scored}/{r.priority.total}
                        </span>
                      )}
                    </td>
                    <td>
                      <ModelCell m={r.models.as_is} open={openAs} />
                    </td>
                    <td>
                      <ModelCell m={r.models.to_be} open={openTo} />
                    </td>
                    <td className="num">
                      {r.activities} / {r.tasks}
                    </td>
                    <td className="small">
                      <span className={`stage-pill stage-pill--${r.stage.index}`}>{r.stage.name}</span>
                    </td>
                    <td>
                      {r.checks_failing ? (
                        <Badge tone="bad">{r.checks_failing} failing</Badge>
                      ) : (
                        <Badge tone="ok">ready</Badge>
                      )}
                    </td>
                    <td title={r.missing.length ? `Missing: ${r.missing.join(', ')}` : 'Complete'}>
                      <div className="meter meter--sm">
                        <span
                          className={`meter__bar ${r.main_data_complete === 100 ? 'meter__bar--ok' : ''}`}
                          style={{ width: `${r.main_data_complete}%` }}
                        />
                        <em>{r.main_data_complete}%</em>
                      </div>
                    </td>
                    <td className="small muted">{fmtDate(r.updated_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          {pager}
        </div>
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </div>
  );
}

interface ImportResult {
  created?: { processes: number };
  updated: { processes: number; measures: number; activities: number; tasks: number };
  errors: { sheet: string; row: number; message: string }[];
  dry_run: boolean;
  ok: boolean;
}

/** the steps as the server names them (apps/processes/workbook.py) */
const READ_STEPS: JobStep[] = [
  { key: 'read', label: 'Read the file' },
  { key: 'processes', label: 'Check the processes' },
  { key: 'activities', label: 'Check the activities' },
  { key: 'tasks', label: 'Check the tasks' },
];
const SAVE_STEPS: JobStep[] = [...READ_STEPS, { key: 'models', label: 'Save and update the models' }];

function ImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(dry ? 'check' : 'import');
    setProgress(null);
    setResult(null);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const data = await api.follow<ImportResult>(
        '/processes/workbook/',
        form,
        setProgress,
        dry ? { dry_run: 1 } : undefined,
      );
      setResult(data);
      if (!data.ok)
        notify.warn({
          key: 'check',
          title: dry ? 'The file needs corrections' : 'Nothing was imported',
          text: `${data.errors.length} ${data.errors.length === 1 ? 'row needs' : 'rows need'} attention. They are listed in the window.`,
        });
      else if (data.dry_run)
        notify.success({
          key: 'check',
          title: 'The file is in order',
          text: 'Nothing is saved yet: click Import to save it.',
        });
      else
        notify.success({
          key: 'check',
          title: 'Process register imported',
          text: 'The index shows the new content now.',
        });
      if (data.ok && !data.dry_run) {
        for (const k of ['index', 'node', 'activities', 'tasks', 'measures', 'overview'])
          qc.invalidateQueries({ queryKey: [k] });
      }
    } catch (e) {
      setError(e);
      notify.error(dry ? 'The file was not checked' : 'The file was not imported', e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      wide
      title="Import the process register (Excel)"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn" disabled={!file || !!busy} aria-busy={busy === 'check'} onClick={() => run(true)}>
            {busy === 'check' ? 'Checking…' : 'Check only'}
          </button>
          <button
            className="btn btn--primary"
            disabled={!file || !!busy}
            aria-busy={busy === 'import'}
            onClick={() => run(false)}
          >
            <Upload size={14} /> {busy === 'import' ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <ol className="small import-steps">
        <li>
          Download the <strong>Process register</strong> — it comes filled with the processes you can see (row 1 the
          column names, rows 2–5 the description, required / recommended, format and an example; data from row 6).
        </li>
        <li>
          Complete <em>Processes</em> (gold headers are required), then <em>L4 Activities</em> and <em>L5 Tasks</em>. A
          row with a new Process ID and an existing Sub-Function creates the process.
        </li>
        <li>Upload it here. Every row is checked; nothing is saved unless all rows pass.</li>
      </ol>
      <p className="small muted">
        KPIs and SLA (one per line) replace the measures of a process when the text changed. The Prioritization Score
        and the State, Version, Status and Last Status Date columns are calculated. L4 activities come from the BPMN
        model; L5 tasks in the file replace those of the activities listed.
      </p>
      <input
        type="file"
        accept=".xlsx"
        disabled={!!busy}
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setResult(null);
        }}
      />
      {busy && (
        <JobProgress
          title={busy === 'check' ? 'Checking the register' : 'Importing the register'}
          steps={busy === 'check' ? READ_STEPS : SAVE_STEPS}
          progress={progress}
          note={
            busy === 'check'
              ? 'Nothing is saved by a check.'
              : 'The rows are saved together at the end, and only when all of them pass. You are told when it is finished, also when you close this window.'
          }
        />
      )}
      <ErrorBox error={error} />
      {result && (
        <div className={`alert ${result.ok ? 'alert--ok' : 'alert--warn'} small`}>
          {result.ok ? (
            <>
              {result.dry_run ? 'Check passed — nothing saved yet. ' : 'Imported: '}
              {result.created?.processes ? `${result.created.processes} new processes, ` : ''}
              {result.updated.processes} processes updated, {result.updated.measures} KPIs/SLAs,{' '}
              {result.updated.activities} activities, {result.updated.tasks} tasks.
            </>
          ) : (
            <>{result.errors.length} row(s) need attention — nothing was saved.</>
          )}
        </div>
      )}
      {result && result.errors.length > 0 && <ImportErrors errors={result.errors} />}
    </Modal>
  );
}
