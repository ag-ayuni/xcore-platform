/**
 * Model builder — for people who do not model in BPMN.
 *
 * 1. Wizard: start & finish → roles → activities (with decisions) → tasks → details → review → the BPMN model is
 *    generated, and the roles, activities, details and tasks are filled.
 * 2. Excel template: download it (filled with what the process has), complete it, check it, import it — same result.
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  CircleDot,
  CircleHelp,
  Download,
  FileSpreadsheet,
  GitFork,
  Flag,
  ListChecks,
  Plus,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
  Wand2,
  Workflow,
} from 'lucide-react';

import { api } from '@/api/client';
import { useReferenceNames, useSubJobFamilies } from '@/api/hooks';
import type { ProcessNode } from '@/api/types';
import { ErrorBox, Modal, Spinner } from '@/components/ui';

import { BpmnPanel } from './BpmnPanel';
import { NotationModal } from './NotationModal';
import {
  BOUNDARY_KINDS,
  END_EVENTS,
  GATEWAY_KINDS,
  isActivityKind,
  kindOf,
  MARKER_KINDS,
  START_EVENTS,
  STEP_KINDS,
} from './notation';
import { roleColor } from './RoleForm';

// ------------------------------------------------------------------ spec types (match the API)
type Kind = string;
interface Boundary {
  type: string;
  label: string;
  interrupting: boolean;
  target: string;
}
interface SpecTask {
  description: string;
  performer: string;
  system_screen: string;
  transaction?: string;
  form_used?: string;
  validation_rules?: string;
  evidence_retained: string;
  escalation_rule: string;
  frequency?: string;
  is_control: boolean;
  may_wait: boolean;
}
interface SpecActivity {
  key: string;
  task_id?: string;
  name: string;
  role: string;
  type: Kind;
  description: string;
  system: string;
  data_in: string;
  data_out: string;
  sla: string;
  control_point: string;
  decision_point: string;
  decision_exits: string;
  traceable: boolean;
  tasks: SpecTask[];
  marker?: string;
  gateway?: string;
  join?: string;
  next?: string;
  boundary?: Boundary | null;
  partner?: string;
  note?: string;
}
interface SpecRole {
  key: string;
  name: string;
  external: boolean;
  sub_job_family: string | null;
}
interface Spec {
  trigger: string;
  outcome: string;
  start_event: string;
  end_event: string;
  partners: string[];
  start_partner: string;
  end_partner: string;
  show_data_objects: boolean;
  roles: SpecRole[];
  activities: SpecActivity[];
}
interface Problem {
  where?: string;
  sheet?: string;
  row?: number | null;
  column?: string;
  field?: string;
  message: string;
}
interface PreviewResult {
  ok: boolean;
  problems: Problem[];
  warnings?: Problem[];
  bpmn_xml?: string;
}
interface GenerateResult {
  version: number;
  version_label: string;
  activities: number;
  roles: number;
  tasks: number;
  gateways: number;
  events?: number;
  partners?: number;
  warnings?: Problem[];
}

const KINDS = STEP_KINDS;
let seq = 0;
const key = () => `k${++seq}`;
const blankTask = (performer: string): SpecTask => ({
  description: '',
  performer,
  system_screen: '',
  evidence_retained: '',
  escalation_rule: '',
  is_control: false,
  may_wait: false,
});
const blankActivity = (role: string): SpecActivity => ({
  key: key(),
  name: '',
  role,
  type: 'user',
  description: '',
  system: '',
  data_in: '',
  data_out: '',
  sla: '',
  control_point: '',
  decision_point: '',
  decision_exits: '',
  traceable: false,
  tasks: [],
});

/** "Yes → 03; No → end" ⇄ [{label, target}] */
interface Exit {
  label: string;
  target: string;
}
const parseExits = (s: string): Exit[] =>
  (s || '')
    .split(/[;\n]/)
    .map((p) => /^\s*(.+?)\s*(?:→|->|=>|>|:)\s*(.+?)\s*$/.exec(p))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ label: m[1], target: m[2] }));
const formatExits = (e: Exit[]) =>
  e
    .filter((x) => x.label.trim() && x.target.trim())
    .map((x) => `${x.label.trim()} → ${x.target.trim()}`)
    .join('; ');
const pad = (n: number) => String(n).padStart(2, '0');

const omitKey = <T extends { key: string }>(o: T): Omit<T, 'key'> => {
  const copy: Partial<T> = { ...o };
  delete copy.key;
  return copy as Omit<T, 'key'>;
};
const toPayload = (s: Spec) => ({
  trigger: s.trigger,
  outcome: s.outcome,
  start_event: s.start_event,
  end_event: s.end_event,
  partners: s.partners.map((p) => p.trim()).filter(Boolean),
  start_partner: s.start_partner,
  end_partner: s.end_partner,
  show_data_objects: s.show_data_objects,
  roles: s.roles.filter((r) => r.name.trim()).map(omitKey),
  activities: s.activities
    .filter((a) => a.name.trim())
    .map((a) => ({ ...omitKey(a), tasks: (a.tasks ?? []).filter((t) => t.description.trim()) })),
});

const INVALIDATE = [['versions'], ['version'], ['activities'], ['lanes'], ['tasks'], ['node'], ['tree'], ['index']];

