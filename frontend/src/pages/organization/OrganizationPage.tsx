/** Organization structure: business units → (domains) → functions → sub-functions → processes, drawn from the library. */
import { useDeferredValue, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronRight,
  CirclePlay,
  Crosshair,
  FolderTree,
  ListFilter,
  Image as ImageIcon,
  Layers,
  Minus,
  Network,
  Plus,
  Scan,
  Undo2,
  Workflow,
  X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

import { useOrganization } from '@/api/hooks';
import type { OrganizationData, OrganizationProcess } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, FullscreenButton, KV, PageHeader, useFullscreen } from '@/components/ui';
import { notify } from '@/lib/feedback';
import { notifySaved, saveFile } from '@/lib/files';
import { svgToPng } from '@/pages/library/diagramImage';
import { shown } from '@/lib/codes';

import { FilterChips, FilterPanel } from './FilterPanel';
import type { Tint } from './OrgCard';
import OrgChart, { type OrgChartHandle, type View } from './OrgChart';
import {
  buildTree,
  carryOver,
  depthOf,
  firstLevel,
  layoutTree,
  LEVEL_NAME,
  openTo,
  ROOT,
  totals,
  walk,
  withoutDomain,
  type OrgLevel,
  type OrgNode,
  type Orientation,
  deliveryOf,
  facetsOf,
  filterData,
  isFiltered,
  isPartial,
  NO_FILTER,
  type Progress,
  STATES,
  rememberWhole,
  withoutParts,
  type Filter,
} from './structure';
import { contents, modelState } from './text';

const ICON: Record<OrgLevel, ReactNode> = {
  org: <Network size={18} />,
  unit: <Building2 size={18} />,
  domain: <Layers size={18} />,
  function: <Network size={18} />,
  sub: <FolderTree size={18} />,
  process: <Workflow size={18} />,
};
const LEVELS: OrgLevel[] = ['unit', 'domain', 'function', 'sub', 'process'];

/** How the person likes the chart, kept in this browser. */
const STORE = 'hub-organization';
interface Liking {
  domains: boolean;
  orientation: Orientation;
  tint: Tint;
  /** the filters stand open beside the chart */
  filters: boolean;
}
/** Beside the chart where there is room for both. */
const roomy = () => window.innerWidth >= 1360;
function recall(): Liking {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Liking>;
    return {
      domains: v.domains === true,
      orientation: v.orientation === 'right' ? 'right' : 'down',
      tint: v.tint === 'model' ? 'model' : 'place',
      filters: roomy() && v.filters !== false,
    };
  } catch {
    return { domains: false, orientation: 'down', tint: 'place', filters: roomy() };
  }
}
function remember(v: Liking) {
  try {
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    // private window: the choice holds until the page is left
  }
}

export default function OrganizationPage() {
  const q = useOrganization();
  return (
    <>
      <PageHeader
        eyebrow="Process architecture"
        title="Organization Structure"
        help="organization"
        subtitle="Business units, their functions, sub-functions and processes, drawn live from the process library."
        actions={
          <Link className="btn btn--ghost" to="/journeys?journey=organization">
            <CirclePlay size={15} /> Watch the journey
          </Link>
        }
      />
      {q.isLoading && <Loading shape="organization" chip label="Loading the organization…" />}
      <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      {q.data &&
        (q.data.processes.length || q.data.functions.length ? (
          <Structure data={q.data} />
        ) : (
          <Empty>There is nothing in the library that you can see yet.</Empty>
        ))}
    </>
  );
}

