/** System settings → E-mail: how notifications are sent, a real test of it, who gets what, and the last messages. */
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  MailCheck,
  MinusCircle,
  PlugZap,
  RotateCcw,
  Save,
  Send,
  XCircle,
} from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import { Field, FormErrorSummary, Toggle, useForm } from '@/components/form';
import { JobProgress, Loading } from '@/components/Loading';
import { Badge, ErrorBox, fmtDateTime } from '@/components/ui';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { confirmAction, notify } from '@/lib/feedback';
import { copyText } from '@/lib/files';

type Method = 'smtp' | 'microsoft';
type Security = 'starttls' | 'ssl' | 'none';
interface Saved extends Record<string, unknown> {
  enabled: boolean;
  method: Method;
  host: string;
  port: number;
  security: Security;
  username: string;
  tenant_id: string;
  client_id: string;
  from_address: string;
  from_name: string;
  reply_to: string;
  app_url: string;
  events: Record<string, boolean>;
}
interface Values extends Saved {
  password: string;
  client_secret: string;
}
interface State {
  settings: Saved;
  password_set: boolean;
  client_secret_set: boolean;
  secret_readable: boolean;
  events: { id: string; role: string; label: string; hint: string }[];
  last_test: { at: string; by: string; ok: boolean; to: string; problem: string } | null;
  recipients: { active: number; missing: string[] };
  my_email: string;
  on_render: boolean;
}
interface TestResult {
  ok: boolean;
  to: string;
  problem: string;
  advice: string;
  answer: string;
  steps: { label: string; status: 'ok' | 'warning' | 'skipped' | 'failed'; detail: string; ms: number }[];
}
interface LogRow {
  id: number;
  event_label: string;
  to: string;
  subject: string;
  status: 'queued' | 'sending' | 'sent' | 'failed';
  status_label: string;
  error: string;
  created_at: string;
}

const KEY = ['email-settings'];
const LOG = ['email-log'];
const PRESETS = [
  { label: 'Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls' },
  { label: 'Google Workspace', host: 'smtp.gmail.com', port: 587, security: 'starttls' },
  { label: 'Relay in the company network', host: '', port: 25, security: 'none' },
] as const;
const PORT: Record<Security, number> = { starttls: 587, ssl: 465, none: 25 };
const STEP_ICON = { ok: CheckCircle2, warning: AlertTriangle, skipped: MinusCircle, failed: XCircle };
const LOG_TONE = { queued: 'info', sending: 'info', sent: 'ok', failed: 'bad' } as const;

const toValues = (s: Saved): Values => ({
  ...s,
  app_url: s.app_url || window.location.origin,
  password: '',
  client_secret: '',
});

export default function EmailSettings() {
  const q = useApi<State>(KEY, '/notifications/email/');
  if (q.error) return <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />;
  if (!q.data) return <Loading shape="form" rows={4} label="Loading the e-mail settings…" />;
  return <Editor state={q.data} />;
}

