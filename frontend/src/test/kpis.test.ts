import { describe, expect, it } from 'vitest';

import type { KpiCell } from '@/api/types';
import {
  amount,
  boardRange,
  currentPeriod,
  latest,
  movePeriod,
  periodLabel,
  periodsOf,
  readNumber,
  ticks,
} from '@/pages/kpis/periods';

const cell = (actual: number | null, target: number | null = 10): KpiCell => ({
  period: '',
  actual,
  target,
  attainment: actual === null || !target ? null : (100 * actual) / target,
  status: '',
  have: 1,
  of: 1,
  sample: false,
});

describe('periods', () => {
  it('moves over the end of a year', () => {
    expect(movePeriod('quarter', '2026-Q1', -1)).toBe('2025-Q4');
    expect(movePeriod('month', '2025-M12', 1)).toBe('2026-M01');
    expect(movePeriod('half', '2026-H2', -3)).toBe('2025-H1');
    expect(movePeriod('year', '2026', -4)).toBe('2022');
  });
  it('knows the current period and its name', () => {
    const day = new Date(2026, 11, 28);
    expect((['month', 'quarter', 'half', 'year'] as const).map((b) => periodLabel(currentPeriod(b, day)))).toEqual([
      'Dec 2026',
      'Q4 2026',
      'H2 2026',
      '2026',
    ]);
  });
  it('lists the periods of the scorecard', () => {
    expect(periodsOf('quarter', 2026, 2026)).toEqual(['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']);
    expect(boardRange('half', 2026)).toEqual({ from: '2025-H1', to: '2026-H2' });
    expect(boardRange('year', 2026)).toEqual({ from: '2022', to: '2026' });
  });
});

describe('numbers', () => {
  it('reads what people type', () => {
    expect([' 1,250.5 ', '-3', '.5', ''].map(readNumber)).toEqual([1250.5, -3, 0.5, null]);
    expect(['98%', '5 days', '1.2.3', '-'].map(readNumber)).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('writes the unit after the number', () => {
    expect([amount(98, '%'), amount(5, 'days'), amount(7, ''), amount(null, '%')]).toEqual(['98%', '5 days', '7', '–']);
  });
  it('makes round steps that hold every value', () => {
    for (const values of [[86, 103], [0.012, 0.047], [5], [-20, 15], [0], [1200000, 3400000]]) {
      const t = ticks(values);
      expect(t[0]).toBeLessThanOrEqual(Math.min(...values));
      expect(t.at(-1)).toBeGreaterThanOrEqual(Math.max(...values));
      expect(t.length).toBeLessThan(9);
    }
  });
});

it('finds the latest figure', () => {
  expect(latest([cell(null), cell(8), null, cell(10), cell(null)])?.actual).toBe(10);
  expect(latest([cell(null), null])).toBeNull();
});