/** The filter stands in the address, so that a view can be sent to somebody. */
function useFilter(): [Filter, (patch: Partial<Filter>) => void] {
  const [params, setParams] = useSearchParams();
  const text = params.toString();
  const filter = useMemo<Filter>(() => {
    const p = new URLSearchParams(text);
    const list = (key: string) => (p.get(key) ?? '').split(',').filter(Boolean);
    const place = p.get('delivery')?.toLowerCase();
    return {
      functions: list('function'),
      subs: list('sub'),
      units: list('unit'),
      delivery: place === 'onshore' ? 'Onshore' : place === 'offshore' ? 'Offshore' : place === 'none' ? 'none' : '',
      progress: list('model').filter((x): x is Progress => STATES.some((s) => s.id === x)),
      // names, which may hold a comma: one entry each
      families: p.getAll('family'),
      jobs: p.getAll('job'),
    };
  }, [text]);
  const change = (patch: Partial<Filter>) => {
    const next = { ...filter, ...patch };
    setParams(
      (p) => {
        const put = (key: string, v: string) => (v ? p.set(key, v) : p.delete(key));
        put('function', next.functions.join(','));
        put('sub', next.subs.join(','));
        put('unit', next.units.join(','));
        put('delivery', next.delivery.toLowerCase());
        put('model', next.progress.join(','));
        p.delete('family');
        next.families.forEach((x) => p.append('family', x));
        p.delete('job');
        next.jobs.forEach((x) => p.append('job', x));
        return p;
      },
      { replace: true },
    );
  };
  return [filter, change];
}

/** Where a demonstration of the chart (Guided Journeys) stands at the beginning of a step. */
export interface OrgStart {
  /** a new number: go there */
  n: number;
  filter: Filter;
  domains: boolean;
  orientation: Orientation;
  tint: Tint;
  /** open down to this level */
  level?: OrgLevel;
}

