import { useMemo, useState } from 'react';
import {
  Crown,
  Eye,
  Globe2,
  Grid3x3,
  KeyRound,
  Layers,
  Pencil,
  PenTool,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

import { api } from '@/api/client';
import { confirmAction, notify } from '@/lib/feedback';
import { useAction, useBusinessUnits, useUsers } from '@/api/hooks';
import type { Grant, GrantRole, UserAccount } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Field, FormErrorSummary, FormSection, maxLen, minLen, pattern, required, useForm } from '@/components/form';
import { MultiSelect } from '@/components/MultiSelect';
import { ScopePicker, useScopeNodes } from '@/components/ScopePicker';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDateTime, Modal, PageHeader, SearchBox, Select, Tabs } from '@/components/ui';
import { usePaged } from '@/components/Pager';
import { grantSummary, LEVEL_LABEL, ROLE_HINT, ROLE_LABEL } from '@/lib/access';
import { shown } from '@/lib/codes';

const ROLES: GrantRole[] = ['modeler', 'approver', 'viewer'];
const ROLE_ICON = { modeler: PenTool, approver: ShieldCheck, viewer: Eye };
const INVALIDATE = [['users'], ['node-access'], ['tree'], ['overview'], ['index']];

interface GrantRow {
  key: number;
  role: GrantRole;
  scope: string;
  note: string;
}

let seq = 0;
const toRows = (grants: Grant[]): GrantRow[] =>
  grants.map((g) => ({ key: ++seq, role: g.role, scope: g.scope ?? '', note: g.note }));

/** Ready-made access profiles: global roles over every function, and function leads. */
const PROFILES: { id: string; label: string; hint: string; icon: typeof Globe2; grants?: GrantRole[] }[] = [
  {
    id: 'viewer',
    label: 'Global viewer',
    hint: 'Reads every function — executives, auditors',
    icon: Eye,
    grants: ['viewer'],
  },
  {
    id: 'modeler',
    label: 'Global modeler',
    hint: 'Models processes in every function',
    icon: PenTool,
    grants: ['modeler'],
  },
  {
    id: 'approver',
    label: 'Global approver',
    hint: 'Approves in every function (global step)',
    icon: ShieldCheck,
    grants: ['approver'],
  },
  {
    id: 'lead',
    label: 'Process excellence lead',
    hint: 'Models and approves in every function',
    icon: Crown,
    grants: ['modeler', 'approver'],
  },
  { id: 'function', label: 'Function lead', hint: 'Models and approves in the functions you choose', icon: Layers },
];
type BulkRole = GrantRole | 'modeler+approver';

