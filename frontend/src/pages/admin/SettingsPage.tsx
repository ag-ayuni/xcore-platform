import { useEffect, useState } from 'react';
import {
  BookCheck,
  Building,
  CheckCircle2,
  Code2,
  FileText,
  Info,
  Mail,
  RotateCcw,
  Save,
  ShieldCheck,
  Workflow,
  XCircle,
} from 'lucide-react';

import { useSearchParams } from 'react-router-dom';

import { api } from '@/api/client';
import { confirmAction, notify } from '@/lib/feedback';
import { useAction, useSettings, useSystemInfo } from '@/api/hooks';
import type { ChangeClass, SystemSettings } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { FormErrorSummary, serverFieldErrors, Toggle } from '@/components/form';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Empty, ErrorBox, PageHeader, Tabs } from '@/components/ui';
import { PROJECT_STAGES } from '@/lib/stages';

import DocumentSettings from './DocumentSettings';
import EmailSettings from './EmailSettings';
import WorkflowSettings from './WorkflowSettings';

const CODE_LEVELS = [
  { key: 'function', label: 'Function (L1)', sample: 'FIN' },
  { key: 'sub_function', label: 'Sub-function (L2)', sample: 'ACM' },
  { key: 'process', label: 'Process (L3)', sample: 'ACM-FIN-13-066' },
];
const TAB_IDS = ['org', 'approvals', 'documents', 'email', 'modelling', 'standard', 'codes', 'system'] as const;
type TabId = (typeof TAB_IDS)[number];
const CLASSES: { id: ChangeClass; title: string; who: string }[] = [
  { id: 'editorial', title: 'Editorial', who: 'Spelling, formatting — process SME' },
  { id: 'minor', title: 'Minor', who: 'Attribute value, task wording — process owner' },
  { id: 'major', title: 'Major', who: 'New activity, changed role or control — owner and SME' },
  { id: 'structural', title: 'Structural', who: 'Split, merge, new or retired L3 — group leader / head of department' },
];

function regexOk(src: string, sample: string): boolean | null {
  try {
    return new RegExp(`^(?:${src})$`).test(sample);
  } catch {
    return null;
  }
}

/** A form with a row for each level: the borders move, nothing sorts. */
const CODE_COLUMNS: Column<(typeof CODE_LEVELS)[number]>[] = [
  { id: 'level', label: 'Level' },
  { id: 'pattern', label: 'Pattern' },
  { id: 'hint', label: 'Hint shown to users' },
  { id: 'test', label: 'Test' },
];

