/** Adoption & usage analytics — how people (and API clients) use the Process Hub, and how far the content has come. */
import { useState } from 'react';
import { Activity, Download, MousePointerClick, PlugZap, UserCheck, UserX, Users } from 'lucide-react';

import { useApi } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { Donut, HBars, TrendChart } from '@/components/charts';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, Empty, ErrorBox, PageHeader, Stat, fmtDate } from '@/components/ui';
import { notifySaved, saveFile } from '@/lib/files';
import { shown } from '@/lib/codes';

interface UserRow {
  username: string;
  display_name: string;
  role: string;
  views: number;
  logins: number;
  changes: number;
  last_seen: string | null;
}
interface Analytics {
  days: number;
  from: string;
  to: string;
  kpis: {
    users: number;
    active: number;
    active_7: number;
    adoption: number;
    never: number;
    logins: number;
    views: number;
    changes: number;
    api_calls: number;
    api_clients: number;
    api_tokens: number;
  };
  daily: { day: string; active: number; views: number; logins: number; changes: number }[];
  pages: { page: string; views: number }[];
  actions: { action: string; count: number }[];
  roles: { role: string; users: number; active: number }[];
  top_users: UserRow[];
  inactive_users: UserRow[];
  inactive_count: number;
  funnel: { processes: number; profile_complete: number; detailed: number; submitted: number; approved: number };
  functions: { code: string; name: string; processes: number; detailed: number; approved: number; changes: number }[];
  api: { client: string; calls: number; last: string }[];
}

const PERIODS = [7, 30, 90, 180];
const COLORS = [
  'var(--l1)',
  'var(--l2)',
  'var(--gold)',
  'var(--ok)',
  'var(--l0)',
  'var(--warn)',
  'var(--l3)',
  'var(--off)',
];
const ACTION_LABEL: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  submit: 'Submitted',
  approve: 'Approved',
  reject: 'Rejected',
  generate: 'Generated models',
  import: 'Imported',
  grant: 'Granted access',
  revoke: 'Revoked',
  withdraw: 'Withdrew',
  restore: 'Restored',
  backup: 'Backed up',
};
const short = (d: string) => {
  const [, m, day] = d.split('-');
  return `${Number(day)}/${Number(m)}`;
};

function toCsv(a: Analytics): string {
  const rows = [['Day', 'Active users', 'Page views', 'Sign-ins', 'Changes']];
  for (const d of a.daily) rows.push([d.day, String(d.active), String(d.views), String(d.logins), String(d.changes)]);
  rows.push([]);
  rows.push(['User', 'Username', 'Role', 'Page views', 'Sign-ins', 'Changes', 'Last seen']);
  for (const u of [...a.top_users, ...a.inactive_users])
    rows.push([
      u.display_name,
      u.username,
      u.role,
      String(u.views),
      String(u.logins),
      String(u.changes),
      u.last_seen ?? '',
    ]);
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
}

const USERS: Column<UserRow>[] = [
  { id: 'user', label: 'User', sort: (u) => u.display_name },
  { id: 'role', label: 'Role', sort: (u) => u.role },
  { id: 'views', label: 'Page views', className: 'num', sort: (u) => u.views },
  { id: 'logins', label: 'Sign-ins', className: 'num', sort: (u) => u.logins },
  { id: 'changes', label: 'Changes', className: 'num', sort: (u) => u.changes },
  { id: 'seen', label: 'Last seen', first: 'desc', sort: (u) => u.last_seen },
];
type FunctionRow = Analytics['functions'][number];
const FUNCTIONS: Column<FunctionRow>[] = [
  { id: 'function', label: 'Function', sort: (f) => f.name },
  { id: 'processes', label: 'Processes', className: 'num', sort: (f) => f.processes },
  { id: 'detailed', label: 'Detailing started', className: 'num', sort: (f) => f.detailed },
  { id: 'approved', label: 'Approved', className: 'num', sort: (f) => f.approved },
  { id: 'changes', label: 'Changes in period', className: 'num', sort: (f) => f.changes },
];

