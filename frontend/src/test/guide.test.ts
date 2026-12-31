import { describe, expect, it } from 'vitest';

import pkg from '../../package.json';
import app from '../App.tsx?raw';
import { CHAPTERS } from '../pages/guide/content';

const pages = import.meta.glob('../pages/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;
const sections = CHAPTERS.flatMap((c) => c.sections);
const ids = new Set(sections.map((s) => s.id));

describe('the user guide', () => {
  it('says what is new in this version', () => {
    const news = sections.find((s) => s.id === 'whats-new')!.blocks.find((b) => 'table' in b)!;
    const first = 'table' in news ? news.table.rows[0][0] : '';
    expect(first).toBe(`v${pkg.version.split('.').slice(0, 2).join('.')}`);
  });

  it('has every section that a page opens', () => {
    const wanted = Object.values(pages).flatMap((code) => [...code.matchAll(/\bhelp="([\w-]+)"/g)].map((m) => m[1]));
    expect(wanted.length).toBeGreaterThan(10);
    expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('leads only to pages that exist', () => {
    const routes = [...app.matchAll(/path="([^"]+)"/g)].map((m) => `/${m[1]}`);
    const links = sections.flatMap((s) => s.blocks.flatMap((b) => ('go' in b ? b.go.map((g) => g.to) : [])));
    expect(links.filter((to) => !routes.includes(to.replace(/[?#].*/, '')))).toEqual([]);
  });

  it('uses each section id once', () => expect(ids.size).toBe(sections.length));
});
