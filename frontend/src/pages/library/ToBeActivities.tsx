/** The TO-BE activities of a process as listed in the Process Data Bank, on the Process Details tab. */
import { ListChecks, Pencil, Sparkles } from 'lucide-react';

import type { ProcessNode } from '@/api/types';

export function ToBeActivities({
  node,
  onEdit,
  onGenerate,
}: {
  node: ProcessNode;
  onEdit?: () => void;
  onGenerate?: () => void;
}) {
  const groups = node.to_be_outline;
  if (!groups.length) return null;
  const steps = groups.reduce((n, g) => n + g.steps.length, 0);
  return (
    <section className="card tobe-list">
      <div className="card__head">
        <h3>
          <ListChecks size={17} /> TO-BE activities{' '}
          <span className="muted small">
            {steps} {steps === 1 ? 'step' : 'steps'}
            {groups.some((g) => g.title) && ` in ${groups.filter((g) => g.title).length} parts`}
          </span>
        </h3>
        <div className="row-gap">
          {onGenerate && (
            <button className="btn btn--sm" onClick={onGenerate}>
              <Sparkles size={14} /> Generate the model
            </button>
          )}
          {onEdit && (
            <button className="btn btn--sm btn--ghost" onClick={onEdit}>
              <Pencil size={14} /> Edit
            </button>
          )}
        </div>
      </div>
      {groups.map((g, i) => (
        <div key={i} className="tobe-list__part">
          {g.title && <h4>{g.title}</h4>}
          <ol start={g.from}>
            {g.steps.map((s, j) => (
              <li key={j}>{s}</li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
