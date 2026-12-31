/**
 * Model builder — for people who do not model in BPMN.
 *
 * 1. Wizard: start & finish → roles → activities (with decisions) → tasks → details → review → the BPMN model is
 *    generated, and the roles, activities, details and tasks are filled.
 * 2. Excel template: download it (filled with what the process has), complete it, check it, import it — same result.
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Circle,
  CircleDot,
  CircleHelp,
  Download,
  FileSpreadsheet,
  GitFork,
  ListChecks,
  Plus,
  Shapes,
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
import { confirmAction, formAdded, formRemove, notify } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';
import { useReferenceNames, useSubJobFamilies } from '@/api/hooks';
import type { ProcessNode, ProcessVersion } from '@/api/types';
import { JobProgress, Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { ErrorBox, Modal } from '@/components/ui';

import { BpmnPanel } from './BpmnPanel';
import { STEPS, WizardSteps, type StepId } from './WizardSteps';
import { GenerateDialog } from './GenerateFromList';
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
import { useWorkingVersions } from './modelEditor';
import { ACTIVITY_TYPES } from './modelOps';
import { RoleSelect } from './RoleSelect';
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
  /** BPMN type of its box; empty = like its activity */
  bpmn_type?: string;
  is_control: boolean;
  may_wait: boolean;
}
/** One path of a split. `target`: the key of a step, NEXT, END, or '' (not chosen yet). */
interface Exit {
  label: string;
  target: string;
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
  /** the paths of the gateway after this step; null = no gateway */
  exits: Exit[] | null;
  traceable: boolean;
  tasks: SpecTask[];
  marker?: string;
  gateway?: string;
  join?: string;
  /** where the work goes on: the key of a step, END, STOP, or '' = the next row */
  next?: string;
  boundary?: Boundary | null;
  partner?: string;
  note?: string;
}
interface SpecRole {
  key: string;
  /** its name in the model, so that a renamed role stays the same role */
  was?: string;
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
  start_role: string;
  end_role: string;
  /** sub-processes drawn by hand whose steps are listed in the main flow */
  groups: string[];
  /** several pools with steps of their own: only the list of activities can be shown */
  flat: boolean;
  show_data_objects: boolean;
  roles: SpecRole[];
  activities: SpecActivity[];
}
type ApiActivity = Omit<SpecActivity, 'key' | 'exits' | 'next'> & { exits?: Exit[]; next?: string };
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

const TASK_TYPES = ACTIVITY_TYPES.filter((t) => t.type !== 'bpmn:CallActivity').map((t) => ({
  value: t.type.charAt(5).toLowerCase() + t.type.slice(6),
  label: t.label,
}));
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
  exits: null,
  traceable: false,
  tasks: [],
});

// Steps refer to each other by key, never by number: moving, adding or removing a step cannot send a path elsewhere.
const NEXT = 'next';
const END = 'end';
const STOP = 'none';
const pad = (n: number) => String(n).padStart(2, '0');

const omitKey = <T extends { key: string }>(o: T): Omit<T, 'key'> => {
  const copy: Partial<T> = { ...o };
  delete copy.key;
  return copy as Omit<T, 'key'>;
};
/** The API speaks in step numbers ("05"): translate the numbers of the model into keys … */
function fromApi(rows: ApiActivity[]): SpecActivity[] {
  const keys = rows.map(() => key());
  const toKey = (no?: string) =>
    !no ? '' : no === END || no === STOP ? no : /^\d+$/.test(no) ? (keys[Number(no) - 1] ?? '') : '';
  return rows.map((a, i) => ({
    ...blankActivity(a.role ?? ''),
    ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null && v !== undefined)),
    key: keys[i],
    tasks: a.tasks ?? [],
    exits: a.exits ? a.exits.map((x) => ({ label: x.label, target: toKey(x.target) })) : null,
    next: toKey(a.next),
    boundary: a.boundary ? { ...a.boundary, target: toKey(a.boundary.target) || END } : null,
  }));
}

