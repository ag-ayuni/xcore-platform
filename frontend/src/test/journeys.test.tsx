/** The journeys: the pointer finds what it presses, and the chart journey is made from the data at hand. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { OrganizationData } from '@/api/types';
import { computePriority, CRITERIA_FALLBACK } from '@/pages/library/finalL3Data';
import { find, part, TRAVEL, written, type Step } from '@/pages/journeys/clock';
import { ACTIVITIES, P } from '@/pages/journeys/example/example';
import tasksXml from '@/pages/journeys/example/tasks.bpmn?raw';
import activitiesXml from '@/pages/journeys/example/activities.bpmn?raw';
import { organizationSteps } from '@/pages/journeys/organizationJourney';
import type { Scene } from '@/pages/journeys/kit';
import { PEOPLE_STEPS } from '@/pages/journeys/peopleJourney';
import { ADDED } from '@/pages/journeys/peopleScenes';
import { PROCESS_STEPS } from '@/pages/journeys/processJourney';

/** A scene as the player draws it; the parts of the application in it need these around them. */
// drawn without a browser: React warns about the parts that measure themselves
beforeAll(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterAll(() => void vi.restoreAllMocks());

const picture = (s: Step<Scene>, t: number) => {
  const box = document.createElement('div');
  box.innerHTML = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <s.scene t={t} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return box;
};

describe.each([
  ['from a new process to an approved version', PROCESS_STEPS, 15],
  ['users, roles and governance', PEOPLE_STEPS, 17],
])('%s', (_name, steps, count) => {
  it('shows every button before the pointer presses it', () => {
    const lost: string[] = [];
    for (const s of steps)
      for (const m of s.moves)
        for (const t of [m.at, m.at + TRAVEL - 0.01])
          if (!find(picture(s, t), m.to)) lost.push(`${s.id} ${t}: ${m.to}`);
    expect(lost).toEqual([]);
  });

  it('answers a press: the picture is another one soon after', () => {
    const same: string[] = [];
    // chosen already, or nothing but a hint
    const quiet = ['[data-c=major]', '[data-c=role]'];
    for (const s of steps)
      s.moves.forEach((m, i) => {
        if (!m.click || quiet.includes(m.to)) return;
        const last = !s.moves.slice(i + 1).some((x) => x.click);
        if (last && m.at + TRAVEL + 1.6 > s.seconds) return; // the next step goes on from here
        const before = picture(s, m.at + TRAVEL - 0.05).innerHTML;
        if (picture(s, m.at + TRAVEL + 1.4).innerHTML === before) same.push(`${s.id}: ${m.to}`);
      });
    expect(same).toEqual([]);
  });

  it('ends every movement within its step, one after the other', () => {
    for (const s of steps) {
      const at = s.moves.map((m) => m.at);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      for (const x of at) expect(x + TRAVEL).toBeLessThanOrEqual(s.seconds);
    }
    expect(new Set(steps.map((s) => s.id)).size).toBe(count);
  });

  it('wears the header, the menu and the styles of the application', () => {
    for (const s of steps) {
      const box = picture(s, s.seconds);
      expect(box.querySelectorAll('.jy-win')).toHaveLength(1);
      expect(box.querySelector('.shell .topbar .module-title__name')?.textContent).toBe('Business Process Hub');
      expect(box.querySelectorAll('.sidebar .nav__item.active')).toHaveLength(1);
    }
  });
});

describe('the journey of the roles', () => {
  const step = (id: string) => PEOPLE_STEPS.find((s) => s.id === id)!;
  const menu = (id: string) => picture(step(id), step(id).seconds).querySelector('.sidebar')!.textContent!;

  it('gives each person the menu of the role', () => {
    expect(menu('scope')).toContain('Users & Access');
    for (const id of ['enter', 'return', 'approve', 'read']) expect(menu(id)).not.toContain('Users & Access');
  });

  it('has two approvers for the two steps, and a reader of everything', () => {
    expect(ADDED).toEqual([
      { role: 'modeler', scope: 'ACM' },
      { role: 'approver', scope: 'ACM' },
      { role: 'approver', scope: 'FIN' },
      { role: 'viewer', scope: null },
    ]);
  });

  it('lets the submitter never decide', () => {
    const own = picture(step('submit'), step('submit').seconds);
    expect(own.textContent).toContain('another approver must decide');
    expect(own.querySelector('[data-c=approve]')).toBeNull();
  });
});

describe('the example', () => {
  it('tells the same as the example it replays', () => {
    expect(computePriority(P.scores, CRITERIA_FALLBACK).percent).toBe(76.8);
    const plain = (x: string) => x.replaceAll('&gt;', '>').replaceAll('&amp;', '&');
    for (const a of ACTIVITIES) {
      expect(plain(activitiesXml)).toContain(`name="${a.name}"`);
      for (const t of a.tasks) expect(plain(tasksXml)).toContain(`name="${t}"`);
    }
  });
});

const process = (code: string, parent: string, unit: string, delivery: string, more = {}) => ({
  code,
  name: `Process ${code}`,
  parent,
  units: [unit],
  domains: ['D1'],
  delivery,
  job_family: 'Finance',
  sub_job_family: 'Accounting',
  approved: false,
  version: '',
  ...more,
});
const data = {
  organization: { code: 'ORG', name: 'Organization' },
  units: [
    { code: 'U1', name: 'Unit one' },
    { code: 'U2', name: 'Unit two' },
  ],
  domains: [{ code: 'D1', name: 'Domain one' }],
  functions: [{ code: 'FIN', name: 'Finance' }],
  sub_functions: [
    { code: 'ACM', name: 'Accounting', parent: 'FIN' },
    { code: 'TRM', name: 'Treasury', parent: 'FIN' },
  ],
  processes: [
    process('ACM-1', 'ACM', 'U1', 'Offshore', { approved: true, version: '1.0' }),
    process('ACM-2', 'ACM', 'U1', 'Onshore'),
    process('TRM-1', 'TRM', 'U2', 'Onshore'),
  ],
} as unknown as OrganizationData;

describe('the organization structure in every view', () => {
  it('uses what the data offers, with its real numbers', () => {
    const steps = organizationSteps(data);
    expect(steps.map((s) => s.id)).toEqual([
      'units',
      'levels',
      'branch',
      'domains',
      'direction',
      'colours',
      'location',
      'unit',
      'model',
      'function',
      'family',
      'combine',
      'find',
      'share',
    ]);
    const text = (id: string) => steps.find((s) => s.id === id)!.text;
    expect(text('location')).toContain('**Offshore** leaves 1 of 3');
    expect(text('unit')).toContain('**Unit one** alone has 2');
    expect(steps.find((s) => s.id === 'find')!.go!.to).toBe('/library/ACM-1');
  });

  it('leaves out what is not there', () => {
    const bare = {
      ...data,
      domains: [],
      processes: [process('ACM-2', 'ACM', 'U1', 'Onshore')],
    } as unknown as OrganizationData;
    const ids = organizationSteps(bare).map((s) => s.id);
    expect(ids).not.toContain('domains');
    expect(ids).not.toContain('location');
    expect(ids).toContain('find');
  });
});

it('writes and moves by the second', () => {
  expect(written('Process', 1.1, 1, 40)).toBe('Proc');
  expect([part(0, 1, 2), part(2, 1, 2), part(9, 1, 2)]).toEqual([0, 0.5, 1]);
});
