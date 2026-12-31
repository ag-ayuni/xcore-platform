/**
 * Process profile, activities (L4), tasks (L5), quality checks and submission — following
 * Al-Ayuni's Corporate Process Modelling Standard.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Link2, ListChecks, Pencil, Plus, Send, Trash2, XCircle, Workflow } from 'lucide-react';

import { Link } from 'react-router-dom';

import { api } from '@/api/client';
import { confirmAction } from '@/lib/feedback';
import {
  useAction,
  useL3Template,
  useLanes,
  useMeasures,
  useNodeAction,
  useReferenceNames,
  useSettings,
  useTree,
} from '@/api/hooks';
import type {
  Activity,
  Automation,
  ChangeClass,
  L3Attr,
  L3Block,
  Measure,
  Priority,
  ProcessNode,
  ProcessVersion,
  QualityCheck,
  Task,
} from '@/api/types';
import { Gauge } from '@/components/charts';
import { StepFlow } from '@/components/StepFlow';
import { useWorkflowOptions } from '@/lib/workflows';
import { Field, FormErrorSummary, maxLen, minLen, pattern, required, useForm } from '@/components/form';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, ErrorBox, Modal, Spinner, fmtDate } from '@/components/ui';
import { shown } from '@/lib/codes';

import { ClassCards } from './ClassCards';
import { MissingFields, ScoreBoard } from './finalL3';
import { percentText, scoreTone, useCriteria, useL3Labels } from './finalL3Data';

import { useModelEditorContext } from './modelEditor';
import { ACTIVITY_TYPES, toElementType, type ModelOp } from './modelOps';
import { RoleSelect } from './RoleSelect';

const AUTOMATIONS: Automation[] = ['Manual', 'Workflow', 'Assisted', 'Automated'];
// activity and task changes are written into the working model too, so the diagram reloads with them
const INVALIDATE = [
  ['activities'],
  ['tasks'],
  ['node'],
  ['index'],
  ['quality'],
  ['measures'],
  ['version'],
  ['versions'],
];
const words = (s: string) => (s.match(/[\w'’/-]+/g) ?? []).length;

// =============================================================== lifecycle
export function LifecycleStepper({ node }: { node: ProcessNode }) {
  if (!node.stage) return null;
  const { index, stages } = node.stage;
  return (
    <ol className="lifecycle-steps" aria-label="Stage">
      {stages.map((s, i) => (
        <li key={s} className={i < index ? 'is-done' : i === index ? 'is-current' : ''}>
          <span>{i < index ? <CheckCircle2 size={13} /> : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}

// =============================================================== L3 process profile
const BLOCK_TONE: Record<string, string> = {
  A: 'l0',
  B: 'l1',
  C: 'l2',
  D: 'gold',
  E: 'l3',
  F: 'l1',
  G: 'gold',
  H: 'l0',
};

function attrValue(
  node: ProcessNode,
  a: L3Attr,
  measures: Measure[],
  labels: ReturnType<typeof useL3Labels>,
  criteria: { key: string; levels: string[] }[],
): ReactNode {
  const fn = node.path.length >= 2 ? node.path[node.path.length - 2] : null;
  const sub = node.path.length >= 1 ? node.path[node.path.length - 1] : null;
  const gov = node.governance;
  if (a.key.startsWith('score_')) {
    const key = a.key.slice(6);
    const v = node.scores?.[key];
    const c = criteria.find((x) => x.key === key);
    return v ? `${v} · ${c?.levels[v - 1] ?? ''}` : '';
  }
  switch (a.key) {
    case 'previous':
    case 'next': {
      const links = node.links?.[a.key] ?? [];
      const note = a.key === 'previous' ? node.previous_note : node.next_note;
      return (
        <>
          {links.map((l) => (
            <a key={l.code} className="proc-link" href={`/library/${l.code}`}>
              <Link2 size={11} /> {l.code} {l.name}
            </a>
          ))}
          {note && <span className="small muted">{note}</span>}
        </>
      );
    }
    case 'function':
      return fn ? `${shown(fn.code)} - ${fn.name}` : '';
    case 'sub_function':
      return sub ? `${sub.code} - ${sub.name}` : '';
    case 'kpis':
    case 'slas': {
      const kind = a.key === 'kpis' ? 'KPI' : 'SLA';
      const list = measures.filter((m) => m.kind === kind);
      return list.length ? list.map((m) => `${m.name}${m.target ? ` ${m.target}` : ''}`).join(' · ') : '';
    }
    case 'entities':
      return node.entities.length ? (
        <span className="chip-list">
          {node.entities.map((e) => (
            <span key={e} className="chip is-on" title={labels.entityName[e]}>
              {labels.entity(e)}
            </span>
          ))}
        </span>
      ) : (
        ''
      );
    case 'domains':
      return node.domains.length ? node.domains.map(labels.domain).join(' · ') : '';
    case 'to_be_activities': {
      const n = node.to_be_outline.reduce((sum, g) => sum + g.steps.length, 0);
      return n ? `${n} ${n === 1 ? 'step' : 'steps'}, listed on this page` : '';
    }
    case 'in_projects':
      return node.in_projects === null ? '' : node.in_projects ? 'Yes' : 'No';
    case 'priority':
      return node.priority?.scored ? <PriorityBadge priority={node.priority} /> : '';
    case 'state':
      return gov?.state ?? '';
    case 'version':
      return gov?.version ?? '';
    case 'doc_status':
      return gov?.status ? <Badge>{gov.status}</Badge> : '';
    case 'status_date':
      return gov?.status_date ? fmtDate(gov.status_date) : '';
    case 'code':
      return <code>{node.code}</code>;
    default: {
      const v = (node as unknown as Record<string, unknown>)[a.key];
      return typeof v === 'string' ? v : '';
    }
  }
}

/** The prioritization score as a badge; while criteria are missing it says how many are scored. */
function PriorityBadge({ priority: p }: { priority: Priority }) {
  if (!p.scored) return <Badge tone="off">not scored</Badge>;
  return (
    <>
      <Badge tone={p.percent !== null ? scoreTone(p.percent) : 'off'}>{percentText(p.so_far ?? 0)}</Badge>
      {p.percent === null && (
        <span className="small muted">
          {p.scored} of {p.total} scored
        </span>
      )}
    </>
  );
}

