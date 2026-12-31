/** The pictures of the journey of the roles: the administrator adds the people, then each of them does the part of their role. */
import type { ReactNode } from 'react';
import {
  ArrowRight,
  BookCheck,
  Building,
  ClipboardCheck,
  Copy,
  FileText,
  Grid3x3,
  Lock,
  LogIn,
  Mail,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

import type { GrantRole } from '@/api/types';
import { DataTable } from '@/components/DataTable';
import { FormSection } from '@/components/form';
import { StepFlow } from '@/components/StepFlow';
import { Badge, fmtDateTime, PageHeader, SearchBox, Select, Tabs } from '@/components/ui';
import { ROLE_LABEL } from '@/lib/access';
import { useTable, type Column } from '@/lib/useTable';
import {
  AccessChips,
  PersonCell,
  ProfilePresets,
  RoleCards,
  RoleSwitch,
  ScopeLegend,
} from '@/pages/governance/accessParts';

import { at } from './clock';
import { P } from './example/example';
import { Applies, Bounds, Identity, Owners, Performance, Scores, Systems } from './formScenes';
import { Approvals, DECIDE, Decide, PLAN, SubmitBox, today } from './governScenes';
import {
  Dialog,
  Fill,
  glide,
  Library,
  ProcessHero,
  ProcessTabs,
  Screen,
  still,
  Toast,
  Tree,
  WHO,
  type Scene,
} from './kit';
import { BuildActivities, BuildTasks, Model, Review } from './modelScenes';
import {
  Behind,
  CREATED,
  Drafted,
  GENERATED,
  NEW_ROW,
  OwnTree,
  ProfileCard,
  SubFunction,
  SUBMITTED,
  VersionsTable,
} from './processScenes';

// ------------------------------------------------------------------ the people

interface Person {
  key: string;
  username: string;
  name: string;
  /** their position, as on the process they work with */
  job: string;
  admin?: boolean;
  role?: GrantRole;
  scope?: { code: string | null; level: 'all' | 'function' | 'sub_function'; label: string };
}
const ACM = { code: 'ACM', level: 'sub_function', label: 'ACM · Accounting Management (Sub-function)' } as const;
const FIN = { code: 'FIN', level: 'function', label: 'FIN · Finance (Function)' } as const;
const ALL = { code: null, level: 'all', label: '★ Whole library (global)' } as const;

const ADMIN: Person = {
  key: 'admin',
  username: 'hub.admin',
  name: WHO.admin.name,
  job: 'Process excellence',
  admin: true,
};
const MODELER: Person = {
  key: 'modeler',
  username: 'modeler.accounting',
  name: WHO.modeler.name,
  job: P.sme,
  role: 'modeler',
  scope: ACM,
};
const SUB: Person = {
  key: 'sub',
  username: 'approver.accounting',
  name: WHO.sub.name,
  job: P.owner,
  role: 'approver',
  scope: ACM,
};
const FN: Person = {
  key: 'fn',
  username: 'approver.finance',
  name: WHO.fn.name,
  job: 'Functional Head',
  role: 'approver',
  scope: FIN,
};
const VIEWER: Person = {
  key: 'viewer',
  username: 'global.viewer',
  name: WHO.viewer.name,
  job: 'Executive management',
  role: 'viewer',
  scope: ALL,
};
const PEOPLE = [ADMIN, MODELER, SUB, FN, VIEWER];
/** The people of this journey, for its test. */
export const ADDED = [MODELER, SUB, FN, VIEWER].map((p) => ({ role: p.role!, scope: p.scope!.code }));

const lines = (p: Person) =>
  p.role && p.scope ? [{ id: p.key, role: p.role, scope: p.scope.code, scope_level: p.scope.level }] : [];

const USERS: Column<Person>[] = [
  { id: 'user', label: 'User', sort: (p) => p.name },
  { id: 'access', label: 'Access', sort: (p) => p.role ?? '' },
  { id: 'status', label: 'Status', sort: () => 0 },
  { id: 'login', label: 'Last sign-in', sort: () => 0 },
  { id: 'actions', label: '' },
];
function UsersTable({ people, fresh }: { people: Person[]; fresh?: string }) {
  const table = useTable('journey-users', people, USERS);
  return (
    <div className="card card--flush">
      <DataTable table={table} className="table--hover">
        <tbody>
          {people.map((p) => (
            <tr key={p.key} className={fresh === p.key ? 'jy-fresh' : ''}>
              <td>
                <PersonCell name={p.name} detail={`${p.username} · ${p.job}`} />
              </td>
              <td>
                <AccessChips admin={!!p.admin} grants={lines(p)} />
              </td>
              <td>
                <Badge tone="ok">Active</Badge>
              </td>
              <td className="small muted">{p.admin ? fmtDateTime(today('08:30')) : '—'}</td>
              <td>
                <span className="icon-btn">
                  <Pencil size={15} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

function UsersPage({
  tab = 'users',
  count,
  on,
  up,
  children,
  over,
}: {
  tab?: 'users' | 'matrix';
  count: number;
  on?: GrantRole | 'admin';
  up?: number;
  children: ReactNode;
  over?: ReactNode;
}) {
  return (
    <Screen at="/manage/access" who="admin" up={up} over={over}>
      <PageHeader
        eyebrow="Access & adoption"
        title="Users & Access"
        subtitle="Give each person a role on the whole library, an L1 function or an L2 sub-function."
        actions={
          <span className="btn btn--primary" data-c="new">
            <UserPlus size={15} /> New user
          </span>
        }
      />
      <RoleCards on={on} />
      <ScopeLegend />
      <Tabs
        tabs={[
          { id: 'users', label: 'Users', count, icon: <Users size={15} /> },
          { id: 'matrix', label: 'Access by scope', icon: <Grid3x3 size={15} /> },
        ]}
        value={tab}
        onChange={still}
      />
      {children}
    </Screen>
  );
}
const Toolbar = ({ n }: { n: number }) => (
  <div className="toolbar">
    <SearchBox value="" onChange={still} placeholder="Search name, username or scope…" />
    <Select label="Role" value="" onChange={still} options={[]} />
    <Select label="Access to" value="" onChange={still} options={[]} />
    <span className="small muted">{n} users</span>
  </div>
);

export const Roles: Scene = ({ t }) => {
  const turn = (['viewer', 'modeler', 'approver', 'admin'] as const)[Math.floor((t - 1) / 2)];
  return (
    <UsersPage count={1} on={t < 9 ? turn : undefined}>
      <Toolbar n={1} />
      <UsersTable people={[ADMIN]} />
      <div className={`jy-scope ${at(t, 9)}`}>
        {(
          [
            ['all', '★', 'Whole library', '20 functions, 99 sub-functions and every process'],
            ['function', 'L1', 'Finance', 'its sub-functions and their processes'],
            ['sub_function', 'L2', 'Accounting Management', 'its processes, also those added later'],
          ] as const
        ).map(([level, mark, name, what], i) => (
          <span key={level} className={at(t, 9.2 + i * 0.7)}>
            <b className={`scope-pill scope-pill--${level}`}>{mark}</b>
            <strong>{name}</strong>
            <small>{what}</small>
          </span>
        ))}
      </div>
    </UsersPage>
  );
};

/** The dialog for a person. `from`: the account is written from here on; `grant`: the access. */
function UserBox({
  p,
  t,
  from,
  grant,
  speed = 46,
  profile,
}: {
  p: Person;
  t: number;
  from: number;
  /** pressed “Add one line” or the profile · the role is chosen · the scope is chosen */
  grant?: [number, number, number];
  speed?: number;
  profile?: boolean;
}) {
  const pace = 46 / speed;
  const line = grant && t >= grant[0];
  const role = grant && t >= grant[1] ? p.role! : 'modeler';
  const scope = grant && t >= grant[2] ? p.scope! : ALL;
  return (
    <Dialog
      wide
      title="New user"
      up={grant ? glide(t, grant[0] - 1.7, 372) : 0}
      foot={
        <>
          <span className="btn btn--ghost">Cancel</span>
          <span className="btn btn--primary" data-c="save">
            Create user
          </span>
        </>
      }
    >
      <FormSection title="Account">
        <Fill
          label="Username"
          value={p.username}
          t={t}
          from={from}
          speed={speed}
          required
          hint="e.g. modeler.procurement — cannot change later"
        />
        <Fill label="Display name" value={p.name} t={t} from={from + 0.8 * pace} speed={speed} required />
        <Fill
          label="E-mail"
          value={`${p.username}@example.com`}
          t={t}
          from={from + 1.8 * pace}
          speed={speed}
          hint="For the notifications of approvals"
        />
        <Fill label="Job title" value={p.job} t={t} from={from + 2.8 * pace} speed={speed} />
        <Fill label="Business unit" value="HQ" t={t} from={from + 3.7 * pace} select />
        <Fill
          label="Initial password"
          value="************"
          t={t}
          from={from + 4.2 * pace}
          speed={speed}
          secret
          required
          hint="At least 12 characters; share it securely."
        />
        <label className="check">
          <input type="checkbox" checked={false} readOnly />
          <span>
            <strong>Administrator</strong> — manages users, reference data and settings; acts with every role
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked readOnly />
          <span>
            <strong>Active</strong> — can sign in
          </span>
        </label>
      </FormSection>
      <fieldset className="form-section">
        <legend>Access</legend>
        <p className="small muted">
          Pick a ready-made profile, or add lines of role × scope. A scope covers the node and everything below it.
        </p>
        <ProfilePresets />
        <div className="grant-editor">
          {line && (
            <div className="grant-row jy-pop">
              <span data-c="role">
                <RoleSwitch value={role} />
              </span>
              <select
                className={grant && t >= grant[2] - 0.6 && t < grant[2] + 0.6 ? 'jy-busy' : ''}
                value="x"
                onChange={still}
                data-c="scope"
              >
                <option value="x">{scope.label}</option>
              </select>
              <input placeholder="Note (optional)" value={profile ? 'Global viewer' : ''} readOnly />
              <span className="icon-btn">
                <Trash2 size={15} />
              </span>
            </div>
          )}
        </div>
        <div className="grant-presets">
          <span className="btn btn--sm" data-c="line">
            <Plus size={13} /> Add one line
          </span>
          <span className="btn btn--sm btn--ghost">Add on several functions</span>
        </div>
      </fieldset>
    </Dialog>
  );
}

const madeOf = (p: Person) => ({
  title: 'User created',
  text: `${p.name} can sign in as ${p.username}. Give them the initial password safely.`,
});

export const Account: Scene = ({ t }) => (
  <UsersPage count={1} over={t > 1.7 && <UserBox p={MODELER} t={t} from={2.1} />}>
    <Toolbar n={1} />
    <UsersTable people={[ADMIN]} />
  </UsersPage>
);

export const Access: Scene = ({ t }) => {
  const done = t > 8.6;
  return (
    <UsersPage
      count={done ? 2 : 1}
      up={done ? 130 : 0}
      over={
        <>
          {!done && <UserBox p={MODELER} t={t} from={-20} grant={[2.6, 2.6, 5.4]} />}
          <Toast t={t} from={8.7} {...madeOf(MODELER)} />
        </>
      }
    >
      <Toolbar n={done ? 2 : 1} />
      <UsersTable people={done ? [ADMIN, MODELER] : [ADMIN]} fresh={done ? 'modeler' : undefined} />
    </UsersPage>
  );
};

/** Two approvers, one after the other: account and access in one go. */
export const APPROVERS = { second: 9.2 };
export const Approvers: Scene = ({ t }) => {
  const second = t >= APPROVERS.second;
  const u = second ? t - APPROVERS.second : t;
  const p = second ? FN : SUB;
  const done = u > 7;
  const before = second ? [ADMIN, MODELER, SUB] : [ADMIN, MODELER];
  const people = done ? [...before, p] : before;
  return (
    <UsersPage
      count={people.length}
      up={130}
      over={
        <>
          {!done && <UserBox key={p.key} p={p} t={u} from={0.2} speed={150} grant={[3.4, 4.3, 5.1]} />}
          <Toast t={u} from={7.1} {...madeOf(p)} />
        </>
      }
    >
      <Toolbar n={people.length} />
      <UsersTable people={people} fresh={done ? p.key : undefined} />
    </UsersPage>
  );
};

export const Reader: Scene = ({ t }) => {
  const done = t > 6.6;
  return (
    <UsersPage
      count={done ? 5 : 4}
      up={150}
      over={
        <>
          {!done && <UserBox p={VIEWER} t={t} from={0.2} speed={150} grant={[4.2, 4.2, 4.2]} profile />}
          <Toast t={t} from={6.7} {...madeOf(VIEWER)} />
        </>
      }
    >
      <Toolbar n={done ? 5 : 4} />
      <UsersTable people={done ? PEOPLE : PEOPLE.slice(0, 4)} fresh={done ? 'viewer' : undefined} />
    </UsersPage>
  );
};

interface ScopeRow {
  code: string | null;
  mark: ReactNode;
  name: string;
  depth: number;
}
const SCOPES: ScopeRow[] = [
  { code: null, mark: <span className="lvl lvl--all">★</span>, name: 'Whole library — every function', depth: 0 },
  { code: 'FIN', mark: <span className="lvl lvl--1">L1</span>, name: 'Finance', depth: 0 },
  { code: 'ACM', mark: <span className="lvl lvl--2">L2</span>, name: 'Accounting Management', depth: 1 },
];
const ROLES: GrantRole[] = ['modeler', 'approver', 'viewer'];
const MATRIX: Column<ScopeRow>[] = [
  { id: 'scope', label: 'Scope', sort: (r) => r.name },
  ...ROLES.map((r) => ({ id: r, label: `${ROLE_LABEL[r]}s`, sort: () => 0 })),
];
export const Matrix: Scene = ({ t }) => {
  const table = useTable('journey-scopes', SCOPES, MATRIX);
  const on = t > 1.6;
  return (
    <UsersPage tab={on ? 'matrix' : 'users'} count={5} up={150}>
      {on ? (
        <>
          <div className="toolbar">
            <SearchBox value="" onChange={still} placeholder="Find a function or sub-function…" />
            <span className="small muted">Users also inherit everything granted above a row.</span>
          </div>
          <div className="card card--flush">
            <DataTable table={table} className="matrix">
              <tbody>
                {SCOPES.map((s, i) => (
                  <tr key={s.name} className={s.code ? '' : 'matrix__global'}>
                    <td style={{ paddingLeft: 12 + s.depth * 18 }}>
                      {s.mark} <strong>{s.code ?? 'ALL'}</strong> <span className="muted">{s.name}</span>
                    </td>
                    {ROLES.map((r) => (
                      <td key={r}>
                        <div className="grant-chips">
                          {PEOPLE.filter((p) => p.role === r && p.scope?.code === s.code).map((p) => (
                            <span key={p.key} className={`grant-chip grant-chip--${r} ${at(t, 2.2 + i * 0.7)}`}>
                              {p.name} <X size={11} />
                            </span>
                          ))}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
          <div className={`jy-reads ${at(t, 5)}`}>
            <span>
              Who decides on a process of Accounting Management?{' '}
              <b>First its approver, then the approver of Finance.</b>
            </span>
            <span>
              Who may change it? <b>Only its modeler.</b>
            </span>
            <span>
              Who sees it? <b>All of them, and the executive viewer.</b>
            </span>
          </div>
        </>
      ) : (
        <>
          <Toolbar n={5} />
          <UsersTable people={PEOPLE} />
        </>
      )}
    </UsersPage>
  );
};

// ------------------------------------------------------------------ the rules

const FLOWS = [
  [
    'Short approval',
    'One step, for small changes.',
    ['Sub-function approver'],
    'Editorial, minor changes · the whole library',
  ],
  [
    'Standard approval',
    'The sub-function, then the function.',
    ['Sub-function approver', 'Function approver'],
    'Major changes · the whole library',
  ],
  [
    'Full approval',
    'Up to the approvers of the whole library.',
    ['Sub-function approver', 'Function approver', 'Global approver'],
    'Structural changes · the whole library',
  ],
] as const;

export const Rules: Scene = ({ t }) => (
  <Screen at="/manage/settings" who="admin" up={glide(t, 5, 250)}>
    <PageHeader
      eyebrow="System administration"
      title="System Settings"
      subtitle="How the platform behaves for everyone."
    />
    <Tabs
      tabs={[
        { id: 'org', label: 'Organization', icon: <Building size={15} /> },
        { id: 'approvals', label: 'Approvals', icon: <ShieldCheck size={15} /> },
        { id: 'documents', label: 'SOP templates', icon: <FileText size={15} /> },
        { id: 'email', label: 'E-mail', icon: <Mail size={15} /> },
        { id: 'standard', label: 'Modelling standard', icon: <BookCheck size={15} /> },
      ]}
      value="approvals"
      onChange={still}
    />
    <section className="card settings-card">
      <div className="wf-head">
        <div>
          <h3>Approval workflows</h3>
          <p className="small muted">
            Each workflow is a list of steps. When a model is submitted, the workflows that fit its change class and its
            place in the library are offered.
          </p>
        </div>
        <span className="btn btn--primary">
          <Plus size={15} /> New workflow
        </span>
      </div>
      <ul className="wf-list">
        {FLOWS.map(([name, about, steps, used], i) => (
          <li key={name} className={`${at(t, 0.3 + i * 0.4)} ${i === 1 && t > 3 ? 'jy-ring' : ''}`} data-c={`flow${i}`}>
            <div className="wf-list__top">
              <strong>{name}</strong>
              {i === 1 && <Badge tone="ok">Default</Badge>}
              <span className="wf-list__actions">
                <span className="btn btn--ghost btn--sm">
                  <Pencil size={13} /> Edit
                </span>
                <span className="icon-btn icon-btn--sm">
                  <Copy size={14} />
                </span>
              </span>
            </div>
            <div className="small muted">{about}</div>
            <ol className="wf-steps">
              {steps.map((s, k) => (
                <li key={s}>
                  <b>{k + 1}</b> {s}
                </li>
              ))}
            </ol>
            <div className="small">{used}</div>
          </li>
        ))}
      </ul>
    </section>
    <section className={`card ${at(t, 5.6)}`}>
      <div className="card__head">
        <h3>Try it</h3>
        <span className="small muted">Who would decide for a process of Accounting Management?</span>
      </div>
      <StepFlow steps={PLAN} />
    </section>
  </Screen>
);

// ------------------------------------------------------------------ the modeler

const SignIn = ({ t }: { t: number }) => (
  <div className="jy-win">
    <div className="login">
      <div className="login__aurora" />
      <div className="login__card">
        <div className="login__brand">
          <img src="/hub-mark.svg" alt="" />
          <div>
            <div className="login__title">Business Process Hub</div>
          </div>
        </div>
        <p className="login__tag">Business Process Index &amp; Governance</p>
        <div className="jy-login">
          <label className="field">
            <span>
              <User size={12} /> Username
            </span>
            <input value={MODELER.username.slice(0, Math.max(0, Math.floor((t - 0.2) * 30)))} readOnly />
          </label>
          <label className="field">
            <span>
              <Lock size={12} /> Password
            </span>
            <input type="password" value={'************'.slice(0, Math.max(0, Math.floor((t - 1) * 24)))} readOnly />
          </label>
          <span className="btn" data-c="signin">
            <LogIn size={16} /> Sign in
          </span>
        </div>
      </div>
    </div>
  </div>
);

export const Enter: Scene = ({ t }) =>
  t < 2.8 ? (
    <SignIn t={t} />
  ) : (
    <Screen at="/library" who="modeler">
      <Library tree={<OwnTree on="acm" />}>
        <SubFunction />
        <div className="jy-reads">
          <span className={at(t, 4)}>
            The menu has <b>no administration</b>: a modeler does not manage users or settings.
          </span>
          <span className={at(t, 5.2)}>
            The tree shows <b>the own access</b> only: Accounting Management, under Finance.
          </span>
          <span className={at(t, 6.4)}>
            <b>Add process</b> and <b>Generate models</b> are there, because this person may model here.
          </span>
        </div>
      </Library>
    </Screen>
  );

/** The profile in one go: every section, a little faster than in the first journey. The SLA is left out. */
export const Describe: Scene = ({ t }) => {
  if (t >= 20.4)
    return (
      <Screen at="/library" who="modeler" over={<Toast t={t} from={20.6} title={CREATED.title} text={CREATED.text} />}>
        <Library tree={<OwnTree on="none" extra={NEW_ROW} />}>
          <ProcessHero stats={[0, 0, 0]} />
          <ProcessTabs on="main" detailed={false} />
          <ProfileCard t={t} from={20.8} />
        </Library>
      </Screen>
    );
  const form =
    t < 6 ? (
      <Identity t={t} from={-0.4} speed={1.7} />
    ) : t < 9 ? (
      <Bounds t={t} from={5.8} />
    ) : t < 12.6 ? (
      <Owners t={t} from={8.8} />
    ) : t < 15 ? (
      <Performance t={t} from={12.4} sla={false} />
    ) : t < 17.8 ? (
      <Applies t={t} from={14.8} />
    ) : t < 19.2 ? (
      <Systems t={t} from={17.5} />
    ) : (
      <Scores t={t} from={18.9} every={0.06} />
    );
  return <Behind over={form} />;
};

export const Detail: Scene = ({ t }) => {
  if (t < 5) return <Drafted over={<BuildActivities t={t} from={0.2} every={0.85} />} />;
  if (t < 9.6) return <Drafted over={<BuildTasks t={t} from={5.1} every={0.85} />} />;
  if (t < 11.8) return <Drafted over={<Review />} />;
  return (
    <Screen
      at="/library"
      who="modeler"
      over={<Toast t={t} from={12} until={16.5} title={GENERATED.title} text={GENERATED.text} />}
    >
      {t < 17.6 ? (
        <Model t={t} view="l4" draw={{ from: 12, long: 3.6 }} />
      ) : (
        <Model t={t} view="l5" draw={{ from: 17.8, long: 5 }} />
      )}
    </Screen>
  );
};

/** The one who submits cannot decide. */
export const HandOver: Scene = ({ t }) => {
  if (t < 9)
    return (
      <Screen at="/library" who="modeler" over={t > 1.7 && <SubmitBox u={t - 1.7} />}>
        <Model t={t} view="l4" />
      </Screen>
    );
  return (
    <Approvals
      who="modeler"
      tab="mine"
      state={[{ status: 'pending' }, { status: 'waiting' }]}
      waiting={0}
      sla={false}
      up={glide(t, 11, 520, 1.2)}
      over={<Toast t={t} from={9.2} until={13} title={SUBMITTED.title} text={SUBMITTED.text} />}
    >
      <div className="decision">
        <div className={`alert alert--info small ${t > 12 ? 'jy-ring' : ''}`} data-c="own">
          You submitted this request — another approver must decide (maker-checker).
        </div>
        <span className="btn btn--ghost btn--sm">Withdraw request</span>
      </div>
    </Approvals>
  );
};

// ------------------------------------------------------------------ the governance

export const REASON = 'Please add the SLA, so that we can measure the time from the notification.';
export const Return: Scene = ({ t }) => <Decide u={t} who="sub" approve={false} note={REASON} sla={false} />;

/** The reason is read, the SLA is added, the model goes to the approvers again. */
export const AGAIN = 'SLA added: IPA reviewed within 2 working days.';
export const Correct: Scene = ({ t }) => {
  if (t < 4.6)
    return (
      <Approvals
        who="modeler"
        tab="mine"
        state={[{ status: 'rejected', note: REASON, time: '10:05' }, { status: 'cancelled' }]}
        done="rejected"
        waiting={0}
        sla={false}
        up={glide(t, 0.6, 262)}
      />
    );
  const added = t > 9.2;
  if (t < 11)
    return (
      <Screen
        at="/library"
        who="modeler"
        up={230}
        over={
          <>
            {t > 5.9 && !added && (
              <Dialog
                title="New SLA"
                foot={
                  <>
                    <span className="btn btn--ghost">Cancel</span>
                    <span className="btn btn--primary" data-c="save">
                      Save
                    </span>
                  </>
                }
              >
                <div className="form-grid">
                  <Fill label="Name" value={P.sla} t={t} from={6.2} speed={55} span={3} required rows={2} />
                </div>
              </Dialog>
            )}
            <Toast t={t} from={9.3} title="SLA added" text={`“${P.sla}” · ${P.code}`} />
          </>
        }
      >
        <Library tree={<OwnTree on="none" extra={{ ...NEW_ROW, isNew: false }} />}>
          <ProcessHero stats={[5, 1, 10]} open={{ text: 'To-Be v1.0 draft' }} />
          <ProcessTabs on="main" />
          <section className="card">
            <div className="measures">
              <div className="card__head">
                <h4>KPIs &amp; SLAs</h4>
                <div className="row-gap">
                  <span className="btn btn--sm">
                    <Plus size={13} /> KPI
                  </span>
                  <span className="btn btn--sm btn--ghost" data-c="sla">
                    <Plus size={13} /> SLA
                  </span>
                </div>
              </div>
              <Measures sla={added} />
            </div>
          </section>
        </Library>
      </Screen>
    );
  return (
    <Screen
      at="/library"
      who="modeler"
      over={
        t < 18 ? (
          t > 11.6 && <SubmitBox u={t - 11.6} comment={AGAIN} />
        ) : (
          <Toast t={t} from={18.1} title={SUBMITTED.title} text={SUBMITTED.text} />
        )
      }
    >
      <Model t={t} view="l4" state={t >= 18 ? 'In review' : 'Draft'} />
    </Screen>
  );
};

interface Line {
  kind: 'KPI' | 'SLA';
  name: string;
  target: string;
}
const MEASURES: Column<Line>[] = [
  { id: 'type', label: 'Type', sort: (m) => m.kind },
  { id: 'name', label: 'Name', sort: (m) => m.name },
  { id: 'target', label: 'Target', sort: (m) => m.target },
];
function Measures({ sla }: { sla: boolean }) {
  const [name, target] = P.kpi.split(' >= ');
  const rows: Line[] = [
    { kind: 'KPI', name, target: `>= ${target}` },
    ...(sla ? [{ kind: 'SLA' as const, name: P.sla, target: '' }] : []),
  ];
  const table = useTable('journey-measures', rows, MEASURES);
  return (
    <DataTable table={table}>
      <tbody>
        {rows.map((m) => (
          <tr key={m.kind} className={m.kind === 'SLA' ? 'jy-fresh' : ''}>
            <td>
              <Badge tone={m.kind === 'KPI' ? 'info' : 'muted'}>{m.kind}</Badge>
            </td>
            <td>
              <strong>{m.name}</strong>
            </td>
            <td>{m.target || '—'}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export const NEXT = 10.2;
export const Approve: Scene = ({ t }) =>
  t < NEXT ? (
    <Decide
      u={t}
      who="sub"
      approve
      note="Checked against the way we work."
      comment={AGAIN}
      times={['10:45', '11:20']}
    />
  ) : (
    <Decide u={t - NEXT} who="fn" approve note="Agreed for Finance." comment={AGAIN} times={['10:45', '11:20']} />
  );
export { DECIDE };

// ------------------------------------------------------------------ everybody

export const Read: Scene = ({ t }) => (
  <Screen at="/library" who="viewer" up={glide(t, 5.4, 215)}>
    <Library
      tree={
        <Tree
          counts={[20, 99, 1213]}
          rows={[
            { level: 1, name: 'Construction Control', code: '1 CCL', count: 4 },
            { level: 1, name: 'Execution', code: '2 EXE', count: 11 },
            { level: 1, name: 'Finance', code: '13 FIN', count: 8, open: true },
            { level: 2, name: 'Accounting Management', code: 'ACM', count: 70, open: true },
            { ...NEW_ROW, isNew: false },
            { level: 1, name: 'Supply Chain Management', code: '15 SCM', count: 11 },
          ]}
        />
      }
    >
      <ProcessHero toBe="v1.0" stats={[5, 1, 10]}>
        <span className="btn btn--hero-copy">
          <ClipboardCheck size={15} /> Check data quality
        </span>
        <span className="btn btn--hero-copy" data-c="sop">
          <FileText size={15} /> Generate SOP
        </span>
      </ProcessHero>
      <div className={`alert alert--info small readonly-note ${t > 1.6 && t < 3.6 ? 'jy-ring' : ''}`} data-c="readonly">
        <Lock size={14} />
        Read-only: your access here is Viewer or Approver.
      </div>
      <ProcessTabs on="versions" />
      <VersionsTable />
      <div className="jy-reads">
        <span className={at(t, 5.6)}>
          Sees the <b>whole library</b>, all 20 functions, and every approved model.
        </span>
        <span className={at(t, 6.8)}>
          Has <b>no button to change</b> anything: no edit, no new draft, no decision.
        </span>
        <span className={at(t, 8)}>
          Can take out what is needed: the <b>SOP in Word</b>, images of the model, the register in Excel.
        </span>
      </div>
    </Library>
  </Screen>
);

interface Entry {
  time: string;
  who: string;
  action: string;
  item: string;
  code: string;
  what: string;
}
const REQUEST = `Approve To-Be v1.0 of ${P.code} ${P.name}`;
const TRAIL: Entry[] = [
  ...[MODELER, SUB, FN, VIEWER].map((p, i) => ({
    time: `08:3${i + 2}`,
    who: ADMIN.name,
    action: 'create',
    item: 'user',
    code: '',
    what: `Created user ${p.username}`,
  })),
  {
    time: '09:05',
    who: MODELER.name,
    action: 'create',
    item: 'process_node',
    code: P.code,
    what: `Created process_node ${P.code} · ${P.name}`,
  },
  {
    time: '09:40',
    who: MODELER.name,
    action: 'submit',
    item: 'process_version',
    code: P.code,
    what: `Submitted for approval (Standard approval): ${REQUEST}`,
  },
  {
    time: '10:05',
    who: SUB.name,
    action: 'reject',
    item: 'process_version',
    code: P.code,
    what: `Rejected step 1 (Sub-function ACM · Accounting Management): ${REQUEST}`,
  },
  {
    time: '10:15',
    who: MODELER.name,
    action: 'create',
    item: 'measure',
    code: P.code,
    what: `Created measure ${P.code} SLA ${P.sla}`,
  },
  {
    time: '10:20',
    who: MODELER.name,
    action: 'submit',
    item: 'process_version',
    code: P.code,
    what: `Submitted for approval (Standard approval): ${REQUEST}`,
  },
  {
    time: '10:45',
    who: SUB.name,
    action: 'approve',
    item: 'process_version',
    code: P.code,
    what: `Approved step 1 (Sub-function ACM · Accounting Management): ${REQUEST}`,
  },
  {
    time: '11:20',
    who: FN.name,
    action: 'approve',
    item: 'process_version',
    code: P.code,
    what: `Approved step 2 (Function FIN · Finance): ${REQUEST}`,
  },
].reverse();
const AUDIT: Column<Entry>[] = [
  { id: 'at', label: 'When', sort: (e) => e.time },
  { id: 'who', label: 'Who', sort: (e) => e.who },
  { id: 'action', label: 'Action', sort: (e) => e.action },
  { id: 'item', label: 'Item', sort: (e) => e.item },
  { id: 'process', label: 'Process', sort: (e) => e.code },
  { id: 'what', label: 'What', sort: (e) => e.what },
];
const ACTION_TONE: Record<string, string> = { approve: 'ok', reject: 'bad' };

export const Trail: Scene = ({ t }) => {
  const table = useTable('journey-audit', TRAIL, AUDIT);
  return (
    <Screen at="/manage/audit" who="admin" up={glide(t, 4.6, 420, 3.4)}>
      <PageHeader
        eyebrow="System administration"
        title="Audit Trail"
        subtitle="Every create, change, submission and decision — who, what and when. Entries cannot be edited."
      />
      <div className="toolbar">
        <SearchBox value="" onChange={still} placeholder="Search summary, user or item" />
        <Select label="Action" value="" onChange={still} options={[]} />
      </div>
      <div className="card card--flush">
        <DataTable table={table}>
          <tbody>
            {TRAIL.map((e, i) => (
              <tr key={i} className={at(t, 0.5 + i * 0.3)}>
                <td className="small nowrap">{fmtDateTime(today(e.time))}</td>
                <td>{e.who}</td>
                <td>
                  <Badge tone={ACTION_TONE[e.action] ?? 'info'}>{e.action}</Badge>
                </td>
                <td className="small mono">{e.item}</td>
                <td className="mono">{e.code}</td>
                <td>{e.what}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>
    </Screen>
  );
};

/** What each role may do, as in the user guide. */
const RIGHTS: [string, string, string, string, string][] = [
  ['See processes, models, activities and tasks', '✓', '✓', '✓', '✓'],
  ['Add processes, fill the profile, build the model', '', '✓', '', '✓'],
  ['Submit a version for approval', '', '✓', '', '✓'],
  ['Approve or reject', '', '', '✓', '✓'],
  ['Decide on an own submission', 'never', 'never', 'never', 'never'],
  ['Users, workflows, settings, audit trail', '', '', '', '✓'],
];
const RIGHTS_OF: Column<(typeof RIGHTS)[number]>[] = ['Action', 'Viewer', 'Modeler', 'Approver', 'Administrator'].map(
  (label) => ({ id: label, label }),
);
export const Together: Scene = ({ t }) => {
  const table = useTable('journey-rights', RIGHTS, RIGHTS_OF);
  return (
    <Screen at="/guide" who="admin">
      <PageHeader
        eyebrow="Roles and access"
        title="Roles in the system"
        subtitle="Every role counts on its scope: the whole library, a function or a sub-function, and everything below it."
      />
      <section className="card">
        <div className="guide-table">
          <DataTable table={table}>
            <tbody>
              {RIGHTS.map((r, i) => (
                <tr key={r[0]} className={at(t, 0.4 + i * 0.6)}>
                  {r.map((c, k) => (
                    <td key={k} className={c === '✓' ? 'guide-yes' : c === 'never' ? 'jy-never' : ''}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      </section>
      <div className={`jy-team ${at(t, 4.8)}`}>
        {(
          [
            ['admin', 'Administrator', 'adds the people and sets the rules'],
            ['modeler', 'Modeler', 'describes, draws and submits'],
            ['approver', 'Approvers', 'return or approve, step by step'],
            ['viewer', 'Everybody', 'works with the approved version'],
          ] as const
        ).map(([r, a, b], i) => (
          <span key={r} className={`role-card role-card--${r} ${at(t, 5 + i * 0.7)}`}>
            <span>
              <strong>{a}</strong>
              <small>{b}</small>
            </span>
            {i < 3 && <ArrowRight size={17} />}
          </span>
        ))}
      </div>
    </Screen>
  );
};
