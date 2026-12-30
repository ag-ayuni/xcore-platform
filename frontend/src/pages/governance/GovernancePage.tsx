import { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gavel,
  Inbox,
  ListChecks,
  Minus,
  Plus,
  ShieldCheck,
  SkipForward,
  Undo2,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

import { api } from '@/api/client';
import { confirmAction, notify } from '@/lib/feedback';
import { useAction, useApi, useApprovals, useSettings } from '@/api/hooks';
import type { ApprovalContext, ApprovalRequest, ApprovalStats, ApprovalStep } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Ring } from '@/components/charts';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHeader, Select, Stat, Tabs } from '@/components/ui';
import { usePaged } from '@/components/Pager';
import { CLASS_NAME, LEVEL_HINT, stepTitle, useWorkflows } from '@/lib/workflows';

type TabId = 'forme' | 'queue' | 'mine' | 'decided' | 'policy';

const ageDays = (at: string) => (Date.now() - new Date(at).getTime()) / 86_400_000;
function ageLabel(at: string) {
  const d = ageDays(at);
  return d < 1 ? `${Math.max(1, Math.round(d * 24))} h` : `${Math.round(d)} d`;
}

export default function GovernancePage() {
  const { user } = useAuth();
  // /approvals?tab=mine — where the notification after submitting leads
  const [params] = useSearchParams();
  const [tab, setTab] = useState<TabId>(params.get('tab') === 'mine' ? 'mine' : 'forme');
  const [process, setProcess] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const all = useApprovals();
  const stats = useApi<ApprovalStats>(['approvals', 'stats'], '/governance/approvals/stats/');
  const overdueDays = stats.data?.overdue_after_days ?? 5;

  const rows = useMemo(() => {
    const list = all.data ?? [];
    return list
      .filter((r) =>
        tab === 'forme'
          ? r.status === 'pending' && r.can_decide
          : tab === 'queue'
            ? r.status === 'pending'
            : tab === 'mine'
              ? r.is_mine
              : r.status !== 'pending',
      )
      .filter((r) => !process || r.process_code === process);
  }, [all.data, tab, process]);
  const processes = [...new Set((all.data ?? []).map((r) => r.process_code).filter(Boolean))].sort();
  const current = rows.find((r) => r.id === selected) ?? rows[0];
  const s = stats.data;
  const { pageRows, pager } = usePaged(rows, 10, `${tab}|${process}`);

  return (
    <>
      <PageHeader
        help="approvals"
        eyebrow="Governance"
        title="Approvals"
        subtitle="Every As-Is or To-Be model version passes the approval workflow chosen when it was submitted before it becomes the approved version. The submitter can never approve their own request."
      />

      <div className="gov-stats">
        <Stat loading={!s} label="Waiting for me" value={s?.for_me ?? 0} tone={s?.for_me ? 'warn' : undefined} />
        <Stat loading={!s} label="Pending (in my scope)" value={s?.by_status.pending ?? 0} />
        <Stat
          loading={!s}
          label={`Overdue (> ${overdueDays} days)`}
          value={s?.overdue ?? 0}
          tone={s?.overdue ? 'warn' : undefined}
        />
        <Stat
          loading={!s}
          label="Average wait"
          value={`${s?.avg_pending_days ?? 0} d`}
          hint={`oldest ${s?.oldest_pending_days ?? 0} d`}
        />
        <Stat loading={!s} label="Approved" value={s?.by_status.approved ?? 0} tone="gold" />
        <Stat loading={!s} label="Rejected" value={s?.by_status.rejected ?? 0} />
      </div>

      <Tabs
        tabs={[
          { id: 'forme', label: 'Waiting for me', count: s?.for_me, icon: <Inbox size={15} /> },
          { id: 'queue', label: 'All pending', count: s?.by_status.pending, icon: <ListChecks size={15} /> },
          { id: 'mine', label: 'My submissions', icon: <Clock size={15} /> },
          { id: 'decided', label: 'Decided', icon: <Gavel size={15} /> },
          { id: 'policy', label: 'How approval works', icon: <ShieldCheck size={15} /> },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setSelected(null);
        }}
      />

      {tab === 'policy' ? (
        <Policy />
      ) : (
        <>
          <div className="toolbar">
            <Select
              label="Process"
              value={process}
              onChange={setProcess}
              options={processes.map((p) => ({ value: p, label: p }))}
            />
          </div>
          {!user?.can_approve && (tab === 'queue' || tab === 'forme') && (
            <div className="alert alert--info small">
              You can follow requests in your scope; deciding needs the Approver role there, or your name in a step of
              the workflow.
            </div>
          )}
          <ErrorBox error={all.error} onRetry={all.refetch} retrying={all.isFetching} />
          {all.isLoading ? (
            <Loading shape="split" label="Loading the requests…" />
          ) : !all.data ? null : !rows.length ? (
            <Empty>{tab === 'forme' ? 'Nothing is waiting for your decision.' : 'Nothing here.'}</Empty>
          ) : (
            <div className="gov-layout">
              <div className="req-col">
                <ul className="req-list">
                  {pageRows.map((r) => {
                    const step = r.steps.find((x) => x.order === r.current_step);
                    const since = step?.started_at ?? r.submitted_at;
                    const overdue = r.status === 'pending' && ageDays(since) > (step?.due_days ?? overdueDays);
                    return (
                      <li key={r.id}>
                        <button
                          className={`req-card ${current?.id === r.id ? 'is-active' : ''}`}
                          onClick={() => setSelected(r.id)}
                        >
                          <span className={`req-card__icon req-card__icon--${r.can_decide ? 'l2' : 'l0'}`}>
                            <Workflow size={16} />
                          </span>
                          <span className="req-card__body">
                            <span className="req-card__title">{r.title}</span>
                            <span className="req-card__meta">
                              <code>{r.process_code}</code> ·{' '}
                              <span className={`class-tag class-tag--${r.change_class}`}>{r.change_class}</span> ·{' '}
                              {r.submitted_label}
                              {step && ` · step ${step.order}/${r.steps.length}: ${stepTitle(step)}`}
                            </span>
                          </span>
                          {r.status === 'pending' ? (
                            <span
                              className={`age ${overdue ? 'age--late' : ''}`}
                              title="Waiting time of the current step"
                            >
                              <Clock size={11} /> {ageLabel(since)}
                            </span>
                          ) : (
                            <Badge>{r.status}</Badge>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {pager}
                {tab === 'decided' && rows.length >= 200 && (
                  <p className="small muted">
                    The latest 200 decisions. Earlier ones are on the Versions tab of each process and in the audit
                    trail.
                  </p>
                )}
              </div>
              {current && <RequestDetail key={current.id} req={current} />}
            </div>
          )}
        </>
      )}
    </>
  );
}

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

function RequestDetail({ req }: { req: ApprovalRequest }) {
  const { user } = useAuth();
  const ctx = useApi<ApprovalContext>(['approvals', 'context', req.id], `/governance/approvals/${req.id}/context/`);
  const [comment, setComment] = useState('');
  const inv = [['approvals'], ['versions'], ['version'], ['activities'], ['node'], ['overview'], ['index'], ['tree']];
  const name = `${req.process_code} · ${req.entity_label.replace(`${req.process_code} `, '')}`;
  const toBe = req.entity_label.includes('To-Be');
  const next = req.steps.find((st) => st.status === 'waiting');
  const decide = useAction(
    (approve: boolean) =>
      api.post<ApprovalRequest>(`/governance/approvals/${req.id}/${approve ? 'approve' : 'reject'}/`, { comment }),
    inv,
    {
      done: (r, approve) => {
        const link = { label: 'Open the process', to: `/library/${req.process_code}` };
        if (!approve)
          return {
            title: 'Request rejected',
            text: `${name} is a draft again. ${req.submitted_label} can read your reason, correct the model and submit it again.`,
            link,
          };
        const step = r.steps.find((st) => st.status === 'pending');
        if (step && step.order === req.current_step)
          return {
            title: 'Your approval is recorded',
            text: `${name} still needs the approval of ${r.waiting_for.join(', ')} in this step.`,
          };
        return step
          ? {
              title: 'Your approval is recorded',
              text: `${name} now waits for the next step: ${stepTitle(step)} (${step.scope_label}).`,
            }
          : {
              title: 'Model approved',
              text: `${name} is now the approved ${toBe ? 'To-Be model and is live for everyone' : 'As-Is model'}.`,
              link,
            };
      },
      failed: (approve) => (approve ? 'The model was not approved' : 'The request was not rejected'),
    },
  );
  const withdraw = useAction(() => api.post(`/governance/approvals/${req.id}/withdraw/`, {}), inv, {
    done: {
      title: 'Request withdrawn',
      text: `${name} is a draft again. You can edit it and submit it when it is ready.`,
      link: { label: 'Open the process', to: `/library/${req.process_code}` },
    },
    failed: 'The request was not withdrawn',
  });
  const now = req.steps.find((st) => st.order === req.current_step);
  const others = now?.rule === 'all' ? req.waiting_for.filter((n) => n !== user?.display_name) : [];
  const askApprove = async () => {
    const yes = await confirmAction({
      tone: 'good',
      title: next || others.length ? 'Approve this step?' : 'Approve this model?',
      text: others.length
        ? `Your approval of ${name} is recorded. The step is complete when ${others.join(', ')} approved too.`
        : next
          ? `Your approval of ${name} is recorded, and the request goes to the next step: ${stepTitle(next)} (${next.scope_label}).`
          : `${name} becomes the approved ${toBe ? 'To-Be model and goes live for everyone' : 'As-Is model'}. An earlier approved version is retired and kept in the history.`,
      quote: comment.trim() || undefined,
      confirm: 'Approve',
    });
    if (yes) decide.mutate(true);
  };
  const askReject = async () => {
    if (!comment.trim()) {
      noteRef.current?.focus();
      notify.warn({
        key: 'decision',
        title: 'Write a reason first',
        text: 'Tell the modeler what must change in the decision note, then reject.',
      });
      return;
    }
    const yes = await confirmAction({
      tone: 'danger',
      title: 'Reject this request?',
      text: `${name} goes back to ${req.submitted_label} as a draft, with your reason. The remaining approval steps are cancelled.`,
      quote: comment.trim(),
      confirm: 'Reject',
    });
    if (yes) decide.mutate(false);
  };
  const askWithdraw = async () => {
    const yes = await confirmAction({
      title: 'Withdraw this request?',
      text: `${name} leaves the approval queue and becomes a draft again. Approvals already given do not count for the next request.`,
      confirm: 'Withdraw',
      cancel: 'Keep it in review',
    });
    if (yes) withdraw.mutate(undefined);
  };
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const c = ctx.data;
  const needComment = useSettings().data?.settings.approvals.require_comment_on_approval ?? false;

  return (
    <article className="req-detail card">
      <div className="req-detail__head">
        <span className="req-card__icon req-card__icon--l0">
          <Workflow size={18} />
        </span>
        <div>
          <div className="small muted">
            Process model · <code>{req.entity_label}</code> ·{' '}
            <span className={`class-tag class-tag--${req.change_class}`}>{req.change_class} change</span>
            {req.workflow_name && ` · ${req.workflow_name}`} · submitted {fmtDateTime(req.submitted_at)}
          </div>
          <h2>{req.title}</h2>
        </div>
        <Badge>{req.status}</Badge>
      </div>

      <ol className="appr-chain">
        <li className="appr-chain__step is-done">
          <span className="appr-chain__dot">
            <Check size={12} />
          </span>
          <div>
            <strong>Submitted</strong>
            <span>{req.submitted_label}</span>
          </div>
        </li>
        {req.steps.map((st) => (
          <li key={st.id} className={`appr-chain__step is-${STEP_STATE[st.status]}`}>
            <span className="appr-chain__dot">
              <StepIcon st={st} />
            </span>
            <div>
              <strong>{stepTitle(st)}</strong>
              <span>{st.scope_label}</span>
              <em>
                {st.status === 'pending'
                  ? `Waiting for ${req.waiting_for.slice(0, 4).join(', ') || 'a decision'}${req.waiting_for.length > 4 ? ` and ${req.waiting_for.length - 4} more` : ''}${st.due_days ? ` · ${st.due_days} days allowed` : ''}`
                  : st.status === 'waiting'
                    ? 'Next'
                    : st.status === 'skipped'
                      ? 'Skipped: nobody can decide this step'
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

      {req.summary && <p>{req.summary}</p>}
      {req.submit_comment && (
        <blockquote className="quote">
          “{req.submit_comment}” — {req.submitted_label}
        </blockquote>
      )}
      {ctx.isLoading && <Loading rows={6} label="Loading what the decision is about…" />}
      <ErrorBox error={ctx.error} />

      {c?.entity_type === 'process_version' && (
        <div className="ctx">
          <div className="ctx__row">
            <div>
              <h4>Change against the live model</h4>
              <div className="small muted">
                {c.diff ? `${c.diff.base.label} → ${c.diff.target.label}` : 'First version — nothing to compare yet'}
                {c.live && ` · live today: ${c.live.label}`}
              </div>
            </div>
            <Link className="btn btn--ghost btn--sm" to={`/library/${req.process_code}`}>
              <ExternalLink size={13} /> Open model
            </Link>
          </div>
          {c.diff && (
            <>
              <div className="diff-chips">
                <span className="diff-chip diff-chip--added">
                  <Plus size={12} /> {c.diff.added.length} added
                </span>
                <span className="diff-chip diff-chip--changed">~ {c.diff.changed.length} changed</span>
                <span className="diff-chip diff-chip--removed">
                  <Minus size={12} /> {c.diff.removed.length} removed
                </span>
                <span className="diff-chip">{c.diff.unchanged} unchanged</span>
              </div>
              <div className="ctx__changes">
                {c.diff.added.map((t) => (
                  <div key={t.task_id} className="ctx__change ctx__change--added">
                    <Plus size={12} /> <code>{t.task_id}</code> {t.name} <span className="muted">· {t.lane}</span>
                  </div>
                ))}
                {c.diff.changed.map((t) => (
                  <div key={t.task_id} className="ctx__change ctx__change--changed">
                    ~ <code>{t.task_id}</code> {t.name}{' '}
                    <span className="muted">
                      · {t.fields.map((f) => `${f}: ${t.before[f] || '—'} → ${t.after[f] || '—'}`).join(' · ')}
                    </span>
                  </div>
                ))}
                {c.diff.removed.map((t) => (
                  <div key={t.task_id} className="ctx__change ctx__change--removed">
                    <Minus size={12} /> <code>{t.task_id}</code> {t.name}
                  </div>
                ))}
                {!c.diff.added.length && !c.diff.changed.length && !c.diff.removed.length && (
                  <div className="small muted">
                    Layout or flow changes only — no activity was added, renamed or removed.
                  </div>
                )}
              </div>
            </>
          )}
          {c.quality && (
            <div className="ctx__quality">
              <Ring value={Math.round((100 * c.quality.filter((q) => q.ok).length) / c.quality.length)} size={64} />
              <div>
                <h4>Process quality checks</h4>
                <div className="ctx__qlist">
                  {c.quality.map((q) => (
                    <span key={q.id} className={q.ok ? 'q-ok' : 'q-bad'} title={q.detail}>
                      {q.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />} {q.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {req.status === 'pending' ? (
        <div className="decision">
          {req.can_decide ? (
            <>
              <label className="field">
                <span>Decision note (required to reject{needComment ? ' and to approve' : ''})</span>
                <textarea
                  ref={noteRef}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={1000}
                  placeholder="What did you check? What must change?"
                />
              </label>
              <div className="decision__actions">
                <button
                  className="btn btn--bad"
                  disabled={decide.isPending}
                  aria-busy={decide.isPending && !decide.variables}
                  onClick={() => void askReject()}
                >
                  <X size={15} /> Reject
                </button>
                <button
                  className="btn btn--ok"
                  disabled={decide.isPending || (needComment && !comment.trim())}
                  aria-busy={decide.isPending && decide.variables}
                  onClick={() => void askApprove()}
                >
                  <Check size={15} /> Approve
                </button>
              </div>
            </>
          ) : (
            <div className="alert alert--info small">{req.decide_hint || 'You cannot decide this step.'}</div>
          )}
          {req.is_mine && (
            <button
              className="btn btn--ghost btn--sm"
              disabled={withdraw.isPending}
              aria-busy={withdraw.isPending}
              onClick={() => void askWithdraw()}
            >
              <Undo2 size={13} /> Withdraw request
            </button>
          )}
        </div>
      ) : (
        <div className="decision decision--done">
          <Badge>{req.status}</Badge> by {req.decided_label} · {fmtDateTime(req.decided_at)}
          {req.decision_comment && <blockquote className="quote">“{req.decision_comment}”</blockquote>}
        </div>
      )}
    </article>
  );
}

function Policy() {
  const { user } = useAuth();
  const cfg = useSettings().data?.settings.approvals;
  const flows = useWorkflows();
  return (
    <section className="grid grid--2">
      <div className="card">
        <h3>The approval workflows</h3>
        <p className="small muted">
          The modeler chooses one of the workflows that fit the change when submitting.{' '}
          {user?.is_admin ? (
            <Link to="/manage/settings?tab=approvals">Change the workflows in System settings</Link>
          ) : (
            'Administrators keep them in System settings → Approvals.'
          )}
        </p>
        <ErrorBox error={flows.error} />
        <ul className="wf-list">
          {(flows.data ?? [])
            .filter((w) => w.is_active)
            .map((w) => (
              <li key={w.id}>
                <div className="wf-list__top">
                  <strong>{w.name}</strong>
                  {w.is_default && <Badge tone="ok">Default</Badge>}
                </div>
                {w.description && <div className="small muted">{w.description}</div>}
                <ol className="wf-steps">
                  {w.steps.map((s, i) => (
                    <li key={i} title={LEVEL_HINT[s.level]}>
                      <b>{i + 1}</b> {stepTitle(s)}
                    </li>
                  ))}
                </ol>
                <div className="small">
                  {w.change_classes.length
                    ? w.change_classes.map((c) => CLASS_NAME[c]).join(', ')
                    : 'Every change class'}
                  {w.kinds.length > 0 && ` · ${w.kinds.join(', ')}`}
                  {w.nodes.length > 0 && ` · only in ${w.nodes.join(', ')}`}
                </div>
              </li>
            ))}
        </ul>
        <ul className="rules">
          <li>
            <ShieldCheck size={15} />{' '}
            {cfg?.skip_levels_without_approver
              ? 'A step that has no approver is skipped; if every step is skipped, any approver of the process decides.'
              : 'A step that has no approver blocks the submission until an administrator names one.'}
          </li>
          <li>
            <ShieldCheck size={15} />{' '}
            {cfg?.global_approvers_can_act_on_any_step
              ? 'Approvers on the whole library and administrators can stand in on any step.'
              : 'Approvers on the whole library decide only the steps meant for them.'}
          </li>
          <li>
            <ShieldCheck size={15} />{' '}
            {cfg?.distinct_approver_per_step
              ? 'A different person must decide each step.'
              : 'The same person may decide several steps.'}
          </li>
        </ul>
      </div>
      <div className="card">
        <h3>Rules enforced by the platform</h3>
        <ul className="rules">
          <li>
            <ShieldCheck size={15} /> The submitter can never approve their own request (checked on the server).
          </li>
          <li>
            <ShieldCheck size={15} /> One open draft per process and kind (As-Is / To-Be); only drafts can be edited.
          </li>
          <li>
            <ShieldCheck size={15} /> A rejection at any step needs a written reason and returns the version to Draft.
          </li>
          <li>
            <ShieldCheck size={15} /> Approved versions are never edited — a change always starts a new version.
          </li>
          <li>
            <ShieldCheck size={15} /> Requests waiting more than {cfg?.overdue_after_days ?? 5} days are flagged as
            overdue.
          </li>
          <li>
            <ShieldCheck size={15} /> Every submission and decision is written to the audit trail.
          </li>
        </ul>
      </div>
    </section>
  );
}
