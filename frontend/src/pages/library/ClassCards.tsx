/** The change classes a submission chooses from. */
import type { ChangeClass } from '@/api/types';

const CHANGE_CLASSES: { id: ChangeClass; title: string; example: string; approver: string }[] = [
  { id: 'editorial', title: 'Editorial', example: 'Spelling, formatting', approver: 'Process SME' },
  { id: 'minor', title: 'Minor', example: 'Attribute value, task wording', approver: 'Process owner' },
  { id: 'major', title: 'Major', example: 'New activity, changed role or control', approver: 'Owner and SME' },
  {
    id: 'structural',
    title: 'Structural',
    example: 'Split, merge, new or retired L3',
    approver: 'Group leader / head of department',
  },
];

export function ClassCards({ value, onPick }: { value: ChangeClass | ''; onPick?: (c: ChangeClass) => void }) {
  return (
    <div className="class-cards" role="radiogroup" aria-label="Change class">
      {CHANGE_CLASSES.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          className={`class-card ${value === c.id ? 'is-on' : ''}`}
          data-c={c.id}
          onClick={() => onPick?.(c.id)}
        >
          <strong>{c.title}</strong>
          <span className="small muted">{c.example}</span>
        </button>
      ))}
    </div>
  );
}
