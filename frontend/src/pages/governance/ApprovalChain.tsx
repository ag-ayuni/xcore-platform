/** The way of a request: submitted, then every step with who decides it and what was said. */
import { Check, SkipForward, X } from 'lucide-react';

import type { ApprovalStep } from '@/api/types';
import { fmtDateTime } from '@/components/ui';
import { stepTitle } from '@/lib/workflows';

function StepIcon({ st }: { st: ApprovalStep }) {
  if (st.status === 'approved') return <Check size={12} />;
  if (st.status === 'rejected' || st.status === 'cancelled') return <X size={12} />;
  if (st.status === 'skipped') return <SkipForward size={11} />;
  return null;
}

const STEP_STATE: Record<ApprovalStep['status'], string> = {
  approved: 'done',
  pending: 'current',
  waiting: 'todo',
  rejected: 'failed',
  cancelled: 'off',
  skipped: 'skipped',
};

export function ApprovalChain({ by, steps, waitingFor }: { by: string; steps: ApprovalStep[]; waitingFor: string[] }) {
  return (
    <ol className="appr-chain">
      <li className="appr-chain__step is-done">
        <span className="appr-chain__dot">
          <Check size={12} />
        </span>
        <div>
          <strong>Submitted</strong>
          <span>{by}</span>
        </div>
      </li>
      {steps.map((st) => (
        <li key={st.id} className={`appr-chain__step is-${STEP_STATE[st.status]}`}>
          <span className="appr-chain__dot">
            <StepIcon st={st} />
          </span>
          <div>
            <strong>{stepTitle(st)}</strong>
            <span>{st.scope_label}</span>
            <em>
              {st.status === 'pending'
                ? `Waiting for ${waitingFor.slice(0, 4).join(', ') || 'a decision'}${waitingFor.length > 4 ? ` and ${waitingFor.length - 4} more` : ''}${st.due_days ? ` · ${st.due_days} days allowed` : ''}`
                : st.status === 'waiting'
                  ? 'Next'
                  : st.status === 'skipped'
                    ? 'Skipped: nobody can decide this step'
                    : st.status === 'cancelled'
                      ? 'Not asked: the request was closed before'
                      : st.status === 'approved' && st.votes.length > 1
                        ? 'Approved by everybody named'
                        : `${st.status} by ${st.decided_label} · ${fmtDateTime(st.decided_at)}`}
            </em>
            {st.rule === 'all' &&
              st.votes.map((v) => (
                <em key={v.label + v.at}>
                  Approved by {v.label} · {fmtDateTime(v.at)}
                  {v.comment && st.status !== 'approved' && <q> {v.comment}</q>}
                </em>
              ))}
            {st.comment && <q>{st.comment}</q>}
          </div>
        </li>
      ))}
    </ol>
  );
}
