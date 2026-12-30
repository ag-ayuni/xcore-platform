import { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderTree,
  Layers,
  ListPlus,
  MoveHorizontal,
  PanelLeftClose,
  Plus,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

import type { TreeNode } from '@/api/types';
import { SearchBox } from '@/components/ui';
import { shown } from '@/lib/codes';

interface Branch extends TreeNode {
  kids: Branch[];
}

/** L1 function → L2 sub-function → L3 process (the Al-Ayuni Business Process Index; no domain level). */
export const LEVEL_META: Record<number, { name: string; child: string | null; icon: LucideIcon }> = {
  1: { name: 'Function', child: 'sub-function', icon: Layers },
  2: { name: 'Sub-function', child: 'process', icon: FolderTree },
  3: { name: 'Process', child: null, icon: Workflow },
};
export const LEVELS = [1, 2, 3] as const;

/** Above this many processes the tree starts closed: nobody reads a thousand open rows. */
const SMALL = 150;

/** In a small library the branches that hold processes start open; the path to the selected node always does. */
function initiallyOpen(nodes: TreeNode[], selected?: string): Set<number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const open = new Set<number>();
  const openPath = (n: TreeNode | undefined) => {
    let p = n?.parent ? byId.get(n.parent) : undefined;
    while (p) {
      open.add(p.id);
      p = p.parent ? byId.get(p.parent) : undefined;
    }
  };
  const processes = nodes.filter((n) => n.level === 3);
  if (processes.length <= SMALL) processes.forEach(openPath);
  openPath(nodes.find((n) => n.code === selected));
  return open;
}

function build(nodes: TreeNode[]): Branch[] {
  const map = new Map<number, Branch>(nodes.map((n) => [n.id, { ...n, kids: [] }]));
  const roots: Branch[] = [];
  map.forEach((n) => (n.parent && map.get(n.parent) ? map.get(n.parent)!.kids.push(n) : roots.push(n)));
  const sort = (list: Branch[]) => {
    list.sort((a, b) => a.order - b.order || a.code.localeCompare(b.code));
    list.forEach((b) => sort(b.kids));
  };
  sort(roots);
  return roots;
}

function Highlight({ text, term }: { text: string; term: string }) {
  if (!term) return <>{text}</>;
  const i = text.toLowerCase().indexOf(term);
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}

interface Props {
  nodes: TreeNode[];
  selected?: string;
  onSelect: (code: string) => void;
  canEdit: boolean;
  onAdd: (parent: TreeNode) => void;
  /** start the L4 / L5 detailing of a process that has none yet */
  onDetail?: (process: TreeNode) => void;
  onHide?: () => void;
  /** make the tree as wide as its names */
  onFit?: () => void;
  onAddFunction?: () => void;
  scopes?: string[];
}

