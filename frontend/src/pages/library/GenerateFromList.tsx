/**
 * Models from the TO-BE activities: for one process with a preview, or for all processes of a function or sub-function in one go.
 * Nothing is overwritten: an open draft is kept as an earlier version and can be compared with the new one.
 */
import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, GitCompareArrows, ListChecks, Sparkles, TriangleAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';

import { api, errorText } from '@/api/client';
import { useAction, useApi, useVersions } from '@/api/hooks';
import type { ListModel, ListStyle, ProcessNode, TreeNode } from '@/api/types';
import { JobProgress, Loading } from '@/components/Loading';
import { ErrorBox, Modal } from '@/components/ui';
import { shown } from '@/lib/codes';
import { notify } from '@/lib/feedback';

import { BpmnPanel } from './BpmnPanel';

const INVALIDATE = [
  ['tree'],
  ['node'],
  ['versions'],
  ['version'],
  ['activities'],
  ['lanes'],
  ['tasks'],
  ['index'],
  ['overview'],
  ['quality'],
  ['data-quality'],
  ['organization'],
];
type Choice = ListStyle | 'both';
interface Result {
  version: number;
  version_label: string;
  activities: number;
  roles: number;
  tasks: number;
  gateways: number;
  versions: { id: number; label: string; style: ListStyle; note: string }[];
}

const CHOICES: { id: Choice; title: string; text: string; icon: typeof ListChecks }[] = [
  {
    id: 'both',
    title: 'Both versions, to compare',
    text: 'First the list as it is, then the enhanced model as the working draft.',
    icon: GitCompareArrows,
  },
  {
    id: 'enhanced',
    title: 'Enhanced',
    text: 'Short activity names, roles, decisions, control points and L5 tasks.',
    icon: Sparkles,
  },
  {
    id: 'listed',
    title: 'As listed',
    text: 'One activity for each step, in the words of the list, in one swimlane.',
    icon: ListChecks,
  },
];

