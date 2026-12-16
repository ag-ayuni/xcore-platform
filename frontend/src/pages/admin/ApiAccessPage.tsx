/** API access: API accounts (username + password + access) and their secure tokens. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, KeyRound, Plus, PlugZap, Power, RefreshCw, ShieldOff, Trash2 } from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Grant, GrantRole } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Field, FormErrorSummary, FormSection, maxLen, minLen, pattern, required, useForm } from '@/components/form';
import { ScopePicker } from '@/components/ScopePicker';
import { Badge, Empty, ErrorBox, Modal, PageHeader, Spinner, fmtDate, fmtDateTime } from '@/components/ui';
import { ROLE_LABEL } from '@/lib/access';

interface ApiTokenRow {
  id: number;
  name: string;
  hint: string;
  status: 'active' | 'expired' | 'revoked';
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  created_by: string;
}
interface ApiClient {
  id: number;
  username: string;
  display_name: string;
  email: string;
  job_title: string;
  is_active: boolean;
  date_joined: string;
  grants: Grant[];
  tokens: ApiTokenRow[];
}

const KEY = ['api-clients'];
const EXPIRY = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: '180 days' },
  { days: 365, label: '1 year' },
  { days: 0, label: 'No expiry' },
];
const ROLES: GrantRole[] = ['viewer', 'modeler', 'approver'];

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--sm"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        });
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function TokenReveal({ token, username }: { token: string; username: string }) {
  const base = `${window.location.origin}/api/v1`;
  return (
    <div className="token-reveal">
      <strong>
        <KeyRound size={14} /> Copy the token now — it is shown only once.
      </strong>
      <code>{token}</code>
      <div className="row-gap">
        <CopyButton text={token} />
        <span className="small muted">Stored only as a SHA-256 digest; if it is lost, generate a new one.</span>
      </div>
      <pre className="api-snippet">{`curl -H "Authorization: Bearer ${token.slice(0, 18)}…" \\
     ${base}/processes/nodes/index/

# or get a new token with the account's username and password
curl -X POST ${base}/auth/token/ \\
     -H "Content-Type: application/json" \\
     -d '{"username": "${username}", "password": "…"}'`}</pre>
    </div>
  );
}

function NewClientModal({ onClose }: { onClose: () => void }) {
  const f = useForm(
    { username: 'api.', display_name: '', job_title: '', password: '', token_name: 'Initial token' },
    {
      username: [
        required(),
        pattern(/^[a-z0-9][a-z0-9._-]{2,49}$/, 'Use 3–50 lower-case letters, digits, dots, dashes or underscores.'),
      ],
      display_name: [required(), minLen(2), maxLen(150)],
      password: [required('Set the password of the API account.'), minLen(12)],
    },
  );
  const [role, setRole] = useState<GrantRole>('viewer');
  const [scope, setScope] = useState('');
  const [days, setDays] = useState(90);
  const [token, setToken] = useState<string | null>(null);
  const save = useAction(
    () =>
      api.post<ApiClient & { token: string }>('/auth/api-clients/', {
        ...f.values,
        grants_input: [{ role, scope: scope || null, note: 'API access' }],
        expires_days: days,
      }),
    [KEY, ['analytics']],
  );
  return (
    <Modal
      wide
      title={token ? 'API account created' : 'New API account'}
      onClose={onClose}
      footer={
        token ? (
          <button className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn--primary"
              disabled={save.isPending}
              onClick={() =>
                f.check() && save.mutate(undefined, { onSuccess: (r) => setToken(r.token), onError: f.applyServer })
              }
            >
              <KeyRound size={14} /> Create and generate token
            </button>
          </>
        )
      }
    >
      {token ? (
        <TokenReveal token={token} username={f.values.username} />
      ) : (
        <>
          <FormErrorSummary count={f.errorCount} error={save.error} />
          <FormSection title="Account">
            <Field label="Username" required error={f.errors.username} hint="e.g. api.powerbi — cannot change later">
              <input {...f.bind('username')} autoComplete="off" autoFocus />
            </Field>
            <Field label="Name" required error={f.errors.display_name} hint="The system or team that calls the API">
              <input {...f.bind('display_name')} placeholder="Power BI reports" />
            </Field>
            <Field label="Purpose">
              <input {...f.bind('job_title')} maxLength={150} placeholder="Read the index for dashboards" />
            </Field>
            <Field
              label="Password"
              required
              error={f.errors.password}
              hint="At least 12 characters; used to obtain new tokens"
            >
              <input type="password" {...f.bind('password')} autoComplete="new-password" />
            </Field>
          </FormSection>
          <FormSection title="Access and token">
            <Field label="Role" hint="Viewer = read only (recommended)">
              <select value={role} onChange={(e) => setRole(e.target.value as GrantRole)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Scope" hint="The whole library, a function or a sub-function">
              <ScopePicker value={scope} onChange={setScope} />
            </Field>
            <Field label="Token valid for">
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {EXPIRY.map((x) => (
                  <option key={x.days} value={x.days}>
                    {x.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Token name">
              <input {...f.bind('token_name')} maxLength={100} />
            </Field>
          </FormSection>
        </>
      )}
    </Modal>
  );
}

function NewTokenModal({ client, onClose }: { client: ApiClient; onClose: () => void }) {
  const [name, setName] = useState('Rotation');
  const [days, setDays] = useState(90);
  const [token, setToken] = useState<string | null>(null);
  const gen = useAction(
    () =>
      api.post<ApiTokenRow & { token: string }>(`/auth/api-clients/${client.id}/tokens/`, { name, expires_days: days }),
    [KEY],
  );
  return (
    <Modal
      title={`New token · ${client.display_name}`}
      onClose={onClose}
      footer={
        token ? (
          <button className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn--primary"
              disabled={gen.isPending}
              onClick={() => gen.mutate(undefined, { onSuccess: (r) => setToken(r.token) })}
            >
              <KeyRound size={14} /> Generate token
            </button>
          </>
        )
      }
    >
      <ErrorBox error={gen.error} />
      {token ? (
        <TokenReveal token={token} username={client.username} />
      ) : (
        <div className="form-grid">
          <Field label="Token name" span={2}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </Field>
          <Field label="Valid for">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY.map((x) => (
                <option key={x.days} value={x.days}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </Modal>
  );
}

export default function ApiAccessPage() {
  const { user } = useAuth();
  const q = useApi<ApiClient[]>(KEY, user?.is_admin ? '/auth/api-clients/' : null);
  const [creating, setCreating] = useState(false);
  const [tokenFor, setTokenFor] = useState<ApiClient | null>(null);
  const patch = useAction(
    (v: { id: number; body: Record<string, unknown> }) => api.patch(`/auth/api-clients/${v.id}/`, v.body),
    [KEY],
  );
  const revoke = useAction(
    (v: { client: number; token: number }) => api.post(`/auth/api-clients/${v.client}/tokens/${v.token}/revoke/`, {}),
    [KEY],
  );
  const del = useAction((id: number) => api.del(`/auth/api-clients/${id}/`), [KEY]);
  if (!user?.is_admin) return <Empty>Only administrators manage API access.</Empty>;
  const clients = q.data ?? [];
  const base = `${window.location.origin}/api/v1`;

  return (
    <div className="page">
      <PageHeader
        help="api-access"
        eyebrow="Administration"
        title="API access"
        subtitle="Let other systems read (or update) the Business Process Index through the REST API: create an API account with a username and password and its access, and X-Core generates a secure token."
        actions={
          <button className="btn btn--primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> New API account
          </button>
        }
      />
      <ErrorBox error={q.error ?? patch.error ?? revoke.error ?? del.error} />
      {q.isLoading ? (
        <Spinner />
      ) : !clients.length ? (
        <Empty>
          <PlugZap size={20} /> No API account yet. Create one for each system that calls X-Core (e.g. Power BI, Oracle
          integration).
        </Empty>
      ) : (
        clients.map((c) => (
          <section key={c.id} className="card">
            <div className="card__head">
              <div>
                <h3>
                  <PlugZap size={16} /> {c.display_name} <span className="mono small muted">{c.username}</span>{' '}
                  {c.is_active ? <Badge tone="ok">Active</Badge> : <Badge tone="off">Disabled</Badge>}
                </h3>
                <div className="small muted">
                  {c.job_title && `${c.job_title} · `}created {fmtDate(c.date_joined)} ·{' '}
                  {c.grants.map((g) => `${ROLE_LABEL[g.role]} @ ${g.scope ?? 'whole library'}`).join(', ') ||
                    'no access'}
                </div>
              </div>
              <div className="row-gap">
                <button className="btn btn--sm" disabled={!c.is_active} onClick={() => setTokenFor(c)}>
                  <RefreshCw size={13} /> New token
                </button>
                <button
                  className="btn btn--sm btn--ghost"
                  onClick={() => patch.mutate({ id: c.id, body: { is_active: !c.is_active } })}
                  title={c.is_active ? 'Disable the account and revoke its tokens' : 'Enable the account'}
                >
                  <Power size={13} /> {c.is_active ? 'Disable' : 'Enable'}
                </button>
                <button
                  className="icon-btn"
                  aria-label={`Delete ${c.username}`}
                  onClick={() =>
                    window.confirm(`Delete the API account ${c.username} and all its tokens?`) && del.mutate(c.id)
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
            {c.tokens.length ? (
              <ul className="token-list">
                {c.tokens.map((t) => (
                  <li key={t.id}>
                    <span>
                      <strong>{t.name}</strong>
                      <div className="mono small muted">{t.hint}</div>
                    </span>
                    <span>
                      <Badge tone={t.status === 'active' ? 'ok' : t.status === 'expired' ? 'warn' : 'off'}>
                        {t.status}
                      </Badge>
                    </span>
                    <span className="small muted">
                      created {fmtDate(t.created_at)}
                      {t.created_by && ` by ${t.created_by}`} ·{' '}
                      {t.expires_at ? `expires ${fmtDate(t.expires_at)}` : 'no expiry'} ·{' '}
                      {t.last_used_at ? `last used ${fmtDateTime(t.last_used_at)}` : 'never used'}
                    </span>
                    {t.status === 'active' ? (
                      <button
                        className="btn btn--sm btn--ghost"
                        onClick={() => revoke.mutate({ client: c.id, token: t.id })}
                      >
                        <ShieldOff size={13} /> Revoke
                      </button>
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">No token.</p>
            )}
          </section>
        ))
      )}

      <section className="card">
        <div className="card__head">
          <h3>How to call the API</h3>
          <span className="row-actions">
            <Link className="btn btn--sm btn--ghost" to="/guide#api-reference">
              API reference (user guide)
            </Link>
            <a className="btn btn--sm btn--ghost" href="/api/v1/docs/" target="_blank" rel="noreferrer">
              Interactive docs
            </a>
          </span>
        </div>
        <ol className="small">
          <li>
            Create an API account with the least access it needs — Viewer on the whole library is enough for reporting.
          </li>
          <li>
            Send the token in every request: <code>Authorization: Bearer xct_…</code>.
          </li>
          <li>
            Rotate: generate a new token, switch the calling system, then revoke the old one. Disabling an account
            revokes all its tokens.
          </li>
          <li>
            API accounts never sign in to the browser; their calls appear in Adoption &amp; usage and their changes in
            the Audit trail.
          </li>
        </ol>
        <pre className="api-snippet">{`# list the Business Process Index
curl -H "Authorization: Bearer <token>" ${base}/processes/nodes/index/

# one process with its profile
curl -H "Authorization: Bearer <token>" ${base}/processes/nodes/ACM-FIN-13-066/

# get a new token with the API account's username and password (valid 90 days)
curl -X POST ${base}/auth/token/ -H "Content-Type: application/json" \\
     -d '{"username": "api.powerbi", "password": "<password>"}'

# what can this token do? / revoke it
curl -H "Authorization: Bearer <token>" ${base}/auth/token/info/
curl -X POST -H "Authorization: Bearer <token>" ${base}/auth/token/revoke/`}</pre>
      </section>

      {creating && <NewClientModal onClose={() => setCreating(false)} />}
      {tokenFor && <NewTokenModal client={tokenFor} onClose={() => setTokenFor(null)} />}
    </div>
  );
}
