/**
 * The organization structure as a tree, and where each card stands. Pure functions: no React and no DOM.
 *
 * A process that applies to several business units (or domains) stands under each of them, so the key of a card is its whole
 * path: `u:ISB/d:PMS/f:FIN/s:ACM/p:ACM-FIN-13-095`.
 */
import type { OrganizationData, OrganizationProcess } from '@/api/types';
import { flip } from '@/lib/lists';

export type OrgLevel = 'org' | 'unit' | 'domain' | 'function' | 'sub' | 'process';
export type Orientation = 'down' | 'right';

export interface OrgNode {
  key: string;
  level: OrgLevel;
  code: string;
  name: string;
  children: OrgNode[];
  /** the different processes below (and of) this node */
  processes: OrganizationProcess[];
  /** with a filter for onshore or offshore: the processes of this node without that filter */
  whole?: OrganizationProcess[];
  /** stands for what is not recorded yet, not for a real unit or domain */
  open?: boolean;
}

export const ROOT = 'org';
export const NONE = '-';

const DEPTH: OrgLevel[] = ['org', 'unit', 'domain', 'function', 'sub', 'process'];
export const depthOf = (level: OrgLevel) => DEPTH.indexOf(level);

export const LEVEL_NAME: Record<OrgLevel, [string, string]> = {
  org: ['Organization', 'Organization'],
  unit: ['Business unit', 'Business units'],
  domain: ['Domain', 'Domains'],
  function: ['Function', 'Functions'],
  sub: ['Sub-function', 'Sub-functions'],
  process: ['Process', 'Processes'],
};

/** The same place in the tree without the domain level: `u:ISB/f:FIN`. */
export const withoutDomain = (key: string) =>
  key
    .split('/')
    .filter((s) => !s.startsWith('d:'))
    .join('/');

export type Delivery = 'Onshore' | 'Offshore' | 'none';
/** How far the To-Be model of a process is. */
export type Progress = 'approved' | 'work' | 'none';
export interface Filter {
  /** codes of functions and sub-functions; a sub-function narrows its own function */
  functions: string[];
  subs: string[];
  /** codes of business units, NONE for processes without one */
  units: string[];
  delivery: Delivery | '';
  progress: Progress[];
  /** job families by name, and sub-job families by `jobKey` */
  families: string[];
  jobs: string[];
}
export const NO_FILTER: Filter = {
  functions: [],
  subs: [],
  units: [],
  delivery: '',
  progress: [],
  families: [],
  jobs: [],
};
export const isFiltered = (f: Filter) => f.functions.length + f.subs.length + f.units.length > 0 || isPartial(f);
/** Leaves out single processes, so that what a card holds is not everything there is. */
export const isPartial = (f: Filter) => f.delivery !== '' || f.progress.length + f.families.length + f.jobs.length > 0;
/** The same filter without the parts that leave out single processes. */
export const withoutParts = (f: Filter): Filter => ({ ...f, delivery: '', progress: [], families: [], jobs: [] });

/** Sub-job families are known by their name inside their family. */
export const jobKey = (family: string, sub: string) => `${family}|${sub}`;
const familyOf = (key: string) => key.slice(0, key.indexOf('|'));
const jobOf = (p: OrganizationProcess) => jobKey(p.job_family, p.sub_job_family);
export const jobName = (name: string) => name.slice(name.indexOf('|') + 1) || 'Not stated';

/** A choice of the filter that has parts of its own: a function, a job family. */
export interface Branch {
  code: string;
  name: string;
  parts: { code: string; name: string }[];
}
/** The job families in use with their sub-job families. */
export function jobFamilies(data: OrganizationData): Branch[] {
  const found = new Map<string, Set<string>>();
  for (const p of data.processes) {
    const own = found.get(p.job_family) ?? new Set();
    found.set(p.job_family, own.add(jobOf(p)));
  }
  const byName = (a: { code: string; name: string }, b: { code: string; name: string }) =>
    Number(!a.code) - Number(!b.code) || a.name.localeCompare(b.name);
  return [...found]
    .map(([code, parts]) => ({
      code,
      name: jobName(code),
      parts: [...parts].map((k) => ({ code: k, name: jobName(k) })).sort(byName),
    }))
    .sort(byName);
}

