/**
 * The example of the first journey: ACM-FIN-13-094 as it stands in the accounts payable pack of the library, with the quality result
 * the application gave for it. The approval follows the “Standard approval” workflow. The pictures of the journey only replay it.
 */
export const P = {
  code: 'ACM-FIN-13-094',
  name: 'Create the accounting entries for the subcontractors accruals',
  purpose:
    'Accrue the cost of the work done by subcontractors from the approved interim payment applications (IPA), so that project costs are recognised in the period. The accrual entry is created and transferred to the GL by a scheduled process.',
  scope: 'In: IPA notification to the accrual journal in the GL. Out: the IPC invoice that reverses the accrual.',
  trigger: 'IPA notification received',
  outcome: 'Accrual posted in the GL',
  sme: 'Group Coordinator, AP and AR',
  owner: 'Accounting Group Leader',
  family: 'Finance',
  subFamily: 'Accounting',
  kpi: 'IPAs accrued in the period they are received >= 98%',
  sla: 'IPA reviewed and submitted within 2 working days of the notification',
  frequency: 'Monthly',
  volume: '~100 IPAs / month',
  entity: 'ISB',
  domains: ['Construction Support', 'Project Management Support'],
  projects: 'Yes',
  location: 'Offshore',
  systems: 'Oracle Fusion',
  automation: 'Partially Automated',
  scores: {
    business_impact: 4,
    financial_impact: 4,
    control_compliance: 4,
    frequency: 3,
    volume: 4,
    manual_effort: 4,
    system_enablement: 4,
    automation_potential: 4,
    data_quality: 3,
    integration_simplicity: 3,
  } as Record<string, number>,
};

export const ROLES = ['Accountant, AP and AR', 'Supervisor, AP and AR'];

export const ACTIVITIES: { name: string; role: 0 | 1; type: string; decision?: string; tasks: string[] }[] = [
  {
    name: 'Register the IPA notification',
    role: 0,
    type: 'User task',
    tasks: [
      'Retrieve the IPA notification from the worklist',
      'Retrieve the subcontract agreement and the previous IPAs',
    ],
  },
  {
    name: 'Review the IPA and submit for approval',
    role: 0,
    type: 'User task',
    tasks: [
      'Compare the IPA rates and quantities with the subcontract agreement',
      'Submit the reviewed IPA for approval',
    ],
  },
  {
    name: 'Review and approve the IPA',
    role: 1,
    type: 'User task',
    decision: 'Is the IPA approved?  Approved → 04 · Returned → 02',
    tasks: [
      'Review the IPA values against the agreement and the progress',
      'Approve the IPA or return it with comments',
    ],
  },
  {
    name: 'Create and transfer the accrual entry',
    role: 0,
    type: 'Service task',
    tasks: [
      'Run the scheduled process that creates the subcontractor accrual journal',
      'Transfer the accrual journal to the General Ledger',
    ],
  },
  {
    name: 'Verify the accrual posted in the GL',
    role: 0,
    type: 'User task',
    tasks: [
      'Compare the accrual journal with the approved IPA amount and the project',
      'Run the scheduled process again for an accrual that failed or was not created',
    ],
  },
];

/** What the Quality tab says about it. */
export const QUALITY = {
  score: 93,
  passed: 26,
  total: 28,
  levels: [
    ['L3 process', 8, 8],
    ['L4 activities', 7, 7],
    ['L5 tasks', 8, 8],
    ['Model & governance', 3, 5],
  ] as [string, number, number][],
};