export function ProcessTree({
  nodes,
  selected,
  onSelect,
  canEdit,
  onAdd,
  onDetail,
  onHide,
  onFit,
  onAddFunction,
  scopes,
}: Props) {
  const roots = useMemo(() => build(nodes), [nodes]);
  const [open, setOpen] = useState<Set<number>>(() => initiallyOpen(nodes, selected));
  const [known, setKnown] = useState<Set<number>>(() => new Set(nodes.map((n) => n.id)));
  const [q, setQ] = useState('');
  const term = useDeferredValue(q).trim().toLowerCase(); // typing never waits for the list

  // the branch of a newly added node opens so the new node shows; so does the path to the selected node
  useEffect(() => {
    const added = nodes.filter((n) => !known.has(n.id));
    if (!added.length) return;
    setKnown(new Set(nodes.map((n) => n.id)));
    setOpen((s) => {
      const next = new Set(s);
      if (known.size === 0) initiallyOpen(nodes, selected).forEach((id) => next.add(id));
      added.forEach((n) => n.parent && next.add(n.parent));
      return next;
    });
  }, [nodes, known, selected]);
  useEffect(() => {
    const target = nodes.find((n) => n.code === selected);
    if (!target) return;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    setOpen((s) => {
      let p = target.parent ? byId.get(target.parent) : undefined;
      if (!p || s.has(p.id)) return s;
      const next = new Set(s);
      while (p) {
        next.add(p.id);
        p = p.parent ? byId.get(p.parent) : undefined;
      }
      return next;
    });
  }, [selected, nodes]);

  /** the nodes that match, with everything above them */
  const found = useMemo(() => {
    if (!term) return null;
    const hits = new Set<number>();
    const visit = (b: Branch): boolean => {
      let hit = `${shown(b.code)} ${b.name}`.toLowerCase().includes(term);
      for (const k of b.kids) if (visit(k)) hit = true;
      if (hit) hits.add(b.id);
      return hit;
    };
    roots.forEach(visit);
    return hits;
  }, [roots, term]);
  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const counts = useMemo(
    () => LEVELS.map((l) => nodes.filter((n) => n.level === l && n.status !== 'Retired').length),
    [nodes],
  );

  const render = (list: Branch[], depth = 0) => (
    <ul className={depth ? 'ptree__children' : 'ptree__root'}>
      {(found ? list.filter((b) => found.has(b.id)) : list).map((b) => {
        const isOpen = term ? true : open.has(b.id);
        const Icon = LEVEL_META[b.level].icon;
        const active = b.code === selected;
        return (
          <li key={b.id} className={`ptree__item ptree__item--l${b.level}`}>
            <div
              className={active ? 'ptree__row is-active' : 'ptree__row'}
              onClick={() => onSelect(b.code)}
              role="treeitem"
              aria-selected={active}
              aria-expanded={b.kids.length ? isOpen : undefined}
            >
              <button
                className={`ptree__caret ${isOpen ? 'is-open' : ''} ${b.kids.length ? '' : 'is-leaf'}`}
                aria-label={isOpen ? 'Collapse' : 'Expand'}
                tabIndex={b.kids.length ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  if (b.kids.length) toggle(b.id);
                }}
              >
                <ChevronRight size={14} />
              </button>
              <span className={`ptree__icon ptree__icon--l${b.level}`}>
                <Icon size={14} />
              </span>
              <span className="ptree__text">
                <span className="ptree__name" title={b.name}>
                  <Highlight text={b.name} term={term} />
                </span>
                <span className="ptree__code">
                  {b.level === 1 && b.number ? <span className="ptree__num">{b.number}</span> : null}
                  <Highlight text={shown(b.code)} term={term} />
                </span>
              </span>
              {b.level < 3 && (b.child_count ?? b.kids.length) > 0 && (
                <span className="ptree__count">{b.child_count ?? b.kids.length}</span>
              )}
              {b.level === 3 && b.activity_count ? (
                <span className="ptree__count ptree__count--acts" title={`${b.activity_count} activities`}>
                  {b.activity_count}
                </span>
              ) : null}
              {b.status !== 'Active' && <span className="ptree__status">{b.status}</span>}
              {b.level === 3 && !b.detailed && (
                <span className="ptree__todo" title="To detail: L4 activities and L5 tasks not started yet" />
              )}
              {canEdit && b.can_edit && b.level === 3 && !b.detailed && onDetail && (
                <button
                  className="ptree__add ptree__add--detail"
                  title={`Start detailing ${b.code}: L4 activities and L5 tasks`}
                  aria-label={`Start detailing ${b.code}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDetail(b);
                  }}
                >
                  <ListPlus size={13} />
                </button>
              )}
              {canEdit && b.can_edit && b.level < 3 && (
                <button
                  className="ptree__add"
                  title={`Add ${LEVEL_META[b.level].child} under ${shown(b.code)}`}
                  aria-label={`Add ${LEVEL_META[b.level].child} under ${shown(b.code)}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdd(b);
                  }}
                >
                  <Plus size={13} />
                </button>
              )}
            </div>
            {b.kids.length > 0 && (
              <div className={`ptree__collapse ${isOpen ? 'is-open' : ''}`} aria-hidden={!isOpen}>
                <div className="ptree__collapse-inner">{isOpen && render(b.kids, depth + 1)}</div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  // the rows are made again only when something about them changed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => render(roots), [roots, open, found, selected, canEdit]);

  return (
    <aside className="ptree" aria-label="Process repository">
      <div className="ptree__head">
        <div>
          <h3>Process repository</h3>
          <div className="ptree__levels">
            {counts.map((c, i) => (
              <span
                key={LEVELS[i]}
                className={`ptree__lvlchip ptree__lvlchip--l${LEVELS[i]}`}
                title={`${LEVEL_META[LEVELS[i]].name}s`}
              >
                L{LEVELS[i]} <strong>{c.toLocaleString()}</strong>
              </span>
            ))}
          </div>
        </div>
        <div className="ptree__panel">
          {onFit && (
            <button
              className="icon-btn ptree__fit"
              onClick={onFit}
              title="Make the tree as wide as its names"
              aria-label="Make the tree as wide as its names"
            >
              <MoveHorizontal size={17} />
            </button>
          )}
          {onHide && (
            <button
              className="icon-btn"
              onClick={onHide}
              title="Hide the repository tree"
              aria-label="Hide the repository tree"
            >
              <PanelLeftClose size={17} />
            </button>
          )}
        </div>
      </div>
      {scopes && scopes.length > 0 && (
        <div className="ptree__branches" title="Your access — you see these scopes and the levels above them">
          <span className="ptree__branches-label">Your access</span>
          {scopes.map((b) => (
            <span key={b} className="ptree__branch">
              {b}
            </span>
          ))}
        </div>
      )}
      <SearchBox value={q} onChange={setQ} placeholder="Search code or name" />
      <div className="ptree__tools">
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => startTransition(() => setOpen(new Set(nodes.map((n) => n.id))))}
        >
          <ChevronsUpDown size={13} /> Expand all
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setOpen(new Set())}>
          <ChevronsDownUp size={13} /> Collapse all
        </button>
        {onAddFunction && (
          <button className="btn btn--ghost btn--sm" onClick={onAddFunction} title="Add a new L1 function">
            <Plus size={13} /> Function
          </button>
        )}
      </div>
      <div className="ptree__scroll" role="tree">
        {rows}
      </div>
    </aside>
  );
}
