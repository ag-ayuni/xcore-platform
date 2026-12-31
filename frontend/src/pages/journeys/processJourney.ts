/** Journey 1: a new process, from the empty form to the approved version. */
import type { Step } from './clock';
import * as Scenes from './processScenes';

type Scene = (p: { t: number }) => JSX.Element;

const CREATE = 'Create the process';
const DETAIL = 'Add activities and tasks';
const MODEL = 'Generate the model';
const GOVERN = 'Review and approve';

export const PROCESS_STEPS: Step<Scene>[] = [
  {
    id: 'place',
    part: CREATE,
    title: 'Choose where it belongs',
    text: 'Open the Process Repository, select the sub-function and click **Add process**. A process stands on level 3, under its function and sub-function.',
    seconds: 8.4,
    moves: [
      { at: 0.6, to: '[data-c=acm]', click: true },
      { at: 6.4, to: '[data-c=add]', click: true },
    ],
    go: { label: 'Open the Process Repository', to: '/library' },
    scene: Scenes.Place,
  },
  {
    id: 'identity',
    part: CREATE,
    title: 'Give it an identity',
    text: 'The Hub proposes the next free code. Write the standard name, the purpose and what is in and out of scope.',
    seconds: 12.5,
    moves: [{ at: 11.2, to: '[data-c=next]', click: true }],
    scene: Scenes.Identity,
  },
  {
    id: 'boundaries',
    part: CREATE,
    title: 'Set its boundaries and owners',
    text: 'One event starts the process and one result ends it. Name the Process SME, the Process Owner and the job family that does the work.',
    seconds: 10.6,
    moves: [
      { at: 4.5, to: '[data-c=next]', click: true },
      { at: 9.4, to: '[data-c=next]', click: true },
    ],
    scene: Scenes.Boundaries,
  },
  {
    id: 'profile',
    part: CREATE,
    title: 'Complete the profile',
    text: 'Add the KPIs with their targets, the business units and domains, onshore or offshore, and the systems. A counter shows which required fields are still empty.',
    seconds: 12.6,
    moves: [
      { at: 3.8, to: '[data-c=next]', click: true },
      { at: 8.2, to: '[data-c=next]', click: true },
      { at: 11.3, to: '[data-c=next]', click: true },
    ],
    scene: Scenes.Profile,
  },
  {
    id: 'priority',
    part: CREATE,
    title: 'Score its priority',
    text: 'Give each of the ten criteria a level from 1 to 5. The percentage grows with every criterion and is final when all ten are scored.',
    seconds: 10.5,
    moves: [{ at: 9.2, to: '[data-c=next]', click: true }],
    scene: Scenes.Priority,
  },
  {
    id: 'created',
    part: CREATE,
    title: 'Create it',
    text: 'Click **Create process**. It is in the index at once, with its complete profile. You can also save earlier and fill the rest later.',
    seconds: 8.4,
    moves: [{ at: 0.5, to: '[data-c=create]', click: true }],
    scene: Scenes.Created,
  },
  {
    id: 'detailing',
    part: DETAIL,
    title: 'Start detailing',
    text: 'Click **Start detailing (L4 & L5)**. The first role and activity make the draft **To-Be v1.0**, and two new tabs open: Activities & Tasks, and Model.',
    seconds: 11,
    moves: [
      { at: 0.7, to: '[data-c=start]', click: true },
      { at: 6, to: '[data-c=go]', click: true },
    ],
    scene: Scenes.Detailing,
  },
  {
    id: 'activities',
    part: DETAIL,
    title: 'Add the activities (L4)',
    text: 'Choose **Build step by step**. List the activities in their order, give each one its role and type, and tick **Gateway** where a decision follows.',
    seconds: 11.5,
    moves: [
      { at: 0, to: '[data-c=add-act]', click: true },
      { at: 10.2, to: '[data-c=next]', click: true },
    ],
    scene: Scenes.Activities,
  },
  {
    id: 'tasks',
    part: DETAIL,
    title: 'Add the tasks (L5)',
    text: 'Tasks say how one person carries out an activity. Each task belongs to its activity and stands in the swimlane of the role that performs it.',
    seconds: 11.6,
    moves: [{ at: 10.4, to: '[data-c=next]', click: true }],
    scene: Scenes.Tasks,
  },
  {
    id: 'generate',
    part: MODEL,
    title: 'Generate the model (L4)',
    text: 'The builder checks everything and **Generate the model** draws the BPMN 2.0 model: swimlanes, activities, the decision and its way back.',
    seconds: 14,
    moves: [{ at: 1.7, to: '[data-c=next]', click: true }],
    scene: Scenes.Generate,
  },
  {
    id: 'l5',
    part: MODEL,
    title: 'Look at the tasks (L5)',
    text: 'Switch from **Activities (L4)** to **Tasks (L5)**: the same model with its tasks in place of the activities. Both views always say the same.',
    seconds: 14.5,
    moves: [{ at: 0.5, to: '[data-c=l5]', click: true }],
    scene: Scenes.TasksView,
  },
  {
    id: 'quality',
    part: MODEL,
    title: 'Check the quality',
    text: 'The **Quality** tab checks the process, its activities, its tasks and the model. When every required check passes, it is ready to submit.',
    seconds: 8,
    moves: [],
    scene: Scenes.Quality,
  },
  {
    id: 'submit',
    part: GOVERN,
    title: 'Submit it for approval',
    text: 'Choose the change class and the workflow, add a comment and submit. The draft is **In review** and read only until the approvers decide.',
    seconds: 13,
    moves: [
      { at: 0.6, to: '[data-c=submit]', click: true },
      { at: 2.2, to: '[data-c=major]', click: true },
      { at: 7.7, to: '[data-c=send]', click: true },
    ],
    scene: Scenes.Submit,
  },
  {
    id: 'approve',
    part: GOVERN,
    title: 'The approvers decide',
    text: 'Each approver finds the request under **Approvals**, step after step: first the sub-function, then the function. Every decision is kept with its name, time and note.',
    seconds: 20.5,
    moves: [
      { at: 5.2, to: '[data-c=approve]', click: true },
      { at: 6.9, to: '.confirm [data-yes]', click: true },
      { at: 15.7, to: '[data-c=approve]', click: true },
      { at: 17.4, to: '.confirm [data-yes]', click: true },
    ],
    go: { label: 'Open Approvals', to: '/approvals' },
    scene: Scenes.Approve,
  },
  {
    id: 'approved',
    part: GOVERN,
    title: 'The approved version',
    text: 'The process shows **To-Be v1.0** as its approved version. It is live for everyone, protected, and the start for the next change.',
    seconds: 9.5,
    moves: [{ at: 1.4, to: '[data-c=badge]' }],
    go: { label: 'Open the Process Repository', to: '/library' },
    scene: Scenes.Approved,
  },
];
