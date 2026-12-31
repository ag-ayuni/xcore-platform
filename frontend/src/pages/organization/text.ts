/** Words of the organization chart, and names cut into lines that fit: SVG has no line breaks of its own. */
import type { OrganizationProcess } from '@/api/types';

import { LEVEL_NAME, type OrgNode } from './structure';

let ctx: CanvasRenderingContext2D | null | undefined;
const kept = new Map<string, string[]>();
export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';

function width(text: string, font: string): number {
  if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * 7;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/** The fonts of the page may arrive after the first drawing: measure again then. */
export function forgetWidths(): void {
  kept.clear();
}

export function wrap(text: string, size: number, weight: number, room: number, most = 2): string[] {
  const id = `${size}|${weight}|${room}|${most}|${text}`;
  const known = kept.get(id);
  if (known) return known;
  const font = `${weight} ${size}px ${FONT}`;
  const fits = (t: string) => width(t, font) <= room;
  const cut = (t: string) => {
    let s = t;
    while (s.length > 1 && !fits(`${s}…`)) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  };
  const lines: string[] = [];
  let line = '';
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i += 1) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (fits(next)) {
      line = next;
      continue;
    }
    if (lines.length === most - 1 || !line) {
      line = cut(line ? [line, ...words.slice(i)].join(' ') : next);
      if (lines.length === most - 1) break;
      continue;
    }
    lines.push(line);
    line = '';
    i -= 1; // the word starts the next line
  }
  if (line) lines.push(line);
  if (kept.size > 20000) kept.clear();
  kept.set(id, lines);
  return lines;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** “To-Be v2.0 · Approved” */
export const modelState = (p: OrganizationProcess) =>
  p.version ? `${p.state} ${p.version} · ${p.status}` : 'Not modelled yet';

/** “2 sub-functions · 8 processes” */
export function contents(node: OrgNode): string {
  if (node.level === 'process') return '';
  const child = node.children[0]?.level;
  const parts =
    child && child !== 'process' ? [count(node.children.filter((c) => !c.open).length, ...lower(child))] : [];
  return [...parts, count(node.processes.length, ...lower('process'))].join(' · ');
}
const lower = (level: OrgNode['level']) => LEVEL_NAME[level].map((t) => t.toLowerCase()) as [string, string];

export const cardId = (key: string) => `oc-${key.replace(/[^A-Za-z0-9]+/g, '-')}`;