/** The chart with its filters. With `demo` it keeps its state to itself: not in the address, not in the browser. */
export function Structure({ data: whole, demo }: { data: OrganizationData; demo?: OrgStart }) {
  const { user } = useAuth();
  const inAddress = useFilter();
  const [own, setOwn] = useState<Filter>(demo?.filter ?? NO_FILTER);
  const inDemo: typeof inAddress = [own, (patch) => setOwn((f) => ({ ...f, ...patch }))];
  const [filter, setFilter] = demo ? inDemo : inAddress;
  const data = useMemo(() => filterData(whole, filter), [whole, filter]);
  const filtered = isFiltered(filter);
  const partial = isPartial(filter);
  const facets = useMemo(() => facetsOf(whole, filter), [whole, filter]);
  const [liking, setLiking] = useState<Liking>(() =>
    demo ? { domains: demo.domains, orientation: demo.orientation, tint: demo.tint, filters: roomy() } : recall(),
  );
  const [empty, setEmpty] = useState(false);
  const { domains, orientation, tint } = liking;
  const makeTree = (withDomains: boolean) => {
    const made = buildTree(data, { domains: withDomains, empty: empty && !filtered });
    if (!partial) return made;
    const all = filterData(whole, withoutParts(filter));
    return rememberWhole(made, buildTree(all, { domains: withDomains, empty: false }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `data` changes with the filter
  const tree = useMemo(() => makeTree(domains), [data, whole, domains, empty]);
  const nodes = useMemo(() => new Map([...walk(tree)].map((w) => [w.node.key, w])), [tree]);

  const [opened, setOpened] = useState<Set<string> | null>(null);
  /** Down to what was asked for: a chosen sub-function, a chosen function, or as deep as it stays readable. */
  const start = useMemo(() => {
    const level = firstLevel(tree);
    if (filter.subs.length) return 'sub';
    return filter.functions.length || (filtered && depthOf(level) < depthOf('function')) ? 'function' : level;
  }, [tree, filter, filtered]);
  const open = useMemo(() => opened ?? openTo(tree, start), [opened, tree, start]);
  const [picked, setPicked] = useState('');
  const [branch, setBranch] = useState(ROOT);
  const [view, setView] = useState<View>({ n: 0, kind: 'open' });
  const look = (kind: View['kind'], key?: string) => setView((v) => ({ n: v.n + 1, kind, key }));
  /** Work that may take a moment (a thousand cards): the button answers at once, the chart follows. */
  const [waiting, later] = useTransition();

  // another filter is another chart: it starts from the top, also when the filter comes with the Back button
  const [drawnFor, setDrawnFor] = useState(filter);
  if (drawnFor !== filter) {
    setDrawnFor(filter);
    setOpened(null);
    setPicked('');
    setBranch(ROOT);
    look('open');
  }

  const [demoAt, setDemoAt] = useState(0);
  if (demo && demo.n !== demoAt) {
    setDemoAt(demo.n);
    setOwn(demo.filter);
    setDrawnFor(demo.filter);
    setLiking({ ...liking, domains: demo.domains, orientation: demo.orientation, tint: demo.tint });
    const start = buildTree(filterData(whole, demo.filter), { domains: demo.domains, empty: false });
    setOpened(demo.level ? openTo(start, demo.level) : null);
    setPicked('');
    setBranch(ROOT);
    look('open');
  }

  const top = nodes.get(branch)?.node ?? tree;
  const layout = useMemo(() => layoutTree(top, open, orientation), [top, open, orientation]);
  const selected = nodes.has(picked) ? picked : '';
  const chart = useRef<OrgChartHandle>(null);
  const { ref: stage, on: full, toggle: toggleFull } = useFullscreen<HTMLDivElement>();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(true);

  const sums = useMemo(() => totals(tree), [tree]);
  const level = useMemo(
    () => LEVELS.find((l) => (l !== 'domain' || domains) && same(openTo(tree, l), open)),
    [tree, open, domains],
  );
  /** what has no process yet, and therefore no business unit */
  const bare = useMemo(() => {
    const used = new Set(data.processes.map((p) => p.parent));
    const subs = data.sub_functions.filter((s) => !used.has(s.code));
    const alive = new Set(data.sub_functions.filter((s) => used.has(s.code)).map((s) => s.parent));
    return { functions: data.functions.filter((f) => !alive.has(f.code)).length, subs: subs.length };
  }, [data]);
  const everything = !!user && (user.is_admin || user.grants.some((g) => !g.scope));

  const change = (patch: Partial<Liking>) => {
    const next = { ...liking, ...patch };
    setLiking(next);
    if (!demo) remember(next);
    if (next.domains === domains && next.orientation === orientation) return; // the chart stays where it is
    if (next.domains !== domains) {
      const after = makeTree(next.domains);
      setOpened(carryOver(open, after));
      const like = (key: string) =>
        [...walk(after)].find((w) => w.node.key === key || withoutDomain(w.node.key) === withoutDomain(key))?.node.key;
      if (selected) setPicked(like(selected) ?? '');
      setBranch(like(branch) ?? ROOT);
    }
    look('open');
  };
  const showTo = (l: OrgLevel) =>
    later(() => {
      setOpened(openTo(tree, l));
      look('open');
    });
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpened(next);
    look('reveal', key);
  };
  const pick = (key: string) => {
    const n = nodes.get(key)?.node;
    if (!n) return;
    if (key === selected && n.children.length) return toggle(key);
    setPicked(key);
    if (n.children.length && !open.has(key)) setOpened(new Set(open).add(key));
    look('reveal', key);
  };
  /** Open everything above a card and go there. */
  const goTo = (key: string) => {
    const found = nodes.get(key);
    if (!found) return;
    setOpened(new Set([...open, ...found.path.map((p) => p.key)]));
    if (branch !== ROOT && !key.startsWith(`${branch}/`)) setBranch(ROOT);
    setPicked(key);
    look('reveal', key);
  };
  const narrow = (key: string) => {
    setBranch(key);
    setOpened(new Set(open).add(key));
    look('open');
  };

  const names = (codes: string[], rows: { code: string; name: string }[]) =>
    codes.map((c) => rows.find((r) => r.code === c)?.name ?? c);
  const filterText = [
    ...names(filter.functions, whole.functions),
    ...names(filter.subs, whole.sub_functions),
    ...names(filter.units, whole.units).map((n) => (n === '-' ? 'no business unit' : n)),
    ...filter.progress.map((x) => `model: ${STATES.find((s) => s.id === x)!.label.toLowerCase()}`),
    filter.delivery &&
      `${filter.delivery === 'none' ? 'location not stated' : filter.delivery.toLowerCase()} processes`,
  ]
    .filter(Boolean)
    .join(', ');

  const picture = async () => {
    if (!chart.current) return;
    setBusy(true);
    const work = notify.work({ key: 'download', title: 'Drawing the image…', text: 'The download starts by itself.' });
    await new Promise((done) => setTimeout(done, 40)); // the button shows it before the work starts
    try {
      const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
      const title = branch === ROOT ? 'Organization structure' : `Organization structure · ${top.name}`;
      const svg = chart.current.picture(title, [data.organization.name, filterText, date].filter(Boolean).join(' · '));
      const parts = [
        ...filter.units,
        ...filter.functions,
        ...filter.subs,
        filter.delivery === 'none' ? 'Not_stated' : filter.delivery,
      ];
      const name = `Organization_structure${[top.code, ...parts]
        .filter(Boolean)
        .slice(0, 5)
        .map((c) => `_${shown(c)}`)
        .join('')}.png`;
      saveFile(name, await svgToPng(svg, 2));
      notifySaved(name);
    } catch (e) {
      work.close();
      notify.error('The image was not made', e);
    } finally {
      setBusy(false);
    }
  };

  const count =
    filter.functions.length +
    filter.subs.length +
    filter.units.length +
    filter.progress.length +
    (filter.delivery ? 1 : 0);
  const detail = selected ? nodes.get(selected) : undefined;
  return (
    <div className="org-stage" ref={stage}>
      <div className="org-levels" role="group" aria-label="Show the chart down to a level">
        {LEVELS.map((l) => {
          const off = l === 'domain' && !domains;
          return (
            <div key={l} className={`org-level org-level--${l} ${level === l ? 'is-on' : ''} ${off ? 'is-off' : ''}`}>
              <button
                type="button"
                onClick={() => (off ? change({ domains: true }) : showTo(l))}
                aria-pressed={level === l}
                title={off ? 'Add the domain level' : `Open the chart down to the ${LEVEL_NAME[l][1].toLowerCase()}`}
              >
                <span className="org-level__icon">{ICON[l]}</span>
                <span className="org-level__text">
                  <b>{(off ? data.domains.length : sums[l]).toLocaleString()}</b>
                  <span>{LEVEL_NAME[l][(off ? data.domains.length : sums[l]) === 1 ? 0 : 1]}</span>
                </span>
              </button>
              {l === 'domain' && (
                <label
                  className="org-level__switch"
                  title={domains ? 'Hide the domain level' : 'Show the domain level'}
                >
                  <span className={`switch ${domains ? 'is-on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={domains}
                      aria-label="Domain level"
                      onChange={(e) => change({ domains: e.target.checked })}
                    />
                    <i />
                  </span>
                </label>
              )}
            </div>
          );
        })}
      </div>

      <div className="org-bar">
        <button
          type="button"
          className={`btn btn--ghost org-bar__filters ${liking.filters ? 'is-on' : ''}`}
          aria-pressed={liking.filters}
          onClick={() => change({ filters: !liking.filters })}
        >
          <ListFilter size={15} /> Filters
          {count > 0 && <b>{count}</b>}
        </button>
        <Finder tree={tree} onPick={goTo} />
        <Seg
          label="Colours"
          value={tint}
          onChange={(v) => change({ tint: v })}
          options={[
            ['place', 'Location'],
            ['model', 'Model status'],
          ]}
          title="What the colours say"
        />
        <Seg
          label="Direction"
          value={orientation}
          onChange={(v) => change({ orientation: v })}
          options={[
            ['down', 'Down'],
            ['right', 'Across'],
          ]}
          title="From top to bottom, or from left to right"
        />
        <span className="org-bar__space" />
        <button className="btn btn--ghost" disabled={busy} aria-busy={busy} onClick={() => void picture()}>
          <ImageIcon size={15} /> {busy ? 'Making the image…' : 'Image'}
        </button>
        <FullscreenButton on={full} toggle={toggleFull} />
      </div>
      <FilterChips data={whole} filter={filter} onChange={setFilter} />

      <div className={`org-work ${liking.filters ? 'has-filters' : ''}`}>
        {liking.filters && (
          <FilterPanel
            data={whole}
            filter={filter}
            facets={facets}
            onChange={setFilter}
            onClose={() => change({ filters: false })}
          />
        )}
        <div className={`org-canvas ${waiting ? 'is-waiting' : ''}`} onPointerDown={() => setHint(false)}>
          {waiting && (
            <div className="drawing" role="status">
              <span className="loading__chip">
                <i className="ring" aria-hidden /> Drawing the chart…
              </span>
            </div>
          )}
          {branch !== ROOT && (
            <div className="org-crumb">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => narrow(ROOT)}>
                <Undo2 size={13} /> Whole organization
              </button>
              <strong>{top.name}</strong>
            </div>
          )}
          {filtered && !data.functions.length && (
            <div className="org-none">
              <Empty>
                Nothing in the organization matches this filter.{' '}
                <button type="button" className="btn btn--sm" onClick={() => setFilter(NO_FILTER)}>
                  Clear filters
                </button>
              </Empty>
            </div>
          )}
          <OrgChart
            ref={chart}
            layout={layout}
            view={view}
            selected={selected}
            covered={detail && !onSmallScreen() ? 340 : 0}
            below={detail && onSmallScreen() ? 0.46 : 0}
            total={tree.processes.length}
            tint={tint}
            onPick={pick}
            onToggle={toggle}
            onLeave={() => setPicked('')}
            label={`Organization structure of ${data.organization.name}`}
          />
          <div className="org-zoom" role="group" aria-label="Zoom">
            <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => chart.current?.zoom(1.25)}>
              <Plus size={16} />
            </button>
            <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => chart.current?.zoom(0.8)}>
              <Minus size={16} />
            </button>
            <button
              type="button"
              title="Show everything"
              aria-label="Show everything"
              onClick={() => chart.current?.fit()}
            >
              <Scan size={16} />
            </button>
          </div>
          <div className={`org-hint ${hint && !view.n ? '' : 'is-gone'}`}>
            Click a card to open it · drag to move · Ctrl + wheel to zoom
          </div>
          {detail && (
            <Detail
              key={selected}
              node={detail.node}
              path={detail.path}
              data={data}
              narrowed={branch === selected}
              onGo={goTo}
              onNarrow={() => narrow(selected)}
              onClose={() => setPicked('')}
            />
          )}
        </div>
      </div>

      <div className="org-legend small" aria-label="Colours">
        {tint === 'place' ? (
          <>
            <span className="is-offshore">
              <u aria-hidden /> <strong>Offshore</strong> process, or function and sub-function with offshore processes
              only
            </span>
            <span className="is-onshore">
              <u aria-hidden /> Onshore process
            </span>
            <span className="is-part">
              <u aria-hidden /> Part of the processes that is offshore
            </span>
          </>
        ) : (
          <>
            <span className="is-approved">
              <u aria-hidden /> To-Be model <strong>approved</strong>
            </span>
            <span className="is-work">
              <u aria-hidden /> Model in work (draft or in review)
            </span>
            <span className="is-onshore">
              <u aria-hidden /> Not modelled yet
            </span>
          </>
        )}
      </div>
      <div className="org-notes small muted">
        <span>
          Business units and domains come from the applicability of each process. A process that applies to several of
          them appears under each, and is counted once in the totals.
        </span>
        {!filtered && bare.functions + bare.subs > 0 && (
          <label className="check">
            <input
              type="checkbox"
              checked={empty}
              onChange={(e) => {
                setEmpty(e.target.checked);
                if (e.target.checked) {
                  setOpened(new Set(open).add('u:-'));
                  look('reveal', 'u:-');
                } else look('open');
              }}
            />
            <span>
              Also show what has no process yet, and so no known business unit:{' '}
              {[some(bare.functions, 'function'), some(bare.subs, 'sub-function')].filter(Boolean).join(' and ')}
            </span>
          </label>
        )}
        {!everything && <span>You see the part of the library you have access to.</span>}
      </div>
    </div>
  );
}

function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  title,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  title: string;
}) {
  return (
    <span className="org-seg" title={title}>
      <span className="small muted">{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {options.map(([k, text]) => (
          <button
            key={k}
            type="button"
            className={`seg__btn ${value === k ? 'is-on' : ''}`}
            aria-pressed={value === k}
            onClick={() => onChange(k)}
          >
            {text}
          </button>
        ))}
      </span>
    </span>
  );
}

const some = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');

/** The details stand below the chart instead of beside it. */
const onSmallScreen = () => window.innerWidth <= 900;

function same(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((k) => b.has(k));
}

/** Where a card stands, in words. */
const trail = (path: OrgNode[]) =>
  path
    .filter((p) => p.level !== 'org')
    .map((p) => p.name)
    .join(' › ');

function Finder({ tree, onPick }: { tree: OrgNode; onPick: (key: string) => void }) {
  const [text, setText] = useState('');
  const term = useDeferredValue(text); // typing never waits for the list
  const [at, setAt] = useState(0);
  const found = useMemo(() => {
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const rows = [];
    for (const w of walk(tree)) {
      if (w.node.level === 'org') continue;
      const hay = `${shown(w.node.code)} ${w.node.name}`.toLowerCase();
      if (words.every((x) => hay.includes(x))) rows.push(w);
      if (rows.length >= 200) break;
    }
    return rows.sort((a, b) => depthOf(a.node.level) - depthOf(b.node.level)).slice(0, 12);
  }, [term, tree]);
  const take = (key: string) => {
    onPick(key);
    setText('');
  };
  const now = Math.min(at, found.length - 1);
  return (
    <div className="org-find">
      <input
        type="search"
        value={text}
        placeholder="Find a unit, function or process…"
        aria-label="Find in the organization"
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls="org-found"
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setAt(Math.min(now + 1, found.length - 1));
          else if (e.key === 'ArrowUp') setAt(Math.max(now - 1, 0));
          else if (e.key === 'Enter' && found[now]) take(found[now].node.key);
          else if (e.key === 'Escape') setText('');
          else return;
          e.preventDefault();
        }}
      />
      {text.trim() && (
        <ul id="org-found" role="listbox">
          {found.map(({ node, path }, i) => (
            <li key={node.key} role="option" aria-selected={i === now}>
              <button type="button" className={i === now ? 'is-on' : ''} onClick={() => take(node.key)}>
                <span className={`org-tag org-tag--${node.level}`}>{LEVEL_NAME[node.level][0]}</span>
                <span>
                  <b>{node.name}</b>
                  <small>{[shown(node.code), trail(path)].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            </li>
          ))}
          {!found.length && <li className="small muted org-find__none">Nothing found.</li>}
        </ul>
      )}
    </div>
  );
}

function Detail({
  node,
  path,
  data,
  narrowed,
  onGo,
  onNarrow,
  onClose,
}: {
  node: OrgNode;
  path: OrgNode[];
  data: OrganizationData;
  narrowed: boolean;
  onGo: (key: string) => void;
  onNarrow: () => void;
  onClose: () => void;
}) {
  const p = node.level === 'process' ? node.processes[0] : null;
  const approved = node.processes.filter((x) => x.approved).length;
  const inLibrary = ['function', 'sub', 'process'].includes(node.level);
  return (
    <aside className="org-detail" aria-label={`Details of ${node.name}`}>
      <div className="org-detail__head">
        <span className={`org-tag org-tag--${node.level}`}>{LEVEL_NAME[node.level][0]}</span>
        {node.code && <code>{shown(node.code)}</code>}
        <button type="button" className="icon-btn icon-btn--sm" aria-label="Close the details" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <h3>{node.name}</h3>
      {path.length > 1 && (
        <nav className="org-detail__path" aria-label="Where it stands">
          {path.slice(1).map((a, i) => (
            <span key={a.key}>
              {i > 0 && <ChevronRight size={12} />}
              <button type="button" onClick={() => onGo(a.key)}>
                {a.name}
              </button>
            </span>
          ))}
        </nav>
      )}
      {p ? (
        <ProcessFacts p={p} data={data} />
      ) : (
        <>
          <p className="org-detail__sum">{contents(node)}</p>
          <Places rows={node.whole ?? node.processes} filtered={!!node.whole} />
          {node.processes.length > 0 && (
            <div className="org-meter">
              <span className="small">
                {approved} of {node.processes.length} {node.processes.length === 1 ? 'process has' : 'processes have'}{' '}
                an approved To-Be model
              </span>
              <i>
                <b style={{ width: `${(100 * approved) / node.processes.length}%` }} />
              </i>
            </div>
          )}
          <h4>{node.children[0] ? LEVEL_NAME[node.children[0].level][1] : 'No process yet'}</h4>
          <ul className="org-detail__list">
            {node.children.map((c) => (
              <li key={c.key}>
                <button type="button" onClick={() => onGo(c.key)}>
                  <span>{c.name}</span>
                  <small>
                    {c.level === 'process' ? modelState(c.processes[0]) : contents(c)}
                    <Offshore node={c} />
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="org-detail__foot">
        {inLibrary && (
          <Link className="btn btn--primary btn--sm" to={`/library/${node.code}`}>
            {p ? 'Open the process' : 'Open in the repository'} <ArrowRight size={14} />
          </Link>
        )}
        {!p && node.level !== 'org' && !narrowed && node.children.length > 0 && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onNarrow}>
            <Crosshair size={14} /> Show only this part
          </button>
        )}
      </div>
    </aside>
  );
}

/** The offshore mark in words: “Offshore” on a process, “12 offshore” on what holds processes. */
function Offshore({ node }: { node: OrgNode }) {
  const n = deliveryOf(node.processes).Offshore;
  if (!n) return null;
  return <span className="org-off">{node.level === 'process' ? 'Offshore' : `${n} offshore`}</span>;
}

/** Onshore and offshore part of some processes. */
function Places({ rows, filtered }: { rows: OrganizationProcess[]; filtered: boolean }) {
  if (!rows.length) return null;
  const n = deliveryOf(rows);
  const parts = (
    [
      ['Offshore', 'Offshore', n.Offshore],
      ['Onshore', 'Onshore', n.Onshore],
      ['none', 'Not stated', n.none],
    ] as const
  ).filter(([, , v]) => v > 0);
  return (
    <div className="org-split">
      <i>
        {parts.map(([k, , v]) => (
          <b key={k} className={`is-${k.toLowerCase()}`} style={{ flexGrow: v }} />
        ))}
      </i>
      <span className="small">
        {parts.map(([k, name, v]) => (
          <span key={k} className={`is-${k.toLowerCase()}`}>
            <u aria-hidden /> {v} {name.toLowerCase()} ({Math.round((100 * v) / rows.length)}%)
          </span>
        ))}
        {filtered && <span className="muted">of all {rows.length}, also those the filter hides</span>}
      </span>
    </div>
  );
}

function ProcessFacts({ p, data }: { p: OrganizationProcess; data: OrganizationData }) {
  const name = (rows: { code: string; name: string }[], code: string) =>
    rows.find((r) => r.code === code)?.name ?? code;
  const chips = (codes: string[], rows: { code: string; name: string }[]) =>
    codes.length ? (
      <span className="chip-group">
        {codes.map((c) => (
          <span key={c} className="org-chip">
            {name(rows, c)}
          </span>
        ))}
      </span>
    ) : (
      ''
    );
  return (
    <KV
      rows={[
        [
          'Location',
          p.delivery === 'Offshore' ? <span className="org-off">Offshore</span> : p.delivery || 'Not stated',
        ],
        ['Business units', chips(p.units, data.units)],
        ['Domains', chips(p.domains, data.domains)],
        ['Job family', p.job_family],
        ['Sub-job family', p.sub_job_family],
        ['Process owner', p.owner],
        ['Process SME', p.sme],
        ['Model', p.version ? <Badge key="m">{p.status}</Badge> : ''],
        ['Version', p.version ? `${p.state} ${p.version}` : ''],
        ['Stage', p.stage],
      ]}
    />
  );
}