function Editor({ state }: { state: State }) {
  const f = useForm<Values>(toValues(state.settings));
  const v = f.values;
  const [to, setTo] = useState(state.my_email);
  const [result, setResult] = useState<TestResult | null>(null);
  const smtp = v.method === 'smtp';
  const dirty = JSON.stringify(v) !== JSON.stringify(toValues(state.settings));

  // a result describes the settings it was made with
  const tested = JSON.stringify([
    v.method,
    v.host,
    v.port,
    v.security,
    v.username,
    v.password,
    v.tenant_id,
    v.client_id,
    v.client_secret,
    v.from_address,
  ]);
  const [resultFor, setResultFor] = useState('');
  useEffect(() => setResult(null), [v.method]);

  const save = useAction((body: Values) => api.put<State>('/notifications/email/', body), [KEY, LOG], {
    done: (r) => ({
      title: 'E-mail settings saved',
      text: r.settings.enabled
        ? 'Notifications are on.'
        : 'Notifications are off: no message is sent until you switch them on.',
    }),
    failed: 'The e-mail settings were not saved',
  });
  const test = useAction(
    (address: string) => api.post<TestResult>('/notifications/email/test/', { settings: v, to: address }),
    [KEY],
    {
      done: (r) =>
        r.ok
          ? {
              key: 'email-test',
              title: r.to ? 'Test e-mail sent' : 'The connection works',
              text: r.to
                ? `The mail server accepted a message for ${r.to}. Check that it arrives, also in the junk folder.`
                : 'The server answers and accepts the sign-in. Send a test e-mail to check the rest.',
            }
          : null, // shown on the page, step by step
      failed: 'The test did not start',
    },
  );
  const runTest = (address: string) => {
    setResult(null);
    f.clearErrors();
    test.mutate(address, {
      onSuccess: (r) => {
        setResult(r);
        setResultFor(tested);
        if (!r.ok) notify.warn({ key: 'email-test', title: 'The test did not pass', text: r.problem });
      },
      onError: f.applyServer,
    });
  };
  const submit = async () => {
    f.clearErrors();
    const worked = result?.ok && resultFor === tested;
    if (v.enabled && !state.settings.enabled && !worked && !state.last_test?.ok) {
      const yes = await confirmAction({
        title: 'Switch on without a successful test?',
        text: 'These settings have not passed a test. If they are wrong, nobody gets a notification; approvals go on as usual.',
        confirm: 'Switch on anyway',
        cancel: 'Test first',
      });
      if (!yes) return;
    }
    save.mutate(v, { onSuccess: (r) => f.setValues(toValues(r.settings)), onError: f.applyServer });
  };
  const discard = () => {
    f.setValues(toValues(state.settings));
    f.clearErrors();
    setResult(null);
    notify.info({ title: 'Changes discarded', text: 'You see the saved e-mail settings again.' });
  };
  const security = (s: Security) => {
    // follow with the usual port, unless a special one was typed
    if (Object.values(PORT).includes(Number(v.port))) f.set('port', PORT[s]);
    f.set('security', s);
  };
  const missing = state.recipients.missing;

  return (
    <div className="mail">
      <div className="mail__bar card">
        <Toggle checked={v.enabled} onChange={(x) => f.set('enabled', x)} title="Send e-mail notifications">
          {v.enabled
            ? 'People get the messages chosen below.'
            : 'Off: nothing is sent. You can fill in and test the settings now.'}
        </Toggle>
        <div className="mail__bar-actions">
          {dirty ? <Badge tone="info">Unsaved changes</Badge> : <TestBadge last={state.last_test} />}
          <button className="btn btn--ghost" disabled={!dirty} onClick={discard}>
            <RotateCcw size={15} /> Discard
          </button>
          <button
            className="btn btn--primary"
            disabled={!dirty || save.isPending}
            aria-busy={save.isPending}
            onClick={() => void submit()}
          >
            <Save size={15} /> {save.isPending ? 'Saving…' : 'Save e-mail settings'}
          </button>
        </div>
      </div>
      <FormErrorSummary count={f.errorCount} error={save.error ?? test.error} />
      {!state.secret_readable && (
        <div className="alert alert--warn small">
          The saved password cannot be read, because the secret key of the server has changed. Enter it again and save.
        </div>
      )}

      <div className="mail__cols">
        <section className="card settings-card">
          <h3>1 · How to send</h3>
          <div className="mail__methods" role="radiogroup" aria-label="Method">
            {(
              [
                ['smtp', 'SMTP server', 'Server, port, username and password. Works with every mail system.'],
                [
                  'microsoft',
                  'Microsoft 365 app',
                  'App registration in Microsoft Entra. No password and no mail port needed.',
                ],
              ] as const
            ).map(([id, title, text]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={v.method === id}
                className={`stage-card ${v.method === id ? 'is-on' : ''}`}
                onClick={() => f.set('method', id)}
              >
                <strong>{title}</strong>
                <small>{text}</small>
              </button>
            ))}
          </div>

          {smtp ? (
            <>
              <div className="chip-group">
                <span className="small muted">Fill in for:</span>
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="chip"
                    onClick={() => {
                      f.set('host', p.host);
                      f.set('port', p.port);
                      f.set('security', p.security);
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="mail__grid">
                <Field label="Mail server (host)" required error={f.errors.host} hint="e.g. smtp.company.com" span={2}>
                  <input {...f.bind('host')} autoComplete="off" spellCheck={false} />
                </Field>
                <Field label="Port" required error={f.errors.port}>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={v.port || ''}
                    onChange={(e) => f.set('port', Number(e.target.value))}
                  />
                </Field>
                <Field label="Encryption" required error={f.errors.security} span={3}>
                  <select value={v.security} onChange={(e) => security(e.target.value as Security)}>
                    <option value="starttls">STARTTLS (usual port 587)</option>
                    <option value="ssl">SSL/TLS (usual port 465)</option>
                    <option value="none">None (relay inside the company network, usual port 25)</option>
                  </select>
                </Field>
              </div>
              <div className="mail__grid mail__grid--2">
                <Field label="Username" error={f.errors.username} hint="Empty for a relay without sign-in">
                  <input {...f.bind('username')} autoComplete="off" spellCheck={false} />
                </Field>
                <Field
                  label="Password"
                  error={f.errors.password}
                  hint={
                    state.password_set ? 'Saved. Leave empty to keep it.' : 'Stored encrypted; nobody can read it here.'
                  }
                >
                  <input
                    type="password"
                    {...f.bind('password')}
                    autoComplete="new-password"
                    placeholder={state.password_set ? '••••••••' : ''}
                  />
                </Field>
              </div>
              {v.host.endsWith('office365.com') && (
                <div className="alert alert--info small">
                  Microsoft is switching off password sign-in for SMTP by default. If the test says that basic
                  authentication is disabled, use <strong>Microsoft 365 app</strong>.
                </div>
              )}
              {state.on_render && Number(v.port) === 25 && (
                <div className="alert alert--warn small">This application runs on Render, which blocks port 25.</div>
              )}
            </>
          ) : (
            <>
              <div className="mail__grid mail__grid--2">
                <Field label="Directory (tenant) ID" required error={f.errors.tenant_id}>
                  <input {...f.bind('tenant_id')} className="mono" autoComplete="off" spellCheck={false} />
                </Field>
                <Field label="Application (client) ID" required error={f.errors.client_id}>
                  <input {...f.bind('client_id')} className="mono" autoComplete="off" spellCheck={false} />
                </Field>
                <Field
                  label="Client secret (value)"
                  required
                  error={f.errors.client_secret}
                  span={2}
                  hint={
                    state.client_secret_set
                      ? 'Saved. Leave empty to keep it.'
                      : 'The Value of the secret, not its Secret ID. Stored encrypted; nobody can read it here.'
                  }
                >
                  <input
                    type="password"
                    {...f.bind('client_secret')}
                    autoComplete="new-password"
                    placeholder={state.client_secret_set ? '••••••••' : ''}
                  />
                </Field>
              </div>
              <details className="small mail__help">
                <summary>What to ask the Microsoft 365 administrator</summary>
                <ol>
                  <li>Create an app registration in Microsoft Entra and copy its two IDs from the Overview page.</li>
                  <li>
                    Under API permissions add Microsoft Graph → Application permissions → <code>Mail.Send</code> and
                    grant admin consent.
                  </li>
                  <li>
                    Under Certificates &amp; secrets create a client secret and copy its Value. Note when it expires.
                  </li>
                  <li>
                    Limit the app to the one sender mailbox (RBAC for Applications in Exchange Online). Without it, the
                    app may send as every mailbox of the company.
                  </li>
                </ol>
              </details>
            </>
          )}

          <h3>2 · The sender</h3>
          <div className="mail__grid mail__grid--2">
            <Field
              label="Sender address"
              required
              error={f.errors.from_address}
              hint={smtp ? 'Usually the address of the account above' : 'A user or shared mailbox in Exchange Online'}
            >
              <input type="email" {...f.bind('from_address')} autoComplete="off" />
            </Field>
            <Field label="Sender name" error={f.errors.from_name}>
              <input {...f.bind('from_name')} maxLength={100} />
            </Field>
            <Field label="Replies go to" error={f.errors.reply_to} hint="Optional, e.g. the support address">
              <input type="email" {...f.bind('reply_to')} autoComplete="off" />
            </Field>
            <Field label="Address of the application" error={f.errors.app_url} hint="For the links in the messages">
              <input type="url" {...f.bind('app_url')} />
            </Field>
          </div>
        </section>

        <section className="card settings-card mail__test">
          <h3>3 · Test it</h3>
          <p className="small muted">
            Uses what is in the form now, also before you save. Nothing is switched on by a test.
          </p>
          <button
            className="btn btn--ghost"
            disabled={test.isPending}
            aria-busy={test.isPending && !test.variables}
            onClick={() => runTest('')}
          >
            <PlugZap size={15} /> Check the connection
          </button>
          <div className="mail__send">
            <Field label="Send a test e-mail to" error={f.errors.to}>
              <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" />
            </Field>
            <button
              className="btn btn--primary"
              disabled={test.isPending || !to.trim()}
              aria-busy={test.isPending && !!test.variables}
              onClick={() => runTest(to.trim())}
            >
              <Send size={15} /> Send test
            </button>
          </div>
          {test.isPending && (
            <JobProgress
              title="Talking to the mail server"
              note="This can take up to a minute when the server does not answer."
            />
          )}
          {result && <Result r={result} changed={resultFor !== tested} />}
        </section>
      </div>

      <section className="card settings-card">
        <h3>4 · Who gets a message, and when</h3>
        <div className="mail__events">
          {state.events.map((e) => (
            <Toggle
              key={e.id}
              checked={!!v.events[e.id]}
              onChange={(x) => f.set('events', { ...v.events, [e.id]: x })}
              title={`${e.role}: ${e.label.charAt(0).toLowerCase()}${e.label.slice(1)}`}
            >
              {e.hint}
            </Toggle>
          ))}
        </div>
        {missing.length > 0 ? (
          <div className="alert alert--warn small">
            <span>
              <strong>
                {missing.length} of {state.recipients.active} active users have no e-mail address
              </strong>{' '}
              and get no message: {missing.slice(0, 8).join(', ')}
              {missing.length > 8 && ` and ${missing.length - 8} more`}. Add it on Users &amp; access.
            </span>
          </div>
        ) : (
          <p className="small muted">All {state.recipients.active} active users have an e-mail address.</p>
        )}
      </section>

      <MessageLog />
    </div>
  );
}

function TestBadge({ last }: { last: State['last_test'] }) {
  if (!last) return <Badge tone="warn">Saved settings not tested</Badge>;
  return (
    <span title={`${fmtDateTime(last.at)} by ${last.by}${last.problem ? ` — ${last.problem}` : ''}`}>
      <Badge tone={last.ok ? 'ok' : 'bad'}>{last.ok ? 'Tested, works' : 'Last test failed'}</Badge>
    </span>
  );
}

function Result({ r, changed }: { r: TestResult; changed: boolean }) {
  const report = [
    ...r.steps.map((s) => `${s.status.toUpperCase()}  ${s.label}: ${s.detail} (${s.ms} ms)`),
    ...(r.ok ? [] : [`Problem: ${r.problem}`, `Advice: ${r.advice}`, `Server answer: ${r.answer || '-'}`]),
  ].join('\n');
  return (
    <div className="mail__result" role="status">
      {changed && <p className="small muted">You changed the settings after this test. Test again.</p>}
      <ol>
        {r.steps.map((s) => {
          const Icon = STEP_ICON[s.status];
          return (
            <li key={s.label} className={`is-${s.status}`}>
              <Icon size={17} aria-hidden />
              <span>
                <strong>{s.label}</strong>
                <span className="small muted">{s.detail}</span>
              </span>
              <small className="muted">{s.ms} ms</small>
            </li>
          );
        })}
      </ol>
      {r.ok ? (
        <div className="alert alert--ok small">
          <MailCheck size={16} />
          {r.to
            ? `Accepted for ${r.to}. Check that it arrives, also in the junk folder.`
            : 'The connection works. Send a test e-mail to check the sender and the delivery.'}
        </div>
      ) : (
        <div className="mail__problem">
          <strong>{r.problem}</strong>
          {r.advice && <p>{r.advice}</p>}
          {r.answer && (
            <>
              <small className="muted">Answer of the server</small>
              <code>{r.answer}</code>
            </>
          )}
          <button className="btn btn--sm btn--ghost" onClick={() => void copyText(report, 'Test report')}>
            <Copy size={13} /> Copy the report for IT
          </button>
        </div>
      )}
    </div>
  );
}

const MESSAGES: Column<LogRow>[] = [
  { id: 'time', label: 'Time', first: 'desc', sort: (m) => m.created_at },
  { id: 'to', label: 'To', sort: (m) => m.to },
  { id: 'message', label: 'Message', sort: (m) => m.subject },
  { id: 'result', label: 'Result', sort: (m) => m.status_label },
  { id: 'actions', label: '' },
];

function MessageLog() {
  const q = useApi<LogRow[]>(LOG, '/notifications/email/log/');
  const again = useAction((m: LogRow) => api.post<LogRow>(`/notifications/email/log/${m.id}/again/`, {}), [LOG], {
    done: (r) => (r.status === 'sent' ? { title: 'E-mail sent', text: `The message to ${r.to} is on its way.` } : null),
    failed: 'The e-mail was not sent',
  });
  const rows = q.data ?? [];
  const table = useTable('messages', rows, MESSAGES);
  return (
    <section className="card settings-card">
      <div className="mail__log-head">
        <h3>Last messages</h3>
        <button
          className="btn btn--sm btn--ghost"
          disabled={q.isFetching}
          aria-busy={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RotateCcw size={13} /> Refresh
        </button>
      </div>
      <ErrorBox error={q.error} />
      {!rows.length ? (
        <p className="small muted">No notification has been sent yet. Test messages are not listed here.</p>
      ) : (
        <div className="table-scroll">
          <DataTable table={table} className="mail__log">
            <tbody>
              {table.rows.map((m) => (
                <tr key={m.id}>
                  <td className="nowrap">{fmtDateTime(m.created_at)}</td>
                  <td>{m.to}</td>
                  <td>
                    {m.subject}
                    {m.error && <div className="small field__error">{m.error}</div>}
                  </td>
                  <td>
                    <Badge tone={LOG_TONE[m.status]}>{m.status_label}</Badge>
                  </td>
                  <td>
                    {m.status === 'failed' && (
                      <button
                        className="btn btn--sm"
                        disabled={again.isPending}
                        onClick={() =>
                          again.mutate(m, {
                            onSuccess: (r) =>
                              r.status === 'failed' &&
                              notify.warn({ key: 'email-again', title: 'Still not sent', text: r.error }),
                          })
                        }
                      >
                        <Send size={13} /> Send again
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      )}
    </section>
  );
}
