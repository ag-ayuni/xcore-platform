import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Bell,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Book,
  BookOpen,
  CheckSquare,
  ClipboardList,
  Database,
  FilePlus2,
  FileSpreadsheet,
  Gauge,
  GitBranch,
  GitCompareArrows,
  HelpCircle,
  History,
  KeyRound,
  LayoutDashboard,
  Library,
  Network,
  Lightbulb,
  ListTodo,
  ListTree,
  LogIn,
  PlugZap,
  Printer,
  RefreshCw,
  Route,
  Send,
  Settings2,
  Shapes,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
  Workflow,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '@/auth/AuthContext';
import { copyText } from '@/lib/files';
import { SearchBox } from '@/components/ui';

import { ApiReference } from './ApiReference';
import { BpmnExample, EventMatrix, SymbolGrid } from './BpmnReference';

import { CHAPTERS, ROLE_INFO, type Block, type GuideRole, type Section } from './content';

const ICONS: Record<string, ReactNode> = {
  sparkles: <Sparkles size={18} />,
  shapes: <Shapes size={18} />,
  gauge: <Gauge size={18} />,
  'bar-chart': <BarChart3 size={18} />,
  plug: <PlugZap size={18} />,
  'log-in': <LogIn size={18} />,
  route: <Route size={18} />,
  key: <KeyRound size={18} />,
  layout: <LayoutDashboard size={18} />,
  'list-tree': <ListTree size={18} />,
  library: <Library size={18} />,
  network: <Network size={18} />,
  'git-branch': <GitBranch size={18} />,
  'file-plus': <FilePlus2 size={18} />,
  bell: <Bell size={18} />,
  clipboard: <ClipboardList size={18} />,
  users: <Users size={18} />,
  workflow: <Workflow size={18} />,
  'list-todo': <ListTodo size={18} />,
  refresh: <RefreshCw size={18} />,
  'check-square': <CheckSquare size={18} />,
  shield: <Shield size={18} />,
  'badge-check': <BadgeCheck size={18} />,
  'file-spreadsheet': <FileSpreadsheet size={18} />,
  'git-compare': <GitCompareArrows size={18} />,
  send: <Send size={18} />,
  'shield-check': <ShieldCheck size={18} />,
  database: <Database size={18} />,
  settings: <Settings2 size={18} />,
  history: <History size={18} />,
  'help-circle': <HelpCircle size={18} />,
  book: <Book size={18} />,
};
const ROLES: GuideRole[] = ['viewer', 'modeler', 'approver', 'admin'];

