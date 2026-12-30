import { useState } from 'react';

import { useAudit } from '@/api/hooks';
import { Pager } from '@/components/Pager';
import { Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDateTime, PageHeader, SearchBox, Select } from '@/components/ui';

const ACTIONS = [
  'create',
  'update',
  'delete',
  'submit',
  'approve',
  'reject',
  'withdraw',
  'grant',
  'revoke',
  'import',
  'login',
];

export default function AuditPage() {
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useAudit({
    search: q || undefined,
    action: action || undefined,
    page,
    page_size: size,
  });
  return (
    <>
      <PageHeader
        help="audit"
        eyebrow="System administration"
        title="Audit Trail"
        subtitle="Every create, change, submission and decision — who, what and when. Entries cannot be edited."
      />
      <div className="toolbar">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Search summary, user or item"
        />
        <Select
          label="Action"
          value={action}
          onChange={(v) => {
            setAction(v);
            setPage(1);
          }}
          options={ACTIONS.map((a) => ({ value: a, label: a }))}
        />
      </div>
      <ErrorBox error={error} onRetry={refetch} retrying={isFetching} />
      {isLoading ? (
        <Loading shape="table" rows={12} label="Loading the audit trail…" />
      ) : !data ? null : (
        <div className={`card card--flush ${isPlaceholderData ? 'is-refreshing' : ''}`}>
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Item</th>
                <th>Process</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {(data?.results ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="small nowrap">{fmtDateTime(a.at)}</td>
                  <td>{a.actor_label}</td>
                  <td>
                    <Badge
                      tone={
                        a.action === 'approve'
                          ? 'ok'
                          : a.action === 'reject'
                            ? 'bad'
                            : a.action === 'delete'
                              ? 'warn'
                              : 'info'
                      }
                    >
                      {a.action}
                    </Badge>
                  </td>
                  <td className="small mono">
                    {a.entity_type} {a.entity_id}
                  </td>
                  <td className="mono">{a.process_code}</td>
                  <td>{a.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data?.results.length && <Empty>No entries match.</Empty>}
          <Pager
            total={data?.count ?? 0}
            page={page}
            size={size}
            onPage={setPage}
            onSize={(s) => {
              setSize(s);
              setPage(1);
            }}
          />
        </div>
      )}
    </>
  );
}
