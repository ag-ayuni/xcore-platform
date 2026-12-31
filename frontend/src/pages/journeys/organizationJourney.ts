/**
 * Journey 2: the Organization Structure in its views and with its filters. It plays on the real chart with the data the person can
 * see; what is chosen on the way (a unit, a function, a job family) is picked from that data.
 */
import type { OrganizationData } from '@/api/types';
import { shown } from '@/lib/codes';
import type { OrgStart } from '@/pages/organization/OrganizationPage';
import {
  facetsOf,
  filterData,
  jobFamilies,
  NO_FILTER,
  type Filter,
  type Progress,
  STATES,
} from '@/pages/organization/structure';

import type { Step } from './clock';

export type OrgScene = Omit<OrgStart, 'n'>;

/** The entry with the highest number that is not everything, so that choosing it changes the chart. */
function best<T>(rows: T[], n: (x: T) => number, all: number): T | undefined {
  const some = rows.filter((x) => n(x) > 0).sort((a, b) => n(b) - n(a));
  return some.find((x) => n(x) < all) ?? some[0];
}

const VIEWS = 'Look at it from every side';
const FILTERS = 'Narrow it with filters';
const FIND = 'Find and share';

const box = (section: string, label: string) => `.org-facet[aria-label="${section}"] .org-choice__name::${label}`;
/** On a narrow window the filters are closed at first. */
const openFilters = (at: number) => ({ at, to: '.org-bar__filters', click: true, unless: '.org-filters' });

