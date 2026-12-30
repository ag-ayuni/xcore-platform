/**
 * Generate the Standard Operating Procedure (Word) of a process: profile, roles, the diagram (colour or classic),
 * every activity and task, controls, KPIs / SLAs, risks, records and the revision history.
 */
import { useState } from 'react';
import { Check, CircleHelp, FileText } from 'lucide-react';

import { api } from '@/api/client';
import { useApi } from '@/api/hooks';
import { notify } from '@/lib/feedback';
import { CLASSES, saveFile } from '@/lib/files';
import type { ProcessNode, ProcessVersion, SopChoices } from '@/api/types';
import { JobProgress, type JobStep } from '@/components/Loading';
import { ErrorBox, Modal } from '@/components/ui';

import { diagramSheets } from './diagramImage';
import { useWorkingVersions } from './modelEditor';
import { taskView } from './taskView';

type DiagramMode = 'colour' | 'classic' | 'none';

type Step = 'l4' | 'l5' | 'write';
const STEPS: (JobStep & { key: Step })[] = [
  { key: 'l4', label: 'Draw the activities (L4)' },
  { key: 'l5', label: 'Draw the tasks (L5)' },
  { key: 'write', label: 'Write the document' },
];

export function SopDialog({ node, onClose }: { node: ProcessNode; onClose: () => void }) {
  const { working } = useWorkingVersions(node.code);
  const [diagram, setDiagram] = useState<DiagramMode>('colour');
  const [view, setView] = useState<'activities' | 'tasks' | 'both'>('activities');
  const [tasks, setTasks] = useState(true);
  const [label, setLabel] = useState('');
  const check = useApi<{ gaps: { what: string; where: string }[] }>(
    ['sop-check', node.code],
    `/processes/nodes/${node.code}/sop-check/`,
  );
  const gaps = check.data?.gaps ?? [];
  const choices = useApi<SopChoices>(['sop-choices'], '/processes/templates/choices/');
  const [picked, setPicked] = useState('');
  const templates = choices.data?.templates ?? [];
  const template = templates.find((t) => t.id === picked) ?? templates.find((t) => t.id === choices.data?.default);
  const instruction = template?.id === 'work_instruction';
  const [busy, setBusy] = useState<Step | ''>('');
  const [steps, setSteps] = useState<JobStep[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState('');

  const generate = async () => {
    setError(null);
    setDone('');
    const draws = diagram !== 'none' && !!working;
    setSteps(
      STEPS.filter(
        (s) =>
          s.key === 'write' ||
          (draws && (s.key !== 'l4' || view !== 'tasks') && (s.key !== 'l5' || view !== 'activities')),
      ),
    );
    setBusy(!draws ? 'write' : view === 'tasks' ? 'l5' : 'l4');
    try {
      const form = new FormData();
      form.append('include_tasks', String(tasks));
      form.append('classification', label);
      form.append('template', template?.id ?? '');
      if (diagram !== 'none' && working) {
        const v = await api.get<ProcessVersion>(`/processes/versions/${working.id}/`);
        const colour = diagram === 'colour';
        const add = async (key: string, xml: string) =>
          (await diagramSheets(xml, colour)).forEach((png, i) => form.append(key, png, `${key}_${i + 1}.png`));
        if (v.bpmn_xml && view !== 'tasks') await add('diagram_l4', v.bpmn_xml);
        if (v.bpmn_xml && view !== 'activities') {
          setBusy('l5');
          await add('diagram_l5', (await taskView(v.bpmn_xml)).bpmn_xml);
        }
      }
      setBusy('write');
      const { blob, filename } = await api.postFile(`/processes/nodes/${node.code}/sop/`, form);
      saveFile(filename, blob);
      setDone(filename);
      notify.success({
        key: 'download',
        title: 'SOP ready',
        text: `${filename} — look in the downloads of your browser.`,
      });
    } catch (e) {
      setError(e);
      notify.error('The SOP was not generated', e);
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal
      title={
        <span className="modal-title-icon">
          <span className="ptree__icon ptree__icon--l3">
            <FileText size={15} />
          </span>
          Generate SOP · {node.code}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            {done ? 'Close' : 'Cancel'}
          </button>
          <button
            className="btn btn--primary"
            disabled={!!busy || !template}
            aria-busy={!!busy}
            onClick={() => void generate()}
          >
            <FileText size={14} /> {busy ? 'Generating…' : 'Generate SOP (Word)'}
          </button>
        </>
      }
    >
      <p className="small">
        A Standard Operating Procedure for <strong>{node.name}</strong>, written from what the Process Hub holds about
        it — ready to review, sign and publish.{' '}
        {working ? (
          <>
            It follows the{' '}
            <strong>
              {working.kind} v{working.version}
            </strong>{' '}
            model ({working.status.toLowerCase()}).
          </>
        ) : (
          <>The process has no model yet: the SOP has its profile, roles and measures.</>
        )}
      </p>
      <ErrorBox error={choices.error} />
      <div className="field">
        <span>Template</span>
        <div className="tpl-cards" role="radiogroup" aria-label="Template">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={template?.id === t.id}
              className={`class-card ${template?.id === t.id ? 'is-on' : ''}`}
              onClick={() => setPicked(t.id)}
            >
              <strong>{t.name}</strong>
              <span className="small muted">{t.hint || 'Word template of the organization'}</span>
            </button>
          ))}
        </div>
      </div>
      {!!template?.sections.length && (
        <div className="sop-sections">
          {template.sections.map((s, i) => (
            <span key={s}>
              <Check size={12} /> {i + 1}. {s}
            </span>
          ))}
        </div>
      )}
      <div className="form-grid">
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <span>Process diagram</span>
          <div className="seg">
            {(
              [
                ['colour', 'Colour'],
                ['classic', 'Classic'],
                ['none', 'No diagram'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`seg__btn ${diagram === k ? 'is-on' : ''}`}
                aria-pressed={diagram === k}
                disabled={!working && k !== 'none'}
                onClick={() => setDiagram(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {diagram !== 'none' && working && (
          <div className="field" style={{ gridColumn: 'span 2' }}>
            <span>The diagram shows</span>
            <div className="seg">
              {(
                [
                  ['activities', 'Activities (L4)'],
                  ['tasks', 'Tasks (L5)'],
                  ['both', 'Both'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`seg__btn ${view === k ? 'is-on' : ''}`}
                  aria-pressed={view === k}
                  onClick={() => setView(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="check" style={{ gridColumn: 'span 1', alignSelf: 'end' }}>
          <input
            type="checkbox"
            checked={tasks || instruction}
            disabled={instruction}
            onChange={(e) => setTasks(e.target.checked)}
          />
          <span>Work steps (L5 tasks) in the procedure</span>
        </label>
        <label className="field" style={{ gridColumn: 'span 1' }}>
          <span>Classification on every page</span>
          <select value={label} onChange={(e) => setLabel(e.target.value)}>
            <option value="">None</option>
            {CLASSES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      {gaps.length > 0 && (
        <div className="sop-gaps">
          <strong>
            <CircleHelp size={14} /> Before you issue it
          </strong>
          <ul>
            {gaps.map((g) => (
              <li key={g.what}>
                {g.what} <span className="muted">{g.where}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {busy && (
        <JobProgress
          title="Generating the SOP"
          steps={steps}
          progress={{ step: busy }}
          note="The Word file downloads by itself."
        />
      )}
      {error ? <ErrorBox error={error} /> : null}
    </Modal>
  );
}