/** Several choices add up; where a part of one is chosen too, only the chosen parts of it stay. */
function among(whole: string[], parts: string[], parentOf: (part: string) => string | undefined) {
  if (!whole.length && !parts.length) return () => true;
  const all = new Set(whole);
  const some = new Set(parts);
  const narrowed = new Set(parts.map(parentOf));
  return (part: string) => {
    const parent = parentOf(part);
    return some.has(part) || (parent !== undefined && all.has(parent) && !narrowed.has(parent));
  };
}

const deliveredAs = (p: OrganizationProcess): Delivery => p.delivery || 'none';
export const progressOf = (p: OrganizationProcess): Progress => (p.approved ? 'approved' : p.version ? 'work' : 'none');

/** The questions a filter asks, each for itself. */
function tests(data: OrganizationData, f: Filter) {
  const parentOf = new Map(data.sub_functions.map((s) => [s.code, s.parent]));
  const units = new Set(f.units);
  const progress = new Set(f.progress);
  const inJob = among(f.families, f.jobs, familyOf);
  return {
    area: among(f.functions, f.subs, (sub) => parentOf.get(sub)),
    job: (p: OrganizationProcess) => inJob(jobOf(p)),
    unit: (p: OrganizationProcess) =>
      !units.size || (p.units.length ? p.units.some((u) => units.has(u)) : units.has(NONE)),
    delivery: (p: OrganizationProcess) => !f.delivery || deliveredAs(p) === f.delivery,
    progress: (p: OrganizationProcess) => !progress.size || progress.has(progressOf(p)),
  };
}

/** The part of the organization that a filter leaves. Whatever has no process that fits goes, too. */
export function filterData(data: OrganizationData, filter: Filter): OrganizationData {
  if (!isFiltered(filter)) return data;
  const is = tests(data, filter);
  let sub_functions = data.sub_functions.filter((s) => is.area(s.code));
  const processes = data.processes.filter(
    (p) => is.area(p.parent) && is.unit(p) && is.delivery(p) && is.progress(p) && is.job(p),
  );
  if (isPartial(filter) || filter.units.length) {
    const used = new Set(processes.map((p) => p.parent));
    sub_functions = sub_functions.filter((s) => used.has(s.code));
  }
  const parents = new Set(sub_functions.map((s) => s.parent));
  const units = new Set(processes.flatMap((p) => p.units));
  const domains = new Set(processes.flatMap((p) => p.domains));
  return {
    ...data,
    units: data.units.filter((u) => units.has(u.code) && (!filter.units.length || filter.units.includes(u.code))),
    domains: data.domains.filter((d) => domains.has(d.code)),
    functions: data.functions.filter((f) => parents.has(f.code)),
    sub_functions,
    processes,
  };
}

export const STATES: { id: Progress; label: string }[] = [
  { id: 'approved', label: 'Approved' },
  { id: 'work', label: 'In work' },
  { id: 'none', label: 'Not modelled' },
];

export { flip };

/** A choice as a whole gives way to its single parts and the other way round. */
function chooseWhole(whole: string[], parts: string[], code: string, own: string[]): [string[], string[]] {
  const on = whole.includes(code) || own.some((p) => parts.includes(p));
  return [on ? whole.filter((w) => w !== code) : [...whole, code], parts.filter((p) => !own.includes(p))];
}
function choosePart(whole: string[], parts: string[], of: string, code: string, own: string[]): [string[], string[]] {
  const chosen = parts.filter((p) => own.includes(p));
  const rest = parts.filter((p) => !own.includes(p));
  const others = whole.filter((w) => w !== of);
  // the whole was on: this part goes, the others stay
  const now = whole.includes(of) && !chosen.length ? own.filter((p) => p !== code) : flip(chosen, code);
  return now.length === own.length ? [[...others, of], rest] : [others, [...rest, ...now]];
}
export function chooseFunction(f: Filter, code: string, subs: string[]): Partial<Filter> {
  const [functions, left] = chooseWhole(f.functions, f.subs, code, subs);
  return { functions, subs: left };
}
export function chooseSub(f: Filter, fn: string, code: string, own: string[]): Partial<Filter> {
  const [functions, subs] = choosePart(f.functions, f.subs, fn, code, own);
  return { functions, subs };
}
export function chooseFamily(f: Filter, code: string, own: string[]): Partial<Filter> {
  const [families, jobs] = chooseWhole(f.families, f.jobs, code, own);
  return { families, jobs };
}
export function chooseJob(f: Filter, family: string, code: string, own: string[]): Partial<Filter> {
  const [families, jobs] = choosePart(f.families, f.jobs, family, code, own);
  return { families, jobs };
}

