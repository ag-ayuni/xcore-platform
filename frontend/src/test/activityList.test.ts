import { describe, expect, it } from 'vitest';

import { shown } from '@/lib/codes';
import { planned } from '@/pages/library/activityList';

describe('the TO-BE activities of a process', () => {
  it('says what the detailing will start with', () => {
    expect(planned([{ title: '', from: 1, steps: ['One', 'Two'] }])).toEqual({ activities: 2, tasks: 0 });
    const parts = [
      { title: 'A. Plan', from: 1, steps: ['One', 'Two'] },
      { title: 'B. Do', from: 3, steps: ['Three'] },
    ];
    expect(planned(parts)).toEqual({ activities: 2, tasks: 3 });
  });
});

describe('codes', () => {
  it('are shown as the Process Data Bank writes them', () => {
    expect(['PDM~1', 'PDM', 'PIM-PDM-07-001', null].map(shown)).toEqual(['PDM', 'PDM', 'PIM-PDM-07-001', '']);
  });
});
