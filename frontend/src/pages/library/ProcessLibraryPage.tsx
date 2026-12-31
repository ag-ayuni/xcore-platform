import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  BadgeCheck,
  ChevronRight,
  ClipboardCheck,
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
  Sparkles,
  GripHorizontal,
  GripVertical,
  KeyRound,
  Workflow,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';

import { useNode, useSettings, useTree } from '@/api/hooks';
import type { TreeNode } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { HelpLink } from '@/components/HelpLink';
import { SortBy } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { useSplitter } from '@/components/Splitter';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, Tabs } from '@/components/ui';

import { shown } from '@/lib/codes';

import { CopyProcessDialog } from './CopyProcessDialog';
import { StartDetailingDialog } from './Detailing';
import { NodeEditor } from './NodeEditor';
import { LEVEL_META, ProcessTree } from './ProcessTree';
import { HistoryTab, AccessTab, MainDataTab, QualityTab, VersionsTab } from './ProcessTabs';

// the working tools are loaded while the person reads the process, not before its details show
const tools = {
  model: () => import('./ModelTab'),
  activities: () => import('./ProcessBuilder'),
  generate: () => import('./GenerateFromList'),
  sop: () => import('./SopDialog'),
};
const ModelTab = lazy(() => tools.model().then((m) => ({ default: m.ModelTab })));
const ActivitiesTab = lazy(() => tools.activities().then((m) => ({ default: m.ActivitiesTab })));
const GenerateDialog = lazy(() => tools.generate().then((m) => ({ default: m.GenerateDialog })));
const GenerateManyDialog = lazy(() => tools.generate().then((m) => ({ default: m.GenerateManyDialog })));
const SopDialog = lazy(() => tools.sop().then((m) => ({ default: m.SopDialog })));
function useToolsAhead(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => Object.values(tools).forEach((load) => load().catch(() => undefined)), 700);
    return () => clearTimeout(t);
  }, [ready]);
}

/** The width at which every name of the tree that is on screen stands on one line. */
function widthOfNames(box: HTMLElement | null): number {
  const tree = box?.querySelector<HTMLElement>('.ptree');
  if (!tree) return 340;
  tree.classList.add('is-measured');
  const view = tree.querySelector('.ptree__scroll')!.getBoundingClientRect();
  const inView = (n: HTMLElement) => {
    const { top, bottom } = n.getBoundingClientRect();
    return bottom > view.top && top < view.bottom;
  };
  const over = [...tree.querySelectorAll<HTMLElement>('.ptree__name')]
    .filter(inView)
    .map((n) => n.scrollWidth - n.clientWidth);
  tree.classList.remove('is-measured');
  return tree.offsetWidth + Math.max(0, ...over) + 6;
}

const tallest = () => window.innerHeight * 0.8;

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

function first(nodes: TreeNode[]): string | undefined {
  const order = new Map(nodes.map((n) => [n.id, n.order]));
  const parent = new Map(nodes.map((n) => [n.id, n.parent]));
  const rank = (n: TreeNode) => [
    order.get(parent.get(n.parent ?? 0) ?? 0) ?? 0,
    order.get(n.parent ?? 0) ?? 0,
    n.order,
  ];
  let best: TreeNode | undefined;
  for (const n of nodes) {
    if (n.level !== 3 || n.status === 'Retired') continue;
    if (!best || compare(rank(n), rank(best)) < 0) best = n;
  }
  return best?.code;
}
const compare = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** What the cards of a function or sub-function can be sorted by. */
const cardOrder = (of: number | undefined, owners: boolean): Column<TreeNode>[] => [
  { id: 'code', label: 'Code', sort: (c) => shown(c.code) },
  { id: 'name', label: 'Name', sort: (c) => c.name },
  of === 2
    ? { id: 'activities', label: 'Activities', first: 'desc', sort: (c) => c.activity_count ?? 0 }
    : { id: 'processes', label: 'Processes', first: 'desc', sort: (c) => c.child_count ?? 0 },
  ...(owners ? [{ id: 'owner', label: 'Process owner', sort: (c: TreeNode) => c.owner }] : []),
];

