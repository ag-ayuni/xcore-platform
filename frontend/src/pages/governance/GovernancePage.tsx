import { useMemo, useState } from 'react';
import {
  ArrowRight,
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
import { Link } from 'react-router-dom';

import { api } from '@/api/client';
import { useAction, useApi, useApprovals, useSettings } from '@/api/hooks';
import type { ApprovalContext, ApprovalLevel, ApprovalRequest, ApprovalStats, ApprovalStep } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Ring } from '@/components/charts';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHeader, Select, Spinner, Stat, Tabs } from '@/components/ui';
import { usePaged } from '@/components/Pager';

const LEVEL_NAME: Record<ApprovalLevel | 'any', string> = {
  sub_function: 'Sub-function approver',
  function: 'Function approver',
  all: 'Global approver',
  any: 'Any approver',
};
type TabId = 'forme' | 'queue' | 'mine' | 'decided' | 'policy';

const ageDays = (at: string) => (Date.now() - new Date(at).getTime()) / 86_400_000;
function ageLabel(at: string) {
  const d = ageDays(at);
  return d < 1 ? `${Math.max(1, Math.round(d * 24))} h` : `${Math.round(d)} d`;
}

export default function GovernancePage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<TabId>('forme');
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
        subtitle="Every As-Is or To-Be model version passes the approval chain set in System settings — e.g. the sub-function approver, then the function approver — before it becomes the approved version. The submitter can never approve their own request."
      />

      <div className="gov-stats">
        <Stat label="Waiting for me" value={s?.for_me ?? 0} tone={s?.for_me ? 'warn' : undefined} />
        <Stat label="Pending (in my scope)" value={s?.by_status.pending ?? 0} />
        <Stat
          label={`Overdue (> ${overdueDays} days)`}
          value={s?.overdue ?? 0}
          tone={s?.overdue ? 'warn' : undefined}
        />
        <Stat
          label="Average wait"
          value={`${s?.avg_pending_days ?? 0} d`}
          hint={`oldest ${s?.oldest_pending_days ?? 0} d`}
        />
        <Stat label="Approved" value={s?.by_status.approved ?? 0} tone="gold" />
        <Stat label="Rejected" value={s?.by_status.rejected ?? 0} />
      </div>

      <ChainPreview />

      <Tabs
        tabs={[
          { id: 'forme', label: 'Waiting for me', count: s?.for_me ?? 0, icon: <Inbox size={15} /> },
          { id: 'queue', label: 'All pending', count: s?.by_status.pending ?? 0, icon: <ListChecks size={15} /> },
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
              You can follow requests in your scope; deciding needs an Approver grant on the process's sub-function,
              function or the whole library.
            </div>
          )}
          <ErrorBox error={all.error} />
          {all.isLoading ? (
            <Spinner />
          ) : !rows.length ? (
            <Empty>{tab === 'forme' ? 'Nothing is waiting for your decision.' : 'Nothing here.'}</Empty>
          ) : (
            <div className="gov-layout">
              <div className="req-col">
                <ul className="req-list">
                  {pageRows.map((r) => {
                    const overdue = r.status === 'pending' && ageDays(r.submitted_at) > overdueDays;
                    const step = r.steps.find((x) => x.order === r.current_step);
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
                              {step && ` · step ${step.order}/${r.steps.length}: ${LEVEL_NAME[step.level]}`}
                            </span>
                          </span>
                          {r.status === 'pending' ? (
                            <span className={`age ${overdue ? 'age--late' : ''}`}>
                              <Clock size={11} /> {ageLabel(r.submitted_at)}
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
  const ctx = useApi<ApprovalContext>(['approvals', 'context', req.id], `/governance/approvals/${req.id}/context/`);
  const [comment, setComment] = useState('');
  const inv = [['approvals'], ['versions'], ['version'], ['activities'], ['node'], ['overview'], ['index'], ['tree']];
  const decide = useAction(
    (approve: boolean) => api.post(`/governance/approvals/${req.id}/${approve ? 'approve' : 'reject'}/`, { comment }),
    inv,
  );
  const withdraw = useAction(() => api.post(`/governance/approvals/${req.id}/withdraw/`, {}), inv);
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
            <span className={`class-tag class-tag--${req.change_class}`}>{req.change_class} change</span> · submitted{' '}
            {fmtDateTime(req.submitted_at)}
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
              <strong>{LEVEL_NAME[st.level]}</strong>
              <span>{st.scope_label}</span>
              <em>
                {st.status === 'pending'
                  ? 'Waiting for decision'
                  : st.status === 'waiting'
                    ? 'Next'
                    : st.status === 'skipped'
                      ? 'Skipped — no approver at this level'
                      : `${st.status} by ${st.decided_label} · ${fmtDateTime(st.decided_at)}`}
              </em>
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
      {ctx.isLoading && <Spinner label="Loading decision context…" />}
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
          <ErrorBox error={decide.error ?? withdraw.error} />
          {req.can_decide ? (
            <>
              <label className="field">
                <span>Decision note (required to reject{needComment ? ' and to approve' : ''})</span>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={1000}
                  placeholder="What did you check? What must change?"
                />
              </label>
              <div className="decision__actions">
                <button
                  className="btn btn--bad"
                  disabled={decide.isPending || !comment.trim()}
                  onClick={() => decide.mutate(false)}
                >
                  <X size={15} /> Reject
                </button>
                <button
                  className="btn btn--ok"
                  disabled={decide.isPending || (needComment && !comment.trim())}
                  onClick={() => decide.mutate(true)}
                >
                  <Check size={15} /> Approve
                </button>
              </div>
            </>
          ) : (
            <div className="alert alert--info small">{req.decide_hint || 'You cannot decide this step.'}</div>
          )}
          {req.is_mine && (
            <button className="btn btn--ghost btn--sm" onClick={() => withdraw.mutate(undefined)}>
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

function ChainPreview() {
  const cfg = useSettings().data?.settings.approvals;
  if (!cfg) return null;
  return (
    <section className="lifecycle card">
      <div className="lifecycle__step">
        <span className="lifecycle__dot">1</span>
        <div>
          <strong>Modeler submits</strong>
          <div className="small muted">As-Is or To-Be draft with complete main data</div>
        </div>
        <ArrowRight size={16} className="lifecycle__arrow" />
      </div>
      {cfg.chain.map((lvl, i) => (
        <div key={lvl} className="lifecycle__step">
          <span className="lifecycle__dot">{i + 2}</span>
          <div>
            <strong>{LEVEL_NAME[lvl]}</strong>
            <div className="small muted">
              Approver grant on the process&apos;s {lvl === 'all' ? 'whole library' : lvl.replace('_', '-')}
            </div>
          </div>
          <ArrowRight size={16} className="lifecycle__arrow" />
        </div>
      ))}
      <div className="lifecycle__step">
        <span className="lifecycle__dot">
          <Check size={13} />
        </span>
        <div>
          <strong>Approved version</strong>
          <div className="small muted">Previous version of the same kind retired</div>
        </div>
      </div>
    </section>
  );
}

function Policy() {
  const cfg = useSettings().data?.settings.approvals;
  return (
    <section className="grid grid--2">
      <div className="card">
        <h3>The approval chain</h3>
        <p className="small muted">
          Set by an administrator in System settings → Approvals. Each step is decided by a user holding the{' '}
          <strong>Approver</strong> role exactly on that level of the process&apos;s branch.
        </p>
        <ol className="policy-chain">
          {(cfg?.chain ?? []).map((lvl) => (
            <li key={lvl}>
              <strong>{LEVEL_NAME[lvl]}</strong>
            </li>
          ))}
        </ol>
        <ul className="rules">
          <li>
            <ShieldCheck size={15} />{' '}
            {cfg?.skip_levels_without_approver
              ? 'A level with no approver is skipped automatically; if every level is skipped, any approver in scope decides.'
              : 'A level with no approver blocks submission until an administrator grants one.'}
          </li>
          <li>
            <ShieldCheck size={15} />{' '}
            {cfg?.global_approvers_can_act_on_any_step
              ? 'Approvers on the whole library can decide any step.'
              : 'Approvers on the whole library decide only steps set to the global level.'}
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
