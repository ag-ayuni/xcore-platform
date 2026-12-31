/** System settings → Approvals: the approval workflows, their steps, and where each is used. */
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Star, Trash2, X } from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useApi, useTree } from '@/api/hooks';
import type { ChangeClass, PlannedStep, Workflow, WorkflowLevel, WorkflowPerson, WorkflowStep } from '@/api/types';
import { ChipSelect, Field, serverFieldErrors, Toggle } from '@/components/form';
import { StepFlow } from '@/components/StepFlow';
import { Loading } from '@/components/Loading';
import { Badge, ErrorBox, Modal } from '@/components/ui';
import { confirmAction, formAdded, formRemove, notify } from '@/lib/feedback';
import { CLASS_NAME, LEVEL_HINT, LEVEL_NAME, stepTitle, useWorkflows } from '@/lib/workflows';
import { shown } from '@/lib/codes';

type Draft = Omit<Workflow, 'id' | 'pending'> & { id?: number };
/** The button that saves the form. */
const SAVE = 'Save workflow';

const REFRESH = [['workflows'], ['workflow-options'], ['approvals']];
const LEVELS = Object.keys(LEVEL_NAME) as WorkflowLevel[];
const emptyStep = (level: WorkflowLevel): WorkflowStep => ({
  level,
  name: '',
  people: [],
  rule: 'one',
  due_days: null,
});

/** “Major changes · To-Be · SCM” — when the workflow is offered. */
function usedFor(w: Workflow): string {
  const parts = [
    w.change_classes.length
      ? `${w.change_classes.map((c) => CLASS_NAME[c].toLowerCase()).join(', ')} changes`
      : 'every change class',
    w.kinds.length ? `${w.kinds.join(', ')} models` : '',
    w.nodes.length ? `only in ${w.nodes.join(', ')}` : 'the whole library',
  ];
  const text = parts.filter(Boolean).join(' · ');
  return text[0].toUpperCase() + text.slice(1);
}

