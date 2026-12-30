import { describe, expect, it } from 'vitest';

import type { OrganizationData, OrganizationProcess } from '@/api/types';
import {
  allOffshore,
  buildTree,
  carryOver,
  chooseFunction,
  chooseSub,
  deliveryOf,
  facetsOf,
  filterData,
  layoutTree,
  linkPath,
  NO_FILTER,
  chooseFamily,
  chooseJob,
  jobFamilies,
  jobKey,
  NONE,
  openTo,
  parentKey,
  rememberWhole,
  totals,
  walk,
  type Filter,
  type OrgNode,
} from '@/pages/organization/structure';

const process = (code: string, parent: string, units: string[], domains: string[]): OrganizationProcess => ({
  code,
  name: `Process ${code}`,
  parent,
  units,
  domains,
  owner: '',
  sme: '',
  state: '',
  version: '',
  status: '',
  approved: false,
  stage: '',
  delivery: '',
  job_family: '',
  sub_job_family: '',
});
const named = (codes: string[]) => codes.map((code) => ({ code, name: `Name of ${code}` }));

const data: OrganizationData = {
  organization: { name: 'Company', short_name: 'Co' },
  units: named(['A', 'B']),
  domains: named(['D1', 'D2']),
  functions: named(['F1', 'F2', 'F3']).map((f) => ({ ...f, number: 1 })),
  sub_functions: [
    { code: 'S1', name: 'S1', parent: 'F1' },
    { code: 'S2', name: 'S2', parent: 'F2' },
    { code: 'S3', name: 'S3', parent: 'F2' },
    { code: 'S4', name: 'S4', parent: 'F3' },
  ],
  processes: [
    process('P1', 'S1', ['A', 'B'], ['D1']),
    process('P2', 'S2', ['A'], ['D1', 'D2']),
    process('P3', 'S2', ['A'], []),
    process('P4', 'S3', [], ['D1']),
  ],
};
const keys = (root: OrgNode) => [...walk(root)].map((w) => w.node.key);

