import type { ProjectStage } from '@/api/types';

/** Stages of the platform project, in the order a project goes through them. Set in System settings → Organization. */
export const PROJECT_STAGES: { id: ProjectStage; label: string; hint: string }[] = [
  { id: 'development', label: 'Development', hint: 'Being built. Content and screens can change at any time.' },
  { id: 'testing', label: 'Testing', hint: 'The project team tests functions and integrations.' },
  { id: 'uat', label: 'User acceptance testing', hint: 'Business users check it against their needs and sign off.' },
  { id: 'preproduction', label: 'Pre-production', hint: 'Final check with real data and settings before go-live.' },
  { id: 'pilot', label: 'Pilot', hint: 'Live for a first group of departments.' },
  { id: 'hypercare', label: 'Hypercare', hint: 'Just gone live: the project team gives extra support.' },
  { id: 'live', label: 'Live', hint: 'In normal use. The content is the official reference.' },
  { id: 'maintenance', label: 'Maintenance', hint: 'Planned work is in progress; some functions may be limited.' },
];
