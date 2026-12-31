import type { StepGroup } from '@/api/types';

/** What “Start detailing” makes of the TO-BE activities: headings become activities with their steps as tasks. */
export function planned(groups: StepGroup[]): { activities: number; tasks: number } {
  const headed = groups.filter((g) => g.title);
  const loose = groups.filter((g) => !g.title).reduce((n, g) => n + g.steps.length, 0);
  return { activities: headed.length + loose, tasks: headed.reduce((n, g) => n + g.steps.length, 0) };
}
