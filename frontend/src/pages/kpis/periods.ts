/** Periods and numbers of the KPI library. Pure functions: no React. */
import type { Kpi, KpiCell, KpiStatus, PeriodLength } from '@/api/types';

export const LENGTHS: { id: PeriodLength; label: string; one: string }[] = [
  { id: 'month', label: 'Monthly', one: 'month' },
  { id: 'quarter', label: 'Quarterly', one: 'quarter' },
  { id: 'half', label: 'Semi-annual', one: 'half-year' },
  { id: 'year', label: 'Annual', one: 'year' },
];
export const lengthOf = (id: PeriodLength) => LENGTHS.find((l) => l.id === id)!;

const PER_YEAR: Record<PeriodLength, number> = { month: 12, quarter: 4, half: 2, year: 1 };
const LETTER: Record<PeriodLength, string> = { month: 'M', quarter: 'Q', half: 'H', year: '' };
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-M03`, `2026-Q1`, `2026-H1` or `2026` */
export function periodKey(by: PeriodLength, year: number, n: number): string {
  if (by === 'year') return String(year);
  return `${year}-${LETTER[by]}${by === 'month' ? String(n).padStart(2, '0') : n}`;
}

const at = (by: PeriodLength, index: number) =>
  periodKey(by, Math.floor(index / PER_YEAR[by]), (index % PER_YEAR[by]) + 1);
const indexOf = (by: PeriodLength, key: string) => {
  const [year, rest] = key.split('-');
  return Number(year) * PER_YEAR[by] + (rest ? Number(rest.slice(1)) - 1 : 0);
};

export const movePeriod = (by: PeriodLength, key: string, steps: number) => at(by, indexOf(by, key) + steps);

/** The current period, by the calendar of the person. */
export const currentPeriod = (by: PeriodLength, day = new Date()) =>
  periodKey(by, day.getFullYear(), Math.floor(day.getMonth() / (12 / PER_YEAR[by])) + 1);

export function periodLabel(key: string): string {
  const [year, rest] = key.split('-');
  if (!rest) return year;
  return rest[0] === 'M' ? `${MONTHS[Number(rest.slice(1)) - 1]} ${year}` : `${rest} ${year}`;
}

/** All periods from one year to another. */
export function periodsOf(by: PeriodLength, first: number, last: number): string[] {
  const out: string[] = [];
  for (let i = first * PER_YEAR[by]; i < (last + 1) * PER_YEAR[by]; i += 1) out.push(at(by, i));
  return out;
}

/** What the scorecard shows for a year: that year, two years of half-years, five years of years. */
export function boardRange(by: PeriodLength, year: number): { from: string; to: string } {
  const first = by === 'year' ? year - 4 : by === 'half' ? year - 1 : year;
  return { from: periodKey(by, first, 1), to: periodKey(by, year, PER_YEAR[by]) };
}

/** The last period that has a figure. */
export const latest = (cells: (KpiCell | null)[]): KpiCell | null =>
  [...cells].reverse().find((c) => c && c.actual !== null) ?? null;

export const STATUS: Record<Exclude<KpiStatus, ''>, string> = {
  good: 'On target',
  near: 'Near target',
  off: 'Off target',
};

export function num(v: number | null | undefined, most = 2): string {
  if (v === null || v === undefined) return '–';
  const digits = Math.abs(v) >= 1000 ? Math.min(most, 1) : most;
  return v.toLocaleString(undefined, { maximumFractionDigits: digits });
}
/** “98%”, “5 working days” */
export const amount = (v: number | null | undefined, unit: string) =>
  v === null || v === undefined ? '–' : `${num(v)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;

/** What a person types as a number: “1,250.5”; null when empty, undefined when it is no number. */
export function readNumber(text: string): number | null | undefined {
  const t = text.replace(/[,\s]/g, '');
  if (!t) return null;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) && Math.abs(Number(t)) < 1e15 ? Number(t) : undefined;
}

/** Round steps for an axis that holds all the values. */
export function ticks(values: number[], count = 4): number[] {
  if (!values.length) return [0, 1];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.1 || 1;
    lo -= pad;
    hi += pad;
  }
  const rough = (hi - lo) / count;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= rough)!;
  const out: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i += 1)
    out.push(Number((i * step).toPrecision(12)));
  return out;
}

export const place = (k: Kpi): string => k.process?.name ?? k.sub_function?.name ?? k.function?.name ?? 'Whole company';
export const LEVELS: { id: Kpi['level']; label: string }[] = [
  { id: 'enterprise', label: 'Enterprise' },
  { id: 'function', label: 'Function' },
  { id: 'sub_function', label: 'Sub-function' },
  { id: 'process', label: 'Process' },
];
export const levelName = (id: Kpi['level']) => LEVELS.find((l) => l.id === id)!.label;

export const ROLLUPS: { id: Kpi['rollup']; label: string; hint: string }[] = [
  { id: 'average', label: 'Average', hint: 'days, percentages, scores' },
  { id: 'total', label: 'Total', hint: 'amounts and counts, e.g. revenue' },
  { id: 'last', label: 'Latest figure', hint: 'balances, e.g. backlog or headcount' },
];

/** Every year that can be chosen: with figures, and this one. */
export const yearList = (years: number[]) => {
  const now = new Date().getFullYear();
  const first = Math.min(years[0] ?? now, now);
  const last = Math.max(years[1] ?? now, now);
  return Array.from({ length: last - first + 1 }, (_, i) => last - i);
};

/** Open first where the newest figures are. */
export const newestYear = (years: number[]) => Math.min(years[1] ?? new Date().getFullYear(), new Date().getFullYear());
