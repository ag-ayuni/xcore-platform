/** The frame of the application: header and menu. The Guided Journeys draw their screens with the same parts, so they always look alike. */
import type { ReactNode } from 'react';
import { BookOpen, LogOut, PanelLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useBrand } from '@/lib/brand';
import { THEMES, useTheme, type ThemeId } from '@/theme/ThemeContext';

export function TopBar({
  name,
  role,
  onMenu,
  onSignOut,
  children,
}: {
  name: string;
  role: string;
  onMenu?: () => void;
  onSignOut?: () => void;
  children?: ReactNode;
}) {
  const { short, platform, stage } = useBrand();
  const { theme, setTheme } = useTheme();
  // “Modeler · Accounting” is MA: signs between the words do not count
  const initials = (name.match(/[\p{L}\p{N}]+/gu) ?? ['?'])
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  return (
    <header className="topbar">
      <button className="icon-btn" onClick={onMenu} aria-label="Toggle menu">
        <PanelLeft size={18} />
      </button>
      <Link to="/" className="brand brand--org" aria-label={`${platform} home`}>
        <span className="brand__logo-wrap">
          <img className="brand__logo" src="/al-ayuni-logo.png" alt={short} />
        </span>
        <span className="brand__divider" />
        <span className="module-title">
          <span className="module-title__eyebrow">{short}</span>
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
            <strong>{name}</strong>
          </div>
          <div className="muted topbar__role" title={role}>
            {role}
          </div>
        </div>
        <button className="icon-btn" onClick={onSignOut} title="Sign out" aria-label="Sign out">
          <LogOut size={17} />
        </button>
      </div>
      {children}
    </header>
  );
}

export function SideBar({ children }: { children: ReactNode }) {
  const { short, platform, tagline } = useBrand();
  return (
    <nav className="sidebar" aria-label="Main">
      <Link to="/" className="side-brand" aria-label={`${platform} home`} title={platform}>
        <span className="side-brand__mark">
          <img src="/hub-mark.svg" alt="" />
        </span>
        <span className="side-brand__text">
          <strong>{platform}</strong>
          <small>{tagline}</small>
        </span>
      </Link>
      {children}
      <div className="sidebar__version">
        {short} · {platform} · v{__APP_VERSION__}
      </div>
    </nav>
  );
}
