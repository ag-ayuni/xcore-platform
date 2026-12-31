/**
 * The filters of the organization chart, all in sight: one click on a location, a business unit, a model
 * state, a function or a job family.
 * The number beside each choice says how many processes it would show together with what is chosen already.
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import {
  Building2,
  Check,
  ChevronRight,
  MapPin,
  Minus,
  Network,
  PanelLeftClose,
  Users,
  Workflow,
  X,
} from 'lucide-react';

import type { OrganizationData } from '@/api/types';
import { SearchBox } from '@/components/ui';
import { shown } from '@/lib/codes';

import {
  type Branch,
  chooseFamily,
  chooseFunction,
  chooseJob,
  chooseSub,
  flip,
  isFiltered,
  jobFamilies,
  jobName,
  NO_FILTER,
  NONE,
  STATES,
  type Delivery,
  type Facets,
  type Filter,
} from './structure';

const PLACES: { id: Delivery; label: string }[] = [
  { id: 'Onshore', label: 'Onshore' },
  { id: 'Offshore', label: 'Offshore' },
  { id: 'none', label: 'Not stated' },
];

function Choice({
  on,
  part = false,
  label,
  code,
  n,
  most,
  tone,
  onClick,
}: {
  on: boolean;
  part?: boolean;
  label: string;
  code?: string;
  n: number;
  most: number;
  tone?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={part ? 'mixed' : on}
      className={`org-choice ${on || part ? 'is-on' : ''} ${n ? '' : 'is-empty'}`}
      onClick={onClick}
      title={code ? `${code} · ${label}` : label}
    >
      <span className="org-choice__box">{part ? <Minus size={11} /> : on ? <Check size={11} /> : null}</span>
      {tone && <i className={`org-choice__dot is-${tone}`} />}
      <span className="org-choice__name">{label}</span>
      <span className="org-choice__n">{n.toLocaleString()}</span>
      <span className="org-choice__bar" aria-hidden>
        <i style={{ width: `${most ? (100 * n) / most : 0}%` }} />
      </span>
    </button>
  );
}

/** One group of choices; a click on its name folds it. */
function Section({
  icon,
  title,
  n = 0,
  children,
}: {
  icon: ReactNode;
  title: string;
  n?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="org-facet" role="group" aria-label={title}>
      <h4>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {icon} {title}
          {n > 0 && <b title={`${n} chosen`}>{n}</b>}
          <ChevronRight size={14} className={open ? 'is-open' : ''} />
        </button>
      </h4>
      {open && children}
    </section>
  );
}

/** so many rows of a long list are shown at first */
const FEW = 7;