export default function UsersPage() {
  const { user } = useAuth();
  const users = useUsers();
  const [tab, setTab] = useState<'users' | 'matrix'>('users');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [scope, setScope] = useState('');
  const scopeNodes = useScopeNodes();
  const [edit, setEdit] = useState<UserAccount | 'new' | null>(null);
  const subsOf = (fn: string) => {
    const f = scopeNodes.find((n) => n.code === fn);
    return new Set([fn, ...scopeNodes.filter((n) => f && n.parent === f.id).map((n) => n.code)]);
  };
  const rows = (users.data ?? []).filter((u) => {
    if (role === 'admin' && !u.is_admin) return false;
    if (role && role !== 'admin' && !u.grants.some((g) => g.role === role)) return false;
    if (scope === 'ALL' && !u.grants.some((g) => !g.scope)) return false;
    if (scope && scope !== 'ALL') {
      const codes = subsOf(scope);
      if (!u.grants.some((g) => !g.scope || codes.has(g.scope))) return false;
    }
    if (!q) return true;
    return `${u.username} ${u.display_name} ${u.job_title} ${u.grants.map((g) => g.scope ?? 'all').join(' ')}`
      .toLowerCase()
      .includes(q.toLowerCase());
  });
  const { pageRows, pager } = usePaged(rows, 20, `${q}|${role}|${scope}`);
  if (!user?.is_admin) return <Empty>Only administrators manage users and access.</Empty>;

  return (
    <>
      <PageHeader
        help="users"
        eyebrow="Access & adoption"
        title="Users & Access"
        subtitle="Give each person a role — Modeler, Approver or Viewer — on the whole library (every function), an L1 function or an L2 sub-function, or pick a ready-made profile. Access flows down the tree, so new functions, sub-functions and processes are covered automatically. API accounts are managed on API access."
        actions={
          <button className="btn btn--primary" onClick={() => setEdit('new')}>
            <UserPlus size={15} /> New user
          </button>
        }
      />

      <section className="role-cards role-cards--4">
        {ROLES.map((r) => {
          const Icon = ROLE_ICON[r];
          return (
            <div key={r} className={`role-card role-card--${r}`}>
              <Icon size={20} />
              <div>
                <strong>{ROLE_LABEL[r]}</strong>
                <p className="small">{ROLE_HINT[r]}</p>
              </div>
            </div>
          );
        })}
        <div className="role-card role-card--admin">
          <KeyRound size={20} />
          <div>
            <strong>Administrator</strong>
            <p className="small">Users & access, reference data and system settings; acts with every role.</p>
          </div>
        </div>
      </section>
      <div className="scope-legend small">
        <strong>Scope levels</strong>
        <span className="scope-pill scope-pill--all">Whole library — every function</span>
        <span className="scope-pill scope-pill--function">Function (L1)</span>
        <span className="scope-pill scope-pill--sub_function">Sub-function (L2)</span>
        <span className="muted">— a grant covers its node and everything below it.</span>
      </div>

      <Tabs
        tabs={[
          { id: 'users', label: 'Users', count: users.data?.length, icon: <Users size={15} /> },
          { id: 'matrix', label: 'Access by scope', icon: <Grid3x3 size={15} /> },
        ]}
        value={tab}
        onChange={setTab}
      />
      <ErrorBox error={users.error} onRetry={users.refetch} retrying={users.isFetching} />
      {users.isLoading ? (
        <Loading shape="table" label="Loading the users…" />
      ) : !users.data ? null : tab === 'matrix' ? (
        <AccessMatrix users={users.data ?? []} onEditUser={setEdit} />
      ) : (
        <>
          <div className="toolbar">
            <SearchBox value={q} onChange={setQ} placeholder="Search name, username or scope…" />
            <Select
              label="Role"
              value={role}
              onChange={setRole}
              options={[
                { value: 'modeler', label: 'Modelers' },
                { value: 'approver', label: 'Approvers' },
                { value: 'viewer', label: 'Viewers' },
                { value: 'admin', label: 'Administrators' },
              ]}
            />
            <Select
              label="Access to"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'ALL', label: '★ Whole library (global)' },
                ...scopeNodes
                  .filter((n) => n.level === 1)
                  .map((n) => ({ value: n.code, label: `${shown(n.code)} · ${n.name}` })),
              ]}
            />
            <span className="small muted">{rows.length} users</span>
          </div>
          <div className="card card--flush">
            <table className="table table--hover">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Access</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pageRows.map((u) => (
                  <tr key={u.id} onClick={() => setEdit(u)}>
                    <td>
                      <div className="user-cell">
                        <span className="avatar avatar--sm">
                          {(u.display_name || u.username).slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <strong>{u.display_name}</strong>
                          <div className="small muted">
                            {u.username}
                            {u.job_title && ` · ${u.job_title}`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="grant-chips">
                        {u.is_admin && <span className="grant-chip grant-chip--admin">Administrator</span>}
                        {u.grants.map((g) => (
                          <span
                            key={g.id}
                            className={`grant-chip grant-chip--${g.role}`}
                            title={`${g.path}${g.note ? ` — ${g.note}` : ''}`}
                          >
                            {ROLE_LABEL[g.role]} ·{' '}
                            <span className={`scope-pill scope-pill--${g.scope_level}`}>
                              {g.scope ? shown(g.scope) : 'All'}
                            </span>
                          </span>
                        ))}
                        {!u.is_admin && !u.grants.length && <span className="muted small">No access</span>}
                      </div>
                    </td>
                    <td>{u.is_active ? <Badge tone="ok">Active</Badge> : <Badge tone="off">Disabled</Badge>}</td>
                    <td className="small muted">{fmtDateTime(u.last_login)}</td>
                    <td>
                      <button className="icon-btn" aria-label={`Edit ${u.username}`}>
                        <Pencil size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <Empty>No user matches.</Empty>}
            {pager}
          </div>
        </>
      )}
      {edit && <UserModal account={edit === 'new' ? null : edit} onClose={() => setEdit(null)} selfId={user.id} />}
    </>
  );
}

