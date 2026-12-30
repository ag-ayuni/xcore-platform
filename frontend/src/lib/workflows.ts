/** Approval workflows: names of the steps, and the queries. */
import { useApi } from '@/api/hooks';
import type { ChangeClass, WorkflowLevel, WorkflowOptions, Workflow } from '@/api/types';

export const LEVEL_NAME: Record<WorkflowLevel, string> = {
  sub_function: 'Sub-function approver',
  function: 'Function approver',
  all: 'Global approver',
  any: 'Any approver of the process',
  people: 'Named people',
};
export const LEVEL_HINT: Record<WorkflowLevel, string> = {
  sub_function: 'An Approver of the sub-function (L2) of the process',
  function: 'An Approver of the function (L1) of the process',
  all: 'An Approver of the whole library',
  any: 'Any Approver whose access covers the process',
  people: 'The people you name, whatever their role',
};
export const CLASS_NAME: Record<ChangeClass, string> = {
  editorial: 'Editorial',
  minor: 'Minor',
  major: 'Major',
  structural: 'Structural',
};

/** “Quality review”, or who decides when the step has no name of its own. */
export const stepTitle = (s: { name: string; level: WorkflowLevel }) => s.name || LEVEL_NAME[s.level];

export const useWorkflows = () => useApi<Workflow[]>(['workflows'], '/governance/workflows/');
export const useWorkflowOptions = (version: number, change_class: ChangeClass) =>
  useApi<WorkflowOptions>(['workflow-options'], '/governance/workflows/options/', { version, change_class });
