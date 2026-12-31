/** The six steps of the model builder. */
import { Check, Flag, ListChecks, ShieldCheck, Sparkles, Users, Workflow } from 'lucide-react';

export const STEPS = [
  { id: 'start', title: 'Start & finish', icon: Flag },
  { id: 'roles', title: 'Roles', icon: Users },
  { id: 'activities', title: 'Activities', icon: Workflow },
  { id: 'tasks', title: 'Tasks', icon: ListChecks },
  { id: 'details', title: 'Details', icon: ShieldCheck },
  { id: 'review', title: 'Review & generate', icon: Sparkles },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

export function WizardSteps({
  on,
  reachable,
  onPick,
}: {
  on: StepId;
  reachable?: (i: number) => boolean;
  onPick?: (id: StepId) => void;
}) {
  const stepIndex = STEPS.findIndex((s) => s.id === on);
  return (
    <ol className="wiz-steps">
      {STEPS.map((s, i) => {
        const Icon = s.icon;
        return (
          <li key={s.id} className={`${s.id === on ? 'is-on' : ''} ${i < stepIndex ? 'is-done' : ''}`}>
            <button disabled={reachable && !reachable(i)} onClick={() => onPick?.(s.id)}>
              <span>{i < stepIndex ? <Check size={13} /> : <Icon size={13} />}</span>
              {s.title}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
