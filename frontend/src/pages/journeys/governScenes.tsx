/** Submitting and deciding: the dialog of the modeler and the Approvals page of the approvers. */
import type { ReactNode } from 'react';
import { Check, Clock, ExternalLink, Gavel, Inbox, ListChecks, Send, Workflow, X } from 'lucide-react';

import type { ApprovalStep, PlannedStep } from '@/api/types';
import { Ring } from '@/components/charts';
import { StepFlow } from '@/components/StepFlow';
import { Badge, PageHeader, Stat, Tabs } from '@/components/ui';
import { ApprovalChain } from '@/pages/governance/ApprovalChain';
import { ClassCards } from '@/pages/library/ClassCards';

import { written } from './clock';
import { P, QUALITY } from './example/example';
import { Ask, Dialog, Fill, glide, Screen, still, Toast, WHO, type Who } from './kit';

export const COMMENT = 'First model of the process. Please review.';
/** Today at this time: the journeys play in one day. */
export const today = (time: string) => {
  const d = new Date();
  d.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  return d.toISOString();
};

const planned = (order: number, level: 'sub_function' | 'function', scope: string, who: Who): PlannedStep => ({
  order,
  level,
  name: '',
  scope_label: scope,
  rule: 'one',
  due_days: null,
  skipped: false,
  people: [WHO[who].name],
  problem: '',
  hint: '',
});
/** The standard approval, for a process of Accounting Management. */
export const PLAN = [
  planned(1, 'sub_function', 'Sub-function ACM · Accounting Management', 'sub'),
  planned(2, 'function', 'Function FIN · Finance', 'fn'),
];

/** The dialog; `u` seconds after it opened. */
export function SubmitBox({ u, comment = COMMENT }: { u: number; comment?: string }) {
  return (
    <Dialog
      title="Submit To-Be v1.0 for approval"
      wide
      foot={
        <>
          <span className="btn btn--ghost">Cancel</span>
          <span className="btn btn--primary" data-c="send">
            <Send size={14} /> Submit
          </span>
        </>
      }
    >
      <p className="small muted">Choose the change class, then the workflow the model goes through.</p>
      <ClassCards value="major" />
      <div className="wf-choice">
        <div>
          <strong>Standard approval</strong>
          <span className="small muted"> The sub-function, then the function.</span>
        </div>
        <StepFlow steps={PLAN} />
      </div>
      <Fill label="Comment for the approvers" value={comment} t={u} from={3.3} rows={2} />
    </Dialog>
  );
}

export type StepState = Pick<ApprovalStep, 'status'> & { note?: string; time?: string };
const steps = (list: [StepState, StepState]): ApprovalStep[] =>
  list.map((s, i) => ({
    id: i,
    order: i + 1,
    level: PLAN[i].level,
    level_label: '',
    name: '',
    scope_label: PLAN[i].scope_label,
    rule: 'one',
    due_days: null,
    started_at: null,
    votes: [],
    status: s.status,
    decided_label: PLAN[i].people[0],
    decided_at: s.time ? today(s.time) : null,
    comment: s.note ?? '',
  }));

type ListTab = 'forme' | 'queue' | 'mine' | 'decided';

