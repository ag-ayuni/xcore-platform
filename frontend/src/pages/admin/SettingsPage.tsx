import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookCheck,
  Building,
  CheckCircle2,
  Code2,
  Info,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useSettings, useSystemInfo } from '@/api/hooks';
import type { ApprovalLevel, ChangeClass, SystemSettings } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { FormErrorSummary, serverFieldErrors } from '@/components/form';
import { Empty, ErrorBox, PageHeader, Spinner, Tabs } from '@/components/ui';

const LEVELS: { id: ApprovalLevel; label: string; hint: string }[] = [
  { id: 'sub_function', label: 'Sub-function approver', hint: 'Approver grant on the process’s sub-function (L2)' },
  { id: 'function', label: 'Function approver', hint: 'Approver grant on the process’s function (L1)' },
  { id: 'all', label: 'Global approver', hint: 'Approver grant on the whole library' },
];
const CODE_LEVELS = [
  { key: 'function', label: 'Function (L1)', sample: 'FIN' },
  { key: 'sub_function', label: 'Sub-function (L2)', sample: 'ACM' },
  { key: 'process', label: 'Process (L3)', sample: 'ACM-FIN-13-066' },
];
type TabId = 'org' | 'approvals' | 'modelling' | 'standard' | 'codes' | 'system';
const CLASSES: { id: ChangeClass; title: string; who: string }[] = [
  { id: 'editorial', title: 'Editorial', who: 'Spelling, formatting — process SME' },
  { id: 'minor', title: 'Minor', who: 'Attribute value, task wording — process owner' },
  { id: 'major', title: 'Major', who: 'New activity, changed role or control — owner and SME' },
  { id: 'structural', title: 'Structural', who: 'Split, merge, new or retired L3 — group leader / head of department' },
];