describe('organization structure', () => {
  it('puts a process under each of its business units', () => {
    const tree = buildTree(data, { domains: false, empty: false });
    expect(keys(tree)).toEqual([
      'org',
      'u:A',
      'u:A/f:F1',
      'u:A/f:F1/s:S1',
      'u:A/f:F1/s:S1/p:P1',
      'u:A/f:F2',
      'u:A/f:F2/s:S2',
      'u:A/f:F2/s:S2/p:P2',
      'u:A/f:F2/s:S2/p:P3',
      'u:B',
      'u:B/f:F1',
      'u:B/f:F1/s:S1',
      'u:B/f:F1/s:S1/p:P1',
      'u:-',
      'u:-/f:F2',
      'u:-/f:F2/s:S3',
      'u:-/f:F2/s:S3/p:P4',
    ]);
    expect(tree.processes).toHaveLength(4); // each counted once
    expect(totals(tree)).toMatchObject({ unit: 2, function: 2, sub: 3, process: 4 });
  });

  it('adds the domain level, with what has none', () => {
    const tree = buildTree(data, { domains: true, empty: false });
    expect(tree.children[0].children.map((d) => d.name)).toEqual(['Name of D1', 'Name of D2', 'No domain recorded']);
    expect(tree.children[0].processes).toHaveLength(3); // P2 serves two domains, and is one process
    expect(totals(tree).domain).toBe(2);
  });

  it('answers every part of the filter, with the numbers beside the choices', () => {
    const some: OrganizationData = {
      ...data,
      processes: data.processes.map((p, i) => ({
        ...p,
        delivery: (['Offshore', 'Onshore', '', 'Offshore'] as const)[i],
        version: i < 2 ? 'v1.0' : '',
        approved: i === 0,
      })),
    };
    const codes = (f: Partial<Filter>) => filterData(some, { ...NO_FILTER, ...f }).processes.map((p) => p.code);
    expect(codes({ units: ['B'] })).toEqual(['P1']);
    expect(codes({ units: [NONE] })).toEqual(['P4']);
    expect(codes({ progress: ['work', 'none'] })).toEqual(['P2', 'P3', 'P4']);
    expect(codes({ functions: ['F2'], delivery: 'Offshore' })).toEqual(['P4']);
    // P1 stands under A only when A is asked for
    expect(filterData(some, { ...NO_FILTER, units: ['A'] }).units.map((u) => u.code)).toEqual(['A']);
    const n = facetsOf(some, { ...NO_FILTER, functions: ['F2'] });
    expect(n.shown).toBe(3);
    expect(Object.fromEntries(n.functions)).toEqual({ F1: 1, F2: 3 }); // what another function would show
    expect(Object.fromEntries(n.units)).toEqual({ A: 2, [NONE]: 1 });
    expect(n.delivery).toEqual({ Onshore: 1, Offshore: 1, none: 1 });
    expect(n.progress).toEqual({ approved: 0, work: 1, none: 2 });
  });

  it('turns a function into its single sub-functions and back', () => {
    const subs = ['S2', 'S3'];
    const all = { ...NO_FILTER, ...chooseFunction(NO_FILTER, 'F2', subs) };
    expect(all.functions).toEqual(['F2']);
    const one = { ...all, ...chooseSub(all, 'F2', 'S2', subs) };
    expect([one.functions, one.subs]).toEqual([[], ['S3']]);
    const both = { ...one, ...chooseSub(one, 'F2', 'S2', subs) };
    expect([both.functions, both.subs]).toEqual([['F2'], []]);
    expect(chooseFunction(one, 'F2', subs)).toEqual({ functions: [], subs: [] });
  });

  it.each(['down', 'right'] as const)('fits a very large library on a screen (%s)', (orientation) => {
    const functions = Array.from({ length: 20 }, (_, i) => ({ code: `F${i}`, name: `Function ${i}`, number: i }));
    const sub_functions = Array.from({ length: 100 }, (_, i) => ({
      code: `S${i}`,
      name: `Sub ${i}`,
      parent: `F${i % 20}`,
    }));
    const processes = Array.from({ length: 1200 }, (_, i) =>
      process(`P${i}`, `S${(i * 7) % 100}`, i % 3 ? ['A', 'B'] : ['A'], []),
    );
    const tree = buildTree({ ...data, functions, sub_functions, processes }, { domains: false, empty: false });
    const started = performance.now();
    const { items, width, height } = layoutTree(tree, openTo(tree, 'process'), orientation);
    expect(performance.now() - started).toBeLessThan(400);
    expect(items.size).toBeGreaterThan(2000);
    expect(width / height).toBeGreaterThan(0.6);
    expect(width / height).toBeLessThan(4.5);
    // no two cards touch, however many columns there are
    const all = [...items.values()].sort((a, b) => a.x - b.x);
    all.forEach((a, i) => {
      for (let k = i + 1; k < all.length && all[k].x < a.x + a.w; k += 1)
        if (all[k].y < a.y + a.h && a.y < all[k].y + all[k].h) throw new Error(`${a.node.key} × ${all[k].node.key}`);
    });
  });

  it('shows functions without a process only when asked', () => {
    const rest = buildTree(data, { domains: true, empty: true }).children.find((u) => u.open)!;
    expect(rest.children.map((f) => f.code)).toEqual(['F2', 'F3']);
  });

  it('keeps what is open when the domain level changes', () => {
    const plain = buildTree(data, { domains: false, empty: false });
    const deep = buildTree(data, { domains: true, empty: false });
    const open = new Set(['org', 'u:A', 'u:A/f:F2']);
    const more = carryOver(open, deep);
    expect(more).toContain('u:A/d:D1/f:F2');
    expect(more).not.toContain('u:B');
    expect(carryOver(more, plain)).toEqual(open);
  });

  it.each(['down', 'right'] as const)('never lets two cards touch (%s)', (orientation) => {
    for (const domains of [false, true]) {
      const tree = buildTree(data, { domains, empty: true });
      for (const level of ['unit', 'function', 'sub', 'process'] as const) {
        const { items, width, height } = layoutTree(tree, openTo(tree, level), orientation);
        const all = [...items.values()];
        for (const [i, a] of all.entries()) {
          expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= width + 1 && a.y + a.h <= height + 1).toBe(true);
          for (const b of all.slice(i + 1))
            expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
          const up = items.get(a.parent);
          expect(parentKey(a.node.key)).toBe(a.parent);
          if (up) expect(linkPath(up, a, orientation)).not.toMatch(/NaN|undefined/);
        }
      }
      expect(layoutTree(tree, openTo(tree, 'process'), orientation).items.size).toBe(keys(tree).length);
    }
  });

  it.each(['down', 'right'] as const)(
    'sets long lists in columns, with lines that cross no card (%s)',
    (orientation) => {
      const many = {
        ...data,
        processes: Array.from({ length: 68 }, (_, i) => ({
          ...data.processes[0],
          code: `Q${i}`,
          name: `Process ${i}`,
        })),
      };
      const tree = buildTree(many, { domains: false, empty: false });
      const { items, width, height } = layoutTree(tree, openTo(tree, 'process'), orientation);
      const all = [...items.values()];
      const list = all.filter((i) => i.node.level === 'process');
      expect(new Set(list.map((i) => i.column)).size).toBe(4);
      expect(Math.max(width, height) / Math.min(width, height)).toBeLessThan(4);
      for (const card of list) {
        const path = linkPath(items.get(card.parent)!, card, orientation);
        let [x, y] = [0, 0];
        for (const [, c, args] of path.matchAll(/([MHVQL])([^MHVQL]+)/g)) {
          const v = args.trim().split(/[ ,]+/).map(Number);
          const [x2, y2] = c === 'H' ? [v[0], y] : c === 'V' ? [x, v[0]] : v.slice(-2);
          if (c === 'H' || c === 'V')
            for (const o of list) {
              const clear =
                Math.max(x, x2) <= o.x ||
                Math.min(x, x2) >= o.x + o.w ||
                Math.max(y, y2) <= o.y ||
                Math.min(y, y2) >= o.y + o.h;
              if (o !== card) expect(clear).toBe(true);
            }
          [x, y] = [x2, y2];
        }
        expect([x, y]).toEqual([card.x, card.y + card.h / 2]);
      }
    },
  );
});