// ================================================================== the wizard
const STEPS = [
  { id: 'start', title: 'Start & finish', icon: Flag },
  { id: 'roles', title: 'Roles', icon: Users },
  { id: 'activities', title: 'Activities', icon: Workflow },
  { id: 'tasks', title: 'Tasks', icon: ListChecks },
  { id: 'details', title: 'Details', icon: ShieldCheck },
  { id: 'review', title: 'Review & generate', icon: Sparkles },
] as const;
type StepId = (typeof STEPS)[number]['id'];

export function ModelWizard({
  node,
  onClose,
  onDone,
}: {
  node: ProcessNode;
  onClose: () => void;
  onDone: (r: GenerateResult) => void;
}) {
  const qc = useQueryClient();
  const sjf = useSubJobFamilies().data ?? [];
  const systems = useReferenceNames('system');
  const [spec, setSpec] = useState<Spec | null>(null);
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [step, setStep] = useState<StepId>('start');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [openTasks, setOpenTasks] = useState<string | null>(null);
  const [showNotation, setShowNotation] = useState(false);

  useEffect(() => {
    api
      .get<
        Omit<Spec, 'roles' | 'activities'> & { roles: Omit<SpecRole, 'key'>[]; activities: Omit<SpecActivity, 'key'>[] }
      >(`/processes/nodes/${node.code}/model-spec/`)
      .then((s) => {
        const starter = s.activities.length === 1 && /^first activity$/i.test(s.activities[0].name);
        setSpec({
          trigger: s.trigger,
          outcome: s.outcome,
          start_event: s.start_event || 'none',
          end_event: s.end_event || 'none',
          partners: s.partners ?? [],
          start_partner: s.start_partner ?? '',
          end_partner: s.end_partner ?? '',
          show_data_objects: !!s.show_data_objects,
          roles: s.roles.map((r) => ({ ...r, key: key() })),
          activities: starter
            ? []
            : s.activities.map((a) => ({
                ...blankActivity(a.role ?? ''),
                ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null && v !== undefined)),
                tasks: a.tasks ?? [],
                boundary: a.boundary ?? null,
                key: key(),
              })),
        });
      })
      .catch(setLoadErr);
  }, [node.code]);

  if (!spec)
    return (
      <Modal title="Model builder" onClose={onClose} wide>
        {loadErr ? <ErrorBox error={loadErr} /> : <Spinner label="Reading the process…" />}
      </Modal>
    );

  const roles = spec.roles.filter((r) => r.name.trim()).map((r) => r.name.trim());
  const acts = spec.activities;
  const set = (patch: Partial<Spec>) => {
    setSpec({ ...spec, ...patch });
    setPreview(null);
  };
  const setAct = (k: string, patch: Partial<SpecActivity>) =>
    set({ activities: acts.map((a) => (a.key === k ? { ...a, ...patch } : a)) });
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const named = acts.filter((a) => a.name.trim() && isActivityKind(a.type));
  const events = acts.filter((a) => !isActivityKind(a.type));
  const stepOk: Record<StepId, boolean> = {
    start: true,
    roles: roles.length > 0,
    activities: named.length > 0 && named.every((a) => a.role),
    tasks: true,
    details: true,
    review: !!preview?.ok,
  };

  const runPreview = async () => {
    setBusy(true);
    setErr(null);
    try {
      setPreview(
        await api.post<PreviewResult>(`/processes/nodes/${node.code}/generate-model/`, {
          spec: toPayload(spec),
          preview: true,
        }),
      );
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<GenerateResult>(`/processes/nodes/${node.code}/generate-model/`, {
        spec: toPayload(spec),
      });
      await Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k })));
      onDone(r);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const go = (id: StepId) => {
    setStep(id);
    if (id === 'review') void runPreview();
  };

  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <Wand2 size={18} /> Model builder · {node.code} {node.name}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <span className="small muted wiz-foot-note">
            Nothing is saved until you click <strong>Generate the model</strong>.
          </span>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          {stepIndex > 0 && (
            <button className="btn" onClick={() => go(STEPS[stepIndex - 1].id)}>
              <ArrowLeft size={14} /> Back
            </button>
          )}
          {step !== 'review' ? (
            <button className="btn btn--primary" disabled={!stepOk[step]} onClick={() => go(STEPS[stepIndex + 1].id)}>
              Next: {STEPS[stepIndex + 1].title} <ArrowRight size={14} />
            </button>
          ) : (
            <button className="btn btn--primary" disabled={busy || !preview?.ok} onClick={() => void generate()}>
              <Sparkles size={14} /> {busy ? 'Working…' : 'Generate the model'}
            </button>
          )}
        </>
      }
    >
      <ol className="wiz-steps">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const reachable = STEPS.slice(0, i).every((x) => stepOk[x.id] || x.id === 'review');
          return (
            <li key={s.id} className={`${s.id === step ? 'is-on' : ''} ${i < stepIndex ? 'is-done' : ''}`}>
              <button disabled={!reachable} onClick={() => go(s.id)}>
                <span>{i < stepIndex ? <Check size={13} /> : <Icon size={13} />}</span>
                {s.title}
              </button>
            </li>
          );
        })}
      </ol>
      <ErrorBox error={err} />

      {step === 'start' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            Describe the process in plain words — X-Core draws the BPMN model for you: a swimlane per role, the
            activities in order, decisions as gateways. You can still change everything afterwards, here or on the
            diagram.
          </p>
          <div className="form-grid form-grid--2">
            <label className="field">
              <span>What starts the process? (start event)</span>
              <input
                value={spec.trigger}
                onChange={(e) => set({ trigger: e.target.value })}
                placeholder="e.g. Payment application received"
                maxLength={150}
              />
            </label>
            <label className="field">
              <span>What does it deliver? (end event)</span>
              <input
                value={spec.outcome}
                onChange={(e) => set({ outcome: e.target.value })}
                placeholder="e.g. Subcontractor paid"
                maxLength={150}
              />
            </label>
          </div>
          <div className="wiz-events">
            <label className="field">
              <span>
                <Circle size={13} /> Start event type
              </span>
              <select value={spec.start_event} onChange={(e) => set({ start_event: e.target.value })}>
                {START_EVENTS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>
                <CircleDot size={13} /> End event type
              </span>
              <select value={spec.end_event} onChange={(e) => set({ end_event: e.target.value })}>
                {END_EVENTS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="wiz-flag wiz-flag--card">
              <input
                type="checkbox"
                checked={spec.show_data_objects}
                onChange={(e) => set({ show_data_objects: e.target.checked })}
              />
              <span>
                <strong>Show inputs and outputs as data objects</strong>
                <small>Each activity's input / output is drawn as a document linked to it.</small>
              </span>
            </label>
          </div>
          <div className="wiz-partners">
            <div>
              <strong>External partners</strong>
              <small>
                Organisations outside Al-Ayuni that exchange messages with the process (e.g. Supplier portal, Ministry
                of Finance). Each is drawn as its own pool, linked by message flows.
              </small>
            </div>
            <div className="wiz-partners__list">
              {spec.partners.map((p, i) => (
                <span key={i} className="wiz-chip">
                  <input
                    value={p}
                    onChange={(e) => set({ partners: spec.partners.map((x, j) => (j === i ? e.target.value : x)) })}
                    placeholder="Partner name"
                  />
                  <button
                    className="icon-btn icon-btn--sm"
                    aria-label="Remove partner"
                    onClick={() => set({ partners: spec.partners.filter((_x, j) => j !== i) })}
                  >
                    <Trash2 size={12} />
                  </button>
                </span>
              ))}
              <button className="btn btn--sm" onClick={() => set({ partners: [...spec.partners, ''] })}>
                <Plus size={13} /> Partner
              </button>
            </div>
            {spec.start_event === 'message' && spec.partners.some((p) => p.trim()) && (
              <label className="field wiz-partners__start">
                <span>The start message comes from</span>
                <select value={spec.start_partner} onChange={(e) => set({ start_partner: e.target.value })}>
                  <option value="">— inside Al-Ayuni —</option>
                  {spec.partners
                    .filter((p) => p.trim())
                    .map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                </select>
              </label>
            )}
            {spec.end_event === 'message' && spec.partners.some((p) => p.trim()) && (
              <label className="field wiz-partners__start">
                <span>The end message goes to</span>
                <select value={spec.end_partner} onChange={(e) => set({ end_partner: e.target.value })}>
                  <option value="">— inside Al-Ayuni —</option>
                  {spec.partners
                    .filter((p) => p.trim())
                    .map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                </select>
              </label>
            )}
          </div>
          <div className="wiz-howto">
            <div>
              <Users size={18} />
              <strong>Roles</strong>
              <span>Who does the work — job functions, never people.</span>
            </div>
            <div>
              <Workflow size={18} />
              <strong>Activities</strong>
              <span>What happens, in order. One role per activity; verb + object.</span>
            </div>
            <div>
              <CircleHelp size={18} />
              <strong>Decisions</strong>
              <span>A question with its answers, e.g. Yes → next, No → back to 01.</span>
            </div>
            <div>
              <ListChecks size={18} />
              <strong>Tasks</strong>
              <span>How one person carries out each activity (optional now).</span>
            </div>
          </div>
        </section>
      )}

      {step === 'roles' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            List everyone who takes part. Each role becomes a swimlane, top to bottom in this order. Pick the sub job
            family for Al-Ayuni roles; mark suppliers, consultants or clients as external.
          </p>
          <table className="wiz-table">
            <thead>
              <tr>
                <th />
                <th>Role name</th>
                <th>Kind</th>
                <th>Sub job family (Oracle Fusion HCM)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {spec.roles.map((r, i) => (
                <tr key={r.key}>
                  <td>
                    <i className="wiz-dot" style={{ background: roleColor(i) }} />
                  </td>
                  <td>
                    <input
                      value={r.name}
                      autoFocus={!r.name}
                      placeholder="e.g. Quantity Surveyor"
                      maxLength={150}
                      onChange={(e) =>
                        set({ roles: spec.roles.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)) })
                      }
                    />
                  </td>
                  <td>
                    <select
                      value={r.external ? 'ext' : 'int'}
                      onChange={(e) =>
                        set({
                          roles: spec.roles.map((x) =>
                            x.key === r.key ? { ...x, external: e.target.value === 'ext', sub_job_family: null } : x,
                          ),
                        })
                      }
                    >
                      <option value="int">Al-Ayuni role</option>
                      <option value="ext">External party</option>
                    </select>
                  </td>
                  <td>
                    {r.external ? (
                      <span className="small muted">—</span>
                    ) : (
                      <select
                        value={r.sub_job_family ?? ''}
                        onChange={(e) => {
                          const s = sjf.find((x) => x.code === e.target.value);
                          set({
                            roles: spec.roles.map((x) =>
                              x.key === r.key
                                ? { ...x, sub_job_family: e.target.value || null, name: x.name || s?.name || '' }
                                : x,
                            ),
                          });
                        }}
                      >
                        <option value="">Not set yet</option>
                        {sjf.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.name} · {s.job_family_name}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    <button
                      className="icon-btn icon-btn--sm"
                      aria-label="Remove role"
                      onClick={() => set({ roles: spec.roles.filter((x) => x.key !== r.key) })}
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            className="btn btn--sm"
            onClick={() =>
              set({ roles: [...spec.roles, { key: key(), name: '', external: false, sub_job_family: null }] })
            }
          >
            <Plus size={13} /> Add a role
          </button>
        </section>
      )}

      {step === 'activities' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            List the steps in the order the work flows — activities and, where needed, events (a wait, a message, an
            error end …). Give each its role. Tick <strong>Gateway</strong> for a decision or parallel paths;{' '}
            <SlidersHorizontal size={13} /> opens joins, loops, boundary events, message partners and notes.
          </p>
          <ol className="wiz-acts">
            {acts.map((a, i) => (
              <WizardActivity
                key={a.key}
                a={a}
                index={i}
                count={acts.length}
                roles={roles}
                partners={spec.partners.filter((p) => p.trim())}
                activities={acts}
                onChange={(p) => setAct(a.key, p)}
                onMove={(d) => {
                  const list = [...acts];
                  [list[i], list[i + d]] = [list[i + d], list[i]];
                  set({ activities: list });
                }}
                onRemove={() => set({ activities: acts.filter((x) => x.key !== a.key) })}
              />
            ))}
          </ol>
          <div className="wiz-add-row">
            <button
              className="btn btn--sm btn--primary"
              onClick={() => set({ activities: [...acts, blankActivity(acts.at(-1)?.role ?? roles[0] ?? '')] })}
            >
              <Plus size={13} /> Add an activity
            </button>
            <button
              className="btn btn--sm"
              onClick={() =>
                set({ activities: [...acts, { ...blankActivity(acts.at(-1)?.role ?? roles[0] ?? ''), type: 'timer' }] })
              }
            >
              <Timer size={13} /> Add an event
            </button>
            <button
              className="btn btn--sm"
              onClick={() =>
                set({ activities: [...acts, { ...blankActivity(acts.at(-1)?.role ?? roles[0] ?? ''), type: 'end' }] })
              }
            >
              <CircleDot size={13} /> Add an end event
            </button>
            <button className="btn btn--sm btn--ghost wiz-add-row__help" onClick={() => setShowNotation(true)}>
              <Shapes size={13} /> BPMN 2.0 notation
            </button>
          </div>
          {!roles.length && <p className="small q-bad">Add the roles first (previous step).</p>}
        </section>
      )}

      {step === 'tasks' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            Optional: the L5 tasks of each activity — how one person does it, step by step. The performer is the
            activity’s role unless you pick another.
          </p>
          <div className="wiz-accordion">
            {named.map((a) => (
              <div key={a.key} className={`wiz-acc ${openTasks === a.key ? 'is-open' : ''}`}>
                <button className="wiz-acc__head" onClick={() => setOpenTasks(openTasks === a.key ? null : a.key)}>
                  <span className="wiz-num">{pad(acts.indexOf(a) + 1)}</span>
                  <strong>{a.name}</strong>
                  <span className="small muted">{a.role}</span>
                  <span className={`wiz-count ${a.tasks.length ? '' : 'is-zero'}`}>
                    {a.tasks.length} task{a.tasks.length === 1 ? '' : 's'}
                  </span>
                </button>
                {openTasks === a.key && (
                  <div className="wiz-acc__body">
                    {a.tasks.map((t, j) => (
                      <div key={j} className="wiz-task">
                        <span className="wiz-task__no">
                          {pad(acts.indexOf(a) + 1)}.{pad(j + 1)}
                        </span>
                        <input
                          value={t.description}
                          placeholder="Verb + object, e.g. Compare quantities with the site record"
                          maxLength={300}
                          onChange={(e) =>
                            setAct(a.key, {
                              tasks: a.tasks.map((x, k) => (k === j ? { ...x, description: e.target.value } : x)),
                            })
                          }
                        />
                        <select
                          value={t.performer}
                          onChange={(e) =>
                            setAct(a.key, {
                              tasks: a.tasks.map((x, k) => (k === j ? { ...x, performer: e.target.value } : x)),
                            })
                          }
                        >
                          {roles.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                        <input
                          value={t.system_screen}
                          placeholder="System > screen"
                          maxLength={200}
                          onChange={(e) =>
                            setAct(a.key, {
                              tasks: a.tasks.map((x, k) => (k === j ? { ...x, system_screen: e.target.value } : x)),
                            })
                          }
                        />
                        <label className="wiz-flag" title="The task verifies something — name the evidence">
                          <input
                            type="checkbox"
                            checked={t.is_control}
                            onChange={(e) =>
                              setAct(a.key, {
                                tasks: a.tasks.map((x, k) => (k === j ? { ...x, is_control: e.target.checked } : x)),
                              })
                            }
                          />
                          Control
                        </label>
                        <label className="wiz-flag" title="Someone can wait on it — give the escalation">
                          <input
                            type="checkbox"
                            checked={t.may_wait}
                            onChange={(e) =>
                              setAct(a.key, {
                                tasks: a.tasks.map((x, k) => (k === j ? { ...x, may_wait: e.target.checked } : x)),
                              })
                            }
                          />
                          May wait
                        </label>
                        <button
                          className="icon-btn icon-btn--sm"
                          aria-label="Remove task"
                          onClick={() => setAct(a.key, { tasks: a.tasks.filter((_x, k) => k !== j) })}
                        >
                          <Trash2 size={13} />
                        </button>
                        {(t.is_control || t.may_wait) && (
                          <div className="wiz-task__more">
                            {t.is_control && (
                              <input
                                value={t.evidence_retained}
                                placeholder="Evidence retained, e.g. Signed measurement sheet"
                                onChange={(e) =>
                                  setAct(a.key, {
                                    tasks: a.tasks.map((x, k) =>
                                      k === j ? { ...x, evidence_retained: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                            )}
                            {t.may_wait && (
                              <input
                                value={t.escalation_rule}
                                placeholder="Escalation, e.g. Remind after 2 days; escalate after 4"
                                onChange={(e) =>
                                  setAct(a.key, {
                                    tasks: a.tasks.map((x, k) =>
                                      k === j ? { ...x, escalation_rule: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                    <button
                      className="btn btn--sm"
                      onClick={() => setAct(a.key, { tasks: [...a.tasks, blankTask(a.role)] })}
                    >
                      <Plus size={13} /> Add a task
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {step === 'details' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            Optional: describe each activity now — or later on the Activities (L4) & Tasks (L5) tab.
          </p>
          <datalist id="wiz-systems">
            {systems.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <div className="wiz-details">
            {named.map((a) => (
              <div key={a.key} className="wiz-detail">
                <div className="wiz-detail__head">
                  <span className="wiz-num">{pad(acts.indexOf(a) + 1)}</span>
                  <strong>{a.name}</strong>
                  <span className="small muted">
                    {a.role} · {KINDS.find((k) => k.id === a.type)?.label}
                  </span>
                </div>
                <div className="wiz-detail__grid">
                  <input
                    className="span-2"
                    value={a.description}
                    placeholder="Description — what is done and passed on"
                    onChange={(e) => setAct(a.key, { description: e.target.value })}
                  />
                  <input
                    value={a.system}
                    list="wiz-systems"
                    placeholder={a.type === 'system' ? 'System (required)' : 'System'}
                    className={a.type === 'system' && !a.system ? 'is-required' : ''}
                    onChange={(e) => setAct(a.key, { system: e.target.value })}
                  />
                  <input
                    value={a.data_in}
                    placeholder="Input"
                    onChange={(e) => setAct(a.key, { data_in: e.target.value })}
                  />
                  <input
                    value={a.data_out}
                    placeholder="Output"
                    onChange={(e) => setAct(a.key, { data_out: e.target.value })}
                  />
                  <input
                    value={a.sla}
                    placeholder="SLA, e.g. ≤ 1 working day"
                    onChange={(e) => setAct(a.key, { sla: e.target.value })}
                  />
                  <input
                    className="span-2"
                    value={a.control_point}
                    placeholder="Control point — Control: what is verified"
                    onChange={(e) => setAct(a.key, { control_point: e.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {showNotation && <NotationModal onClose={() => setShowNotation(false)} />}
      {step === 'review' && (
        <section className="wiz-pane">
          {busy && !preview && <Spinner label="Drawing the model…" />}
          {preview && (
            <>
              <div className="wiz-summary">
                <span>
                  <Users size={15} /> <strong>{roles.length}</strong> swimlanes
                </span>
                <span>
                  <Workflow size={15} /> <strong>{named.length}</strong> activities
                </span>
                <span>
                  <CircleDot size={15} /> <strong>{events.length + acts.filter((a) => a.boundary).length + 2}</strong>{' '}
                  events
                </span>
                <span>
                  <GitFork size={15} />{' '}
                  <strong>{acts.filter((a) => a.decision_exits).length + acts.filter((a) => a.join).length}</strong>{' '}
                  gateways
                </span>
                <span>
                  <ListChecks size={15} />{' '}
                  <strong>{named.reduce((n, a) => n + a.tasks.filter((t) => t.description.trim()).length, 0)}</strong>{' '}
                  tasks
                </span>
              </div>
              <ProblemList problems={preview.problems} warnings={preview.warnings} />
              {preview.ok && preview.bpmn_xml && (
                <>
                  <p className="small muted">
                    Preview of the model. <strong>Generate the model</strong> saves it to the To-Be draft (a draft is
                    started from the approved version when needed) and fills the roles, activities, details and tasks.
                  </p>
                  <BpmnPanel xml={preview.bpmn_xml} fileName={`${node.code}_preview`} height={420} compact />
                </>
              )}
            </>
          )}
        </section>
      )}
    </Modal>
  );
}

function WizardActivity({
  a,
  index,
  count,
  roles,
  partners,
  activities,
  onChange,
  onMove,
  onRemove,
}: {
  a: SpecActivity;
  index: number;
  count: number;
  roles: string[];
  partners: string[];
  activities: SpecActivity[];
  onChange: (p: Partial<SpecActivity>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const kind = kindOf(a.type) ?? STEP_KINDS[0];
  const isAct = kind.group === 'activity';
  const isEnd = kind.group === 'end';
  const gateway = a.gateway || 'exclusive';
  const split = !isEnd && (a.decision_point !== '' || a.decision_exits !== '');
  const exits = parseExits(a.decision_exits);
  const setExits = (e: Exit[]) => onChange({ decision_exits: formatExits(e) });
  const [more, setMore] = useState(
    !!(a.join || a.next || a.boundary || a.partner || a.note || (a.marker && a.marker !== 'none')),
  );
  const targets = [
    ...activities.map((x, i) => ({
      value: pad(i + 1),
      label: `${pad(i + 1)} · ${x.name || kindOf(x.type)?.label || '(no name yet)'}`,
    })),
    { value: 'end', label: 'End of the process' },
  ];
  const next = index + 2 <= activities.length ? pad(index + 2) : 'end';
  const unlabelled = gateway === 'parallel' || gateway === 'event';
  const chips = [
    a.marker &&
      a.marker !== 'none' &&
      (a.marker === 'loop' ? '↻ loop' : a.marker === 'parallel' ? '⦀ multi-instance' : '≡ sequential'),
    a.join && `⋈ ${GATEWAY_KINDS.find((g) => g.id === a.join)?.short} join`,
    a.boundary && `◎ ${a.boundary.label || a.boundary.type}`,
    a.partner && `✉ ${a.partner}`,
    a.next && `→ ${a.next}`,
    a.note && '✎ note',
  ].filter(Boolean) as string[];
  return (
    <li className={`wiz-act wiz-act--${kind.group}`} style={{ ['--lane' as string]: roleColor(roles.indexOf(a.role)) }}>
      <div className="wiz-act__row">
        <span className="wiz-num" title={kind.label}>
          {pad(index + 1)}
        </span>
        <input
          className="wiz-act__name"
          value={a.name}
          autoFocus={!a.name}
          placeholder={
            isAct ? 'Activity name — verb + object, e.g. Verify measured quantities' : `Label, e.g. ${kind.hint}`
          }
          maxLength={250}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <span className="role-select">
          <i style={{ background: a.role ? roleColor(roles.indexOf(a.role)) : 'transparent' }} />
          <select value={a.role} onChange={(e) => onChange({ role: e.target.value })} aria-label="Role">
            {!a.role && <option value="">{isAct ? 'Who does it?' : 'Swimlane…'}</option>}
            {roles.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </span>
        <select
          value={a.type}
          title={kind.hint}
          onChange={(e) => {
            const k = kindOf(e.target.value);
            onChange({
              type: e.target.value,
              ...(k?.group !== 'activity' ? { marker: 'none', boundary: null } : {}),
              ...(k?.group === 'end' ? { decision_point: '', decision_exits: '', next: '' } : {}),
            });
          }}
          aria-label="Type"
        >
          <optgroup label="Activities">
            {KINDS.filter((k) => k.group === 'activity').map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Intermediate events">
            {KINDS.filter((k) => k.group === 'event').map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="End events">
            {KINDS.filter((k) => k.group === 'end').map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </optgroup>
        </select>
        <label
          className={`wiz-flag ${isEnd ? 'is-off' : ''}`}
          title="A gateway after this step: decision or parallel paths"
        >
          <input
            type="checkbox"
            checked={split}
            disabled={isEnd}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? {
                      gateway: 'exclusive',
                      decision_point: 'Is it approved?',
                      decision_exits: `Yes → ${next}; No → ${pad(Math.max(1, index + 1))}`,
                    }
                  : { decision_point: '', decision_exits: '', gateway: '' },
              )
            }
          />
          Gateway
        </label>
        <span className="wiz-act__tools">
          <button
            className={`icon-btn icon-btn--sm ${more ? 'is-on' : ''}`}
            onClick={() => setMore((m) => !m)}
            aria-label="More BPMN options"
            title="Join, then go to, marker, boundary event, message partner, note"
          >
            <SlidersHorizontal size={13} />
          </button>
          <button
            className="icon-btn icon-btn--sm"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label="Move up"
          >
            <ArrowUp size={13} />
          </button>
          <button
            className="icon-btn icon-btn--sm"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
            aria-label="Move down"
          >
            <ArrowDown size={13} />
          </button>
          <button className="icon-btn icon-btn--sm" onClick={onRemove} aria-label="Remove step">
            <Trash2 size={13} />
          </button>
        </span>
      </div>
      {chips.length > 0 && !more && (
        <div className="wiz-act__chips">
          {chips.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
      )}
      {split && (
        <div className="wiz-decision">
          <GitFork size={15} />
          <div className="wiz-decision__head">
            <select
              value={gateway}
              onChange={(e) => onChange({ gateway: e.target.value })}
              aria-label="Gateway type"
              title="How the paths are taken"
            >
              {GATEWAY_KINDS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
            {gateway !== 'parallel' && (
              <input
                value={a.decision_point}
                placeholder={gateway === 'event' ? 'Optional label' : 'The question, e.g. Are the quantities correct?'}
                onChange={(e) => onChange({ decision_point: e.target.value })}
              />
            )}
          </div>
          <div className="wiz-exits">
            {(exits.length ? exits : [{ label: unlabelled ? '' : 'Yes', target: next }]).map((x, j) => (
              <span key={j} className="wiz-exit">
                <input
                  value={x.label}
                  placeholder={unlabelled ? 'Label (optional)' : 'Answer'}
                  onChange={(e) => setExits(exits.map((y, k) => (k === j ? { ...y, label: e.target.value } : y)))}
                />
                <ArrowRight size={13} />
                <select
                  value={targets.some((t) => t.value === x.target) ? x.target : ''}
                  onChange={(e) => setExits(exits.map((y, k) => (k === j ? { ...y, target: e.target.value } : y)))}
                >
                  {!targets.some((t) => t.value === x.target) && <option value="">{x.target || 'go to…'}</option>}
                  {targets.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button
                  className="icon-btn icon-btn--sm"
                  aria-label="Remove path"
                  onClick={() => setExits(exits.filter((_y, k) => k !== j))}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))}
            <button
              className="link-btn"
              onClick={() => setExits([...exits, { label: unlabelled ? '' : 'Other', target: next }])}
            >
              + path
            </button>
          </div>
        </div>
      )}
      {more && (
        <div className="wiz-more">
          <label>
            <span>Join before this step</span>
            <select value={a.join || ''} onChange={(e) => onChange({ join: e.target.value })}>
              <option value="">No join</option>
              {GATEWAY_KINDS.filter((g) => g.id !== 'event').map((g) => (
                <option key={g.id} value={g.id}>
                  {g.short} join — paths meet here
                </option>
              ))}
            </select>
          </label>
          {!isEnd && !split && (
            <label>
              <span>Then go to</span>
              <select value={a.next || ''} onChange={(e) => onChange({ next: e.target.value })}>
                <option value="">The next row ({next})</option>
                {targets
                  .filter((t) => t.value !== pad(index + 1))
                  .map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                <option value="none">Nothing — this path stops here</option>
              </select>
            </label>
          )}
          {isAct && (
            <label>
              <span>Marker</span>
              <select value={a.marker || 'none'} onChange={(e) => onChange({ marker: e.target.value })}>
                {MARKER_KINDS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(partners.length > 0 || a.partner) && !['timer', 'conditional', 'milestone'].includes(a.type) && (
            <label>
              <span>Message partner</span>
              <select value={a.partner || ''} onChange={(e) => onChange({ partner: e.target.value })}>
                <option value="">None</option>
                {[...new Set([...partners, a.partner || ''])].filter(Boolean).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          )}
          {isAct && (
            <div className="wiz-more__boundary">
              <span>Boundary event</span>
              <select
                value={a.boundary?.type || ''}
                onChange={(e) =>
                  onChange({
                    boundary: e.target.value
                      ? {
                          type: e.target.value,
                          label: a.boundary?.label || (e.target.value === 'timer' ? '2 working days' : ''),
                          interrupting: a.boundary?.interrupting ?? true,
                          target: a.boundary?.target || next,
                        }
                      : null,
                  })
                }
              >
                <option value="">None</option>
                {BOUNDARY_KINDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
              {a.boundary && (
                <>
                  <input
                    value={a.boundary.label}
                    placeholder="Label, e.g. 2 working days"
                    onChange={(e) => onChange({ boundary: { ...a.boundary!, label: e.target.value } })}
                  />
                  <ArrowRight size={13} />
                  <select
                    value={a.boundary.target}
                    onChange={(e) => onChange({ boundary: { ...a.boundary!, target: e.target.value } })}
                  >
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <label
                    className="wiz-flag"
                    title="Interrupting stops the activity; non-interrupting runs alongside it"
                  >
                    <input
                      type="checkbox"
                      checked={a.boundary.interrupting}
                      onChange={(e) => onChange({ boundary: { ...a.boundary!, interrupting: e.target.checked } })}
                    />
                    Interrupting
                  </label>
                </>
              )}
            </div>
          )}
          <label className="wiz-more__note">
            <span>Note (annotation)</span>
            <input
              value={a.note || ''}
              maxLength={300}
              placeholder="Shown as a text annotation above the step"
              onChange={(e) => onChange({ note: e.target.value })}
            />
          </label>
        </div>
      )}
    </li>
  );
}

function ProblemList({ problems, warnings }: { problems: Problem[]; warnings?: Problem[] }) {
  if (!problems.length && !warnings?.length)
    return (
      <div className="alert alert--ok small">
        <CheckCircle2 size={15} /> Everything is in order.
      </div>
    );
  return (
    <div className="wiz-problems">
      {problems.map((p, i) => (
        <div key={`p${i}`} className="wiz-problem is-bad">
          <TriangleAlert size={14} />
          <span>
            <strong>
              {p.sheet ? `${p.sheet}${p.row ? ` row ${p.row}` : ''}${p.column ? ` · ${p.column}` : ''}` : p.where}
            </strong>{' '}
            {p.message}
          </span>
        </div>
      ))}
      {warnings?.map((p, i) => (
        <div key={`w${i}`} className="wiz-problem is-warn">
          <CircleHelp size={14} />
          <span>
            <strong>{p.where}</strong> {p.message}
          </span>
        </div>
      ))}
    </div>
  );
}

// ================================================================== Excel template
export function TemplateModal({
  node,
  onClose,
  onDone,
}: {
  node: ProcessNode;
  onClose: () => void;
  onDone: (r: GenerateResult) => void;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{
    ok: boolean;
    problems: Problem[];
    summary?: { roles: number; activities: number; tasks: number; decisions: number };
    bpmn_xml?: string;
    result?: GenerateResult;
  } | null>(null);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const send = async (check: boolean) => {
    if (!file) return;
    setBusy(check ? 'check' : 'import');
    setErr(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.upload<NonNullable<typeof result>>(
        `/processes/nodes/${node.code}/builder-import/`,
        form,
        check ? { check_only: 1 } : undefined,
      );
      setResult(data);
      if (!check && data.ok && data.result) {
        await Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k })));
        onDone(data.result);
      }
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <FileSpreadsheet size={18} /> Excel model builder · {node.code}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn" disabled={!file || !!busy} onClick={() => void send(true)}>
            <ListChecks size={14} /> {busy === 'check' ? 'Checking…' : 'Check only'}
          </button>
          <button className="btn btn--primary" disabled={!file || !!busy} onClick={() => void send(false)}>
            <Sparkles size={14} /> {busy === 'import' ? 'Generating…' : 'Import & generate the model'}
          </button>
        </>
      }
    >
      <div className="tpl-steps">
        <div className="tpl-step">
          <span className="tpl-step__no">1</span>
          <div>
            <strong>Download the template</strong>
            <p className="small muted">
              Filled with the roles, activities and tasks this process already has. Sheets: Process · Roles · Activities
              · Tasks — with dropdowns for roles, types and yes/no.
            </p>
            <a className="btn btn--sm" href={api.url(`/processes/nodes/${node.code}/builder-template/`)} download>
              <Download size={14} /> Download template
            </a>
          </div>
        </div>
        <div className="tpl-step">
          <span className="tpl-step__no">2</span>
          <div>
            <strong>Fill it in Excel</strong>
            <p className="small muted">
              One row per role, per activity (in order: 01, 02 …) and per task. A decision: the question in
              <em> Decision question</em> and the answers in <em>Decision exits</em>, e.g.{' '}
              <code>Yes → 04; No → 02</code>.
            </p>
          </div>
        </div>
        <div className="tpl-step">
          <span className="tpl-step__no">3</span>
          <div>
            <strong>Upload, check, generate</strong>
            <p className="small muted">
              <em>Check only</em> lists any problem by sheet and row and previews the model; <em>Import & generate</em>{' '}
              replaces the model of the To-Be draft and fills the roles, activities and tasks.
            </p>
            <label className="tpl-file">
              <Upload size={15} />
              <span>{file ? file.name : 'Choose the filled .xlsx file'}</span>
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setResult(null);
                }}
              />
            </label>
          </div>
        </div>
      </div>
      <ErrorBox error={err} />
      {result && (
        <>
          {result.summary && (
            <div className="wiz-summary">
              <span>
                <Users size={15} /> <strong>{result.summary.roles}</strong> roles
              </span>
              <span>
                <Workflow size={15} /> <strong>{result.summary.activities}</strong> activities
              </span>
              <span>
                <CircleHelp size={15} /> <strong>{result.summary.decisions}</strong> decisions
              </span>
              <span>
                <ListChecks size={15} /> <strong>{result.summary.tasks}</strong> tasks
              </span>
            </div>
          )}
          <ProblemList problems={result.problems ?? []} />
          {result.bpmn_xml && (
            <BpmnPanel xml={result.bpmn_xml} fileName={`${node.code}_preview`} height={380} compact />
          )}
        </>
      )}
    </Modal>
  );
}

// ================================================================== entry card + success
export function ModelBuilderCard({
  node,
  compact,
  onGenerated,
}: {
  node: ProcessNode;
  compact?: boolean;
  onGenerated?: (r: GenerateResult) => void;
}) {
  const [open, setOpen] = useState<'wizard' | 'excel' | null>(null);
  const [done, setDone] = useState<GenerateResult | null>(null);
  const finish = (r: GenerateResult) => {
    setOpen(null);
    setDone(r);
    onGenerated?.(r);
  };
  return (
    <>
      <div className={`mb-card ${compact ? 'mb-card--compact' : ''}`}>
        <span className="mb-card__icon">
          <Wand2 size={20} />
        </span>
        <div className="mb-card__text">
          <strong>Model builder — no BPMN skills needed</strong>
          <span>
            Enter the roles, activities, decisions and tasks; X-Core draws the BPMN model and fills everything in.
          </span>
        </div>
        <div className="mb-card__actions">
          <button className="btn btn--primary btn--sm" onClick={() => setOpen('wizard')}>
            <Wand2 size={14} /> Build step by step
          </button>
          <button className="btn btn--sm" onClick={() => setOpen('excel')}>
            <FileSpreadsheet size={14} /> Excel template
          </button>
        </div>
      </div>
      {done && (
        <div className="alert alert--ok small mb-done" role="status">
          <CheckCircle2 size={15} />
          <span>
            Model generated in <strong>{done.version_label}</strong>: {done.roles} swimlanes, {done.activities}{' '}
            activities, {done.events ?? 2} events, {done.gateways} gateway{done.gateways === 1 ? '' : 's'}, {done.tasks}{' '}
            tasks. The roles, activities and tasks below are filled.
            {done.warnings?.length
              ? ` ${done.warnings.length} note(s): ${done.warnings.map((w) => w.message).join(' ')}`
              : ''}
          </span>
          <button className="icon-btn icon-btn--sm" aria-label="Close" onClick={() => setDone(null)}>
            ×
          </button>
        </div>
      )}
      {open === 'wizard' && <ModelWizard node={node} onClose={() => setOpen(null)} onDone={finish} />}
      {open === 'excel' && <TemplateModal node={node} onClose={() => setOpen(null)} onDone={finish} />}
    </>
  );
}

export type { GenerateResult };