export default function WorkflowSettings() {
  const q = useWorkflows();
  const people = useApi<WorkflowPerson[]>(['workflow-people'], '/governance/workflows/people/');
  const [edit, setEdit] = useState<Draft | null>(null);
  const patch = useAction(
    ({ w, body }: { w: Workflow; body: Partial<Workflow>; text: string }) =>
      api.patch(`/governance/workflows/${w.id}/`, body),
    REFRESH,
    { done: (_r, v) => ({ title: 'Workflow changed', text: v.text }), failed: 'The workflow was not changed' },
  );
  const remove = useAction((w: Workflow) => api.del(`/governance/workflows/${w.id}/`), REFRESH, {
    done: (_r, w) => ({ title: 'Workflow deleted', text: `“${w.name}” can no longer be chosen.` }),
    failed: 'The workflow was not deleted',
  });
  const names = new Map((people.data ?? []).map((p) => [p.id, p.name]));

  const askRemove = async (w: Workflow) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Delete “${w.name}”?`,
      text: w.pending
        ? `${w.pending} ${w.pending === 1 ? 'request is' : 'requests are'} under way with it and will finish as started. New submissions can no longer use it.`
        : 'New submissions can no longer use it. Past approvals keep their record.',
      confirm: 'Delete',
    });
    if (yes) remove.mutate(w);
  };
  const askDefault = async (w: Workflow) => {
    const yes = await confirmAction({
      title: `Make “${w.name}” the default?`,
      text: 'The default is used when no other workflow fits a submission.',
      confirm: 'Make default',
    });
    if (yes) patch.mutate({ w, body: { is_default: true }, text: `“${w.name}” is the default now.` });
  };

  return (
    <section className="card settings-card">
      <div className="wf-head">
        <div>
          <h3>Approval workflows</h3>
          <p className="small muted">
            Each workflow is a list of steps. When a model is submitted, the workflows that fit its change class and its
            place in the library are offered. Workflows set for a function, sub-function or process replace the general
            ones there. Changes are saved at once and apply to new submissions.
          </p>
        </div>
        <button
          className="btn btn--primary"
          onClick={() =>
            setEdit({
              name: '',
              description: '',
              steps: [emptyStep('sub_function')],
              change_classes: [],
              kinds: [],
              nodes: [],
              is_active: true,
              is_default: false,
              order: Math.max(0, ...(q.data ?? []).map((w) => w.order)) + 10,
            })
          }
        >
          <Plus size={15} /> New workflow
        </button>
      </div>
      <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      {q.isLoading && <Loading shape="list" rows={3} label="Loading the workflows…" />}
      <ul className="wf-list">
        {(q.data ?? []).map((w) => (
          <li key={w.id} className={w.is_active ? '' : 'is-off'}>
            <div className="wf-list__top">
              <strong>{w.name}</strong>
              {w.is_default && <Badge tone="ok">Default</Badge>}
              {!w.is_active && <Badge tone="off">Switched off</Badge>}
              {w.pending > 0 && <span className="small muted">{w.pending} under way</span>}
              <span className="wf-list__actions">
                {!w.is_default && w.is_active && (
                  <button className="btn btn--ghost btn--sm" onClick={() => void askDefault(w)}>
                    <Star size={13} /> Make default
                  </button>
                )}
                <button className="btn btn--ghost btn--sm" onClick={() => setEdit(structuredClone(w))}>
                  <Pencil size={13} /> Edit
                </button>
                <button
                  className="icon-btn icon-btn--sm"
                  aria-label={`Copy ${w.name}`}
                  title="Copy"
                  onClick={() =>
                    setEdit({ ...structuredClone(w), id: undefined, name: `${w.name} (copy)`, is_default: false })
                  }
                >
                  <Copy size={14} />
                </button>
                <button
                  className="icon-btn icon-btn--sm"
                  aria-label={`Delete ${w.name}`}
                  title={w.is_default ? 'Make another workflow the default first' : 'Delete'}
                  disabled={w.is_default}
                  onClick={() => void askRemove(w)}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </div>
            {w.description && <div className="small muted">{w.description}</div>}
            <ol className="wf-steps">
              {w.steps.map((s, i) => (
                <li key={i} title={LEVEL_HINT[s.level]}>
                  <b>{i + 1}</b> {stepTitle(s)}
                  {s.level === 'people' && (
                    <span className="muted">
                      {' '}
                      ({s.rule === 'all' && s.people.length > 1 ? 'all of ' : ''}
                      {s.people.map((p) => names.get(p) ?? 'former user').join(', ')})
                    </span>
                  )}
                </li>
              ))}
            </ol>
            <div className="small">{usedFor(w)}</div>
          </li>
        ))}
      </ul>
      {edit && <WorkflowEditor start={edit} people={people.data ?? []} onClose={() => setEdit(null)} />}
    </section>
  );
}

function WorkflowEditor({ start, people, onClose }: { start: Draft; people: WorkflowPerson[]; onClose: () => void }) {
  const [w, setW] = useState<Draft>(start);
  const [proc, setProc] = useState('');
  const tree = useTree();
  const nodes = tree.data ?? [];
  const up = (patch: Partial<Draft>) => setW((p) => ({ ...p, ...patch }));
  const setStep = (i: number, patch: Partial<WorkflowStep>) =>
    up({ steps: w.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => {
    const steps = [...w.steps];
    [steps[i], steps[i + d]] = [steps[i + d], steps[i]];
    up({ steps });
  };
  const save = useAction(
    () => (w.id ? api.patch(`/governance/workflows/${w.id}/`, w) : api.post('/governance/workflows/', w)),
    REFRESH,
    {
      done: { title: 'Workflow saved', text: `“${w.name}” applies to new submissions from now on.` },
      failed: 'The workflow was not saved',
    },
  );
  const errs = serverFieldErrors(save.error);
  const used = new Set(w.steps.map((s) => s.level));
  const free = LEVELS.filter((l) => l === 'people' || !used.has(l));
  const problem = !w.name.trim()
    ? 'Give the workflow a name.'
    : !w.steps.length
      ? 'Add at least one step.'
      : w.steps.some((s) => s.level === 'people' && !s.people.length)
        ? 'Name at least one person in each “Named people” step.'
        : '';
  const dirty = JSON.stringify(w) !== JSON.stringify(start);
  const close = async () => {
    if (
      dirty &&
      !(await confirmAction({
        tone: 'danger',
        title: 'Close without saving?',
        text: 'Your changes to this workflow are lost.',
        confirm: 'Close without saving',
        cancel: 'Keep editing',
      }))
    )
      return;
    onClose();
  };
  const [tried, setTried] = useState<PlannedStep[] | null>(null);
  const tryIt = useAction(
    (code: string) =>
      api.post<{ steps: PlannedStep[] }>('/governance/workflows/preview/', { process: code, steps: w.steps }),
    [],
    {
      done: (r) => {
        setTried(r.steps);
        return null;
      },
      failed: 'The workflow could not be tried',
    },
  );

  return (
    <Modal
      wide
      title={w.id ? `Edit “${start.name}”` : 'New workflow'}
      onClose={() => void close()}
      footer={
        <>
          {problem && <span className="small muted wf-problem">{problem}</span>}
          <button className="btn btn--ghost" onClick={() => void close()}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={!!problem || save.isPending || !dirty}
            aria-busy={save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {save.isPending ? 'Saving…' : 'Save workflow'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Name" error={errs.name}>
          <input value={w.name} maxLength={120} autoFocus onChange={(e) => up({ name: e.target.value })} />
        </Field>
        <Field label="Description">
          <input value={w.description} maxLength={300} onChange={(e) => up({ description: e.target.value })} />
        </Field>
      </div>

      <h4>Steps</h4>
      <ol className="wf-edit">
        {w.steps.map((s, i) => (
          <li key={i}>
            <span className="chain-builder__n">{i + 1}</span>
            <div className="wf-edit__body">
              <div className="wf-edit__row">
                <label className="field">
                  <span>Who decides</span>
                  <select
                    value={s.level}
                    onChange={(e) =>
                      setStep(i, { level: e.target.value as WorkflowLevel, people: [], rule: 'one' as const })
                    }
                  >
                    {LEVELS.filter((l) => l === s.level || free.includes(l)).map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_NAME[l]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Step name (optional)</span>
                  <input
                    value={s.name}
                    maxLength={120}
                    placeholder="e.g. Quality review"
                    onChange={(e) => setStep(i, { name: e.target.value })}
                  />
                </label>
                <label className="field wf-edit__days">
                  <span>Days allowed</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={s.due_days ?? ''}
                    placeholder="General"
                    onChange={(e) => setStep(i, { due_days: e.target.value ? Number(e.target.value) : null })}
                  />
                </label>
              </div>
              {s.level === 'people' ? (
                <PeoplePicker step={s} people={people} onChange={(patch) => setStep(i, patch)} />
              ) : (
                <span className="small muted">{LEVEL_HINT[s.level]}</span>
              )}
            </div>
            <span className="wf-edit__tools">
              <button
                className="icon-btn icon-btn--sm"
                disabled={i === 0}
                aria-label="Move up"
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={14} />
              </button>
              <button
                className="icon-btn icon-btn--sm"
                disabled={i === w.steps.length - 1}
                aria-label="Move down"
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={14} />
              </button>
              <button
                className="icon-btn icon-btn--sm"
                disabled={w.steps.length === 1}
                aria-label="Remove step"
                onClick={() =>
                  void formRemove({ what: 'Step', name: `Step ${i + 1}`, save: SAVE }, () =>
                    up({ steps: w.steps.filter((_, k) => k !== i) }),
                  )
                }
              >
                <X size={14} />
              </button>
            </span>
          </li>
        ))}
      </ol>
      {errs.steps && <div className="small field__error">{errs.steps}</div>}
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        disabled={w.steps.length >= 10}
        onClick={() => {
          up({ steps: [...w.steps, emptyStep(free[0])] });
          formAdded('Step', SAVE);
        }}
      >
        <Plus size={13} /> Add a step
      </button>

      <h4>When it is offered</h4>
      <div className="wf-when">
        <div className="field">
          <span>Change classes (none = every class)</span>
          <ChipSelect
            options={Object.entries(CLASS_NAME).map(([value, label]) => ({ value, label }))}
            value={w.change_classes}
            onChange={(v) => up({ change_classes: v as ChangeClass[] })}
          />
        </div>
        <div className="field">
          <span>Models (none = both)</span>
          <ChipSelect
            options={['As-Is', 'To-Be'].map((v) => ({ value: v, label: v }))}
            value={w.kinds}
            onChange={(v) => up({ kinds: v as Workflow['kinds'] })}
          />
        </div>
        <div className="field">
          <span>Functions, sub-functions or processes (none = the whole library)</span>
          <div className="chip-group">
            {w.nodes.map((c) => (
              <button
                key={c}
                type="button"
                className="chip is-on"
                aria-label={`Remove ${c}`}
                onClick={() => {
                  up({ nodes: w.nodes.filter((x) => x !== c) });
                  chipGone(c);
                }}
              >
                {c} <X size={12} />
              </button>
            ))}
            <NodeSelect
              label="Add…"
              nodes={nodes.filter((n) => !w.nodes.includes(n.code))}
              onPick={(c) => up({ nodes: [...w.nodes, c] })}
            />
          </div>
        </div>
      </div>
      {!start.is_default && (
        <Toggle checked={w.is_active} onChange={(v) => up({ is_active: v })} title="Can be used">
          Switch it off to keep it without offering it.
        </Toggle>
      )}

      <h4>Try it</h4>
      <p className="small muted">Choose a process to see who would decide each step. Nothing is saved or sent.</p>
      <NodeSelect
        label={proc || 'Choose a process…'}
        nodes={nodes.filter((n) => n.level === 3)}
        onPick={(c) => {
          setProc(c);
          tryIt.mutate(c);
        }}
      />
      {proc && (
        <button className="btn btn--ghost btn--sm wf-again" onClick={() => tryIt.mutate(proc)}>
          Try {proc} again
        </button>
      )}
      {tried && <StepFlow steps={tried} />}
      {save.error && !Object.keys(errs).length ? <ErrorBox error={save.error} /> : null}
    </Modal>
  );
}

const chipGone = (name: string) =>
  notify.info({ key: 'form', title: `${name} removed`, text: `This is saved when you select “${SAVE}”.` });

function NodeSelect({
  label,
  nodes,
  onPick,
}: {
  label: string;
  nodes: { code: string; name: string; level: number }[];
  onPick: (code: string) => void;
}) {
  const groups: [string, number][] = [
    ['Functions', 1],
    ['Sub-functions', 2],
    ['Processes', 3],
  ];
  return (
    <select className="wf-node" value="" aria-label={label} onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">{label}</option>
      {groups.map(([title, level]) => {
        const rows = nodes.filter((n) => n.level === level);
        return rows.length ? (
          <optgroup key={title} label={title}>
            {rows.map((n) => (
              <option key={n.code} value={n.code}>
                {shown(n.code)} · {n.name}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </select>
  );
}

function PeoplePicker({
  step,
  people,
  onChange,
}: {
  step: WorkflowStep;
  people: WorkflowPerson[];
  onChange: (patch: Partial<WorkflowStep>) => void;
}) {
  const by = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  return (
    <div className="wf-people">
      <div className="chip-group">
        {step.people.map((id) => (
          <button
            key={id}
            type="button"
            className="chip is-on"
            title={by.get(id)?.scope}
            aria-label={`Remove ${by.get(id)?.name ?? 'former user'}`}
            onClick={() => {
              onChange({ people: step.people.filter((x) => x !== id) });
              chipGone(by.get(id)?.name ?? 'Former user');
            }}
          >
            {by.get(id)?.name ?? 'Former user'} <X size={12} />
          </button>
        ))}
        <select
          className="wf-node"
          value=""
          aria-label="Add a person"
          onChange={(e) => e.target.value && onChange({ people: [...step.people, Number(e.target.value)] })}
        >
          <option value="">Add a person…</option>
          {people
            .filter((p) => !step.people.includes(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.scope ? `(${p.scope})` : '(no access yet)'}
              </option>
            ))}
        </select>
      </div>
      {step.people.length > 1 && (
        <div className="seg">
          {(
            [
              ['one', 'One of them is enough'],
              ['all', 'All must approve'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`seg__btn ${step.rule === k ? 'is-on' : ''}`}
              aria-pressed={step.rule === k}
              onClick={() => onChange({ rule: k })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <span className="small muted">
        They need access to the process to decide (Users &amp; access); Viewer is enough for this step.
      </span>
    </div>
  );
}