export function L3ProfilePanel({ node, canEdit, onEdit }: { node: ProcessNode; canEdit: boolean; onEdit: () => void }) {
  const measures = useMeasures(node.code).data ?? [];
  const template = useL3Template().data;
  const criteria = useCriteria();
  const labels = useL3Labels();
  const [block, setBlock] = useState<L3Block>('A');
  // after new scores were saved, the section with the result opens
  const scores = `${node.code} ${JSON.stringify(node.scores ?? {})}`;
  const [seen, setSeen] = useState(scores);
  if (seen !== scores) {
    if (seen.split(' ')[0] === node.code) setBlock('G');
    setSeen(scores);
  }
  const p = node.profile;
  if (!p) return null;
  const current = p.blocks.find((b) => b.id === block) ?? p.blocks[0];
  const defs = Object.fromEntries((template?.attributes ?? []).map((x) => [x.key, x]));
  const attrs = p.attributes.filter((a) => a.block === current.id);
  return (
    <section className="card l3-profile">
      <div className="card__head">
        <h3>
          Process profile{' '}
          <span className="muted small">
            {p.filled} of {p.total} filled · {p.percent}%
          </span>
        </h3>
        {node.priority && (
          <button type="button" className="prio-chip" onClick={() => setBlock('G')} title="Show the ten criteria">
            Prioritization <PriorityBadge priority={node.priority} />
          </button>
        )}
        {canEdit && (
          <button className="btn btn--sm btn--primary" onClick={onEdit}>
            <Pencil size={14} /> Edit profile
          </button>
        )}
      </div>
      <MissingFields items={p.missing_required} />
      <div className="block-tabs" role="tablist" aria-label="Profile sections">
        {p.blocks.map((b) => {
          const missing = p.attributes.some((a) => a.block === b.id && a.required && !a.derived && !a.filled);
          return (
            <button
              key={b.id}
              role="tab"
              aria-selected={b.id === current.id}
              className={`block-tab block-tab--${BLOCK_TONE[b.id]} ${b.id === current.id ? 'is-on' : ''}`}
              onClick={() => setBlock(b.id)}
            >
              <span className="block-tab__id">{b.id}</span>
              {b.title}
              {b.id === 'G' && !!node.priority?.scored && (
                <span className="block-tab__percent">{percentText(node.priority.so_far ?? 0)}</span>
              )}
              {missing ? (
                <span className="block-tab__dot" title="Required fields to complete" />
              ) : (
                <CheckCircle2 size={13} className="q-ok" />
              )}
            </button>
          );
        })}
      </div>
      <div className={`l3-block l3-block--${BLOCK_TONE[current.id]}`}>
        {current.id === 'G' ? (
          <ScoreBoard scores={node.scores ?? {}} priority={node.priority} />
        ) : (
          <dl className="l3-attrs">
            {attrs.map((a) => {
              const v = attrValue(node, a, measures, labels, criteria);
              const cls = a.derived ? 'l3-attr--derived' : a.filled ? '' : a.required ? 'is-missing' : 'is-empty';
              return (
                <div key={a.key} className={`l3-attr ${cls}`}>
                  <dt
                    title={defs[a.key]?.definition}
                    data-tag={a.key === 'function' || a.key === 'sub_function' ? 'from the index' : 'calculated'}
                  >
                    {a.label}
                    {a.required && !a.derived && <b className="req">*</b>}
                    {!a.required && <span className="muted small"> · recommended</span>}
                  </dt>
                  <dd>{a.filled && v !== '' ? v : a.derived ? '—' : a.required ? 'To complete' : '—'}</dd>
                </div>
              );
            })}
          </dl>
        )}
        {current.id === 'D' && <MeasuresPanel node={node} canEdit={canEdit} />}
        {current.id === 'H' && (
          <p className="small muted">
            State, Version, Status and Last Status Date follow the current model version (Versions tab) — they are not
            typed in.
          </p>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- KPIs & SLAs
const MEASURES: Column<Measure>[] = [
  { id: 'type', label: 'Type', sort: (m) => m.kind },
  { id: 'name', label: 'Name', sort: (m) => m.name },
  { id: 'target', label: 'Target', sort: (m) => m.target },
  { id: 'source', label: 'Data source', sort: (m) => m.data_source },
  { id: 'frequency', label: 'Frequency', sort: (m) => m.frequency },
];

export function MeasuresPanel({ node, canEdit }: { node: ProcessNode; canEdit: boolean }) {
  const q = useMeasures(node.code);
  const [edit, setEdit] = useState<Partial<Measure> | null>(null);
  const del = useAction((m: Measure) => api.del(`/processes/measures/${m.id}/`), INVALIDATE, {
    done: (_, m) => ({ title: `${m.kind} deleted`, text: `“${m.name}” is no longer measured for ${node.code}.` }),
    failed: (m) => `The ${m.kind} was not deleted`,
  });
  const askDelete = async (m: Measure) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Delete this ${m.kind}?`,
      text: `“${m.name}” and its target are removed from ${node.code}. This cannot be undone.`,
      confirm: `Delete ${m.kind}`,
    });
    if (yes) del.mutate(m);
  };
  const rows = q.data ?? [];
  const table = useTable('measures', rows, canEdit ? [...MEASURES, { id: 'actions', label: '' }] : MEASURES);
  return (
    <div className="measures">
      <div className="card__head">
        <h4>KPIs &amp; SLAs</h4>
        {canEdit && (
          <div className="row-gap">
            <button className="btn btn--sm" onClick={() => setEdit({ kind: 'KPI' })}>
              <Plus size={13} /> KPI
            </button>
            <button className="btn btn--sm btn--ghost" onClick={() => setEdit({ kind: 'SLA' })}>
              <Plus size={13} /> SLA
            </button>
          </div>
        )}
      </div>
      {rows.length ? (
        <DataTable table={table}>
          <tbody>
            {table.rows.map((m) => (
              <tr key={m.id}>
                <td>
                  <Badge tone={m.kind === 'KPI' ? 'info' : 'muted'}>{m.kind}</Badge>
                </td>
                <td>
                  <strong>{m.name}</strong>
                  {m.kpi && (
                    <div className="small">
                      <Link to={`/kpis/${m.kpi}`}>{m.kpi} · figures per period</Link>
                    </div>
                  )}
                </td>
                <td>
                  {m.target}{' '}
                  {m.unit && !m.target.trim().toLowerCase().endsWith(m.unit.trim().toLowerCase()) && (
                    <span className="muted small">{m.unit}</span>
                  )}
                </td>
                <td className="small">{m.data_source || '—'}</td>
                <td className="small">{m.frequency || '—'}</td>
                {canEdit && (
                  <td className="row-actions">
                    <button className="icon-btn" aria-label="Edit" onClick={() => setEdit(m)}>
                      <Pencil size={14} />
                    </button>
                    <button className="icon-btn" aria-label="Delete" onClick={() => void askDelete(m)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : (
        <p className="small muted">
          No KPI or SLA yet — add at least one KPI with its target value (SLA is recommended).
        </p>
      )}
      {edit && <MeasureForm node={node} measure={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function MeasureForm({
  node,
  measure,
  onClose,
}: {
  node: ProcessNode;
  measure: Partial<Measure>;
  onClose: () => void;
}) {
  const freqs = useReferenceNames('frequency');
  const isKpi = (k: string) => k === 'KPI';
  const f = useForm(
    {
      kind: measure.kind ?? 'KPI',
      name: measure.name ?? '',
      target: measure.target ?? '',
      unit: measure.unit ?? '',
      data_source: measure.data_source ?? '',
      frequency: measure.frequency ?? '',
    },
    {
      name: [required(), minLen(3), maxLen(200)],
      target: [(v, all) => (isKpi(all.kind) && !String(v).trim() ? 'A KPI needs a target.' : null)],
    },
  );
  const save = useAction(
    () =>
      measure.id
        ? api.patch(`/processes/measures/${measure.id}/`, f.values)
        : api.post('/processes/measures/', { ...f.values, process: node.id }),
    INVALIDATE,
    {
      done: () => ({
        title: `${f.values.kind} ${measure.id ? 'updated' : 'added'}`,
        text: `“${f.values.name}” · ${node.code}`,
      }),
      failed: `The ${f.values.kind} was not saved`,
    },
  );
  return (
    <Modal
      title={`${measure.id ? 'Edit' : 'New'} ${f.values.kind}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={save.isPending}
            aria-busy={save.isPending}
            onClick={() => f.check() && save.mutate(undefined, { onSuccess: onClose, onError: f.applyServer })}
          >
            Save
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={save.error} />
      <div className="form-grid">
        <Field label="Type" required>
          <select {...f.bind('kind')}>
            <option value="KPI">KPI</option>
            <option value="SLA">SLA</option>
          </select>
        </Field>
        <Field label="Name" required error={f.errors.name} span={2}>
          <input {...f.bind('name')} placeholder="e.g. RFx cycle time" />
        </Field>
        <Field label="Target" required={isKpi(f.values.kind)} error={f.errors.target}>
          <input {...f.bind('target')} placeholder="e.g. ≤ 6 working days" />
        </Field>
        <Field label="Unit">
          <input {...f.bind('unit')} placeholder="days, %, …" />
        </Field>
        <Field label="Frequency">
          <select {...f.bind('frequency')}>
            <option value="">—</option>
            {freqs.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Data source" span={3} hint="The system or report the value comes from (recommended)">
          <input {...f.bind('data_source')} />
        </Field>
      </div>
    </Modal>
  );
}

// =============================================================== L4 activities + L5 tasks
export function ActivityForm({
  activity,
  node,
  onClose,
}: {
  activity: Activity;
  node: ProcessNode;
  onClose: () => void;
}) {
  const systems = useReferenceNames('system');
  const editor = useModelEditorContext();
  const lanes = (useLanes(activity.process_code).data ?? []).filter((l) => l.in_model).map((l) => l.name);
  const structural = !!editor?.canChange && !activity.parent_task;
  const elType = toElementType(activity.bpmn_type);
  const typeKnown = ACTIVITY_TYPES.some((t) => t.type === elType);
  const [ident, setIdent] = useState({ name: activity.name, lane: activity.lane, type: elType });
  const [identErr, setIdentErr] = useState<unknown>(null);
  const tree = useTree();
  const processes = (tree.data ?? []).filter((n) => n.level === 3 && n.code !== node.code);
  const f = useForm(
    {
      description: activity.description,
      system: activity.system,
      automation: activity.automation as string,
      traceable: activity.traceable,
      data_in: activity.data_in,
      data_out: activity.data_out,
      sla: activity.sla,
      control_point: activity.control_point,
      decision_point: activity.decision_point,
      decision_exits: activity.decision_exits,
      handoff_to: activity.handoff_to ?? '',
    },
    {
      description: [maxLen(2000)],
      system: [
        (v, all) =>
          !String(v ?? '').trim() && ['Assisted', 'Automated'].includes(all.automation)
            ? 'Name the system that runs this activity.'
            : null,
        maxLen(120),
      ],
      control_point: [pattern(/^$|^\s*control:/i, 'Start with "Control:" + what is verified.'), maxLen(250)],
      decision_point: [pattern(/^$|\?\s*$/, 'Write the decision as a question ending with “?”.'), maxLen(250)],
      decision_exits: [
        (v, all) =>
          String(all.decision_point).trim() && !String(v).trim() ? 'Name the exits, e.g. Yes → 05; No → 07.' : null,
      ],
    },
  );
  const save = useAction(
    async () => {
      setIdentErr(null);
      const ops: ModelOp[] = [];
      const name = ident.name.trim();
      if (structural) {
        if (!name) throw new Error('The activity needs a name.');
        if (name !== activity.name) ops.push({ op: 'renameActivity', id: activity.task_id, name });
        if (ident.lane && ident.lane !== activity.lane)
          ops.push({ op: 'setActivityRole', id: activity.task_id, role: ident.lane });
        if (typeKnown && ident.type !== elType)
          ops.push({ op: 'setActivityType', id: activity.task_id, type: ident.type });
        if (ops.length) await editor!.apply(ops);
      }
      return api.patch(`/processes/activities/${activity.id}/`, {
        ...f.values,
        handoff_to: f.values.handoff_to || null,
      });
    },
    INVALIDATE,
    {
      done: () => ({
        key: 'builder',
        title: 'Activity saved',
        text: `${activity.sequence} · ${ident.name.trim() || activity.name}`,
      }),
      failed: 'The activity was not saved',
    },
  );
  return (
    <Modal
      wide
      title={
        <span>
          L4 activity {activity.sequence} · {activity.name}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={save.isPending}
            aria-busy={save.isPending}
            onClick={() => f.check() && save.mutate(undefined, { onSuccess: onClose, onError: f.applyServer })}
          >
            Save
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={save.error} />
      <fieldset className="ident">
        <legend>
          <Workflow size={14} /> In the model
          <span className="small muted">
            {structural
              ? ' — changing these updates the BPMN diagram of the draft'
              : editor?.needsDraft
                ? ' — start a new draft to change them'
                : activity.parent_task
                  ? ` — inside the sub-process “${activity.parent_name}”: change them on the diagram`
                  : ' — read only'}
          </span>
        </legend>
        <div className="form-grid">
          <Field label="Activity name" span={2} hint="Verb + object, e.g. Approve purchase order">
            <input
              value={ident.name}
              onChange={(e) => setIdent({ ...ident, name: e.target.value })}
              maxLength={250}
              disabled={!structural}
            />
          </Field>
          <Field label="Type" hint={ACTIVITY_TYPES.find((t) => t.type === ident.type)?.hint}>
            {typeKnown ? (
              <select
                value={ident.type}
                onChange={(e) => setIdent({ ...ident, type: e.target.value })}
                disabled={!structural || activity.bpmn_type === 'subProcess'}
              >
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
            ) : (
              <input value={activity.bpmn_type} disabled />
            )}
          </Field>
          <Field label="Role (swimlane)" span={3} hint="One role per activity — the activity moves into its swimlane">
            <RoleSelect
              value={ident.lane}
              roles={ident.lane && !lanes.includes(ident.lane) ? [...lanes, ident.lane] : lanes}
              disabled={!structural}
              onChange={(r) => setIdent({ ...ident, lane: r })}
            />
          </Field>
        </div>
        <ErrorBox error={identErr} />
      </fieldset>
      <h4 className="form-subhead">Details</h4>
      <div className="form-grid">
        <Field
          label="Activity description"
          span={3}
          error={f.errors.description}
          hint="HOW the work flows between roles"
        >
          <textarea {...f.bind('description')} rows={2} />
        </Field>
        <Field label="Input" hint="Should match the previous activity's output">
          <input {...f.bind('data_in')} maxLength={250} />
        </Field>
        <Field label="Output" hint="What is passed on">
          <input {...f.bind('data_out')} maxLength={250} />
        </Field>
        <Field label="SLA" hint="e.g. ≤ 1 working day">
          <input {...f.bind('sla')} maxLength={120} />
        </Field>
        <Field
          label="System"
          required={['Assisted', 'Automated'].includes(f.values.automation)}
          error={f.errors.system}
        >
          <input {...f.bind('system')} list="ref-systems" maxLength={120} />
          <datalist id="ref-systems">
            {systems.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field
          label="Automation"
          hint={activity.automation_locked ? `Fixed by the BPMN ${activity.bpmn_type}.` : undefined}
        >
          <select {...f.bind('automation')} disabled={activity.automation_locked}>
            {AUTOMATIONS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <label className="check" style={{ marginTop: 22 }}>
          <input type="checkbox" checked={f.values.traceable} onChange={(e) => f.set('traceable', e.target.checked)} />
          <span>Traceable — leaves a timestamp in a system</span>
        </label>
        <Field
          label="Control point"
          span={3}
          error={f.errors.control_point}
          hint='"Control:" + what is verified, e.g. Control: rate matches approved SCR. Link a risk to this activity on the Risks tab.'
        >
          <input {...f.bind('control_point')} placeholder="Control: …" />
        </Field>
        <Field
          label="Decision point"
          span={2}
          error={f.errors.decision_point}
          hint="A question ending with ?, e.g. Is amount within authority?"
        >
          <input {...f.bind('decision_point')} placeholder="Is …?" />
        </Field>
        <Field label="Decision exits" error={f.errors.decision_exits} hint="e.g. Yes → 05; No → 07">
          <input {...f.bind('decision_exits')} />
        </Field>
        <Field label="Hand-off to process" span={3} hint="Hand-offs to another process are links, not copies">
          <select {...f.bind('handoff_to')}>
            <option value="">— none —</option>
            {processes.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

export function TaskForm({
  activity,
  task,
  onClose,
}: {
  activity: Activity;
  task: Partial<Task>;
  onClose: () => void;
}) {
  const cfg = useSettings().data?.settings.standard;
  const freqs = useReferenceNames('frequency');
  const lanes = useLanes(activity.process_code).data ?? [];
  const maxWords = cfg?.task_max_words ?? 25;
  const forbidden = (cfg?.forbidden_task_starts ?? 'Click, Scroll')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const f = useForm(
    {
      order: String(task.order ?? 1),
      description: task.description ?? '',
      performer: task.performer ?? '',
      system_screen: task.system_screen ?? '',
      transaction: task.transaction ?? '',
      form_used: task.form_used ?? '',
      validation_rules: task.validation_rules ?? '',
      evidence_retained: task.evidence_retained ?? '',
      escalation_rule: task.escalation_rule ?? '',
      frequency: task.frequency ?? '',
      is_control: task.is_control ?? false,
      may_wait: task.may_wait ?? false,
      bpmn_type: task.bpmn_type ?? '',
    },
    {
      order: [required(), pattern(/^\d{1,2}$/, '1–99')],
      description: [
        required('Describe the task: imperative verb + object + qualifier.'),
        minLen(5),
        (v) => (words(String(v)) > maxWords ? `Up to ${maxWords} words — one action per task.` : null),
        (v) => {
          const low = String(v).trim().toLowerCase();
          const bad = forbidden.find((b) => low.startsWith(b));
          return bad ? `Describe the work, not the screen (don't start with "${bad}").` : null;
        },
      ],
      performer: [required('One performer (role).')],
      system_screen: [required('One system / screen.')],
      evidence_retained: [
        (v, all) => (all.is_control && !String(v).trim() ? 'Name the evidence for a control task.' : null),
      ],
      escalation_rule: [
        (v, all) => (all.may_wait && !String(v).trim() ? 'Give an escalation rule where someone can wait.' : null),
      ],
    },
  );
  const save = useAction(
    () => {
      const body = { ...f.values, order: Number(f.values.order), activity: activity.id };
      return task.id ? api.patch(`/processes/tasks/${task.id}/`, body) : api.post('/processes/tasks/', body);
    },
    INVALIDATE,
    {
      done: () => ({
        key: `tasks-${activity.id}`,
        title: task.id ? 'Task saved' : 'Task added',
        text: `“${f.values.description}” · ${activity.sequence} ${activity.name}`,
      }),
      failed: 'The task was not saved',
    },
  );
  const n = words(f.values.description);
  return (
    <Modal
      wide
      title={`${task.id ? 'Edit' : 'New'} L5 task · ${activity.sequence}.${String(f.values.order).padStart(2, '0')}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={save.isPending}
            aria-busy={save.isPending}
            onClick={() => f.check() && save.mutate(undefined, { onSuccess: onClose, onError: f.applyServer })}
          >
            Save task
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={save.error} />
      <div className="form-grid">
        <Field label="Task sequence" required error={f.errors.order} hint={`${activity.sequence}.NN`}>
          <input {...f.bind('order')} inputMode="numeric" maxLength={2} />
        </Field>
        <Field
          label="Task description"
          required
          span={2}
          error={f.errors.description}
          hint={`Imperative verb + object + qualifier · ${n}/${maxWords} words — e.g. Enter agreed rate in SCA form`}
        >
          <input {...f.bind('description')} maxLength={300} autoFocus />
        </Field>
        <Field
          label="Performer (role)"
          required
          error={f.errors.performer}
          hint="One role — the swimlane of the task in the L5 diagram"
        >
          <RoleSelect
            value={f.values.performer}
            roles={lanes.filter((l) => l.in_model).map((l) => l.name)}
            placeholder="Choose the role that performs it…"
            onChange={(r) => f.set('performer', r)}
          />
        </Field>
        <Field label="System screen" required error={f.errors.system_screen} hint="System > menu > screen">
          <input {...f.bind('system_screen')} maxLength={200} />
        </Field>
        <Field label="Task type" hint="How the task is drawn in the L5 diagram of the activity">
          <select {...f.bind('bpmn_type')}>
            <option value="">Same as the activity</option>
            {ACTIVITY_TYPES.filter((t) => t.type !== 'bpmn:CallActivity').map((t) => (
              <option key={t.type} value={t.type.charAt(5).toLowerCase() + t.type.slice(6)}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Frequency">
          <select {...f.bind('frequency')}>
            <option value="">—</option>
            {freqs.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Transaction">
          <input {...f.bind('transaction')} maxLength={150} />
        </Field>
        <Field label="Form used">
          <input {...f.bind('form_used')} maxLength={150} />
        </Field>
        <Field
          label="Validation rules"
          span={3}
          hint="State each business rule once, one per line — e.g. Rate equals approved SCR rate; else block"
        >
          <textarea {...f.bind('validation_rules')} rows={2} />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={f.values.is_control}
            onChange={(e) => f.set('is_control', e.target.checked)}
          />
          <span>
            <strong>Control task</strong> — evidence must be named
          </span>
        </label>
        <Field label="Evidence retained" span={2} required={f.values.is_control} error={f.errors.evidence_retained}>
          <input {...f.bind('evidence_retained')} maxLength={250} placeholder="e.g. Record with audit trail" />
        </Field>
        <label className="check">
          <input type="checkbox" checked={f.values.may_wait} onChange={(e) => f.set('may_wait', e.target.checked)} />
          <span>
            <strong>Someone may wait</strong> — escalation needed
          </span>
        </label>
        <Field label="Escalation rule" span={2} required={f.values.may_wait} error={f.errors.escalation_rule}>
          <input
            {...f.bind('escalation_rule')}
            maxLength={250}
            placeholder="e.g. Remind after 2 days; escalate to the manager after 4"
          />
        </Field>
      </div>
    </Modal>
  );
}

// =============================================================== checks
const LEVELS: { id: NonNullable<QualityCheck['level']>; title: string; hint: string }[] = [
  { id: 'L3', title: 'L3 process', hint: 'WHAT we do and WHY — one outcome, one owner' },
  { id: 'L4', title: 'L4 activities', hint: 'HOW the work flows between roles' },
  { id: 'L5', title: 'L5 tasks', hint: 'HOW one person does it' },
  { id: 'Model', title: 'Model & governance', hint: 'BPMN lanes, approvals, segregation of duties' },
];

export function QualityTab({ node }: { node: ProcessNode }) {
  const { data, isLoading } = useNodeAction<QualityCheck[]>(node.code, 'quality');
  const enforce = useSettings().data?.settings.standard.enforce_on_submit ?? true;
  const checks = useMemo(() => data ?? [], [data]);
  if (isLoading) return <Loading shape="stats" label="Checking the process…" />;
  const passed = checks.filter((c) => c.ok).length;
  const score = checks.length ? Math.round((passed / checks.length) * 100) : 0;
  const blocking = checks.filter((c) => c.required && !c.ok);
  return (
    <section className="quality">
      <div className="quality__top">
        <div className="card quality__gauge">
          <Gauge value={score} label="Quality score" size={200} />
          <div className="quality__verdict">
            <Badge tone={blocking.length ? 'bad' : score >= 90 ? 'ok' : 'warn'}>
              {blocking.length ? `${blocking.length} required check(s) failing` : 'Ready to submit'}
            </Badge>
            <span className="muted small">
              {passed} of {checks.length} checks passed
              {enforce && blocking.length ? ' · fix the required ones to submit' : ''}
            </span>
          </div>
        </div>
        <div className="card quality__groups">
          <h3>By level</h3>
          {LEVELS.map((g) => {
            const items = checks.filter((c) => (c.level ?? 'Model') === g.id);
            const ok = items.filter((c) => c.ok).length;
            const pct = items.length ? Math.round((ok / items.length) * 100) : 100;
            return (
              <div key={g.id} className="qgroup">
                <span className="qgroup__name">{g.title}</span>
                <div className="qgroup__track">
                  <span
                    style={{
                      width: `${pct}%`,
                      background: pct === 100 ? 'var(--ok)' : pct >= 50 ? 'var(--warn)' : 'var(--bad)',
                    }}
                  />
                </div>
                <span className="qgroup__val">
                  {ok}/{items.length}
                </span>
              </div>
            );
          })}
          <p className="small muted">
            <ListChecks size={12} /> Required checks must pass before the process can be submitted for approval.
          </p>
        </div>
      </div>
      {LEVELS.map((g) => {
        const items = checks.filter((c) => (c.level ?? 'Model') === g.id);
        if (!items.length) return null;
        return (
          <div key={g.id} className="check-level">
            <h4>
              {g.title} <span className="small muted">— {g.hint}</span>
            </h4>
            <div className="check-grid">
              {items.map((c) => (
                <div className={`check-card ${c.ok ? 'is-ok' : c.required ? 'is-bad' : 'is-warn'}`} key={c.id}>
                  {c.ok ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
                  <div>
                    <div className="check-card__label">
                      {c.label} {!c.required && <span className="tag-advice">advice</span>}
                    </div>
                    {c.detail && <div className="small muted">{c.detail}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

// =============================================================== submit with change class
export function SubmitDialog({
  version,
  onClose,
  onDone,
}: {
  version: ProcessVersion;
  onClose: () => void;
  onDone: () => void;
}) {
  const cfg = useSettings().data?.settings.approvals;
  const [cls, setCls] = useState<ChangeClass>(cfg?.default_change_class ?? 'major');
  const [comment, setComment] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const flows = useWorkflowOptions(version.id, cls);
  const options = flows.data?.options ?? [];
  const flow = options.find((o) => o.id === picked) ?? options[0];
  const submit = useAction(
    () =>
      api.post(`/processes/versions/${version.id}/submit/`, { change_class: cls, comment, workflow: flow?.id ?? null }),
    [['versions'], ['version'], ['approvals'], ['node'], ['overview'], ['index']],
    {
      done: {
        title: 'Submitted for approval',
        text: `${version.kind} v${version.version} is with the approvers now. It is read only until they decide.`,
        link: { label: 'Follow it in Approvals', to: '/approvals?tab=mine' },
      },
      failed: 'The model was not submitted',
    },
  );
  const err = submit.error as (Error & { details?: { checks?: QualityCheck[] } }) | null;
  return (
    <Modal
      wide
      title={`Submit ${version.kind} v${version.version} for approval`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={submit.isPending || !flow || !!flow.blocked}
            aria-busy={submit.isPending}
            onClick={() => submit.mutate(undefined, { onSuccess: onDone })}
          >
            <Send size={14} /> Submit
          </button>
        </>
      }
    >
      <p className="small muted">Choose the change class, then the workflow the model goes through.</p>
      <ClassCards value={cls} onPick={setCls} />
      <ErrorBox error={flows.error} />
      {flows.isLoading && <Spinner label="Finding the workflows…" />}
      {options.length > 1 && (
        <Field label="Approval workflow">
          <select value={flow?.id ?? ''} onChange={(e) => setPicked(Number(e.target.value))}>
            {options.map((o, i) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {i === 0 ? ' (proposed)' : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      {flow && (
        <div className="wf-choice">
          <div>
            <strong>{flow.name}</strong>
            {flow.description && <span className="small muted"> {flow.description}</span>}
          </div>
          <StepFlow steps={flow.steps} />
          {flow.blocked && (
            <div className="alert alert--warn small">
              {options.length > 1 ? 'Choose another workflow, or ask an administrator.' : 'Ask an administrator.'}
            </div>
          )}
        </div>
      )}
      <Field label="Comment for the approvers">
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={1000} />
      </Field>
      {!err?.details?.checks && <ErrorBox error={submit.error} />}
      {err?.details?.checks && (
        <ul className="small blocking-list">
          <li className="blocking-list__head">Fix these modelling-standard checks first (Quality tab):</li>
          {err.details.checks.map((c) => (
            <li key={c.id}>
              <XCircle size={12} /> <strong>{c.level}</strong> {c.label}{' '}
              {c.detail && <span className="muted">({c.detail})</span>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