export interface Facets {
  /** processes that fit the whole filter */
  shown: number;
  functions: Map<string, number>;
  subs: Map<string, number>;
  units: Map<string, number>;
  delivery: Record<Delivery, number>;
  progress: Record<Progress, number>;
  families: Map<string, number>;
  jobs: Map<string, number>;
}

/** The number beside every choice: the processes it would show together with the other parts of the filter. */
export function facetsOf(data: OrganizationData, filter: Filter): Facets {
  const is = tests(data, filter);
  const parentOf = new Map(data.sub_functions.map((s) => [s.code, s.parent]));
  const out: Facets = {
    shown: 0,
    functions: new Map(),
    subs: new Map(),
    units: new Map(),
    delivery: { Onshore: 0, Offshore: 0, none: 0 },
    progress: { approved: 0, work: 0, none: 0 },
    families: new Map(),
    jobs: new Map(),
  };
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const p of data.processes) {
    const fits = {
      area: is.area(p.parent),
      unit: is.unit(p),
      delivery: is.delivery(p),
      progress: is.progress(p),
      job: is.job(p),
    };
    const missed = Object.values(fits).filter((x) => !x).length;
    if (!missed) out.shown += 1;
    /** everything else fits: the choices of this kind can count the process */
    const counts = (kind: keyof typeof fits) => !missed || (missed === 1 && !fits[kind]);
    if (counts('area')) {
      add(out.subs, p.parent);
      add(out.functions, parentOf.get(p.parent) ?? '');
    }
    if (counts('unit')) (p.units.length ? new Set(p.units) : [NONE]).forEach((u) => add(out.units, u));
    if (counts('delivery')) out.delivery[deliveredAs(p)] += 1;
    if (counts('progress')) out.progress[progressOf(p)] += 1;
    if (counts('job')) {
      add(out.families, p.job_family);
      add(out.jobs, jobOf(p));
    }
  }
  return out;
}

/** How many of some processes are done onshore, offshore, or do not say. */
export function deliveryOf(rows: OrganizationProcess[]): Record<Delivery, number> {
  const out = { Onshore: 0, Offshore: 0, none: 0 };
  for (const p of rows) out[deliveredAs(p)] += 1;
  return out;
}

export function progressIn(rows: OrganizationProcess[]): Record<Progress, number> {
  const out = { approved: 0, work: 0, none: 0 };
  for (const p of rows) out[progressOf(p)] += 1;
  return out;
}

export interface TreeOptions {
  domains: boolean;
  /** also the functions and sub-functions that have no process yet */
  empty: boolean;
}

export function buildTree(data: OrganizationData, { domains, empty }: TreeOptions): OrgNode {
  const used = new Set(data.processes.map((p) => p.parent));

  const node = (key: string, level: OrgLevel, code: string, name: string, children: OrgNode[]): OrgNode => ({
    key,
    level,
    code,
    name,
    children,
    processes: [...new Map(children.flatMap((c) => c.processes).map((p) => [p.code, p])).values()],
  });

  /** Functions → sub-functions → processes for a set of processes; `bare` adds the sub-functions without any. */
  const subsOf = groupBy(data.sub_functions, (s) => s.parent);
  const functions = (base: string, rows: OrganizationProcess[], bare = false): OrgNode[] => {
    const bySub = groupBy(rows, (p) => p.parent);
    return data.functions.flatMap((f) => {
      const fKey = `${base}/f:${f.code}`;
      const subs = (subsOf.get(f.code) ?? [])
        .filter((s) => bySub.has(s.code) || (bare && !used.has(s.code)))
        .map((s) => {
          const sKey = `${fKey}/s:${s.code}`;
          return node(
            sKey,
            'sub',
            s.code,
            s.name,
            (bySub.get(s.code) ?? []).map((p) => ({
              key: `${sKey}/p:${p.code}`,
              level: 'process' as const,
              code: p.code,
              name: p.name,
              children: [],
              processes: [p],
            })),
          );
        });
      return subs.length ? [node(fKey, 'function', f.code, f.name, subs)] : [];
    });
  };

  const below = (base: string, rows: OrganizationProcess[]): OrgNode[] => {
    if (!domains) return functions(base, rows);
    const known = data.domains.flatMap((d) => {
      const own = rows.filter((p) => p.domains.includes(d.code));
      const key = `${base}/d:${d.code}`;
      return own.length ? [node(key, 'domain', d.code, d.name, functions(key, own))] : [];
    });
    const without = rows.filter((p) => !p.domains.length);
    const key = `${base}/d:${NONE}`;
    return without.length
      ? [...known, { ...node(key, 'domain', '', 'No domain recorded', functions(key, without)), open: true }]
      : known;
  };

  const units = data.units.map((u) => {
    const key = `u:${u.code}`;
    const rows = data.processes.filter((p) => p.units.includes(u.code));
    return node(key, 'unit', u.code, u.name, below(key, rows));
  });
  const loose = data.processes.filter((p) => !p.units.length);
  const key = `u:${NONE}`;
  const rest = functions(key, loose, empty);
  if (rest.length) units.push({ ...node(key, 'unit', '', 'Not assigned yet', rest), open: true });
  return node(ROOT, 'org', '', data.organization.name, units);
}

