import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { notify } from '@/lib/feedback';
import { useReferenceNames, useSubJobFamilies } from '@/api/hooks';
import type { Lane, ProcessNode } from '@/api/types';
import { Field, FormErrorSummary, maxLen, minLen, required, useForm } from '@/components/form';
import { Modal } from '@/components/ui';

import { type ModelEditor } from './modelEditor';

const INVALIDATE = [['lanes'], ['activities'], ['tasks'], ['node'], ['version'], ['versions']];

/** One colour per swimlane, used for the role everywhere it appears (lists, chips). */
const PALETTE = [
  '#0e7490',
  '#7c3aed',
  '#b8892f',
  '#15803d',
  '#be123c',
  '#1d4ed8',
  '#c2410c',
  '#0f766e',
  '#6d28d9',
  '#a16207',
];
export const roleColor = (i: number) => (i < 0 ? '#94a3b8' : PALETTE[i % PALETTE.length]);

export function RoleForm({
  node,
  lane,
  editor,
  onClose,
}: {
  node: ProcessNode;
  lane: Partial<Lane>;
  editor?: ModelEditor;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const sjf = useSubJobFamilies().data ?? [];
  const parties = useReferenceNames('external_party');
  const canRename = !lane.id || !!editor?.canChange;
  const f = useForm(
    {
      name: lane.name ?? '',
      kind: lane.is_external ? 'external' : 'internal',
      sub_job_family: lane.sub_job_family ?? '',
    },
    {
      name: [required('Name the role (a job function, never a person).'), minLen(2), maxLen(150)],
      sub_job_family: [(v, all) => (all.kind === 'internal' && !v ? 'Choose the sub job family of this role.' : null)],
    },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const name = f.values.name.trim().replace(/\s+/g, ' ');
  const renaming = !!lane.id && name !== lane.name;

  const save = async () => {
    if (!f.check()) return;
    setPending(true);
    setError(null);
    try {
      if (!lane.id) {
        if (!editor?.canChange) throw new Error('Start a new draft of the model to add a role.');
        await editor.apply([{ op: 'addRole', name }]);
      } else if (renaming) {
        await editor!.apply([{ op: 'renameRole', from: lane.name!, to: name }], [{ from: lane.name!, to: name }]);
      }
      // the swimlane now exists in the model: store its mapping
      const lanes = await api.get<Lane[]>('/processes/lanes/', { process__code: node.code });
      const rec = lanes.find((l) => l.name.toLowerCase() === name.toLowerCase());
      if (rec) {
        await api.patch(`/processes/lanes/${rec.id}/`, {
          is_external: f.values.kind === 'external',
          sub_job_family: f.values.kind === 'external' ? null : f.values.sub_job_family || null,
        });
      }
      await Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k })));
      notify.success({
        key: 'builder',
        title: lane.id ? 'Role updated' : 'Role added',
        text: !lane.id
          ? `“${name}” is a swimlane of the model now.`
          : renaming
            ? `“${lane.name}” is now “${name}” in the model, the activities and the tasks.`
            : `The details of “${name}” are saved.`,
      });
      onClose();
    } catch (e) {
      setError(e);
      notify.error(lane.id ? 'The role was not updated' : 'The role was not added', e);
      f.applyServer(e);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      title={lane.id ? `Edit role · ${lane.name}` : 'Add a role (swimlane)'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={pending} aria-busy={pending} onClick={() => void save()}>
            {pending ? 'Saving…' : lane.id ? 'Save' : 'Add role'}
          </button>
        </>
      }
    >
      <FormErrorSummary count={f.errorCount} error={error} />
      <div className="seg seg--wide" role="radiogroup" aria-label="Role type">
        {(['internal', 'external'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={f.values.kind === k}
            className={`seg__btn ${f.values.kind === k ? 'is-on seg__btn--modeler' : ''}`}
            onClick={() => f.set('kind', k)}
          >
            {k === 'internal' ? 'Al-Ayuni role' : 'External party'}
          </button>
        ))}
      </div>
      <div className="form-grid form-grid--2">
        {f.values.kind === 'internal' && (
          <Field
            label="Sub job family"
            required
            error={f.errors.sub_job_family}
            span={2}
            hint="Oracle Fusion HCM — picking one fills the role name"
          >
            <select
              {...f.bind('sub_job_family')}
              onChange={(e) => {
                f.set('sub_job_family', e.target.value);
                const s = sjf.find((x) => x.code === e.target.value);
                if (s && canRename && (!f.values.name || !lane.id)) f.set('name', s.name);
              }}
            >
              <option value="">Choose…</option>
              {sjf.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name} · {s.job_family_name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field
          label="Role name (swimlane label)"
          required
          error={f.errors.name}
          span={2}
          hint={
            canRename
              ? f.values.kind === 'internal'
                ? 'A job function, never a person — e.g. AP Accountant'
                : 'e.g. Supplier, Consultant, Client'
              : 'Start a new draft of the model to rename the role'
          }
        >
          <input {...f.bind('name')} list="role-parties" maxLength={150} disabled={!canRename} />
          <datalist id="role-parties">
            {(f.values.kind === 'external' ? parties : sjf.map((s) => s.name)).map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
      </div>
      {!lane.id && (
        <p className="small muted">The role is added to the model as a new swimlane at the bottom of the pool.</p>
      )}
      {renaming && (
        <p className="small muted">
          The swimlane is renamed in the model; its activities and the tasks it performs follow the new name.
        </p>
      )}
    </Modal>
  );
}
