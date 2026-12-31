/**
 * Element details next to the BPMN canvas: click an activity, gateway, event or lane in the model to see its
 * metadata (activity details and L5 tasks), how it measures against the modelling rules, and to edit it.
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  CheckCircle2,
  Cog,
  FileInput,
  FileOutput,
  Hand,
  Hourglass,
  Monitor,
  Timer,
  TriangleAlert,
  CircleAlert,
  CircleDot,
  CircleHelp,
  GitFork,
  Info,
  Link2,
  ListChecks,
  MousePointerClick,
  Pencil,
  Plus,
  ShieldCheck,
  Square,
  SquareMousePointer,
  UserRound,
  Workflow,
  X,
} from 'lucide-react';

import { useLanes, useSettings, useTasks } from '@/api/hooks';
import type { Activity, ProcessNode, Task } from '@/api/types';
import { Loading } from '@/components/Loading';
import {} from '@/components/ui';

import type { ElementBadge, SelectedElement } from './BpmnPanel';
import { toElementType } from './modelOps';
import { ActivityForm, TaskForm } from './StandardTabs';

const TASK_TYPES = new Set([
  'bpmn:Task',
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:ManualTask',
  'bpmn:ScriptTask',
  'bpmn:BusinessRuleTask',
  'bpmn:SendTask',
  'bpmn:ReceiveTask',
  'bpmn:CallActivity',
]);
const TYPE_LABEL: Record<string, string> = {
  'bpmn:Task': 'Task',
  'bpmn:UserTask': 'User task',
  'bpmn:ServiceTask': 'Service task',
  'bpmn:ManualTask': 'Manual task',
  'bpmn:ScriptTask': 'Script task',
  'bpmn:BusinessRuleTask': 'Business rule task',
  'bpmn:SendTask': 'Send task',
  'bpmn:ReceiveTask': 'Receive task',
  'bpmn:CallActivity': 'Call activity',
  'bpmn:SubProcess': 'Sub-process',
  'bpmn:ExclusiveGateway': 'Exclusive gateway (XOR)',
  'bpmn:ParallelGateway': 'Parallel gateway (AND)',
  'bpmn:InclusiveGateway': 'Inclusive gateway (OR)',
  'bpmn:EventBasedGateway': 'Event-based gateway',
  'bpmn:StartEvent': 'Start event',
  'bpmn:EndEvent': 'End event',
  'bpmn:IntermediateCatchEvent': 'Intermediate event',
  'bpmn:IntermediateThrowEvent': 'Intermediate event',
  'bpmn:BoundaryEvent': 'Boundary event',
  'bpmn:Lane': 'Lane (role)',
  'bpmn:Participant': 'Pool',
  'bpmn:SequenceFlow': 'Sequence flow',
  'bpmn:DataObjectReference': 'Data object',
  'bpmn:DataStoreReference': 'Data store',
  'bpmn:TextAnnotation': 'Annotation',
};

type Kind = 'process' | 'activity' | 'gateway' | 'event' | 'lane' | 'flow' | 'other';
function elementKind(t?: string): Kind {
  if (!t) return 'process';
  if (TASK_TYPES.has(t) || t === 'bpmn:SubProcess') return 'activity';
  if (t.includes('Gateway')) return 'gateway';
  if (t.includes('Event')) return 'event';
  if (t === 'bpmn:Lane' || t === 'bpmn:Participant') return 'lane';
  if (t === 'bpmn:SequenceFlow') return 'flow';
  return 'other';
}
const KIND_ICON: Record<Kind, typeof Cog> = {
  process: Workflow,
  activity: SquareMousePointer,
  gateway: GitFork,
  event: CircleDot,
  lane: UserRound,
  flow: ArrowRight,
  other: Info,
};

export interface Rule {
  label: string;
  ok: boolean;
  advice?: boolean;
}

const words = (s: string) => (s.match(/[\w'’/-]+/g) ?? []).length;

/** The modelling rules for one activity and its tasks (same rules as the Quality tab). */
export function activityRules(
  a: Activity,
  tasks: Task[],
  verbs: Set<string>,
  maxWords = 25,
  forbidden: string[] = [],
): Rule[] {
  const first = (a.name.trim().split(/\s+/)[0] ?? '').replace(/[^\w-]/g, '');
  const cap = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
  return [
    { label: 'Name is verb + object', ok: !verbs.size || verbs.has(cap), advice: true },
    { label: 'Performed by one role (lane)', ok: !!a.lane },
    { label: 'Description, input and output given', ok: !!(a.description && a.data_in && a.data_out), advice: true },
    { label: 'System named', ok: a.automation === 'Manual' || !!a.system },
    { label: 'Control point reads “Control: …”', ok: !a.control_point || /^\s*control:/i.test(a.control_point) },
    {
      label: 'Decision is a question with exits',
      ok: !a.decision_point || (a.decision_point.trim().endsWith('?') && !!a.decision_exits),
    },
    { label: 'Detailed into tasks', ok: tasks.length > 0, advice: true },
    { label: 'Each task has one performer and one system', ok: tasks.every((t) => t.performer && t.system_screen) },
    {
      label: `Tasks are one action, ≤ ${maxWords} words`,
      ok: tasks.every(
        (t) => words(t.description) <= maxWords && !forbidden.some((f) => t.description.toLowerCase().startsWith(f)),
      ),
    },
    { label: 'Control tasks name their evidence', ok: tasks.every((t) => !t.is_control || !!t.evidence_retained) },
    { label: 'Escalation where someone may wait', ok: tasks.every((t) => !t.may_wait || !!t.escalation_rule) },
  ];
}