function groupBy<T>(rows: T[], by: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = by(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

export function* walk(node: OrgNode, path: OrgNode[] = []): Generator<{ node: OrgNode; path: OrgNode[] }> {
  yield { node, path };
  for (const c of node.children) yield* walk(c, [...path, node]);
}

/** Let the cards of a tree filtered by location know what they hold in full, so that a part is not taken for everything. */
export function rememberWhole(tree: OrgNode, full: OrgNode): OrgNode {
  const known = new Map([...walk(full)].map((w) => [w.node.key, w.node.processes]));
  for (const { node } of walk(tree)) node.whole = known.get(node.key);
  return tree;
}

/** Nothing but offshore processes, also among those that a filter hides. */
export const allOffshore = (node: OrgNode) => {
  const rows = node.whole ?? node.processes;
  return rows.length > 0 && rows.every((p) => p.delivery === 'Offshore');
};

export const parentKey = (key: string) =>
  key === ROOT ? '' : key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : ROOT;

/** What the structure holds, each thing once. */
export function totals(root: OrgNode) {
  const seen: Record<OrgLevel, Set<string>> = {
    org: new Set(),
    unit: new Set(),
    domain: new Set(),
    function: new Set(),
    sub: new Set(),
    process: new Set(),
  };
  for (const { node } of walk(root)) if (!node.open) seen[node.level].add(node.code);
  return Object.fromEntries(DEPTH.map((l) => [l, seen[l].size])) as Record<OrgLevel, number>;
}

/** The cards that must be open so that the structure is shown down to a level. */
export function openTo(root: OrgNode, level: OrgLevel): Set<string> {
  const out = new Set<string>();
  for (const { node, path } of walk(root)) {
    if (depthOf(node.level) >= depthOf(level) || !node.children.length) continue;
    const child = node.children[0].level;
    if (depthOf(child) <= depthOf(level) && path.every((p) => out.has(p.key))) out.add(node.key);
  }
  return out;
}

/** How far to open at first: as deep as it stays readable, at least the business units. */
export function firstLevel(root: OrgNode, most = 26): OrgLevel {
  let level: OrgLevel = 'unit';
  for (const l of ['domain', 'function'] as const) {
    let n = 0;
    for (const { node } of walk(root)) if (depthOf(node.level) <= depthOf(l)) n += 1;
    if (n <= most) level = l;
  }
  return level;
}

/** Keep what is open when the domain level is switched on or off. */
export function carryOver(open: Set<string>, tree: OrgNode): Set<string> {
  const plain = new Set([...open].map(withoutDomain));
  const out = new Set<string>();
  for (const { node, path } of walk(tree)) {
    if (!node.children.length || !path.every((p) => out.has(p.key))) continue;
    if (plain.has(withoutDomain(node.key))) out.add(node.key); // a domain opens with its business unit
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ layout
export const SIZE: Record<OrgLevel, [number, number]> = {
  org: [344, 118],
  unit: [258, 120],
  domain: [236, 96],
  function: [272, 94],
  sub: [236, 86],
  process: [232, 86],
};

export interface Placed {
  node: OrgNode;
  x: number;
  y: number;
  w: number;
  h: number;
  parent: string;
  open: boolean;
  /** hangs below its parent in a list (from top to bottom) */
  hang: boolean;
  /** its own children hang below it */
  stack: boolean;
  /** columns of the list it stands in, and its own column (from 0) */
  columns: number;
  column: number;
  /** stands in a further column of a long list: its line runs along under the parent first */
  rail: boolean;
}

export interface Layout {
  items: Map<string, Placed>;
  width: number;
  height: number;
  orientation: Orientation;
}

const GAP: Record<OrgLevel, number> = { org: 0, unit: 44, domain: 30, function: 26, sub: 12, process: 10 };
const HANG: Record<OrgLevel, number> = { ...GAP, domain: 18, function: 18 };
const DOWN = 62; // between rows
const RIGHT = 74; // between columns
const INDENT = 26;
/** With more columns than this next to each other nobody can read the names any more: they become lists. */
const COLUMNS = 6;
const COLUMN_GAP = 24;
const ROW_GAP = 12;
/** From a card down to the line that leads to the further columns of its list. */
const RAIL = 12;

/** A long list of processes stands in several columns: 68 of them below each other are a ribbon nobody can follow. */
export const columnsFor = (n: number) => (n <= 6 ? 1 : n <= 12 ? 2 : n <= 30 ? 3 : 4);

interface Block {
  w: number;
  h: number;
  /** where the card of the block is, inside the block */
  cx: number;
  place: (x: number, y: number) => void;
}

export function layoutTree(root: OrgNode, open: Set<string>, orientation: Orientation): Layout {
  const items = new Map<string, Placed>();
  // Decided by the whole tree and not by what is open, so that opening a card never turns the chart into another kind of chart.
  const count: Partial<Record<OrgLevel, number>> = {};
  for (const { node } of walk(root)) count[node.level] = (count[node.level] ?? 0) + 1;
  const stacks = (level: OrgLevel): boolean => {
    if (level === 'function' || level === 'sub') return true;
    if (level === 'org' || level === 'process') return false;
    if (level === 'unit' && count.domain) return count.domain > COLUMNS;
    return (count.function ?? 0) > COLUMNS;
  };
  const put = (
    node: OrgNode,
    parent: string,
    x: number,
    y: number,
    hang: boolean,
    columns = 1,
    column = 0,
    rail = false,
  ) => {
    const [w, h] = SIZE[node.level];
    items.set(node.key, {
      node,
      x: Math.round(x),
      y: Math.round(y),
      w,
      h,
      parent,
      open: open.has(node.key) && node.children.length > 0,
      hang,
      stack: orientation === 'down' && stacks(node.level),
      columns,
      column,
      rail,
    });
  };

  /** The processes of an open card, in rows of several columns. */
  const grid = (node: OrgNode, hang: boolean): Block | null => {
    const columns = columnsFor(node.children.length);
    if (!open.has(node.key) || columns === 1 || node.children[0].level !== 'process') return null;
    const [w, h] = SIZE.process;
    const rows = Math.ceil(node.children.length / columns);
    return {
      w: columns * w + (columns - 1) * COLUMN_GAP,
      h: rows * h + (rows - 1) * ROW_GAP,
      cx: h / 2,
      place: (x, y) =>
        node.children.forEach((c, i) => {
          const at = i % columns;
          const row = Math.floor(i / columns);
          put(c, node.key, x + at * (w + COLUMN_GAP), y + row * (h + ROW_GAP), hang, columns, at);
        }),
    };
  };

  /** How many long lists stand beside each other: together they should fill the screen, not run off its lower edge. */
  const beside = (node: OrgNode) => {
    if (orientation === 'right') return 1 / Math.max(1, root.children.filter((u) => open.has(u.key)).length); // below each other
    if (node.level !== 'unit' && node.level !== 'domain') return 1;
    let n = 0;
    for (const { node: x } of walk(root)) if (x.level === node.level && open.has(x.key)) n += 1;
    return Math.max(1, n);
  };
  /** A long list is set in columns like a newspaper, in the same order. */
  const newspaper = (node: OrgNode, parent: string, kids: Block[]): number[][] => {
    const all = [kids.map((_, i) => i)];
    if (kids.length < 4 || (node.level === 'function' && parent) || node.level === 'sub') return all;
    const gap = HANG[node.children[0].level];
    const total = kids.reduce((n, k) => n + k.h + gap, 0);
    const wide = Math.max(...kids.map((k) => k.w)) + INDENT;
    const shape = total > 6000 ? 2.1 : 1;
    const columns = Math.min(
      orientation === 'right' ? 16 : 8,
      kids.length,
      Math.round(Math.sqrt((shape * total) / (wide * beside(node)))),
    );
    if (columns < 2) return all;
    const out: number[][] = [[]];
    let height = 0;
    let left = total;
    kids.forEach((k, i) => {
      const room = left / (columns - out.length + 1); // what is still to place, over the columns still free
      if (height && out.length < columns && height + k.h / 2 > room) {
        out.push([]);
        left -= height;
        height = 0;
      }
      out[out.length - 1].push(i);
      height += k.h + gap;
    });
    return out;
  };

  /** A list that hangs below its card. */
  const hanging = (node: OrgNode, parent: string, hang: boolean, rail = false): Block => {
    const [w, h] = SIZE[node.level];
    const many = grid(node, true);
    if (many)
      return {
        w: Math.max(w, INDENT + many.w),
        h: h + 16 + many.h,
        cx: w / 2,
        place: (x, y) => {
          put(node, parent, x, y, hang, 1, 0, rail);
          many.place(x + INDENT, y + h + 16);
        },
      };
    if (!open.has(node.key) || !node.children.length)
      return { w, h, cx: w / 2, place: (x, y) => put(node, parent, x, y, hang, 1, 0, rail) };
    const plain = node.children.map((c) => hanging(c, node.key, true));
    const columns = newspaper(node, parent, plain);
    // the cards of the further columns have to know it, for their lines
    const kids = plain.map((k, i) => (columns[0].includes(i) ? k : hanging(node.children[i], node.key, true, true)));
    const start = columns.length > 1 ? h + 2 * RAIL : h + 16;
    let left = INDENT;
    let height = h;
    const at: [number, number][] = [];
    for (const list of columns) {
      let y = start;
      let wide = 0;
      list.forEach((i, n) => {
        if (n) y += HANG[node.children[i].level];
        at[i] = [left, y];
        y += kids[i].h;
        wide = Math.max(wide, kids[i].w);
      });
      height = Math.max(height, y);
      left += wide + INDENT + 14;
    }
    return {
      w: Math.max(w, left - INDENT - 14),
      h: height,
      cx: w / 2,
      place: (x, y) => {
        put(node, parent, x, y, hang, 1, 0, rail);
        kids.forEach((k, i) => k.place(x + at[i][0], y + at[i][1]));
      },
    };
  };

  /** Children side by side, their card centred above them. */
  const row = (node: OrgNode, parent: string): Block => {
    if (node.level === 'process' || stacks(node.level)) return hanging(node, parent, false);
    const [w, h] = SIZE[node.level];
    const kids = open.has(node.key) ? node.children.map((c) => row(c, node.key)) : [];
    if (!kids.length) return { w, h, cx: w / 2, place: (x, y) => put(node, parent, x, y, false) };
    let width = 0;
    const at = kids.map((k, i) => {
      const x = width + (i ? GAP[node.children[i].level] : 0);
      width = x + k.w;
      return x;
    });
    const middle = (at[0] + kids[0].cx + at[at.length - 1] + kids[kids.length - 1].cx) / 2;
    const shift = Math.max(0, w / 2 - middle); // the card is wider than its children
    return {
      w: Math.max(width + shift, middle + shift + w / 2),
      h: h + DOWN + Math.max(...kids.map((k) => k.h)),
      cx: middle + shift,
      place: (x, y) => {
        put(node, parent, x + middle + shift - w / 2, y, false);
        kids.forEach((k, i) => k.place(x + shift + at[i], y + h + DOWN));
      },
    };
  };

  /** Children below each other, their card to the left at half height. */
  const column = (node: OrgNode, parent: string): Block => {
    const [w, h] = SIZE[node.level];
    const many = grid(node, false);
    if (many) {
      const height = Math.max(h, many.h);
      return {
        w: w + RIGHT + many.w,
        h: height,
        cx: height / 2,
        place: (x, y) => {
          put(node, parent, x, y + (height - h) / 2, false);
          many.place(x + w + RIGHT, y + (height - many.h) / 2);
        },
      };
    }
    const kids = open.has(node.key) ? node.children.map((c) => column(c, node.key)) : [];
    if (!kids.length) return { w, h, cx: h / 2, place: (x, y) => put(node, parent, x, y, false) };
    // too much for one column: the list is set below the card, in several columns
    if ((node.level === 'unit' || node.level === 'domain') && kids.reduce((n, k) => n + k.h, 0) > 5000)
      return { ...hanging(node, parent, false), cx: h / 2 };
    let height = 0;
    const at = kids.map((k, i) => {
      const y = height + (i ? Math.max(12, GAP[node.children[i].level] / 1.6) : 0);
      height = y + k.h;
      return y;
    });
    const middle = (at[0] + kids[0].cx + at[at.length - 1] + kids[kids.length - 1].cx) / 2;
    const shift = Math.max(0, h / 2 - middle);
    return {
      w: w + RIGHT + Math.max(...kids.map((k) => k.w)),
      h: Math.max(height + shift, middle + shift + h / 2),
      cx: middle + shift,
      place: (x, y) => {
        put(node, parent, x, y + middle + shift - h / 2, false);
        kids.forEach((k, i) => k.place(x + w + RIGHT, y + shift + at[i]));
      },
    };
  };

  const block = orientation === 'down' ? row(root, '') : column(root, '');
  block.place(0, 0);
  return { items, width: block.w, height: block.h, orientation };
}

/** The line from a card to its parent, with rounded corners. `a` = parent, `b` = child. */
export function linkPath(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number; hang: boolean; column?: number; rail?: boolean },
  orientation: Orientation,
): string {
  const n = (v: number) => Math.round(v * 10) / 10;
  if (b.column) {
    // not in the first column: along the gap above its row, then down the gap in front of it
    const [x0, y0] = b.hang ? [a.x + INDENT / 2, a.y + a.h] : [a.x + a.w, a.y + a.h / 2];
    const spine = b.hang ? x0 : a.x + a.w + RIGHT / 2;
    const gap = b.y - ROW_GAP / 2;
    const front = b.x - COLUMN_GAP / 2;
    return `M${n(x0)} ${n(y0)}${b.hang ? '' : `H${n(spine)}`}V${n(gap)}H${n(front - 6)}Q${n(front)} ${n(gap)} ${n(front)} ${n(gap + 6)}V${n(b.y + b.h / 2 - 6)}Q${n(front)} ${n(b.y + b.h / 2)} ${n(front + 6)} ${n(b.y + b.h / 2)}H${n(b.x)}`;
  }
  if (b.hang) {
    const x = a.x + INDENT / 2;
    const y = b.y + b.h / 2;
    const top = a.y + a.h;
    if (b.rail) {
      const spine = b.x - INDENT / 2;
      const along = top + RAIL;
      const q = Math.max(0, Math.min(8, (spine - x) / 2, (y - along) / 2));
      return `M${n(x)} ${n(top)}V${n(along)}H${n(spine - q)}Q${n(spine)} ${n(along)} ${n(spine)} ${n(along + q)}V${n(y - q)}Q${n(spine)} ${n(y)} ${n(spine + q)} ${n(y)}H${n(b.x)}`;
    }
    const r = Math.max(0, Math.min(8, y - top, b.x - x));
    return `M${n(x)} ${n(top)}V${n(y - r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}H${n(b.x)}`;
  }
  if (orientation === 'right') {
    const [x1, y1, x2, y2] = [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2];
    const mid = (x1 + x2) / 2;
    const r = Math.max(0, Math.min(12, Math.abs(y2 - y1) / 2, Math.abs(x2 - x1) / 2));
    if (r < 0.5) return `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`;
    const s = Math.sign(y2 - y1);
    return `M${n(x1)} ${n(y1)}H${n(mid - r)}Q${n(mid)} ${n(y1)} ${n(mid)} ${n(y1 + s * r)}V${n(y2 - s * r)}Q${n(mid)} ${n(y2)} ${n(mid + r)} ${n(y2)}H${n(x2)}`;
  }
  const [x1, y1, x2, y2] = [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
  const mid = y1 + DOWN / 2;
  const r = Math.max(0, Math.min(12, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2));
  if (r < 0.5) return `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`;
  const s = Math.sign(x2 - x1);
  return `M${n(x1)} ${n(y1)}V${n(mid - r)}Q${n(x1)} ${n(mid)} ${n(x1 + s * r)} ${n(mid)}H${n(x2 - s * r)}Q${n(x2)} ${n(mid)} ${n(x2)} ${n(mid + r)}V${n(y2)}`;
}
