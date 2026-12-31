/** The model of the example: the builder with its steps, and the Model tab in both views. */
import type { ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  CircleDot,
  GitFork,
  Layers,
  ListChecks,
  Maximize2,
  Minus,
  Plus,
  ScanSearch,
  Send,
  SlidersHorizontal,
  Sparkles,
  SquareDashed,
  Trash2,
  Users,
  Wand2,
  Workflow,
} from 'lucide-react';

import { Badge } from '@/components/ui';
import { roleColor } from '@/pages/library/RoleForm';
import { STEPS, WizardSteps, type StepId } from '@/pages/library/WizardSteps';

import { Diagram } from './Diagram';
import activitiesXml from './example/activities.bpmn?raw';
import { ACTIVITIES, P, ROLES } from './example/example';
import tasksXml from './example/tasks.bpmn?raw';
import { Dialog, glide, ProcessTabs, still } from './kit';
import { written } from './clock';

const pad = (n: number) => String(n).padStart(2, '0');

export function Builder({ on, up, children }: { on: StepId; up?: number; children: ReactNode }) {
  const next = STEPS[STEPS.findIndex((s) => s.id === on) + 1];
  return (
    <Dialog
      tall
      up={up}
      title={
        <>
          <Wand2 size={18} /> Model builder · {P.code} {P.name}
        </>
      }
      foot={
        <>
          <span className="small muted jy-left">
            Nothing is saved until you click <strong>Generate the model</strong>.
          </span>
          <span className="btn btn--ghost">Cancel</span>
          <span className="btn">
            <ArrowLeft size={14} /> Back
          </span>
          <span className="btn btn--primary" data-c="next">
            {next ? (
              <>
                Next: {next.title} <ArrowRight size={14} />
              </>
            ) : (
              <>
                <Sparkles size={14} /> Generate the model
              </>
            )}
          </span>
        </>
      }
    >
      <WizardSteps on={on} />
      {children}
    </Dialog>
  );
}

