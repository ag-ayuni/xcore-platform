import { useState, type ReactNode } from 'react';
import { Pencil, Send, ShieldAlert } from 'lucide-react';

import { api } from '@/api/client';
import { confirmAction } from '@/lib/feedback';
import { useAuth } from '@/auth/AuthContext';
import { useAction, useApi, useNodeAccess, useNodeAction, useVersions } from '@/api/hooks';
import type { GrantRole, UserAccount, HistoryRow, ProcessNode, ProcessVersion } from '@/api/types';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, Empty, fmtDate, fmtDateTime, KV } from '@/components/ui';

import { ROLE_HINT, ROLE_LABEL } from '@/lib/access';
import { DetailingCard } from './Detailing';
import { shown } from '@/lib/codes';

import { NodeEditor } from './NodeEditor';
import { L3ProfilePanel, SubmitDialog } from './StandardTabs';
import { ToBeActivities } from './ToBeActivities';

// =============================================================== Main data
export function MainDataTab({
  node,
  canEdit,
  onStartDetailing,
  onOpenTab,
  onGenerate,
}: {
  node: ProcessNode;
  canEdit: boolean;
  onStartDetailing?: () => void;
  onOpenTab?: (tab: 'activities' | 'model') => void;
  onGenerate?: () => void;
}) {
  const [editing, setEditing] = useState<boolean | 'B'>(false);
  const isProcess = node.level === 3;
  if (isProcess) {
    return (
      <>
        <DetailingCard
          node={node}
          canEdit={canEdit}
          onStart={() => onStartDetailing?.()}
          onGenerate={node.to_be_outline.length ? onGenerate : undefined}
          onOpen={(t) => onOpenTab?.(t)}
        />
        {node.profile && node.profile.missing_required.length > 0 && (
          <div className="gate-banner" role="note">
            <ShieldAlert size={16} />
            <span>
              Complete the required fields of the profile before detailing the activities —{' '}
              {node.profile.missing_required.length} still empty.
            </span>
          </div>
        )}
        <ToBeActivities
          node={node}
          onEdit={canEdit ? () => setEditing('B') : undefined}
          onGenerate={canEdit ? onGenerate : undefined}
        />
        <L3ProfilePanel node={node} canEdit={canEdit} onEdit={() => setEditing(true)} />
        <section className="card">
          <div className="card__head">
            <h3>Library record</h3>
          </div>
          <KV
            rows={[
              ['Record status', <Badge key="s">{node.status}</Badge>],
              ['Last updated', fmtDateTime(node.updated_at)],
            ]}
          />
        </section>
        {editing && (
          <NodeEditor
            node={node}
            section={editing === 'B' ? 'B' : undefined}
            onClose={() => setEditing(false)}
            onSaved={() => setEditing(false)}
          />
        )}
      </>
    );
  }
  return (
    <section className="card">
      <div className="card__head">
        <h3>Main data</h3>
        {canEdit && (
          <button className="btn btn--sm" onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </button>
        )}
      </div>
      <p>{node.description || <span className="muted">No description.</span>}</p>
      <KV
        rows={[
          ['Code', <code key="c">{shown(node.code)}</code>],
          ['Level', `L${node.level}`],
          ...(node.level === 1 ? [['Function #', node.number ? String(node.number) : ''] as [string, ReactNode]] : []),
          ...(node.level === 2
            ? [
                ['Job family', node.job_family] as [string, ReactNode],
                ['Sub-job family', node.sub_job_family] as [string, ReactNode],
              ]
            : []),
          ['Status', <Badge key="s">{node.status}</Badge>],
          ['Accountable owner', node.owner],
          ['Last updated', fmtDateTime(node.updated_at)],
        ]}
      />
      {editing && <NodeEditor node={node} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </section>
  );
}

// =============================================================== Model

// =============================================================== Activities (L4)
export { QualityTab } from './StandardTabs';

// =============================================================== Lanes
// =============================================================== Access
export function AccessTab({ node }: { node: ProcessNode }) {
  const { user } = useAuth();
  const scopeCode =
    node.level === 3 ? (node.path.filter((p) => p.code !== node.code).at(-1)?.code ?? node.code) : node.code;
  const who = useNodeAccess(node.code);
  const [role, setRole] = useState<GrantRole>('modeler');
  const [pick, setPick] = useState('');
  const users = useApi<UserAccount[]>(['users'], user?.is_admin ? '/auth/users/' : null);
  const grant = useAction(
    () => api.post('/auth/grants/', { user: pick, role, scope: scopeCode }),
    [['node-access'], ['users'], ['tree'], ['index']],
    {
      done: () => ({
        title: 'Access granted',
        text: `${users.data?.find((u) => u.username === pick)?.display_name || pick} is now ${ROLE_LABEL[role]} on ${scopeCode}.`,
      }),
      failed: 'The access was not granted',
    },
  );
  const ROLES: GrantRole[] = ['modeler', 'approver', 'viewer'];
  return (
    <section className="grid grid--3 access-tab">
      {ROLES.map((r) => {
        const rows = who.data?.[r] ?? [];
        return (
          <div key={r} className={`card access-col access-col--${r}`}>
            <div className="card__head">
              <h3>{ROLE_LABEL[r]}s</h3>
              <span className="tab__count">{rows.length}</span>
            </div>
            <p className="small muted">{ROLE_HINT[r]}</p>
            <ul className="access-list">
              {rows.map((w) => (
                <li key={`${w.user}-${w.scope}`}>
                  <span className="avatar avatar--sm">{(w.display_name || w.user).slice(0, 2).toUpperCase()}</span>
                  <div>
                    <strong>{w.display_name || w.user}</strong>
                    <span className="small muted">
                      {w.scope === 'ALL' || !w.scope
                        ? 'Whole library'
                        : w.inherited
                          ? `inherited from ${shown(w.scope)}`
                          : `granted on ${shown(w.scope)}`}
                    </span>
                  </div>
                </li>
              ))}
              {!rows.length && (
                <li className="small muted">
                  Nobody{r === 'approver' ? ' — this level is skipped in the approval chain' : ''}.
                </li>
              )}
            </ul>
          </div>
        );
      })}
      {user?.is_admin && (
        <div className="card access-grant">
          <h3>Grant access on {scopeCode}</h3>
          <p className="small muted">
            Covers {scopeCode} and everything below it
            {node.level === 3 ? ' (processes inherit from their sub-function)' : ''}. Manage all grants in Access &amp;
            adoption → Users &amp; Access.
          </p>
          <div className="toolbar">
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="User">
              <option value="">Choose user…</option>
              {(users.data ?? [])
                .filter((u) => u.is_active)
                .map((u) => (
                  <option key={u.id} value={u.username}>
                    {u.display_name} ({u.username})
                  </option>
                ))}
            </select>
            <select value={role} onChange={(e) => setRole(e.target.value as GrantRole)} aria-label="Role">
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            <button
              className="btn btn--primary"
              disabled={!pick || grant.isPending}
              aria-busy={grant.isPending}
              onClick={() => grant.mutate(undefined, { onSuccess: () => setPick('') })}
            >
              Grant
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// =============================================================== Quality

// =============================================================== Versions
const VERSIONS: Column<ProcessVersion>[] = [
  { id: 'model', label: 'Model', first: 'desc', sort: (v) => `${v.kind} ${v.version}` },
  { id: 'status', label: 'Status', sort: (v) => v.status },
  { id: 'based', label: 'Based on', sort: (v) => v.based_on_label },
  { id: 'note', label: 'Note', sort: (v) => v.note },
  { id: 'approved', label: 'Approved', first: 'desc', sort: (v) => v.approved_at },
];

export function VersionsTab({ node, canEdit }: { node: ProcessNode; canEdit: boolean }) {
  const { data, isLoading } = useVersions(node.code);
  const inv = [['versions'], ['version'], ['approvals'], ['node'], ['activities'], ['lanes'], ['tasks'], ['index']];
  const draft = useAction(
    (v: ProcessVersion) => api.post<ProcessVersion>(`/processes/versions/${v.id}/new-draft/`, {}),
    inv,
    {
      done: (d, v) => ({
        title: 'New draft created',
        text:
          v.status === 'Approved'
            ? `${d.kind} v${d.version} starts from v${v.version}. Open the Model tab to edit it; v${v.version} stays live until the draft is approved.`
            : `${d.kind} v${d.version} starts from v${v.version}, which is kept. You can compare the two at any time.`,
      }),
      failed: 'The draft was not created',
    },
  );
  const [submitting, setSubmitting] = useState<ProcessVersion | null>(null);
  const discard = useAction((v: ProcessVersion) => api.del(`/processes/versions/${v.id}/`), inv, {
    done: (_, v) => ({
      title: 'Draft discarded',
      text: `${v.kind} v${v.version} is gone. ${data?.some((x) => x.id === v.based_on && x.status === 'Superseded') ? `The earlier draft v${data.find((x) => x.id === v.based_on)?.version} is open again.` : 'Approved versions did not change.'}`,
    }),
    failed: 'The draft was not discarded',
  });
  const askDiscard = async (v: ProcessVersion) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Discard the draft ${v.kind} v${v.version}?`,
      text: 'The drawing and every change made in this draft are lost. Approved versions stay as they are. This cannot be undone.',
      confirm: 'Discard draft',
      cancel: 'Keep it',
    });
    if (yes) discard.mutate(v);
  };
  const table = useTable(
    'versions',
    data ?? [],
    canEdit ? [...VERSIONS, { id: 'actions', label: 'Actions' }] : VERSIONS,
  );
  if (isLoading) return <Loading shape="table" rows={4} label="Loading the versions…" />;
  return (
    <section>
      {submitting && (
        <SubmitDialog version={submitting} onClose={() => setSubmitting(null)} onDone={() => setSubmitting(null)} />
      )}
      <div className="table-wrap">
        <DataTable table={table}>
          <tbody>
            {table.rows.map((v) => (
              <tr key={v.id}>
                <td>
                  <strong>
                    {v.kind} v{v.version}
                  </strong>
                  <div className="small muted">created {fmtDate(v.created_at)}</div>
                </td>
                <td>
                  <Badge>{v.status}</Badge>
                </td>
                <td className="small">{v.based_on_label ?? '—'}</td>
                <td className="small">{v.note}</td>
                <td className="small">{v.approved_at ? `${fmtDate(v.approved_at)} · ${v.approved_by}` : '—'}</td>
                {canEdit && (
                  <td>
                    <div className="toolbar" style={{ margin: 0 }}>
                      {v.status === 'Approved' && (
                        <button
                          className="btn btn--ghost btn--sm"
                          disabled={draft.isPending}
                          onClick={() => draft.mutate(v)}
                        >
                          New draft
                        </button>
                      )}
                      {v.status === 'Superseded' && (
                        <button
                          className="btn btn--ghost btn--sm"
                          disabled={draft.isPending}
                          title="Make a new draft from this version; the draft that is open now is kept"
                          onClick={() => draft.mutate(v)}
                        >
                          Go on from here
                        </button>
                      )}
                      {v.status === 'Draft' && (
                        <>
                          <button
                            className="btn btn--ghost btn--sm"
                            disabled={draft.isPending}
                            title="Keep this draft as it is and go on in a copy, to compare the two later"
                            onClick={() => draft.mutate(v)}
                          >
                            Keep &amp; copy
                          </button>
                          <button className="btn btn--sm" onClick={() => setSubmitting(v)}>
                            <Send size={13} /> Submit
                          </button>
                          <button className="btn btn--ghost btn--sm" onClick={() => void askDiscard(v)}>
                            Discard
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>
      <p className="small muted">
        Lifecycle: Draft → In review → Approved → Retired. An earlier draft that was kept is Superseded: it can be
        compared and gone on from. Approving a To-Be retires the previous approved To-Be and re-syncs the L4 activities;
        As-Is stays as the baseline.
      </p>
    </section>
  );
}

// =============================================================== History
export function HistoryTab({ node }: { node: ProcessNode }) {
  const { data, isLoading } = useNodeAction<HistoryRow[]>(node.code, 'history');
  if (isLoading) return <Loading shape="list" rows={5} label="Loading the history…" />;
  if (!data?.length) return <Empty>No changes recorded yet.</Empty>;
  return (
    <section className="card">
      <ul className="timeline">
        {data.map((h, i) => (
          <li key={i}>
            <div>{h.what}</div>
            <div className="small muted">
              {fmtDateTime(h.at)} · {h.by} · {h.action}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
