import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, ListTree, Upload } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { api } from '@/api/client';
import { useProcessIndex, useTree } from '@/api/hooks';
import { usePaged } from '@/components/Pager';
import { useAuth } from '@/auth/AuthContext';
import type { IndexRow, ModelRef } from '@/api/types';
import { Badge, Empty, ErrorBox, fmtDate, Modal, PageHeader, SearchBox, Select, Spinner, Stat } from '@/components/ui';
import { useQueryClient } from '@tanstack/react-query';

import { useL3Labels } from '../library/finalL3Data';

type ModelFilter = '' | 'no_as_is' | 'no_to_be' | 'open' | 'complete';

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
      r.function ? `${r.function.code} - ${r.function.name}` : '',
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
      r.priority.percent ?? '',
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

type SortKey = 'code' | 'priority';

export default function ProcessIndexPage() {
  const { data, isLoading, error } = useProcessIndex();
  const labels = useL3Labels();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [fn, setFn] = useState('');
  const [sort, setSort] = useState<SortKey>('code');
  const [model, setModel] = useState<ModelFilter>('');
  const [params] = useSearchParams();
  const [stage, setStage] = useState(params.get('stage') ?? '');
  const [importing, setImporting] = useState(false);
  const { user } = useAuth();

  const rows = useMemo(() => data ?? [], [data]);
  const tree = useTree().data ?? [];
  const [sub, setSub] = useState('');
  // L1 functions in their numbered order; sub-functions of the chosen function
  const functions = tree
    .filter((n) => n.level === 1)
    .sort((a, b) => (a.number ?? 99) - (b.number ?? 99) || a.order - b.order);
  const fnNode = tree.find((n) => n.level === 1 && n.code === fn);
  const subs = tree
    .filter((n) => n.level === 2 && (!fnNode || n.parent === fnNode.id))
    .sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (entity && !r.entities.includes(entity)) return false;
      if (fn && r.function?.code !== fn) return false;
      if (sub && r.sub_function?.code !== sub) return false;
      if (stage && r.stage.name !== stage) return false;
      if (model === 'no_as_is' && r.models.as_is) return false;
      if (model === 'no_to_be' && r.models.to_be) return false;
      if (model === 'open' && !r.models.open.length) return false;
      if (model === 'complete' && r.main_data_complete < 100) return false;
      if (!needle) return true;
      return [r.code, r.name, r.owner, r.sme, r.systems, r.sub_function?.name, r.function?.name, ...r.domains]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [rows, q, entity, fn, sub, model, stage]);
  const sorted = useMemo(
    () =>
      sort === 'priority'
        ? [...shown].sort(
            (a, b) => (b.priority.percent ?? -1) - (a.priority.percent ?? -1) || a.code.localeCompare(b.code),
          )
        : shown,
    [shown, sort],
  );
  const { pageRows, pager } = usePaged(sorted, 20, `${q}|${entity}|${fn}|${sub}|${model}|${stage}|${sort}`);

  const exportCsv = () => {
    const blob = new Blob(['﻿' + toCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `process-index-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (isLoading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  const withAsIs = rows.filter((r) => r.models.as_is).length;
  const withToBe = rows.filter((r) => r.models.to_be).length;
  const inReview = rows.filter((r) => r.models.open.some((o) => o.status === 'In review')).length;
  const complete = rows.filter((r) => !r.missing.length).length;

  return (
    <div className="page">
      <PageHeader
        help="index"
        eyebrow="Business processes"
        title="Business Process Index"
        subtitle="Every L3 process in your scope — L1 function › L2 sub-function — with its profile, prioritization score and the status of its As-Is and To-Be models."
        actions={
          <>
            <button className="btn btn--ghost" onClick={exportCsv} disabled={!shown.length}>
              <Download size={15} /> CSV
            </button>
            <a className="btn" href={api.url('/processes/workbook/')} download>
              <FileSpreadsheet size={15} /> Process register (Excel)
            </a>
            {user?.can_model && (
              <button className="btn btn--primary" onClick={() => setImporting(true)}>
                <Upload size={15} /> Import Excel
              </button>
            )}
          </>
        }
      />
      <div className="stats">
        <Stat label="Processes" value={rows.length} />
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

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search code, name, owner, system…" />
        <Select
          label="Function"
          value={fn}
          onChange={(v) => {
            setFn(v);
            setSub('');
          }}
          options={functions.map((d) => ({ value: d.code, label: `${d.number ?? ''} ${d.code} · ${d.name}`.trim() }))}
        />
        <Select
          label="Sub-function"
          value={sub}
          onChange={setSub}
          options={subs.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }))}
        />
        <Select label="Entity" value={entity} onChange={setEntity} options={labels.entities} />
        <Select
          label="Models"
          value={model}
          onChange={(v) => setModel(v as ModelFilter)}
          options={[
            { value: 'no_as_is', label: 'No approved As-Is' },
            { value: 'no_to_be', label: 'No approved To-Be' },
            { value: 'open', label: 'Has an open draft' },
            { value: 'complete', label: 'Profile complete' },
          ]}
        />
        <Select
          label="Stage"
          value={stage}
          onChange={setStage}
          options={[
            'Identify',
            'Define L3',
            'Model L4',
            'Detail L5',
            'Review and approve',
            'Execute and monitor',
            'Improve',
          ].map((x) => ({ value: x, label: x }))}
        />
        <Select
          label="Sort"
          value={sort === 'code' ? '' : sort}
          onChange={(v) => setSort((v || 'code') as SortKey)}
          options={[{ value: 'priority', label: 'Highest priority first' }]}
        />
        <span className="small muted">
          {shown.length} of {rows.length}
        </span>
      </div>

      {!shown.length ? (
        <Empty>
          <ListTree size={20} /> No process matches.{' '}
          {rows.length ? 'Clear a filter.' : 'Add processes in the Process Repository.'}
        </Empty>
      ) : (
        <div className="card card--flush">
          <table className="table table--hover index-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Process</th>
                <th>Function › Sub-function</th>
                <th>Owner / SME</th>
                <th>Entities</th>
                <th>Priority</th>
                <th>As-Is</th>
                <th>To-Be</th>
                <th className="num">L4 / L5</th>
                <th>Stage</th>
                <th>Checks</th>
                <th>Profile</th>
                <th>Updated</th>
              </tr>
            </thead>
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
                        <span title={r.function?.name}>{r.function?.code}</span>
                        <span title={r.sub_function?.name}>{r.sub_function?.name}</span>
                      </span>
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
                        <span className="muted small">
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
          </table>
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

function ImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.upload<ImportResult>('/processes/workbook/', form, dry ? { dry_run: 1 } : undefined);
      setResult(data);
      if (data.ok && !data.dry_run) {
        for (const k of ['index', 'node', 'activities', 'tasks', 'measures', 'overview'])
          qc.invalidateQueries({ queryKey: [k] });
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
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
          <button className="btn" disabled={!file || busy} onClick={() => run(true)}>
            Check only
          </button>
          <button className="btn btn--primary" disabled={!file || busy} onClick={() => run(false)}>
            <Upload size={14} /> {busy ? 'Working…' : 'Import'}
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
      <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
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
      {result && result.errors.length > 0 && (
        <div className="card card--flush import-errors">
          <table className="table">
            <thead>
              <tr>
                <th>Sheet</th>
                <th className="num">Row</th>
                <th>Problem</th>
              </tr>
            </thead>
            <tbody>
              {result.errors.map((e, i) => (
                <tr key={i}>
                  <td>{e.sheet}</td>
                  <td className="num">{e.row}</td>
                  <td className="small">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
