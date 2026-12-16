/**
 * Activities (L4) & Tasks (L5) — build a process from lists: roles (swimlanes) → L4 activities → L5 tasks.
 * Every structural change is made on the BPMN model of the working draft, so the diagram follows at once;
 * changes made on the diagram come back here when the model is saved.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleHelp,
  FileCode2,
  FilePenLine,
  GitBranchPlus,
  Hand,
  Inbox,
  Info,
  ListPlus,
  Lock,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat,
  Send,
  ShieldCheck,
  Square,
  Table2,
  Trash2,
  UserRound,
  Users,
  Workflow,
  X,
} from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useActivities, useLanes, useSettings, useTasks } from '@/api/hooks';
import type { Activity, Lane, ProcessNode, Task } from '@/api/types';
import { Badge, Empty, ErrorBox, SearchBox, Spinner } from '@/components/ui';

import { ModelBuilderCard } from './ModelBuilder';
import { ModelEditorProvider, useModelEditor, type ModelEditor } from './modelEditor';
import { ACTIVITY_TYPES, toElementType } from './modelOps';
import { RoleForm, roleColor } from './RoleForm';
import { ActivityForm, TaskForm } from './StandardTabs';

const TYPE_ICON: Record<string, typeof Bot> = {
  'bpmn:UserTask': UserRound,
  'bpmn:ServiceTask': Bot,
  'bpmn:ManualTask': Hand,
  'bpmn:ScriptTask': FileCode2,
  'bpmn:BusinessRuleTask': Table2,
  'bpmn:SendTask': Send,
  'bpmn:ReceiveTask': Inbox,
  'bpmn:CallActivity': Repeat,
  'bpmn:Task': Square,
};
export const typeLabel = (bpmnType: string) =>
  ACTIVITY_TYPES.find((t) => t.type === toElementType(bpmnType))?.label ??
  (bpmnType === 'subProcess' ? 'Sub-process' : bpmnType);

// ------------------------------------------------------------------ working version banner
export function WorkingBanner({ editor, onOpenModel }: { editor: ModelEditor; onOpenModel?: () => void }) {
  const [err, setErr] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const w = editor.working;
  if (!w) return null;
  const tone = editor.state === 'draft' ? 'draft' : editor.state === 'review' ? 'review' : 'approved';
  return (
    <div className={`work-banner work-banner--${tone}`}>
      <span className="work-banner__icon">
        {editor.state === 'draft' ? <FilePenLine size={18} /> : <Lock size={18} />}
      </span>
      <div className="work-banner__text">
        <strong>
          {editor.state === 'draft' && `You are editing the To-Be v${w.version} draft`}
          {editor.state === 'review' && `To-Be v${w.version} is in review — read only`}
          {editor.state === 'approved' && `To-Be v${w.version} is approved — read only`}
        </strong>
        <span>
          {editor.state === 'draft' &&
            'Every change here — roles, activities, names, order — is made in the BPMN model of this draft at once. Submit it for approval from the Model tab when ready.'}
          {editor.state === 'review' && 'Wait for the approvers, or ask them to return it, before changing it.'}
          {editor.state === 'approved' &&
            (editor.needsDraft
              ? 'To add or change roles, activities or tasks, start a new draft. The approved version stays live until the draft is approved.'
              : 'You can view it; modelers of this process can change it through a new draft.')}
        </span>
        <ErrorBox error={err} />
      </div>
      <div className="work-banner__actions">
        {editor.needsDraft && (
          <button
            className="btn btn--primary"
            disabled={pending}
            onClick={async () => {
              setErr(null);
              setPending(true);
              try {
                await editor.startDraft();
              } catch (e) {
                setErr(e);
              } finally {
                setPending(false);
              }
            }}
          >
            <GitBranchPlus size={15} /> {pending ? 'Starting…' : 'Start a new draft'}
          </button>
        )}
        {onOpenModel && (
          <button className="btn btn--ghost" onClick={onOpenModel}>
            <Workflow size={15} /> Open the model
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ role picker
/** Role (swimlane) dropdown with "+ New role…" that adds a swimlane. */
export function RoleSelect({
  value,
  roles,
  onChange,
  disabled,
  allowNew = true,
  placeholder = 'Choose a role…',
  id,
}: {
  value: string;
  roles: string[];
  onChange: (role: string, isNew: boolean) => void;
  disabled?: boolean;
  allowNew?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const known = roles.some((r) => r.toLowerCase() === value.toLowerCase());
  if (adding)
    return (
      <span className="role-new">
        <input
          autoFocus
          value={name}
          placeholder="New role, e.g. Site Engineer"
          maxLength={150}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) {
              onChange(name.trim(), true);
              setAdding(false);
              setName('');
            }
            if (e.key === 'Escape') setAdding(false);
          }}
        />
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          aria-label="Add role"
          disabled={!name.trim()}
          onClick={() => {
            onChange(name.trim(), true);
            setAdding(false);
            setName('');
          }}
        >
          <Check size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn--sm" aria-label="Cancel" onClick={() => setAdding(false)}>
          <X size={14} />
        </button>
      </span>
    );
  return (
    <span className="role-select">
      <i style={{ background: value ? roleColor(roles.indexOf(value)) : 'transparent' }} />
      <select
        id={id}
        value={known || !value ? value : `__other:${value}`}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === '__new') setAdding(true);
          else if (!e.target.value.startsWith('__other:')) onChange(e.target.value, false);
        }}
      >
        {!value && <option value="">{placeholder}</option>}
        {value && !known && <option value={`__other:${value}`}>{value} (not a swimlane)</option>}
        {roles.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
        {allowNew && <option value="__new">+ New role…</option>}
      </select>
    </span>
  );
}

