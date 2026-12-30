import { lazy, Suspense } from 'react';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';

import { Loading } from '@/components/Loading';
import {} from '@/components/ui';

/**
 * BPMN 2.0 reference for the user guide: the event matrix and symbol lists drawn with the BPMN symbol font of
 * the modeler (the same shapes people see on the canvas), and complete example diagrams.
 */

const BpmnPanel = lazy(() => import('@/pages/library/BpmnPanel').then((m) => ({ default: m.BpmnPanel })));

// ------------------------------------------------------------------ events: which trigger is allowed where
const EVENT_COLUMNS: { group: string; label: string }[] = [
  { group: 'Start', label: 'Process' },
  { group: 'Start', label: 'Event sub-process' },
  { group: 'Start', label: 'Event sub-process, non-interrupting' },
  { group: 'Intermediate', label: 'Catching' },
  { group: 'Intermediate', label: 'Boundary, interrupting' },
  { group: 'Intermediate', label: 'Boundary, non-interrupting' },
  { group: 'Intermediate', label: 'Throwing' },
  { group: 'End', label: 'End' },
];

const s = (t: string) => `start-event-${t}`;
const sn = (t: string) => `start-event-non-interrupting-${t}`;
const c = (t: string) => `intermediate-event-catch-${t}`;
const cn = (t: string) => `intermediate-event-catch-non-interrupting-${t}`;
const th = (t: string) => `intermediate-event-throw-${t}`;
const e = (t: string) => `end-event-${t}`;
const _ = null;

const EVENT_ROWS: { name: string; text: string; cells: (string | null)[] }[] = [
  {
    name: 'None',
    text: 'No particular trigger',
    cells: [s('none'), _, _, _, _, _, 'intermediate-event-none', e('none')],
  },
  {
    name: 'Message',
    text: 'A message arrives from, or is sent to, another participant',
    cells: [
      s('message'),
      s('message'),
      sn('message'),
      c('message'),
      c('message'),
      cn('message'),
      th('message'),
      e('message'),
    ],
  },
  {
    name: 'Timer',
    text: 'A date, a deadline or a repeating cycle',
    cells: [s('timer'), s('timer'), sn('timer'), c('timer'), c('timer'), cn('timer'), _, _],
  },
  {
    name: 'Error',
    text: 'A failure that stops the activity',
    cells: [_, s('error'), _, _, c('error'), _, _, e('error')],
  },
  {
    name: 'Escalation',
    text: 'Tells a higher level without stopping the work',
    cells: [
      _,
      s('escalation'),
      sn('escalation'),
      _,
      c('escalation'),
      cn('escalation'),
      th('escalation'),
      e('escalation'),
    ],
  },
  { name: 'Cancel', text: 'Cancels a transaction', cells: [_, _, _, _, c('cancel'), _, _, e('cancel')] },
  {
    name: 'Compensation',
    text: 'Undoes work that was already completed',
    cells: [_, s('compensation'), _, _, c('compensation'), _, th('compensation'), e('compensation')],
  },
  {
    name: 'Conditional',
    text: 'A condition on the data becomes true',
    cells: [s('condition'), s('condition'), sn('condition'), c('condition'), c('condition'), cn('condition'), _, _],
  },
  {
    name: 'Signal',
    text: 'A broadcast that anyone listening can catch',
    cells: [s('signal'), s('signal'), sn('signal'), c('signal'), c('signal'), cn('signal'), th('signal'), e('signal')],
  },
  {
    name: 'Link',
    text: 'An off-page connector inside one process',
    cells: [_, _, _, c('link'), _, _, th('link'), _],
  },
  {
    name: 'Terminate',
    text: 'Ends the whole process instance at once',
    cells: [_, _, _, _, _, _, _, e('terminate')],
  },
];

export function EventMatrix() {
  return (
    <div className="bpmn-ref-matrix">
      <table>
        <thead>
          <tr>
            <th rowSpan={2}>Trigger</th>
            <th colSpan={3}>Start</th>
            <th colSpan={4}>Intermediate</th>
            <th>End</th>
          </tr>
          <tr>
            {EVENT_COLUMNS.map((col) => (
              <th key={`${col.group}-${col.label}`} className="bpmn-ref-matrix__sub">
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {EVENT_ROWS.map((r) => (
            <tr key={r.name}>
              <th scope="row">
                <strong>{r.name}</strong>
                <small>{r.text}</small>
              </th>
              {r.cells.map((cell, i) =>
                cell ? (
                  <td key={i} title={`${r.name} — ${EVENT_COLUMNS[i].group} · ${EVENT_COLUMNS[i].label}`}>
                    <i className={`bpmn-ref-glyph bpmn-icon-${cell}`} aria-hidden />
                    <span className="sr-only">
                      {r.name} {EVENT_COLUMNS[i].group} {EVENT_COLUMNS[i].label}
                    </span>
                  </td>
                ) : (
                  <td key={i} className="bpmn-ref-matrix__none" aria-label="not allowed">
                    —
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ symbol lists
export type FlowKind = 'sequence' | 'default' | 'conditional' | 'message' | 'association' | 'data';
export interface SymbolItem {
  /** bpmn-font glyph name without the bpmn-icon- prefix */
  icon?: string;
  /** a connecting line instead of a glyph */
  flow?: FlowKind;
  title: string;
  text: string;
}

function FlowLine({ kind }: { kind: FlowKind }) {
  const dashed = kind === 'message' ? '6 4' : kind === 'association' || kind === 'data' ? '2 3' : undefined;
  return (
    <svg viewBox="0 0 64 24" width="64" height="24" aria-hidden className="bpmn-ref-flow">
      <line x1="6" y1="12" x2="54" y2="12" stroke="currentColor" strokeWidth="1.6" strokeDasharray={dashed} />
      {kind === 'message' && (
        <circle cx="6" cy="12" r="3.5" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
      )}
      {kind === 'default' && <line x1="11" y1="17" x2="17" y2="7" stroke="currentColor" strokeWidth="1.6" />}
      {kind === 'conditional' && (
        <path d="M4 12 L10 8 L16 12 L10 16 Z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
      )}
      {kind === 'message' ? (
        <path d="M54 7 L62 12 L54 17 Z" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
      ) : kind === 'association' ? null : kind === 'data' ? (
        <path d="M55 7 L62 12 L55 17" fill="none" stroke="currentColor" strokeWidth="1.4" />
      ) : (
        <path d="M54 7 L62 12 L54 17 Z" fill="currentColor" />
      )}
    </svg>
  );
}

export function SymbolGrid({ items }: { items: SymbolItem[] }) {
  return (
    <div className="bpmn-ref-symbols">
      {items.map((it) => (
        <div key={it.title} className="bpmn-ref-symbol">
          <span className="bpmn-ref-symbol__shape">
            {it.icon ? (
              <i className={`bpmn-ref-glyph bpmn-icon-${it.icon}`} aria-hidden />
            ) : (
              <FlowLine kind={it.flow ?? 'sequence'} />
            )}
          </span>
          <span>
            <strong>{it.title}</strong>
            <span className="bpmn-ref-symbol__text">{it.text}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ example diagrams
export function BpmnExample({ xml, height = 420, caption }: { xml: string; height?: number; caption?: string }) {
  return (
    <figure className="bpmn-ref-example">
      <Suspense fallback={<Loading shape="model" chip height={height} label="Loading the diagram…" />}>
        <BpmnPanel xml={xml} compact height={height} fileName="bpmn-example" />
      </Suspense>
      {caption && <figcaption className="small muted">{caption}</figcaption>}
    </figure>
  );
}
