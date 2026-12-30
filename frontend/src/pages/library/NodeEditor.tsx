import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Plus, Save } from 'lucide-react';

import { api } from '@/api/client';
import {
  useAction,
  useJobFamilies,
  useL3Template,
  useReferenceNames,
  useSettings,
  useSubJobFamilies,
  useTree,
} from '@/api/hooks';
import type { ProcessNode, TreeNode } from '@/api/types';
import {
  Field,
  FormErrorSummary,
  FormSection,
  maxLen,
  minLen,
  pattern,
  range,
  required,
  useForm,
  type Rules,
} from '@/components/form';
import { HelpLink } from '@/components/HelpLink';
import { MultiSelect } from '@/components/MultiSelect';
import { Modal } from '@/components/ui';
import { shown } from '@/lib/codes';

import { MissingFields, ScoreEditor } from './finalL3';
import { AUTOMATION_LEVELS, FREQUENCIES, LOCATIONS, computePriority, useCriteria, useL3Labels } from './finalL3Data';
import { suggestCode } from './codes';
import { LEVEL_META } from './ProcessTree';
import { MeasuresPanel } from './StandardTabs';

/** The sections of the process profile. */
type SectionId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
const SECTIONS: { id: SectionId; title: string; hint: string }[] = [
  { id: 'A', title: 'Identity', hint: 'ID, name, purpose, scope' },
  { id: 'B', title: 'Boundaries', hint: 'Trigger, outcome, previous / next' },
  { id: 'C', title: 'Ownership', hint: 'SME, owner, job family' },
  { id: 'D', title: 'Performance', hint: 'KPIs, SLA, frequency, volume' },
  { id: 'E', title: 'Applicability', hint: 'Entities, domains, projects, location' },
  { id: 'F', title: 'Systems', hint: 'Executing systems, automation' },
  { id: 'G', title: 'Prioritization', hint: 'Ten criteria, 1–5' },
  { id: 'H', title: 'Governance', hint: 'State, version, status' },
];
const SECTION_FIELDS: Record<SectionId, string[]> = {
  A: ['code', 'name', 'description', 'scope_exclusion'],
  B: ['start_trigger', 'outcome', 'previous_input', 'previous_note', 'next_processes', 'next_note', 'to_be_activities'],
  C: ['sme', 'owner', 'job_family', 'sub_job_family'],
  D: ['kpi_lines', 'sla_lines', 'frequency', 'volume'],
  E: ['entities', 'domains', 'max_level', 'in_projects', 'delivery_location', 'policies'],
  F: ['systems', 'automation_level'],
  G: ['scores'],
  H: ['status'],
};
const LEVEL_KEY: Record<number, string> = { 1: 'function', 2: 'sub_function', 3: 'process' };
const EXAMPLE: Record<number, string> = { 1: 'FIN', 2: 'ACM', 3: 'ACM-FIN-13-066' };

function safeRe(src: string | undefined): RegExp {
  try {
    return new RegExp(`^(?:${src ?? '.+'})$`);
  } catch {
    return /^.+$/;
  }
}
const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
const KPI_RE = /^(.*?)\s*(<=|>=|≤|≥|<|>|=)\s*(.+)$/;

type Values = {
  code: string;
  name: string;
  description: string;
  scope_exclusion: string;
  owner: string;
  status: string;
  number: string;
  start_trigger: string;
  outcome: string;
  previous_input: string[];
  previous_note: string;
  next_processes: string[];
  next_note: string;
  sme: string;
  job_family: string;
  sub_job_family: string;
  kpi_lines: string;
  sla_lines: string;
  frequency: string;
  volume: string;
  entities: string[];
  domains: string[];
  max_level: string;
  in_projects: '' | 'yes' | 'no';
  to_be_activities: string;
  delivery_location: string;
  policies: string;
  systems: string;
  automation_level: string;
  scores: Record<string, number>;
};