function UsersTable({ id, rows, empty }: { id: string; rows: UserRow[]; empty: string }) {
  const table = useTable(id, rows, USERS);
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <DataTable table={table}>
      <tbody>
        {table.rows.map((u) => (
          <tr key={u.username}>
            <td>
              <strong>{u.display_name}</strong>
              <div className="small muted">{u.username}</div>
            </td>
            <td className="small">{u.role}</td>
            <td className="num">{u.views}</td>
            <td className="num">{u.logins}</td>
            <td className="num">{u.changes}</td>
            <td className="small muted">{u.last_seen ? fmtDate(u.last_seen) : 'Never'}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function FunctionsTable({ rows }: { rows: FunctionRow[] }) {
  const table = useTable('usage-functions', rows, FUNCTIONS);
  return (
    <DataTable table={table}>
      <tbody>
        {table.rows.map((f) => (
          <tr key={f.code}>
            <td>
              <strong className="mono">{shown(f.code)}</strong> {f.name}
            </td>
            <td className="num">{f.processes}</td>
            <td className="num">{f.detailed}</td>
            <td className="num">{f.approved}</td>
            <td className="num">{f.changes ? <Badge tone="info">{f.changes}</Badge> : 0}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const q = useApi<Analytics>(['analytics', days], user?.is_admin ? '/usage/analytics/' : null, { days }, true);
  if (!user?.is_admin) return <Empty>Only administrators see adoption and usage.</Empty>;
  const a = q.data;

  const exportCsv = () => {
    if (!a) return;
    const blob = new Blob(['﻿' + toCsv(a)], { type: 'text/csv;charset=utf-8' });
    const name = `process-hub-adoption-${a.from}-${a.to}.csv`;
    saveFile(name, blob);
    notifySaved(name);
  };

  return (
    <div className="page">
      <PageHeader
        help="analytics"
        eyebrow="Access & adoption"
        title="Adoption & Usage"
        subtitle="How people use the Process Hub — who is active, which pages they open, what they change — and how far the Business Process Index has come."
        actions={
          <>
            <div className="period-switch" role="radiogroup" aria-label="Period">
              {PERIODS.map((d) => (
                <button
                  key={d}
                  role="radio"
                  aria-checked={days === d}
                  className={days === d ? 'is-on' : ''}
                  onClick={() => setDays(d)}
                >
                  {d} days
                </button>
              ))}
            </div>
            <button className="btn btn--ghost" onClick={exportCsv} disabled={!a}>
              <Download size={15} /> CSV
            </button>
          </>
        }
      />
      <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      {!a ? (
        !q.error && <Loading shape="figures" label="Adding up the usage…" />
      ) : (
        <div className={q.isPlaceholderData ? 'is-refreshing' : ''}>
          <div className="stats">
            <Stat
              label="Adoption"
              value={`${a.kpis.adoption}%`}
              hint={`${a.kpis.active} of ${a.kpis.users} users active`}
              tone="ok"
            />
            <Stat label="Active this week" value={a.kpis.active_7} hint="users in the last 7 days" />
            <Stat label="Sign-ins" value={a.kpis.logins} hint={`last ${a.days} days`} />
            <Stat label="Page views" value={a.kpis.views} hint={`last ${a.days} days`} />
            <Stat label="Changes" value={a.kpis.changes} hint="created, updated, approved …" />
            <Stat
              label="Never signed in"
              value={a.kpis.never}
              hint="active accounts"
              tone={a.kpis.never ? 'warn' : undefined}
            />
            <Stat label="API calls" value={a.kpis.api_calls} hint={`${a.kpis.api_clients} API accounts`} />
          </div>

          <div className="analytics-grid">
            <section className="card card--wide">
              <div className="card__head">
                <h3>
                  <Activity size={16} /> Daily activity
                </h3>
                <span className="small muted">
                  {fmtDate(a.from)} – {fmtDate(a.to)}
                </span>
              </div>
              <TrendChart
                points={a.daily.map((d) => ({ label: short(d.day), values: [d.views, d.active, d.changes, d.logins] }))}
                series={[
                  { label: 'Page views', color: 'var(--l1)' },
                  { label: 'Active users', color: 'var(--l2)' },
                  { label: 'Changes', color: 'var(--gold)' },
                  { label: 'Sign-ins', color: 'var(--ok)' },
                ]}
              />
            </section>

            <section className="card">
              <div className="card__head">
                <h3>
                  <MousePointerClick size={16} /> Most used pages
                </h3>
              </div>
              {a.pages.length ? (
                <HBars
                  data={a.pages.map((p, i) => ({ label: p.page, value: p.views, color: COLORS[i % COLORS.length] }))}
                />
              ) : (
                <Empty>No page views yet in this period.</Empty>
              )}
            </section>

            <section className="card">
              <div className="card__head">
                <h3>
                  <Users size={16} /> Active users by role
                </h3>
              </div>
              <HBars
                max={100}
                data={a.roles.map((r, i) => ({
                  label: `${r.role} · ${r.active} of ${r.users}`,
                  value: r.users ? Math.round((100 * r.active) / r.users) : 0,
                  color: COLORS[i % COLORS.length],
                }))}
              />
              <p className="small muted">Share of each group active in the period (%).</p>
            </section>

            <section className="card card--third">
              <div className="card__head">
                <h3>What people changed</h3>
              </div>
              {a.actions.length ? (
                <Donut
                  data={a.actions.map((x, i) => ({
                    label: ACTION_LABEL[x.action] ?? x.action,
                    value: x.count,
                    color: COLORS[i % COLORS.length],
                  }))}
                  sub="changes"
                />
              ) : (
                <Empty>No changes in this period.</Empty>
              )}
            </section>

            <section className="card card--third">
              <div className="card__head">
                <h3>Content adoption</h3>
              </div>
              <div className="funnel">
                {[
                  ['L3 processes', a.funnel.processes],
                  ['Profile complete', a.funnel.profile_complete],
                  ['Detailing started', a.funnel.detailed],
                  ['Submitted', a.funnel.submitted],
                  ['Approved model', a.funnel.approved],
                ].map(([label, n]) => (
                  <div key={label} className="funnel__row">
                    <span>{label}</span>
                    <div className="funnel__bar">
                      <span style={{ width: `${a.funnel.processes ? (Number(n) / a.funnel.processes) * 100 : 0}%` }} />
                    </div>
                    <b>{n}</b>
                  </div>
                ))}
              </div>
            </section>

            <section className="card card--third">
              <div className="card__head">
                <h3>
                  <PlugZap size={16} /> API usage
                </h3>
              </div>
              {a.api.length ? (
                <HBars
                  data={a.api.map((x, i) => ({ label: x.client, value: x.calls, color: COLORS[i % COLORS.length] }))}
                />
              ) : (
                <Empty>No API calls in this period.</Empty>
              )}
              <p className="small muted">
                {a.kpis.api_clients} API accounts · {a.kpis.api_tokens} tokens not revoked
              </p>
            </section>

            <section className="card card--wide card--flush">
              <div className="card__head" style={{ padding: '14px 16px 0' }}>
                <h3>Activity by function</h3>
              </div>
              <FunctionsTable rows={a.functions} />
            </section>

            <section className="card card--flush">
              <div className="card__head" style={{ padding: '14px 16px 0' }}>
                <h3>
                  <UserCheck size={16} /> Most active users
                </h3>
              </div>
              <UsersTable
                id="usage-active"
                rows={a.top_users}
                empty="Nobody has used the application in this period yet."
              />
            </section>

            <section className="card card--flush">
              <div className="card__head" style={{ padding: '14px 16px 0' }}>
                <h3>
                  <UserX size={16} /> Not active in this period{' '}
                  <span className="small muted">({a.inactive_count})</span>
                </h3>
              </div>
              <UsersTable id="usage-inactive" rows={a.inactive_users} empty="Everybody was active — well done." />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
