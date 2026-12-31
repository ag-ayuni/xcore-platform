/** Do the parts of a process fit together? TO-BE activities, process details, activities and tasks of the model, side by side. */
import { CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { DataQuality, QualityFit } from '@/api/types';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, Empty } from '@/components/ui';

import { toneOf } from './grades';

const STATUS: Record<QualityFit, { label: string; tone: string }> = {
  related: { label: 'Fits', tone: 'ok' },
  general: { label: 'General wording', tone: 'muted' },
  check: { label: 'To check', tone: 'bad' },
};
const COMPARED: Record<string, { with: string; none: string }> = {
  'TO-BE activities': {
    with: 'compared with the name, the details and the sub-function',
    none: 'The process has no TO-BE activities.',
  },
  'Process details': {
    with: 'compared with the name and the TO-BE activities',
    none: 'Purpose, scope, trigger, outcome and KPIs are empty, so there is nothing to compare yet.',
  },
  'Model activities': { with: 'compared with the whole process', none: 'The process has no model yet.' },
  Tasks: { with: 'compared with their activity and the process', none: 'The model has no tasks yet.' },
};

interface Line {
  key: string;
  label: string;
  text: string;
  status: QualityFit;
  match: number;
  closer: string;
}

const RANK: Record<QualityFit, number> = { check: 0, general: 1, related: 2 };
const LINES: Column<Line>[] = [
  { id: 'text', label: 'Text', sort: (l) => l.text },
  { id: 'fits', label: 'Fits the process?', sort: (l) => RANK[l.status] },
  {
    id: 'shared',
    label: 'Words shared',
    first: 'asc',
    title: 'Share of its main words that stand around the process',
    sort: (l) => l.match,
  },
  { id: 'closer', label: 'Words fit better', sort: (l) => l.closer },
];

function Lines({ title, first, lines, note }: { title: string; first: string; lines: Line[]; note?: string }) {
  const table = useTable(`context-${first}`, lines, [{ id: 'label', label: first, sort: (l) => l.label }, ...LINES]);
  if (!lines.length) return null;
  return (
    <section className="card card--flush dq-lines">
      <h3>{title}</h3>
      {note && <p className="small">{note}</p>}
      <div className="kpi-scroll">
        <DataTable table={table} className="dq-table">
          <tbody>
            {table.rows.map((l) => (
              <tr key={l.key} className={l.status === 'check' ? 'is-check' : ''}>
                <td className="dq-lines__label">{l.label}</td>
                <td>{l.text}</td>
                <td>
                  <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
                </td>
                <td>
                  <span className="dq-share">
                    <i style={{ width: `${l.match}%` }} />
                  </span>
                  {l.match}%
                </td>
                <td className="small">{l.closer || '–'}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>
    </section>
  );
}

export function Relevance({ d }: { d: DataQuality }) {
  const c = d.context;
  if (!c?.parts.length) return <Empty>This process is not in use, so its parts are not compared.</Empty>;
  const whole = d.findings.find((f) => f.check === 'matched');
  return (
    <>
      <div className="dq-parts">
        {c.parts.map((p) => {
          const tone = p.match === null ? 'off' : toneOf(p.match);
          return (
            <div key={p.name} className={`dq-part is-${tone}`}>
              <span>{p.name}</span>
              {p.compared ? (
                <>
                  <strong>{p.match === null ? 'General wording' : `${p.match}% fit`}</strong>
                  <small>
                    {p.related} fit · {p.general} general · {p.check} to check
                  </small>
                  <small className="muted">{COMPARED[p.name]?.with}</small>
                </>
              ) : (
                <>
                  <strong className="muted">Not compared</strong>
                  <small className="muted">{COMPARED[p.name]?.none}</small>
                  {p.name === 'Process details' && <Link to={`/library/${d.node.code}`}>Open the process</Link>}
                </>
              )}
            </div>
          );
        })}
      </div>
      <Lines
        title="Process details and the TO-BE activities"
        first="Field"
        lines={c.details.map((x) => ({ ...x, key: x.field, label: x.field }))}
      />
      <Lines
        title="TO-BE activities and the process"
        first="Step"
        note={whole && `${whole.detail} So every step is to check, also where it uses the words of the sub-function.`}
        lines={(d.activities ?? []).map((x) => ({ ...x, key: `${x.no}`, label: `Step ${x.no}` }))}
      />
      <Lines
        title="Activities of the model and the process"
        first="No."
        lines={c.model.map((x, i) => ({ ...x, key: `${i}`, label: `Activity ${i + 1}` }))}
      />
      <Lines
        title="Tasks and their activity"
        first="Activity"
        lines={c.tasks.map((x) => ({ ...x, key: `${x.at}-${x.no}`, label: x.activity }))}
      />
      <p className="small muted dq-note">
        <CircleHelp size={14} />
        <span>
          The check compares words, it does not understand the work: you decide. “General wording” could stand in any
          process and does not count. Details taken from a neighbour in the same sub-function may not be found, because
          both use the same words.
        </span>
      </p>
    </>
  );
}
