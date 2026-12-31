/**
 * BPMN 2.0 notation reference — every element the model builder and the diagram support, drawn by bpmn-js,
 * with what each means and when to use it.
 */
import { useEffect, useState } from 'react';
import { BookOpen, Shapes } from 'lucide-react';

import { Loading } from '@/components/Loading';
import { ErrorBox, Modal } from '@/components/ui';

import { BpmnPanel } from './BpmnPanel';

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Swimlanes',
    rows: [
      ['Pool', 'The process (or an organisation). The Process Hub draws one pool per process, named after it.'],
      ['Lane', 'A role inside the pool. Every activity sits in the lane of the role that performs it.'],
      ['Black-box pool', 'An external partner (supplier portal, ministry …) whose inside is not modelled.'],
    ],
  },
  {
    title: 'Activities',
    rows: [
      ['User task', 'A person does it with the help of a system.'],
      ['Service (system) task', 'The system does it by itself — no person involved.'],
      ['Manual task', 'Done by hand, outside any system.'],
      ['Script / Business rule task', 'Automatic: a script runs, or a rule / decision table decides.'],
      ['Send / Receive task', 'Sends a message to, or waits for a message from, another party.'],
      ['Call activity', 'Runs another, reusable process (thick border).'],
      ['Sub-process', 'A group of steps shown as one box (+ marker); can be opened.'],
      ['Loop / Multi-instance', 'Repeats until done (↻), or runs for each item at once (|||) or in turn (≡).'],
    ],
  },
  {
    title: 'Events',
    rows: [
      ['Start event (thin circle)', 'What starts the process: none, message, timer, signal or condition.'],
      [
        'Intermediate event (double circle)',
        'Something that happens on the way: wait for a time, receive or send a message, signal, escalate …',
      ],
      [
        'Boundary event (on an activity’s border)',
        'Reacts while the activity runs — e.g. a timer after 2 days. Solid: stops the activity; dashed: runs alongside.',
      ],
      [
        'End event (thick circle)',
        'Where a path ends: none, message, error, escalation, signal, compensation, or terminate (stops everything).',
      ],
    ],
  },
  {
    title: 'Gateways',
    rows: [
      ['Exclusive (X)', 'A decision: exactly one path is taken. Label each path with its answer.'],
      ['Inclusive (O)', 'One or more paths are taken, depending on conditions.'],
      ['Parallel (+)', 'All paths run at the same time; a parallel join waits for all of them.'],
      ['Event-based (pentagon)', 'Waits for whichever event happens first (message, timer …).'],
      ['Complex (*)', 'A rule decides which paths are taken or awaited.'],
    ],
  },
  {
    title: 'Data, artifacts and flows',
    rows: [
      ['Data object / Data store', 'A document or record used or produced; a database or file store.'],
      ['Text annotation', 'A note attached to an element.'],
      [
        'Sequence flow (solid arrow)',
        'The order of steps inside the pool. A slash marks the default path; a diamond a conditional one.',
      ],
      ['Message flow (dashed arrow)', 'A message between pools — e.g. to an external partner.'],
    ],
  },
];

export function NotationModal({ onClose }: { onClose: () => void }) {
  const [xml, setXml] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [tab, setTab] = useState<'diagram' | 'meaning'>('diagram');
  useEffect(() => {
    fetch('/bpmn-notation.bpmn')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('The notation reference could not be loaded.'))))
      .then(setXml)
      .catch(setErr);
  }, []);
  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <Shapes size={18} /> BPMN 2.0 notation
        </span>
      }
      onClose={onClose}
    >
      <div className="notation">
        <div className="seg" role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'diagram'}
            className={`seg__btn ${tab === 'diagram' ? 'is-on' : ''}`}
            onClick={() => setTab('diagram')}
          >
            <Shapes size={14} /> Every element
          </button>
          <button
            role="tab"
            aria-selected={tab === 'meaning'}
            className={`seg__btn ${tab === 'meaning' ? 'is-on' : ''}`}
            onClick={() => setTab('meaning')}
          >
            <BookOpen size={14} /> What each means
          </button>
        </div>
        {tab === 'diagram' &&
          (xml ? (
            <BpmnPanel xml={xml} fileName="BPMN-2.0-notation" height={560} compact />
          ) : err ? (
            <ErrorBox error={err} />
          ) : (
            <Loading shape="model" chip height={420} label="Loading the diagram…" />
          ))}
        {tab === 'meaning' && (
          <div className="notation__groups">
            {GROUPS.map((g) => (
              <section key={g.title}>
                <h4>{g.title}</h4>
                <dl>
                  {g.rows.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        )}
        <p className="small muted">
          All of these can be drawn on the Model tab (palette on the left, wrench to change a type) and generated by the
          Model builder — on screen or from the Excel template.
        </p>
      </div>
    </Modal>
  );
}