/** The activities write themselves, `every` seconds each. */
export function BuildActivities({ t, from, every }: { t: number; from: number; every: number }) {
  const fast = 1.6 / every;
  return (
    <Builder on="activities" up={glide(t, from + 3.2 * every, 96)}>
      <section className="wiz-pane">
        <p className="wiz-lead">
          List the steps in the order the work flows. Give each its role. Tick <strong>Gateway</strong> for a decision
          or parallel paths.
        </p>
        <ol className="wiz-acts">
          {ACTIVITIES.map((a, i) => {
            const start = from + i * every;
            if (t < start) return null;
            const role = t > start + 0.8 / fast;
            const name = written(a.name, t, start + 0.1, 52 * fast);
            const split = !!a.decision && t > start + 1.2 / fast;
            return (
              <li
                key={a.name}
                className="wiz-act wiz-act--activity jy-pop"
                style={{ '--lane': roleColor(a.role) } as never}
              >
                <div className="wiz-act__row">
                  <span className="wiz-num">{pad(i + 1)}</span>
                  <input
                    className={`wiz-act__name ${name.length < a.name.length ? 'jy-busy' : ''}`}
                    value={name.length < a.name.length ? `${name}▏` : name}
                    readOnly
                  />
                  <span className="role-select">
                    <i style={{ background: role ? roleColor(a.role) : 'transparent' }} />
                    <select value="x" onChange={still}>
                      <option value="x">{role ? ROLES[a.role] : 'Who does it?'}</option>
                    </select>
                  </span>
                  <select value="x" onChange={still}>
                    <option value="x">{a.type}</option>
                  </select>
                  <label className="wiz-flag">
                    <input type="checkbox" checked={split} readOnly /> Gateway
                  </label>
                  <span className="wiz-act__tools">
                    {[SlidersHorizontal, ArrowUp, ArrowDown, Trash2].map((Icon, k) => (
                      <span key={k} className="icon-btn icon-btn--sm">
                        <Icon size={13} />
                      </span>
                    ))}
                  </span>
                </div>
                {split && (
                  <div className="wiz-decision jy-pop">
                    <GitFork size={15} />
                    <div className="wiz-decision__head">
                      <select value="x" onChange={still}>
                        <option value="x">Exclusive (XOR) — one path</option>
                      </select>
                      <input value="Is the IPA approved?" readOnly />
                    </div>
                    <div className="wiz-exits">
                      {[
                        ['Approved', `04 · ${ACTIVITIES[3].name}`],
                        ['Returned', `02 · ${ACTIVITIES[1].name}`],
                      ].map(([label, to]) => (
                        <span key={label} className="wiz-exit">
                          <input value={label} readOnly />
                          <ArrowRight size={13} />
                          <select value="x" onChange={still}>
                            <option value="x">{to}</option>
                          </select>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <div className="wiz-add-row">
          <span className="btn btn--sm btn--primary" data-c="add-act">
            <Plus size={13} /> Add an activity
          </span>
          <span className="btn btn--sm">
            <CircleDot size={13} /> Add an end event
          </span>
        </div>
      </section>
    </Builder>
  );
}

export function BuildTasks({ t, from, every }: { t: number; from: number; every: number }) {
  const open = Math.max(0, Math.min(ACTIVITIES.length - 1, Math.floor((t - from) / every)));
  return (
    <Builder on="tasks">
      <section className="wiz-pane">
        <p className="wiz-lead">
          The L5 tasks of each activity, step by step. <strong>Performed by</strong> decides the swimlane.
        </p>
        <div className="wiz-accordion">
          {ACTIVITIES.map((a, i) => {
            const start = from + i * every;
            const written1 = t > start + 0.5 * every;
            const count = t < start ? 0 : t < start + 0.6 * every ? 1 : 2;
            return (
              <div key={a.name} className={`wiz-acc ${i === open ? 'is-open' : ''}`}>
                <span className="wiz-acc__head">
                  <span className="wiz-num">{pad(i + 1)}</span>
                  <strong>{a.name}</strong>
                  <span className="wiz-lanes">
                    <span>
                      <i style={{ background: roleColor(a.role) }} />
                      {ROLES[a.role]}
                    </span>
                  </span>
                  <span className={`wiz-count ${count ? '' : 'is-zero'}`}>
                    {count} task{count === 1 ? '' : 's'}
                  </span>
                </span>
                {i === open && (
                  <div className="wiz-acc__body">
                    {a.tasks.map((x, k) => {
                      const now = written(x, t, start + (0.08 + k * 0.45) * every, 133 / every);
                      if (k && !written1) return null;
                      return (
                        <div key={x} className="jy-task">
                          <span className="wiz-task__no">
                            {pad(i + 1)}.{pad(k + 1)}
                          </span>
                          <input value={now.length < x.length ? `${now}▏` : now} readOnly />
                          <span className="role-select">
                            <i style={{ background: roleColor(a.role) }} />
                            <select value="x" onChange={still}>
                              <option value="x">{ROLES[a.role]}</option>
                            </select>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </Builder>
  );
}

export const Review = () => (
  <Builder on="review">
    <section className="wiz-pane">
      <div className="wiz-summary">
        {(
          [
            [Users, 2, 'swimlanes'],
            [Workflow, 5, 'activities'],
            [CircleDot, 2, 'events'],
            [GitFork, 1, 'gateways'],
            [ListChecks, 10, 'tasks'],
          ] as const
        ).map(([Icon, n, w]) => (
          <span key={w}>
            <Icon size={15} /> <strong>{n}</strong> {w}
          </span>
        ))}
      </div>
      <p className="small muted">
        Preview of the model. <strong>Generate the model</strong> saves it to the To-Be draft and fills the roles,
        activities, details and tasks.
      </p>
      <div className="bpmn-panel jy-preview">
        <Diagram xml={activitiesXml} t={99} from={0} long={1} label="Preview of the model" />
      </div>
      <div className="alert alert--ok small">
        <CheckCircle2 size={16} /> Everything is in order.
      </div>
    </section>
  </Builder>
);

/** The Model tab. `state` is the state of To-Be v1.0; `draw` runs while the drawing appears. */
export function Model({
  t,
  view,
  state = 'Draft',
  draw,
  canEdit = true,
}: {
  t: number;
  view: 'l4' | 'l5';
  state?: 'Draft' | 'In review' | 'Approved';
  draw?: { from: number; long: number };
  canEdit?: boolean;
}) {
  const l5 = view === 'l5';
  return (
    <>
      <ProcessTabs on="model" />
      <section className="model-tab">
        <aside className="version-rail">
          <div>
            <div className="version-rail__head">To-Be</div>
            <span className={`version-chip is-active version-chip--${state.replace(' ', '-').toLowerCase()}`}>
              <span className="version-chip__v">v1.0</span>
              <Badge>{state}</Badge>
            </span>
          </div>
          <div>
            <div className="version-rail__head">As-Is</div>
          </div>
        </aside>
        <div className="model-main">
          <div className="model-head">
            <div>
              <div className="model-head__title">
                To-Be model · v1.0 <Badge>{state}</Badge> {state === 'Approved' && <Badge tone="ok">live</Badge>}
              </div>
              <div className="small muted">Generated by the model builder</div>
            </div>
            <div className="model-head__actions">
              {canEdit && state === 'Draft' && (
                <>
                  <span className="btn btn--ghost">
                    <Wand2 size={15} /> Model builder
                  </span>
                  <span className="btn" data-c="submit">
                    <Send size={15} /> Submit for approval
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="bpmn-panel">
            <div className="bpmn-toolbar">
              <div className="btn-group">
                <span className="btn btn--ghost btn--icon">
                  <Minus size={15} />
                </span>
                <span className="btn btn--ghost btn--icon">
                  <Plus size={15} />
                </span>
                <span className="btn btn--ghost btn--icon">
                  <ScanSearch size={15} />
                </span>
              </div>
              <div className="btn-group">
                <span className="btn btn--ghost btn--sm is-on">Colour by type</span>
                <span className="btn btn--ghost btn--sm">Classic</span>
              </div>
              <div className="btn-group">
                <span className={`btn btn--ghost btn--sm ${l5 ? '' : 'is-on'}`} data-c="l4">
                  <Layers size={14} /> Activities (L4)
                </span>
                <span className={`btn btn--ghost btn--sm ${l5 ? 'is-on' : ''}`} data-c="l5">
                  <ListChecks size={14} /> Tasks (L5)
                </span>
              </div>
              {l5 && (
                <span className="btn btn--ghost btn--sm btn--frames is-on">
                  <SquareDashed size={14} /> Activity frames
                </span>
              )}
              <span className="toolbar__spacer" />
              <span className="btn btn--ghost btn--sm btn--icon">
                <Maximize2 size={15} />
              </span>
            </div>
            <div className="jy-canvas">
              {l5 ? (
                <Diagram
                  xml={tasksXml}
                  t={draw ? t : 99}
                  from={draw?.from ?? 0}
                  long={draw?.long ?? 1}
                  pan
                  label="The same model with its ten tasks (L5) in place of the activities"
                />
              ) : (
                <Diagram
                  xml={activitiesXml}
                  t={draw ? t : 99}
                  from={draw?.from ?? 0}
                  long={draw?.long ?? 1}
                  label="The model of the example with its five activities in two swimlanes"
                />
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