describe('filter', () => {
  const at = (code: string, delivery: OrganizationProcess['delivery']) => ({
    ...data.processes.find((p) => p.code === code)!,
    delivery,
  });
  const located = {
    ...data,
    processes: [at('P1', 'Onshore'), at('P2', 'Offshore'), at('P3', 'Onshore'), at('P4', '')],
  };
  const left = (f: Partial<typeof NO_FILTER>) => {
    const d = filterData(located, { ...NO_FILTER, ...f });
    return {
      units: d.units.map((u) => u.code),
      functions: d.functions.map((x) => x.code),
      subs: d.sub_functions.map((x) => x.code),
      processes: d.processes.map((p) => p.code),
    };
  };
  it('leaves everything alone without a choice', () => {
    expect(filterData(located, NO_FILTER)).toBe(located);
  });
  it('shows a function wherever it is used', () => {
    expect(left({ functions: ['F1'] })).toEqual({
      units: ['A', 'B'],
      functions: ['F1'],
      subs: ['S1'],
      processes: ['P1'],
    });
    expect(left({ functions: ['F1', 'F2'] }).subs).toEqual(['S1', 'S2', 'S3']);
  });
  it('narrows a function to its chosen sub-functions, and only that one', () => {
    expect(left({ functions: ['F1', 'F2'], subs: ['S3'] }).subs).toEqual(['S1', 'S3']);
    expect(left({ subs: ['S2'] })).toEqual({ units: ['A'], functions: ['F2'], subs: ['S2'], processes: ['P2', 'P3'] });
  });
  it('shows what is offshore, onshore or not stated', () => {
    expect(left({ delivery: 'Offshore' })).toEqual({
      units: ['A'],
      functions: ['F2'],
      subs: ['S2'],
      processes: ['P2'],
    });
    expect(left({ delivery: 'Onshore' }).processes).toEqual(['P1', 'P3']);
    expect(left({ delivery: 'none' })).toEqual({ units: [], functions: ['F2'], subs: ['S3'], processes: ['P4'] });
    expect(left({ functions: ['F1'], delivery: 'Offshore' }).functions).toEqual([]);
    expect(deliveryOf(located.processes)).toEqual({ Onshore: 2, Offshore: 1, none: 1 });
  });
  it('does not take the offshore part of a function for all of it', () => {
    const only = { ...NO_FILTER, delivery: 'Offshore' as const };
    const full = buildTree(located, { domains: false, empty: false });
    const tree = rememberWhole(buildTree(filterData(located, only), { domains: false, empty: false }), full);
    const sub = [...walk(tree)].find((w) => w.node.key === 'u:A/f:F2/s:S2')!.node;
    expect([sub.processes.length, sub.whole!.length, allOffshore(sub)]).toEqual([1, 2, false]);
    expect(allOffshore(sub.children[0])).toBe(true);
  });
});