export default function ProcessLibraryPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const tree = useTree();
  // the first process of the tree: first function, first sub-function
  const firstProcess = useMemo(() => first(tree.data ?? []), [tree.data]);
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
  // the border of the repository tree can be moved: its width, and its height where it stands above the content
  const box = useRef<HTMLDivElement>(null);
  const most = useCallback(() => Math.min(900, (box.current?.clientWidth ?? window.innerWidth) - 420), []);
  const fitNames = useCallback(() => widthOfNames(box.current), []);
  const treeWidth = useSplitter({
    box,
    variable: '--tree-w',
    storageKey: 'xcore.treeWidth',
    initial: 340,
    min: 240,
    max: most,
    fit: fitNames,
    onClose: () => toggleTree(true),
    label: 'Move the border of the tree: drag it, or use the arrow keys; double-click fits the names',
  });
  const treeHeight = useSplitter({
    box,
    variable: '--tree-h',
    storageKey: 'xcore.treeHeight',
    initial: 360,
    min: 200,
    max: tallest,
    axis: 'y',
    label: 'Move the lower border of the tree: drag it, or use the arrow keys',
  });
  const [tab, setTab] = useState<TabId>('main');
  const [detailing, setDetailing] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [sop, setSop] = useState(false);
  const [generating, setGenerating] = useState(false);
  useToolsAhead(!!node.data);
  const docs = useSettings().data?.settings.documents;
  const [versionsView, setVersionsView] = useState<'versions' | 'history'>('versions');
  const [adding, setAdding] = useState<{ parent: TreeNode | null } | null>(null);
  const canAddFunction = !!user && (user.is_admin || user.grants.some((g) => g.role === 'modeler' && !g.scope));

  const n = node.data;
  const all = tree.data ?? [];
  const children = all.filter((x) => n && x.parent === n.id).sort((a, b) => a.order - b.order);
  const cards = useTable(
    `cards-${n?.level}`,
    children,
    cardOrder(
      n?.level,
      children.some((c) => c.owner),
    ),
  );
  if (tree.isLoading) return <Loading shape="library" label="Loading the repository…" />;
  if (tree.error) return <ErrorBox error={tree.error} onRetry={tree.refetch} retrying={tree.isFetching} />;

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
  const treeNode = all.find((x) => x.code === n?.code) ?? null;
  const meta = n ? LEVEL_META[n.level] : null;
  const childName = meta?.child;
  const Icon = meta?.icon ?? Workflow;

  return (
    <>
      <div
        ref={box}
        className={treeHidden ? 'library library--wide' : 'library library--resizable'}
        style={{ '--tree-w': `${treeWidth.size}px`, '--tree-h': `${treeHeight.size}px` } as CSSProperties}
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
              onFit={() => treeWidth.keep(fitNames())}
              scopes={
                user && !user.sees_all
                  ? user.grants.filter((g) => g.scope).map((g) => `${g.role_label} · ${g.path}`)
                  : undefined
              }
            />
            <div className="splitter splitter--x" title="Drag to move the border" {...treeWidth.handle}>
              <span aria-hidden>
                <GripVertical size={14} />
              </span>
            </div>
            <div className="splitter splitter--y" title="Drag to move the border" {...treeHeight.handle}>
              <span aria-hidden>
                <GripHorizontal size={14} />
              </span>
            </div>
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
          {node.isLoading && <Loading shape="detail" label="Loading the process…" />}
          <ErrorBox error={node.error} onRetry={node.refetch} retrying={node.isFetching} />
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
                        {shown(p.code)} · {p.name}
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
                      L{n.level} · {meta?.name} <code>{shown(n.code)}</code>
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
                  <div className="node-hero__actions">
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
                    {canEdit && (isProcess ? n.to_be_outline.length > 0 : n.level < 3) && (
                      <button
                        className="btn btn--hero-copy"
                        onClick={() => setGenerating(true)}
                        title={
                          isProcess
                            ? 'Draw the L4 / L5 model from the TO-BE activities of this process'
                            : `Draw the L4 / L5 models of the processes in ${n.name} from their TO-BE activities`
                        }
                      >
                        <Sparkles size={15} /> {isProcess ? 'Generate model' : 'Generate models'}
                      </button>
                    )}
                    <button
                      className="btn btn--hero-copy"
                      onClick={() => navigate(`/data-quality/${n.code}`)}
                      title={`Check the data of ${isProcess ? 'this process' : 'the processes'}: complete, valid, related, consistent`}
                    >
                      <ClipboardCheck size={15} /> Check data quality
                    </button>
                    {isProcess && docs?.sop_enabled && (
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
                    ? `You have no Modeler access on ${shown(n.code)} — shown read-only.`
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
                          in {shown(n.code)}
                        </h3>
                        {children.length > 1 && <SortBy table={cards} natural="Order of the index" />}
                      </div>
                      <div className="child-grid">
                        {cards.rows.map((c) => {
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
                            <span className="small muted">under {shown(n.code)}</span>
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
                    onGenerate={() => setGenerating(true)}
                    onOpenTab={(t) => setTab(t)}
                  />
                </>
              )}
              <Suspense fallback={<Loading shape={active === 'model' ? 'model' : 'list'} />}>
                {active === 'model' && <ModelTab node={n} canEdit={canEdit} />}
                {active === 'activities' && (
                  <ActivitiesTab node={n} canEdit={canEdit} onOpenModel={() => setTab('model')} />
                )}
              </Suspense>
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
      <Suspense fallback={null}>
        {generating &&
          n &&
          (isProcess ? (
            <GenerateDialog
              node={n}
              onClose={() => setGenerating(false)}
              onDone={() => {
                setGenerating(false);
                setTab('model');
              }}
            />
          ) : (
            <GenerateManyDialog node={n} nodes={all} onClose={() => setGenerating(false)} />
          ))}
        {sop && n && <SopDialog node={n} onClose={() => setSop(false)} />}
      </Suspense>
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