function Choices({ value, onChange }: { value: Choice; onChange: (v: Choice) => void }) {
  return (
    <div className="gen-choices" role="radiogroup" aria-label="Which model">
      {CHOICES.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          className={value === c.id ? 'is-on' : ''}
          onClick={() => onChange(c.id)}
        >
          <c.icon size={17} />
          <span>
            <strong>{c.title}</strong>
            <small>{c.text}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

export function GenerateDialog({
  node,
  onClose,
  onDone,
}: {
  node: ProcessNode;
  onClose: () => void;
  /** the version that is worked on now */
  onDone: (version: number) => void;
}) {
  const versions = useVersions(node.code).data ?? [];
  const toBe = versions.filter((v) => v.kind === 'To-Be');
  const draft = toBe.find((v) => v.status === 'Draft');
  const busy = toBe.some((v) => v.status === 'In review');
  const [picked, setPicked] = useState<Choice | null>(null);
  const choice = picked ?? (toBe.length ? 'enhanced' : 'both');
  const [look, setLook] = useState<ListStyle>('enhanced');
  const seen: ListStyle = choice === 'both' ? look : choice;
  const preview = useApi<ListModel>(['list-model', node.code], `/processes/nodes/${node.code}/model-from-list/`, {
    style: seen,
  });
  const m = preview.data;
  const run = useAction(
    () => api.post<Result>(`/processes/nodes/${node.code}/model-from-list/`, { style: choice }),
    INVALIDATE,
    {
      done: (r) => ({
        title:
          r.versions.length > 1
            ? `${r.versions[0].label} and v${r.versions[1].label.split(' v')[1]} are ready`
            : `${r.version_label} is ready`,
        text: `${r.activities} activities, ${r.roles} ${r.roles === 1 ? 'role' : 'roles'} and ${r.tasks} tasks. Edit them in the model, on the Activities tab or in the model builder: all three stay in step.`,
      }),
      failed: 'The model was not generated',
    },
  );
  const proposed = m?.spec.activities.filter((a) => !a.steps.length).length ?? 0;
  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <Sparkles size={18} /> Generate the model from the TO-BE activities · {node.code}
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
            disabled={run.isPending || busy || !m || m.problems.length > 0}
            aria-busy={run.isPending}
            onClick={() => run.mutate(undefined, { onSuccess: (r) => onDone(r.version) })}
          >
            <Sparkles size={14} />{' '}
            {run.isPending ? 'Drawing…' : choice === 'both' ? 'Generate both versions' : 'Generate the model'}
          </button>
        </>
      }
    >
      <Choices value={choice} onChange={setPicked} />
      {busy ? (
        <div className="alert alert--warn small">
          The To-Be model is in review. Wait for the decision before generating a new one.
        </div>
      ) : (
        draft && (
          <div className="alert alert--info small">
            Your draft v{draft.version} is kept as an earlier version. You can compare it with the new draft or go back
            to it.
          </div>
        )
      )}
      <ErrorBox error={preview.error ?? run.error} />
      <div className="gen-head">
        <h4>Preview{m && seen === 'enhanced' && m.designed ? ' · designed for this process' : ''}</h4>
        {choice === 'both' && (
          <div className="seg" role="group" aria-label="Preview">
            {(['listed', 'enhanced'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={`seg__btn ${look === s ? 'is-on' : ''}`}
                aria-pressed={look === s}
                onClick={() => setLook(s)}
              >
                {s === 'listed' ? 'First: as listed' : 'Second: enhanced'}
              </button>
            ))}
          </div>
        )}
      </div>
      {run.isPending ? (
        <JobProgress
          title={choice === 'both' ? 'Drawing both versions' : 'Drawing the model'}
          note="The diagram, the activities, the roles and the tasks are made together."
        />
      ) : preview.isLoading ? (
        <Loading shape="model" chip height={320} label="Preparing the preview…" />
      ) : (
        m && (
          <>
            {m.summary && <p className="small">{m.summary}</p>}
            {proposed > 0 && (
              <p className="small muted">
                Proposed steps say so in their description. Confirm them or remove them in the draft.
              </p>
            )}
            {m.bpmn_xml && (
              <BpmnPanel key={seen} xml={m.bpmn_xml} fileName={`${node.code}_${seen}`} height={380} compact views />
            )}
          </>
        )
      )}
    </Modal>
  );
}

interface Line {
  code: string;
  name: string;
  state: 'done' | 'failed';
  text: string;
}

/** One process after the other, so that it can be watched and stopped. */
export function GenerateManyDialog({
  node,
  nodes,
  onClose,
}: {
  node: ProcessNode;
  nodes: TreeNode[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const processes = useMemo(() => {
    const inside = new Set([node.id, ...nodes.filter((n) => n.parent === node.id).map((n) => n.id)]);
    return nodes.filter(
      (n) => n.level === 3 && n.parent && inside.has(n.parent) && n.status !== 'Retired' && n.can_edit,
    );
  }, [node.id, nodes]);
  // kept from the start: the tree changes while the models are made
  const [open] = useState(() => processes.filter((p) => !p.detailed));
  const [choice, setChoice] = useState<Choice>('both');
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<'ready' | 'running' | 'over'>('ready');
  const stop = useRef(false);
  const run = async () => {
    setState('running');
    stop.current = false;
    const out: Line[] = [];
    for (const p of open) {
      if (stop.current) break;
      try {
        const r = await api.post<Result>(`/processes/nodes/${p.code}/model-from-list/`, { style: choice });
        out.push({
          code: p.code,
          name: p.name,
          state: 'done',
          text: `${r.version_label}: ${r.activities} activities, ${r.tasks} tasks`,
        });
      } catch (e) {
        out.push({ code: p.code, name: p.name, state: 'failed', text: errorText(e) });
      }
      setLines([...out]);
    }
    await Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k })));
    const done = out.filter((l) => l.state === 'done').length;
    const text = `${done} of ${open.length} processes have a model now.`;
    if (done === out.length) notify.success({ title: stop.current ? 'Stopped' : 'The models are generated', text });
    else
      notify.warn({ title: 'Some models were not generated', text: `${text} The reasons are listed in the window.` });
    setState('over');
  };
  const close = () => {
    stop.current = true;
    onClose();
  };
  const failed = lines.filter((l) => l.state === 'failed');
  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <Sparkles size={18} /> Generate models · {shown(node.code)} {node.name}
        </span>
      }
      onClose={close}
      footer={
        <>
          <button className="btn btn--ghost" onClick={close}>
            {state === 'over' ? 'Close' : 'Cancel'}
          </button>
          {state === 'running' ? (
            <button className="btn" onClick={() => (stop.current = true)}>
              Stop after this one
            </button>
          ) : (
            state === 'ready' && (
              <button className="btn btn--primary" disabled={!open.length} onClick={() => void run()}>
                <Sparkles size={14} /> Generate {open.length} {open.length === 1 ? 'model' : 'models'}
              </button>
            )
          )}
        </>
      }
    >
      <p className="small">
        <strong>{open.length}</strong> of {processes.length} processes have no model yet. Their To-Be drafts are drawn
        from their TO-BE activities. Processes that have a model already are left alone; open one to generate a new
        version of it.
      </p>
      {state === 'ready' ? (
        open.length > 0 && <Choices value={choice} onChange={setChoice} />
      ) : (
        <div className="gen-run">
          {state === 'running' && (
            <JobProgress
              title="Generating the models"
              unit="processes"
              steps={[
                {
                  key: 'now',
                  label: open[lines.length] ? `${open[lines.length].code} ${open[lines.length].name}` : 'Finishing',
                },
              ]}
              progress={{
                step: 'now',
                percent: (lines.length / open.length) * 100,
                done: lines.length,
                total: open.length,
              }}
              note="Every finished model is saved. You can stop after any of them and go on later."
            />
          )}
          {failed.length > 0 && (
            <ul className="gen-lines">
              {failed.map((l) => (
                <li key={l.code}>
                  <TriangleAlert size={15} />
                  <span>
                    <strong>{l.code}</strong> {l.name}
                    <small>{l.text}</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {state === 'over' && !failed.length && (
            <p className="small gen-ok">
              <CheckCircle2 size={15} /> {lines.length} {lines.length === 1 ? 'process has' : 'processes have'} a model
              now.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