/** Badges for the canvas, computed from the process activities. */
export function useBadges(activities: Activity[]): Record<string, ElementBadge> {
  return useMemo(() => {
    const out: Record<string, ElementBadge> = {};
    for (const a of activities) {
      const issues = [
        !a.lane,
        !a.description || !a.data_in || !a.data_out,
        a.automation !== 'Manual' && !a.system,
        !!a.control_point && !/^\s*control:/i.test(a.control_point),
        !!a.decision_point && (!a.decision_point.trim().endsWith('?') || !a.decision_exits),
        a.task_count === 0,
      ].filter(Boolean).length;
      out[a.task_id] = { tasks: a.task_count, control: !!a.control_point, decision: !!a.decision_point, issues };
    }
    return out;
  }, [activities]);
}

function RuleList({ rules }: { rules: Rule[] }) {
  return (
    <ul className="insp-rules">
      {rules.map((r) => (
        <li key={r.label} className={r.ok ? 'is-ok' : r.advice ? 'is-advice' : 'is-bad'}>
          {r.ok ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}
          {r.label}
        </li>
      ))}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  const empty = children === '' || children === null || children === undefined;
  return (
    <div className="insp-row">
      <dt>{label}</dt>
      <dd className={empty ? 'is-empty' : ''}>{empty ? '—' : children}</dd>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
  right,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <section className="insp-sec">
      <header>
        {icon}
        <h4>{title}</h4>
        {right}
      </header>
      {children}
    </section>
  );
}

export function ModelInspector({
  node,
  selected,
  activities,
  canEdit,
  isDraft,
  onClose,
}: {
  node: ProcessNode;
  selected: SelectedElement | null;
  activities: Activity[];
  canEdit: boolean;
  isDraft: boolean;
  onClose: () => void;
}) {
  const std = useSettings().data?.settings.standard;
  const verbs = useMemo(
    () =>
      new Set(
        (std?.approved_verbs ?? '')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
          .map((v) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()),
      ),
    [std?.approved_verbs],
  );
  const activity = selected ? activities.find((a) => a.task_id === selected.id) : undefined;
  // a box inside the L5 diagram of an activity is one of its tasks
  const around = selected?.activityId ? activities.find((a) => a.task_id === selected.activityId) : undefined;
  const isL5 = !!around && elementKind(selected?.type) === 'activity';
  const kind = elementKind(selected?.type);
  const typeLabel = !selected
    ? 'Process'
    : isL5
      ? `L5 task · ${TYPE_LABEL[selected.type] ?? 'Task'}`
      : activity && selected.type === 'bpmn:SubProcess' && activity.bpmn_type !== 'subProcess'
        ? `${TYPE_LABEL[toElementType(activity.bpmn_type)] ?? 'Activity'} · opens its L5 tasks`
        : (TYPE_LABEL[selected.type] ?? selected.type.replace('bpmn:', ''));
  const KindIcon = KIND_ICON[kind];

  return (
    <aside className="inspector" aria-label="Element details">
      <div className={`inspector__head inspector__head--${kind}`}>
        <span className="inspector__icon">
          <KindIcon size={17} />
        </span>
        <div className="inspector__title">
          <div className="inspector__type">{typeLabel}</div>
          <h3>{selected ? selected.name || <span className="muted">Unnamed</span> : node.name}</h3>
        </div>
        <button className="icon-btn icon-btn--sm" onClick={onClose} aria-label="Hide details" title="Hide details">
          <X size={14} />
        </button>
      </div>
      <div className="inspector__body">
        {!selected && <ProcessSummary node={node} activities={activities} verbs={verbs} />}
        {selected && isL5 && around && (
          <L5TaskDetails
            key={selected.id}
            activity={around}
            elementId={selected.id}
            order={selected.taskOrder}
            canEdit={canEdit}
          />
        )}
        {selected && !isL5 && !activity && selected.type === 'bpmn:SubProcess' && (
          <div className="insp-note">
            <Info size={15} />
            This sub-process groups activities: open it to see them. A new sub-process becomes one activity when you
            click “Save model” while it is still empty.
          </div>
        )}
        {selected &&
          !isL5 &&
          (TASK_TYPES.has(selected.type) || activity) &&
          (activity ? (
            <ActivityDetails
              key={activity.id}
              node={node}
              activity={activity}
              canEdit={canEdit}
              verbs={verbs}
              std={std}
            />
          ) : (
            <div className="insp-note">
              <Info size={15} />
              {isDraft
                ? 'This activity is new in the draft. Click “Save model” to register it, then add its details and tasks here.'
                : 'This activity is not part of the current model, so it has no details. Open the current version to see them.'}
            </div>
          ))}
        {selected && selected.type.includes('Gateway') && <GatewayDetails el={selected} />}
        {selected && selected.type === 'bpmn:StartEvent' && (
          <Section title="Trigger" icon={<CircleDot size={15} />}>
            <dl className="insp-kv">
              <Row label="Process trigger">{node.start_trigger}</Row>
              <Row label="Event name">{selected.name}</Row>
            </dl>
            <RuleList
              rules={[
                { label: 'Named after one observable event', ok: !!selected.name },
                { label: 'Matches the process trigger', ok: !!node.start_trigger, advice: true },
              ]}
            />
          </Section>
        )}
        {selected && selected.type === 'bpmn:EndEvent' && (
          <Section title="Outcome" icon={<Square size={15} />}>
            <dl className="insp-kv">
              <Row label="Process outcome">{node.outcome}</Row>
              <Row label="Event name">{selected.name}</Row>
            </dl>
            <RuleList rules={[{ label: 'Named after the outcome reached', ok: !!selected.name }]} />
          </Section>
        )}
        {selected && selected.type === 'bpmn:Lane' && (
          <LaneDetails node={node} el={selected} activities={activities} around={around} />
        )}
        {selected && selected.type === 'bpmn:SequenceFlow' && (
          <Section title="Flow" icon={<GitFork size={15} />}>
            <dl className="insp-kv">
              <Row label="Label">{selected.name}</Row>
            </dl>
            <p className="small muted">Label the flows that leave a decision with its answer, e.g. “Yes” / “No”.</p>
          </Section>
        )}
        {selected?.documentation && !activity && (
          <Section title="Documentation in the model" icon={<Info size={15} />}>
            <p className="small">{selected.documentation}</p>
          </Section>
        )}
      </div>
    </aside>
  );
}

function ProcessSummary({
  node,
  activities,
  verbs,
}: {
  node: ProcessNode;
  activities: Activity[];
  verbs: Set<string>;
}) {
  const std = useSettings().data?.settings.standard;
  const lo = std?.activities_min ?? 5;
  const hi = std?.activities_max ?? 15;
  const tasks = activities.reduce((n, a) => n + a.task_count, 0);
  const complete = activities.filter((a) => a.description && a.data_in && a.data_out && a.task_count > 0).length;
  return (
    <>
      <div className="insp-note insp-note--hint">
        <MousePointerClick size={15} /> Click an activity, gateway, event or lane in the model to see its details.
      </div>
      <Section title="This model" icon={<ListChecks size={15} />}>
        <dl className="insp-kv">
          <Row label="Activities">{activities.length}</Row>
          <Row label="Tasks">{tasks}</Row>
          <Row label="Fully described">{`${complete} of ${activities.length}`}</Row>
          <Row label="Trigger">{node.start_trigger}</Row>
          <Row label="Outcome">{node.outcome}</Row>
        </dl>
        <RuleList
          rules={[
            { label: `${lo} to ${hi} activities`, ok: activities.length >= lo && activities.length <= hi },
            { label: 'Every activity sits in a lane', ok: activities.every((a) => !!a.lane) },
            {
              label: 'Activity names are verb + object',
              ok:
                !verbs.size ||
                activities.every((a) =>
                  verbs.has((a.name.split(/\s+/)[0] ?? '').replace(/^\w/, (c) => c.toUpperCase())),
                ),
              advice: true,
            },
          ]}
        />
      </Section>
      <Section title="Badges on the model" icon={<Info size={15} />}>
        <ul className="insp-legend">
          <li>
            <span className="xc-ov__b xc-ov__b--tasks">3</span> number of tasks
          </li>
          <li>
            <span className="xc-ov__b xc-ov__b--control">C</span> control point
          </li>
          <li>
            <span className="xc-ov__b xc-ov__b--decision">?</span> decision point
          </li>
          <li>
            <span className="xc-ov__b xc-ov__b--issues">!</span> details to complete
          </li>
        </ul>
      </Section>
    </>
  );
}

function Score({ rules }: { rules: Rule[] }) {
  const met = rules.filter((r) => r.ok).length;
  const must = rules.filter((r) => !r.ok && !r.advice).length;
  const pct = Math.round((met / Math.max(1, rules.length)) * 100);
  const tone = must ? 'bad' : met === rules.length ? 'ok' : 'warn';
  return (
    <div className={`insp-score insp-score--${tone}`}>
      <div className="insp-score__top">
        <span>
          {tone === 'ok' ? <BadgeCheck size={15} /> : <TriangleAlert size={15} />}
          {tone === 'ok'
            ? 'Meets the modelling standard'
            : must
              ? `${must} rule${must > 1 ? 's' : ''} to fix`
              : 'Advice to improve'}
        </span>
        <strong>
          {met}/{rules.length}
        </strong>
      </div>
      <div className="insp-score__bar">
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Description text; lines such as “Steps: …” or “Role: …” are shown as labelled rows. */
function Description({ text }: { text: string }) {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const prose: string[] = [];
  const kv: [string, string][] = [];
  for (const l of lines) {
    const m = /^([A-Z][\w ]{1,24}):\s*(.+)$/.exec(l);
    if (m) kv.push([m[1], m[2]]);
    else prose.push(l);
  }
  return (
    <>
      {prose.length > 0 && <p className="insp-desc">{prose.join('\n')}</p>}
      {kv.length > 0 && (
        <dl className="insp-desc-kv">
          {kv.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                {k.toLowerCase() === 'steps' ? (
                  <ol>
                    {v.split(/\s*·\s*/).map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ol>
                ) : (
                  v
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** The L5 task a box of an activity's own diagram draws. */
function L5TaskDetails({
  activity,
  elementId,
  order,
  canEdit,
}: {
  activity: Activity;
  elementId: string;
  /** position among the tasks of the activity, for a box that exists in the Tasks (L5) view only */
  order?: number;
  canEdit: boolean;
}) {
  const q = useTasks(activity.id);
  const [edit, setEdit] = useState(false);
  const tasks = [...(q.data ?? [])].sort((a, b) => a.order - b.order);
  const t = tasks.find((x) => x.element_id === elementId) ?? (order ? tasks[order - 1] : undefined);
  if (q.isLoading) return <Loading rows={6} label="Loading the task…" />;
  if (!t)
    return (
      <div className="insp-note">
        <Info size={15} />
        This task is new in the diagram. Click “Save model” to add it to the L5 tasks of “{activity.name}”, then
        complete its details here.
      </div>
    );
  return (
    <>
      <div className="insp-chips">
        <span className="insp-seq">{t.sequence}</span>
        {t.is_control && <span className="insp-flag">Control</span>}
        {t.may_wait && <span className="insp-flag">May wait</span>}
        {canEdit && (
          <button className="btn btn--sm btn--ghost insp-chips__edit" onClick={() => setEdit(true)}>
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>
      <Section title="Task" icon={<ListChecks size={15} />}>
        <dl className="insp-kv">
          <Row label="Activity">{`${activity.sequence} ${activity.name}`}</Row>
          <Row label="Performer">{t.performer}</Row>
          <Row label="System screen">{t.system_screen}</Row>
          <Row label="Transaction">{t.transaction}</Row>
          <Row label="Form used">{t.form_used}</Row>
          <Row label="Validation rules">{t.validation_rules}</Row>
          <Row label="Evidence">{t.evidence_retained}</Row>
          <Row label="Escalation">{t.escalation_rule}</Row>
          <Row label="Frequency">{t.frequency}</Row>
        </dl>
        <RuleList
          rules={[
            { label: 'One performer — its swimlane', ok: !!t.performer },
            { label: 'One system', ok: !!t.system_screen },
          ]}
        />
      </Section>
      {edit && <TaskForm activity={activity} task={t} onClose={() => setEdit(false)} />}
    </>
  );
}

const AUTO_ICON = { Automated: Bot, Manual: Hand } as Record<string, typeof Cog>;

function ActivityDetails({
  node,
  activity: a,
  canEdit,
  verbs,
  std,
}: {
  node: ProcessNode;
  activity: Activity;
  canEdit: boolean;
  verbs: Set<string>;
  std?: { task_max_words: number; forbidden_task_starts: string };
}) {
  const q = useTasks(a.id);
  const tasks = (q.data ?? []).slice().sort((x, y) => x.order - y.order);
  const [tab, setTab] = useState<'overview' | 'tasks' | 'rules'>('overview');
  const [editAct, setEditAct] = useState(false);
  const [editTask, setEditTask] = useState<Partial<Task> | null>(null);
  const forbidden = (std?.forbidden_task_starts ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const rules = activityRules(a, tasks, verbs, std?.task_max_words ?? 25, forbidden);
  const AutoIcon = AUTO_ICON[a.automation] ?? Cog;
  const openRules = rules.filter((r) => !r.ok).length;
  const mustFix = rules.some((r) => !r.ok && !r.advice);

  return (
    <>
      <div className="insp-chips">
        <span className="insp-seq">{a.sequence}</span>
        <span className={`insp-auto insp-auto--${a.automation.toLowerCase().replace(/[^a-z]/g, '')}`}>
          <AutoIcon size={12} /> {a.automation}
        </span>
        {a.traceable && <span className="insp-flag">Traceable</span>}
        {canEdit && (
          <button className="btn btn--sm btn--ghost insp-chips__edit" onClick={() => setEditAct(true)}>
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>
      <Score rules={rules} />

      <div className="insp-tabs" role="tablist">
        {(
          [
            ['overview', 'Overview', null],
            ['tasks', 'Tasks', tasks.length],
            ['rules', 'Standard', openRules || null],
          ] as const
        ).map(([k, l, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'is-on' : ''}
            onClick={() => setTab(k)}
          >
            {l}
            {n !== null && (
              <span className={`insp-tabs__n ${k === 'rules' ? (mustFix ? 'is-bad' : 'is-warn') : ''}`}>{n}</span>
            )}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="insp-facts">
            <div>
              <UserRound size={14} />
              <span>Role</span>
              <strong className={a.lane ? '' : 'is-empty'}>{a.lane || 'Not set'}</strong>
            </div>
            <div>
              <Monitor size={14} />
              <span>System</span>
              <strong className={a.system || a.automation === 'Manual' ? '' : 'is-empty'}>
                {a.system || (a.automation === 'Manual' ? 'None (manual)' : 'Not set')}
              </strong>
            </div>
            <div>
              <Timer size={14} />
              <span>SLA</span>
              <strong className={a.sla ? '' : 'is-muted'}>{a.sla || '—'}</strong>
            </div>
          </div>

          <section className="insp-block">
            <h5>Description</h5>
            {a.description ? <Description text={a.description} /> : <p className="insp-missing">No description yet.</p>}
          </section>

          <section className="insp-io">
            <div>
              <h5>
                <FileInput size={13} /> Input
              </h5>
              <p className={a.data_in ? '' : 'insp-missing'}>{a.data_in || 'Not set'}</p>
            </div>
            <ArrowRight size={16} className="insp-io__arrow" />
            <div>
              <h5>
                <FileOutput size={13} /> Output
              </h5>
              <p className={a.data_out ? '' : 'insp-missing'}>{a.data_out || 'Not set'}</p>
            </div>
          </section>

          {a.control_point && (
            <div className="insp-callout insp-callout--control">
              <ShieldCheck size={15} />
              <div>
                <h5>Control point</h5>
                {a.control_point}
              </div>
            </div>
          )}
          {a.decision_point && (
            <div className="insp-callout insp-callout--decision">
              <CircleHelp size={15} />
              <div>
                <h5>Decision</h5>
                {a.decision_point}
                {a.decision_exits && <div className="insp-callout__sub">Exits: {a.decision_exits}</div>}
              </div>
            </div>
          )}
          {a.handoff_to && (
            <div className="insp-callout insp-callout--handoff">
              <Link2 size={15} />
              <div>
                <h5>Hands off to</h5>
                <a className="proc-link" href={`/library/${a.handoff_to}`}>
                  {a.handoff_to}
                </a>
              </div>
            </div>
          )}
          {tasks.length > 0 && (
            <button className="insp-more" onClick={() => setTab('tasks')}>
              <ListChecks size={14} /> See the{' '}
              {tasks.length > 1 ? `${tasks.length} tasks that carry` : 'task that carries'} it out
              <ArrowRight size={13} />
            </button>
          )}
        </>
      )}

      {tab === 'tasks' && (
        <>
          {q.isLoading ? (
            <Loading rows={4} label="Loading the tasks…" />
          ) : tasks.length ? (
            <ol className="insp-steps">
              {tasks.map((t) => (
                <li key={t.id}>
                  <span className="insp-steps__dot">{t.order}</span>
                  <div className="insp-steps__card">
                    <div className="insp-steps__top">
                      <code>{t.sequence}</code>
                      {t.is_control && (
                        <span className="insp-tag insp-tag--control">
                          <ShieldCheck size={11} /> Control
                        </span>
                      )}
                      {t.may_wait && (
                        <span className="insp-tag insp-tag--wait">
                          <Hourglass size={11} /> May wait
                        </span>
                      )}
                      {canEdit && (
                        <button className="icon-btn icon-btn--sm" aria-label="Edit task" onClick={() => setEditTask(t)}>
                          <Pencil size={12} />
                        </button>
                      )}
                    </div>
                    <div className="insp-steps__desc">{t.description}</div>
                    <div className="insp-steps__who">
                      <span className={t.performer ? '' : 'is-bad'}>
                        <UserRound size={11} /> {t.performer || 'No performer'}
                      </span>
                      <span className={t.system_screen ? '' : 'is-bad'}>
                        <Monitor size={11} /> {t.system_screen || 'No system'}
                      </span>
                    </div>
                    {(t.validation_rules || t.is_control || t.may_wait) && (
                      <dl className="insp-steps__more">
                        {t.validation_rules && (
                          <>
                            <dt>Rules</dt>
                            <dd>{t.validation_rules}</dd>
                          </>
                        )}
                        {t.is_control && (
                          <>
                            <dt>Evidence</dt>
                            <dd className={t.evidence_retained ? '' : 'is-bad'}>{t.evidence_retained || 'Missing'}</dd>
                          </>
                        )}
                        {t.may_wait && (
                          <>
                            <dt>Escalation</dt>
                            <dd className={t.escalation_rule ? '' : 'is-bad'}>{t.escalation_rule || 'Missing'}</dd>
                          </>
                        )}
                      </dl>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="insp-empty">
              <ListChecks size={22} />
              <p>No tasks yet. Describe, step by step, how one person carries out this activity.</p>
            </div>
          )}
          {canEdit && (
            <button
              className="btn btn--sm insp-add"
              onClick={() =>
                setEditTask({ order: (tasks.at(-1)?.order ?? 0) + 1, performer: a.lane, system_screen: a.system })
              }
            >
              <Plus size={13} /> Add task
            </button>
          )}
        </>
      )}

      {tab === 'rules' && (
        <section className="insp-block">
          <RuleList rules={rules} />
          <p className="small muted insp-rules__foot">
            Red = must fix before approval · amber = advice. Same checks as the Quality tab.
          </p>
        </section>
      )}

      {editAct && <ActivityForm activity={a} node={node} onClose={() => setEditAct(false)} />}
      {editTask && <TaskForm activity={a} task={editTask} onClose={() => setEditTask(null)} />}
    </>
  );
}

function GatewayDetails({ el }: { el: SelectedElement }) {
  const exclusive = el.type === 'bpmn:ExclusiveGateway' || el.type === 'bpmn:InclusiveGateway';
  const splitting = el.outgoing.length > 1;
  return (
    <Section title={splitting ? 'Decision' : 'Merge'} icon={<GitFork size={15} />}>
      <dl className="insp-kv">
        <Row label="Question">{el.name}</Row>
        <Row label="Paths out">
          {el.outgoing.length ? (
            <ul className="insp-paths">
              {el.outgoing.map((o, i) => (
                <li key={i}>
                  <strong>{o.name || <span className="muted">no label</span>}</strong> → {o.target || '…'}
                </li>
              ))}
            </ul>
          ) : (
            ''
          )}
        </Row>
      </dl>
      {exclusive && splitting && (
        <RuleList
          rules={[
            { label: 'Named as a question ending with “?”', ok: el.name.trim().endsWith('?') },
            { label: 'Every path is labelled with its answer', ok: el.outgoing.every((o) => !!o.name) },
          ]}
        />
      )}
      {!splitting && (
        <p className="small muted">A gateway with one path out joins paths back together and needs no name.</p>
      )}
    </Section>
  );
}

function LaneDetails({
  node,
  el,
  activities,
  around,
}: {
  node: ProcessNode;
  el: SelectedElement;
  activities: Activity[];
  /** set for a swimlane inside the L5 diagram of an activity */
  around?: Activity;
}) {
  const inner = (useTasks(around?.id ?? null).data ?? []).filter((t) => (t.performer || around?.lane) === el.name);
  const lanes = useLanes(node.code).data ?? [];
  const lane = lanes.find((l) => l.name === el.name);
  const acts = activities.filter((a) => a.lane === el.name);
  return (
    <Section title="Role" icon={<UserRound size={15} />}>
      <dl className="insp-kv">
        <Row label="Type">{lane ? (lane.is_external ? 'External party' : 'Al-Ayuni role') : ''}</Row>
        <Row label="Sub job family">{lane?.sub_job_family_name ?? ''}</Row>
        <Row label="Job family">{lane?.job_family_name ?? ''}</Row>
        {around && <Row label="L5 tasks">{inner.map((t) => `${t.sequence} ${t.description}`).join(' · ')}</Row>}
        <Row label="Activities">{acts.map((a) => `${a.sequence} ${a.name}`).join(' · ')}</Row>
      </dl>
      <RuleList
        rules={[
          { label: 'Named after a job role, not a person', ok: !!el.name },
          {
            label: 'Linked to a sub job family (or external)',
            ok: !!lane && (lane.is_external || !!lane.sub_job_family),
          },
        ]}
      />
      <p className="small muted">Change the role on the Activities (L4) &amp; Tasks (L5) tab (Roles · swimlanes).</p>
    </Section>
  );
}
