/** The form for a new process: its sections, filled one after the other. Used by the journeys of the process and of the roles. */
import type { ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Plus, Workflow } from 'lucide-react';

import { FormSection } from '@/components/form';
import { SectionNav, SECTIONS, type SectionId } from '@/pages/library/SectionNav';
import { MissingFields, ScoreEditor } from '@/pages/library/finalL3';
import { computePriority, CRITERIA_FALLBACK } from '@/pages/library/finalL3Data';

import { P } from './example/example';
import { Dialog, Fill, glide, Pick, still } from './kit';

/** `on`: the open section, the ones before are filled. `left`: required fields that are still empty. */
export function ProcessForm({
  on,
  left,
  up,
  children,
}: {
  on: SectionId;
  left: string[];
  up?: number;
  children: ReactNode;
}) {
  const at = SECTIONS.findIndex((s) => s.id === on);
  return (
    <Dialog
      wide
      up={up}
      icon={Workflow}
      title="New process"
      note="under ACM · Accounting Management"
      foot={
        <>
          <span className="small muted jy-left">
            <b className="req">*</b> Required
          </span>
          <span className="btn btn--ghost">Cancel</span>
          {at > 0 && (
            <span className="btn btn--ghost">
              <ChevronLeft size={14} /> Back
            </span>
          )}
          {at < SECTIONS.length - 1 && (
            <span className="btn" data-c="next">
              Next <ChevronRight size={14} />
            </span>
          )}
          <span className="btn btn--primary" data-c="create">
            <Plus size={14} /> Create process
          </span>
        </>
      }
    >
      <div className="level-path">
        {['Function', 'Sub-function', 'Process'].map((x, i) => (
          <span key={x} className={i === 2 ? 'is-current' : 'is-done'}>
            L{i + 1} {x}
          </span>
        ))}
      </div>
      {left.length > 0 && (
        <div className="gate-banner">
          <AlertTriangle size={16} />
          <span>
            You can save now and complete the required fields later, before the activities are detailed.
            <MissingFields items={left} tone="text" />
          </span>
        </div>
      )}
      <div className="wizard">
        <SectionNav
          on={on}
          missing={(id) => SECTIONS.findIndex((s) => s.id === id) > at && id !== 'H' && !!left.length}
        />
        <div className="wizard__body" key={on}>
          {children}
        </div>
      </div>
    </Dialog>
  );
}

/** The required fields in the order of the form, with the section they stand in. */
const FIELDS: [SectionId, string][] = [
  ['A', 'Standard Process Name'],
  ['A', 'Description / Purpose'],
  ['B', 'Trigger (start) - Input'],
  ['B', 'Outcome (end) - Output'],
  ['C', 'Process SME'],
  ['C', 'Process Owner'],
  ['C', 'Job Family'],
  ['C', 'Sub-Job Family'],
  ['D', 'KPIs'],
  ['E', 'Applicable Entities'],
  ['E', 'Applicable Domain'],
  ['E', 'Applicable in Projects'],
  ['E', 'Offshore / Onshore'],
  ['F', 'Executing Systems'],
  ['F', 'Automation Level'],
  ['G', 'Prioritization scores'],
];
export const LEFT = (filled: number) => FIELDS.slice(filled).map((f) => f[1]);
/** How many of the moments have passed. */
export const passed = (t: number, ...moments: number[]) => moments.filter((x) => t > x).length;

type At = { t: number; from: number };

export const Identity = ({ t, from, speed = 1 }: At & { speed?: number }) => (
  <ProcessForm
    on="A"
    left={LEFT(
      passed(t, from + 1 / speed + P.name.length / (42 * speed), from + 3 / speed + P.purpose.length / (52 * speed)),
    )}
    up={glide(t, from + 3 / speed, 96)}
  >
    <FormSection title="Identity">
      <Fill
        label="Process ID (Code)"
        value={P.code}
        t={t}
        from={-1}
        required
        hint={`Next free: ${P.code}. Cannot be changed later.`}
      />
      <Fill
        label="Standard Process Name"
        value={P.name}
        t={t}
        from={from + 0.9 / speed}
        speed={42 * speed}
        span={2}
        required
        hint="Verb + object, one outcome, 3 to 7 words"
      />
      <Fill label="Function" value="FIN - Finance" t={t} from={-1} required />
      <Fill label="Sub-Function" value="ACM - Accounting Management" t={t} from={-1} span={2} required />
      <Fill
        label="Description / Purpose"
        value={P.purpose}
        t={t}
        from={from + 2.9 / speed}
        speed={52 * speed}
        span={3}
        rows={3}
        required
      />
      <Fill
        label="Scope & Exclusion"
        value={P.scope}
        t={t}
        from={from + 7.7 / speed}
        speed={60 * speed}
        span={3}
        rows={2}
      />
    </FormSection>
  </ProcessForm>
);