// ---------------------------------------------------------------- user editor
function UserModal({ account, onClose, selfId }: { account: UserAccount | null; onClose: () => void; selfId: number }) {
  const bus = useBusinessUnits().data ?? [];
  const isNew = !account;
  const form = useForm(
    {
      username: account?.username ?? '',
      display_name: account?.display_name ?? '',
      email: account?.email ?? '',
      job_title: account?.job_title ?? '',
      business_unit: account?.business_unit ?? '',
      password: '',
    },
    {
      username: [
        required(),
        pattern(/^[a-z0-9][a-z0-9._-]{2,49}$/, 'Use 3–50 lower-case letters, digits, dots, dashes or underscores.'),
      ],
      display_name: [required(), minLen(2), maxLen(150)],
      email: [pattern(/^$|^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid e-mail address.')],
      password: isNew
        ? [required('Set an initial password.'), minLen(12)]
        : [pattern(/^$|^.{12,}$/, 'At least 12 characters.')],
    },
  );
  const [isAdmin, setIsAdmin] = useState(account?.is_admin ?? false);
  const [active, setActive] = useState(account?.is_active ?? true);
  const [grants, setGrants] = useState<GrantRow[]>(() => toRows(account?.grants ?? []));
  const scopeNodes = useScopeNodes();
  const [bulk, setBulk] = useState<BulkRole | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const dupes = useMemo(() => {
    const seen = new Set<string>();
    const d = new Set<number>();
    for (const g of grants) {
      const k = `${g.role}|${g.scope}`;
      if (seen.has(k)) d.add(g.key);
      seen.add(k);
    }
    return d;
  }, [grants]);

  const save = useAction(
    async () => {
      const body: Record<string, unknown> = {
        ...form.values,
        is_admin: isAdmin,
        is_active: active,
        grants_input: grants.map((g) => ({ role: g.role, scope: g.scope || null, note: g.note })),
      };
      if (!form.values.password) delete body.password;
      if (!isNew) delete body.username;
      return isNew ? api.post('/auth/users/', body) : api.patch(`/auth/users/${account.id}/`, body);
    },
    INVALIDATE,
    {
      done: () => ({
        title: isNew ? 'User created' : 'User updated',
        text: isNew
          ? `${form.values.display_name} can sign in as ${form.values.username}. Give them the initial password safely.`
          : `The changes to ${form.values.display_name} apply at once.`,
      }),
      failed: isNew ? 'The user was not created' : 'The user was not updated',
    },
  );

  const submit = async () => {
    if (!form.check()) return;
    if (dupes.size) {
      notify.warn({
        key: 'form',
        title: 'Not saved yet',
        text: 'The same role is granted twice on one scope. Remove the extra line.',
      });
      return;
    }
    if (!isNew && account.is_active && !active) {
      const yes = await confirmAction({
        tone: 'danger',
        title: `Deactivate ${account.display_name}?`,
        text: 'They can no longer sign in. Their history stays, and you can activate the account again at any time.',
        confirm: 'Deactivate',
      });
      if (!yes) return;
    }
    save.mutate(undefined, { onSuccess: onClose, onError: form.applyServer });
  };
  const add = (role: GrantRole, scope = '') => setGrants((g) => [...g, { key: ++seq, role, scope, note: '' }]);
  const upd = (key: number, patch: Partial<GrantRow>) =>
    setGrants((list) => list.map((g) => (g.key === key ? { ...g, ...patch } : g)));

  return (
    <Modal
      wide
      title={isNew ? 'New user' : `Edit ${account.display_name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            onClick={() => void submit()}
            disabled={save.isPending}
            aria-busy={save.isPending}
          >
            {save.isPending ? 'Saving…' : isNew ? 'Create user' : 'Save changes'}
          </button>
        </>
      }
    >
      <FormErrorSummary count={form.errorCount + dupes.size} error={save.error} />
      <FormSection title="Account">
        <Field
          label="Username"
          required
          error={form.errors.username}
          hint={isNew ? 'e.g. modeler.procurement — cannot change later' : 'Cannot be changed'}
        >
          <input {...form.bind('username')} disabled={!isNew} autoComplete="off" />
        </Field>
        <Field label="Display name" required error={form.errors.display_name}>
          <input {...form.bind('display_name')} />
        </Field>
        <Field label="E-mail" error={form.errors.email}>
          <input type="email" {...form.bind('email')} />
        </Field>
        <Field label="Job title">
          <input {...form.bind('job_title')} maxLength={150} />
        </Field>
        <Field label="Business unit">
          <select {...form.bind('business_unit')}>
            <option value="">—</option>
            {bus.map((b) => (
              <option key={b.code} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={isNew ? 'Initial password' : 'New password'}
          required={isNew}
          error={form.errors.password}
          hint={isNew ? 'At least 12 characters; share it securely.' : 'Leave empty to keep the current password.'}
        >
          <input type="password" {...form.bind('password')} autoComplete="new-password" />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={isAdmin}
            disabled={account?.id === selfId}
            onChange={(e) => setIsAdmin(e.target.checked)}
          />
          <span>
            <strong>Administrator</strong> — manages users, reference data and settings; acts with every role
          </span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={active}
            disabled={account?.id === selfId}
            onChange={(e) => setActive(e.target.checked)}
          />
          <span>
            <strong>Active</strong> — can sign in
          </span>
        </label>
      </FormSection>

      <fieldset className="form-section">
        <legend>Access</legend>
        <p className="small muted">
          Pick a ready-made profile, or add lines of role × scope. A scope covers the node and everything below it; the
          <strong> whole library</strong> covers every function, including functions added later.
        </p>
        <div className="profile-presets">
          {PROFILES.map((p) => {
            const Icon = p.icon;
            return (
              <button
                type="button"
                key={p.id}
                className="profile-preset"
                onClick={() => {
                  if (!p.grants) {
                    setBulk('modeler+approver');
                    return;
                  }
                  setGrants((list) => {
                    const next = [...list];
                    for (const r of p.grants!)
                      if (!next.some((g) => g.role === r && !g.scope))
                        next.push({ key: ++seq, role: r, scope: '', note: p.label });
                    return next;
                  });
                }}
              >
                <Icon size={16} />
                <span>
                  <strong>{p.label}</strong>
                  <small>{p.hint}</small>
                </span>
              </button>
            );
          })}
        </div>
        <div className="grant-editor">
          {grants.map((g) => (
            <div key={g.key} className={`grant-row ${dupes.has(g.key) ? 'grant-row--dupe' : ''}`}>
              <div className="seg" role="radiogroup" aria-label="Role">
                {ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={g.role === r}
                    className={`seg__btn ${g.role === r ? `is-on seg__btn--${r}` : ''}`}
                    onClick={() => upd(g.key, { role: r })}
                  >
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
              <ScopePicker value={g.scope} onChange={(scope) => upd(g.key, { scope })} invalid={dupes.has(g.key)} />
              <input
                placeholder="Note (optional)"
                value={g.note}
                maxLength={200}
                onChange={(e) => upd(g.key, { note: e.target.value })}
              />
              <button
                className="icon-btn"
                type="button"
                aria-label="Remove access"
                onClick={() => setGrants((l) => l.filter((x) => x.key !== g.key))}
              >
                <Trash2 size={15} />
              </button>
              {dupes.has(g.key) && <em className="field__error">Duplicate role and scope.</em>}
            </div>
          ))}
          {!grants.length && (
            <div className="small muted">{isAdmin ? 'Administrators need no grants.' : 'No access yet.'}</div>
          )}
        </div>
        <div className="grant-presets">
          <button type="button" className="btn btn--sm" onClick={() => add('modeler')}>
            <Plus size={13} /> Add one line
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => setBulk(bulk ? null : 'viewer')}>
            <Layers size={13} /> Add on several functions
          </button>
          {grants.length > 0 && (
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setGrants([])}>
              <Trash2 size={13} /> Clear all
            </button>
          )}
        </div>
        {bulk && (
          <div className="bulk-grant">
            <div className="seg" role="radiogroup" aria-label="Role for the selected functions">
              {(['viewer', 'modeler', 'approver', 'modeler+approver'] as BulkRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={bulk === r}
                  className={`seg__btn ${bulk === r ? 'is-on' : ''}`}
                  onClick={() => setBulk(r)}
                >
                  {r === 'modeler+approver' ? 'Modeler + Approver' : ROLE_LABEL[r]}
                </button>
              ))}
            </div>
            <MultiSelect
              options={scopeNodes.map((n) => ({
                value: n.code,
                label: n.name,
                short: shown(n.code),
                hint: n.level === 2 ? `Sub-function · ${n.code}` : `Function · ${shown(n.code)}`,
              }))}
              value={picked}
              onChange={setPicked}
              placeholder="Select functions or sub-functions…"
              searchPlaceholder="Search functions and sub-functions…"
              maxTags={5}
              ariaLabel="Functions and sub-functions"
            />
            <div className="row-gap">
              <button
                type="button"
                className="btn btn--sm btn--primary"
                disabled={!picked.length}
                onClick={() => {
                  const roles: GrantRole[] = bulk === 'modeler+approver' ? ['modeler', 'approver'] : [bulk];
                  setGrants((list) => {
                    const next = [...list];
                    for (const code of picked)
                      for (const r of roles)
                        if (!next.some((g) => g.role === r && g.scope === code))
                          next.push({ key: ++seq, role: r, scope: code, note: '' });
                    return next;
                  });
                  setPicked([]);
                  setBulk(null);
                }}
              >
                <Plus size={13} /> Add {picked.length || ''} scope{picked.length === 1 ? '' : 's'}
              </button>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setBulk(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="small muted" style={{ marginTop: 8 }}>
          Result:{' '}
          <strong>
            {grantSummary(
              grants.map((g, i) => ({
                id: i,
                role: g.role,
                role_label: '',
                scope: g.scope || null,
                scope_name: '',
                scope_level: !g.scope
                  ? 'all'
                  : scopeNodes.find((n) => n.code === g.scope)?.level === 2
                    ? 'sub_function'
                    : 'function',
                path: '',
                note: '',
              })),
              isAdmin,
            )}
          </strong>
        </div>
      </fieldset>
    </Modal>
  );
}

// ---------------------------------------------------------------- matrix by scope
function AccessMatrix({ users, onEditUser }: { users: UserAccount[]; onEditUser: (u: UserAccount) => void }) {
  const nodes = useScopeNodes();
  const [adding, setAdding] = useState<{ scope: string; role: GrantRole } | null>(null);
  const [pick, setPick] = useState('');
  const [filter, setFilter] = useState('');
  const [subs, setSubs] = useState(false);
  const revoke = useAction((v: { g: Grant; u: UserAccount }) => api.del(`/auth/grants/${v.g.id}/`), INVALIDATE, {
    done: (_, { g, u }) => ({
      title: 'Access removed',
      text: `${u.display_name || u.username} is no longer ${ROLE_LABEL[g.role]} on ${shown(g.scope) || 'the whole library'}.`,
    }),
    failed: 'The access was not removed',
  });
  const askRevoke = async (g: Grant, u: UserAccount) => {
    const who = u.display_name || u.username;
    const yes = await confirmAction({
      tone: 'danger',
      title: `Remove ${who} as ${ROLE_LABEL[g.role]}?`,
      text: `${who} loses the ${ROLE_LABEL[g.role]} role on ${shown(g.scope) || 'the whole library'} and everything below it. Other access stays as it is.`,
      confirm: 'Remove access',
    });
    if (yes) revoke.mutate({ g, u });
  };
  const grant = useAction(
    (v: { user: string; role: GrantRole; scope: string }) =>
      api.post('/auth/grants/', { ...v, scope: v.scope || null }),
    INVALIDATE,
    {
      done: (_, v) => ({
        title: 'Access granted',
        text: `${users.find((u) => u.username === v.user)?.display_name || v.user} is now ${ROLE_LABEL[v.role]} on ${shown(v.scope) || 'the whole library'}.`,
      }),
      failed: 'The access was not granted',
    },
  );

  const byScope = useMemo(() => {
    const m = new Map<string, { g: Grant; u: UserAccount }[]>();
    for (const u of users)
      for (const g of u.grants)
        m.set(`${g.scope ?? ''}|${g.role}`, [...(m.get(`${g.scope ?? ''}|${g.role}`) ?? []), { g, u }]);
    return m;
  }, [users]);

  const rows = [{ code: '', name: 'Whole library — every function', level: -1, depth: 0 }, ...nodes].filter(
    (n) =>
      (subs ||
        filter ||
        n.level !== 2 ||
        byScope.has(`${n.code}|modeler`) ||
        byScope.has(`${n.code}|approver`) ||
        byScope.has(`${n.code}|viewer`)) &&
      (!filter || `${n.code} ${n.name}`.toLowerCase().includes(filter.toLowerCase())),
  );
  const { pageRows: mRows, pager: mPager } = usePaged(rows, 25, `${filter}|${subs}`);

  return (
    <>
      <div className="toolbar">
        <SearchBox value={filter} onChange={setFilter} placeholder="Find a function or sub-function…" />
        <label className="check small">
          <input type="checkbox" checked={subs} onChange={(e) => setSubs(e.target.checked)} />
          <span>Show every sub-function</span>
        </label>
        <span className="small muted">
          Functions, and sub-functions that have grants. Users also inherit everything granted above a row.
        </span>
      </div>
      <div className="card card--flush">
        <table className="table matrix">
          <thead>
            <tr>
              <th>Scope</th>
              {ROLES.map((r) => (
                <th key={r}>{ROLE_LABEL[r]}s</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mRows.map((n) => (
              <tr key={n.code || 'ALL'} className={n.level === -1 ? 'matrix__global' : ''}>
                <td style={{ paddingLeft: 12 + n.depth * 18 }}>
                  {n.level >= 0 ? (
                    <span className={`lvl lvl--${n.level}`}>L{n.level}</span>
                  ) : (
                    <span className="lvl lvl--all">★</span>
                  )}{' '}
                  <strong>{shown(n.code) || 'ALL'}</strong> <span className="muted">{n.name}</span>
                </td>
                {ROLES.map((r) => {
                  const list = byScope.get(`${n.code}|${r}`) ?? [];
                  const open = adding?.scope === n.code && adding.role === r;
                  return (
                    <td key={r}>
                      <div className="grant-chips">
                        {list.map(({ g, u }) => (
                          <span key={g.id} className={`grant-chip grant-chip--${r}`} title={g.note}>
                            <button className="linkish" onClick={() => onEditUser(u)}>
                              {u.display_name || u.username}
                            </button>
                            <button
                              className="grant-chip__x"
                              aria-label={`Revoke ${u.username}`}
                              disabled={revoke.isPending}
                              onClick={() => void askRevoke(g, u)}
                            >
                              <X size={11} />
                            </button>
                          </span>
                        ))}
                        {open ? (
                          <span className="matrix__add">
                            <select value={pick} onChange={(e) => setPick(e.target.value)} autoFocus>
                              <option value="">Choose user…</option>
                              {users
                                .filter((u) => u.is_active && !list.some((x) => x.u.id === u.id))
                                .map((u) => (
                                  <option key={u.id} value={u.username}>
                                    {u.display_name} ({u.username})
                                  </option>
                                ))}
                            </select>
                            <button
                              className="btn btn--sm btn--primary"
                              disabled={!pick || grant.isPending}
                              aria-busy={grant.isPending}
                              onClick={() =>
                                grant.mutate(
                                  { user: pick, role: r, scope: n.code },
                                  { onSuccess: () => setAdding(null) },
                                )
                              }
                            >
                              Grant
                            </button>
                            <button
                              className="icon-btn icon-btn--sm"
                              aria-label="Cancel"
                              onClick={() => setAdding(null)}
                            >
                              <X size={13} />
                            </button>
                          </span>
                        ) : (
                          <button
                            className="grant-add"
                            aria-label={`Add ${ROLE_LABEL[r]} on ${shown(n.code) || 'the whole library'}`}
                            onClick={() => {
                              setPick('');
                              setAdding({ scope: n.code, role: r });
                            }}
                          >
                            <Plus size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {mPager}
      </div>
      <p className="small muted">{LEVEL_LABEL.all} grants apply to every function, including functions added later.</p>
    </>
  );
}
