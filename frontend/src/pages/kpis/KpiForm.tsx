/** Add or change a KPI of the library. */
import { useMemo, useState } from 'react';

import { api } from '@/api/client';
import { useAction, useTree } from '@/api/hooks';
import type { Kpi } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Field, FormErrorSummary, maxLen, minLen, required, useForm } from '@/components/form';
import { MultiSelect } from '@/components/MultiSelect';
import { Modal } from '@/components/ui';
import { shown } from '@/lib/codes';

import { LENGTHS, lengthOf, LEVELS, levelName, place, readNumber, ROLLUPS } from './periods';

const NODE: Record<string, number> = { function: 1, sub_function: 2, process: 3 };

export function KpiForm({ kpi, onClose, onSaved }: { kpi?: Kpi; onClose: () => void; onSaved?: (k: Kpi) => void }) {
  const { user } = useAuth();
  const company = !!user && (user.is_admin || user.grants.some((g) => g.role === 'modeler' && !g.scope));
  const tree = useTree().data;
  const [level, setLevel] = useState<Kpi['level']>(kpi?.level ?? (company ? 'enterprise' : 'sub_function'));
  const f = useForm(
    {
      name: kpi?.name ?? '',
      node: kpi?.node ?? '',
      unit: kpi?.unit ?? '',
      direction: kpi?.direction ?? 'higher',
      interval: kpi?.interval ?? 'quarter',
      rollup: kpi?.rollup ?? 'average',
      target: kpi?.target === null || kpi?.target === undefined ? '' : String(kpi.target),
      owner: kpi?.owner ?? '',
      description: kpi?.description ?? '',
      formula: kpi?.formula ?? '',
    },
    {
      name: [required(), minLen(3), maxLen(200)],
      target: [(v) => (readNumber(String(v)) === undefined ? 'Write a number only, e.g. 98 or 5.5.' : null)],
      node: [(v) => (level !== 'enterprise' && !v ? `Choose the ${levelName(level).toLowerCase()}.` : null)],
    },
  );
  const options = useMemo(
    () =>
      (tree ?? [])
        .filter((n) => n.level === NODE[level] && n.can_edit !== false && n.status !== 'Retired')
        .map((n) => ({ value: n.code, label: n.name, short: shown(n.code), hint: shown(n.code) })),
    [tree, level],
  );
  const save = useAction(
    () => {
      const body = {
        ...f.values,
        node: level === 'enterprise' ? null : f.values.node,
        target: readNumber(f.values.target),
      };
      return kpi ? api.patch<Kpi>(`/kpis/${kpi.code}/`, body) : api.post<Kpi>('/kpis/', body);
    },
    [['kpis'], ['measures'], ['node'], ['index']],
    {
      done: (r) => ({ title: kpi ? 'KPI updated' : 'KPI added', text: `“${r.name}” · ${r.code}` }),
      failed: 'The KPI was not saved',
    },
  );
  const submit = () =>
    f.check() &&
    save.mutate(undefined, {
      onError: f.applyServer,
      onSuccess: (r) => {
        onSaved?.(r);
        onClose();
      },
    });
  // a KPI of a process stays with its process; others can move between company, function and sub-function
  const fixed = kpi?.level === 'process';
  const levels = LEVELS.filter((l) => (company || l.id !== 'enterprise') && (!kpi || fixed || l.id !== 'process'));
  return (
    <Modal
      wide
      title={kpi ? `Edit ${kpi.code}` : 'New KPI'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={save.isPending} aria-busy={save.isPending} onClick={submit}>
            Save
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={save.error} />
      <div className="form-grid">
        <Field label="Name" required error={f.errors.name} span={3}>
          <input {...f.bind('name')} placeholder="What is measured" />
        </Field>
        <Field label="Level" required hint={fixed ? 'A KPI of a process stays with its process.' : undefined}>
          <select
            value={level}
            disabled={fixed}
            onChange={(e) => {
              setLevel(e.target.value as Kpi['level']);
              f.set('node', '');
            }}
          >
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Applies to" required={level !== 'enterprise'} error={f.errors.node} span={2}>
          {level === 'enterprise' || fixed ? (
            <input disabled value={fixed ? `${kpi.node} · ${place(kpi)}` : 'Whole company'} />
          ) : (
            <MultiSelect
              ariaLabel={`Choose the ${levelName(level).toLowerCase()}`}
              value={f.values.node ? [f.values.node] : []}
              onChange={(v) => f.set('node', v.at(-1) ?? '')}
              options={options}
              invalid={!!f.errors.node}
              placeholder={`Choose the ${levelName(level).toLowerCase()}…`}
              searchPlaceholder="Name or code…"
              maxTags={1}
            />
          )}
        </Field>
        <Field label="Unit" error={f.errors.unit} hint="%, working days, SAR million …">
          <input {...f.bind('unit')} maxLength={40} />
        </Field>
        <Field label="Better when" required>
          <select {...f.bind('direction')}>
            <option value="higher">Higher</option>
            <option value="lower">Lower</option>
          </select>
        </Field>
        <Field
          label="Recorded"
          required
          error={f.errors.interval}
          hint={kpi?.figures ? 'Fixed while figures are recorded' : 'How often an actual is entered'}
        >
          <select {...f.bind('interval')}>
            {LENGTHS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={`Target per ${lengthOf(f.values.interval as Kpi['interval']).one}`}
          error={f.errors.target}
          required={level === 'process'}
          hint="Number only"
        >
          <input {...f.bind('target')} inputMode="decimal" />
        </Field>
        <Field label="Longer periods show the" required hint={ROLLUPS.find((r) => r.id === f.values.rollup)?.hint}>
          <select {...f.bind('rollup')}>
            {ROLLUPS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Owner" hint="Position title" error={f.errors.owner}>
          <input {...f.bind('owner')} maxLength={150} />
        </Field>
        <Field label="Definition" span={3} error={f.errors.description}>
          <textarea rows={2} {...f.bind('description')} />
        </Field>
        <Field label="How it is calculated" span={3} error={f.errors.formula}>
          <input {...f.bind('formula')} maxLength={500} />
        </Field>
      </div>
      {level === 'process' && (
        <p className="small muted">Name, unit and target are the same on the profile of the process.</p>
      )}
    </Modal>
  );
}
