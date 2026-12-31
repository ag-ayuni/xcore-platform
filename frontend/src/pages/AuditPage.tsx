import { useState } from 'react';

import { useAudit } from '@/api/hooks';
import type { AuditEntry } from '@/api/types';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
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

/** The ids are the fields the server sorts by: the trail is far longer than a page. */
const COLUMNS: Column<AuditEntry>[] = [
  { id: 'at', label: 'When', first: 'desc', sort: (a) => a.at },
  { id: 'actor_label', label: 'Who', sort: (a) => a.actor_label },
  { id: 'action', label: 'Action', sort: (a) => a.action },
  { id: 'entity_type', label: 'Item', sort: (a) => a.entity_type },
  { id: 'process_code', label: 'Process', sort: (a) => a.process_code },
  { id: 'summary', label: 'What', sort: (a) => a.summary },
];

export default function AuditPage() {
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const table = useTable<AuditEntry>('audit', [], COLUMNS, true);
  const { sort } = table;
  const byHead = {
    ...table,
    setSort: (s: typeof sort) => {
      table.setSort(s);
      setPage(1);
    },
  };
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useAudit({
    ordering: sort ? `${sort.dir === 'desc' ? '-' : ''}${sort.id}` : undefined,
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
          <DataTable table={byHead}>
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
          </DataTable>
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