/** … and the keys into the numbers the steps have when the model is generated. */
const toPayload = (s: Spec) => {
  // a row without a name is not a step yet; an event may stay without a label
  const rows = s.activities.filter((a) => a.name.trim() || !isActivityKind(a.type));
  const toNo = (target: string | undefined, i: number): string => {
    if (!target || target === END || target === STOP) return target ?? '';
    if (target === NEXT) return i + 1 < rows.length ? pad(i + 2) : END;
    const at = rows.findIndex((x) => x.key === target);
    return at >= 0 ? pad(at + 1) : '';
  };
  return {
    trigger: s.trigger,
    outcome: s.outcome,
    start_event: s.start_event,
    end_event: s.end_event,
    partners: s.partners.map((p) => p.trim()).filter(Boolean),
    start_partner: s.start_partner,
    end_partner: s.end_partner,
    start_role: s.start_role,
    end_role: s.end_role,
    show_data_objects: s.show_data_objects,
    roles: s.roles.filter((r) => r.name.trim()).map(omitKey),
    roles_exact: true, // both the external flag and the job family are shown: empty means none
    activities: rows.map((a, i) => ({
      ...omitKey(a),
      exits: (a.exits ?? []).map((x) => ({ label: x.label.trim(), target: toNo(x.target, i) })),
      next: a.exits ? '' : toNo(a.next, i),
      boundary: a.boundary ? { ...a.boundary, target: toNo(a.boundary.target, i) || END } : null,
      tasks: (a.tasks ?? []).filter((t) => t.description.trim()),
    })),
  };
};

/** Without this step: whatever led to it leads to the step after it. */
function without(list: SpecActivity[], gone: string): SpecActivity[] {
  const at = list.findIndex((x) => x.key === gone);
  const heir = list[at + 1]?.key ?? END;
  const swap = (t?: string) => (t === gone ? heir : (t ?? ''));
  return list
    .filter((x) => x.key !== gone)
    .map((x) => ({
      ...x,
      exits: x.exits?.map((e) => ({ ...e, target: swap(e.target) })) ?? null,
      next: swap(x.next),
      boundary: x.boundary ? { ...x.boundary, target: swap(x.boundary.target) } : null,
    }));
}

/** The button that saves what is done in the wizard. */
const SAVE = 'Generate the model';

const INVALIDATE = [['versions'], ['version'], ['activities'], ['lanes'], ['tasks'], ['node'], ['tree'], ['index']];

// ================================================================== the wizard

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const generated = (r: GenerateResult) => ({
  title: `Model generated in ${r.version_label}`,
  text: `${count(r.roles, 'swimlane')}, ${count(r.activities, 'activity', 'activities')}, ${count(r.gateways, 'gateway')} and ${count(r.tasks, 'task')} are filled in. Check the model, then submit it for approval.`,
});
/** Generating replaces the model of an open draft: ask first. */
const mayReplace = async (working?: ProcessVersion) =>
  working?.status !== 'Draft' ||
  (await confirmAction({
    tone: 'danger',
    title: `Replace the model of draft v${working.version}?`,
    text: 'The model in the draft is drawn again from what you entered; changes drawn by hand are lost. Approved versions stay as they are.',
    confirm: 'Generate the model',
  }));