/** The Approvals page with the one request of the journey. */
export function Approvals({
  who,
  tab,
  state,
  done,
  up = 0,
  waiting,
  comment = COMMENT,
  sla = true,
  children,
  over,
}: {
  who: Who;
  tab: ListTab;
  state: [StepState, StepState];
  /** the request is closed */
  done?: 'approved' | 'rejected';
  up?: number;
  /** nothing is in the list any more */
  waiting: number;
  comment?: string;
  /** without the SLA one check of the quality list is open */
  sla?: boolean;
  /** what stands at the end of the request: the decision */
  children?: ReactNode;
  over?: ReactNode;
}) {
  const now = state.findIndex((s) => s.status === 'pending');
  const checks: [string, boolean][] = [
    ['Process profile: every required field is filled', true],
    ['Process owner and SME are named, and are different people', true],
    ['At least one SLA', sla],
    ['5 to 15 activities', true],
    ['Decisions are questions with criteria and exits', true],
    ['One performer and one system per task', true],
  ];
  return (
    <Screen at="/approvals" who={who} pending={who === 'sub' || who === 'fn' ? waiting : 0} up={up} over={over}>
      <PageHeader
        eyebrow="Governance"
        title="Approvals"
        subtitle="Every As-Is or To-Be model version passes the approval workflow chosen when it was submitted before it becomes the approved version. The submitter can never approve their own request."
      />
      <div className="stats">
        <Stat
          label="Waiting for me"
          value={tab === 'forme' ? waiting : 0}
          tone={tab === 'forme' && waiting ? 'warn' : undefined}
        />
        <Stat label="Pending (in my scope)" value={done ? 0 : 1} />
        <Stat label="Overdue (> 5 days)" value={0} />
        <Stat label="Approved" value={done === 'approved' ? 1 : 0} tone="gold" />
        <Stat label="Rejected" value={done === 'rejected' ? 1 : 0} />
      </div>
      <Tabs
        tabs={[
          { id: 'forme', label: 'Waiting for me', count: tab === 'forme' ? waiting : 0, icon: <Inbox size={15} /> },
          { id: 'queue', label: 'All pending', count: done ? 0 : 1, icon: <ListChecks size={15} /> },
          { id: 'mine', label: 'My submissions', icon: <Clock size={15} /> },
          { id: 'decided', label: 'Decided', icon: <Gavel size={15} /> },
        ]}
        value={tab}
        onChange={still}
      />
      <div className="gov-layout">
        <div className="req-col">
          <ul className="req-list">
            <li>
              <div className="req-card is-active" data-c="request">
                <span className="req-card__icon req-card__icon--l2">
                  <Workflow size={16} />
                </span>
                <span className="req-card__body">
                  <span className="req-card__title">
                    Approve To-Be v1.0 of {P.code} {P.name}
                  </span>
                  <span className="req-card__meta">
                    <code>{P.code}</code> · <span className="class-tag class-tag--major">major</span> ·{' '}
                    {WHO.modeler.name}
                    {now >= 0 && ` · step ${now + 1}/2: ${['Sub-function', 'Function'][now]} approver`}
                  </span>
                </span>
                {done && <Badge>{done}</Badge>}
              </div>
            </li>
          </ul>
        </div>
        <article className="req-detail card">
          <div className="req-detail__head">
            <span className="req-card__icon req-card__icon--l0">
              <Workflow size={18} />
            </span>
            <div>
              <div className="small muted">
                Process model · <code>{P.code} To-Be v1.0</code> ·{' '}
                <span className="class-tag class-tag--major">major change</span> · Standard approval
              </div>
              <h2>Approve To-Be v1.0 of {P.code}</h2>
            </div>
            <Badge>{done ?? 'pending'}</Badge>
          </div>
          <ApprovalChain by={WHO.modeler.name} steps={steps(state)} waitingFor={now < 0 ? [] : [PLAN[now].people[0]]} />
          <blockquote className="quote">
            “{comment}” — {WHO.modeler.name}
          </blockquote>
          <div className="ctx">
            <div className="ctx__row">
              <div>
                <h4>Change against the live model</h4>
                <div className="small muted">First version — nothing to compare yet</div>
              </div>
              <span className="btn btn--ghost btn--sm">
                <ExternalLink size={13} /> Open model
              </span>
            </div>
            <div className="ctx__quality">
              <Ring value={sla ? QUALITY.score : Math.round((100 * (QUALITY.passed - 1)) / QUALITY.total)} size={64} />
              <div>
                <h4>Process quality checks</h4>
                <div className="ctx__qlist">
                  {checks.map(([label, ok]) => (
                    <span key={label} className={ok ? 'q-ok' : 'q-bad'}>
                      {ok ? <Check size={12} /> : <X size={12} />} {label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
          {children}
        </article>
      </div>
    </Screen>
  );
}

/** Seconds of a decision, counted from the moment the page opens. The pointer of the steps uses them too. */
export const DECIDE = { press: 5.2, yes: 6.9, done: 7.9 };

/** One approver opens the request, writes a note and decides. */
export function Decide({
  u,
  who,
  approve,
  note,
  comment,
  sla,
  times = ['10:05', '11:20'],
}: {
  u: number;
  who: 'sub' | 'fn';
  approve: boolean;
  note: string;
  comment?: string;
  sla?: boolean;
  /** when the two approvers decide */
  times?: [string, string];
}) {
  const first = who === 'sub';
  const decided = u >= DECIDE.done;
  const verdict: StepState = { status: approve ? 'approved' : 'rejected', note, time: times[first ? 0 : 1] };
  const earlier: StepState = { status: 'approved', note: 'Checked against the way we work.', time: times[0] };
  const open: StepState = { status: 'pending' };
  const next: StepState = { status: decided ? (approve ? 'pending' : 'cancelled') : 'waiting' };
  const state: [StepState, StepState] = first ? [decided ? verdict : open, next] : [earlier, decided ? verdict : open];
  const closed = decided && (!first || !approve);
  const name = `${P.code} · To-Be v1.0`;
  return (
    <Approvals
      who={who}
      tab={decided ? 'decided' : 'forme'}
      state={state}
      done={closed ? (approve ? 'approved' : 'rejected') : undefined}
      waiting={decided ? 0 : 1}
      up={glide(u, 0.9, 262) + glide(u, 2, 340) - glide(u, DECIDE.done, 340, 0.6)}
      comment={comment}
      sla={sla}
      over={
        <>
          {u >= DECIDE.press + 0.9 && !decided && (
            <Ask
              q={
                approve
                  ? {
                      tone: 'good',
                      title: first ? 'Approve this step?' : 'Approve this model?',
                      text: first
                        ? `Your approval of ${name} is recorded, and the request goes to the next step: Function approver (Function FIN · Finance).`
                        : `${name} becomes the approved To-Be model and goes live for everyone. An earlier approved version is retired and kept in the history.`,
                      quote: note,
                      confirm: 'Approve',
                    }
                  : {
                      tone: 'danger',
                      title: 'Reject this request?',
                      text: `${name} goes back to ${WHO.modeler.name} as a draft, with your reason. The remaining approval steps are cancelled.`,
                      quote: note,
                      confirm: 'Reject',
                    }
              }
            />
          )}
          <Toast
            t={u}
            from={DECIDE.done + 0.1}
            title={!approve ? 'Request rejected' : first ? 'Your approval is recorded' : 'Model approved'}
            text={
              !approve
                ? `${name} is a draft again. ${WHO.modeler.name} can read your reason, correct the model and submit it again.`
                : first
                  ? `${name} now waits for the next step: Function approver (Function FIN · Finance).`
                  : `${name} is now the approved To-Be model and is live for everyone.`
            }
          />
        </>
      }
    >
      {decided ? (
        <div className="decision decision--done">
          {closed ? (
            <>
              <Badge>{approve ? 'approved' : 'rejected'}</Badge> by {WHO[who].name}
            </>
          ) : (
            <span className="small muted">The next approver decides now.</span>
          )}
        </div>
      ) : (
        <div className="decision">
          <label className="field">
            <span>Decision note (required to reject)</span>
            <textarea
              className={u > 2.7 && u < 4.8 ? 'jy-busy' : ''}
              rows={2}
              value={written(note, u, 2.9, 40)}
              placeholder="What did you check? What must change?"
              readOnly
            />
          </label>
          <div className="decision__actions">
            <span className="btn btn--bad" data-c="reject">
              <X size={15} /> Reject
            </span>
            <span className="btn btn--ok" data-c="approve">
              <Check size={15} /> Approve
            </span>
          </div>
        </div>
      )}
    </Approvals>
  );
}

/** Draft → In review → Approved */
export function Life({ now }: { now: 0 | 1 | 2 }) {
  return (
    <div className="jy-life">
      {['Draft', 'In review', 'Approved'].map((x, i) => (
        <span key={x} className={i === now ? 'is-now' : i < now ? 'is-done' : ''}>
          <i>{i < now || (i === 2 && now === 2) ? <Check size={13} /> : i + 1}</i> {x}
        </span>
      ))}
    </div>
  );
}