function Toggle({
  checked,
  onChange,
  title,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  children?: ReactNode;
}) {
  return (
    <label className="toggle-row">
      <span className={`switch ${checked ? 'is-on' : ''}`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <i />
      </span>
      <span>
        <strong>{title}</strong>
        {children && <span className="small muted">{children}</span>}
      </span>
    </label>
  );
}

function regexOk(src: string, sample: string): boolean | null {
  try {
    return new RegExp(`^(?:${src})$`).test(sample);
  } catch {
    return null;
  }
}

export default function SettingsPage() {
  const { user } = useAuth();
  const q = useSettings();
  const info = useSystemInfo(!!user?.is_admin);
  const [tab, setTab] = useState<TabId>('org');
  const [s, setS] = useState<SystemSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [samples, setSamples] = useState<Record<string, string>>(
    Object.fromEntries(CODE_LEVELS.map((c) => [c.key, c.sample])),
  );
  useEffect(() => {
    if (q.data && !s) setS(structuredClone(q.data.settings));
  }, [q.data, s]);

  const save = useAction(
    (body: SystemSettings) => api.put('/settings/', { settings: body }),
    [['settings'], ['overview']],
  );
  if (!user?.is_admin) return <Empty>Only administrators change system settings.</Empty>;
  if (q.isLoading || !s) return <Spinner />;

  const dirty = JSON.stringify(s) !== JSON.stringify(q.data?.settings);
  const errs = serverFieldErrors(save.error);
  const up = <K extends keyof SystemSettings>(k: K, patch: Partial<SystemSettings[K]>) => {
    setSaved(false);
    setS((prev) => (prev ? { ...prev, [k]: { ...prev[k], ...patch } } : prev));
  };
  const chain = s.approvals.chain;
  const move = (i: number, d: -1 | 1) => {
    const next = [...chain];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    up('approvals', { chain: next });
  };

  return (
    <>
      <PageHeader
        help="settings"
        eyebrow="Administration"
        title="System settings"
        subtitle="How the platform behaves for everyone: organization identity, the approval chain, modelling rules and code formats."
        actions={
          <>
            <button
              className="btn btn--ghost"
              disabled={!dirty}
              onClick={() => setS(structuredClone(q.data!.settings))}
            >
              <RotateCcw size={15} /> Discard
            </button>
            <button
              className="btn btn--primary"
              disabled={!dirty || save.isPending}
              onClick={() => save.mutate(s, { onSuccess: () => setSaved(true) })}
            >
              <Save size={15} /> {save.isPending ? 'Saving…' : 'Save settings'}
            </button>
          </>
        }
      />
      {saved && !dirty && (
        <div className="alert alert--ok small" role="status">
          <CheckCircle2 size={15} /> Settings saved — they apply immediately.
        </div>
      )}
      {dirty && <div className="alert alert--info small">You have unsaved changes.</div>}
      <FormErrorSummary count={Object.keys(errs).length} error={save.error} />
      {Object.entries(errs).map(([k, v]) => (
        <div key={k} className="small field__error">
          {k}: {v}
        </div>
      ))}

      <Tabs
        tabs={[
          { id: 'org', label: 'Organization', icon: <Building size={15} /> },
          { id: 'approvals', label: 'Approvals', icon: <ShieldCheck size={15} /> },
          { id: 'modelling', label: 'Modelling rules', icon: <Workflow size={15} /> },
          { id: 'standard', label: 'Modelling standard', icon: <BookCheck size={15} /> },
          { id: 'codes', label: 'Code formats', icon: <Code2 size={15} /> },
          { id: 'system', label: 'System information', icon: <Info size={15} /> },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'org' && (
        <section className="card settings-card">
          <div className="form-grid">
            {(
              [
                ['name', 'Organization name', 'Shown on the overview and in the footer'],
                ['short_name', 'Short name', 'e.g. Al-Ayuni'],
                ['platform_name', 'Platform name', 'e.g. X-Core Process Hub'],
                ['tagline', 'Tagline', 'Shown under the X-Core brand'],
                ['support_email', 'Support e-mail', 'Where users ask for access'],
              ] as const
            ).map(([k, label, hint]) => (
              <label key={k} className={`field ${errs[`organization.${k}`] ? 'field--error' : ''}`}>
                <span>{label}</span>
                <input
                  value={s.organization[k]}
                  maxLength={150}
                  onChange={(e) => up('organization', { [k]: e.target.value })}
                />
                <small className="field__hint">{hint}</small>
              </label>
            ))}
          </div>
        </section>
      )}

      {tab === 'approvals' && (
        <div className="grid grid--2">
          <section className="card settings-card">
            <h3>Approval chain</h3>
            <p className="small muted">
              The ordered steps every As-Is / To-Be submission passes. Each step is decided by a user with the Approver
              role exactly on that level of the process’s branch.
            </p>
            <ol className="chain-builder">
              {chain.map((lvl, i) => {
                const meta = LEVELS.find((l) => l.id === lvl)!;
                return (
                  <li key={lvl}>
                    <span className="chain-builder__n">{i + 1}</span>
                    <div>
                      <strong>{meta.label}</strong>
                      <span className="small muted">{meta.hint}</span>
                    </div>
                    <button
                      className="icon-btn icon-btn--sm"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      aria-label="Move up"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      className="icon-btn icon-btn--sm"
                      disabled={i === chain.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label="Move down"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      className="icon-btn icon-btn--sm"
                      disabled={chain.length === 1}
                      onClick={() => up('approvals', { chain: chain.filter((x) => x !== lvl) })}
                      aria-label="Remove step"
                    >
                      <X size={14} />
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="chip-group">
              {LEVELS.filter((l) => !chain.includes(l.id)).map((l) => (
                <button key={l.id} className="chip" onClick={() => up('approvals', { chain: [...chain, l.id] })}>
                  <Plus size={12} /> {l.label}
                </button>
              ))}
            </div>
            <div className="chain-preview small">
              Modeler submits → {chain.map((c) => LEVELS.find((l) => l.id === c)!.label).join(' → ')} → Approved
            </div>
          </section>
          <section className="card settings-card">
            <h3>Rules</h3>
            <Toggle
              checked={s.approvals.skip_levels_without_approver}
              onChange={(v) => up('approvals', { skip_levels_without_approver: v })}
              title="Skip levels without an approver"
            >
              Otherwise a submission is blocked until an administrator grants an approver at that level.
            </Toggle>
            <Toggle
              checked={s.approvals.global_approvers_can_act_on_any_step}
              onChange={(v) => up('approvals', { global_approvers_can_act_on_any_step: v })}
              title="Global approvers can decide any step"
            >
              Approvers on the whole library can stand in for any level.
            </Toggle>
            <Toggle
              checked={s.approvals.distinct_approver_per_step}
              onChange={(v) => up('approvals', { distinct_approver_per_step: v })}
              title="A different person for each step"
            />
            <Toggle
              checked={s.approvals.require_comment_on_approval}
              onChange={(v) => up('approvals', { require_comment_on_approval: v })}
              title="Require a note when approving"
            >
              A note is always required to reject.
            </Toggle>
            <label
              className={`field ${errs['approvals.overdue_after_days'] ? 'field--error' : ''}`}
              style={{ maxWidth: 260 }}
            >
              <span>Overdue after (days)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={s.approvals.overdue_after_days}
                onChange={(e) => up('approvals', { overdue_after_days: Number(e.target.value) })}
              />
            </label>
          </section>
        </div>
      )}

      {tab === 'approvals' && (
        <section className="card settings-card" style={{ marginTop: 16 }}>
          <h3>Change classes</h3>
          <p className="small muted">
            Lifecycle and change control: the modeler picks a class when submitting; each class uses its own chain.
            Leave a class empty to use the approval chain above.
          </p>
          <table className="table class-table">
            <thead>
              <tr>
                <th>Class</th>
                {LEVELS.map((l) => (
                  <th key={l.id}>{l.label}</th>
                ))}
                <th>Default</th>
              </tr>
            </thead>
            <tbody>
              {CLASSES.map((c) => {
                const list = s.approvals.class_chains?.[c.id] ?? [];
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.title}</strong>
                      <div className="small muted">{c.who}</div>
                    </td>
                    {LEVELS.map((l) => (
                      <td key={l.id}>
                        <input
                          type="checkbox"
                          aria-label={`${c.title}: ${l.label}`}
                          checked={list.includes(l.id)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...list, l.id] : list.filter((x) => x !== l.id);
                            const ordered = LEVELS.map((x) => x.id).filter((x) => next.includes(x));
                            up('approvals', { class_chains: { ...s.approvals.class_chains, [c.id]: ordered } });
                          }}
                        />
                      </td>
                    ))}
                    <td>
                      <input
                        type="radio"
                        name="default-class"
                        aria-label={`Default class ${c.title}`}
                        checked={s.approvals.default_change_class === c.id}
                        onChange={() => up('approvals', { default_change_class: c.id })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'standard' && (
        <section className="card settings-card">
          <p className="small muted">
            Thresholds of the process, activity and task checks shown on each process’s Quality tab and applied when a
            version is submitted.
          </p>
          <Toggle
            checked={s.standard.enforce_on_submit}
            onChange={(v) => up('standard', { enforce_on_submit: v })}
            title="Block submission while a required check fails"
          >
            Advice-level checks never block.
          </Toggle>
          <Toggle
            checked={s.standard.require_kpi}
            onChange={(v) => up('standard', { require_kpi: v })}
            title="Every L3 needs at least one KPI (with target and data source)"
          />
          <Toggle
            checked={s.standard.require_sla}
            onChange={(v) => up('standard', { require_sla: v })}
            title="Every L3 needs at least one SLA"
          />
          <Toggle
            checked={s.standard.require_tasks_for_every_activity}
            onChange={(v) => up('standard', { require_tasks_for_every_activity: v })}
            title="Every L4 activity must be detailed into L5 tasks before submission"
          />
          <div className="std-grid">
            {(
              [
                ['l3_name_min_words', 'L3 name — min words'],
                ['l3_name_max_words', 'L3 name — max words'],
                ['activities_min', 'Activities per L3 — min'],
                ['activities_max', 'Activities per L3 — max'],
                ['tasks_max_per_activity', 'Tasks per activity — max'],
                ['task_max_words', 'Task description — max words'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className={`field ${errs[`standard.${k}`] ? 'field--error' : ''}`}>
                <span>{label}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={s.standard[k]}
                  onChange={(e) => up('standard', { [k]: Number(e.target.value) })}
                />
                {errs[`standard.${k}`] && <small className="field__error">{errs[`standard.${k}`]}</small>}
              </label>
            ))}
          </div>
          <label className="field">
            <span>Approved verbs (comma-separated)</span>
            <textarea
              rows={4}
              value={s.standard.approved_verbs}
              onChange={(e) => up('standard', { approved_verbs: e.target.value })}
            />
            <small className="field__hint">
              L3 names, L4 activity names and L5 tasks should start with one of these.
            </small>
          </label>
          <label className="field">
            <span>Words a task must not start with</span>
            <input
              value={s.standard.forbidden_task_starts}
              onChange={(e) => up('standard', { forbidden_task_starts: e.target.value })}
            />
            <small className="field__hint">Describe the work, not the screen (e.g. Click, Scroll).</small>
          </label>
        </section>
      )}

      {tab === 'modelling' && (
        <section className="card settings-card">
          <Toggle
            checked={s.modelling.require_complete_main_data_to_submit}
            onChange={(v) => up('modelling', { require_complete_main_data_to_submit: v })}
            title="Complete main data before submitting"
          >
            Every required field of the process profile must be filled (owner, SME, trigger, outcome, KPIs, entities,
            domains, systems, automation level and the ten scores …).
          </Toggle>
          <Toggle
            checked={s.modelling.require_as_is_before_to_be}
            onChange={(v) => up('modelling', { require_as_is_before_to_be: v })}
            title="Approve the As-Is before a To-Be"
          >
            A To-Be can be submitted only when the process has an approved As-Is.
          </Toggle>
          <Toggle
            checked={s.modelling.allow_modelers_to_delete}
            onChange={(v) => up('modelling', { allow_modelers_to_delete: v })}
            title="Modelers may delete empty nodes in their scope"
          >
            Off: only administrators delete.
          </Toggle>
          <label
            className={`field ${errs['modelling.default_review_months'] ? 'field--error' : ''}`}
            style={{ maxWidth: 260 }}
          >
            <span>Default review cycle (months)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={s.modelling.default_review_months}
              onChange={(e) => up('modelling', { default_review_months: Number(e.target.value) })}
            />
          </label>
        </section>
      )}

      {tab === 'codes' && (
        <section className="card settings-card">
          <p className="small muted">
            Regular expressions that new node codes must match (existing codes are not changed). Try a sample on the
            right.
          </p>
          <table className="table codes-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>Pattern</th>
                <th>Hint shown to users</th>
                <th>Test</th>
              </tr>
            </thead>
            <tbody>
              {CODE_LEVELS.map((c) => {
                const ok = regexOk(s.codes[c.key], samples[c.key]);
                return (
                  <tr key={c.key}>
                    <td>
                      <strong>{c.label}</strong>
                    </td>
                    <td>
                      <input
                        className="mono"
                        value={s.codes[c.key]}
                        aria-invalid={ok === null || undefined}
                        onChange={(e) => up('codes', { [c.key]: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        value={s.codes[`${c.key}_hint`]}
                        onChange={(e) => up('codes', { [`${c.key}_hint`]: e.target.value })}
                      />
                    </td>
                    <td>
                      <div className="code-test">
                        <input
                          className="mono"
                          value={samples[c.key]}
                          onChange={(e) => setSamples({ ...samples, [c.key]: e.target.value })}
                        />
                        {ok === null ? (
                          <span className="q-bad">invalid pattern</span>
                        ) : ok ? (
                          <CheckCircle2 size={16} className="q-ok" />
                        ) : (
                          <XCircle size={16} className="q-bad" />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'system' && (
        <section className="card settings-card">
          <ErrorBox error={info.error} />
          {info.data && (
            <div className="sysinfo">
              {(
                [
                  ['Version', `v${info.data.version}`],
                  ['Framework', `Django ${info.data.django}`],
                  ['Database', info.data.database],
                  ['Debug mode', info.data.debug ? 'ON — not for production' : 'off'],
                  ['Session length', `${info.data.session_hours} h`],
                  ['Minimum password length', String(info.data.password_min_length ?? '—')],
                  [
                    'Sign-in lockout',
                    `${info.data.lockout.failures} failures → ${info.data.lockout.cool_off_minutes} min`,
                  ],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="sysinfo__row">
                  <span>{k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
              <h4>Content</h4>
              <div className="stats">
                {Object.entries(info.data.counts).map(([k, v]) => (
                  <div key={k} className="stat">
                    <div className="stat__value">{v}</div>
                    <div className="stat__label">{k.replace('_', ' ')}</div>
                  </div>
                ))}
              </div>
              <p className="small muted">
                Security settings (session, password policy, lockout) come from environment variables — see SECURITY.md.
              </p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