/** Choices with parts of their own: functions with sub-functions, job families with sub-job families. */
function Branches({
  rows,
  label,
  parts,
  find,
  whole,
  some,
  counts,
  partCounts,
  tag,
  onWhole,
  onPart,
}: {
  rows: Branch[];
  /** “function”, “job family” */
  label: string;
  /** “sub-functions” */
  parts: string;
  find: string;
  whole: string[];
  some: string[];
  counts: Map<string, number>;
  partCounts: Map<string, number>;
  /** the code to show with a name */
  tag?: (code: string) => string | undefined;
  onWhole: (code: string, own: string[]) => void;
  onPart: (of: string, code: string, own: string[]) => void;
}) {
  const [text, setText] = useState('');
  const term = useDeferredValue(text).trim().toLowerCase();
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const [long, setLong] = useState(false);
  const hit = (x: { code: string; name: string }) => `${tag?.(x.code) ?? ''} ${x.name}`.toLowerCase().includes(term);
  const listed = rows.flatMap((r) => {
    if (!term) return [{ ...r, seen: r.parts, open: unfolded.has(r.code) }];
    const found = r.parts.filter(hit);
    return hit(r) || found.length ? [{ ...r, seen: found.length ? found : r.parts, open: found.length > 0 }] : [];
  });
  const most = Math.max(...counts.values(), 1);
  // a long list shows its beginning and whatever is chosen, so that the next group stays near
  const short = !term && !long && listed.length > FEW + 2;
  const rowsShown = short
    ? listed.filter((r, i) => i < FEW || whole.includes(r.code) || r.parts.some((x) => some.includes(x.code)))
    : listed;
  return (
    <>
      <SearchBox value={text} onChange={setText} placeholder={find} />
      {rowsShown.map((r) => {
        const own = r.parts.map((x) => x.code);
        const chosen = own.filter((x) => some.includes(x));
        const all = whole.includes(r.code) && !chosen.length;
        return (
          <div key={r.code} className="org-choice-row">
            <button
              type="button"
              className={`org-choice__fold ${r.open ? 'is-open' : ''}`}
              aria-expanded={r.open}
              aria-label={`${r.open ? 'Hide' : 'Show'} the ${parts} of ${r.name}`}
              onClick={() => setUnfolded((s) => new Set(flip([...s], r.code)))}
            >
              <ChevronRight size={14} />
            </button>
            <Choice
              on={all}
              part={chosen.length > 0}
              label={r.name}
              code={tag?.(r.code)}
              n={counts.get(r.code) ?? 0}
              most={most}
              onClick={() => onWhole(r.code, own)}
            />
            {r.open && (
              <div className="org-choice-subs">
                {r.seen.map((x) => (
                  <Choice
                    key={x.code}
                    on={all || chosen.includes(x.code)}
                    label={x.name}
                    code={tag?.(x.code)}
                    n={partCounts.get(x.code) ?? 0}
                    most={counts.get(r.code) ?? 0}
                    onClick={() => onPart(r.code, x.code, own)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
      {!listed.length && <p className="small muted">No {label} matches.</p>}
      {!term && listed.length > FEW + 2 && (
        <button type="button" className="org-facet__more" onClick={() => setLong(!long)}>
          {short ? `Show all ${listed.length}` : 'Show fewer'}
        </button>
      )}
    </>
  );
}

interface Props {
  data: OrganizationData;
  filter: Filter;
  facets: Facets;
  onChange: (patch: Partial<Filter>) => void;
  onClose: () => void;
}

export function FilterPanel({ data, filter, facets, onChange, onClose }: Props) {
  const functions = useMemo<Branch[]>(
    () => data.functions.map((f) => ({ ...f, parts: data.sub_functions.filter((s) => s.parent === f.code) })),
    [data],
  );
  const families = useMemo(() => jobFamilies(data), [data]);
  const loose = facets.units.get(NONE) ?? 0;
  const mostUnits = Math.max(...facets.units.values(), 1);
  const places = facets.delivery;
  const states = facets.progress;
  const allPlaces = places.Onshore + places.Offshore + places.none;
  const allStates = states.approved + states.work + states.none;
  return (
    <aside className="org-filters" aria-label="Filters">
      <div className="org-filters__head">
        <strong>Filters</strong>
        {isFiltered(filter) && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange(NO_FILTER)}>
            <X size={13} /> Clear all
          </button>
        )}
        <button type="button" className="icon-btn icon-btn--sm" onClick={onClose} aria-label="Hide the filters">
          <PanelLeftClose size={16} />
        </button>
      </div>
      <div className="org-filters__sum" role="status">
        <b>{facets.shown.toLocaleString()}</b> of {data.processes.length.toLocaleString()} processes shown
        <i>
          <u style={{ width: `${(100 * facets.shown) / Math.max(1, data.processes.length)}%` }} />
        </i>
      </div>
      <div className="org-filters__body">
        <Section icon={<MapPin size={13} />} title="Location" n={filter.delivery ? 1 : 0}>
          {PLACES.filter((x) => x.id !== 'none' || places.none > 0 || filter.delivery === 'none').map((x) => (
            <Choice
              key={x.id}
              on={filter.delivery === x.id}
              label={x.label}
              n={places[x.id]}
              most={allPlaces}
              tone={x.id.toLowerCase()}
              onClick={() => onChange({ delivery: filter.delivery === x.id ? '' : x.id })}
            />
          ))}
        </Section>
        <Section icon={<Building2 size={13} />} title="Business unit" n={filter.units.length}>
          {[
            ...data.units,
            ...(loose || filter.units.includes(NONE) ? [{ code: NONE, name: 'Not assigned yet' }] : []),
          ].map((u) => (
            <Choice
              key={u.code}
              on={filter.units.includes(u.code)}
              label={u.name}
              code={u.code === NONE ? undefined : u.code}
              n={facets.units.get(u.code) ?? 0}
              most={mostUnits}
              onClick={() => onChange({ units: flip(filter.units, u.code) })}
            />
          ))}
        </Section>
        <Section icon={<Workflow size={13} />} title="To-Be model" n={filter.progress.length}>
          {STATES.map((x) => (
            <Choice
              key={x.id}
              on={filter.progress.includes(x.id)}
              label={x.label}
              n={states[x.id]}
              most={allStates}
              tone={`state-${x.id}`}
              onClick={() => onChange({ progress: flip(filter.progress, x.id) })}
            />
          ))}
        </Section>
        <Section
          icon={<Network size={13} />}
          title="Function and sub-function"
          n={filter.functions.length + filter.subs.length}
        >
          <Branches
            rows={functions}
            label="function"
            parts="sub-functions"
            find="Find a function…"
            whole={filter.functions}
            some={filter.subs}
            counts={facets.functions}
            partCounts={facets.subs}
            tag={shown}
            onWhole={(code, own) => onChange(chooseFunction(filter, code, own))}
            onPart={(of, code, own) => onChange(chooseSub(filter, of, code, own))}
          />
        </Section>
        <Section
          icon={<Users size={13} />}
          title="Job family and sub-job family"
          n={filter.families.length + filter.jobs.length}
        >
          <Branches
            rows={families}
            label="job family"
            parts="sub-job families"
            find="Find a job family…"
            whole={filter.families}
            some={filter.jobs}
            counts={facets.families}
            partCounts={facets.jobs}
            onWhole={(code, own) => onChange(chooseFamily(filter, code, own))}
            onPart={(of, code, own) => onChange(chooseJob(filter, of, code, own))}
          />
        </Section>
      </div>
    </aside>
  );
}

/** What is chosen, as chips that go with one click. */
export function FilterChips({
  data,
  filter,
  onChange,
}: {
  data: OrganizationData;
  filter: Filter;
  onChange: (patch: Partial<Filter>) => void;
}) {
  const name = (rows: { code: string; name: string }[], code: string) =>
    rows.find((r) => r.code === code)?.name ?? (code === NONE ? 'Not assigned yet' : code);
  const chips: { key: string; label: string; patch: Partial<Filter> }[] = [
    ...(filter.delivery
      ? [{ key: 'd', label: PLACES.find((p) => p.id === filter.delivery)!.label, patch: { delivery: '' as const } }]
      : []),
    ...filter.units.map((c) => ({
      key: `u${c}`,
      label: name(data.units, c),
      patch: { units: filter.units.filter((x) => x !== c) },
    })),
    ...filter.functions.map((c) => ({
      key: `f${c}`,
      label: name(data.functions, c),
      patch: { functions: filter.functions.filter((x) => x !== c) },
    })),
    ...filter.subs.map((c) => ({
      key: `s${c}`,
      label: name(data.sub_functions, c),
      patch: { subs: filter.subs.filter((x) => x !== c) },
    })),
    ...filter.progress.map((c) => ({
      key: `p${c}`,
      label: STATES.find((s) => s.id === c)!.label,
      patch: { progress: filter.progress.filter((x) => x !== c) },
    })),
    ...filter.families.map((c) => ({
      key: `j${c}`,
      label: `Job family: ${jobName(c)}`,
      patch: { families: filter.families.filter((x) => x !== c) },
    })),
    ...filter.jobs.map((c) => ({
      key: `k${c}`,
      label: `Sub-job family: ${jobName(c)}`,
      patch: { jobs: filter.jobs.filter((x) => x !== c) },
    })),
  ];
  if (!chips.length) return null;
  const most = 8;
  return (
    <div className="org-chips" aria-label="Active filters">
      {chips.slice(0, most).map((c) => (
        <button key={c.key} type="button" onClick={() => onChange(c.patch)} title={`Remove ${c.label}`}>
          {c.label} <X size={12} />
        </button>
      ))}
      {chips.length > most && <span className="small muted">and {chips.length - most} more</span>}
      <button type="button" className="org-chips__clear" onClick={() => onChange(NO_FILTER)}>
        Clear all
      </button>
    </div>
  );
}