/** Create a function / sub-function / process under `parent`, or edit `node`. */
export function NodeEditor({
  parent,
  node,
  section = 'A',
  onClose,
  onSaved,
}: {
  parent?: TreeNode | null;
  node?: ProcessNode;
  /** the part of the profile to open */
  section?: SectionId;
  onClose: () => void;
  onSaved: (code: string) => void;
}) {
  const creating = !node;
  const level = node ? node.level : (parent?.level ?? 0) + 1;
  const isProcess = level === 3;
  const meta = LEVEL_META[level];
  const jfs = useJobFamilies();
  const sjfs = useSubJobFamilies();
  const tree = useTree();
  const all = useMemo(() => tree.data ?? [], [tree.data]);
  const template = useL3Template().data;
  const defs = useMemo(() => Object.fromEntries((template?.attributes ?? []).map((a) => [a.key, a])), [template]);
  const criteria = useCriteria();
  const labels = useL3Labels();
  const processOptions = useMemo(() => {
    const byId = new Map(all.map((n) => [n.id, n]));
    return all
      .filter((n) => n.level === 3 && n.code !== node?.code)
      .map((n) => {
        const sub = n.parent ? byId.get(n.parent) : undefined;
        return {
          value: n.code,
          label: n.name,
          short: n.code,
          hint: n.code,
          group: sub ? `${sub.code} · ${sub.name}` : undefined,
        };
      })
      .sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.value.localeCompare(b.value));
  }, [all, node?.code]);
  const cfg = useSettings().data?.settings;
  const systemNames = useReferenceNames('system');
  const codes = cfg?.codes as Record<string, string> | undefined;
  const codeRe = safeRe(codes?.[LEVEL_KEY[level]]);
  const codeHint = codes?.[`${LEVEL_KEY[level]}_hint`] ?? '';
  const suggested = creating && isProcess ? suggestCode(parent, all) : '';
  // L2 sub-functions carry the job architecture of the Reference sheet; new processes start with it
  const parentNode = parent ? all.find((n) => n.id === parent.id) : null;
  const [parentJob, setParentJob] = useState<{ job_family: string; sub_job_family: string } | null>(null);
  useEffect(() => {
    if (!creating || !isProcess || !parentNode) return;
    api
      .get<ProcessNode>(`/processes/nodes/${parentNode.code}/`)
      .then((p) => setParentJob({ job_family: p.job_family, sub_job_family: p.sub_job_family }))
      .catch(() => undefined);
  }, [creating, isProcess, parentNode]);

  const rules: Rules<Values> = {
    code: [required('Enter a code.'), pattern(codeRe, `Use ${codeHint}.`)],
    name: isProcess
      ? [required('Enter the standard process name.'), maxLen(200)]
      : [required('Enter a name.'), minLen(3), maxLen(200)],
    description: [maxLen(4000)],
    owner: [maxLen(150)],
    number: level === 1 ? [range(1, 99, 'Function # from 1 to 99.')] : [],
    ...(isProcess
      ? {
          sme: [
            maxLen(250),
            (v, all) =>
              String(v).trim() && String(v).trim().toLowerCase() === all.owner.trim().toLowerCase()
                ? 'The Process SME and the Process Owner must be different people.'
                : null,
          ],
          start_trigger: [maxLen(250)],
          outcome: [maxLen(250)],
          kpi_lines: [
            (v) =>
              lines(String(v)).some((l) => !KPI_RE.test(l))
                ? 'Write each KPI with its target, e.g. Working days from create to accounting <= 5 working days.'
                : null,
          ],
          volume: [maxLen(120)],
        }
      : {}),
  };
  const f = useForm<Values>(
    {
      code: node?.code ?? suggested,
      name: node?.name ?? '',
      description: node?.description ?? '',
      scope_exclusion: node?.scope_exclusion ?? '',
      owner: node?.owner ?? '',
      status: node?.status ?? 'Active',
      number: node?.number ? String(node.number) : '',
      start_trigger: node?.start_trigger ?? '',
      outcome: node?.outcome ?? '',
      previous_input: node?.previous_processes ?? [],
      previous_note: node?.previous_note ?? '',
      next_processes: node?.next_processes ?? [],
      next_note: node?.next_note ?? '',
      sme: node?.sme ?? '',
      job_family: node?.job_family ?? '',
      sub_job_family: node?.sub_job_family ?? '',
      kpi_lines: '',
      sla_lines: '',
      frequency: node?.frequency ?? '',
      volume: node?.volume ?? '',
      entities: node?.entities ?? [],
      domains: node?.domains ?? [],
      max_level: node?.max_level ?? '',
      to_be_activities: node?.to_be_activities ?? '',
      in_projects: node?.in_projects === true ? 'yes' : node?.in_projects === false ? 'no' : '',
      delivery_location: node?.delivery_location ?? '',
      policies: node?.policies ?? '',
      systems: node?.systems ?? '',
      automation_level: node?.automation_level ?? '',
      scores: node?.scores ?? {},
    },
    rules,
  );
  const v = f.values;
  useEffect(() => {
    if (suggested && !v.code) f.set('code', suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);
  useEffect(() => {
    if (parentJob && !v.job_family && !v.sub_job_family) {
      f.set('job_family', parentJob.job_family);
      f.set('sub_job_family', parentJob.sub_job_family);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentJob]);
  const familyCode = (jfs.data ?? []).find((j) => j.name === v.job_family)?.code;
  const sjfOptions = (sjfs.data ?? []).filter((s) => !familyCode || s.job_family === familyCode);
  const prio = computePriority(v.scores, criteria);

  // required fields still empty — saving is allowed; the banner lists them
  const hasKpi = creating ? lines(v.kpi_lines).length > 0 : (node?.counts.measures ?? 0) > 0;
  const mandatory: [SectionId, string, boolean][] = isProcess
    ? [
        ['A', 'Description / Purpose', !!v.description.trim()],
        ['B', 'Trigger (start) - Input', !!v.start_trigger.trim()],
        ['B', 'Outcome (end) - Output', !!v.outcome.trim()],
        ['C', 'Process SME', !!v.sme.trim()],
        ['C', 'Process Owner', !!v.owner.trim()],
        ['C', 'Job Family', !!v.job_family],
        ['C', 'Sub-Job Family', !!v.sub_job_family],
        ['D', 'KPIs', hasKpi],
        ['E', 'Applicable Entities', v.entities.length > 0],
        ['E', 'Applicable Domain', v.domains.length > 0],
        ['E', 'Applicable in Projects', !!v.in_projects],
        ['E', 'Offshore / Onshore', !!v.delivery_location],
        ['F', 'Executing Systems', !!v.systems.trim()],
        ['F', 'Automation Level', !!v.automation_level],
        ['G', `Prioritization scores (${prio.scored}/${prio.total})`, prio.percent !== null],
      ]
    : [];
  const missing = mandatory.filter(([, , ok]) => !ok);
  const sectionMissing = (id: SectionId) => missing.some(([s]) => s === id);

  const save = useAction(
    async () => {
      const body: Record<string, unknown> = {
        name: v.name.trim(),
        description: v.description,
        owner: v.owner.trim(),
        status: v.status,
      };
      if (level === 1) body.number = v.number ? Number(v.number) : null;
      if (level === 2) Object.assign(body, { job_family: v.job_family, sub_job_family: v.sub_job_family });
      if (isProcess) {
        Object.assign(body, {
          scope_exclusion: v.scope_exclusion,
          start_trigger: v.start_trigger,
          outcome: v.outcome,
          previous_input: v.previous_input,
          previous_note: v.previous_note,
          next_processes: v.next_processes,
          next_note: v.next_note,
          sme: v.sme.trim(),
          job_family: v.job_family,
          sub_job_family: v.sub_job_family,
          frequency: v.frequency,
          volume: v.volume,
          entities: v.entities,
          domains: v.domains,
          max_level: v.max_level,
          to_be_activities: v.to_be_activities,
          in_projects: v.in_projects === '' ? null : v.in_projects === 'yes',
          delivery_location: v.delivery_location,
          policies: v.policies,
          systems: v.systems,
          automation_level: v.automation_level,
          scores: v.scores,
        });
      }
      const saved = creating
        ? await api.post<ProcessNode>('/processes/nodes/', {
            ...body,
            code: v.code.trim().toUpperCase(),
            level,
            parent: parent?.id ?? null,
          })
        : await api.patch<ProcessNode>(`/processes/nodes/${node!.code}/`, body);
      if (creating && isProcess) {
        // KPIs and SLA typed as lines become measures of the new process
        const measures = [
          ...lines(v.kpi_lines).map((l) => ['KPI', l] as const),
          ...lines(v.sla_lines).map((l) => ['SLA', l] as const),
        ];
        for (const [i, [kind, line]] of measures.entries()) {
          const m = kind === 'KPI' ? KPI_RE.exec(line) : null;
          await api.post('/processes/measures/', {
            process: saved.id,
            kind,
            name: (m ? m[1] : line).slice(0, 200),
            target: m ? `${m[2]} ${m[3]}`.slice(0, 120) : '',
            order: i,
          });
        }
      }
      return saved;
    },
    [['tree'], ['node'], ['overview'], ['index'], ['measures']],
    {
      done: (n) => ({
        title: creating ? `${meta.name} created` : 'Changes saved',
        text: `${n.code} · ${n.name}${creating ? ' is in the process index now.' : ' is up to date.'}`,
      }),
      failed: creating ? `The ${meta.name.toLowerCase()} was not created` : 'Your changes were not saved',
    },
  );

  const [sec, setSec] = useState<SectionId>(section);
  const sectionErrors = (id: SectionId) => SECTION_FIELDS[id].some((k) => f.errors[k]);
  const [jump, setJump] = useState(0);
  // after a failed save, show the first section that needs attention
  useEffect(() => {
    if (!jump) return;
    const first = SECTIONS.find((x) => SECTION_FIELDS[x.id].some((k) => f.errors[k]));
    if (first) setSec(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump, f.errorCount]);
  const submit = () => {
    if (!f.check()) {
      setJump((n) => n + 1);
      return;
    }
    save.mutate(undefined, {
      onSuccess: (n) => onSaved(n.code),
      onError: (e) => {
        f.applyServer(e);
        setJump((n) => n + 1);
      },
    });
  };
  const idx = SECTIONS.findIndex((x) => x.id === sec);
  const show = (id: SectionId) => !isProcess || sec === id;
  const Icon = meta.icon;
  const hint = (key: string, fallback?: string) => {
    const d = defs[key];
    if (!d) return fallback;
    return [d.definition, d.example ? `e.g. ${d.example}` : ''].filter(Boolean).join(' — ');
  };
  const fnOfParent = parentNode?.level === 2 ? all.find((n) => n.id === parentNode.parent) : null;
  const pathFn =
    node?.path.find((p) => p.level === 1) ?? (fnOfParent ? { code: fnOfParent.code, name: fnOfParent.name } : null);
  const pathSub =
    node?.path.find((p) => p.level === 2) ?? (parentNode ? { code: parentNode.code, name: parentNode.name } : null);
  const systemList = v.systems
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

  return (
    <Modal
      wide={isProcess}
      title={
        <span className="modal-title-icon">
          <span className={`ptree__icon ptree__icon--l${level}`}>
            <Icon size={15} />
          </span>
          {creating ? `New ${meta.name.toLowerCase()}` : `Edit ${node!.code}`}
          {creating && !parent && <span className="muted small">at the top of the index</span>}
          {creating && parent && (
            <span className="muted small">
              under {shown(parent.code)} · {parent.name}
            </span>
          )}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <span className="small muted" style={{ marginRight: 'auto' }}>
            <b className="req">*</b> Required ·{' '}
            <HelpLink section={isProcess ? 'new-process' : 'structure'} label="How to fill this" newTab />
          </span>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          {isProcess && idx > 0 && (
            <button className="btn btn--ghost" onClick={() => setSec(SECTIONS[idx - 1].id)}>
              <ChevronLeft size={14} /> Back
            </button>
          )}
          {isProcess && idx < SECTIONS.length - 1 && (
            <button className="btn" onClick={() => setSec(SECTIONS[idx + 1].id)}>
              Next <ChevronRight size={14} />
            </button>
          )}
          <button className="btn btn--primary" disabled={save.isPending} aria-busy={save.isPending} onClick={submit}>
            {creating ? <Plus size={14} /> : <Save size={14} />}{' '}
            {creating ? `Create ${meta.name.toLowerCase()}` : 'Save changes'}
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={save.error} />
      {creating && (
        <div className="level-path">
          {[1, 2, 3].map((l) => (
            <span key={l} className={l === level ? 'is-current' : l < level ? 'is-done' : ''}>
              L{l} {LEVEL_META[l].name}
            </span>
          ))}
        </div>
      )}
      {isProcess && missing.length > 0 && (
        <div className="gate-banner" role="note">
          <AlertTriangle size={16} />
          <span>
            You can save now and complete the required fields later, before the activities are detailed.
            <MissingFields items={missing.map(([, label]) => label)} tone="text" />
          </span>
        </div>
      )}

      <div className={isProcess ? 'wizard' : ''}>
        {isProcess && (
          <nav className="wizard__nav" aria-label="Sections">
            {SECTIONS.map((x, i) => (
              <button
                key={x.id}
                type="button"
                className={`wizard__step ${sec === x.id ? 'is-on' : ''} ${sectionErrors(x.id) ? 'has-error' : ''} ${
                  sectionMissing(x.id) ? 'has-missing' : ''
                }`}
                onClick={() => setSec(x.id)}
              >
                <span className="wizard__n">{i + 1}</span>
                <span>
                  <strong>{x.title}</strong>
                  <small>{x.hint}</small>
                </span>
              </button>
            ))}
          </nav>
        )}
        <div className={isProcess ? 'wizard__body' : ''}>
          {show('A') && (
            <FormSection title="Identity">
              <Field
                label={isProcess ? 'Process ID (Code)' : 'Code'}
                required
                error={f.errors.code}
                hint={
                  creating
                    ? `${codeHint || 'Upper-case code'}${suggested ? ` — next free: ${suggested}` : `, e.g. ${EXAMPLE[level]}`}. Cannot be changed later.`
                    : 'Fixed after creation.'
                }
              >
                <input
                  {...f.bind('code')}
                  onChange={(e) => f.set('code', e.target.value.toUpperCase())}
                  disabled={!creating}
                  maxLength={20}
                  placeholder={EXAMPLE[level]}
                  autoFocus={creating}
                />
              </Field>
              <Field
                label={isProcess ? 'Standard Process Name' : 'Name'}
                required
                error={f.errors.name}
                span={2}
                hint={isProcess ? hint('name') : undefined}
              >
                <input {...f.bind('name')} maxLength={200} />
              </Field>
              {level === 1 && (
                <Field label="Function #" error={f.errors.number} hint="Used in the Process IDs, e.g. 13 for Finance">
                  <input {...f.bind('number')} type="number" min={1} max={99} />
                </Field>
              )}
              {isProcess && (
                <>
                  <Field label="Function" required hint="L1 — from the index">
                    <input value={pathFn ? `${shown(pathFn.code)} - ${pathFn.name}` : ''} disabled />
                  </Field>
                  <Field label="Sub-Function" required span={2} hint="L2 — from the index">
                    <input value={pathSub ? `${pathSub.code} - ${pathSub.name}` : ''} disabled />
                  </Field>
                </>
              )}
              <Field
                label={isProcess ? 'Description / Purpose' : 'Description'}
                required={isProcess}
                error={f.errors.description}
                span={3}
                hint={
                  isProcess
                    ? `${hint('description')} — 2 to 5 sentences.`
                    : 'Purpose and scope in one or two sentences.'
                }
              >
                <textarea {...f.bind('description')} maxLength={4000} rows={3} />
              </Field>
              {isProcess && (
                <Field label="Scope & Exclusion" span={3} hint={hint('scope_exclusion')}>
                  <textarea {...f.bind('scope_exclusion')} rows={2} />
                </Field>
              )}
              {!isProcess && (
                <>
                  <Field label="Accountable owner (role)" error={f.errors.owner} span={level === 1 ? 2 : 3}>
                    <input {...f.bind('owner')} maxLength={150} placeholder="e.g. Chief Financial Officer" />
                  </Field>
                  <Field label="Status" required>
                    <select {...f.bind('status')}>
                      {['Active', 'Draft', 'Retired'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
              {level === 2 && (
                <>
                  <Field label="Job family" hint="Executes the sub-function (Reference sheet)">
                    <select
                      value={v.job_family}
                      onChange={(e) => {
                        f.set('job_family', e.target.value);
                        f.set('sub_job_family', '');
                      }}
                    >
                      <option value="">Choose…</option>
                      {(jfs.data ?? []).map((j) => (
                        <option key={j.code} value={j.name}>
                          {j.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sub-job family" span={2}>
                    <select {...f.bind('sub_job_family')} disabled={!v.job_family}>
                      <option value="">Choose…</option>
                      {sjfOptions.map((s) => (
                        <option key={s.code} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
            </FormSection>
          )}

          {isProcess && (
            <>
              {sec === 'B' && (
                <FormSection
                  title="Boundaries"
                  description="One business event starts it; one result ends it. Hand-offs are links."
                >
                  <Field
                    label="Trigger (start) - Input"
                    required
                    error={f.errors.start_trigger}
                    span={3}
                    hint={hint('start_trigger')}
                  >
                    <input {...f.bind('start_trigger')} maxLength={250} />
                  </Field>
                  <Field
                    label="Outcome (end) - Output"
                    required
                    error={f.errors.outcome}
                    span={3}
                    hint={hint('outcome')}
                  >
                    <input {...f.bind('outcome')} maxLength={250} />
                  </Field>
                  <Field
                    label="Previous Process"
                    span={2}
                    hint="Recommended — link L3 processes, or explain in the note"
                  >
                    <MultiSelect
                      options={processOptions}
                      value={v.previous_input}
                      onChange={(x) => f.set('previous_input', x)}
                      placeholder="Select processes…"
                      searchPlaceholder="Search by code or name…"
                      ariaLabel="Previous processes"
                    />
                  </Field>
                  <Field label="Previous — note">
                    <input {...f.bind('previous_note')} maxLength={250} placeholder="Outside the index, or none" />
                  </Field>
                  <Field label="Next Process" span={2} hint="Recommended">
                    <MultiSelect
                      options={processOptions}
                      value={v.next_processes}
                      onChange={(x) => f.set('next_processes', x)}
                      placeholder="Select processes…"
                      searchPlaceholder="Search by code or name…"
                      ariaLabel="Next processes"
                    />
                  </Field>
                  <Field label="Next — note">
                    <input {...f.bind('next_note')} maxLength={250} placeholder="e.g. Supplier payment run" />
                  </Field>
                  <Field
                    label="TO-BE Activities"
                    span={3}
                    hint="One step per line. A line without a number is a heading. They are the start for the L4 activities."
                  >
                    <textarea {...f.bind('to_be_activities')} rows={8} maxLength={8000} />
                  </Field>
                </FormSection>
              )}

              {sec === 'C' && (
                <FormSection
                  title="Ownership"
                  description="Enter the people by name. The job family and sub-job family execute the process."
                >
                  <Field label="Process SME" required error={f.errors.sme} hint={`${hint('sme')} — Group Coordinator`}>
                    <input {...f.bind('sme')} maxLength={250} />
                  </Field>
                  <Field
                    label="Process Owner"
                    required
                    error={f.errors.owner}
                    span={2}
                    hint={`${hint('owner')} — Functional Head / Group Leader`}
                  >
                    <input {...f.bind('owner')} maxLength={150} />
                  </Field>
                  <Field label="Job Family" required>
                    <select
                      value={v.job_family}
                      onChange={(e) => {
                        f.set('job_family', e.target.value);
                        f.set('sub_job_family', '');
                      }}
                    >
                      <option value="">Choose…</option>
                      {(jfs.data ?? []).map((j) => (
                        <option key={j.code} value={j.name}>
                          {j.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sub-Job Family" required span={2}>
                    <select {...f.bind('sub_job_family')} disabled={!v.job_family}>
                      <option value="">Choose…</option>
                      {sjfOptions.map((s) => (
                        <option key={s.code} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </FormSection>
              )}

              {sec === 'D' && (
                <FormSection
                  title="Performance"
                  description="Key measures with their target values; how often the process runs."
                >
                  {creating ? (
                    <>
                      <Field
                        label="KPIs"
                        required
                        span={3}
                        error={f.errors.kpi_lines}
                        hint="One per line, with the target — e.g. Working days from create to accounting <= 5 working days"
                      >
                        <textarea {...f.bind('kpi_lines')} rows={3} />
                      </Field>
                      <Field
                        label="SLA"
                        span={3}
                        hint="Recommended — one per line, e.g. Completed within 5 working days"
                      >
                        <textarea {...f.bind('sla_lines')} rows={2} />
                      </Field>
                    </>
                  ) : (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <MeasuresPanel node={node!} canEdit />
                    </div>
                  )}
                  <Field label="Frequency" hint="Recommended — how often the process runs">
                    <select {...f.bind('frequency')}>
                      <option value="">—</option>
                      {(template?.choices.frequency ?? FREQUENCIES).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Volume"
                    error={f.errors.volume}
                    span={2}
                    hint="Recommended — number with unit, e.g. 50 invoices / day"
                  >
                    <input {...f.bind('volume')} maxLength={120} />
                  </Field>
                </FormSection>
              )}

              {sec === 'E' && (
                <FormSection title="Applicability">
                  <Field label="Applicable Entities" required span={3} hint={hint('entities')}>
                    <MultiSelect
                      options={labels.entities.map((o) => ({ ...o, short: o.value }))}
                      value={v.entities}
                      onChange={(x) => f.set('entities', x)}
                      placeholder="Select entities…"
                      maxTags={4}
                      ariaLabel="Applicable entities"
                    />
                  </Field>
                  <Field
                    label="Applicable Domain"
                    required
                    span={3}
                    hint="Domain(s) the process serves — Reference data · domains"
                  >
                    <MultiSelect
                      options={labels.domains.map((o) => ({ ...o, short: o.value }))}
                      value={v.domains}
                      onChange={(x) => f.set('domains', x)}
                      placeholder="Select domains…"
                      maxTags={4}
                      ariaLabel="Applicable domains"
                    />
                  </Field>
                  <Field label="Applicable in Projects" required>
                    <select {...f.bind('in_projects')}>
                      <option value="">Choose…</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </Field>
                  <Field label="Offshore / Onshore" required hint="Where most of the activities can be executed">
                    <select {...f.bind('delivery_location')}>
                      <option value="">Choose…</option>
                      {(template?.choices.delivery_location ?? LOCATIONS).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Max Level" hint={hint('max_level')}>
                    <select {...f.bind('max_level')}>
                      <option value="">Choose…</option>
                      {(template?.choices.max_level ?? []).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Policies and Regulations" span={3} hint={hint('policies')}>
                    <textarea {...f.bind('policies')} rows={2} />
                  </Field>
                </FormSection>
              )}

              {sec === 'F' && (
                <FormSection title="Systems">
                  <Field
                    label="Executing Systems"
                    required
                    error={f.errors.systems}
                    span={3}
                    hint="One or more — Reference data · executing systems"
                  >
                    {systemNames.length ? (
                      <MultiSelect
                        options={[...new Set([...systemNames, ...systemList])].map((x) => ({ value: x, label: x }))}
                        value={systemList}
                        onChange={(x) => f.set('systems', x.join(', '))}
                        placeholder="Select systems…"
                        searchPlaceholder="Search systems…"
                        ariaLabel="Executing systems"
                      />
                    ) : (
                      <input {...f.bind('systems')} maxLength={250} />
                    )}
                  </Field>
                  <Field label="Automation Level" required hint="Current automation status">
                    <select {...f.bind('automation_level')}>
                      <option value="">Choose…</option>
                      {(template?.choices.automation_level ?? AUTOMATION_LEVELS).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                </FormSection>
              )}

              {sec === 'G' && (
                <FormSection title="Prioritization" description="Scoring Criteria sheet: weights add up to 100%.">
                  <ScoreEditor value={v.scores} onChange={(x) => f.set('scores', x)} frequency={v.frequency} />
                </FormSection>
              )}

              {sec === 'H' && (
                <FormSection
                  title="Governance"
                  description="State, Version, Status and Last Status Date follow the model versions (Versions tab and approvals)."
                >
                  <Field label="State (As-Is / To-Be)">
                    <input value={node?.governance?.state ?? (creating ? 'To-Be (starter draft)' : '')} disabled />
                  </Field>
                  <Field label="Version">
                    <input value={node?.governance?.version ?? (creating ? 'v1.0' : '')} disabled />
                  </Field>
                  <Field label="Status">
                    <input value={node?.governance?.status ?? (creating ? 'Draft' : '')} disabled />
                  </Field>
                  <Field label="Library record" hint="Retire a process that is no longer used">
                    <select {...f.bind('status')}>
                      {['Active', 'Draft', 'Retired'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                </FormSection>
              )}
            </>
          )}
        </div>
      </div>
      {creating && isProcess && (
        <p className="small muted">
          After saving, start the L4 activities and L5 tasks with <strong>Start detailing</strong> — in the Process
          Details or next to the process in the tree.
        </p>
      )}
    </Modal>
  );
}
