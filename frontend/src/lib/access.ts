import type { Grant, GrantRole, Me, ScopeLevel } from '@/api/types';

import { shown } from './codes';

export const ROLE_LABEL: Record<GrantRole, string> = { modeler: 'Modeler', approver: 'Approver', viewer: 'Viewer' };
export const ROLE_HINT: Record<GrantRole, string> = {
  modeler: 'Creates and changes nodes, main data and BPMN models; submits versions for approval',
  approver: 'Decides on approval steps for processes in scope (never on their own submissions)',
  viewer: 'Reads the repository and the index in scope',
};
export const LEVEL_LABEL: Record<ScopeLevel, string> = {
  all: 'Whole library',
  function: 'Function',
  sub_function: 'Sub-function',
};
export const NODE_LEVEL: Record<number, ScopeLevel> = { 1: 'function', 2: 'sub_function' };

/** "Global modeler · Approver @ PRO" — a one-line summary of a user's access. */
export function grantSummary(grants: Grant[], isAdmin = false): string {
  if (isAdmin) return 'Administrator';
  if (!grants.length) return 'No access yet';
  const byRole = new Map<GrantRole, string[]>();
  for (const g of grants) byRole.set(g.role, [...(byRole.get(g.role) ?? []), g.scope ?? 'ALL']);
  return [...byRole.entries()]
    .map(([role, scopes]) =>
      scopes.includes('ALL')
        ? `Global ${ROLE_LABEL[role].toLowerCase()}`
        : `${ROLE_LABEL[role]} @ ${scopes.map(shown).join(', ')}`,
    )
    .join(' · ');
}

export const meSummary = (me: Me | null) => (me ? grantSummary(me.grants, me.is_admin) : '');
