/**
 * The screens of the journeys. They are built from the parts of the application itself (header, menu, forms, dialogs, tables,
 * notifications) and its styles, so a change of the application shows here as well. Everything is drawn from the second `t`.
 */
import { type CSSProperties, type ReactNode } from 'react';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, GitCompareArrows, X, type LucideIcon } from 'lucide-react';
import { BadgeCheck, ClipboardList, Layers, Workflow } from 'lucide-react';

import { ConfirmBox, NoticeCard } from '@/components/Feedback';
import { Field } from '@/components/form';
import { SideBar, TopBar } from '@/components/Frame';
import { MultiSelect } from '@/components/MultiSelect';
import { Menu } from '@/components/Sidebar';
import { Badge, SearchBox, Tabs } from '@/components/ui';
import type { Question, Tone } from '@/lib/feedback';
import { LEVEL_META } from '@/pages/library/ProcessTree';

import { part, written } from './clock';
import { P } from './example/example';

export type Scene = (p: { t: number }) => JSX.Element;
export const still = () => {};

/** Who is signed in. Accounts are named by what they do, as in the example data. */
export const WHO = {
  admin: { name: 'Platform administrator', role: 'Administrator', admin: true },
  modeler: { name: 'Modeler · Accounting Management', role: 'Modeler @ ACM', admin: false },
  sub: { name: 'Approver · Accounting Management', role: 'Approver @ ACM', admin: false },
  fn: { name: 'Approver · Finance', role: 'Approver @ FIN', admin: false },
  viewer: { name: 'Executive viewer', role: 'Global viewer', admin: false },
};
export type Who = keyof typeof WHO;

/** Up and down in a page or a dialog that is longer than the picture. */
const moved = (up: number): CSSProperties => ({ transform: `translateY(${-up}px)` });

export function Screen({
  at,
  who,
  pending = 0,
  up = 0,
  children,
  over,
}: {
  /** the page that is open in the menu */
  at: string;
  who: Who;
  /** approvals waiting for this person */
  pending?: number;
  up?: number;
  children: ReactNode;
  /** dialogs and notifications */
  over?: ReactNode;
}) {
  const { name, role, admin } = WHO[who];
  return (
    <div className="jy-win">
      <div className="shell">
        <TopBar name={name} role={role} />
        <SideBar>
          <Menu admin={admin} pending={pending} at={at} />
        </SideBar>
        <div className="main">
          <div style={moved(up)}>{children}</div>
        </div>
      </div>
      {over}
    </div>
  );
}

export function Dialog({
  icon: Icon,
  title,
  note,
  wide,
  tall,
  up = 0,
  foot,
  children,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  note?: ReactNode;
  wide?: boolean;
  /** the model builder: as large as the picture */
  tall?: boolean;
  up?: number;
  foot: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="modal-backdrop">
      <div className={`modal ${wide || tall ? 'modal--wide' : ''} ${tall ? 'is-tall' : ''} jy-pop`}>
        <div className="modal__head">
          <h2>
            <span className="modal-title-icon">
              {Icon && (
                <span className="ptree__icon ptree__icon--l3">
                  <Icon size={15} />
                </span>
              )}
              {title}
              {note && <span className="muted small">{note}</span>}
            </span>
          </h2>
          <span className="icon-btn">
            <X size={18} />
          </span>
        </div>
        <div className="modal__body">
          <div style={moved(up)}>{children}</div>
        </div>
        <div className="modal__foot">{foot}</div>
      </div>
    </div>
  );
}