export function organizationSteps(data: OrganizationData): Step<OrgScene>[] {
  const start: OrgScene = { filter: NO_FILTER, domains: false, orientation: 'down', tint: 'place', level: 'unit' };
  const all = data.processes.length;
  const facets = facetsOf(data, NO_FILTER);
  const steps: Step<OrgScene>[] = [];
  const count = (f: Partial<Filter>) => filterData(data, { ...NO_FILTER, ...f }).processes.length.toLocaleString();
  const link = (query: string) => ({ label: 'Open this view', to: `/organization${query ? `?${query}` : ''}` });

  steps.push({
    id: 'units',
    part: VIEWS,
    title: 'Start with the business units',
    text: `The chart is drawn live from the library. The five buttons at the top say how much there is on each level, and open the chart down to it. **Business units** is the shortest view.`,
    seconds: 7,
    moves: [{ at: 1.2, to: '.org-level--unit button', click: true }],
    go: link(''),
    scene: start,
  });
  steps.push({
    id: 'levels',
    part: VIEWS,
    title: 'Open it level by level',
    text: 'Click **Functions** to see who does what in every business unit, then **Sub-functions** to go one level deeper. A large chart shows shapes first; zoom in to read them.',
    seconds: 11,
    moves: [
      { at: 0.8, to: '.org-level--function button', click: true },
      { at: 5.4, to: '.org-level--sub button', click: true },
    ],
    go: link(''),
    scene: start,
  });

  const unit = data.units.find((u) => facets.units.get(u.code));
  if (unit)
    steps.push({
      id: 'branch',
      part: VIEWS,
      title: 'Follow one branch',
      text: `Click a card to open what is below it, here **${unit.name}**. The details beside the chart show its onshore and offshore share, its approved models and everything it holds.`,
      seconds: 9.5,
      moves: [{ at: 1, to: `.oc [data-key="u:${unit.code}"]`, click: true }],
      go: link(''),
      scene: start,
    });
  if (data.domains.length)
    steps.push({
      id: 'domains',
      part: VIEWS,
      title: 'Add the domains',
      text: 'Switch on **Domains** to see the domain each process serves, between the business unit and the function. A second click opens the chart down to them.',
      seconds: 9.5,
      moves: [
        { at: 1, to: '.org-level--domain button', click: true },
        // now it opens the chart down to the domains
        { at: 3.6, to: '.org-level--domain button', click: true },
      ],
      go: link(''),
      scene: start,
    });
  steps.push({
    id: 'direction',
    part: VIEWS,
    title: 'Turn the chart',
    text: '**Direction: Across** draws it from left to right, which suits wide screens and long names. **Down** is the classic organization chart.',
    seconds: 9.5,
    moves: [
      { at: 1, to: '.org-seg .seg__btn::Across', click: true },
      { at: 6, to: '.org-seg .seg__btn::Down', click: true },
    ],
    go: link(''),
    scene: { ...start, level: 'function' },
  });
  steps.push({
    id: 'colours',
    part: VIEWS,
    title: 'Change what the colours say',
    text: '**Location** marks what runs offshore. **Model status** shows how far the To-Be models are: approved, in work, or not modelled yet.',
    seconds: 9.5,
    moves: [
      { at: 1, to: '.org-seg .seg__btn::Model status', click: true },
      { at: 6, to: '.org-seg .seg__btn::Location', click: true },
    ],
    go: link(''),
    scene: { ...start, level: 'function' },
  });

  // ------------------------------------------------------------ filters
  const place = (['Offshore', 'Onshore'] as const).find((p) => facets.delivery[p] > 0 && facets.delivery[p] < all);
  if (place)
    steps.push({
      id: 'location',
      part: FILTERS,
      title: 'Filter by location',
      text: `One click on **${place}** leaves ${count({ delivery: place })} of ${all.toLocaleString()} processes. The number beside every choice says what it would show together with what is chosen already.`,
      seconds: 8.5,
      moves: [openFilters(0.2), { at: 1.6, to: box('Location', place), click: true }],
      go: link(`delivery=${place.toLowerCase()}`),
      scene: start,
    });
  const oneUnit = best(data.units, (u) => facets.units.get(u.code) ?? 0, all);
  if (oneUnit)
    steps.push({
      id: 'unit',
      part: FILTERS,
      title: 'Filter by business unit',
      text: `Choose one or several units. **${oneUnit.name}** alone has ${count({ units: [oneUnit.code] })} processes.`,
      seconds: 8,
      moves: [openFilters(0.2), { at: 1.6, to: box('Business unit', oneUnit.name), click: true }],
      go: link(`unit=${oneUnit.code}`),
      scene: start,
    });
  const state = (['approved', 'work', 'none'] as Progress[]).find((x) => facets.progress[x] > 0);
  if (state) {
    const label = STATES.find((x) => x.id === state)!.label;
    steps.push({
      id: 'model',
      part: FILTERS,
      title: 'Filter by the state of the model',
      text: `**${label}** shows ${count({ progress: [state] })} processes and where they stand in the organization.`,
      seconds: 8,
      moves: [openFilters(0.2), { at: 1.6, to: box('To-Be model', label), click: true }],
      go: link(`model=${state}`),
      scene: { ...start, tint: 'model' },
    });
  }
  // the first in the list that has more than one sub-function: it is in sight without scrolling far
  const parts = (code: string) => data.sub_functions.filter((s) => s.parent === code && facets.subs.get(s.code));
  const fn = data.functions.slice(0, 7).find((f) => facets.functions.get(f.code) && parts(f.code).length > 1);
  if (fn) {
    const sub = parts(fn.code)[0];
    steps.push({
      id: 'function',
      part: FILTERS,
      title: 'Filter by function and sub-function',
      text: `Tick **${fn.name}** for the whole function. For a part of it, open the arrow, untick the function and tick **${sub.name}**.`,
      seconds: 13,
      moves: [
        openFilters(0.2),
        { at: 1.6, to: box('Function and sub-function', fn.name), click: true },
        {
          at: 5.6,
          to: `.org-choice__fold[aria-label$="sub-functions of ${fn.name.replaceAll('"', '\\"')}"]`,
          click: true,
        },
        // as long as the whole function is ticked, a click on a part would take that part away
        { at: 7.4, to: box('Function and sub-function', fn.name), click: true },
        {
          at: 9.2,
          to: `.org-facet[aria-label="Function and sub-function"] .org-choice-subs .org-choice__name::${sub.name}`,
          click: true,
        },
      ],
      go: link(`sub=${sub.code}`),
      scene: start,
    });
  }
  const family = jobFamilies(data)
    .slice(0, 7)
    .find((f) => facets.families.get(f.code));
  if (family)
    steps.push({
      id: 'family',
      part: FILTERS,
      title: 'Filter by job family',
      text: `Job families say who does the work. **${family.name}** works on ${count({ families: [family.code] })} processes; its sub-job families are one click below.`,
      seconds: 9,
      moves: [openFilters(0.2), { at: 1.6, to: box('Job family and sub-job family', family.name), click: true }],
      go: link(`family=${encodeURIComponent(family.code)}`),
      scene: start,
    });
  if (place && oneUnit)
    steps.push({
      id: 'combine',
      part: FILTERS,
      title: 'Combine them, then clear them',
      text: `Filters work together: **${oneUnit.name}** and **${place}** leave ${count({ units: [oneUnit.code], delivery: place })} processes. What is chosen stands above the chart as chips; **Clear all** brings the whole organization back.`,
      seconds: 12,
      moves: [
        openFilters(0.2),
        { at: 1.6, to: box('Business unit', oneUnit.name), click: true },
        { at: 4.4, to: box('Location', place), click: true },
        { at: 8.6, to: '.org-chips__clear', click: true },
      ],
      go: link(`unit=${oneUnit.code}&delivery=${place.toLowerCase()}`),
      scene: start,
    });

  // ------------------------------------------------------------ find
  const wanted = data.processes.find((p) => p.approved) ?? data.processes.find((p) => p.version) ?? data.processes[0];
  if (wanted)
    steps.push({
      id: 'find',
      part: FIND,
      title: 'Find one process',
      text: 'Write a code or a few words. The first result opens its branch and shows its details: location, business units, job family, owner and model version.',
      seconds: 11,
      moves: [
        { at: 0.8, to: '.org-find input', click: true, type: shown(wanted.code) },
        { at: 5, to: '#org-found button', click: true },
      ],
      go: { label: 'Open this process', to: `/library/${wanted.code}` },
      scene: start,
    });
  steps.push({
    id: 'share',
    part: FIND,
    title: 'Share what you see',
    text: '**Image** saves the chart as a picture for a report, **Full screen** shows it in a meeting. The filters stand in the address of the page, so a copied link opens the same view.',
    seconds: 9.5,
    moves: [
      { at: 1, to: '.org-bar .btn::Image' },
      { at: 4.6, to: '.org-bar .btn::Full screen' },
    ],
    go: link(''),
    scene: { ...start, level: 'function' },
  });
  return steps;
}
