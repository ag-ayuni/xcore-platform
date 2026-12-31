/**
 * Copy a process: a full copy of an L3 process as a new one to adapt — profile, roles, the To-Be model with every
 * activity, detail and L5 task, and (optionally) the As-Is model, KPIs / SLAs, risks, documents and links.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useTree } from '@/api/hooks';
import type { ProcessNode } from '@/api/types';
import { Field, FormErrorSummary, maxLen, minLen, required, useForm } from '@/components/form';
import { Loading } from '@/components/Loading';
import { Modal } from '@/components/ui';
import { shown } from '@/lib/codes';

import { suggestCode } from './codes';

const INVALIDATE = [['tree'], ['node'], ['index'], ['overview'], ['versions']];

const PARTS: { key: string; label: string; hint: string }[] = [
  { key: 'as_is', label: 'As-Is model', hint: 'The current-state model, as a v1.0 draft' },
  { key: 'measures', label: 'KPIs & SLAs', hint: 'With their targets and data sources' },
  { key: 'risks', label: 'Risks & controls', hint: 'Linked to the copied activities' },
  { key: 'documents', label: 'Documents & links', hint: 'Procedures, forms, templates' },
  { key: 'links', label: 'Previous / next processes', hint: 'The same hand-offs in the value chain' },
];

export function CopyProcessDialog({
  node,
  onClose,
  onCopied,
}: {
  node: ProcessNode;
  onClose: () => void;
  onCopied: (code: string) => void;
}) {
  const tree = useTree();
  const all = useMemo(() => tree.data ?? [], [tree.data]);
  const subs = useMemo(() => {
    const fns = new Map(all.filter((n) => n.level === 1).map((n) => [n.id, n]));
    return all
      .filter((n) => n.level === 2 && n.can_edit !== false)
      .map((n) => ({ node: n, fn: fns.get(n.parent ?? -1) }))
      .sort((a, b) => (a.fn?.order ?? 0) - (b.fn?.order ?? 0) || a.node.order - b.node.order);
  }, [all]);
  const sourceParent = node.path?.[node.path.length - 1]?.code ?? '';

  const f = useForm(
    { parent: sourceParent, code: '', name: `${node.name} (copy)` },
    {
      parent: [required('Choose the sub-function of the new process.')],
      code: [required('Give the new process its Process ID.'), maxLen(20)],
      name: [required('Name the new process (verb + object).'), minLen(3), maxLen(200)],
    },
  );
  const [parts, setParts] = useState<Record<string, boolean>>(
    Object.fromEntries(PARTS.map((p) => [p.key, true])) as Record<string, boolean>,
  );
  // the Process ID follows the chosen sub-function until the user types one
  const typed = useRef(false);
  useEffect(() => {
    if (typed.current || !all.length) return;
    const parent = all.find((n) => n.level === 2 && n.code === f.values.parent);
    f.set('code', suggestCode(parent, all));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.values.parent, all.length]);

  const copy = useAction(
    () => api.post<ProcessNode>(`/processes/nodes/${node.code}/copy/`, { ...f.values, parts }),
    INVALIDATE,
    {
      done: (n) => ({
        title: 'Process copied',
        text: `${n.code} · ${n.name} was created from ${node.code}. You are looking at the copy now.`,
      }),
      failed: 'The process was not copied',
    },
  );
  const counts = node.counts;

  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <span className="ptree__icon ptree__icon--l3">
            <Copy size={15} />
          </span>
          Copy process · {node.code}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={copy.isPending || tree.isLoading}
            aria-busy={copy.isPending}
            onClick={() =>
              f.check() &&
              copy.mutate(undefined, {
                onSuccess: (n) => onCopied(n.code),
                onError: f.applyServer,
              })
            }
          >
            <Copy size={14} /> {copy.isPending ? 'Copying…' : 'Create the copy'}
          </button>
        </>
      }
    >
      {tree.isLoading ? (
        <Loading rows={5} label="Reading the process…" />
      ) : (
        <>
          <p className="small">
            Start a new process from <strong>{node.name}</strong>: everything is copied, then you only change what
            differs — the details, the roles, the activities and tasks. The copy has its own models (v1.0 drafts) and
            its own approval; <strong>{node.code}</strong> does not change.
          </p>
          <div className="copy-always">
            <span>
              <Check size={13} /> Process details (profile, scores)
            </span>
            <span>
              <Check size={13} /> Roles · swimlanes
            </span>
            <span>
              <Check size={13} /> To-Be model
            </span>
            <span>
              <Check size={13} /> {counts.activities} activities (L4) with their details
            </span>
            <span>
              <Check size={13} /> {counts.tasks} tasks (L5)
            </span>
          </div>
          <FormErrorSummary count={f.errorCount} error={copy.error} />
          <div className="form-grid">
            <Field label="Sub-function (L2)" required error={f.errors.parent} span={2}>
              <select {...f.bind('parent')}>
                {subs.map(({ node: s, fn }) => (
                  <option key={s.code} value={s.code}>
                    {fn ? `${shown(fn.code)} · ${fn.name} › ` : ''}
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Process ID" required error={f.errors.code} hint="Next free number, change it if needed">
              <input
                {...f.bind('code')}
                onChange={(e) => {
                  typed.current = true;
                  f.set('code', e.target.value.toUpperCase());
                }}
                maxLength={20}
                className="mono"
              />
            </Field>
            <Field label="Name of the new process" required error={f.errors.name} span={3} hint="Verb + object">
              <input {...f.bind('name')} maxLength={200} autoFocus />
            </Field>
          </div>
          <div className="copy-parts">
            <div className="small muted">Also copy</div>
            {PARTS.map((p) => (
              <label key={p.key} className={`copy-part ${parts[p.key] ? 'is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={parts[p.key]}
                  onChange={(e) => setParts((x) => ({ ...x, [p.key]: e.target.checked }))}
                />
                <span>
                  <strong>{p.label}</strong>
                  <small>{p.hint}</small>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