/** Minimal inline formatting: **bold**, *italic* and `code`. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') ? (
          <strong key={i}>{p.slice(2, -2)}</strong>
        ) : p.startsWith('`') ? (
          <code key={i}>{p.slice(1, -1)}</code>
        ) : p.startsWith('*') && p.length > 2 ? (
          <em key={i}>{p.slice(1, -1)}</em>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function CodeBlock({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const shown = text.replaceAll('{origin}', window.location.origin);
  return (
    <div className="guide-code">
      <div className="guide-code__bar">
        <span>{title}</span>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={() => {
            void copyText(shown, 'Example').then((ok) => {
              setCopied(ok);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="api-snippet">{shown}</pre>
    </div>
  );
}

function BlockView({ b }: { b: Block }) {
  if ('p' in b)
    return (
      <p className="guide-p">
        <Rich text={b.p} />
      </p>
    );
  if ('list' in b)
    return (
      <ul className="guide-list">
        {b.list.map((x, i) => (
          <li key={i}>
            <Rich text={x} />
          </li>
        ))}
      </ul>
    );
  if ('steps' in b)
    return (
      <ol className="guide-steps">
        {b.steps.map((s, i) => (
          <li key={i}>
            <span className="guide-steps__n">{i + 1}</span>
            <div>
              <strong>{s.title}</strong>
              <p>
                <Rich text={s.text} />
              </p>
            </div>
          </li>
        ))}
      </ol>
    );
  if ('table' in b)
    return (
      <div className="guide-table">
        {b.table.caption && <div className="guide-table__caption">{b.table.caption}</div>}
        <table className="table">
          <thead>
            <tr>
              {b.table.head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.table.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={c === '✓' || c.startsWith('✓') ? 'guide-yes' : undefined}>
                    <Rich text={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if ('tip' in b)
    return (
      <div className="guide-callout guide-callout--tip">
        <Lightbulb size={16} />
        <p>
          <Rich text={b.tip} />
        </p>
      </div>
    );
  if ('warn' in b)
    return (
      <div className="guide-callout guide-callout--warn">
        <AlertTriangle size={16} />
        <p>
          <Rich text={b.warn} />
        </p>
      </div>
    );
  if ('code' in b) return <CodeBlock title={b.code.title} text={b.code.text} />;
  if ('apiReference' in b) return <ApiReference />;
  if ('eventMatrix' in b) return <EventMatrix />;
  if ('symbols' in b) return <SymbolGrid items={b.symbols} />;
  if ('bpmnExample' in b) return <BpmnExample {...b.bpmnExample} />;
  if ('example' in b)
    return (
      <div className="guide-example">
        <div className="guide-example__title">{b.example.title}</div>
        {b.example.lines.map((l) => (
          <div key={l}>{l}</div>
        ))}
      </div>
    );
  return (
    <div className="guide-go">
      {b.go.map((g) => (
        <Link key={g.to} className="btn btn--sm" to={g.to}>
          {g.label} <ArrowRight size={13} />
        </Link>
      ))}
    </div>
  );
}

function blockText(b: Block): string {
  if ('p' in b) return b.p;
  if ('list' in b) return b.list.join(' ');
  if ('steps' in b) return b.steps.map((s) => `${s.title} ${s.text}`).join(' ');
  if ('table' in b) return [b.table.caption ?? '', ...b.table.head, ...b.table.rows.flat()].join(' ');
  if ('tip' in b) return b.tip;
  if ('warn' in b) return b.warn;
  if ('example' in b) return [b.example.title, ...b.example.lines].join(' ');
  if ('code' in b) return `${b.code.title} ${b.code.text}`;
  if ('apiReference' in b) return 'API reference endpoints GET POST PUT PATCH DELETE';
  if ('eventMatrix' in b)
    return 'events trigger none message timer error escalation cancel compensation conditional signal link terminate start intermediate boundary end';
  if ('symbols' in b) return b.symbols.map((x) => `${x.title} ${x.text}`).join(' ');
  if ('bpmnExample' in b) return `example diagram ${b.bpmnExample.caption ?? ''}`;
  return b.go.map((g) => g.label).join(' ');
}

export default function GuidePage() {
  const { user } = useAuth();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const myRoles = useMemo<GuideRole[]>(() => {
    if (!user) return [];
    if (user.is_admin) return ['admin'];
    return [...new Set(user.grants.map((g) => g.role as GuideRole))];
  }, [user]);
  const [role, setRole] = useState<GuideRole | ''>('');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const all = CHAPTERS;

  const visible = (s: Section) =>
    (!role || s.roles.includes(role)) &&
    (!needle || `${s.title} ${s.summary} ${s.blocks.map(blockText).join(' ')}`.toLowerCase().includes(needle));
  const chapters = all.map((c) => ({ ...c, sections: c.sections.filter(visible) })).filter((c) => c.sections.length);
  const [active, setActive] = useState<string>(hash.slice(1) || 'welcome');

  // jump to the section in the URL hash (from the “? Guide” buttons)
  useEffect(() => {
    const id = hash.slice(1);
    if (!id) return;
    setActive(id);
    requestAnimationFrame(() =>
      document.getElementById(`g-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  }, [hash]);

  // highlight the section in view
  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.replace(/^g-/, ''));
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    document.querySelectorAll('.guide-section').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [role, needle]);

  const jump = (id: string) => navigate({ hash: id }, { replace: true });

  return (
    <div className="guide">
      <header className="guide-hero">
        <div className="guide-hero__icon">
          <BookOpen size={30} />
        </div>
        <div>
          <div className="eyebrow">Help</div>
          <h1>User guide</h1>
          <p>
            Everything you need to document Al-Ayuni’s processes in the Business Process Hub — from your first sign-in
            to an approved To-Be model.
          </p>
          {myRoles.length > 0 && (
            <p className="small guide-hero__me">
              Your access:{' '}
              {myRoles.map((r) => (
                <button key={r} className={`guide-role guide-role--${r}`} onClick={() => setRole(r)}>
                  {ROLE_INFO[r].label}
                </button>
              ))}
              — click to show only what applies to you.
            </p>
          )}
        </div>
        <button className="btn btn--ghost guide-print" onClick={() => window.print()}>
          <Printer size={15} /> Print / PDF
        </button>
      </header>

      <div className="guide-roles" role="radiogroup" aria-label="Show the guide for">
        <button
          role="radio"
          aria-checked={!role}
          className={`guide-filter ${!role ? 'is-on' : ''}`}
          onClick={() => setRole('')}
        >
          Everyone
        </button>
        {ROLES.map((r) => (
          <button
            key={r}
            role="radio"
            aria-checked={role === r}
            className={`guide-filter guide-filter--${r} ${role === r ? 'is-on' : ''}`}
            onClick={() => setRole(r)}
            title={ROLE_INFO[r].text}
          >
            {ROLE_INFO[r].label}
          </button>
        ))}
        <SearchBox value={q} onChange={setQ} placeholder="Search the guide…" />
      </div>

      <div className="guide-layout">
        <nav className="guide-toc" aria-label="Contents">
          {chapters.map((c, ci) => (
            <div key={c.id} className="guide-toc__chapter">
              <div className="guide-toc__title">
                <span>{ci + 1}</span> {c.title}
              </div>
              {c.sections.map((s) => (
                <button
                  key={s.id}
                  className={`guide-toc__item ${active === s.id ? 'is-on' : ''}`}
                  onClick={() => jump(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </div>
          ))}
          {!chapters.length && <p className="small muted">Nothing matches.</p>}
        </nav>

        <main className="guide-content">
          {chapters.map((c, ci) => (
            <section key={c.id} className="guide-chapter">
              <h2 className="guide-chapter__title">
                <span>{ci + 1}</span> {c.title}
              </h2>
              {c.sections.map((s) => (
                <article key={s.id} id={`g-${s.id}`} className="guide-section card">
                  <header className="guide-section__head">
                    <span className="guide-section__icon">{ICONS[s.icon] ?? <BookOpen size={18} />}</span>
                    <div>
                      <h3>{s.title}</h3>
                      <p className="small muted">{s.summary}</p>
                    </div>
                    <div className="guide-section__roles">
                      {s.roles.length === 4 ? (
                        <span className="guide-role guide-role--all">All roles</span>
                      ) : (
                        s.roles.map((r) => (
                          <span key={r} className={`guide-role guide-role--${r}`}>
                            {ROLE_INFO[r].label}
                          </span>
                        ))
                      )}
                    </div>
                  </header>
                  {s.blocks.map((b, i) => (
                    <BlockView key={i} b={b} />
                  ))}
                </article>
              ))}
            </section>
          ))}
          {!chapters.length && <div className="card guide-empty">No section matches “{q}”.</div>}
          <footer className="guide-foot small muted">
            Need more help? Contact the Process Excellence Office or your administrator.
          </footer>
        </main>
      </div>
    </div>
  );
}