// ------------------------------------------------------------------ the tab
export function ActivitiesTab({
  node,
  canEdit,
  onOpenModel,
}: {
  node: ProcessNode;
  canEdit: boolean;
  onOpenModel?: () => void;
}) {
  const editor = useModelEditor(node, canEdit);
  return (
    <ModelEditorProvider value={editor}>
      <Builder node={node} editor={editor} onOpenModel={onOpenModel} />
    </ModelEditorProvider>
  );
}

function Builder({ node, editor, onOpenModel }: { node: ProcessNode; editor: ModelEditor; onOpenModel?: () => void }) {
  const acts = useActivities({ process__code: node.code, in_current_model: true });
  const lanesQ = useLanes(node.code);
  const cfg = useSettings().data?.settings.standard;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [err, setErr] = useState<unknown>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [details, setDetails] = useState<Activity | null>(null);
  const [roleFilter, setRoleFilter] = useState('');
  const all = useMemo(
    () => (acts.data ?? []).slice().sort((a, b) => a.order - b.order || a.sequence.localeCompare(b.sequence)),
    [acts.data],
  );
  const lanes = useMemo(() => (lanesQ.data ?? []).filter((l) => l.in_model), [lanesQ.data]);
  const roles = useMemo(() => lanes.map((l) => l.name), [lanes]);
  const edit = editor.canChange;

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 3500);
    return () => clearTimeout(t);
  }, [flash]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setErr(null);
    try {
      await fn();
      if (done) setFlash(done);
    } catch (e) {
      setErr(e);
    }
  };

  if (acts.isLoading || lanesQ.isLoading) return <Spinner />;
  const rows = all.filter(
    (a) =>
      (!roleFilter || a.lane === roleFilter) &&
      (!q || `${a.sequence} ${a.name} ${a.lane} ${a.system}`.toLowerCase().includes(q.toLowerCase())),
  );
  const lo = cfg?.activities_min ?? 5;
  const hi = cfg?.activities_max ?? 15;
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const index = (a: Activity) => all.findIndex((x) => x.id === a.id);
  const sameParent = (a: Activity) => all.filter((x) => x.parent_task === a.parent_task);

  return (
    <section className="builder-page">
      <WorkingBanner editor={editor} onOpenModel={onOpenModel} />
      {editor.state !== 'review' && node.can_edit && <ModelBuilderCard node={node} />}
      <ol className="build-steps" aria-label="How to build the process">
        <li className={roles.length ? 'is-done' : ''}>
          <span>1</span>
          <div>
            <strong>Roles</strong>
            <small>Who does the work — each role is a swimlane</small>
          </div>
        </li>
        <li className={all.length >= 2 ? 'is-done' : ''}>
          <span>2</span>
          <div>
            <strong>Activities (L4)</strong>
            <small>What happens, in order, and which role does it</small>
          </div>
        </li>
        <li className={all.some((a) => a.task_count) ? 'is-done' : ''}>
          <span>3</span>
          <div>
            <strong>Tasks (L5)</strong>
            <small>How one person carries out each activity</small>
          </div>
        </li>
        <li>
          <span>4</span>
          <div>
            <strong>Details & model</strong>
            <small>System, input/output, SLA, controls — the diagram follows</small>
          </div>
        </li>
      </ol>
      {flash && (
        <div className="alert alert--ok small builder-flash" role="status">
          <Check size={14} /> {flash}
        </div>
      )}
      <ErrorBox error={err} />

      <div className="builder">
        <RolesColumn
          node={node}
          editor={editor}
          lanes={lanes}
          stale={(lanesQ.data ?? []).filter((l) => !l.in_model)}
          activities={all}
          filter={roleFilter}
          onFilter={setRoleFilter}
          run={run}
        />

        <div className="builder__main">
          <div className="builder__head">
            <div>
              <h3>Activities (L4)</h3>
              <span className="small muted">In the order the work flows. Open one to see and add its tasks.</span>
            </div>
            <Badge tone={all.length >= lo && all.length <= hi ? 'ok' : 'warn'}>
              {all.length} activities{all.length >= lo && all.length <= hi ? '' : ` · aim for ${lo}–${hi}`}
            </Badge>
          </div>
          <div className="toolbar">
            <SearchBox value={q} onChange={setQ} placeholder="Search activities" />
            {roleFilter && (
              <button className="chip is-on" onClick={() => setRoleFilter('')}>
                Role: {roleFilter} <X size={12} />
              </button>
            )}
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => setOpen(open.size ? new Set() : new Set(all.map((a) => a.id)))}
            >
              {open.size ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}{' '}
              {open.size ? 'Collapse all' : 'Show all tasks'}
            </button>
          </div>

          <ol className="act-list">
            {rows.map((a) => {
              const i = index(a);
              const siblings = sameParent(a);
              const si = siblings.findIndex((x) => x.id === a.id);
              return (
                <Fragment key={a.id}>
                  {a.parent_task &&
                    (si === 0 || !rows.some((r) => r.parent_task === a.parent_task && r.order < a.order)) && (
                      <li className="act-group">
                        <Workflow size={13} /> Sub-process · {a.parent_name}
                      </li>
                    )}
                  <ActivityCard
                    a={a}
                    roles={roles}
                    open={open.has(a.id)}
                    onToggle={() => toggle(a.id)}
                    canChange={edit}
                    busy={editor.busy}
                    first={si === 0}
                    last={si === siblings.length - 1}
                    onRename={(name) =>
                      run(
                        () => editor.apply([{ op: 'renameActivity', id: a.task_id, name }]),
                        `Activity renamed to “${name}”.`,
                      )
                    }
                    onRole={(role, isNew) =>
                      run(
                        () => editor.apply([{ op: 'setActivityRole', id: a.task_id, role }]),
                        isNew
                          ? `Role “${role}” added as a swimlane; ${a.sequence} moved into it.`
                          : `${a.sequence} is now performed by ${role} — moved to its swimlane.`,
                      )
                    }
                    onType={(type) =>
                      run(
                        () => editor.apply([{ op: 'setActivityType', id: a.task_id, type }]),
                        `${a.sequence} is now a ${ACTIVITY_TYPES.find((t) => t.type === type)?.label.toLowerCase()}.`,
                      )
                    }
                    onMove={(dir) => {
                      const target =
                        dir < 0 ? (si >= 2 ? siblings[si - 2].task_id : 'START') : siblings[si + 1]?.task_id;
                      if (target)
                        void run(
                          () => editor.apply([{ op: 'moveActivity', id: a.task_id, after: target }]),
                          `${a.name} moved ${dir < 0 ? 'up' : 'down'}.`,
                        );
                    }}
                    onDelete={() =>
                      window.confirm(
                        `Remove activity ${a.sequence} “${a.name}” from the model${a.task_count ? ` with its ${a.task_count} task(s)` : ''}?\n\nIts predecessors are connected to what came after it.`,
                      ) &&
                      run(
                        () => editor.apply([{ op: 'deleteActivity', id: a.task_id }]),
                        `Activity “${a.name}” removed.`,
                      )
                    }
                    onDetails={() => setDetails(a)}
                    insertAfter={
                      <InsertActivity
                        roles={roles}
                        defaultRole={a.lane}
                        label={`Insert after ${a.sequence}`}
                        compact
                        onAdd={(name, role, type) =>
                          run(
                            () => editor.apply([{ op: 'addActivity', name, role, type, after: a.task_id }]),
                            `“${name}” added after ${a.sequence}.`,
                          )
                        }
                      />
                    }
                    index={i}
                  />
                </Fragment>
              );
            })}
          </ol>
          {!rows.length && (
            <Empty>{all.length ? 'No activity matches.' : 'No activity yet — add the first one below.'}</Empty>
          )}
          {edit && (
            <div className="act-add">
              <h4>
                <ListPlus size={16} /> Add an activity at the end
              </h4>
              <InsertActivity
                roles={roles}
                defaultRole={all.at(-1)?.lane ?? roles[0] ?? ''}
                label="Add activity"
                onAdd={(name, role, type) =>
                  run(() => editor.apply([{ op: 'addActivity', name, role, type }]), `Activity “${name}” added.`)
                }
              />
              <p className="small muted">
                Name it verb + object (e.g. <em>Approve purchase order</em>). One role per activity — when the role
                changes, start a new activity. It is drawn in the model at once, in the role’s swimlane.
              </p>
            </div>
          )}
        </div>
      </div>
      {details && <ActivityForm activity={details} node={node} onClose={() => setDetails(null)} />}
    </section>
  );
}

