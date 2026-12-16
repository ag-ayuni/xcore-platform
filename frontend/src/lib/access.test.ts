import { describe, expect, it } from 'vitest';

import type { Grant } from '@/api/types';

import { grantSummary } from './access';

const g = (role: Grant['role'], scope: string | null): Grant => ({
  id: Math.random(),
  role,
  role_label: role,
  scope,
  scope_name: '',
  scope_level: scope ? 'sub_function' : 'all',
  path: '',
  note: '',
});

describe('grantSummary', () => {
  it('summarises global and scoped grants per role', () => {
    expect(grantSummary([g('modeler', 'PRO'), g('modeler', 'CBC'), g('viewer', null)])).toBe(
      'Modeler @ PRO, CBC · Global viewer',
    );
  });
  it('labels administrators and users without access', () => {
    expect(grantSummary([], true)).toBe('Administrator');
    expect(grantSummary([])).toBe('No access yet');
  });
});
