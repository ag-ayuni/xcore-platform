/** The main menu: the pages in sections. A folded section still shows the page that is open (see .side-section in global.css). */
import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  Database,
  DatabaseBackup,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  Library,
  ListChecks,
  ListTree,
  Network,
  PlugZap,
  Settings2,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';

import { flip } from '@/lib/lists';

interface Item {
  to: string;
  label: string;
  icon: LucideIcon;
  /** for administrators only */
  admin?: boolean;
  /** shows the approvals that wait for the person */
  badge?: boolean;
}

const HOME: Item = { to: '/', label: 'Overview', icon: LayoutDashboard };
/** A new page needs one line here, one in routes.ts and one in App.tsx. */
const SECTIONS: { name: string; items: Item[] }[] = [
  {
    name: 'Process architecture',
    items: [
      { to: '/index', label: 'Process Index', icon: ListTree },
      { to: '/library', label: 'Process Repository', icon: Library },
      { to: '/organization', label: 'Organization Structure', icon: Network },
    ],
  },
  {
    name: 'Performance management',
    items: [{ to: '/kpis', label: 'Enterprise KPI Library', icon: Gauge }],
  },
  {
    name: 'Data management',
    items: [{ to: '/data-quality', label: 'Data Quality Check', icon: ListChecks }],
  },
  {
    name: 'Governance',
    items: [{ to: '/approvals', label: 'Approvals', icon: ShieldCheck, badge: true }],
  },
  {
    name: 'Access & adoption',
    items: [
      { to: '/manage/access', label: 'Users & Access', icon: KeyRound, admin: true },
      { to: '/manage/api', label: 'API Access', icon: PlugZap, admin: true },
      { to: '/manage/analytics', label: 'Adoption & Usage', icon: BarChart3, admin: true },
    ],
  },
  {
    name: 'System administration',
    items: [
      { to: '/manage/reference', label: 'Reference Data', icon: Database, admin: true },
      { to: '/manage/settings', label: 'System Settings', icon: Settings2, admin: true },
      { to: '/manage/audit', label: 'Audit Trail', icon: History, admin: true },
      { to: '/manage/backup', label: 'Backup & Restore', icon: DatabaseBackup, admin: true },
    ],
  },
  { name: 'Help', items: [{ to: '/guide', label: 'User Guide', icon: BookOpen }] },
];

const STORE = 'hub-menu-folded';
function recall(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function Menu({ admin, pending, near }: { admin: boolean; pending: number; near: (to: string) => () => void }) {
  const [folded, setFolded] = useState(recall);
  const fold = (name: string) => {
    const next = flip(folded, name);
    setFolded(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // private window: the choice holds until the page is left
    }
  };
  const link = (item: Item) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.to === '/'}
      className="nav__item"
      onPointerEnter={near(item.to)}
      onFocus={near(item.to)}
      title={item.label}
    >
      <item.icon size={17} />
      <span className="nav__label">{item.label}</span>
      {item.badge && pending > 0 && <span className="nav__badge">{pending}</span>}
    </NavLink>
  );
  return (
    <>
      {link(HOME)}
      {SECTIONS.map(({ name, items }) => {
        const own = items.filter((i) => admin || !i.admin);
        if (!own.length) return null;
        const closed = folded.includes(name);
        const waiting = closed && own.some((i) => i.badge) ? pending : 0;
        return (
          <section key={name} className={`side-section ${closed ? 'is-folded' : ''}`} aria-label={name}>
            <button type="button" className="sidebar__group" aria-expanded={!closed} onClick={() => fold(name)}>
              <span>{name}</span>
              {waiting > 0 && <span className="nav__badge">{waiting}</span>}
              <ChevronDown size={13} aria-hidden />
            </button>
            {own.map(link)}
          </section>
        );
      })}
    </>
  );
}
