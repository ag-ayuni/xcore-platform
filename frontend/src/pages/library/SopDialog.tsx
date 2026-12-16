/**
 * Generate the Standard Operating Procedure (Word) of a process: profile, roles, the diagram (colour or classic),
 * every activity and task, controls, KPIs / SLAs, risks, records and the revision history.
 */
import { useState } from 'react';
import { Check, FileText } from 'lucide-react';

import { api } from '@/api/client';
import type { ProcessNode, ProcessVersion } from '@/api/types';
import { ErrorBox, Modal } from '@/components/ui';

import { blobToDataUrl, renderDiagramPng, saveFile } from './diagramImage';
import { useWorkingVersions } from './modelEditor';

type DiagramMode = 'colour' | 'classic' | 'none';

const SECTIONS = [
  'Document control',
  'Purpose & scope',
  'Definitions & references',
  'Roles & responsibilities',
  'Process overview & diagram',
  'Procedure — activities & tasks',
  'Controls & risks',
  'KPIs & SLAs',
  'Records',
  'Revision history & approval',
];

export function SopDialog({ node, onClose }: { node: ProcessNode; onClose: () => void }) {
  const { working } = useWorkingVersions(node.code);
  const [diagram, setDiagram] = useState<DiagramMode>('colour');
  const [tasks, setTasks] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState('');

  const generate = async () => {
    setError(null);
    setDone('');
    try {
      let png: string | undefined;
      if (diagram !== 'none' && working) {
        setBusy('Drawing the diagram…');
        const v = await api.get<ProcessVersion>(`/processes/versions/${working.id}/`);
        if (v.bpmn_xml) png = await blobToDataUrl(await renderDiagramPng(v.bpmn_xml, diagram === 'colour'));
      }
      setBusy('Writing the SOP…');
      const { blob, filename } = await api.postFile(`/processes/nodes/${node.code}/sop/`, {
        diagram_png: png,
        include_tasks: tasks,
      });
      saveFile(filename, blob);
      setDone(filename);
    } catch (e) {
      setError(e);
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
          <button className="btn btn--primary" disabled={!!busy} onClick={() => void generate()}>
            <FileText size={14} /> {busy || 'Generate SOP (Word)'}
          </button>
        </>
      }
    >
      <p className="small">
        A Standard Operating Procedure for <strong>{node.name}</strong>, written from what X-Core holds about it — ready
        to review, sign and publish.{' '}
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
      <div className="sop-sections">
        {SECTIONS.map((s, i) => (
          <span key={s}>
            <Check size={12} /> {i === 0 ? '' : `${i}. `}
            {s}
          </span>
        ))}
      </div>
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
        <label className="check" style={{ gridColumn: 'span 1', alignSelf: 'end' }}>
          <input type="checkbox" checked={tasks} onChange={(e) => setTasks(e.target.checked)} />
          <span>Step tables of the L5 tasks</span>
        </label>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      {done && (
        <div className="sop-done">
          <Check size={14} /> <strong>{done}</strong> downloaded.
        </div>
      )}
    </Modal>
  );
}
