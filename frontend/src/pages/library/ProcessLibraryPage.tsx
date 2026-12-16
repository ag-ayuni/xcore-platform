import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  ClipboardList,
  Copy,
  FileText,
  GitCompareArrows,
  History,
  Info,
  Layers,
  ListPlus,
  Lock,
  PanelLeftOpen,
  Plus,
  KeyRound,
  Workflow,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';

import { useNode, useTree } from '@/api/hooks';
import type { TreeNode } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { HelpLink } from '@/components/HelpLink';
import { useResizableWidth } from '@/components/Splitter';
import { Badge, Empty, ErrorBox, Spinner, Tabs } from '@/components/ui';

import { CopyProcessDialog } from './CopyProcessDialog';
import { StartDetailingDialog } from './Detailing';
import { SopDialog } from './SopDialog';
import { NodeEditor } from './NodeEditor';
import { LEVEL_META, ProcessTree } from './ProcessTree';
import { ActivitiesTab } from './ProcessBuilder';
import { HistoryTab, AccessTab, MainDataTab, ModelTab, QualityTab, VersionsTab } from './ProcessTabs';

type TabId = 'main' | 'model' | 'activities' | 'quality' | 'versions' | 'access' | 'history';

function SubToggle<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="subtoggle" role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          className={value === o.id ? 'is-on' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const I = 15;
const TAB_HELP: Partial<Record<TabId, string>> = {
  main: 'profile',
  model: 'model-details',
  activities: 'build-process',
  quality: 'quality',
  versions: 'versions',
  access: 'roles',
};

export default function ProcessLibraryPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const tree = useTree();
  const firstProcess = tree.data?.find((n) => n.level === 3)?.code;
  const selected = code ?? firstProcess;
  const node = useNode(selected ?? null);
  const { user } = useAuth();
  const [treeHidden, setTreeHidden] = useState(() => {
    try {
      return localStorage.getItem('xcore.treeHidden') === '1';
    } catch {
      return false;
    }
  });
  const toggleTree = (hidden: boolean) => {
    setTreeHidden(hidden);
    try {
      localStorage.setItem('xcore.treeHidden', hidden ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  // the repository tree can be widened by dragging its border (remembered in this browser)
  const treeWidth = useResizableWidth('xcore.treeWidth', 340, 260, 720);
  const [tab, setTab] = useState<TabId>('main');
  const [detailing, setDetailing] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [sop, setSop] = useState(false);
  const [versionsView, setVersionsView] = useState<'versions' | 'history'>('versions');
  const [adding, setAdding] = useState<{ parent: TreeNode | null } | null>(null);
  const canAddFunction = !!user && (user.is_admin || user.grants.some((g) => g.role === 'modeler' && !g.scope));

  if (tree.isLoading) return <Spinner />;
  if (tree.error) return <ErrorBox error={tree.error} />;

  const n = node.data;
  // the server decides per node: Data Modelers may only change their own branches
  const canEdit = !!n?.can_edit;
  const isProcess = n?.level === 3;
  // a process opens on its Process Details; the L4 / L5 tabs appear once its detailing has started
  const detailed = !!n?.counts.detailed;
  const tabs: { id: TabId; label: string; count?: number; icon?: ReactNode }[] = isProcess
    ? [
        { id: 'main', label: 'Process Details', icon: <ClipboardList size={I} /> },
        ...(detailed
          ? ([
              {
                id: 'activities',
                label: 'Activities (L4) & Tasks (L5)',
                count: n?.counts.activities,
                icon: <Layers size={I} />,
              },
              { id: 'model', label: 'Model', icon: <Workflow size={I} /> },
            ] as { id: TabId; label: string; count?: number; icon?: ReactNode }[])
          : []),
        { id: 'quality', label: 'Quality', icon: <BadgeCheck size={I} /> },
        { id: 'versions', label: 'Versions', count: n?.counts.versions, icon: <GitCompareArrows size={I} /> },
      ]
    : [
        { id: 'main', label: 'Overview', icon: <Info size={I} /> },
        { id: 'access', label: 'Access', icon: <KeyRound size={I} /> },
        { id: 'history', label: 'History', icon: <History size={I} /> },
      ];
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const all = tree.data ?? [];
  const children = all.filter((x) => n && x.parent === n.id).sort((a, b) => a.order - b.order);
  const treeNode = all.find((x) => x.code === n?.code) ?? null;
  const meta = n ? LEVEL_META[n.level] : null;
  const childName = meta?.child;
  const Icon = meta?.icon ?? Workflow;

  return (
    <>
      <div
        className={treeHidden ? 'library library--wide' : 'library library--resizable'}
        style={treeHidden ? undefined : ({ '--tree-w': `${treeWidth.width}px` } as CSSProperties)}
      >
        {!treeHidden && (
          <div className="library__side">
            <ProcessTree
              nodes={all}
              selected={selected}
              onSelect={(c) => navigate(`/library/${c}`)}
              canEdit={!!user?.can_model}
              onAdd={(parent) => setAdding({ parent })}
              onDetail={(p) => setDetailing(p.code)}
              onAddFunction={canAddFunction ? () => setAdding({ parent: null }) : undefined}
              onHide={() => toggleTree(true)}
              scopes={
                user && !user.sees_all
                  ? user.grants.filter((g) => g.scope).map((g) => `${g.role_label} · ${g.path}`)
                  : undefined
              }
            />
            <div className="library__resizer" {...treeWidth.handle} />
          </div>
        )}
        <div className="library__main">
          {treeHidden && (
            <button
              className="btn btn--ghost btn--sm tree-reveal"
              onClick={() => toggleTree(false)}
              title="Show the repository tree"
            >
              <PanelLeftOpen size={15} /> Show repository tree
            </button>
          )}
          {node.isLoading && <Spinner />}
          <ErrorBox error={node.error} />
          {!n && !node.isLoading && <Empty>Select a node in the repository.</Empty>}
          {n && (
            <>
              {/* ---------------------------------------- node hero */}
              <section className={`node-hero node-hero--l${n.level}`}>
                <div className="node-hero__crumbs">
                  <span className="muted">Business Process Index</span>
                  {n.path.map((p) => (
                    <span key={p.code} className="node-hero__crumb">
                      <ChevronRight size={12} />
                      <a
                        href={`/library/${p.code}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/library/${p.code}`);
                        }}
                      >
                        {p.code} · {p.name}
                      </a>
                    </span>
                  ))}
                </div>
                <div className="node-hero__main">
                  <span className="node-hero__icon">
                    <Icon size={26} />
                  </span>
                  <div className="node-hero__title">
                    <div className="node-hero__kicker">
                      L{n.level} · {meta?.name} <code>{n.code}</code>
                    </div>
                    <h1>{n.name}</h1>
                    <div className="node-hero__meta">
                      <Badge>{n.status}</Badge>
                      {n.level === 1 && n.number ? <span>Function #{n.number}</span> : null}
                      {n.owner && <span>Owner · {n.owner}</span>}
                      {isProcess && n.models && (
                        <>
                          <Badge tone={n.models.as_is ? 'ok' : 'off'}>
                            As-Is {n.models.as_is ? `v${n.models.as_is.version}` : '—'}
                          </Badge>
                          <Badge tone={n.models.to_be ? 'ok' : 'off'}>
                            To-Be {n.models.to_be ? `v${n.models.to_be.version}` : '—'}
                          </Badge>
                          {n.models.open.map((o) => (
                            <Badge key={o.id} tone={o.status === 'In review' ? 'warn' : 'muted'}>
                              {o.kind} v{o.version} {o.status.toLowerCase()}
                            </Badge>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                  {canEdit && childName && treeNode && (
                    <button className="btn btn--hero-add" onClick={() => setAdding({ parent: treeNode })}>
                      <Plus size={16} /> Add {childName}
                    </button>
                  )}
                  {canEdit && isProcess && !detailed && (
                    <button className="btn btn--hero-add" onClick={() => setDetailing(n.code)}>
                      <ListPlus size={16} /> Start detailing (L4 &amp; L5)
                    </button>
                  )}
                  {isProcess && (
                    <button
                      className="btn btn--hero-copy"
                      onClick={() => setSop(true)}
                      title="Generate the Standard Operating Procedure of this process (Word)"
                    >
                      <FileText size={15} /> Generate SOP
                    </button>
                  )}
                  {canEdit && isProcess && (
                    <button
                      className="btn btn--hero-copy"
                      onClick={() => setCopying(true)}
                      title="Start a new process from a full copy of this one"
                    >
                      <Copy size={15} /> Copy process
                    </button>
                  )}
                </div>
                <div className="node-hero__stats">
                  {isProcess ? (
                    <>
                      <span>
                        <strong>{n.counts.activities}</strong> activities
                      </span>
                      <span>
                        <strong>{n.counts.versions}</strong> model versions
                      </span>
                      <span>
                        <strong>{n.counts.tasks}</strong> tasks
                      </span>
                    </>
                  ) : (
                    <span>
                      <strong>{children.length}</strong> {childName}
                      {children.length === 1 ? '' : childName === 'process' ? 'es' : 's'}
                    </span>
                  )}
                </div>
              </section>

              {!canEdit && (
                <div className="alert alert--info small readonly-note">
                  <Lock size={14} />
                  {user?.can_model
                    ? `You have no Modeler access on ${n.code} — shown read-only.`
                    : 'Read-only: your access here is Viewer or Approver.'}
                </div>
              )}
              <div className="tabs-row">
                <Tabs tabs={tabs} value={active} onChange={setTab} />
                <HelpLink section={TAB_HELP[active] ?? 'repository'} />
              </div>
              {active === 'main' && (
                <>
                  {!isProcess && (
                    <section className="card">
                      <div className="card__head">
                        <h3>
                          {childName
                            ? `${childName[0].toUpperCase()}${childName.slice(1)}${childName === 'process' ? 'es' : 's'}`
                            : 'Children'}{' '}
                          in {n.code}
                        </h3>
                      </div>
                      <div className="child-grid">
                        {children.map((c) => {
                          const CIcon = LEVEL_META[c.level].icon;
                          return (
                            <button
                              key={c.id}
                              className={`child-card child-card--l${c.level}`}
                              onClick={() => navigate(`/library/${c.code}`)}
                            >
                              <span className={`ptree__icon ptree__icon--l${c.level}`}>
                                <CIcon size={16} />
                              </span>
                              <span className="child-card__code">{c.code}</span>
                              <strong>{c.name}</strong>
                              <span className="small muted">
                                {c.level === 3
                                  ? c.detailed
                                    ? `${c.activity_count ?? 0} activities`
                                    : 'Not detailed yet'
                                  : `${c.child_count ?? 0} ${LEVEL_META[c.level].child === 'process' ? 'processes' : `${LEVEL_META[c.level].child}s`}`}
                                {c.owner && ` · ${c.owner}`}
                              </span>
                            </button>
                          );
                        })}
                        {canEdit && treeNode && childName && (
                          <button
                            className="child-card child-card--add"
                            onClick={() => setAdding({ parent: treeNode })}
                          >
                            <Plus size={22} />
                            <strong>Add {childName}</strong>
                            <span className="small muted">under {n.code}</span>
                          </button>
                        )}
                        {!children.length && !canEdit && <Empty>No {childName}s yet.</Empty>}
                      </div>
                    </section>
                  )}
                  <MainDataTab
                    node={n}
                    canEdit={canEdit}
                    onStartDetailing={() => setDetailing(n.code)}
                    onOpenTab={(t) => setTab(t)}
                  />
                </>
              )}
              {active === 'model' && <ModelTab node={n} canEdit={canEdit} />}
              {active === 'activities' && (
                <ActivitiesTab node={n} canEdit={canEdit} onOpenModel={() => setTab('model')} />
              )}
              {active === 'access' && <AccessTab node={n} />}
              {active === 'quality' && <QualityTab node={n} />}
              {active === 'versions' && (
                <>
                  <SubToggle
                    value={versionsView}
                    onChange={setVersionsView}
                    options={[
                      { id: 'versions', label: 'Model versions' },
                      { id: 'history', label: 'Change history' },
                    ]}
                  />
                  {versionsView === 'versions' ? <VersionsTab node={n} canEdit={canEdit} /> : <HistoryTab node={n} />}
                </>
              )}
              {active === 'history' && <HistoryTab node={n} />}
            </>
          )}
        </div>
      </div>
      {detailing && (
        <StartDetailingDialog
          code={detailing}
          onClose={() => setDetailing(null)}
          onStarted={(c) => {
            setDetailing(null);
            navigate(`/library/${c}`);
            setTab('activities');
          }}
        />
      )}
      {sop && n && <SopDialog node={n} onClose={() => setSop(false)} />}
      {copying && n && (
        <CopyProcessDialog
          node={n}
          onClose={() => setCopying(false)}
          onCopied={(c) => {
            setCopying(false);
            setTab('main');
            navigate(`/library/${c}`);
          }}
        />
      )}
      {adding && (
        <NodeEditor
          parent={adding.parent}
          onClose={() => setAdding(null)}
          onSaved={(c) => {
            setAdding(null);
            setTab('main');
            navigate(`/library/${c}`);
          }}
        />
      )}
    </>
  );
}
