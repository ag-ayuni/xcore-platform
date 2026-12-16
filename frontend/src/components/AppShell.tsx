import { useEffect, useState } from 'react';
import {
  BookOpen,
  Database,
  DatabaseBackup,
  History,
  KeyRound,
  LayoutDashboard,
  Library,
  ListTree,
  BarChart3,
  PlugZap,
  LogOut,
  PanelLeft,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

import { api } from '@/api/client';
import { useApprovals, useSettings } from '@/api/hooks';
import { meSummary } from '@/lib/access';
import { useAuth } from '@/auth/AuthContext';
import { THEMES, useTheme, type ThemeId } from '@/theme/ThemeContext';

const NAV = [
  {
    group: 'Business processes',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/index', label: 'Process Index', icon: ListTree },
      { to: '/library', label: 'Process Repository', icon: Library },
    ],
  },
  {
    group: 'Governance',
    items: [{ to: '/approvals', label: 'Approvals', icon: ShieldCheck, badge: true }],
  },
  {
    group: 'Administration',
    admin: true,
    items: [
      { to: '/manage/access', label: 'Users & access', icon: KeyRound },
      { to: '/manage/analytics', label: 'Adoption & usage', icon: BarChart3 },
      { to: '/manage/api', label: 'API access', icon: PlugZap },
      { to: '/manage/reference', label: 'Reference data', icon: Database },
      { to: '/manage/settings', label: 'System settings', icon: Settings2 },
      { to: '/manage/audit', label: 'Audit trail', icon: History },
      { to: '/manage/backup', label: 'Backup & restore', icon: DatabaseBackup },
    ],
  },
  {
    group: 'Help',
    items: [{ to: '/guide', label: 'User guide', icon: BookOpen }],
  },
];

/** Adoption & usage: report each page a person opens (one count per page change; never blocks the app). */
function usePageTracking(enabled: boolean) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      api.post('/usage/track/', { page: pathname }).catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [pathname, enabled]);
}

export function AppShell() {
  const { user, signOut } = useAuth();
  usePageTracking(!!user);
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const pending = useApprovals({ status: 'pending', for_me: 1 }).data?.length ?? 0;
  const org = useSettings().data?.settings.organization;
  const initials = (user?.display_name || user?.username || '?')
    .split(/[\s.]+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={collapsed ? 'shell shell--collapsed' : 'shell'}>
      <header className="topbar">
        <button className="icon-btn" onClick={() => setCollapsed((c) => !c)} aria-label="Toggle menu">
          <PanelLeft size={18} />
        </button>
        <Link to="/" className="brand brand--org" aria-label="Process Hub home">
          <span className="brand__logo-wrap">
            <img className="brand__logo" src="/al-ayuni-logo.png" alt={org?.short_name || 'Al-Ayuni'} />
          </span>
          <span className="brand__divider" />
          <span className="module-title">
            <span className="module-title__eyebrow">{org?.short_name || 'Al-Ayuni'}</span>
            <span className="module-title__name">{org?.platform_name?.replace(/^X-Core\s*/, '') || 'Process Hub'}</span>
          </span>
        </Link>
        <span className="topbar__spacer" />
        <Link to="/guide" className="btn btn--ghost btn--sm topbar__guide" title="User guide">
          <BookOpen size={15} /> Guide
        </Link>
        <label className="field field--inline small">
          <span>Theme</span>
          <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)} aria-label="Theme">
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="topbar__user">
          <div className="avatar" aria-hidden>
            {initials}
          </div>
          <div className="small">
            <div>
              <strong>{user?.display_name || user?.username}</strong>
            </div>
            <div className="muted topbar__role" title={meSummary(user)}>
              {meSummary(user)}
            </div>
          </div>
          <button className="icon-btn" onClick={() => void signOut()} title="Sign out" aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <nav className="sidebar" aria-label="Main">
        <Link to="/" className="side-brand" aria-label="X-Core home" title="X-Core">
          <span className="side-brand__mark">
            <img src="/xcore-mark.svg" alt="" />
          </span>
          <span className="side-brand__text">
            <strong>X-Core</strong>
            <small>{org?.tagline || 'Business Process Index & Governance'}</small>
          </span>
        </Link>
        {NAV.filter((g) => !('admin' in g && g.admin) || user?.is_admin).map((g) => (
          <div key={g.group}>
            <div className="sidebar__group">{g.group}</div>
            {g.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={'end' in item ? item.end : false}
                className="nav__item"
                title={item.label}
              >
                <item.icon size={17} />
                <span className="nav__label">{item.label}</span>
                {'badge' in item && item.badge && pending > 0 && <span className="nav__badge">{pending}</span>}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="sidebar__version">
          {org?.short_name || 'Al-Ayuni'} · X-Core Process Hub · v{__APP_VERSION__}
        </div>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
