import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react';

import type { KpiStatus } from '@/api/types';

import { STATUS } from './periods';

const ICON = { good: CircleCheck, near: TriangleAlert, off: CircleX };

/** The status as sign and colour, with its name for whoever cannot see either. */
export function StatusMark({ status, text = false }: { status: KpiStatus; text?: boolean }) {
  if (!status) return text ? <span className="muted">–</span> : null;
  const Icon = ICON[status];
  return (
    <span className={`kpi-mark is-${status}`} title={STATUS[status]}>
      <Icon size={14} aria-label={text ? undefined : STATUS[status]} />
      {text && STATUS[status]}
    </span>
  );
}