export function ModelWizard({
  node,
  onClose,
  onDone,
}: {
  node: ProcessNode;
  onClose: () => void;
  onDone: (r: GenerateResult) => void;
}) {
  const { working } = useWorkingVersions(node.code);
  const qc = useQueryClient();
  const sjf = useSubJobFamilies().data ?? [];
  const systems = useReferenceNames('system');
  const freqs = useReferenceNames('frequency');
  const roleTable = useTable('builder-roles', [], ROLE_COLUMNS);
  const [spec, setSpec] = useState<Spec | null>(null);
  const roleBefore = useRef('');
  const opened = useRef(''); // as it was read: tells whether closing would lose something
  const [loadErr, setLoadErr] = useState<unknown>(null);
  const [step, setStep] = useState<StepId>('start');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [openTasks, setOpenTasks] = useState<string | null>(null);
  const [showNotation, setShowNotation] = useState(false);

  type ApiSpec = Partial<Omit<Spec, 'roles' | 'activities'>> & {
    trigger: string;
    outcome: string;
    roles: Omit<SpecRole, 'key'>[];
    activities: ApiActivity[];
  };
  /** The steps of the wizard filled in from the TO-BE activities; nothing is saved until the model is generated. */
  const fillFromList = async (style: 'listed' | 'enhanced') => {
    if (spec?.activities.length) {
      const yes = await confirmAction({
        tone: 'danger',
        title: 'Fill in the TO-BE activities?',
        text: 'The roles, activities and tasks in the builder are replaced. The saved model does not change until you generate.',
        confirm: 'Fill in',
      });
      if (!yes) return;
    }
    setBusy(true);
    setErr(null);
    try {
      const { spec: s } = await api.get<{ spec: ApiSpec }>(`/processes/nodes/${node.code}/model-from-list/`, { style });
      setSpec({
        trigger: s.trigger,
        outcome: s.outcome,
        start_event: s.start_event || 'none',
        end_event: 'none',
        partners: [...new Set(s.activities.map((a) => a.partner ?? '').filter(Boolean))],
        start_partner: '',
        end_partner: '',
        start_role: '',
        end_role: '',
        groups: [],
        flat: false,
        show_data_objects: false,
        roles: s.roles.map((r) => ({ ...r, external: false, was: '', key: key() })),
        activities: fromApi(s.activities).map((a) => ({
          ...a,
          tasks: a.tasks.map((t) => ({ ...blankTask(a.role), ...t })),
        })),
      });
      setPreview(null);
      notify.success({
        key: 'builder',
        title: 'The TO-BE activities are filled in',
        text: `${s.activities.length} activities and ${s.roles.length} ${s.roles.length === 1 ? 'role' : 'roles'}. Go through the steps, change what you need, then generate the model.`,
      });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    api
      .get<Omit<Spec, 'roles' | 'activities'> & { roles: Omit<SpecRole, 'key'>[]; activities: ApiActivity[] }>(
        `/processes/nodes/${node.code}/model-spec/`,
      )
      .then((s) => {
        const starter = s.activities.length === 1 && /^first activity$/i.test(s.activities[0].name);
        const loaded: Spec = {
          trigger: s.trigger,
          outcome: s.outcome,
          start_event: s.start_event || 'none',
          end_event: s.end_event || 'none',
          partners: s.partners ?? [],
          start_partner: s.start_partner ?? '',
          end_partner: s.end_partner ?? '',
          start_role: s.start_role ?? '',
          end_role: s.end_role ?? '',
          groups: s.groups ?? [],
          flat: !!s.flat,
          show_data_objects: !!s.show_data_objects,
          roles: s.roles.map((r) => ({ ...r, was: r.name, key: key() })),
          activities: starter ? [] : fromApi(s.activities),
        };
        opened.current = JSON.stringify(toPayload(loaded));
        setSpec(loaded);
      })
      .catch(setLoadErr);
  }, [node.code]);

  if (!spec)
    return (
      <Modal title="Model builder" onClose={onClose} wide>
        {loadErr ? <ErrorBox error={loadErr} /> : <Loading shape="form" label="Reading the process…" />}
      </Modal>
    );

  const roles = spec.roles.filter((r) => r.name.trim()).map((r) => r.name.trim());
  const acts = spec.activities;
  const set = (patch: Partial<Spec>) => {
    setSpec({ ...spec, ...patch });
    setPreview(null);
  };
  // when an activity goes to another role, the tasks its role performed go with it
  const setAct = (k: string, patch: Partial<SpecActivity>) =>
    set({
      activities: acts.map((a) => {
        if (a.key !== k) return a;
        const next = { ...a, ...patch };
        if (patch.role && patch.role !== a.role)
          next.tasks = next.tasks.map((t) => (t.performer === a.role ? { ...t, performer: patch.role! } : t));
        return next;
      }),
    });
  /** After a role was renamed: its activities and tasks keep it. */
  const renamed = (from: string, to: string) => {
    if (!from || !to.trim() || from === to.trim()) return;
    const swap = (x: string) => (x === from ? to.trim() : x);
    set({
      activities: acts.map((a) => ({
        ...a,
        role: swap(a.role),
        tasks: a.tasks.map((t) => ({ ...t, performer: swap(t.performer) })),
      })),
    });
  };
  /** A partner renamed (or removed, `to` = ''): the steps that exchange messages with it follow. */
  const setPartner = (at: number, to: string | null) => {
    const from = spec.partners[at];
    const swap = (x?: string) => (from && x === from ? (to ?? '') : (x ?? ''));
    set({
      partners:
        to === null ? spec.partners.filter((_x, j) => j !== at) : spec.partners.map((x, j) => (j === at ? to : x)),
      start_partner: swap(spec.start_partner),
      end_partner: swap(spec.end_partner),
      activities: acts.map((a) => ({ ...a, partner: swap(a.partner) })),
    });
  };
  const moveRole = (i: number, d: -1 | 1) => {
    const list = [...spec.roles];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    set({ roles: list });
  };
  const removeRole = (r: SpecRole) => {
    const name = r.name.trim();
    const steps = name ? acts.filter((a) => a.role === name).length : 0;
    const tasks = name ? acts.reduce((n, a) => n + a.tasks.filter((t) => t.performer === name).length, 0) : 0;
    if (steps || tasks) {
      const work = [
        steps && `${steps} ${steps === 1 ? 'step' : 'steps'}`,
        tasks && `${tasks} ${tasks === 1 ? 'task' : 'tasks'}`,
      ];
      notify.warn({
        key: 'role',
        title: `“${name}” still has work`,
        text: `It performs ${work.filter(Boolean).join(' and ')}. Give them another role first, then remove this one.`,
      });
      return;
    }
    void formRemove({ what: 'Role', name, save: SAVE }, () =>
      set({ roles: spec.roles.filter((x) => x.key !== r.key) }),
    );
  };
  const removePartner = (i: number) => {
    const name = spec.partners[i].trim();
    const used = name ? acts.filter((a) => a.partner === name).length : 0;
    void formRemove(
      {
        what: 'Partner',
        name,
        save: SAVE,
        effect: used
          ? `${used} ${used === 1 ? 'step loses its message' : 'steps lose their messages'} to it.`
          : undefined,
      },
      () => setPartner(i, null),
    );
  };
  const addStep = (what: string, more: Partial<SpecActivity> = {}) => {
    set({ activities: [...acts, { ...blankActivity(acts.at(-1)?.role ?? roles[0] ?? ''), ...more }] });
    formAdded(what, SAVE);
  };
  const close = async () => {
    if (JSON.stringify(toPayload(spec)) !== opened.current) {
      const yes = await confirmAction({
        tone: 'danger',
        title: 'Close without generating?',
        text: 'What you changed in the model builder is lost. The model stays as it was.',
        confirm: 'Close and lose the changes',
        cancel: 'Keep editing',
      });
      if (!yes) return;
    }
    onClose();
  };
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
    if (!(await mayReplace(working))) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<GenerateResult>(`/processes/nodes/${node.code}/generate-model/`, {
        spec: toPayload(spec),
      });
      await Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k })));
      notify.success(generated(r));
      onDone(r);
    } catch (e) {
      setErr(e);
      notify.error('The model was not generated', e);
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
      onClose={() => void close()}
      footer={
        <>
          <span className="small muted wiz-foot-note">
            Nothing is saved until you click <strong>Generate the model</strong>.
          </span>
          <button className="btn btn--ghost" onClick={() => void close()}>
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
            <button
              className="btn btn--primary"
              disabled={busy || !preview?.ok}
              aria-busy={busy}
              onClick={() => void generate()}
            >
              <Sparkles size={14} /> {busy ? 'Working…' : 'Generate the model'}
            </button>
          )}
        </>
      }
    >
      <WizardSteps
        on={step}
        reachable={(i) => STEPS.slice(0, i).every((x) => stepOk[x.id] || x.id === 'review')}
        onPick={go}
      />
      <ErrorBox error={err} />
      {step === 'start' && node.to_be_outline.length > 0 && (
        <div className="wiz-fill">
          <ListChecks size={18} />
          <span>
            <strong>Start from the TO-BE activities of the process</strong>
            <small>Fills in the roles, activities and tasks below. You change them before the model is drawn.</small>
          </span>
          <button className="btn btn--sm" disabled={busy} onClick={() => void fillFromList('enhanced')}>
            <Sparkles size={14} /> Enhanced
          </button>
          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => void fillFromList('listed')}>
            As listed
          </button>
        </div>
      )}
      {spec.flat && (
        <div className="alert alert--warn small">
          <span>
            This model has several pools with steps of their own. Here all their activities are listed in one flow, and
            generating draws one pool, without the connections between them. To keep the model, edit the diagram on the
            Model tab instead.
          </span>
        </div>
      )}
      {spec.groups.length > 0 && (
        <div className="alert alert--warn small">
          <span>
            This model has {spec.groups.length === 1 ? 'a sub-process frame' : 'sub-process frames'} drawn around some
            activities (<strong>{spec.groups.join(', ')}</strong>). Here their steps are listed in the main flow, and
            generating draws the model without the frames. To keep them, edit the diagram on the Model tab instead.
          </span>
        </div>
      )}

      {step === 'start' && (
        <section className="wiz-pane">
          <p className="wiz-lead">
            Describe the process in plain words — the Process Hub draws the BPMN model for you: a swimlane per role, the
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
                  <input value={p} onChange={(e) => setPartner(i, e.target.value)} placeholder="Partner name" />
                  <button
                    className="icon-btn icon-btn--sm"
                    aria-label="Remove partner"
                    onClick={() => removePartner(i)}
                  >
                    <Trash2 size={12} />
                  </button>
                </span>
              ))}
              <button
                className="btn btn--sm"
                onClick={() => {
                  set({ partners: [...spec.partners, ''] });
                  formAdded('Partner', SAVE);
                }}
              >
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
          <DataTable table={roleTable} base="wiz-table">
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
                      onFocus={() => (roleBefore.current = r.name.trim())}
                      onBlur={(e) => renamed(roleBefore.current, e.target.value)}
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
                  <td className="wiz-table__tools">
                    <button
                      className="icon-btn icon-btn--sm"
                      aria-label="Move role up"
                      disabled={i === 0}
                      onClick={() => moveRole(i, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className="icon-btn icon-btn--sm"
                      aria-label="Move role down"
                      disabled={i === spec.roles.length - 1}
                      onClick={() => moveRole(i, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button className="icon-btn icon-btn--sm" aria-label="Remove role" onClick={() => removeRole(r)}>
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          <button
            className="btn btn--sm"
            onClick={() => {
              set({ roles: [...spec.roles, { key: key(), name: '', external: false, sub_job_family: null }] });
              formAdded('Role', SAVE);
            }}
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
                onRemove={() => {
                  const n = a.tasks.filter((t) => t.description.trim()).length;
                  void formRemove(
                    {
                      what: 'Step',
                      name: a.name,
                      save: SAVE,
                      effect: `${n ? `Its ${n} ${n === 1 ? 'task goes' : 'tasks go'} too. ` : ''}What led to it leads to the next step.`,
                    },
                    () => set({ activities: without(acts, a.key) }),
                  );
                }}
              />
            ))}
          </ol>
          <div className="wiz-add-row">
            <button className="btn btn--sm btn--primary" onClick={() => addStep('Activity')}>
              <Plus size={13} /> Add an activity
            </button>
            <button className="btn btn--sm" onClick={() => addStep('Event', { type: 'timer' })}>
              <Timer size={13} /> Add an event
            </button>
            <button className="btn btn--sm" onClick={() => addStep('End event', { type: 'end' })}>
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
            The L5 tasks of each activity, step by step. <strong>Performed by</strong> decides the swimlane: tasks of
            different roles stand in different swimlanes of the activity’s own diagram. An activity with one task or
            none stays a single box.
          </p>
          <div className="wiz-accordion">
            {named.map((a) => (
              <div key={a.key} className={`wiz-acc ${openTasks === a.key ? 'is-open' : ''}`}>
                <button className="wiz-acc__head" onClick={() => setOpenTasks(openTasks === a.key ? null : a.key)}>
                  <span className="wiz-num">{pad(acts.indexOf(a) + 1)}</span>
                  <strong>{a.name}</strong>
                  <LaneDots a={a} roles={roles} />
                  <span className={`wiz-count ${a.tasks.length ? '' : 'is-zero'}`}>
                    {a.tasks.length} task{a.tasks.length === 1 ? '' : 's'}
                  </span>
                </button>
                {openTasks === a.key && (
                  <WizardTasks
                    a={a}
                    no={pad(acts.indexOf(a) + 1)}
                    roles={roles}
                    freqs={freqs}
                    onChange={(tasks) => setAct(a.key, { tasks })}
                    onNewRole={(name, tasks) =>
                      set({
                        roles: [...spec.roles, { key: key(), name, external: false, sub_job_family: null }],
                        activities: acts.map((x) => (x.key === a.key ? { ...x, tasks } : x)),
                      })
                    }
                  />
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
                  <textarea
                    className="span-2"
                    rows={Math.min(
                      4,
                      Math.max(1, a.description.split('\n').length, Math.ceil(a.description.length / 90)),
                    )}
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
          {busy && !preview && <Loading shape="model" chip height={380} label="Drawing the model…" />}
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
                  <strong>{acts.filter((a) => a.exits?.length).length + acts.filter((a) => a.join).length}</strong>{' '}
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
                    Click the green arrow on an activity to see its L5 tasks in their swimlanes.
                  </p>
                  <BpmnPanel xml={preview.bpmn_xml} fileName={`${node.code}_preview`} height={420} compact views />
                </>
              )}
            </>
          )}
        </section>
      )}
    </Modal>
  );
}