// ------------------------------------------------------------------ roles column
function RolesColumn({
  node,
  editor,
  lanes,
  stale,
  activities,
  filter,
  onFilter,
  run,
}: {
  node: ProcessNode;
  editor: ModelEditor;
  lanes: Lane[];
  stale: Lane[];
  activities: Activity[];
  filter: string;
  onFilter: (r: string) => void;
  run: (fn: () => Promise<unknown>, done?: string) => Promise<void>;
}) {
  const [form, setForm] = useState<Partial<Lane> | null>(null);
  const del = useAction((id: number) => api.del(`/processes/lanes/${id}/`), [['lanes']]);
  const edit = editor.canChange;
  const noLanes = !lanes.length && activities.length > 0;
  return (
    <aside className="builder__roles">
      <div className="builder__head">
        <div>
          <h3>Roles · swimlanes</h3>
          <span className="small muted">Each role is a swimlane of the model.</span>
        </div>
        {edit && (
          <button className="btn btn--sm btn--primary" onClick={() => setForm({ is_external: false })}>
            <Plus size={13} /> Role
          </button>
        )}
      </div>
      {noLanes && (
        <div className="insp-note insp-note--hint small">
          <Info size={14} />
          <span>
            The model has no swimlanes yet. Add the first role — every current activity is put in it; then give each
            activity its own role.
          </span>
        </div>
      )}
      <ul className="lane-list">
        {lanes.map((l, i) => {
          const n = activities.filter((a) => a.lane === l.name).length;
          return (
            <li key={l.id} className={filter === l.name ? 'is-on' : ''}>
              <button className="lane-list__main" onClick={() => onFilter(filter === l.name ? '' : l.name)}>
                <i style={{ background: roleColor(i) }} />
                <span>
                  <strong>{l.name}</strong>
                  <small>
                    {n} activit{n === 1 ? 'y' : 'ies'} · {l.task_count ?? 0} task{l.task_count === 1 ? '' : 's'}
                  </small>
                  <small className={l.is_external || l.sub_job_family ? '' : 'q-warn'}>
                    {l.is_external ? (
                      <>
                        <Users size={11} /> External party
                      </>
                    ) : l.sub_job_family ? (
                      l.sub_job_family_name
                    ) : (
                      'Sub job family not set'
                    )}
                  </small>
                </span>
              </button>
              {(edit || editor.state !== 'none') && (
                <LaneMenu
                  disabled={!edit}
                  onEdit={() => setForm(l)}
                  onDelete={() =>
                    n
                      ? window.alert(`${l.name} still performs ${n} activities. Give them another role first.`)
                      : window.confirm(`Remove the swimlane “${l.name}” from the model?`) &&
                        run(() => editor.apply([{ op: 'deleteRole', name: l.name }]), `Role “${l.name}” removed.`)
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {!lanes.length && !noLanes && <p className="small muted">No roles yet.</p>}
      {stale.length > 0 && (
        <div className="lane-stale">
          <span className="small muted">Kept from earlier versions, not in this model:</span>
          {stale.map((l) => (
            <span key={l.id} className="lane-stale__item">
              {l.name}
              {edit && (
                <>
                  <button
                    className="link-btn"
                    onClick={() =>
                      run(() => editor.apply([{ op: 'addRole', name: l.name }]), `Swimlane “${l.name}” added back.`)
                    }
                  >
                    add back
                  </button>
                  <button className="link-btn link-btn--bad" onClick={() => del.mutate(l.id)}>
                    remove
                  </button>
                </>
              )}
            </span>
          ))}
        </div>
      )}
      {form && <RoleForm node={node} lane={form} editor={editor} onClose={() => setForm(null)} />}
    </aside>
  );
}

function LaneMenu({ onEdit, onDelete, disabled }: { onEdit: () => void; onDelete: () => void; disabled?: boolean }) {
  return (
    <span className="lane-list__actions">
      <button className="icon-btn icon-btn--sm" aria-label="Edit role" onClick={onEdit} disabled={disabled}>
        <Pencil size={13} />
      </button>
      <button className="icon-btn icon-btn--sm" aria-label="Remove role" onClick={onDelete} disabled={disabled}>
        <Trash2 size={13} />
      </button>
    </span>
  );
}

// ------------------------------------------------------------------ add / insert an activity
function InsertActivity({
  roles,
  defaultRole,
  onAdd,
  label,
  compact,
}: {
  roles: string[];
  defaultRole: string;
  onAdd: (name: string, role: string, type: string) => Promise<void> | void;
  label: string;
  compact?: boolean;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState(defaultRole);
  const [type, setType] = useState<string>('bpmn:UserTask');
  const [pending, setPending] = useState(false);
  const allRoles = role && !roles.includes(role) ? [...roles, role] : roles;
  const submit = async () => {
    if (!name.trim() || !role) return;
    setPending(true);
    await onAdd(name.trim(), role, type);
    setPending(false);
    setName('');
  };
  return (
    <div className={`act-insert ${compact ? 'act-insert--compact' : ''}`}>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
        placeholder="Activity name, e.g. Approve purchase order"
        maxLength={250}
        aria-label="Activity name"
      />
      <RoleSelect value={role} roles={allRoles} onChange={(r) => setRole(r)} placeholder="Performed by…" />
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Activity type">
        {ACTIVITY_TYPES.map((t) => (
          <option key={t.type} value={t.type} title={t.hint}>
            {t.label}
          </option>
        ))}
      </select>
      <button
        className="btn btn--primary btn--sm"
        disabled={!name.trim() || !role || pending}
        onClick={() => void submit()}
      >
        <Plus size={14} /> {pending ? 'Adding…' : label}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ one activity
function ActivityCard({
  a,
  roles,
  open,
  onToggle,
  canChange,
  busy,
  first,
  last,
  onRename,
  onRole,
  onType,
  onMove,
  onDelete,
  onDetails,
  insertAfter,
  index,
}: {
  a: Activity;
  roles: string[];
  open: boolean;
  onToggle: () => void;
  canChange: boolean;
  busy: boolean;
  first: boolean;
  last: boolean;
  onRename: (name: string) => Promise<void>;
  onRole: (role: string, isNew: boolean) => Promise<void>;
  onType: (type: string) => Promise<void>;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  onDetails: () => void;
  insertAfter: ReactNode;
  index: number;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(a.name);
  const [menu, setMenu] = useState(false);
  const [inserting, setInserting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => setName(a.name), [a.name]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  const elType = toElementType(a.bpmn_type);
  const TypeIcon = TYPE_ICON[elType] ?? Workflow;
  const isSub = !TYPE_ICON[elType];
  const roleIdx = roles.indexOf(a.lane);
  const commitName = async () => {
    setRenaming(false);
    if (name.trim() && name.trim() !== a.name) await onRename(name.trim());
    else setName(a.name);
  };

  return (
    <li className={`act-card ${open ? 'is-open' : ''}`} style={{ ['--lane' as string]: roleColor(roleIdx) }}>
      <div className="act-card__row">
        <button className="act-card__toggle" onClick={onToggle} aria-label={open ? 'Hide tasks' : 'Show tasks'}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <span className="act-card__seq" title={a.task_id}>
          {a.sequence}
        </span>
        <div className="act-card__name">
          {renaming ? (
            <input
              autoFocus
              value={name}
              maxLength={250}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitName();
                if (e.key === 'Escape') {
                  setName(a.name);
                  setRenaming(false);
                }
              }}
              aria-label="Activity name"
            />
          ) : (
            <button
              className="act-card__title"
              onClick={() => (canChange ? setRenaming(true) : onToggle())}
              title={canChange ? 'Click to rename' : undefined}
            >
              {a.name}
              {canChange && <Pencil size={12} className="act-card__pen" />}
            </button>
          )}
          <div className="act-card__meta">
            <span className="act-card__role" title="Role (swimlane) that performs the activity">
              <RoleSelect
                value={a.lane}
                roles={roles}
                disabled={!canChange || busy || !!a.parent_task}
                placeholder="No role"
                onChange={(r, isNew) => void onRole(r, isNew)}
              />
            </span>
            <label className="act-card__type" title={ACTIVITY_TYPES.find((t) => t.type === elType)?.hint}>
              <TypeIcon size={14} />
              {isSub ? (
                <span className="small">{typeLabel(a.bpmn_type)}</span>
              ) : (
                <select
                  value={elType}
                  disabled={!canChange || busy}
                  onChange={(e) => void onType(e.target.value)}
                  aria-label="Activity type"
                >
                  {ACTIVITY_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.label}
                    </option>
                  ))}
                </select>
              )}
            </label>
            <span className="act-card__facts">
              {a.system && (
                <span>
                  <Monitor size={11} /> {a.system}
                </span>
              )}
              {a.control_point && (
                <span className="is-control">
                  <ShieldCheck size={11} /> control
                </span>
              )}
              {a.decision_point && (
                <span className="is-decision">
                  <CircleHelp size={11} /> decision
                </span>
              )}
              {!a.description && <span className="is-missing">no description yet</span>}
            </span>
          </div>
        </div>
        <button className={`act-card__tasks ${a.task_count ? '' : 'is-zero'}`} onClick={onToggle}>
          {a.task_count} task{a.task_count === 1 ? '' : 's'}
        </button>
        <div className="act-card__menu" ref={menuRef}>
          <button className="icon-btn icon-btn--sm" aria-label="More" onClick={() => setMenu((m) => !m)}>
            <MoreHorizontal size={16} />
          </button>
          {menu && (
            <div className="menu" role="menu">
              <button role="menuitem" onClick={() => (setMenu(false), onDetails())}>
                <FilePenLine size={14} /> {canChange ? 'Edit details' : 'View details'}
              </button>
              {canChange && (
                <>
                  <button role="menuitem" onClick={() => (setMenu(false), setRenaming(true))}>
                    <Pencil size={14} /> Rename
                  </button>
                  <button role="menuitem" onClick={() => (setMenu(false), setInserting(true))}>
                    <ListPlus size={14} /> Insert an activity after
                  </button>
                  <button role="menuitem" disabled={first || busy} onClick={() => (setMenu(false), onMove(-1))}>
                    <ArrowUp size={14} /> Move up
                  </button>
                  <button role="menuitem" disabled={last || busy} onClick={() => (setMenu(false), onMove(1))}>
                    <ArrowDown size={14} /> Move down
                  </button>
                  <button role="menuitem" className="is-bad" onClick={() => (setMenu(false), onDelete())}>
                    <Trash2 size={14} /> Remove from the model
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {inserting && (
        <div className="act-card__insert">
          <span className="small muted">New activity after {a.sequence}:</span>
          {insertAfter}
          <button className="icon-btn icon-btn--sm" aria-label="Close" onClick={() => setInserting(false)}>
            <X size={14} />
          </button>
        </div>
      )}
      {open && <TaskList activity={a} roles={roles} canChange={canChange} index={index} />}
    </li>
  );
}

// ------------------------------------------------------------------ L5 tasks of an activity
function TaskList({
  activity,
  roles,
  canChange,
}: {
  activity: Activity;
  roles: string[];
  canChange: boolean;
  index: number;
}) {
  const q = useTasks(activity.id);
  const inv = [['tasks'], ['activities'], ['lanes'], ['node'], ['version'], ['versions']];
  const [edit, setEdit] = useState<Partial<Task> | null>(null);
  const del = useAction((id: number) => api.del(`/processes/tasks/${id}/`), inv);
  const patch = useAction(
    (v: { id: number; body: Partial<Task> }) => api.patch(`/processes/tasks/${v.id}/`, v.body),
    inv,
  );
  const reorder = useAction(
    (order: number[]) => api.post('/processes/tasks/reorder/', { activity: activity.id, order }),
    inv,
  );
  const add = useAction(
    (body: Partial<Task>) => api.post('/processes/tasks/', { ...body, activity: activity.id }),
    inv,
  );
  const rows = (q.data ?? []).slice().sort((x, y) => x.order - y.order);
  const [desc, setDesc] = useState('');
  const [performer, setPerformer] = useState(activity.lane);
  const [system, setSystem] = useState(activity.system);
  useEffect(() => setPerformer(activity.lane), [activity.lane]);
  const move = (i: number, d: -1 | 1) => {
    const ids = rows.map((t) => t.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    reorder.mutate(ids);
  };
  const submit = () =>
    desc.trim() &&
    add.mutate(
      {
        order: (rows.at(-1)?.order ?? 0) + 1,
        description: desc.trim(),
        performer,
        system_screen: system,
      },
      { onSuccess: () => setDesc('') },
    );
  const taskRoles = performer && !roles.includes(performer) ? [...roles, performer] : roles;

  return (
    <div className="task-list">
      <div className="task-list__head">
        <strong>L5 tasks</strong>
        <span className="small muted">
          One performer, one system, one sitting — a trained person can do it without asking.
        </span>
      </div>
      <ErrorBox error={del.error ?? patch.error ?? reorder.error} />
      {q.isLoading ? (
        <Spinner />
      ) : (
        <ol className="task-rows">
          {rows.map((t, i) => (
            <li key={t.id}>
              <span className="task-rows__seq">{t.sequence}</span>
              <div className="task-rows__desc">
                <span>{t.description}</span>
                <span className="task-rows__flags">
                  {t.is_control && (
                    <span className="insp-tag insp-tag--control">
                      <ShieldCheck size={11} /> control
                    </span>
                  )}
                  {t.may_wait && <span className="insp-tag insp-tag--wait">may wait</span>}
                  {t.system_screen ? (
                    <span className="small muted">
                      <Monitor size={11} /> {t.system_screen}
                    </span>
                  ) : (
                    <span className="small q-bad">no system screen</span>
                  )}
                </span>
              </div>
              <div className="task-rows__who">
                <RoleSelect
                  value={t.performer}
                  roles={roles}
                  allowNew={false}
                  disabled={!canChange || patch.isPending}
                  placeholder="No performer"
                  onChange={(r) => patch.mutate({ id: t.id, body: { performer: r } })}
                />
              </div>
              {canChange && (
                <div className="row-actions">
                  <button
                    className="icon-btn icon-btn--sm"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label="Move up"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    className="icon-btn icon-btn--sm"
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label="Move down"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button className="icon-btn icon-btn--sm" onClick={() => setEdit(t)} aria-label="Edit task">
                    <Pencil size={13} />
                  </button>
                  <button
                    className="icon-btn icon-btn--sm"
                    onClick={() => window.confirm(`Delete task ${t.sequence}?`) && del.mutate(t.id)}
                    aria-label="Delete task"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </li>
          ))}
          {!rows.length && <li className="task-rows__empty small muted">No tasks yet.</li>}
        </ol>
      )}
      {canChange && (
        <div className="task-add">
          <input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="New task — verb + object, e.g. Enter agreed rate in the SCA form"
            maxLength={300}
            aria-label="Task description"
          />
          <RoleSelect
            value={performer}
            roles={taskRoles}
            allowNew={false}
            placeholder="Performer…"
            onChange={(r) => setPerformer(r)}
          />
          <input
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            placeholder="System > screen"
            maxLength={200}
            aria-label="System screen"
          />
          <button className="btn btn--sm btn--primary" disabled={!desc.trim() || add.isPending} onClick={submit}>
            <Plus size={13} /> Add task
          </button>
          <button
            className="btn btn--sm btn--ghost"
            onClick={() =>
              setEdit({ order: (rows.at(-1)?.order ?? 0) + 1, performer, system_screen: system, description: desc })
            }
          >
            More fields…
          </button>
        </div>
      )}
      <ErrorBox error={add.error} />
      {edit && <TaskForm activity={activity} task={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
