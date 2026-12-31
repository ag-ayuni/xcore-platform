/** What Users & Access shows, and the Guided Journeys with it: the roles, the ready-made profiles, the access of a person. */
import { Crown, Eye, KeyRound, Layers, PenTool, ShieldCheck, type LucideIcon } from 'lucide-react';

import type { GrantRole, ScopeLevel } from '@/api/types';
import { ROLE_HINT, ROLE_LABEL } from '@/lib/access';
import { shown } from '@/lib/codes';

const ROLES: GrantRole[] = ['modeler', 'approver', 'viewer'];
const ROLE_ICON = { modeler: PenTool, approver: ShieldCheck, viewer: Eye };

/** `on` brings one of them out (in a journey). */
export function RoleCards({ on }: { on?: GrantRole | 'admin' }) {
  const look = (r: string) => `role-card role-card--${r} ${on === r ? 'is-on' : ''}`;
  return (
    <section className="role-cards role-cards--4">
      {ROLES.map((r) => {
        const Icon = ROLE_ICON[r];
        return (
          <div key={r} className={look(r)}>
            <Icon size={20} />
            <div>
              <strong>{ROLE_LABEL[r]}</strong>
              <p className="small">{ROLE_HINT[r]}</p>
            </div>
          </div>
        );
      })}
      <div className={look('admin')}>
        <KeyRound size={20} />
        <div>
          <strong>Administrator</strong>
          <p className="small">Users & access, reference data and system settings; acts with every role.</p>
        </div>
      </div>
    </section>
  );
}

export function ScopeLegend() {
  return (
    <div className="scope-legend small">
      <strong>Scope levels</strong>
      <span className="scope-pill scope-pill--all">Whole library — every function</span>
      <span className="scope-pill scope-pill--function">Function (L1)</span>
      <span className="scope-pill scope-pill--sub_function">Sub-function (L2)</span>
      <span className="muted">— a grant covers its node and everything below it.</span>
    </div>
  );
}

export interface Profile {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** none: the functions are chosen next */
  grants?: GrantRole[];
}

/** Ready-made access profiles: global roles over every function, and function leads. */
const PROFILES: Profile[] = [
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

export function ProfilePresets({ onPick }: { onPick?: (p: Profile) => void }) {
  return (
    <div className="profile-presets">
      {PROFILES.map((p) => (
        <button type="button" key={p.id} className="profile-preset" data-c={p.id} onClick={() => onPick?.(p)}>
          <p.icon size={16} />
          <span>
            <strong>{p.label}</strong>
            <small>{p.hint}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function RoleSwitch({ value, onChange }: { value: GrantRole; onChange?: (r: GrantRole) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Role">
      {ROLES.map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={value === r}
          className={`seg__btn ${value === r ? `is-on seg__btn--${r}` : ''}`}
          onClick={() => onChange?.(r)}
        >
          {ROLE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

export function PersonCell({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="user-cell">
      <span className="avatar avatar--sm">{name.slice(0, 2).toUpperCase()}</span>
      <div>
        <strong>{name}</strong>
        <div className="small muted">{detail}</div>
      </div>
    </div>
  );
}

export interface AccessLine {
  id: number | string;
  role: GrantRole;
  scope: string | null;
  scope_level: ScopeLevel;
  path?: string;
  note?: string;
}

export function AccessChips({ admin, grants }: { admin: boolean; grants: AccessLine[] }) {
  return (
    <div className="grant-chips">
      {admin && <span className="grant-chip grant-chip--admin">Administrator</span>}
      {grants.map((g) => (
        <span
          key={g.id}
          className={`grant-chip grant-chip--${g.role}`}
          title={`${g.path ?? ''}${g.note ? ` — ${g.note}` : ''}`}
        >
          {ROLE_LABEL[g.role]} ·{' '}
          <span className={`scope-pill scope-pill--${g.scope_level}`}>{g.scope ? shown(g.scope) : 'All'}</span>
        </span>
      ))}
      {!admin && !grants.length && <span className="muted small">No access</span>}
    </div>
  );
}
