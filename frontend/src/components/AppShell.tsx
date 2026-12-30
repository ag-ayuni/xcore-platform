import { useEffect, useState } from 'react';
import { BookOpen, LogOut, PanelLeft } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';

import { api } from '@/api/client';
import { ActivityBar } from '@/components/Loading';
import { Menu } from '@/components/Sidebar';
import { preload } from '@/routes';
import { useApprovals, useSettings, usePrefetch } from '@/api/hooks';
import { meSummary } from '@/lib/access';
import { PROJECT_STAGES } from '@/lib/stages';
import { useAuth } from '@/auth/AuthContext';
import { THEMES, useTheme, type ThemeId } from '@/theme/ThemeContext';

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
  const prefetch = usePrefetch();
  /** The pointer is on a link: by the time of the click its page and data are mostly here. */
  const near = (to: string) => () => {
    preload(to);
    prefetch(to);
  };
  useEffect(() => {
    const t = setTimeout(() => ['/library', '/index', '/organization'].forEach(preload), 2500);
    return () => clearTimeout(t);
  }, []);
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const pending = useApprovals({ status: 'pending', for_me: 1 }).data?.length ?? 0;
  const org = useSettings().data?.settings.organization;
  const platform = org?.platform_name || 'Business Process Hub';
  const stage = PROJECT_STAGES.find((s) => s.id === org?.stage);
  useEffect(() => {
    document.title = platform;
  }, [platform]);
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
        <Link to="/" className="brand brand--org" aria-label={`${platform} home`}>
          <span className="brand__logo-wrap">
            <img className="brand__logo" src="/al-ayuni-logo.png" alt={org?.short_name || 'Al-Ayuni'} />
          </span>
          <span className="brand__divider" />
          <span className="module-title">
            <span className="module-title__eyebrow">{org?.short_name || 'Al-Ayuni'}</span>
            <span className="module-title__name">{platform}</span>
          </span>
        </Link>
        {stage && (
          <span className={`stage stage--${stage.id}`} title={`Project stage: ${stage.label}. ${stage.hint}`}>
            <i aria-hidden="true" />
            <span className="stage__label">
              <span className="sr-only">Project stage: </span>
              {stage.label}
            </span>
          </span>
        )}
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
        <ActivityBar />
      </header>
      <nav className="sidebar" aria-label="Main">
        <Link to="/" className="side-brand" aria-label={`${platform} home`} title={platform}>
          <span className="side-brand__mark">
            <img src="/hub-mark.svg" alt="" />
          </span>
          <span className="side-brand__text">
            <strong>{platform}</strong>
            <small>{org?.tagline || 'Business Process Index & Governance'}</small>
          </span>
        </Link>
        <Menu admin={!!user?.is_admin} pending={pending} near={near} />
        <div className="sidebar__version">
          {org?.short_name || 'Al-Ayuni'} · {platform} · v{__APP_VERSION__}
        </div>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
