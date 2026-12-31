/** The eight sections of the process profile at the left of its form. */
export type SectionId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

// eslint-disable-next-line react-refresh/only-export-components -- the list belongs to its menu
export const SECTIONS: { id: SectionId; title: string; hint: string }[] = [
  { id: 'A', title: 'Identity', hint: 'ID, name, purpose, scope' },
  { id: 'B', title: 'Boundaries', hint: 'Trigger, outcome, previous / next' },
  { id: 'C', title: 'Ownership', hint: 'SME, owner, job family' },
  { id: 'D', title: 'Performance', hint: 'KPIs, SLA, frequency, volume' },
  { id: 'E', title: 'Applicability', hint: 'Entities, domains, projects, location' },
  { id: 'F', title: 'Systems', hint: 'Executing systems, automation' },
  { id: 'G', title: 'Prioritization', hint: 'Ten criteria, 1–5' },
  { id: 'H', title: 'Governance', hint: 'State, version, status' },
];

export function SectionNav({
  on,
  wrong,
  missing,
  onPick,
}: {
  on: SectionId;
  wrong?: (id: SectionId) => boolean;
  missing: (id: SectionId) => boolean;
  onPick?: (id: SectionId) => void;
}) {
  return (
    <nav className="wizard__nav" aria-label="Sections">
      {SECTIONS.map((x, i) => (
        <button
          key={x.id}
          type="button"
          className={`wizard__step ${on === x.id ? 'is-on' : ''} ${wrong?.(x.id) ? 'has-error' : ''} ${
            missing(x.id) ? 'has-missing' : ''
          }`}
          onClick={() => onPick?.(x.id)}
        >
          <span className="wizard__n">{i + 1}</span>
          <span>
            <strong>{x.title}</strong>
            <small>{x.hint}</small>
          </span>
        </button>
      ))}
    </nav>
  );
}
