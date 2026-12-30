import type { Kpi, KpiCell } from '@/api/types';

import type { Series } from './LineChart';
import { amount } from './periods';

/** The two lines of one KPI: its actual, and its target as a grey dashed line. */
export function actualAndTarget(kpi: Kpi, cells: (KpiCell | null)[], slot = 1): Series[] {
  const target = cells.map((c) => c?.target ?? null);
  return [
    ...(target.some((v) => v !== null)
      ? [
          {
            id: 'Target',
            name: 'Target',
            slot: 0,
            dashed: true,
            values: target,
            text: (i: number) => amount(target[i], kpi.unit),
          },
        ]
      : []),
    {
      id: 'Actual',
      name: 'Actual',
      slot,
      values: cells.map((c) => c?.actual ?? null),
      text: (i: number) => amount(cells[i]?.actual, kpi.unit),
    },
  ];
}