/** The swimlanes the tasks of an activity will have, with the number of tasks in each. */
function LaneDots({ a, roles }: { a: SpecActivity; roles: string[] }) {
  const count = new Map<string, number>();
  a.tasks
    .filter((t) => t.description.trim())
    .forEach((t) => {
      const who = t.performer || a.role;
      count.set(who, (count.get(who) ?? 0) + 1);
    });
  if (!count.size) return <span className="small muted">{a.role}</span>;
  return (
    <span className="wiz-lanes">
      {[...count].map(([role, n]) => (
        <span key={role} title={`${n} task${n === 1 ? '' : 's'} in the swimlane of ${role}`}>
          <i style={{ background: roleColor(roles.indexOf(role)) }} />
          {role}
          {count.size > 1 && <b>{n}</b>}
        </span>
      ))}
    </span>
  );
}

/** L5 tasks of one activity in the wizard: what, who (its swimlane), type, system and the other task details. */
function WizardTasks({
  a,
  no,
  roles,
  freqs,
  onChange,
  onNewRole,
}: {
  a: SpecActivity;
  no: string;
  roles: string[];
  freqs: string[];
  onChange: (tasks: SpecTask[]) => void;
  onNewRole: (name: string, tasks: SpecTask[]) => void;
}) {
  const [more, setMore] = useState<number | null>(null);
  const put = (j: number, patch: Partial<SpecTask>) => a.tasks.map((x, k) => (k === j ? { ...x, ...patch } : x));
  const swap = (j: number, d: -1 | 1) => {
    const list = [...a.tasks];
    [list[j], list[j + d]] = [list[j + d], list[j]];
    setMore(null);
    onChange(list);
  };
  return (
    <div className="wiz-acc__body">
      {a.tasks.length > 0 && (
        <div className="wiz-task wiz-task--head" aria-hidden="true">
          <span />
          <span>Task</span>
          <span>Performed by · swimlane</span>
          <span>Task type</span>
          <span>System screen</span>
          <span />
        </div>
      )}
      {a.tasks.map((t, j) => (
        <div key={j} className="wiz-task">
          <span className="wiz-task__no">
            {no}.{pad(j + 1)}
          </span>
          <input
            value={t.description}
            aria-label={`Task ${j + 1}`}
            placeholder="Verb + object, e.g. Compare quantities with the site record"
            maxLength={300}
            onChange={(e) => onChange(put(j, { description: e.target.value }))}
          />
          <RoleSelect
            value={t.performer || a.role}
            roles={roles}
            onChange={(r, isNew) => {
              const known = roles.find((x) => x.toLowerCase() === r.toLowerCase());
              if (isNew && !known) onNewRole(r, put(j, { performer: r }));
              else onChange(put(j, { performer: known ?? r }));
            }}
          />
          <select
            value={t.bpmn_type ?? ''}
            aria-label={`Type of task ${j + 1}`}
            onChange={(e) => onChange(put(j, { bpmn_type: e.target.value }))}
          >
            <option value="">Same as the activity</option>
            {TASK_TYPES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
          <input
            value={t.system_screen}
            aria-label={`System screen of task ${j + 1}`}
            placeholder="System > screen"
            maxLength={200}
            onChange={(e) => onChange(put(j, { system_screen: e.target.value }))}
          />
          <span className="wiz-task__tools">
            <button
              className="icon-btn icon-btn--sm"
              aria-label="Move task up"
              disabled={j === 0}
              onClick={() => swap(j, -1)}
            >
              <ArrowUp size={13} />
            </button>
            <button
              className="icon-btn icon-btn--sm"
              aria-label="Move task down"
              disabled={j === a.tasks.length - 1}
              onClick={() => swap(j, 1)}
            >
              <ArrowDown size={13} />
            </button>
            <button
              className={`icon-btn icon-btn--sm ${more === j ? 'is-on' : ''}`}
              aria-label="More details"
              aria-expanded={more === j}
              title="Control, waiting, form, rules, frequency"
              onClick={() => setMore(more === j ? null : j)}
            >
              <SlidersHorizontal size={13} />
            </button>
            <button
              className="icon-btn icon-btn--sm"
              aria-label="Remove task"
              onClick={() =>
                void formRemove({ what: 'Task', name: t.description, save: SAVE }, () => {
                  setMore(null);
                  onChange(a.tasks.filter((_x, k) => k !== j));
                })
              }
            >
              <Trash2 size={13} />
            </button>
          </span>
          {(more === j || t.is_control || t.may_wait) && (
            <div className="wiz-task__more">
              <label className="wiz-flag" title="The task verifies something — name the evidence">
                <input
                  type="checkbox"
                  checked={t.is_control}
                  onChange={(e) => onChange(put(j, { is_control: e.target.checked }))}
                />
                Control
              </label>
              {t.is_control && (
                <input
                  value={t.evidence_retained}
                  placeholder="Evidence retained, e.g. Signed measurement sheet"
                  onChange={(e) => onChange(put(j, { evidence_retained: e.target.value }))}
                />
              )}
              <label className="wiz-flag" title="Someone can wait on it — give the escalation">
                <input
                  type="checkbox"
                  checked={t.may_wait}
                  onChange={(e) => onChange(put(j, { may_wait: e.target.checked }))}
                />
                May wait
              </label>
              {t.may_wait && (
                <input
                  value={t.escalation_rule}
                  placeholder="Escalation, e.g. Remind after 2 days; escalate after 4"
                  onChange={(e) => onChange(put(j, { escalation_rule: e.target.value }))}
                />
              )}
            </div>
          )}
          {more === j && (
            <div className="wiz-task__more">
              <input
                value={t.transaction ?? ''}
                placeholder="Transaction"
                maxLength={150}
                onChange={(e) => onChange(put(j, { transaction: e.target.value }))}
              />
              <input
                value={t.form_used ?? ''}
                placeholder="Form used"
                maxLength={150}
                onChange={(e) => onChange(put(j, { form_used: e.target.value }))}
              />
              <input
                value={t.validation_rules ?? ''}
                placeholder="Validation rules"
                onChange={(e) => onChange(put(j, { validation_rules: e.target.value }))}
              />
              <select
                value={t.frequency ?? ''}
                aria-label="Frequency"
                onChange={(e) => onChange(put(j, { frequency: e.target.value }))}
              >
                <option value="">Frequency…</option>
                {[...new Set([...freqs, ...(t.frequency ? [t.frequency] : [])])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      ))}
      <button
        className="btn btn--sm"
        onClick={() => {
          onChange([...a.tasks, blankTask(a.tasks.at(-1)?.performer || a.role)]);
          formAdded('Task', SAVE);
        }}
      >
        <Plus size={13} /> Add a task
      </button>
    </div>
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
  const split = !isEnd && a.exits !== null;
  const exits = a.exits ?? [];
  const setExits = (e: Exit[]) => onChange({ exits: e });
  const patchExit = (at: number, p: Partial<Exit>) => setExits(exits.map((y, k) => (k === at ? { ...y, ...p } : y)));
  const [more, setMore] = useState(
    !!(a.join || a.next || a.boundary || a.partner || a.note || (a.marker && a.marker !== 'none')),
  );
  const targets = [
    ...activities.map((x, i) => ({
      value: x.key,
      label: `${pad(i + 1)} · ${x.name || kindOf(x.type)?.label || '(no name yet)'}`,
    })),
    { value: END, label: 'End of the process' },
  ];
  const after = activities[index + 1];
  const nextLabel = `The next row (${after ? `${pad(index + 2)} · ${after.name || kindOf(after.type)?.label || 'no name yet'}` : 'end of the process'})`;
  const place = (t: string) => {
    const at = activities.findIndex((x) => x.key === t);
    return at >= 0 ? pad(at + 1) : t === STOP ? 'stops here' : t;
  };
  const unlabelled = gateway === 'parallel' || gateway === 'event';
  const chips = [
    a.marker &&
      a.marker !== 'none' &&
      (a.marker === 'loop' ? '↻ loop' : a.marker === 'parallel' ? '⦀ multi-instance' : '≡ sequential'),
    a.join && `⋈ ${GATEWAY_KINDS.find((g) => g.id === a.join)?.short} join`,
    a.boundary && `◎ ${a.boundary.label || a.boundary.type}`,
    a.partner && `✉ ${a.partner}`,
    a.next && !split && `→ ${place(a.next)}`,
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
              ...(k?.group === 'end' ? { decision_point: '', exits: null, next: '' } : {}),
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
                      exits: [
                        { label: 'Yes', target: NEXT },
                        { label: 'No', target: a.key },
                      ],
                      next: '',
                    }
                  : { decision_point: '', exits: null, gateway: '' },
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
            {exits.map((x, j) => (
              <span key={j} className="wiz-exit">
                <input
                  value={x.label}
                  aria-label={`Path ${j + 1}`}
                  placeholder={unlabelled ? 'Label (optional)' : 'Answer'}
                  onChange={(e) => patchExit(j, { label: e.target.value })}
                />
                <ArrowRight size={13} />
                <select
                  value={x.target}
                  aria-label={`Path ${j + 1} goes to`}
                  className={x.target ? '' : 'is-required'}
                  onChange={(e) => patchExit(j, { target: e.target.value })}
                >
                  {!x.target && <option value="">go to…</option>}
                  <option value={NEXT}>{nextLabel}</option>
                  {targets.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button
                  className="icon-btn icon-btn--sm"
                  aria-label="Remove path"
                  onClick={() =>
                    void formRemove({ what: 'Path', name: x.label, save: SAVE }, () =>
                      setExits(exits.filter((_y, k) => k !== j)),
                    )
                  }
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))}
            <button
              className="link-btn"
              onClick={() => {
                setExits([...exits, { label: unlabelled ? '' : 'Other', target: NEXT }]);
                formAdded('Path', SAVE);
              }}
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
                <option value="">{nextLabel}</option>
                {targets
                  .filter((t) => t.value !== a.key)
                  .map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                <option value={STOP}>Nothing — this path stops here</option>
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
                          target: a.boundary?.target || after?.key || END,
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
  const { working } = useWorkingVersions(node.code);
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
    if (!file || (!check && !(await mayReplace(working)))) return;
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
        notify.success(generated(data.result));
        onDone(data.result);
      } else if (data.ok) {
        notify.success({
          key: 'check',
          title: 'The file is in order',
          text: 'Nothing is saved yet: import it to generate the model.',
        });
      } else {
        notify.warn({
          key: 'check',
          title: check ? 'The file needs corrections' : 'The model was not generated',
          text: `${data.problems.length} ${data.problems.length === 1 ? 'point' : 'points'} to correct, listed in the window by sheet and row. Nothing was saved.`,
        });
      }
    } catch (e) {
      setErr(e);
      notify.error(check ? 'The file was not checked' : 'The model was not generated', e);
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
          <button
            className="btn"
            disabled={!file || !!busy}
            aria-busy={busy === 'check'}
            onClick={() => void send(true)}
          >
            <ListChecks size={14} /> {busy === 'check' ? 'Checking…' : 'Check only'}
          </button>
          <button
            className="btn btn--primary"
            disabled={!file || !!busy}
            aria-busy={busy === 'import'}
            onClick={() => void send(false)}
          >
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
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => void downloadFile(`/processes/nodes/${node.code}/builder-template/`, 'the Excel template')}
            >
              <Download size={14} /> Download template
            </button>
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
      {busy && (
        <JobProgress title={busy === 'check' ? 'Checking the workbook' : 'Generating the model from the workbook'} />
      )}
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
            <BpmnPanel xml={result.bpmn_xml} fileName={`${node.code}_preview`} height={380} compact views />
          )}
        </>
      )}
    </Modal>
  );
}

// ================================================================== entry card + success
/** Their order is the order of the swimlanes (arrows in the row), so the heads do not sort; the borders move. */
const ROLE_COLUMNS: Column<never>[] = [
  { id: 'colour', label: '', name: 'Colour' },
  { id: 'name', label: 'Role name' },
  { id: 'kind', label: 'Kind' },
  { id: 'family', label: 'Sub job family (Oracle Fusion HCM)' },
  { id: 'actions', label: '' },
];

export function ModelBuilderCard({
  node,
  compact,
  onGenerated,
}: {
  node: ProcessNode;
  compact?: boolean;
  onGenerated?: (r: GenerateResult) => void;
}) {
  const [open, setOpen] = useState<'wizard' | 'excel' | 'list' | null>(null);
  const [done, setDone] = useState<GenerateResult | null>(null);
  const finish = (r: GenerateResult) => {
    setOpen(null);
    setDone(r.warnings?.length ? r : null); // notes to review stay on the page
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
            Enter the roles, activities, decisions and tasks; the Process Hub draws the BPMN model and fills everything
            in.
          </span>
        </div>
        <div className="mb-card__actions">
          {node.to_be_outline.length > 0 && (
            <button
              className="btn btn--primary btn--sm"
              title="Draw the model from the TO-BE activities of the process; the open draft is kept"
              onClick={() => setOpen('list')}
            >
              <Sparkles size={14} /> From the TO-BE activities
            </button>
          )}
          <button
            className={`btn btn--sm ${node.to_be_outline.length ? '' : 'btn--primary'}`}
            onClick={() => setOpen('wizard')}
          >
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
            Model generated in <strong>{done.version_label}</strong>: {count(done.roles, 'swimlane')},{' '}
            {count(done.activities, 'activity', 'activities')}, {count(done.events ?? 2, 'event')},{' '}
            {count(done.gateways, 'gateway')}, {count(done.tasks, 'task')}. The roles, activities and tasks below are
            filled.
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
      {open === 'list' && <GenerateDialog node={node} onClose={() => setOpen(null)} onDone={() => setOpen(null)} />}
      {open === 'excel' && <TemplateModal node={node} onClose={() => setOpen(null)} onDone={finish} />}
    </>
  );
}

export type { GenerateResult };
