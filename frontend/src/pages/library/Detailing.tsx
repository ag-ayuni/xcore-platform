/**
 * L4 / L5 detailing of a process: the "Start detailing" dialog (creates the To-Be v1.0 draft with an initial model,
 * one swimlane, one activity and one task) and the detailing card on the Process Details tab.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Layers, ListPlus, Network, Sparkles, Workflow } from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useNode } from '@/api/hooks';
import type { ProcessNode } from '@/api/types';
import { Field, FormErrorSummary, maxLen, minLen, required, useForm } from '@/components/form';
import { Loading } from '@/components/Loading';
import { Modal } from '@/components/ui';

import { planned } from './activityList';
import { MissingFields } from './finalL3';

const INVALIDATE = [
  ['tree'],
  ['node'],
  ['versions'],
  ['version'],
  ['activities'],
  ['lanes'],
  ['tasks'],
  ['index'],
  ['overview'],
  ['quality'],
];

export function StartDetailingDialog({
  code,
  onClose,
  onStarted,
}: {
  code: string;
  onClose: () => void;
  onStarted: (code: string) => void;
}) {
  const node = useNode(code);
  const n = node.data;
  const list = useMemo(() => planned(n?.to_be_outline ?? []), [n?.to_be_outline]);
  const [choice, setChoice] = useState<boolean | null>(null);
  const fromList = choice ?? list.activities > 0; // the list of the process is the natural start
  const f = useForm(
    { role: '', activity: '', task: '' },
    {
      role: [required('Name the role that performs the first activity.'), maxLen(150)],
      activity: fromList ? [] : [required('Name the first activity (verb + object).'), minLen(3), maxLen(250)],
      task: [minLen(3), maxLen(300)],
    },
  );
  // the sub job family of the process is the natural first swimlane
  useEffect(() => {
    if (n && !f.values.role) f.set('role', n.sub_job_family || 'Process role');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n?.code]);
  const start = useAction(
    () =>
      api.post(
        `/processes/nodes/${code}/start-detailing/`,
        fromList ? { role: f.values.role, from_list: true } : f.values,
      ),
    INVALIDATE,
    {
      done: {
        title: 'Detailing started',
        text: `${code} has its first draft, To-Be v1.0. Add the roles, activities and tasks next.`,
      },
      failed: 'The detailing was not started',
    },
  );
  const missing = n?.profile?.missing_required ?? [];
  return (
    <Modal
      title={
        <span className="modal-title-icon">
          <span className="ptree__icon ptree__icon--l3">
            <ListPlus size={15} />
          </span>
          Start detailing · {code}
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
            disabled={start.isPending || !n}
            aria-busy={start.isPending}
            onClick={() =>
              f.check() &&
              start.mutate(undefined, {
                onSuccess: () => onStarted(code),
                onError: f.applyServer,
              })
            }
          >
            <Sparkles size={14} /> {start.isPending ? 'Creating…' : 'Start detailing'}
          </button>
        </>
      }
    >
      {node.isLoading ? (
        <Loading rows={5} label="Reading the process…" />
      ) : (
        <>
          <p className="small">
            <strong>{n?.name}</strong> gets its L4 activities and L5 tasks. The Process Hub creates the{' '}
            <strong>To-Be v1.0</strong> draft with an initial BPMN model. Two tabs open:{' '}
            <strong>Activities (L4) &amp; Tasks (L5)</strong> and <strong>Model</strong>.
          </p>
          {list.activities > 0 && (
            <div className="seg start-from" role="group" aria-label="Start from">
              <button
                type="button"
                className={`seg__btn ${fromList ? 'is-on' : ''}`}
                aria-pressed={fromList}
                onClick={() => setChoice(true)}
              >
                Its TO-BE activities ({list.activities})
              </button>
              <button
                type="button"
                className={`seg__btn ${fromList ? '' : 'is-on'}`}
                aria-pressed={!fromList}
                onClick={() => setChoice(false)}
              >
                One first activity
              </button>
            </div>
          )}
          <div className="detail-preview" aria-hidden>
            <span className="detail-preview__event">{n?.start_trigger || 'Trigger'}</span>
            <ArrowRight size={14} />
            <span className="detail-preview__task">
              <small>{f.values.role || 'Role'}</small>
              {fromList
                ? `${list.activities} ${list.activities === 1 ? 'activity' : 'activities'}${list.tasks ? ` · ${list.tasks} tasks` : ''}`
                : f.values.activity || 'First activity'}
            </span>
            <ArrowRight size={14} />
            <span className="detail-preview__event detail-preview__event--end">{n?.outcome || 'Outcome'}</span>
          </div>
          {missing.length > 0 && (
            <div className="gate-banner" role="note">
              <AlertTriangle size={16} />
              <span>
                Complete the required fields of the profile before going deep into the activities.
                <MissingFields items={missing} tone="text" />
              </span>
            </div>
          )}
          <FormErrorSummary count={f.errorCount} error={start.error} />
          <div className="form-grid">
            <Field
              label="First role (swimlane)"
              required
              error={f.errors.role}
              hint={
                fromList
                  ? 'All activities start here; move them to their roles next'
                  : 'Who performs the first activity'
              }
            >
              <input {...f.bind('role')} maxLength={150} />
            </Field>
            {!fromList && (
              <>
                <Field
                  label="First activity (L4)"
                  required
                  error={f.errors.activity}
                  span={2}
                  hint="Verb + object — e.g. Receive the supplier invoice"
                >
                  <input {...f.bind('activity')} maxLength={250} autoFocus />
                </Field>
                <Field
                  label="First task (L5) — optional"
                  error={f.errors.task}
                  span={3}
                  hint="How one person does it — e.g. Check the invoice against the purchase order. Leave empty to add tasks later."
                >
                  <input {...f.bind('task')} maxLength={300} />
                </Field>
              </>
            )}
          </div>
          <p className="small muted">
            Then add the other roles, activities and tasks — on the Activities (L4) &amp; Tasks (L5) tab, with the Model
            builder (step by step or Excel), or by drawing on the Model tab. All three stay in step.
          </p>
        </>
      )}
    </Modal>
  );
}

/** Process Details: where the L4 / L5 detailing stands, and the way into it. */
export function DetailingCard({
  node,
  canEdit,
  onStart,
  onGenerate,
  onOpen,
}: {
  node: ProcessNode;
  canEdit: boolean;
  onStart: () => void;
  /** the process has TO-BE activities to draw the model from */
  onGenerate?: () => void;
  onOpen: (tab: 'activities' | 'model') => void;
}) {
  const detailed = !!node.counts.detailed;
  if (!detailed) {
    return (
      <section className="card detail-bar detail-bar--start">
        <span className="detail-bar__icon">
          <Layers size={16} />
        </span>
        <div className="detail-bar__text">
          <strong>L4 activities &amp; L5 tasks</strong>
          <span className="small muted">
            Not detailed yet — starting creates the To-Be draft with an initial model
            {node.to_be_activities ? ' from the TO-BE activities below.' : ', a swimlane and the first activity.'}
          </span>
        </div>
        {canEdit ? (
          <>
            {onGenerate && (
              <button className="btn btn--primary btn--sm" onClick={onGenerate}>
                <Sparkles size={14} /> Generate the model
              </button>
            )}
            <button className={`btn btn--sm ${onGenerate ? 'btn--ghost' : 'btn--primary'}`} onClick={onStart}>
              <ListPlus size={14} /> Start detailing
            </button>
          </>
        ) : (
          <span className="small muted">Not detailed yet</span>
        )}
      </section>
    );
  }
  return (
    <section className="card detail-bar">
      <span className="detail-bar__icon detail-bar__icon--on">
        <Network size={16} />
      </span>
      <div className="detail-bar__stats">
        <span>
          <strong>{node.counts.activities}</strong> activities (L4)
        </span>
        <span>
          <strong>{node.counts.tasks}</strong> tasks (L5)
        </span>
        <span>
          <strong>{node.counts.versions}</strong> version{node.counts.versions === 1 ? '' : 's'}
        </span>
      </div>
      {node.models && (
        <div className="detail-bar__states">
          {(['as_is', 'to_be'] as const).map((k) => {
            const m = node.models![k];
            const open = node.models!.open.find((o) => o.kind === (k === 'as_is' ? 'As-Is' : 'To-Be'));
            const label = k === 'as_is' ? 'As-Is' : 'To-Be';
            return (
              <span
                key={k}
                className={`state-chip state-chip--${k} ${m ? 'is-approved' : ''}`}
                title={`${label === 'As-Is' ? 'Current state' : 'Target state'}${m?.approved_at ? ` — approved ${m.approved_at.slice(0, 10)}` : ''}`}
              >
                <span className="state-chip__kind">{label}</span>
                {m ? `v${m.version} approved` : 'not approved'}
                {open && (
                  <span className={`state-chip__open ${open.status === 'In review' ? 'is-review' : ''}`}>
                    v{open.version} {open.status.toLowerCase()}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
      <div className="detail-bar__actions">
        <button className="btn btn--sm" onClick={() => onOpen('activities')}>
          <Layers size={14} /> Activities &amp; Tasks
        </button>
        <button className="btn btn--sm" onClick={() => onOpen('model')}>
          <Workflow size={14} /> Model
        </button>
      </div>
    </section>
  );
}