export default function SettingsPage() {
  const codes = useTable('code-formats', CODE_LEVELS, CODE_COLUMNS);
  const { user } = useAuth();
  const [params] = useSearchParams();
  const q = useSettings();
  const info = useSystemInfo(!!user?.is_admin);
  const [tab, setTab] = useState<TabId>(TAB_IDS.find((t) => t === params.get('tab')) ?? 'org');
  const [s, setS] = useState<SystemSettings | null>(null);
  const [samples, setSamples] = useState<Record<string, string>>(
    Object.fromEntries(CODE_LEVELS.map((c) => [c.key, c.sample])),
  );
  useEffect(() => {
    if (q.data && !s) setS(structuredClone(q.data.settings));
  }, [q.data, s]);

  const save = useAction(
    (body: SystemSettings) => api.put('/settings/', { settings: body }),
    [['settings'], ['overview']],
    {
      done: { title: 'Settings saved', text: 'They apply to everyone at once.' },
      failed: 'The settings were not saved',
    },
  );
  if (!user?.is_admin) return <Empty>Only administrators change system settings.</Empty>;
  if (q.error && !s) return <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />;
  if (q.isLoading || !s) return <Loading shape="settings" label="Loading the settings…" />;

  const dirty = JSON.stringify(s) !== JSON.stringify(q.data?.settings);
  const errs = serverFieldErrors(save.error);
  const up = <K extends keyof SystemSettings>(k: K, patch: Partial<SystemSettings[K]>) => {
    setS((prev) => (prev ? { ...prev, [k]: { ...prev[k], ...patch } } : prev));
  };
  const discard = async () => {
    const yes = await confirmAction({
      tone: 'danger',
      title: 'Discard your changes?',
      text: 'The settings on this page go back to what was last saved.',
      confirm: 'Discard changes',
      cancel: 'Keep editing',
    });
    if (!yes) return;
    save.reset();
    setS(structuredClone(q.data!.settings));
    notify.info({ title: 'Changes discarded', text: 'You see the saved settings again.' });
  };
  return (
    <>
      <PageHeader
        help="settings"
        eyebrow="System administration"
        title="System Settings"
        subtitle="How the platform behaves for everyone: organization identity, approval workflows, documents, modelling rules and code formats."
        actions={
          tab !== 'email' && (
            <>
              <button className="btn btn--ghost" disabled={!dirty} onClick={() => void discard()}>
                <RotateCcw size={15} /> Discard
              </button>
              <button
                className="btn btn--primary"
                disabled={!dirty || save.isPending}
                aria-busy={save.isPending}
                onClick={() => save.mutate(s)}
              >
                <Save size={15} /> {save.isPending ? 'Saving…' : 'Save settings'}
              </button>
            </>
          )
        }
      />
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
          { id: 'documents', label: 'SOP templates', icon: <FileText size={15} /> },
          { id: 'email', label: 'E-mail', icon: <Mail size={15} /> },
          { id: 'modelling', label: 'Modelling rules', icon: <Workflow size={15} /> },
          { id: 'standard', label: 'Modelling standard', icon: <BookCheck size={15} /> },
          { id: 'codes', label: 'Code formats', icon: <Code2 size={15} /> },
          { id: 'system', label: 'System information', icon: <Info size={15} /> },
        ]}
        value={tab}
        onChange={setTab}
      />

      {/* saved with its own button; stays mounted so that switching tabs keeps what was typed */}
      <div hidden={tab !== 'email'}>
        <EmailSettings />
      </div>

      {tab === 'org' && (
        <>
          <section className="card settings-card">
            <h3>Project stage</h3>
            <p className="small muted">Shown to everyone in the header of every page, next to the platform name.</p>
            <div className="stage-grid" role="radiogroup" aria-label="Project stage">
              {PROJECT_STAGES.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={s.organization.stage === x.id}
                  className={`stage-card ${s.organization.stage === x.id ? 'is-on' : ''}`}
                  onClick={() => up('organization', { stage: x.id })}
                >
                  <span className={`stage stage--${x.id}`}>
                    <i aria-hidden="true" />
                    {x.label}
                  </span>
                  <small>{x.hint}</small>
                </button>
              ))}
            </div>
          </section>
          <section className="card settings-card">
            <h3>Names and contact</h3>
            <div className="form-grid">
              {(
                [
                  ['name', 'Organization name', 'Shown on the overview and in the footer'],
                  ['short_name', 'Short name', 'e.g. Al-Ayuni'],
                  ['platform_name', 'Platform name', 'e.g. Business Process Hub'],
                  ['tagline', 'Tagline', 'Shown under the platform name in the menu'],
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
        </>
      )}

      {tab === 'approvals' && (
        <>
          <WorkflowSettings />
          <section className="card settings-card">
            <h3>Rules for every workflow</h3>
            <Toggle
              checked={s.approvals.submitter_may_choose}
              onChange={(v) => up('approvals', { submitter_may_choose: v })}
              title="The submitter can choose the workflow"
            >
              When several workflows fit. Otherwise the proposed one is used.
            </Toggle>
            <Toggle
              checked={s.approvals.skip_levels_without_approver}
              onChange={(v) => up('approvals', { skip_levels_without_approver: v })}
              title="Skip steps without an approver"
            >
              Otherwise a submission is blocked until an administrator names an approver for that step.
            </Toggle>
            <Toggle
              checked={s.approvals.global_approvers_can_act_on_any_step}
              onChange={(v) => up('approvals', { global_approvers_can_act_on_any_step: v })}
              title="Global approvers can decide any step"
            >
              Approvers on the whole library, and administrators, can stand in on any step.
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
              style={{ maxWidth: 420 }}
            >
              <span>Overdue after (days), when a step has no time of its own</span>
              <input
                type="number"
                min={1}
                max={90}
                value={s.approvals.overdue_after_days}
                onChange={(e) => up('approvals', { overdue_after_days: Number(e.target.value) })}
              />
            </label>
            <label className="field" style={{ maxWidth: 420 }}>
              <span>Change class proposed when submitting</span>
              <select
                value={s.approvals.default_change_class}
                onChange={(e) => up('approvals', { default_change_class: e.target.value as ChangeClass })}
              >
                {CLASSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}: {c.who}
                  </option>
                ))}
              </select>
            </label>
          </section>
        </>
      )}

      {tab === 'documents' && <DocumentSettings docs={s.documents} onChange={(p) => up('documents', p)} />}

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
          <DataTable table={codes} className="codes-table">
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
          </DataTable>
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
