import { Check, SkipForward, TriangleAlert } from 'lucide-react';

import type { PlannedStep } from '@/api/types';
import { stepTitle } from '@/lib/workflows';

/** The steps of a workflow for one process, with the people who can decide each. */
export function StepFlow({ steps }: { steps: PlannedStep[] }) {
  return (
    <ol className="step-flow">
      {steps.map((s) => {
        const blocked = !!s.problem && !s.skipped;
        return (
          <li key={s.order} className={s.skipped ? 'is-skipped' : blocked ? 'is-blocked' : ''}>
            <span className="step-flow__n">
              {s.skipped ? <SkipForward size={12} /> : blocked ? <TriangleAlert size={12} /> : s.order}
            </span>
            <div>
              <strong>{stepTitle(s)}</strong>
              <span className="small muted">
                {s.level === 'people' && s.name ? '' : `${s.scope_label} `}
                {s.due_days ? `within ${s.due_days} ${s.due_days === 1 ? 'day' : 'days'}` : ''}
              </span>
              {s.hint && <span className="small muted">{s.hint}</span>}
              {s.problem ? (
                <span className="small step-flow__problem">{s.problem}</span>
              ) : (
                <span className="small">
                  {s.rule === 'all' && s.people.length > 1 ? 'All of: ' : ''}
                  {s.people.slice(0, 6).join(', ')}
                  {s.people.length > 6 && ` and ${s.people.length - 6} more`}
                </span>
              )}
            </div>
          </li>
        );
      })}
      <li className="is-end">
        <span className="step-flow__n">
          <Check size={12} />
        </span>
        <div>
          <strong>Approved</strong>
        </div>
      </li>
    </ol>
  );
}