/** A field of a form that somebody fills. */
export function Fill({
  label,
  value,
  t,
  from,
  speed = 42,
  required,
  hint,
  span,
  rows = 1,
  select,
  secret,
}: {
  label: string;
  value: string;
  t: number;
  from: number;
  speed?: number;
  required?: boolean;
  hint?: string;
  span?: 1 | 2 | 3;
  rows?: number;
  /** chosen from a list: there at once */
  select?: boolean;
  secret?: boolean;
}) {
  const now = select ? (t >= from ? value : '') : written(value, t, from, speed);
  const busy = t >= from - 0.15 && now.length < value.length;
  const text = busy && !select && !secret ? `${now}▏` : now;
  const look = busy || (select && t >= from - 0.15 && t < from + 0.5) ? 'jy-busy' : '';
  return (
    <Field label={label} required={required} hint={hint} span={span}>
      {select ? (
        <select className={look} value={now} onChange={still}>
          <option value={now}>{now || '—'}</option>
        </select>
      ) : rows > 1 ? (
        <textarea className={look} rows={rows} value={text} readOnly />
      ) : (
        <input className={look} type={secret ? 'password' : 'text'} value={text} readOnly />
      )}
    </Field>
  );
}

/** Several choices from a list, one after the other. */
export function Pick({
  label,
  values,
  t,
  from,
  required,
  hint,
  span,
}: {
  label: string;
  values: string[];
  t: number;
  from: number;
  required?: boolean;
  hint?: string;
  span?: 1 | 2 | 3;
}) {
  const now = values.filter((_v, i) => t >= from + i * 0.4);
  return (
    <Field label={label} required={required} hint={hint} span={span}>
      <MultiSelect options={values.map((v) => ({ value: v, label: v }))} value={now} onChange={still} />
    </Field>
  );
}

/** The notification of the application. */
export function Toast({
  t,
  from,
  until = Infinity,
  title,
  text,
  tone = 'success',
}: {
  t: number;
  from: number;
  until?: number;
  title: string;
  text: string;
  tone?: Tone;
}) {
  if (t < from || t >= until) return null;
  return (
    <div className="notices">
      <NoticeCard n={{ id: 0, tone, stay: 0, title, text }} />
    </div>
  );
}

/** The question before an action with consequences. */
export const Ask = ({ q }: { q: Question }) => <ConfirmBox q={q} />;