export const Bounds = ({ t, from }: At) => (
  <ProcessForm on="B" left={LEFT(2 + passed(t, from + 1, from + 2.4))}>
    <FormSection title="Boundaries">
      <Fill
        label="Trigger (start) - Input"
        value={P.trigger}
        t={t}
        from={from + 0.3}
        span={3}
        required
        hint="The business event that starts it"
      />
      <Fill
        label="Outcome (end) - Output"
        value={P.outcome}
        t={t}
        from={from + 1.6}
        span={3}
        required
        hint="The result when it completes"
      />
    </FormSection>
  </ProcessForm>
);

export const Owners = ({ t, from }: At) => (
  <ProcessForm on="C" left={LEFT(4 + passed(t, from + 1.1, from + 2.1, from + 2.7, from + 3.2))}>
    <FormSection title="Ownership">
      <Fill label="Process SME" value={P.sme} t={t} from={from + 0.3} required span={3} hint="Group Coordinator" />
      <Fill
        label="Process Owner"
        value={P.owner}
        t={t}
        from={from + 1.4}
        required
        span={3}
        hint="Functional Head / Group Leader"
      />
      <Fill label="Job Family" value={P.family} t={t} from={from + 2.6} select required />
      <Fill label="Sub-Job Family" value={P.subFamily} t={t} from={from + 3.1} select required />
    </FormSection>
  </ProcessForm>
);

/** `sla` false: left out, so that the approvers can ask for it. */
export const Performance = ({ t, from, sla = true }: At & { sla?: boolean }) => (
  <ProcessForm on="D" left={LEFT(8 + passed(t, from + 1.6))}>
    <FormSection title="Performance">
      <Fill
        label="KPIs"
        value={P.kpi}
        t={t}
        from={from + 0.3}
        span={3}
        rows={2}
        required
        hint="One per line, with the target"
      />
      <Fill
        label="SLA"
        value={sla ? P.sla : ''}
        t={t}
        from={from + 1.7}
        speed={60}
        span={3}
        rows={2}
        hint="Recommended. One per line"
      />
      <Fill label="Frequency" value={P.frequency} t={t} from={from + (sla ? 3 : 1.8)} select />
      <Fill label="Volume" value={P.volume} t={t} from={from + (sla ? 3.3 : 2)} span={2} />
    </FormSection>
  </ProcessForm>
);

export const Applies = ({ t, from }: At) => (
  <ProcessForm on="E" left={LEFT(9 + passed(t, from + 0.5, from + 1.1, from + 1.9, from + 2.4))}>
    <FormSection title="Applicability">
      <Pick
        label="Applicable Entities"
        values={[P.entity]}
        t={t}
        from={from + 0.4}
        required
        span={3}
        hint="The business units it applies to: they place it in the Organization Structure"
      />
      <Pick label="Applicable Domain" values={P.domains} t={t} from={from + 1} required span={3} />
      <Fill label="Applicable in Projects" value={P.projects} t={t} from={from + 1.8} select required />
      <Fill label="Offshore / Onshore" value={P.location} t={t} from={from + 2.3} select required />
    </FormSection>
  </ProcessForm>
);

export const Systems = ({ t, from }: At) => (
  <ProcessForm on="F" left={LEFT(13 + passed(t, from + 0.6, from + 1.3))}>
    <FormSection title="Systems">
      <Pick label="Executing Systems" values={[P.systems]} t={t} from={from + 0.5} required span={3} />
      <Fill label="Automation Level" value={P.automation} t={t} from={from + 1.2} select required span={2} />
    </FormSection>
  </ProcessForm>
);

/** Ten criteria, `every` seconds each; the list moves along. */
export function Scores({ t, from, every }: At & { every: number }) {
  const n = Math.max(0, Math.min(10, Math.floor((t - from) / every)));
  const known = Object.fromEntries(CRITERIA_FALLBACK.slice(0, n).map((c) => [c.key, P.scores[c.key]]));
  const done = computePriority(known, CRITERIA_FALLBACK).percent !== null;
  return (
    <ProcessForm on="G" left={LEFT(done ? 16 : 15)} up={done ? 34 : 104}>
      <fieldset className="form-section jy-scores">
        <legend>Prioritization</legend>
        <div style={{ '--up': `${glide(t, from + 3 * every, 560, 6.5 * every)}px` } as React.CSSProperties}>
          <ScoreEditor value={known} onChange={still} />
        </div>
      </fieldset>
    </ProcessForm>
  );
}