describe('job families', () => {
  const p = (code: string, family: string, job: string, more: Partial<OrganizationProcess> = {}) => ({
    ...process(code, 'S1', ['A'], []),
    job_family: family,
    sub_job_family: job,
    ...more,
  });
  const jobs: OrganizationData = {
    ...data,
    processes: [
      p('P1', 'Finance', 'Tax'),
      p('P2', 'Finance', 'Treasury, cash', { delivery: 'Offshore' }),
      p('P3', 'HSE', 'Tax'),
      p('P4', '', ''),
    ],
  };
  const left = (f: Partial<Filter>) => filterData(jobs, { ...NO_FILTER, ...f }).processes.map((x) => x.code);

  it('lists the families in use with their parts, what is not stated last', () => {
    expect(jobFamilies(jobs).map((f) => [f.name, f.parts.map((x) => x.name)])).toEqual([
      ['Finance', ['Tax', 'Treasury, cash']],
      ['HSE', ['Tax']],
      ['Not stated', ['Not stated']],
    ]);
  });
  it('filters by family and sub-job family, together with the other filters', () => {
    expect(left({ families: ['Finance'] })).toEqual(['P1', 'P2']);
    expect(left({ jobs: [jobKey('HSE', 'Tax')] })).toEqual(['P3']); // the same name in another family stays out
    expect(left({ families: ['Finance', 'HSE'], jobs: [jobKey('Finance', 'Tax')] })).toEqual(['P1', 'P3']);
    expect(left({ families: ['Finance'], delivery: 'Offshore' })).toEqual(['P2']);
    expect(left({ families: [''] })).toEqual(['P4']);
  });
  it('counts what every choice would show', () => {
    const n = facetsOf(jobs, { ...NO_FILTER, families: ['HSE'], delivery: 'Offshore' });
    expect([n.shown, n.families.get('Finance'), n.families.get('HSE')]).toEqual([0, 1, undefined]);
    expect(n.delivery).toEqual({ Onshore: 0, Offshore: 0, none: 1 });
  });
  it('chooses a family as a whole or by its parts', () => {
    const own = [jobKey('Finance', 'Tax'), jobKey('Finance', 'Treasury, cash')];
    const all = { ...NO_FILTER, ...chooseFamily(NO_FILTER, 'Finance', own) };
    const one = { ...all, ...chooseJob(all, 'Finance', own[0], own) };
    expect([one.families, one.jobs]).toEqual([[], [own[1]]]);
    expect(chooseJob(one, 'Finance', own[0], own)).toEqual({ families: ['Finance'], jobs: [] });
  });
});