/** The top of a function, sub-function or process in the repository. */
export function Hero({
  level,
  code,
  name,
  crumbs,
  badges,
  stats,
  children,
}: {
  level: 1 | 2 | 3;
  code: string;
  name: string;
  crumbs: string[];
  badges?: ReactNode;
  stats?: [number, string][];
  children?: ReactNode;
}) {
  const { icon: Icon, name: kind } = LEVEL_META[level];
  return (
    <section className={`node-hero node-hero--l${level}`}>
      <div className="node-hero__crumbs">
        <span className="muted">Business Process Index</span>
        {crumbs.map((c) => (
          <span key={c} className="node-hero__crumb">
            <ChevronRight size={12} /> <a>{c}</a>
          </span>
        ))}
      </div>
      <div className="node-hero__main">
        <span className="node-hero__icon">
          <Icon size={26} />
        </span>
        <div className="node-hero__title">
          <div className="node-hero__kicker">
            L{level} · {kind} <code>{code}</code>
          </div>
          <h1>{name}</h1>
          <div className="node-hero__meta">
            <Badge>Active</Badge>
            {badges}
          </div>
        </div>
        <div className="node-hero__actions">{children}</div>
      </div>
      {stats && (
        <div className="node-hero__stats">
          {stats.map(([n, w]) => (
            <span key={w}>
              <strong>{n}</strong> {w}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** The process of the example with the state of its To-Be model. */
export function ProcessHero({
  toBe,
  open,
  stats,
  children,
}: {
  toBe?: string;
  /** a draft, or a version in review */
  open?: { text: string; review?: boolean };
  stats: [number, number, number];
  children?: ReactNode;
}) {
  return (
    <Hero
      level={3}
      code={P.code}
      name={P.name}
      crumbs={['FIN · Finance', 'ACM · Accounting Management']}
      badges={
        <>
          <span>Owner · {P.owner}</span>
          <Badge tone="off">As-Is —</Badge>
          <Badge tone={toBe ? 'ok' : 'off'}>To-Be {toBe ?? '—'}</Badge>
          {open && <Badge tone={open.review ? 'warn' : 'muted'}>{open.text}</Badge>}
        </>
      }
      stats={[
        [stats[0], 'activities'],
        [stats[1], stats[1] === 1 ? 'model version' : 'model versions'],
        [stats[2], 'tasks'],
      ]}
    >
      {children}
    </Hero>
  );
}

export type ProcessTab = 'main' | 'activities' | 'model' | 'quality' | 'versions';
export function ProcessTabs({ on, detailed = true }: { on: ProcessTab; detailed?: boolean }) {
  const tabs: { id: ProcessTab; label: string; count?: number; icon: ReactNode }[] = [
    { id: 'main', label: 'Process Details', icon: <ClipboardList size={15} /> },
    { id: 'activities', label: 'Activities (L4) & Tasks (L5)', icon: <Layers size={15} /> },
    { id: 'model', label: 'Model', icon: <Workflow size={15} /> },
    { id: 'quality', label: 'Quality', icon: <BadgeCheck size={15} /> },
    { id: 'versions', label: 'Versions', icon: <GitCompareArrows size={15} /> },
  ];
  return (
    <div className="tabs-row">
      <Tabs
        tabs={tabs.filter((x) => detailed || !['activities', 'model'].includes(x.id))}
        value={on}
        onChange={still}
      />
    </div>
  );
}

export interface TreeRow {
  level: 1 | 2 | 3;
  name: string;
  code: string;
  count?: number;
  open?: boolean;
  on?: boolean;
  isNew?: boolean;
  /** the hook of the pointer */
  c?: string;
}

export function Tree({ rows, counts, access }: { rows: TreeRow[]; counts: [number, number, number]; access?: string }) {
  return (
    <aside className="ptree">
      <div className="ptree__head">
        <div>
          <h3>Process repository</h3>
          <div className="ptree__levels">
            {counts.map((n, i) => (
              <span key={i} className={`ptree__lvlchip ptree__lvlchip--l${i + 1}`}>
                L{i + 1} <strong>{n.toLocaleString()}</strong>
              </span>
            ))}
          </div>
        </div>
      </div>
      {access && (
        <div className="ptree__branches">
          <span className="ptree__branches-label">Your access</span>
          <span className="ptree__branch">{access}</span>
        </div>
      )}
      <SearchBox value="" onChange={still} placeholder="Search code or name" />
      <div className="ptree__tools">
        <span className="btn btn--ghost btn--sm">
          <ChevronsUpDown size={13} /> Expand all
        </span>
        <span className="btn btn--ghost btn--sm">
          <ChevronsDownUp size={13} /> Collapse all
        </span>
      </div>
      <div className="jy-tree">
        {rows.map((r) => {
          const Icon = LEVEL_META[r.level].icon;
          return (
            <div
              key={r.code}
              className={`ptree__row is-l${r.level} ${r.on ? 'is-active' : ''} ${r.isNew ? 'is-new jy-pop' : ''}`}
              data-c={r.c}
            >
              <span className={`ptree__caret ${r.open ? 'is-open' : ''} ${r.level === 3 ? 'is-leaf' : ''}`}>
                <ChevronRight size={14} />
              </span>
              <span className={`ptree__icon ptree__icon--l${r.level}`}>
                <Icon size={14} />
              </span>
              <span className="ptree__text">
                <span className="ptree__name">{r.name}</span>
                <span className="ptree__code">{r.code}</span>
              </span>
              {r.count !== undefined && <span className="ptree__count">{r.count}</span>}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

/** Tree and page side by side, as in the Process Repository. */
export const Library = ({ tree, children }: { tree: ReactNode; children: ReactNode }) => (
  <div className="library jy-library">
    <div className="library__side">{tree}</div>
    <div className="library__main">{children}</div>
  </div>
);

/** Down the page between two moments. */
export const glide = (t: number, from: number, by: number, long = 0.9) => by * part(t, from, long);
