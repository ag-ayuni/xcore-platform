/**
 * Business Process Hub — user guide content.
 * Text supports **bold** and `code`. Keep it in plain business language.
 */

import type { SymbolItem } from './BpmnReference';
import { INVOICE_APPROVAL_XML } from './bpmnExample';

export type GuideRole = 'viewer' | 'modeler' | 'approver' | 'admin';

export type Block =
  | { p: string }
  | { list: string[] }
  | { steps: { title: string; text: string }[] }
  | { table: { head: string[]; rows: string[][]; caption?: string } }
  | { tip: string }
  | { warn: string }
  | { example: { title: string; lines: string[] } }
  | { code: { title: string; text: string } }
  | { apiReference: true }
  | { eventMatrix: true }
  | { symbols: SymbolItem[] }
  | { bpmnExample: { xml: string; height?: number; caption?: string } }
  | { go: { label: string; to: string }[] };

export interface Section {
  /** Shown only while this part of the application is switched on (System settings). */
  id: string;
  title: string;
  summary: string;
  icon: string;
  roles: GuideRole[];
  blocks: Block[];
}

export interface Chapter {
  id: string;
  title: string;
  sections: Section[];
}

const ALL: GuideRole[] = ['viewer', 'modeler', 'approver', 'admin'];

export const ROLE_INFO: Record<GuideRole, { label: string; text: string }> = {
  viewer: { label: 'Viewer', text: 'Reads processes, models and the index in your area.' },
  modeler: { label: 'Modeler', text: 'Adds and maintains processes, models, activities and tasks, then submits them.' },
  approver: { label: 'Approver', text: 'Reviews submitted versions and approves or rejects them.' },
  admin: { label: 'Administrator', text: 'Manages users and access, reference data, settings and the audit trail.' },
};

export const CHAPTERS: Chapter[] = [
  // ======================================================================= 1
  {
    id: 'start',
    title: 'Getting started',
    sections: [
      {
        id: 'welcome',
        title: 'Welcome to the Business Process Hub',
        summary: 'What the Process Hub is and how Al-Ayuni uses it.',
        icon: 'sparkles',
        roles: ALL,
        blocks: [
          {
            p: 'The Business Process Hub is Al-Ayuni’s **Business Process Index and Repository** — one place where every function, sub-function and process is described, modelled, detailed and approved. Each process keeps its approved **As-Is** model (how work is done today) and its approved **To-Be** model (how work should be done), with all versions and changes kept.',
          },
          {
            table: {
              caption: 'The five levels of the Al-Ayuni Business Process Index',
              head: ['Level', 'Name', 'Question it answers', 'Example'],
              rows: [
                ['L1', 'Function', 'Which capability?', '13 Finance (FIN)'],
                ['L2', 'Sub-function', 'Which specialisation?', 'Accounting Management (ACM)'],
                [
                  'L3',
                  'Process',
                  'What outcome, and who owns it?',
                  'ACM-FIN-13-066 Create the AP invoices for suppliers',
                ],
                ['L4', 'Activity', 'How does work flow between roles?', 'Create and match the invoice'],
                ['L5', 'Task', 'How does one person do it?', 'Match the invoice lines to the purchase order receipts'],
              ],
            },
          },
          {
            tip: 'L1 and L2 come from the process index reference: 20 functions and 99 sub-functions, each sub-function with the job family that executes it. Domains (Construction, Construction Support, Project Management, Project Management Support, Corporate Support, Corporate Management & Governance) are not a level: each L3 process names its **Applicable Domain(s)**. Business teams own L3 to L5.',
          },
        ],
      },
      {
        id: 'whats-new',
        title: 'What is new',
        summary: 'The latest changes in the Business Process Hub.',
        icon: 'sparkles',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Version', 'What changed'],
              rows: [
                [
                  'v3.32',
                  'A third **Guided Journey**: **Users, roles and governance**. The administrator adds a modeler, two approvers and a viewer; then each of them does their part, with one rejection and two approvals, up to the approved version and its audit trail. All journeys now show the screens of the application as they are today.',
                ],
                [
                  'v3.31',
                  '**Every list in columns can be sorted**: click the head of a column. **Its borders can be moved**: drag the line between two heads. Lists shown as cards have **Sort by**. See **Working with lists**.',
                ],
                [
                  'v3.30',
                  'The **Process Index** has its filters in one card: search and order on top, eight filters in columns, and what you chose below it, to be removed one by one. **Profile** is a filter of its own. On the **Overview**, **Coverage by function** has pages, and the list of recent changes is gone: use **Change history** of a process or, as administrator, the **Audit Trail**. This guide was compared with the application and corrected.',
                ],
                [
                  'v3.29',
                  '**Guided Journeys**: two animated walks, from a new process to its approved version, and through every view and filter of the Organization Structure. You find them in the menu under **Help**. The three figures at the top of the **Overview** also show the numbers behind the percentage.',
                ],
                [
                  'v3.28',
                  'The **prioritization score** shows its percentage from the first criterion on, also after saving. The **Data Quality Check** gives a percentage for the library, every function and every sub-function with a ranking chart, and compares the process details, the TO-BE activities, the model and its tasks (**Context match**). Generated models give every activity a box in which its whole name fits. Every deletion asks first, also in forms and in the diagram, and every action ends with a notification.',
                ],
                [
                  'v3.27',
                  '**Job family** and **Sub-job family** are filters in the Process Index and the Organization Structure. The **Enterprise KPI Library** shows only what matters: KPI, target, actual and status. The **left menu** has clear sections that can be folded, and a page to start the **Data Quality Check**, in its own section **Data management**.',
                ],
                [
                  'v3.26',
                  'While a page loads you see the **outline of what is coming**; if it takes long, the page says so. **Backup, restore and the import of the process register** show their steps, the percentage and the time. Downloads stay in sight until the file is here, and the button you clicked shows that it is at work.',
                ],
                [
                  'v3.25',
                  'The **Tasks (L5)** view puts a **frame around the tasks of each activity**. The border of the **repository tree** can be moved freely. The **Organization Structure** has all filters in sight beside the chart, a new look, colours by location or model status, and stays quick with every process open. The application answers several times faster.',
                ],
                [
                  'v3.24',
                  '**Generate model** draws the L4 / L5 model of a process from its TO-BE activities, for one process or for a whole function. The 82 processes of **Supply Chain Management** have two versions to compare. **Check data quality** on every function, sub-function and process shows whether the data is complete and whether the activities belong to the process, with an Excel report. *Enterprise KPIs* is now the **Enterprise KPI Library**. The service catalogue is gone.',
                ],
                [
                  'v3.23',
                  'New page **Enterprise KPIs**: the KPIs of the company, functions, sub-functions and processes per month, quarter, half-year and year, and a comparison of KPIs over the periods. The **Organization Structure** has filters for function, sub-function and **onshore / offshore**, and offshore work stands out in its own colour.',
                ],
                [
                  'v3.22',
                  'The library starts with the **Process Data Bank v1.5**: 1,212 processes with their details and **TO-BE activities**. Names are kept as given, whatever their length, and can be edited. *Start detailing* builds the first draft from the activities. Lists and the organization chart are faster and easier to read.',
                ],
                [
                  'v3.21',
                  'New page **Organization Structure**: business units, functions, sub-functions and processes as an interactive chart, with the domain level on or off.',
                ],
                [
                  'v3.20',
                  '**Approval workflows** you can choose and set up: named steps, named people, one or all must approve, days allowed. **SOP templates**: full SOP, short procedure, work instruction, or your own Word template. The Overview, the Process Index and the tree stay quick with a large library. See **Approval workflows** and **Generating the SOP**.',
                ],
                [
                  'v3.19',
                  '**Model builder, import and SOP made reliable.** Every change in the Model builder now reaches the model, the activities and the L5 view, and paths keep pointing at the right step when steps are moved or removed. **Import** reads files from more tools, shows a preview first and draws files that hold no diagram. The **SOP** follows the standard layout of a documented procedure and tells you what is still missing before you issue it.',
                ],
                [
                  'v3.18',
                  '**E-mail notifications**: administrators enter the mail server on **System settings → E-mail**, test it there step by step, and choose which roles get a message. It is off until switched on. See **E-mail notifications** in this guide.',
                ],
                [
                  'v3.17',
                  '**Clear messages everywhere**: every action now ends with a notification that says what happened and what comes next. The application **asks first** before it approves, rejects, withdraws, deletes, replaces or switches something off, and explains errors in plain words. See **Messages and confirmations** in this guide.',
                ],
                [
                  'v3.16',
                  '**Security release**: Python 3.15 and Django 6.1, updated libraries with no known vulnerabilities, stronger protection of the sign-in, and safer Excel files. Nothing changes in how you work.',
                ],
                [
                  'v3.15',
                  '**Visio import**: load a Visio drawing (.vsdx) as a BPMN model, with a preview and a list of what to check. **Export** offers Activities (L4), Tasks (L5) or both; the **SOP** too, with long flows cut into readable pages. The two **Procurement Operations** models now open their L5 tasks like the 8 Accounting Management models.',
                ],
                [
                  'v3.14',
                  '**Two views of the model**: **Activities (L4)** shows each activity as a box or sub-process that opens its tasks; **Tasks (L5)** hides the activities and shows their tasks in one continuous flow, in the swimlanes of their performers. The switch is above the diagram, in the Model builder preview and in the SOP dialog. It replaces the L5 list of v3.11.',
                ],
                [
                  'v3.13',
                  '**Business Process Hub**: the platform has its new name and logo everywhere — sign-in, header, menu, exports, Excel templates and this guide. The **project stage** (Development, Testing, UAT, Pre-production, Pilot, Hypercare, Live, Maintenance) shows in the header of every page; administrators set it in **System settings → Organization**.',
                ],
                [
                  'v3.12',
                  '**Swimlanes in the L5 diagrams**: every task stands in the swimlane of the role that performs it, synchronised both ways. In the **Model builder**, each task has its performer (also a new role), type, order and all its details, and the preview shows the L5 diagrams.',
                ],
                [
                  'v3.11',
                  '**L5 diagrams**: an activity with 2 or more tasks opens its own BPMN diagram, with every L5 task as a real box — synchronised both ways with the task list. Tasks have a **type** (user, system, manual …). The text list of v3.10 is now an optional read-only view, **L5 list**.',
                ],
                [
                  'v3.10',
                  '**L5 tasks in the BPMN model**: each activity lists its tasks under it in the diagram, kept in step with the Activities tab. The **L5 tasks** switch above the diagram hides or shows them; the 8 Accounts payable models are redrawn with room for the lists.',
                ],
                [
                  'v3.9',
                  '**Export in colour or classic**: the Export menu lets you choose the colours of SVG / PNG images — colour by element type (default) or classic black and white. **Generate SOP**: a Standard Operating Procedure in Word for any process, written from its profile, roles, diagram, activities, tasks, controls and measures.',
                ],
                [
                  'v3.8',
                  '**Copy process**: a full copy of a process — details, roles, To-Be model, every activity with its details and tasks, and optionally the As-Is model, KPIs & SLAs, risks, documents and links — as a new process to adapt.',
                ],
                [
                  'v3.7',
                  '**Two-way sync** between the model and the activities: every change on the diagram updates the activity details and L5 tasks, and every change on the Activities tab, the Details panel or the Model builder is written into the BPMN model (documentation, Process Hub metadata, gateway question, data objects, swimlane names). Saving a diagram never undoes details edited meanwhile.',
                ],
                [
                  'v3.6',
                  'Process Details start with **one compact bar** for the L4 / L5 counts and the As-Is / To-Be state. **Prioritization waves removed** everywhere (the score stays). The **Domain** filter and column are gone from the Process Index. The **Overview** is rebuilt around the process journey: profile complete → detailing → review → approved, coverage by function and recent changes.',
                ],
                [
                  'v3.5',
                  'New chapter **BPMN 2.0 reference**: every event trigger and where it is allowed, activities, task types, markers, gateways, flows, data, pools and lanes, common mistakes and a complete example — drawn with the same symbols as the modeler. The **repository tree** can be widened by dragging its border. In **full screen**, the model keeps its **Details** panel: click any element to see its details on the same screen.',
                ],
                [
                  'v3.4',
                  'The 8 **Accounts payable** models redrawn to the BPMN standard: approval steps, message end events to the supplier / subcontractor, exception paths under their decision, no crossing lines. The model generator lays out every model this way. **API**: token info and self-revoke, every endpoint described, and the new chapter **API for other systems** with examples and the live API reference.',
                ],
                [
                  'v3.3',
                  'A cleaner look for every control: outlined fields, quieter buttons and tabs. **Previous / Next process, Executing systems, Applicable domains and entities** are now compact drop-downs with check boxes and search. Clearer wording across the app; the Excel register’s main sheet is now **Processes**.',
                ],
                [
                  'v3.2',
                  '**Users & Access** with ready-made profiles (global viewer / modeler / approver, process excellence lead, function lead) and grants on several functions at once; **Adoption & Usage** analytics; **API Access** with secure tokens.',
                ],
                [
                  'v3.1',
                  'Process tabs: **Process Details**, **Activities (L4) & Tasks (L5)**, **Model**, **Quality**, **Versions**. **Start detailing (L4 & L5)** creates the initial model, role, activity and (optional) task. Roles live inside Activities & Tasks. The list of empty required fields can be folded away.',
                ],
                [
                  'v3.0',
                  'The **process profile** (42 attributes, required / recommended, ten prioritization scores). Hierarchy **L1 function → L2 sub-function → L3 process** — domains are a process attribute. 20 functions and 99 sub-functions; the 8 Accounts payable processes; the process register in Excel.',
                ],
              ],
            },
          },
        ],
      },
      {
        id: 'signin',
        title: 'Signing in and finding your way',
        summary: 'Sign in, the menu, themes and your access.',
        icon: 'log-in',
        roles: ALL,
        blocks: [
          {
            steps: [
              {
                title: 'Sign in',
                text: 'Open the Business Process Hub link and sign in with the username and password your administrator gave you. After several wrong passwords the account is locked for a short time.',
              },
              {
                title: 'Read your access',
                text: 'Your name and access appear at the top right, for example **Modeler @ PRO** or **Global viewer**. You only see the parts of the repository your access covers, plus the levels above them for context.',
              },
              {
                title: 'See the project stage',
                text: 'The coloured label next to the platform name says which stage the platform is in, for example **Development**, **Testing** or **Live**. Hover over it to read what it means. While it is not *Live*, *Hypercare* or *Pilot*, treat the content as work in progress.',
              },
              {
                title: 'Use the menu',
                text: 'The left menu starts with **Overview** and has sections: **Process architecture** (Process Index, Process Repository, Organization Structure), **Performance management** (Enterprise KPI Library), **Data management** (Data Quality Check), **Governance** (Approvals) and **Help**. Administrators also see **Access & adoption** and **System administration**, which holds the Audit Trail. Click the name of a section to fold it; the browser remembers it. The button at the top left makes the menu narrow.',
              },
              {
                title: 'Pick a theme',
                text: 'Choose Classic light, Desert gold, Azure sky or Dark from **Theme** in the top bar. The choice is remembered on this browser.',
              },
            ],
          },
          {
            tip: 'The **? Guide** button beside the title of a page opens the matching part of this guide. **Guide** in the top bar opens it from anywhere.',
          },
        ],
      },
      {
        id: 'messages',
        title: 'Messages and confirmations',
        summary: 'What the notifications and questions on the screen mean.',
        icon: 'bell',
        roles: ALL,
        blocks: [
          {
            p: 'After every action a **notification** appears at the top right. It says what happened and, where useful, what comes next. Before an action with consequences the application **asks you first**; nothing happens until you confirm.',
          },
          {
            table: {
              head: ['You see', 'It means', 'It stays'],
              rows: [
                [
                  '**Green** — done',
                  'The action worked, for example *Model approved* or *Task added*.',
                  'A few seconds. Point at it to keep it longer.',
                ],
                [
                  '**Blue** — information',
                  'Something to know, for example *Preparing the process register…*',
                  'A few seconds',
                ],
                [
                  '**Amber** — please note',
                  'Something is needed from you first, for example a reason before you reject.',
                  'A few seconds',
                ],
                [
                  '**Red** — problem',
                  'The action did **not** work. The text gives the reason and what to do.',
                  'Until you close it, or the same action works',
                ],
              ],
            },
          },
          {
            list: [
              '**Forms with rows** (model builder, access of a user, workflow): removing a row with content asks first, an empty row goes at once. The notification names the button that saves the change; until then nothing changes in the library.',
              '**BPMN diagram**: deleting an activity, event, gateway, swimlane or pool asks first; a single line goes at once. **Ctrl + Z** brings back what you deleted until you leave the editor. Nothing is saved before **Save model**.',
            ],
          },
          {
            table: {
              head: ['While you wait', 'What it means'],
              rows: [
                ['Grey outlines of a page', 'The content is on its way and appears in the same place.'],
                ['A thin moving line under the header', 'Data is being fetched or saved. You can go on working.'],
                ['A turning ring in a button', 'Your click is being carried out. A second click is not needed.'],
                [
                  'A box with steps and a percentage',
                  'A long action, for example a backup or an import: what is done, what goes on now, and the time so far.',
                ],
                ['*Still loading*', 'It takes longer than usual. Keep waiting, or reload the page when it is offered.'],
                ['*Try again*', 'Loading failed, for example without a connection. The button loads it once more.'],
              ],
            },
          },
          {
            table: {
              head: ['The application asks before', 'What the question tells you'],
              rows: [
                ['Approve, reject, withdraw', 'Which model, what happens to it, who acts next, and your note'],
                [
                  'Discard a draft; generate or import a model over a draft',
                  'What is lost, and that approved versions do not change',
                ],
                ['Remove an activity, role, task or KPI', 'What goes with it'],
                ['Remove access, deactivate a user', 'Which person, role and scope'],
                ['Delete reference values or backups; discard settings', 'Whether it can be undone'],
                ['Disable or delete an API account, revoke a token', 'Which system stops working'],
              ],
            },
          },
          {
            table: {
              head: ['If you read', 'Do this'],
              rows: [
                [
                  '*The server cannot be reached*',
                  'Check your internet or VPN connection and try again. What you typed is still in the form.',
                ],
                ['*Your session has ended*', 'Sign in again: you return to the same page.'],
                ['*You don’t have permission to do this*', 'Ask your administrator for the role you need.'],
                ['*… fields need your attention*', 'Correct the fields marked in red and save again.'],
                [
                  '*Something went wrong on our side … reference 1a2b3c4d*',
                  'Try again. If it stays, send the reference to your administrator: it finds the problem in the server log.',
                ],
              ],
            },
          },
          {
            tip: 'Keyboard: **Esc** answers *Cancel*. For actions that remove something, *Cancel* is also the answer to **Enter**.',
          },
        ],
      },
      {
        id: 'journeys',
        title: 'Guided Journeys',
        summary: 'Three animated walks through the application, played step by step.',
        icon: 'sparkles',
        roles: ALL,
        blocks: [
          {
            p: '**Guided Journeys** in the menu shows how the work is done. Nothing you watch there changes the library.',
          },
          {
            table: {
              head: ['Journey', 'What it shows'],
              rows: [
                [
                  'From a new process to an approved version',
                  'Create the process, fill its profile, score it, add activities (L4) and tasks (L5), generate the model, look at both views, check the quality, submit it, follow the two approval steps and see the approved version. The example is ACM-FIN-13-094.',
                ],
                [
                  'Users, roles and governance',
                  'Add a modeler, two approvers and a viewer, check the access by scope and the approval workflow. Then the modeler signs in, adds the process with its details and its model and submits it; the first approver sends it back with a reason; the modeler corrects it; both approvers approve. The viewer reads the result, the administrator sees every step in the audit trail.',
                ],
                [
                  'The organization structure in every view',
                  'Levels, one branch, domains, direction and colours; then the filters for location, business unit, model, function and job family, alone and combined; finding a process and sharing the view. It plays on the real chart with the processes you can see.',
                ],
              ],
            },
          },
          {
            list: [
              'The first two journeys play on the screens of the application, with an example. The people in it are named by what they do.',
              '**Play**, **Pause**, the arrows and the numbered steps move you through a journey. Choose the speed, or show it in full screen in a meeting or training.',
              'With the keyboard: the space bar plays and pauses, the arrow keys change the step.',
              'Pause the organization journey to try the chart yourself. **Play** starts the step again.',
              'The address of the page holds the journey and the step, so you can send a link to exactly that step.',
              'If your computer is set to show less motion, the steps show their finished picture.',
            ],
          },
          { go: [{ label: 'Open the Guided Journeys', to: '/journeys' }] },
        ],
      },
      {
        id: 'first-day',
        title: 'Your first day — the short path',
        summary: 'What each team does to get its processes in.',
        icon: 'route',
        roles: ['modeler', 'approver', 'admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Administrator prepares',
                text: 'Checks System settings and reference lists, confirms the 20 functions, 99 sub-functions and 1,212 processes loaded from the Process Data Bank, and creates users with their access.',
              },
              {
                title: 'Team agrees its process list',
                text: 'Each department confirms its L3 processes and names, for each, the **Process Owner** (functional head / group leader) and the **Process SME** (group coordinator).',
              },
              {
                title: 'Modeler adds the processes',
                text: 'In the Process Repository, under the team’s sub-function, the modeler adds each process and completes its **process profile** — or fills the process register (Excel) for many at once.',
              },
              {
                title: 'Build the process',
                text: 'For each process: click **Start detailing (L4 & L5)** — in the Process Details or next to the process in the tree. Then generate the rest with the **Model builder** (step by step or Excel), add roles, activities and tasks on **Activities (L4) & Tasks (L5)**, or draw on **Model**. They stay in step.',
              },
              {
                title: 'Submit and approve',
                text: 'When all required checks pass, the modeler submits the version. Approvers decide from **Approvals → Waiting for me**.',
              },
            ],
          },
          {
            go: [
              { label: 'Open the Process Repository', to: '/library' },
              { label: 'Open the Process Index', to: '/index' },
            ],
          },
        ],
      },
    ],
  },
  // ======================================================================= 2
  {
    id: 'access',
    title: 'Roles and access',
    sections: [
      {
        id: 'roles',
        title: 'Roles in the system',
        summary: 'Viewer, Modeler, Approver and Administrator — and where they apply.',
        icon: 'key',
        roles: ALL,
        blocks: [
          {
            p: 'Access is given as a **role** on a **scope**. The scope can be the **whole library**, one L1 **function** or one L2 **sub-function**. A role on a scope covers everything below it — including functions, sub-functions and processes added later. One person can hold several roles on several scopes.',
          },
          {
            table: {
              head: ['Action', 'Viewer', 'Modeler', 'Approver', 'Administrator'],
              rows: [
                ['See processes, models, activities and tasks in scope', '✓', '✓', '✓', '✓ (all)'],
                ['Add functions, sub-functions and processes below the scope', '', '✓', '', '✓'],
                ['Edit Process Details, start detailing, model, activities, tasks, roles', '', '✓', '', '✓'],
                ['Submit a version for approval', '', '✓', '', '✓'],
                ['Approve or reject an approval step', '', '', '✓ (not own work)', '✓'],
                ['Add a new L1 function', '', 'only on the whole library', '', '✓'],
                ['Users & access, reference data, settings, audit trail', '', '', '', '✓'],
              ],
            },
          },
          { tip: 'A **global viewer** is simply a Viewer on the whole library — useful for executives and auditors.' },
          { warn: 'Nobody can approve their own submission, even with the Approver role. The system checks this.' },
          { go: [{ label: 'Watch the journey of the roles', to: '/journeys?journey=people' }] },
        ],
      },
    ],
  },
  // ======================================================================= 3
  {
    id: 'find',
    title: 'Finding information',
    sections: [
      {
        id: 'lists',
        title: 'Working with lists',
        summary: 'Sort every list and make its columns as wide as you need.',
        icon: 'list-tree',
        roles: ALL,
        blocks: [
          {
            p: 'All lists in columns work in the same way: the Process Index, the KPI library, the data quality lists, versions, users, reference data, backups, the audit trail and the others.',
          },
          {
            steps: [
              {
                title: 'Sort',
                text: 'Click the **head of a column**. A second click turns the order round, a third one brings back the order the list came in. An arrow marks the sorted column. The whole list is sorted, not only the page you see. Empty values always stand last.',
              },
              {
                title: 'Move a border',
                text: 'Drag the thin line at the right side of a head. As long as the list fits the page, the widest column to the right gives the room. Text that no longer fits goes to the next line or ends with “…”.',
              },
              {
                title: 'Fit the content',
                text: '**Double-click** the line: the column gets as wide as its longest text, within reason.',
              },
              {
                title: 'Go back',
                text: '**Reset widths** under the list brings back the usual widths.',
              },
            ],
          },
          {
            list: [
              'The widths are remembered in this browser, for each list. The order is remembered until you close the browser tab.',
              'Lists shown as cards, such as the sub-functions and processes in the Process Repository and the requests in Approvals, have **Sort by** with an arrow that turns the order round.',
              'With the keyboard: **Tab** to a head and press **Enter** to sort; **Shift + ←** or **→** makes the column narrower or wider.',
              'Where the order has a meaning, it stays: the activities and tasks of a process, and the roles in the Model builder. Move those with their arrows.',
            ],
          },
        ],
      },
      {
        id: 'overview',
        title: 'Overview dashboard',
        summary: 'Your work and the key charts.',
        icon: 'layout',
        roles: ALL,
        blocks: [
          {
            list: [
              '**Header** — three rings: **Profiles complete**, **Detailing started** and **Approved To-Be**, as a share of the processes you can see, with the numbers below, for example *10 of 1,212*. *<1%* means a few, but less than half a percent.',
              '**Work tiles** — requests waiting for your decision, your submissions in review, open drafts in your area and all pending approvals. Click a tile to open the list.',
              '**Level strip** — counts from functions (L1) down to tasks (L5).',
              '**Process journey** — how many processes have reached each step: in the index → profile complete → detailing (L4 / L5) → in review → approved To-Be.',
              '**Coverage by function** — for each L1 function: processes, profiles complete, detailing started, approved As-Is and approved To-Be, with bars. It shows ten functions to a page; use the arrows or page numbers below the list, or choose more **Rows**.',
              '**Charts** — profile completeness, activity automation (L4), process automation level and approvals.',
            ],
          },
          {
            tip: 'What changed in a process is on its **Versions** tab, under **Change history**. Administrators see all changes in the **Audit Trail**.',
          },
        ],
      },
      {
        id: 'index',
        title: 'Process Index',
        summary: 'The searchable list of every process in your area.',
        icon: 'list-tree',
        roles: ALL,
        blocks: [
          {
            p: 'The Process Index lists every L3 process you can see, with its function › sub-function and job family, Process Owner and SME, applicable entities, **prioritization score**, approved As-Is and To-Be versions, activity and task counts, stage, check status and profile completeness. The figures above the list count all processes in your area.',
          },
          {
            steps: [
              {
                title: 'Search and sort',
                text: 'Type a code, name, owner or system in the search box. **Sort by → Priority** ranks the processes by their weighted score, the highest first. You can also click the head of any column (see **Working with lists**).',
              },
              {
                title: 'Filter',
                text: 'Choose from the eight filters in the table below; they work together. **Sub-function** offers the parts of the function you chose, **Sub-job family** those of the job family.',
              },
              {
                title: 'See and remove what you chose',
                text: 'Below the filters you see how many processes are shown and every filter you set: click one to remove it, or **Clear all**. The button **Filters** folds the filters away; what you chose stays on. The browser remembers whether they are open.',
              },
              { title: 'Open a process', text: 'Click a row to open the process in the repository.' },
              {
                title: 'Page through',
                text: 'Use the pager under the table and choose 10, 20, 50 or 100 rows per page.',
              },
              {
                title: 'Export',
                text: '**CSV** downloads the list as you filtered and sorted it. **Process register (Excel)** downloads the full workbook (see *Process register (Excel)*).',
              },
            ],
          },
          {
            table: {
              head: ['Filter', 'What it shows'],
              rows: [
                ['Function, Sub-function', 'The processes of one L1 function or L2 sub-function'],
                ['Job family, Sub-job family', 'The processes executed by that job family'],
                ['Entity', 'The processes that apply to a business unit'],
                [
                  'Models',
                  '*No approved As-Is*, *No approved To-Be*, or *Draft or in review*: a version is being worked on or waits for approval',
                ],
                ['Profile', '*Complete*: every required field is filled. *Fields still empty*: something is missing'],
                [
                  'Stage',
                  'Where the process stands, from *Define L3* to *Execute and monitor* and *Improve*. Only stages that occur are listed. *Retired* shows processes no longer in use; they are left out otherwise',
                ],
              ],
            },
          },
          { go: [{ label: 'Open the Process Index', to: '/index' }] },
        ],
      },
      {
        id: 'repository',
        title: 'Process Repository and the tree',
        summary: 'Browse the hierarchy and open any node.',
        icon: 'library',
        roles: ALL,
        blocks: [
          {
            list: [
              'The **tree** on the left shows the functions (with their number), sub-functions and processes. Branches that hold processes open by default. Click the arrow to open or close a branch; click a name to open it. **Expand all** and **Collapse all** help on large trees.',
              'Type in **Search code or name** to filter the tree; matches are highlighted.',
              'Numbers next to a node show its children (or, for a process, its activities).',
              'Between the tree and the page stands a **border with a handle**. Drag it to make the tree wider or narrower; push it all the way to the left to hide the tree. A double-click on it, or the **↔** button above the tree, makes the tree as wide as the names in view. With the keyboard: focus the border and use ← and →. In a narrow window the tree stands above the page, and its lower border can be moved in the same way. The size is remembered in this browser.',
              'The ⟨ button hides the tree to give the process more room; **Show repository tree** brings it back.',
              'The header of a node shows its path, status, owner and the live As-Is and To-Be versions.',
            ],
          },
        ],
      },
      {
        id: 'organization',
        title: 'Organization Structure',
        summary: 'Who works with which processes, as an interactive chart.',
        icon: 'network',
        roles: ALL,
        blocks: [
          {
            p: 'The chart shows the organization from the **business units** down to the **functions**, **sub-functions** and **processes**. It is drawn from the process library each time you open it, so there is nothing to maintain separately.',
          },
          {
            table: {
              head: ['Level', 'Where it comes from'],
              rows: [
                ['Business unit', 'The **Applicable Entities** of each process (Process Details)'],
                ['Domain (optional)', 'The **Applicable Domain** field of each process (Process Details)'],
                ['Function, sub-function, process', 'The process library'],
              ],
            },
          },
          {
            steps: [
              {
                title: 'Open and close',
                text: 'Click a card to see its details and open what is below it; click it again to close it. The round button on a card shows how many parts are inside and opens or closes it too.',
              },
              {
                title: 'Open a whole level',
                text: 'Click a tile above the chart, for example **Sub-functions**, to open the chart down to that level.',
              },
              {
                title: 'Add the domains',
                text: 'Use the switch on the **Domains** tile to add the domain level between business unit and function, or to remove it. Your choice is remembered in this browser.',
              },
              {
                title: 'Move and zoom',
                text: 'Drag to move, or use the mouse wheel. **Ctrl + wheel** (or two fingers) zooms. The buttons in the corner zoom in, zoom out and show everything.',
              },
              {
                title: 'Find something',
                text: 'Type a name or code in the search box and choose a result: the chart opens and goes there.',
              },
              {
                title: 'Filter',
                text: 'The **Filters** stand beside the chart: location, business unit, state of the To-Be model, function and sub-function, job family and sub-job family. One click chooses, a second click takes it back; choose as many as you like. The arrow before a function or a job family shows its parts; a click on the name of a group folds it. The number beside each choice says how many processes it would show together with the rest of the filter.',
              },
              {
                title: 'Remove a filter',
                text: 'What is chosen stands as chips above the chart: click a chip to remove it, or **Clear all**. The button **Filters** hides and shows the panel.',
              },
              {
                title: 'Choose what the colours say',
                text: 'Under **Colours**, **Location** marks offshore work, **Model status** shows what is approved, in work or not modelled yet.',
              },
              {
                title: 'See everything at once',
                text: 'Click the tile **Processes**. A chart with that many cards opens as an overview in shapes, with the business units and the codes of the functions. Point at a shape to read its name, click it to go there. The small map in the corner shows where you are and takes you elsewhere with a click.',
              },
              {
                title: 'Look at one part',
                text: 'Select a card and choose **Show only this part**. **Whole organization** brings the rest back.',
              },
              {
                title: 'Present or share',
                text: 'Under **Direction** choose **Down** or **Across**, open it in **Full screen**, or save what is open with **Image** (PNG).',
              },
            ],
          },
          {
            table: {
              head: ['Mark', 'Meaning'],
              rows: [
                ['Red-violet card with the label OFFSHORE', 'The process is done offshore.'],
                ['Plain card with the label ONSHORE', 'The process is done onshore.'],
                ['Label NOT STATED', 'The field **Offshore / Onshore** of the process is empty.'],
                [
                  'A number, e.g. 12 OFFSHORE, and a bar',
                  'So many processes of this function or sub-function are offshore. The bar shows their part of all its processes.',
                ],
                ['ALL OFFSHORE on a coloured card', 'Every process of this function or sub-function is offshore.'],
              ],
            },
          },
          {
            list: [
              'The location comes from the field **Offshore / Onshore** in the process details. Change it there.',
              'The filters are part of the page address: copy the address to send somebody the same view.',
              'A process that applies to several business units or domains appears under each of them. The totals in the tiles count it once.',
              'Functions and sub-functions without a process have no business unit yet. Tick the box under the chart to show them under **Not assigned yet**.',
              'With the keyboard: arrows move from card to card, **Enter** opens or closes, **+** and **−** zoom, **0** shows everything, **Esc** clears the selection.',
              'You see only the part of the library you have access to.',
            ],
          },
          { go: [{ label: 'Open the Organization Structure', to: '/organization' }] },
        ],
      },
      {
        id: 'kpis',
        title: 'Enterprise KPI Library',
        summary: 'What is measured, the target, and the actual per period.',
        icon: 'gauge',
        roles: ALL,
        blocks: [
          {
            p: 'The library holds the KPIs of the **whole company**, of **functions**, **sub-functions** and **processes**. The KPIs on the process details are in it already: a change on one side shows on the other. Actuals are entered by people or imported from Excel; the application adds nothing by itself.',
          },
          {
            steps: [
              {
                title: 'See the KPIs',
                text: 'Every KPI stands in one row with its target, its actuals and its status. Choose **Quarterly**, **Semi-annual** or **Annual** and the year; filter by function, sub-function or name. Click a KPI to open it.',
              },
              {
                title: 'Add a KPI',
                text: '**New KPI** asks for the name, what it applies to, unit, whether higher or lower is better, how often it is recorded, the target, the owner and the definition. **Longer periods show the** says how figures add up: the average, the total or the latest figure.',
              },
              {
                title: 'Record figures',
                text: 'Open the KPI, choose the year, type target and actual for the periods, then **Save figures**. An empty target means the target of the KPI. Clear a row to delete its figure.',
              },
              {
                title: 'Work in Excel',
                text: '**Excel** downloads the library with a row for every period of this year. Fill in the sheet **Figures**, add new KPIs on the sheet **KPIs** without a code, and use **Import**. *Check only* tests the file without saving. An empty cell changes nothing.',
              },
            ],
          },
          {
            table: {
              head: ['Shown', 'Meaning'],
              rows: [
                ['On target', 'The actual reaches the target.'],
                [
                  'Near target',
                  'It misses the target by no more than 10%, or the percentage set for the KPI in Excel.',
                ],
                ['Off target', 'It misses the target by more than that.'],
                ['Status', 'Compares the latest recorded figure in the periods shown with its target.'],
                ['–', 'No figure is recorded, or the KPI is recorded less often than the periods shown.'],
              ],
            },
          },
          {
            list: [
              'You see the KPIs of the functions, sub-functions and processes you have a role on. KPIs of the whole company need access to the whole library.',
              'Modelers of a function, sub-function or process keep its KPIs. Every change is in the audit trail.',
              'The target is kept with each figure: a new target does not change the past.',
              'Periods follow the calendar year.',
            ],
          },
          { go: [{ label: 'Open the Enterprise KPI Library', to: '/kpis' }] },
        ],
      },
    ],
  },
  // ======================================================================= 4
  {
    id: 'build',
    title: 'Adding and documenting processes',
    sections: [
      {
        id: 'structure',
        title: 'The index: functions and sub-functions',
        summary: 'L1 functions and L2 sub-functions from the Reference sheet.',
        icon: 'git-branch',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'The index starts loaded with **20 functions** (numbered 1–20, e.g. 13 Finance) and their **99 sub-functions**, each with the job family and sub-job family that execute it, and with the **1,212 processes** of the Process Data Bank. New processes under a sub-function start with that job family.',
          },
          {
            steps: [
              {
                title: 'Function',
                text: 'Administrators and Modelers on the whole library click **+ Function** above the tree. Give the code, the name and the **Function #**.',
              },
              {
                title: 'Sub-function',
                text: 'Hover a function in the tree and click **+**, or open it and click **Add sub-function**. Choose its job family and sub-job family.',
              },
              { title: 'Code and name', text: 'Codes cannot be changed later.' },
            ],
          },
          {
            table: {
              caption: 'Code formats (an administrator can change them in System settings)',
              head: ['Level', 'Format', 'Example'],
              rows: [
                ['Function', '2–6 upper-case letters', 'FIN'],
                ['Sub-function', '2–6 upper-case letters', 'ACM'],
                ['Process', 'SubFunction-Function-Function#-Sequence', 'ACM-FIN-13-066'],
              ],
            },
          },
          {
            tip: 'Server operators: `python manage.py load_process_index` adds any function, sub-function, reference list, job family or process pack that is missing (it runs on every start and never overwrites changes). `python manage.py load_process_bank file.xlsx --dry-run` checks a newer Process Data Bank workbook; without `--dry-run` it is loaded. Add `--update` to refresh the names from the Reference sheet.',
          },
        ],
      },
      {
        id: 'new-process',
        title: 'Creating a new process',
        summary: 'Add an L3 process and complete its profile, section by section.',
        icon: 'file-plus',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Open the sub-function',
                text: 'In the tree, open your sub-function and click **Add process** (or the **+** next to it). The **Process ID** is proposed as the next free number, e.g. *ACM-FIN-13-099*, and the job family of the sub-function is filled in.',
              },
              {
                title: 'Work through the eight sections',
                text: 'The form has eight sections: **Identity, Boundaries, Ownership, Performance, Applicability, Systems, Prioritization, Governance**. Use **Next** and **Back**, or click a section. Fields with * are **required**; the others are **recommended**. A ring on a section means a required field there is still empty. Previous / Next process, Executing systems, Applicable domains and Applicable entities are drop-downs: open the list, search, and tick as many as apply.',
              },
              {
                title: 'Save — now or when complete',
                text: 'Click **Create process**. You can save before every required field is filled; the banner lists what is left. Complete the required fields before detailing the activities.',
              },
              {
                title: 'Continue with the next steps',
                text: 'The new process opens on its **Process Details**. When the details are complete, click **Start detailing (L4 & L5)** to add its activities and tasks (see *Starting the detailing*).',
              },
            ],
          },
          {
            table: {
              caption: 'Process profile — what to enter (M = required, R = recommended)',
              head: ['Section', 'Field', '', 'Guidance and example'],
              rows: [
                [
                  'Identity',
                  'Process ID (Code)',
                  'M',
                  'SubFunction-Function-Function#-Sequence — *ACM-FIN-13-066*. Fixed once created.',
                ],
                [
                  'Identity',
                  'Standard Process Name',
                  'M',
                  'Verb + object, one outcome, 3–7 words — *Process Invoice Payment*.',
                ],
                [
                  'Identity',
                  'Function / Sub-Function',
                  'M',
                  'From the tree — *FIN - Finance / ACM - Accounting Management*.',
                ],
                [
                  'Identity',
                  'Description / Purpose',
                  'M',
                  'What the process achieves and why it exists, 2–5 sentences.',
                ],
                [
                  'Identity',
                  'Scope & Exclusion',
                  'R',
                  'Start and end of scope and what is excluded — *In: invoice receipt to approved for payment. Out: payment run.*',
                ],
                [
                  'Boundaries',
                  'Trigger (start) - Input',
                  'M',
                  'The business event that starts it — *Supplier invoice received*.',
                ],
                [
                  'Boundaries',
                  'Outcome (end) - Output',
                  'M',
                  'The result when it completes — *Invoice approved for payment*.',
                ],
                [
                  'Boundaries',
                  'Previous / Next Process',
                  'R',
                  'Link the predecessor and successor processes, or write a note.',
                ],
                [
                  'Ownership',
                  'Process SME',
                  'M',
                  'Group coordinator — responsible for documentation, reviews and maintenance. Enter the name.',
                ],
                [
                  'Ownership',
                  'Process Owner',
                  'M',
                  'Functional head / group leader — accountable for definition, approval, performance and improvement. Must differ from the SME.',
                ],
                ['Ownership', 'Job Family / Sub-Job Family', 'M', 'Who executes the process — *Finance / Accounting*.'],
                [
                  'Performance',
                  'KPIs',
                  'M',
                  'Key measures with their target — *Working days from create to accounting <= 5 working days*.',
                ],
                ['Performance', 'SLA', 'R', 'Terms for a single service — *Completed within 5 working days*.'],
                [
                  'Performance',
                  'Frequency / Volume',
                  'R',
                  'How often it runs (Daily … Event-Driven); records per run — *50 invoices / day*.',
                ],
                ['Applicability', 'Applicable Entities', 'M', 'HLD, ISB, EQP, PRD — one or more.'],
                [
                  'Applicability',
                  'Applicable Domain',
                  'M',
                  'One or more of the six domains — *Project Management Support (PMS)*.',
                ],
                ['Applicability', 'Applicable in Projects', 'M', 'Yes / No.'],
                ['Applicability', 'Offshore / Onshore', 'M', 'Where most of the activities can be executed.'],
                ['Applicability', 'Policies and Regulations', 'R', 'Linked policies, standards, regulations, laws.'],
                ['Systems', 'Executing Systems', 'M', 'One or more — *Oracle Fusion, Oracle Unifier, Tekwin*.'],
                ['Systems', 'Automation Level', 'M', 'Manual / Partially Automated / Fully Automated.'],
                [
                  'Prioritization',
                  'Ten criteria, 1–5',
                  'M',
                  'See *Prioritization score*. The weighted score is calculated.',
                ],
                [
                  'Governance',
                  'State, Version, Status, Last Status Date',
                  'M',
                  'Calculated from the model versions — not typed in.',
                ],
              ],
            },
          },
          {
            example: {
              title: 'Example — ACM-FIN-13-066 Create the AP invoices for suppliers',
              lines: [
                'Trigger: Supplier invoice received · Outcome: Invoice approved for payment',
                'Owner: Accounting Group Leader · SME: Group Coordinator, AP and AR (enter the names)',
                'KPI: Working days from create to accounting <= 5 working days · SLA: Completed within 5 working days',
                'Entities: ISB, EQP · Domain: Project Management Support (PMS) · Projects: Yes · Offshore',
                'Systems: Oracle Fusion, Oracle Unifier, Tekwin · Partially Automated · Daily · 50 invoices / day',
              ],
            },
          },
          {
            tip: 'Not sure if it is really a process? It should deliver one outcome, start with one trigger, end with a defined output, have one accountable owner, be measurable, have 5–15 activities and make sense without describing a screen. If not, merge, split or re-scope it first.',
          },
        ],
      },
      {
        id: 'copy-process',
        title: 'Copying a process',
        summary: 'Start a new process from a full copy of a similar one, then change only what differs.',
        icon: 'file-plus',
        roles: ['admin', 'modeler'],
        blocks: [
          {
            p: 'Many processes look alike — an invoice for suppliers and one for subcontractors, the same flow in two business units. Instead of starting from an empty page, copy the closest process and adapt it.',
          },
          {
            steps: [
              {
                title: 'Open the process to copy',
                text: 'In the Process Repository, open the process that is closest to the new one.',
              },
              {
                title: 'Click Copy process',
                text: 'The button is in the header of the process. Choose the **sub-function** of the new process (any sub-function you can model in), check the **Process ID** the Process Hub proposes (the next free number) and give the new process its **name** (verb + object).',
              },
              {
                title: 'Choose what else to copy',
                text: 'The **process details**, **roles (swimlanes)**, the **To-Be model** and every **activity (L4)** with its details and **task (L5)** are always copied. Also copy — ticked by default — the **As-Is model**, **KPIs & SLAs**, **risks & controls**, **documents** and the **previous / next processes**.',
              },
              {
                title: 'Adapt the copy',
                text: 'The copy opens at once. Change the details on **Process Details**, then the roles, activities and tasks on **Activities (L4) & Tasks (L5)** or on the **Model** — they stay in sync — and submit the To-Be for approval.',
              },
            ],
          },
          {
            list: [
              'The models of the copy are **v1.0 drafts** with their own approval; element ids in the model carry the new Process ID and the pool carries the new name.',
              'Nothing of the original changes, and later changes to either process do not affect the other.',
              'Risks get new ids; risks and documents stay linked to the copied activities.',
            ],
          },
        ],
      },
      {
        id: 'prioritization',
        title: 'Prioritization score',
        summary: 'Score ten criteria from 1 to 5; the weighted score ranks the processes.',
        icon: 'gauge',
        roles: ALL,
        blocks: [
          {
            p: 'Every process is scored on the ten criteria of the **Scoring Criteria** sheet (1 = lowest, 5 = highest; for Integration Simplicity, higher = easier). Open **Edit profile → Prioritization** and click a level for each criterion; the hint under each one explains what to look at. The percentage at the top grows with every criterion. After saving, the profile opens on **Prioritization** and shows the result, also beside the title *Process profile*.',
          },
          {
            table: {
              head: ['Criterion', 'Weight', '1 → 5'],
              rows: [
                ['Business / Strategic Impact', '15%', 'Minimal → Critical'],
                ['Financial Impact', '15%', 'Negligible → Very High'],
                ['Control and Compliance', '10%', 'Minimal → Critical'],
                [
                  'Frequency',
                  '6%',
                  'Negligible → Very High (Daily 5 · Weekly 4 · Monthly 3 · Quarterly 2 · Semi-annual / Annual 1)',
                ],
                ['Transaction Volume', '9%', 'Rare → Very High'],
                ['Manual Effort', '10%', 'Very Low → Very High'],
                ['System Enablement', '15%', 'Poor → Excellent'],
                ['Automation Potential', '10%', 'Very Low → Very High'],
                ['Data Availability / Quality', '5%', 'Poor → Excellent'],
                ['Integration Simplicity', '5%', 'Very Complex → Very Simple'],
              ],
            },
          },
          {
            list: [
              '**Prioritization Score** = Σ(score × weight) ÷ (5 × total weight). Each criterion adds score ÷ 5 × weight; the weights add up to 100%, so ten times 5 gives 100%.',
              'While criteria are missing you see the score **so far**, for example *36.8%, 4 of 10 scored*. A criterion without a score adds nothing yet. The score is final, and gets its colour, when all ten are scored.',
              'The colour of the score: green ≥ 75%, amber 40–75%, grey < 40%.',
              'Ties are broken by Business / Strategic Impact, then Financial Impact.',
              'The Process Index shows the score and can sort by the highest score (**Sort by → Priority**): fully scored processes first, then the others by their score so far.',
            ],
          },
        ],
      },
      {
        id: 'profile',
        title: 'Profile, KPIs and SLAs',
        summary: 'Read and update the process profile.',
        icon: 'clipboard',
        roles: ALL,
        blocks: [
          {
            list: [
              'The **Process Details** tab (the first tab) starts with one compact bar: the L4 activities, L5 tasks and model versions, the **As-Is** and **To-Be** state (approved version, open draft or review) and buttons to the Activities and Model tabs — or **Start detailing** when the process is not detailed yet. Then comes the **process profile** in eight tabs: **Identity, Boundaries, Ownership, Performance, Applicability, Systems, Prioritization, Governance**. A dot on a tab means a required field there is still empty; *N required fields still empty* lists them and can be folded away. Hover a field name to read its definition.',
              'Modelers click **Edit profile** to change it.',
              'Under **Performance**, use **+ KPI** and **+ SLA**. A KPI needs a name and its target; unit, data source and frequency are recommended. The link below a KPI opens its figures per period in the **Enterprise KPI Library**.',
              '**Prioritization** shows the ten scores and the weighted score. **Governance** shows State, Version, Status and Last Status Date — calculated from the model versions.',
              'Linked previous and next processes are clickable.',
            ],
          },
        ],
      },
      {
        id: 'start-detailing',
        title: 'Starting the detailing (L4 & L5)',
        summary: 'One click opens the Activities (L4) & Tasks (L5) and Model tabs with an initial model.',
        icon: 'file-plus',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'A new process has its **Process Details**, **Quality** and **Versions** tabs only. Its activities and tasks start when you ask for them — so people first agree what the process is, then how it works.',
          },
          {
            steps: [
              {
                title: 'Start detailing',
                text: 'Click **Start detailing (L4 & L5)** in the header or the card of the Process Details — or the list icon next to the process in the tree (processes not detailed yet show a small dashed circle).',
              },
              {
                title: 'Choose where to start',
                text: '**Its TO-BE activities** takes the list from the Process Details: every step becomes an activity, or every heading becomes an activity with its steps as tasks. All of them stand in the first role until you move them. **One first activity** starts with a single one.',
              },
              {
                title: 'Name the first role, activity and task',
                text: 'The first role is proposed from the sub-job family of the process. Give the first activity (verb + object) and, if you like, its first task — tasks are optional and can be added later. The dialog previews the start: trigger → activity → outcome.',
              },
              {
                title: 'Two new tabs open',
                text: 'The Process Hub creates the **To-Be v1.0** draft with an initial BPMN model — start event, the activity in its swimlane, end event — and the first task if you gave one. **Activities (L4) & Tasks (L5)** opens; **Model** shows the diagram.',
              },
              {
                title: 'Build the rest your way',
                text: 'Use the **Model builder** (step by step to *Review & generate*, or the Excel template), add roles, activities and tasks in the lists, or draw on the **Model** tab. Everything stays in step.',
              },
            ],
          },
          {
            tip: 'Complete the required fields of the process profile before going deep into the activities — the dialog lists what is still empty.',
          },
        ],
      },
      {
        id: 'build-process',
        title: 'Building a process: roles, activities and tasks',
        summary: 'Two ways to build the same thing — from lists or on the diagram. They always stay in step.',
        icon: 'workflow',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'A process is made of **roles** (who), **L4 activities** (what happens, in order) and **L5 tasks** (how one person does each activity). In the BPMN model each role is a **swimlane**, each activity is a box in the swimlane of the role that performs it, and the arrows give the order.',
          },
          {
            table: {
              caption: 'Pick the way that suits you — or mix them',
              head: ['', 'Way 1 — from lists', 'Way 2 — on the diagram'],
              rows: [
                ['Where', '**Activities (L4) & Tasks (L5)** tab', '**Model** tab'],
                [
                  'You',
                  'Type the roles, the activities and their tasks, pick each role from a dropdown',
                  'Draw a pool, swimlanes, start event, activities, gateways and end event',
                ],
                [
                  'The Process Hub',
                  'Draws every change in the BPMN model of the draft at once: new swimlane, new box in the right lane, arrows re-connected',
                  'Refreshes the activity list and the roles when you click **Save model**; details already entered are kept',
                ],
                [
                  'Best for',
                  'Quick changes, one activity or task at a time',
                  'Decisions with several paths, sub-processes, layout',
                ],
              ],
            },
          },
          {
            tip: 'Starting from scratch or rebuilding a whole process? Use the **Model builder** (wizard or Excel template) — it draws the full model in one go. See *Model builder* below.',
          },
          {
            warn: 'Changes are made in a **draft**. If the process only has an approved model, click **Start a new draft** (banner at the top of the tab). The approved version stays live until the draft is approved. A version in review is read only.',
          },
          {
            steps: [
              {
                title: 'Add the roles',
                text: 'On **Activities (L4) & Tasks (L5)**, click **+ Role** in the *Roles · swimlanes* column. Pick the sub job family — the name fills in — or choose *External party* for a supplier, consultant or client. A swimlane is added to the model.',
              },
              {
                title: 'Add the activities in order',
                text: 'In *Add an activity at the end*, type the name (verb + object), pick the role and the type, then **Add activity**. To put one in the middle, open **⋯ → Insert an activity after** on the activity before it.',
              },
              {
                title: 'Add the tasks of each activity',
                text: 'Click the arrow (or the *tasks* count) of an activity. In the row at the bottom type the task, pick its performer (its swimlane in the L5 diagram) and the system screen, then **Add task**. **More fields…** opens the full task form.',
              },
              {
                title: 'Describe each activity',
                text: '**⋯ → Edit details**: description, input, output, system, SLA, control point, decision point and hand-off.',
              },
              {
                title: 'Check the diagram',
                text: 'Click **Open the model**. Add gateways for decisions with several paths, then **Save model** — the list follows.',
              },
              {
                title: 'Submit',
                text: 'When the **Quality** checks pass, **Submit for approval** on the **Model** tab.',
              },
            ],
          },
          {
            table: {
              caption: 'How do I …',
              head: ['To …', 'Do this on Activities (L4) & Tasks (L5)', 'Or on the Model'],
              rows: [
                ['Rename an activity', 'Click its name, type, press Enter (or ⋯ → Rename)', 'Double-click the box'],
                [
                  'Change who performs an activity',
                  'Pick another role in its role dropdown — the box moves to that swimlane',
                  'Drag the box into the other swimlane',
                ],
                [
                  'Link a role to a task (L5)',
                  'Pick the role in the task’s performer dropdown; or edit the task → *Performer (role)*',
                  '—',
                ],
                ['Add a new role', '**+ Role**, or *+ New role…* in any role dropdown', 'Add a lane to the pool'],
                [
                  'Rename a role',
                  'Pencil on the role → new name; activities and tasks follow',
                  'Rename the lane, then rename it on Roles too',
                ],
                ['Remove a role', 'Bin on the role — possible once no activity uses it', 'Delete the empty lane'],
                ['Change the order', '⋯ → Move up / Move down', 'Re-connect the arrows'],
                ['Change the type', 'Type dropdown: User, System, Manual task', 'Wrench → change type'],
                ['Remove an activity', '⋯ → Remove from the model; the arrows around it are joined', 'Delete the box'],
              ],
            },
          },
          {
            list: [
              'The number of an activity (01, 02 …) follows the arrows from the start event, so it changes when you move or insert activities.',
              'Each role has one colour, used for its swimlane marker, its activities and its dropdown dot.',
              'Click a role in the roles column to show only its activities.',
              'An activity inside a sub-process keeps the role of the sub-process; change it on the diagram.',
              'The same name, role and type fields are on the activity form (**⋯ → Edit details**) and on **Edit** in the model’s Details panel.',
            ],
          },
          {
            example: {
              title: 'Example — building “Manage Subcontractor Payment Certificates” from scratch',
              lines: [
                'Rename *First activity* to **Submit payment certificate**; role dropdown → *+ New role…* → **Subcontractor** (first swimlane).',
                'Add **Verify measured quantities** · Quantity Surveyor · User task.',
                'Add **Approve payment certificate** · Project Manager · User task.',
                'Add **Post invoice to AP** · Accounts Payable · System task.',
                'Open 02 and add the tasks *Compare measured quantities with the site record* and *Mark variances in the certificate*, performer Quantity Surveyor.',
                'Open the model: four swimlanes, four activities, connected start → end.',
              ],
            },
          },
          {
            tip: 'One responsible role per activity. When the work is handed over to another role, start a new activity. Short steps other roles do inside it are L5 tasks with their own performer.',
          },
        ],
      },
      {
        id: 'generate-model',
        title: 'Generating the model from the TO-BE activities',
        summary: 'A first L4 / L5 model in one click, in two versions to compare.',
        icon: 'sparkles',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'Every process with a list of **TO-BE activities** has the button **Generate model**: in the header of the process, next to the list, on the **Model** tab and in the **Model builder**. It draws a To-Be draft and fills the activities, roles and tasks from it. You edit them wherever you like: diagram, Activities tab and model builder show the same data.',
          },
          {
            steps: [
              {
                title: 'Choose the version',
                text: '**As listed** gives one activity per step, in the words of the list, in one swimlane. **Enhanced** gives short activity names (verb + object), roles, decisions, control points and L5 tasks. **Both versions** makes the two drafts one after the other, so that you can compare them.',
              },
              {
                title: 'Look at the preview',
                text: 'Switch between **Activities (L4)** and **Tasks (L5)**. Nothing is saved yet.',
              },
              {
                title: 'Generate',
                text: 'An open draft is never overwritten: it is kept as *Superseded*. An approved model stays live until the new one is approved.',
              },
              {
                title: 'Compare and choose',
                text: '**Model → Compare versions** shows both drawings with what was added, changed or removed. To go on from the earlier one, open it and click **Go on from here**.',
              },
            ],
          },
          {
            p: 'On a **function** or **sub-function**, **Generate models** does this for all its processes that have no model yet. Processes with a model are left alone.',
          },
          {
            list: [
              'The enhanced models of **Supply Chain Management** were designed process by process. For other processes the application works by rules: steps such as *verify* or *approve* become decisions, long steps become an activity with tasks.',
              'A step that is not on the list starts its description with **Proposed**. Confirm it or remove it.',
              'Systems are filled in only where the list names one. Roles are sub-job families or general roles such as the approver of the Delegation of Authority; check them.',
              'All of these are first drafts. The people of the process review them before approval.',
            ],
          },
        ],
      },
      {
        id: 'model-builder',
        title: 'Model builder — generate the BPMN model without BPMN skills',
        summary:
          'Enter roles, activities, decisions and tasks (on screen or in Excel); the Process Hub draws the model and fills everything in.',
        icon: 'sparkles',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'The **Model builder** is the fastest way to a correct model when you do not draw BPMN. You describe the process in plain words; the Process Hub draws one swimlane per role, the activities in order in their swimlanes, a gateway for each decision, the start and end events — and fills the roles, activities, details and L5 tasks of the process. Find it on **Activities (L4) & Tasks (L5)** (the purple card) and on **Model → Model builder**.',
          },
          {
            table: {
              caption: 'Two ways to use it',
              head: ['', 'Build step by step (on screen)', 'Excel template'],
              rows: [
                [
                  'Best for',
                  'One process, filled together in a workshop',
                  'Several people preparing offline, large processes, copying from existing documents',
                ],
                ['Start', '**Build step by step**', '**Excel template → Download template**'],
                [
                  'Then',
                  'Start & finish → Roles → Activities → Tasks → Details → Review & generate',
                  'Fill the Roles, Activities and Tasks sheets → upload → **Check only** → **Import & generate the model**',
                ],
                [
                  'Checks',
                  'On the Review step, with a preview of the model',
                  'Every problem by sheet, row and column, with a preview of the model',
                ],
              ],
            },
          },
          {
            steps: [
              {
                title: 'Start & finish',
                text: 'What starts the process and what it delivers, the **start event type** (none, message, timer, signal, conditional) and **end event type**, whether inputs / outputs are drawn as **data objects**, and the **external partners** (each gets its own pool; the start message can come from one, and a message end event can go to one). The generator draws a standard layout: one column per step, exception end events straight under their decision, labels clear of every line.',
              },
              {
                title: 'Roles',
                text: 'One row per role — job functions, never people. Pick the sub job family of each Al-Ayuni role; mark suppliers, consultants and clients as *External party*. Swimlanes are drawn top to bottom in this order.',
              },
              {
                title: 'Activities',
                text: 'One row per step in the order the work flows: name (verb + object), role and type. Activities: *User*, *System*, *Manual*, *Script*, *Business rule*, *Send* and *Receive* task, *Call activity*, *Sub-process*. Events: **Add an event** (timer wait, message, signal, conditional, escalation, compensation, milestone) or **Add an end event** (error, terminate, message, escalation, signal, compensation). Use ↑ ↓ to reorder.',
              },
              {
                title: 'Decisions',
                text: 'Tick **Gateway** on the step that splits the flow and pick its type: *Exclusive* (one path — write the question and the answers), *Inclusive* (one or more), *Parallel* (all at once), *Event-based* (the first event wins) or *Complex*. Choose where each path goes — another step or *End of the process*.',
              },
              {
                title: 'More BPMN options (the sliders button)',
                text: '*Join before this step* where parallel / inclusive paths meet · *Then go to* when the next step is not the row below (or *Nothing* to stop a path) · *Marker*: loop, multi-instance parallel or sequential · *Boundary event* on the activity’s border — e.g. Timer “2 working days” → step 07, interrupting or not · *Message partner* — a message flow to an external pool · *Note* — a text annotation.',
              },
              {
                title: 'Tasks (optional)',
                text: 'Open an activity and add its L5 tasks: description, **Performed by** (its swimlane in the L5 diagram — choose *+ New role…* for a role that is not listed), task type and system screen. Use the arrows to change the order, and the sliders button for control and evidence, waiting and escalation, transaction, form, rules and frequency. The Excel template has the same columns.',
              },
              {
                title: 'Details (optional)',
                text: 'Description, system, input, output, SLA and control point of each activity.',
              },
              {
                title: 'Review & generate',
                text: 'Check the counts, the notes and the preview — click the green arrow on an activity to see its tasks in their swimlanes — then **Generate the model**. Nothing is saved before this click; closing the builder with changes asks first.',
              },
            ],
          },
          {
            p: '**Changing a model with the builder.** Open it again at any time: it starts from the model as it is, also when the model was drawn or imported. Generating it without a change gives the same model. When you move, add or remove a step, every path, boundary event and *Then go to* keeps pointing at the same step, whatever its new number; a path to a removed step is flagged. A renamed role keeps its settings. After **Generate the model** the L4 diagram, the L5 view, the activities, the tasks and the profile (trigger and outcome) all show the change. Two things the builder cannot draw, and says so before you start: frames that group activities, and models with several pools that hold steps.',
          },
          {
            table: {
              caption: 'The Excel template',
              head: ['Sheet', 'One row per', 'Columns'],
              rows: [
                [
                  'Process',
                  '—',
                  'Trigger, Outcome, Start event type, End event type, Show inputs / outputs as data objects, External partners, Start message comes from, End message goes to',
                ],
                [
                  'Roles',
                  'role (swimlane)',
                  'Role name*, Kind* (Al-Ayuni role / External party), Sub job family (list)',
                ],
                [
                  'Activities',
                  'step (activity or event), in flow order',
                  'No.*, Step name*, Role*, Type* (any activity, intermediate event or end event), Description, System, Input, Output, SLA, Control point, Decision question, Gateway type, Paths (e.g. *Yes → 04; No → 02*, parallel *03, 04*, or *→ end*), Then go to, Join before, Marker, Boundary event, Boundary label, Boundary goes to, Interrupting, Message partner, Note, Traceable, Activity ID (keep)',
                ],
                [
                  'Tasks',
                  'L5 task',
                  'Activity No.*, Task description*, Performer (role)*, System screen, Transaction, Form used, Validation rules, Control task, Evidence retained, Someone may wait, Escalation rule, Frequency',
                ],
              ],
            },
          },
          {
            list: [
              'The template is filled with what the process already has, so it is also the way to change a process in bulk.',
              'Keep the *Activity ID* column of existing activities: their descriptions, KPIs, risks and history stay linked.',
              'Row 2 of each sheet holds hints and is ignored on import; columns with * are required.',
              'Roles, types and yes/no have dropdowns; roles used by activities and tasks must be on the Roles sheet.',
            ],
          },
          {
            warn: 'Generating **replaces the model of the To-Be draft** (a new draft is started from the approved version when needed; the approved version stays live). Activities that are no longer listed leave the model; tasks of the activities listed are replaced by the tasks given. It is not possible while the To-Be is in review.',
          },
          {
            tip: 'A decision whose answers cannot be matched to an activity number (or *end*) is kept as a detail of the activity but not drawn — the Review step says which one. After generating, refine the layout on the Model tab if you like; the lists follow.',
          },
        ],
      },
      {
        id: 'bpmn-notation',
        title: 'BPMN 2.0 notation',
        summary: 'Every element the Process Hub draws and generates, and what each means.',
        icon: 'shapes',
        roles: ALL,
        blocks: [
          {
            p: 'Process Hub models follow **BPMN 2.0** (OMG). Every element below can be drawn on the **Model** tab and generated by the **Model builder** (on screen or from the Excel template). Open **Model → BPMN 2.0 notation** to see them all drawn, with their meaning.',
          },
          {
            go: [{ label: 'BPMN 2.0 reference — symbols, rules and an example', to: '/guide#bpmn-basics' }],
          },
          {
            table: {
              caption: 'Swimlanes and activities',
              head: ['Element', 'Meaning', 'In the builder'],
              rows: [
                ['Pool · Lane', 'The process · a role inside it', 'One lane per role'],
                ['Black-box pool', 'An external partner, not modelled inside', '*External partners*'],
                [
                  'User / Service (System) / Manual task',
                  'A person with a system · the system alone · by hand',
                  'Type',
                ],
                ['Script / Business rule task', 'Automatic: a script, or a rule / decision table', 'Type'],
                ['Send / Receive task', 'Sends a message · waits for one', 'Type (+ *Message partner*)'],
                ['Call activity · Sub-process', 'Runs another process · a group of steps as one box', 'Type'],
                ['Loop · Multi-instance', 'Repeats until done · for each item, at once or in turn', '*Marker*'],
              ],
            },
          },
          {
            table: {
              caption: 'Events and gateways',
              head: ['Element', 'Meaning', 'In the builder'],
              rows: [
                ['Start event', 'None, message, timer, signal, conditional', '*Start event type*'],
                [
                  'Intermediate event',
                  'Wait for a time, receive / send a message or signal, condition, escalation, compensation, milestone',
                  '**Add an event**',
                ],
                [
                  'Boundary event',
                  'On an activity’s border: timer, error, escalation, message, signal, conditional, compensation — solid stops the activity, dashed runs alongside',
                  '*Boundary event* + *Interrupting*',
                ],
                [
                  'End event',
                  'None, message, error, escalation, signal, terminate, compensation',
                  '*End event type* or **Add an end event**',
                ],
                ['Exclusive gateway (X)', 'One path, chosen by a question', 'Gateway: Exclusive'],
                ['Inclusive gateway (O)', 'One or more paths', 'Gateway: Inclusive'],
                [
                  'Parallel gateway (+)',
                  'All paths at once; the join waits for all',
                  'Gateway: Parallel + *Join before*',
                ],
                ['Event-based gateway', 'The first event to happen decides', 'Gateway: Event-based'],
                ['Complex gateway (*)', 'A rule decides', 'Gateway: Complex'],
              ],
            },
          },
          {
            table: {
              caption: 'Data, artifacts and connections',
              head: ['Element', 'Meaning', 'In the builder'],
              rows: [
                [
                  'Data object',
                  'A document / record used or produced',
                  'Input / Output + *Show inputs and outputs as data objects*',
                ],
                ['Data store', 'A database or file store', 'On the Model tab'],
                ['Text annotation', 'A note on an element', '*Note*'],
                [
                  'Sequence flow',
                  'Order of steps (slash = default path, diamond = conditional)',
                  'Row order, *Then go to*, paths',
                ],
                ['Message flow', 'A message between pools', '*Message partner*'],
              ],
            },
          },
          {
            tip: 'Only activities become L4 activities with details and L5 tasks; events and gateways shape the flow. Read back from a saved model, every element returns to the builder — so the builder, the Excel template and the diagram stay in step.',
          },
        ],
      },
      {
        id: 'lanes',
        title: 'Roles (swimlanes)',
        summary: 'Who performs the work — inside the Activities (L4) & Tasks (L5) tab.',
        icon: 'users',
        roles: ALL,
        blocks: [
          {
            p: 'Each **swimlane** in the model is a **role** — a job function, never a person. Roles live in the *Roles · swimlanes* column of the **Activities (L4) & Tasks (L5)** tab, next to the activities they perform. Each internal role is linked to its **sub job family** so activities and tasks reach the right people; outside parties (supplier, subcontractor, client, authority) are marked **external**.',
          },
          {
            steps: [
              {
                title: 'Add a role',
                text: 'Click **+ Role**, pick the sub job family — or *External party*. The swimlane is added to the model draft at once.',
              },
              {
                title: 'Filter by role',
                text: 'Click a role to show only its activities; click it again to show all.',
              },
              {
                title: 'Rename, re-link or remove',
                text: 'Use the role’s pencil or bin. A new name renames the swimlane; its activities and tasks follow, also in the L5 diagrams. A role can be removed once it performs no activity and no L5 task.',
              },
            ],
          },
        ],
      },
      {
        id: 'model',
        title: 'Modelling the flow in BPMN',
        summary: 'Draw, import, compare and version the As-Is and To-Be models.',
        icon: 'workflow',
        roles: ALL,
        blocks: [
          {
            steps: [
              {
                title: 'Open the draft',
                text: 'On **Model**, modelers open on the To-Be draft they work on. Only a **Draft** can be edited; for an approved model click **New version** to start a draft from it.',
              },
              {
                title: 'Draw',
                text: 'Add a pool with one lane per role. Draw the flow left to right: start event → tasks → gateways → end event. Each task becomes an L4 activity.',
              },
              {
                title: 'Import',
                text: 'Use **Import BPMN / Visio** to load a BPMN 2.0 file (.bpmn or .xml) from ARIS, Signavio, Camunda, Bizagi, bpmn.io or another tool, or a Microsoft **Visio drawing** (.vsdx, .vsdm). You see a preview and notes before anything is saved; a file without a drawing is laid out for you, and a file that cannot be used says why (a draw.io, XPDL or ARIS file, for example, must be exported as BPMN 2.0 first). A To-Be import fills the lists at once: tasks → activities, lanes → roles (mapped to the sub job family of the same name; suppliers and clients marked external), documentation or text annotations → descriptions, data objects in / out → input / output, a named gateway after an activity → decision and exits. Files exported from the Process Hub *with activity & task details* also bring every detail and the L5 tasks. A message tells you what was filled.',
              },
              {
                title: 'Save',
                text: 'Click **Save model**. The activity list and the roles are refreshed from the draft; the details you entered for existing activities are kept. Changes made on **Activities (L4) & Tasks (L5)** are drawn here automatically.',
              },
              {
                title: 'Compare',
                text: 'Use **Compare** to see added, changed and removed activities against another version.',
              },
              {
                title: 'Export',
                text: 'Download the model as .bpmn, .xml, .svg or .png. At the top of the **Export** menu choose the colours of the images: **Colour** (by element type, as on screen — the default) or **Classic** (black and white).',
              },
            ],
          },
          {
            table: {
              caption: 'Modelling rules',
              head: ['Rule', 'Good', 'Avoid'],
              rows: [
                [
                  'A change of role starts a new activity',
                  'Review terms (Contracts Engineer) → Approve terms (Contracts Manager)',
                  'One box done by two roles',
                ],
                ['Activity names are verb + object', 'Review subcontract terms', 'Step 3; Click approve'],
                ['Decisions are questions', 'Is amount within authority?', 'Approval'],
                [
                  'Hand-offs to other processes are links',
                  'Link to 15-030 from the last activity',
                  'Copying the other process',
                ],
                ['5 to 15 activities per process', '7 clear activities', '40 steps in one flow'],
              ],
            },
          },
          { tip: 'Service, script and business-rule tasks are automatically *Automated*; manual tasks are *Manual*.' },
        ],
      },
      {
        id: 'model-details',
        title: 'Activity and task details inside the model',
        summary: 'Click any element of the model to see and edit its details.',
        icon: 'list-todo',
        roles: ALL,
        blocks: [
          {
            p: 'The **Details** panel on the right of the model shows the element you click. Use **Details** in the model header to show or hide it. In **full screen** (the ⤢ button above the diagram) the panel stays beside the model: click any element to read or edit its details without leaving full screen; press Esc to come back.',
          },
          {
            p: '**L5 tasks in the model.** An activity with **2 or more** L5 tasks is a BPMN *collapsed sub-process*: it carries a **[+]** marker, and the green arrow in its corner opens its own diagram with the tasks as boxes between a start and an end event. Use the path above the diagram to go back up. An activity with one task or none stays a plain task box. The activity keeps its own type (user, system, manual …): it shows in the colour of the box and in the Details panel, while the type icons are on the L5 boxes.',
          },
          {
            table: {
              head: ['In the L5 diagram', 'What happens'],
              rows: [
                [
                  'Click a box',
                  'The Details panel shows that task: performer, system screen, rules, evidence. **Edit** opens the task.',
                ],
                [
                  'Rename, add or delete a box, or change its type, then **Save model**',
                  'The L5 tasks of the activity follow. A new box takes the role and system of the activity and is lined up after the step it was appended to.',
                ],
                [
                  'Add, edit, reorder or delete a task on **Activities (L4) & Tasks (L5)**',
                  'The boxes of the draft model follow at once.',
                ],
                [
                  'Draw a gateway for a decision',
                  'The drawing is kept as you made it. New tasks go before the end event; change the order in the diagram. **Model builder** draws the L5 diagrams again as plain sequences, so redraw decisions after using it.',
                ],
              ],
            },
          },
          {
            p: '**Swimlanes of the tasks.** The L5 diagram is framed like a pool named after the activity, with one swimlane per role that performs its tasks; each box stands in the swimlane of its **performer**. Change the performer (task list, task form or Model builder) and the box moves to that swimlane; drag a box to another swimlane, or rename the swimlane, and click **Save model**: the performer changes. A role that only performs L5 tasks has its swimlane in the L5 diagrams, not an empty one in the main diagram. An activity whose only task is done by another role also gets an L5 diagram.',
          },
          {
            p: '**L4 or L5?** The activity belongs to the role that is responsible for it. Use several swimlanes at L5 for short help from other roles. When the work is really handed over — another role takes it on, with its own result — make it an L4 activity in the swimlane of that role.',
          },
          {
            p: '**Two views of the model.** The switch above the diagram chooses what you see. **Activities (L4)**: every activity is one box; an activity with tasks is a sub-process that you open to see them. **Tasks (L5)**: the activities are hidden and each one is replaced by its own tasks, in one continuous flow from start to end, each task in the swimlane of its performer and with its number (02.01 = the first task of activity 02). Click a task to see and edit its details. The view opens at a size you can read, from the start event: drag the background to follow the flow, or click **Fit to screen** to see all of it. Your browser remembers the view you chose.',
          },
          {
            p: 'In the coloured Tasks view a **dashed frame** stands around the tasks of each activity, also across swimlanes, with the number and the name of the activity. Point at a task to bring out its frame; click the name to see the activity in the details. **Activity frames** in the toolbar switches them off and on. Images and the SOP in colour have the frames, too.',
          },
          {
            p: 'The Tasks view is worked out from the model each time you open it, so there is only one model to maintain and the two views always agree. To change the drawing, go back to **Activities (L4)**. An activity without tasks stays in the Tasks view as it is; the note on the diagram counts them. An activity that waits after an event-based gateway also stays, because BPMN allows no ordinary task there. **Export** asks what to show: **Activities (L4)** (the default), **Tasks (L5)** or **Both**, in colour or classic. *Both* gives one image with the two diagrams under each other, or two BPMN files. When the diagram of an activity is open you can also export just that one. Files of the Tasks view end in _L5-tasks; the model to keep or import again is the one of Activities (L4). The SOP has the same choice; a long flow is cut into readable parts, and every part repeats the names of the swimlanes.',
          },
          {
            table: {
              head: ['In the Visio drawing', 'In the Process Hub'],
              rows: [
                ['Process, task or activity shape', 'L4 activity (type from the BPMN shape data when there is any)'],
                ['Decision or gateway', 'Gateway; the text on the lines becomes the exits'],
                ['Start/End, event shapes', 'Start, intermediate and end events'],
                ['Swimlane, pool', 'Role (swimlane), process pool; vertical swimlanes are turned to horizontal'],
                ['Document, data, database', 'Data object or data store linked to the activity'],
                ['Subprocess, predefined process', 'Sub-process: one activity, ready for its L5 tasks'],
                ['Connectors, glued or only touching', 'Sequence flow; between pools a message flow'],
              ],
            },
          },
          {
            p: '**Importing from Visio.** Choose the drawing in **Import BPMN / Visio**; when it has several pages, choose the page. The preview shows the model before anything is saved, and *To check after the import* lists what could not be read: lines that reach no shape, text outside the flow, a missing start or end. Pictures, legends, titles and phases are left out. An older **.vsd** file must be saved as .vsdx in Visio first.',
          },
          {
            p: '**Sub-processes that group activities** (in an imported model, for example) stay as they are: the boxes inside them are L4 activities. To draw a new activity with its L5 diagram yourself, add an empty sub-process, click **Save model**, then open it and draw the tasks.',
          },
          {
            table: {
              head: ['You click', 'You see'],
              rows: [
                [
                  'An activity',
                  'Sequence, automation, role, system, description, input, output, SLA, control and decision points, hand-off, the list of its tasks with performer, system, rules, evidence and escalation, and the modelling rules it meets or misses. Modelers use **Edit** and **+ Task** right there.',
                ],
                [
                  'A gateway',
                  'The decision question and every path out with its label, and whether the question ends with “?” and every path is labelled.',
                ],
                ['A start or end event', 'The process trigger or output, and whether the event is named.'],
                ['A lane', 'The role, its sub job family and the activities it performs.'],
                ['Empty space', 'A summary of the whole model and the meaning of the badges.'],
              ],
            },
          },
          {
            list: [
              'Badges on each activity: **number** = tasks, **C** = control point, **?** = decision point, red **!** = details to complete.',
              'An activity drawn in a draft gets its details after you click **Save model**.',
              '**Export → BPMN with activity & task details** downloads the model with every detail embedded (BPMN documentation and Process Hub extension elements). Other BPMN tools open it normally.',
              'Importing such a file fills empty activity details and adds the tasks of activities that have none; details already entered in the Process Hub are kept.',
            ],
          },
        ],
      },
      {
        id: 'model-sync',
        title: 'The model and the activities stay in sync',
        summary: 'Change it in the diagram, the Activities tab or the builder — the other two follow.',
        icon: 'refresh',
        roles: ['admin', 'modeler'],
        blocks: [
          {
            p: 'The To-Be draft model is the one source of the process: the diagram, the **Activities (L4) & Tasks (L5)** tab and the **Model builder** are three views of it. Whatever you change in one is in the others the moment you save.',
          },
          {
            table: {
              head: ['You change…', 'Where', 'What follows'],
              rows: [
                [
                  'Activity name, role (swimlane), type, order; add or delete an activity',
                  'Diagram',
                  'The activity list, roles and counts (details and tasks of an activity stay with it when it is renamed or moved)',
                ],
                [
                  'The question of the gateway after an activity, the name of its data objects',
                  'Diagram',
                  'The activity’s *Decision question*, *Input* and *Output*',
                ],
                [
                  'Documentation and Process Hub details inside the model (e.g. an imported or edited file)',
                  'Diagram',
                  'The activity’s description, system, SLA, controls … and its L5 tasks',
                ],
                [
                  'Description, system, SLA, input / output, decision, control, hand-off',
                  'Activities tab · Details panel',
                  'Written into the model: documentation, Process Hub metadata, the gateway question and the data object names',
                ],
                ['Add, edit, reorder or delete an L5 task', 'Activities tab', 'Written into the activity in the model'],
                ['Rename a role', 'Activities tab · roles', 'The swimlane in the model is renamed'],
                [
                  'Roles, activities, decisions and tasks',
                  'Model builder (wizard or Excel)',
                  'The model is redrawn and every detail and task is written into it and to the activities',
                ],
              ],
            },
          },
          {
            list: [
              '**Nothing is lost when two people work at once.** If the diagram is open with unsaved changes while someone edits an activity or a task, *Save model* keeps both: the diagram changes you made, and the details edited meanwhile. Only what you changed in the diagram is taken from it.',
              'The diagram on screen reloads with the latest copy as soon as you have no unsaved changes.',
              'Approved and in-review versions never change; the details you edit then go into the next draft when it is created.',
              'Export the model (**BPMN**) and the file carries every detail and task — other BPMN tools open it and keep them.',
            ],
          },
        ],
      },
      {
        id: 'activities',
        title: 'Describing activities (L4)',
        summary: 'The ten details of each activity.',
        icon: 'list-todo',
        roles: ALL,
        blocks: [
          {
            p: 'On **Activities (L4) & Tasks (L5)**, open **⋯ → Edit details** on an activity (or **Edit** in the model’s Details panel). The top of the form — *In the model* — holds the name, type and role; the rest describes the activity.',
          },
          {
            table: {
              head: ['Detail', 'How to fill it'],
              rows: [
                ['Sequence', '01, 02 … in the order of the arrows from the start event.'],
                [
                  'Name, type, role',
                  'Verb + object; User / System / Manual task; the role (swimlane) that performs it. Changing them updates the model.',
                ],
                ['System', 'The application used. Required when the activity is assisted or automated.'],
                ['Description', 'How the work flows — what is done and passed on.'],
                [
                  'Input / Output',
                  'What comes in and what goes out. The input should match the previous activity’s output.',
                ],
                ['SLA', 'Expected time, e.g. ≤ 1 working day.'],
                ['Control point', 'Write **Control:** + what is verified, e.g. *Control: rate matches approved SCR*.'],
                [
                  'Decision point',
                  'A question ending with **?** plus its exits, e.g. *Is amount within authority?* — *Yes → 05; No → 07*.',
                ],
                ['Hand-off to process', 'Link the next process when the work moves on.'],
                [
                  'Automation, traceable',
                  'Manual / Workflow / Assisted / Automated, and whether the step leaves a timestamp in a system.',
                ],
              ],
            },
          },
        ],
      },
      {
        id: 'tasks',
        title: 'Detailing tasks (L5)',
        summary: 'Work instructions: how one person does each activity.',
        icon: 'check-square',
        roles: ALL,
        blocks: [
          {
            steps: [
              {
                title: 'Open the activity',
                text: 'Click the arrow or the *tasks* count of an activity; its tasks open underneath.',
              },
              {
                title: 'Add a task',
                text: 'Type it in the row at the bottom, pick the **performer** from the roles of the process (the activity’s role is pre-selected; *+ New role…* adds one) and the system screen, then **Add task**. **More fields…** opens the full form.',
              },
              {
                title: 'Change the performer',
                text: 'Pick another role in the task’s performer dropdown — saved at once. In the L5 diagram the task moves to the swimlane of that role.',
              },
              {
                title: 'See the L5 diagram',
                text: 'On **Model**, click the green arrow on the activity ([+] sub-process): its tasks are drawn in the swimlanes of the roles that perform them. See *Activity and task details inside the model*.',
              },
              {
                title: 'Order',
                text: 'Use the ↑ ↓ buttons. Sequences are numbered automatically, e.g. 03.02 = second task of activity 03.',
              },
            ],
          },
          {
            table: {
              head: ['Detail', 'How to fill it'],
              rows: [
                [
                  'Task description',
                  'Imperative verb + object + qualifier, one action, up to 25 words — *Enter agreed rate in SCA form*. Never start with *Click* or *Scroll*.',
                ],
                ['Performer (role)', 'One role. It is the swimlane of the task in the L5 diagram of the activity.'],
                ['Task type', 'User, system, manual … — how the box is drawn. Empty = like its activity.'],
                ['System screen', 'System > menu > screen — e.g. *Unifier > Subcontracts > SCA*.'],
                ['Transaction / Form used', 'The transaction, workflow or template used.'],
                [
                  'Validation rules',
                  'Each business rule once, one per line — *Rate equals approved SCR rate; else block*.',
                ],
                [
                  'Control task + evidence',
                  'Tick *Control task* when the task verifies something, and name the evidence kept — *Record with audit trail*.',
                ],
                [
                  'Someone may wait + escalation',
                  'Tick when someone can wait on this task and give the escalation rule — *Remind after 2 days; escalate to the manager after 4*.',
                ],
                ['Frequency', 'Per transaction, daily, weekly …'],
              ],
            },
          },
          {
            tip: 'Stop detailing when a trained person can do the task without asking. More than 15 tasks in one activity, or tasks starting with “click”, mean you have gone too far.',
          },
        ],
      },
      {
        id: 'sop',
        title: 'Generating the SOP of a process',
        summary: 'A Standard Operating Procedure in Word, written from the process in one click.',
        icon: 'clipboard',
        roles: ALL,
        blocks: [
          {
            p: 'Every process can produce its **Standard Operating Procedure (SOP)** as a Word document, ready to review, sign and publish in the document management system. It is written from what the Process Hub holds: the profile, the roles, the working model, every activity and task, the controls and the measures — so it is always as current as the process.',
          },
          {
            steps: [
              { title: 'Open the process', text: 'In the Process Repository, open the L3 process.' },
              {
                title: 'Click Generate SOP',
                text: 'The button is in the header of the process. Choose the **template** (*Full SOP*, *Short procedure*, *Work instruction* or a Word template of the organization), the **diagram**: *Colour* (default), *Classic* or *No diagram*; the level: *Activities (L4)* (default), *Tasks (L5)* or *Both*; whether the procedure shows the **work steps** (L5 tasks); and a **classification** (Internal, Confidential …) to print on every page.',
              },
              {
                title: 'Read “Before you issue it”',
                text: 'The box lists what the SOP would leave open, and where to fill it in: a missing owner or policy, activities without a description, an abbreviation nobody explains.',
              },
              {
                title: 'Download',
                text: 'Click **Generate SOP (Word)**: the file *SOP-<Process ID>_<name>_v<version>.docx* downloads. Until the model is approved its name ends in *_DRAFT*.',
              },
            ],
          },
          {
            table: {
              caption: 'What the full SOP contains (the other templates hold fewer sections)',
              head: ['Section', 'Comes from'],
              rows: [
                [
                  'Cover',
                  'Number, version, status, effective date, next review, owner; the signature block (prepared, reviewed, approved) and the approvals given in the Process Hub',
                ],
                [
                  'Document control',
                  'Process, function, the model it is based on; revision history; contents with links',
                ],
                [
                  '1. Purpose · 2. Scope',
                  'Description; what is included and not included, trigger, outcome, entities, location',
                ],
                ['3. Definitions', 'The abbreviations used in the process and their meaning'],
                ['4. References', 'Policies & regulations, procedures before and after, documents'],
                [
                  '5. Responsibility and authority',
                  'Process owner, SME, each role with its steps, and who takes which decision',
                ],
                [
                  '6. Process overview',
                  'Trigger, outcome, frequency, systems, the list of steps, the activity diagram',
                ],
                [
                  '7. Procedure',
                  'Each activity (7.1, 7.2 …): responsible, time allowed, input, output, system, control; its work steps (7.1.1 …) with who, where, check and evidence; and **what comes next**, read from the drawn model: the next step, or the decision with where each answer leads',
                ],
                ['8. Controls and risks', 'Control points and control tasks with their evidence; the risk register'],
                [
                  '9. Exceptions and escalation',
                  'The escalation rules of the tasks, and whom to ask when a step cannot be done as written',
                ],
                ['10. Performance measures', 'KPIs and SLAs with targets and data sources'],
                [
                  '11. Records',
                  'The evidence kept, the step that makes it, where it is kept; the retention period is left for you to fill in',
                ],
                ['12. Review and change', 'The review period (System settings) and how changes are made'],
                ['Appendix A', 'The task diagrams, when you choose Tasks (L5) or Both'],
              ],
            },
          },
          {
            p: 'The layout follows the usual guidance for documented procedures (ISO 10013, and ISO 9001 clause 7.5 on documented information): identification, purpose, scope, responsibility and authority, description of the activities, records, and review, approval and revision. The sentences on deviations (section 9) and review (section 12) are standard wording: adapt them when your document control procedure says otherwise.',
          },
          {
            tip: 'The SOP follows the working model: while a draft is open, every page says *DRAFT, not approved*. Generate it again after approval for the version to issue. Nothing is made up: what the Process Hub does not hold is marked *To be completed*.',
          },
        ],
      },
      {
        id: 'quality',
        title: 'Quality checks',
        summary: 'What is checked before a process can be submitted.',
        icon: 'badge-check',
        roles: ALL,
        blocks: [
          {
            p: 'The **Quality** tab runs all checks and groups them by level. **Required** checks must pass before the process can be submitted; checks marked *advice* help quality but never block.',
          },
          {
            table: {
              head: ['Level', 'Required checks'],
              rows: [
                [
                  'Process',
                  'Every required profile field · Process Owner and SME named and different · all ten prioritization criteria scored · KPIs with a target (SLA and previous / next process are recommended)',
                ],
                [
                  'Activities',
                  '5–15 activities · one role per activity · control points start with “Control:” · decisions are questions with exits',
                ],
                [
                  'Tasks',
                  'At most 15 per activity · one performer and one system · up to 25 words, no click/scroll · evidence for control tasks · escalation where someone can wait',
                ],
                ['Model', 'No segregation-of-duties conflict'],
              ],
            },
          },
          { tip: 'The Process Index shows *ready* or the number of failing checks for every process.' },
        ],
      },
      {
        id: 'data-quality',
        title: 'Data quality check',
        summary:
          'How good is the data of every function and sub-function, and do activities, details and tasks belong together?',
        icon: 'check-square',
        roles: ALL,
        blocks: [
          {
            p: '**Data Quality Check** in the menu shows the percentage of the whole library, of every function and of every sub-function that you can see. Select a bar or a name for its details, or use **Check data quality** in the header of a function, sub-function or process. The check changes nothing.',
          },
          {
            list: [
              '**Chart**: functions or sub-functions, best first. The dashed line is the percentage of the whole; the small figure at the end is the difference to it. Choose the best 10, the lowest 10 or all.',
              '**Table**: the same percentages for each area. Unfold a function to see its sub-functions; click the head of an area to see the lowest first.',
              '**A function or sub-function** opens with its own percentage, its checks, processes and findings. **A process** has the tab **Context match**.',
            ],
          },
          {
            table: {
              head: ['Area', 'What is checked'],
              rows: [
                [
                  'Completeness',
                  'TO-BE activities, number of steps, required fields, onshore / offshore, entities and domains',
                ],
                [
                  'Validity',
                  'Steps start with an action, are not too long, are numbered in order, have no likely typing errors',
                ],
                [
                  'Relevance',
                  'The list describes its process; every step, the process details, the activities of the model and their tasks belong to it; the process fits its sub-function',
                ],
                ['Uniqueness', 'No step twice, no other process with largely the same activities or the same name'],
                ['Consistency', 'Code, job family and sub-job family match the index; entities and domains exist'],
                ['Integrity', 'Previous and next processes are in use; the working model covers every TO-BE step'],
              ],
            },
          },
          {
            table: {
              caption: 'Context match: result of a step, a field of the details, an activity or a task',
              head: ['Shown', 'Meaning'],
              rows: [
                ['Fits', 'It uses the words of the process, its sub-function or the other processes there.'],
                [
                  'General wording',
                  'It could stand in any process, for example “Obtain approvals”. It does not count.',
                ],
                [
                  'To check',
                  'Its words fit another process or sub-function better, or the whole list reads like that of another process.',
                ],
              ],
            },
          },
          {
            p: 'The percentage of a process is the share of its checks in order; high findings weigh 3, medium 2, low 1. A sub-function, a function and the library have the average of their processes. **Good** is 90% and more, **Fair** 70% to 89%, **Needs attention** below 70%. A process without a list of its own reaches 50% at most. The **context match** is the share of the parts that fit among those that say something, averaged over steps, details, model activities and tasks; empty details are not compared.',
          },
          {
            p: '**Export to Excel** gives the summary, the sub-functions of a function with their percentages, the processes, all findings with a column for your decision, and every activity with its result; for a single process also its details and tasks.',
          },
          {
            tip: 'Whether parts belong together is worked out by comparing words. It points to what is worth a look and can miss or misjudge a single case, above all details taken from a neighbour in the same sub-function. A red notice, when many lists of a sub-function read like those of other processes, deserves attention first.',
          },
        ],
      },
      {
        id: 'excel',
        title: 'Process register (Excel)',
        summary: 'Fill or create many processes at once in one Excel workbook.',
        icon: 'file-spreadsheet',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Download',
                text: 'On the Process Index click **Process register (Excel)**. Its **Processes** sheet lists the processes you can see: row 1 the column names, row 2 the definitions, row 3 Required / Recommended, row 4 the format and row 5 an example. Data starts on row 6, from column B.',
              },
              {
                title: 'Fill',
                text: 'Complete **Processes** (highlighted headers are required), then **L4 Activities** and **L5 Tasks**. Drop-down lists come from the index and the reference data. KPIs and SLA: one per line, e.g. *Working days from create to accounting <= 5 working days*. Entities: *ISB, EQP*. Domains: *Corporate Support (COS); Project Management Support (PMS)*.',
              },
              {
                title: 'Add new processes',
                text: 'Type a new Process ID and its **Sub-Function** (e.g. *ACM - Accounting Management*) on a new row: the import creates the process; start its detailing when its details are complete.',
              },
              {
                title: 'Check, then import',
                text: 'Click **Import Excel**, choose the file and press **Check only**. Then **Import**. Nothing is saved unless every row passes; problems are listed by sheet and row.',
              },
            ],
          },
          {
            table: {
              head: ['Sheet', 'What it does on import'],
              rows: [
                ['Read Me', 'How to fill the register.'],
                [
                  'Processes',
                  'Updates each process (matched on Process ID) or creates it under its Sub-Function. KPIs and SLA replace the measures when their text changed. The Prioritization Score and the governance columns are calculated.',
                ],
                ['L4 Activities', 'Updates the details of activities that exist in the model.'],
                ['L5 Tasks', 'Replaces the tasks of each activity listed.'],
                ['L3 Checklist', 'For reading only — the quality checks of each process.'],
                [
                  'Reference, Scoring Criteria',
                  'The index (functions, sub-functions, job families, domains, entities) and the ten criteria with their weights.',
                ],
                ['Lists, Dictionary', 'The allowed values and the meaning of every column.'],
              ],
            },
          },
          {
            tip: 'The Prioritization Score column keeps an Excel formula, so the percentage updates while you change the scores. It counts the criteria scored so far.',
          },
          {
            warn: 'L4 activities are not created by this import: they come from the BPMN model (or the Model builder).',
          },
        ],
      },
    ],
  },
  // ======================================================================= 5
  {
    id: 'govern',
    title: 'Versions and approvals',
    sections: [
      {
        id: 'versions',
        title: 'As-Is and To-Be versions',
        summary: 'How versions move from draft to approved.',
        icon: 'git-compare',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Status', 'Meaning'],
              rows: [
                ['Draft', 'Being edited. Only one draft per process and kind (As-Is / To-Be).'],
                ['In review', 'Submitted; waiting for the approval steps. Cannot be edited.'],
                ['Approved', 'The live version. Never edited — a change always starts a new version.'],
                ['Retired', 'Replaced by a newer approved version; kept for history.'],
                [
                  'Superseded',
                  'An earlier draft that was kept when a new one was started. It cannot be edited, but it can be compared, and **Go on from here** makes a new draft of it.',
                ],
              ],
            },
          },
          {
            p: 'To try something without losing the draft, use **Keep & copy**: the draft is kept and you go on in a copy. When you discard the copy, the kept draft opens again. **Compare versions** on the Model tab shows two versions side by side.',
          },
          {
            p: '**Versions → Model versions** lists all versions; **Change history** lists every change to the process. Approving a To-Be refreshes the activities from that model.',
          },
        ],
      },
      {
        id: 'submit',
        title: 'Submitting for approval',
        summary: 'Send a draft to the approvers with the right change class.',
        icon: 'send',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Pass the checks',
                text: 'Make sure the Quality tab shows no required check failing.',
              },
              { title: 'Submit', text: 'Click **Submit for approval** on Model or Versions.' },
              {
                title: 'Choose the change class',
                text: 'The class decides who approves. Add a comment for the approvers and confirm.',
              },
              {
                title: 'Choose the workflow',
                text: 'The workflows that fit the class and the place of the process are offered, the proposed one first. Below it you see every step and **who can decide it**. When only one fits, it is used. A workflow that cannot work now (nobody can decide a step) says so before you submit.',
              },
              {
                title: 'Follow it',
                text: 'Track it under **Approvals → My submissions**. You can withdraw it while it is pending.',
              },
            ],
          },
          {
            table: {
              caption: 'Change classes (an administrator decides which workflows each can use)',
              head: ['Class', 'Example', 'Approved by (as delivered)'],
              rows: [
                ['Editorial', 'Spelling, formatting', 'Sub-function approver'],
                ['Minor', 'Attribute value, task wording', 'Sub-function approver'],
                ['Major', 'New activity, changed role or control', 'Sub-function approver → function approver'],
                ['Structural', 'Split, merge, new or retired process', 'Sub-function → function → global approver'],
              ],
            },
          },
        ],
      },
      {
        id: 'approvals',
        title: 'Approving and rejecting',
        summary: 'Decide approval steps for your area.',
        icon: 'shield-check',
        roles: ['approver', 'admin'],
        blocks: [
          {
            steps: [
              { title: 'Open your queue', text: 'Go to **Approvals → Waiting for me**. Overdue requests are flagged.' },
              {
                title: 'Review',
                text: 'Open a request to see its steps, the comment, the activity changes against the live model and the quality checks. The ring shows how many of the checks pass.',
              },
              {
                title: 'Decide',
                text: 'Click **Approve** or **Reject**. A rejection needs a reason and returns the version to Draft.',
              },
              {
                title: 'Next step',
                text: 'After your approval the request moves to the next step of its workflow; the last approval makes the version live. In a step where **all** named people must approve, it waits for the others first.',
              },
            ],
          },
          {
            list: [
              'You decide a step when your Approver role sits on that level of the process (its sub-function or function), when the workflow names you, or when you are an approver of the whole library.',
              '**All pending** lists every open request in your area, **Decided** those that are finished. Choose a **Process** to see only its requests. **How approval works** explains the rules in use.',
              'The request shows who is awaited, how long the current step has waited, and what everybody wrote.',
              'A step without an approver is skipped, unless System settings say that it blocks the submission.',
              'A different person must decide each step, and never the submitter.',
            ],
          },
          { go: [{ label: 'Open Approvals', to: '/approvals' }] },
        ],
      },
    ],
  },
  // ======================================================================= 6
  {
    id: 'admin',
    title: 'Administration',
    sections: [
      {
        id: 'users',
        title: 'Users and access',
        summary: 'Create users and give them roles on the whole library, functions or sub-functions.',
        icon: 'key',
        roles: ['admin'],
        blocks: [
          {
            p: 'Access is a **role** (Modeler, Approver or Viewer) on a **scope**. The hierarchy starts with the **L1 functions**: a scope is the **whole library** (every function, including functions added later), one **function** or one **sub-function**. A role covers its scope and everything below it.',
          },
          {
            table: {
              caption: 'Ready-made access profiles (Users & Access → New user / Edit → Access)',
              head: ['Profile', 'Grants', 'For'],
              rows: [
                ['Global viewer', 'Viewer · whole library', 'Executives, auditors, the PMO'],
                ['Global modeler', 'Modeler · whole library', 'Process analysts who model in every function'],
                [
                  'Global approver',
                  'Approver · whole library',
                  'Decides the global approval step and can stand in for any level',
                ],
                ['Process excellence lead', 'Modeler + Approver · whole library', 'The process excellence team'],
                [
                  'Function lead',
                  'Modeler + Approver · the functions you choose',
                  'Functional heads and group leaders',
                ],
              ],
            },
          },
          {
            steps: [
              {
                title: 'New user',
                text: 'Go to **Access & adoption → Users & Access → New user**. Enter username (e.g. modeler.finance), display name, e-mail, job title, business unit and an initial password of at least 12 characters.',
              },
              {
                title: 'Give access',
                text: 'Click a **profile** — or **Add one line** (role × scope) — or **Add on several functions**: choose the role (Viewer, Modeler, Approver or Modeler + Approver), pick the functions or sub-functions from the list and add them in one go. *Result* summarises the access.',
              },
              {
                title: 'Find people',
                text: 'Filter the user list by **Role** and by **Access to** — the whole library or a function (including its sub-functions).',
              },
              {
                title: 'By scope',
                text: 'The **Access by scope** view lists the whole library, every function and the sub-functions that have grants (tick *Show every sub-function* for all); click **+** to grant and **×** to revoke.',
              },
              { title: 'Disable', text: 'Untick **Active** to stop a user signing in; history is kept.' },
            ],
          },
          {
            tip: 'Every function and sub-function has an **Access** tab showing who can model, approve and view it; processes inherit it. Accounts for other systems are created on **API Access**, not here.',
          },
          { go: [{ label: 'Watch how users are added', to: '/journeys?journey=people' }] },
        ],
      },
      {
        id: 'analytics',
        title: 'Adoption and usage',
        summary: 'See who uses the Process Hub, what they open and change, and how far the content has come.',
        icon: 'bar-chart',
        roles: ['admin'],
        blocks: [
          {
            p: 'Go to **Access & adoption → Adoption & Usage** and choose the period: **7, 30, 90 or 180 days**. The Process Hub counts, per person and day, the pages opened, sign-ins and API calls, and reads the changes from the audit trail.',
          },
          {
            list: [
              '**Adoption** — active users out of all active accounts; active this week; never signed in.',
              '**Daily activity** — page views, active users, changes and sign-ins per day.',
              '**Most used pages** and **active users by role** (administrator, modeler, approver, viewer).',
              '**What people changed** — created, updated, submitted, approved, generated models …',
              '**Content adoption** — L3 processes → profile complete → detailing started → submitted → approved model.',
              '**API usage** — calls per API account.',
              '**Activity by function** — processes, detailing started, approved and the changes in the period.',
              '**Most active users** and **not active in this period** — to follow up with training. **CSV** downloads the figures.',
            ],
          },
          { tip: 'Counts are kept per person and day — no screen content is recorded.' },
        ],
      },
      {
        id: 'api-access',
        title: 'API access',
        summary: 'Let other systems call the Process Hub with a secure token.',
        icon: 'plug',
        roles: ['admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Create an API account',
                text: 'Go to **Access & adoption → API Access → New API account**. Enter a username (e.g. api.powerbi), the name of the calling system, the purpose and a password (12+ characters). Choose the role and scope — **Viewer on the whole library** is enough for reporting — and how long the token is valid (30 days to 1 year, or no expiry).',
              },
              {
                title: 'Copy the token',
                text: 'The Process Hub generates a secure token `xct_…` and shows it **once**, with a ready-to-use example. Only a SHA-256 digest is stored.',
              },
              {
                title: 'Call the API',
                text: 'Send `Authorization: Bearer <token>` with every request, e.g. `GET /api/v1/processes/nodes/index/`. Examples, conventions and every endpoint are in the chapter **API for other systems**.',
              },
              {
                title: 'New token from username and password',
                text: 'A system can also get a token itself: `POST /api/v1/auth/token/` with the API account’s username and password (valid 90 days). `GET /api/v1/auth/token/info/` shows what a token can do; `POST /api/v1/auth/token/revoke/` revokes it.',
              },
              {
                title: 'Rotate, revoke, disable',
                text: '**New token**, switch the calling system, then **Revoke** the old token. **Disable** revokes every token of the account; **Delete** removes it.',
              },
            ],
          },
          {
            warn: 'API accounts cannot sign in to the browser and never become administrators. Their calls appear in Adoption & usage and their changes in the Audit trail.',
          },
        ],
      },
      {
        id: 'reference',
        title: 'Reference data',
        summary: 'The lists every form offers.',
        icon: 'database',
        roles: ['admin'],
        blocks: [
          {
            p: 'Maintain the **executing systems**, the **applicable domains**, document types, control types, external parties, task frequencies and the job architecture (entities / business units, job families, sub job families, jobs). The job families and sub job families of the Reference sheet are loaded with the index.',
          },
          {
            list: [
              'Add, rename or make an item inactive. Inactive items stay on existing records but are no longer offered.',
              'Values are checked when a process is saved, so keep the lists complete before teams start.',
              'Codes use upper-case letters, digits, “-” or “_”.',
            ],
          },
        ],
      },
      {
        id: 'workflows',
        title: 'Approval workflows',
        summary: 'Set up who approves what, in which order, and where each workflow is used.',
        icon: 'shield-check',
        roles: ['admin'],
        blocks: [
          {
            p: 'A workflow is a **named list of steps**. Keep them on **System settings → Approvals**. The platform starts with three: *Short approval* (editorial and minor changes), *Standard approval* (major, the default) and *Full approval* (structural). Change them, copy them or add your own. Changes are saved at once and apply to **new** submissions; requests under way finish as they started.',
          },
          {
            table: {
              caption: 'Who can decide a step',
              head: ['Choice', 'Decided by'],
              rows: [
                ['Sub-function approver', 'An Approver whose access is set on the sub-function of the process'],
                ['Function approver', 'An Approver whose access is set on its function'],
                ['Global approver', 'An Approver of the whole library'],
                ['Any approver of the process', 'Any Approver whose access covers the process'],
                [
                  'Named people',
                  'The users you name: **one of them is enough**, or **all must approve**. Viewer access to the process is enough. A workflow never gives access: a named person who cannot see the process is not asked.',
                ],
              ],
            },
          },
          {
            steps: [
              {
                title: 'New workflow',
                text: 'Give it a name, then add the steps in order. Give a step its own name (e.g. *Quality review*) and, if you want, the days allowed.',
              },
              {
                title: 'When it is offered',
                text: 'Choose change classes, As-Is or To-Be, and functions, sub-functions or processes. Empty means everywhere. A workflow set for a process, sub-function or function **replaces** the general ones there: the closest one wins, so a stricter rule of an area cannot be avoided.',
              },
              {
                title: 'Try it',
                text: 'Choose a process to see who would decide each step, before you save. A step that is skipped or cannot work is marked with the reason.',
              },
              {
                title: 'Default',
                text: 'The default workflow is used when no other one fits. There is always exactly one.',
              },
            ],
          },
          {
            list: [
              'The submitter never approves, whatever the workflow says.',
              'When the submitter is the only person who could decide a step, the step stays and somebody who may stand in decides it.',
              'Every change of a workflow is in the audit trail.',
            ],
          },
          { go: [{ label: 'Open the workflows', to: '/manage/settings?tab=approvals' }] },
        ],
      },
      {
        id: 'documents',
        title: 'SOP templates and your own Word format',
        summary: 'Choose the templates people can use, and upload the SOP format of the organization.',
        icon: 'file-text',
        roles: ['admin'],
        blocks: [
          {
            p: 'On **System settings → SOP templates** switch the three built-in templates on or off and choose the one that is proposed first. To use the organization’s own format, upload it as a **Word template**.',
          },
          {
            steps: [
              {
                title: 'Start',
                text: 'Click **Template to adapt** for a Word file with every placeholder in place, or open your own SOP document.',
              },
              {
                title: 'Put in the placeholders',
                text: 'Fields such as *{{process_name}}* or *{{version}}* can stand anywhere, also in headers and tables. Sections such as *{{procedure}}* stand alone in a paragraph. The full list is on the page under **Placeholders you can use**. *{{procedure}}* is required.',
              },
              {
                title: 'Upload',
                text: 'The file is checked: macros, embedded objects and linked content are refused, and unknown placeholders are listed. Then it appears among the templates in **Generate SOP**.',
              },
            ],
          },
          {
            tip: 'The steps take the number of the heading above *{{procedure}}*: under “6. Procedure” they are 6.1, 6.2 … If your headings number themselves, write *{{procedure 6}}*. A template without *{{status}}* gets “DRAFT, not approved” on every page until the model is approved.',
          },
          { go: [{ label: 'Open SOP templates', to: '/manage/settings?tab=documents' }] },
        ],
      },
      {
        id: 'settings',
        title: 'System settings',
        summary: 'Organisation, project stage, approvals, documents, modelling rules and code formats.',
        icon: 'settings',
        roles: ['admin'],
        blocks: [
          {
            p: '**Project stage.** On the **Organization** tab choose the stage the platform is in and click **Save settings**. Everyone sees it in the header of every page. A new installation starts in *Development*.',
          },
          {
            table: {
              head: ['Stage', 'Use it when'],
              rows: [
                ['Development', 'The platform is being built; content and screens can change at any time.'],
                ['Testing', 'The project team tests functions and integrations.'],
                ['User acceptance testing', 'Business users check it against their needs and sign off.'],
                ['Pre-production', 'Final check with real data and settings before go-live.'],
                ['Pilot', 'It is live for a first group of departments.'],
                ['Hypercare', 'It has just gone live and the project team gives extra support.'],
                ['Live', 'It is in normal use; the content is the official reference.'],
                ['Maintenance', 'Planned work is in progress and some functions may be limited.'],
              ],
            },
          },
          {
            table: {
              head: ['Tab', 'What you set'],
              rows: [
                [
                  'Organization',
                  'Company and platform names, tagline, support e-mail, and the **project stage** shown in the header.',
                ],
                [
                  'Approvals',
                  'The approval workflows (saved at once), whether the submitter can choose, steps without approvers, stand-ins, one person per step, note on approval, overdue days, the proposed change class.',
                ],
                [
                  'SOP templates',
                  'The SOP templates people can choose and the one proposed first, and your own Word templates.',
                ],
                [
                  'E-mail',
                  'The mail server or Microsoft 365 app, the sender, a test, and who gets a message. It has its own save button.',
                ],
                [
                  'Modelling rules',
                  'Complete profile before submitting, As-Is before To-Be, who may delete, review cycle.',
                ],
                [
                  'Modelling standard',
                  'Thresholds of the checks (words, activities, tasks), required KPI / SLA, approved verbs, words a task may not start with.',
                ],
                ['Code formats', 'Patterns and hints for each level, with a tester.'],
                ['System information', 'Version, database, security settings and content counts.'],
              ],
            },
          },
          {
            warn: 'Changes apply immediately for everyone. Click **Save settings**; **Discard** undoes unsaved changes.',
          },
        ],
      },
      {
        id: 'email',
        title: 'E-mail notifications',
        summary: 'Set up the mail server, test it, and choose who gets a message.',
        icon: 'send',
        roles: ['admin'],
        blocks: [
          {
            p: 'Open **System settings → E-mail**. Notifications are **off** until you switch them on, so you can prepare and test everything first.',
          },
          {
            table: {
              head: ['Method', 'What you need', 'Use it when'],
              rows: [
                [
                  '**SMTP server**',
                  'Mail server (host), port, encryption, username and password',
                  'Your mail system accepts a username and password, or IT gives you a relay in the company network.',
                ],
                [
                  '**Microsoft 365 app**',
                  'Directory (tenant) ID, Application (client) ID, client secret, sender mailbox',
                  'You use Microsoft 365. Microsoft is switching off password sign-in for SMTP by default. It also works where the hosting blocks mail ports.',
                ],
              ],
            },
          },
          {
            table: {
              head: ['Encryption', 'Usual port'],
              rows: [
                ['STARTTLS', '587'],
                ['SSL/TLS', '465'],
                ['None (only a relay inside the company network)', '25'],
              ],
            },
          },
          {
            steps: [
              {
                title: 'Fill in the method and the sender',
                text: 'The buttons after **Fill in for** enter the usual server, port and encryption. The password is stored encrypted and is never shown again.',
              },
              {
                title: 'Check the connection',
                text: 'The application talks to the server with what is in the form and lists every step: find the server, connect to the port, encrypt, sign in. Nothing needs to be saved for a test.',
              },
              {
                title: 'Send a test e-mail',
                text: 'Enter your own address and click **Send test**. The server accepting the message is not the same as delivery: look in your inbox and in the junk folder.',
              },
              {
                title: 'Choose who gets a message',
                text: 'Switch each message on or off. Below the list you see the active users without an e-mail address; add it on **Users & Access**.',
              },
              {
                title: 'Switch it on and save',
                text: 'Switch on **Send e-mail notifications** and click **Save e-mail settings**.',
              },
            ],
          },
          {
            table: {
              head: ['Message', 'Who gets it', 'At the start'],
              rows: [
                ['A model waits for a decision', 'Approvers of the current step', 'On'],
                ['The model is approved', 'The modeler who submitted it', 'On'],
                ['The model is rejected, with the reason', 'The modeler who submitted it', 'On'],
                ['The request is withdrawn', 'Approvers of the step that was waiting', 'On'],
                ['A new approved model', 'Viewers and modelers with access to that area', 'Off'],
              ],
            },
          },
          {
            table: {
              head: ['The test stops at', 'Usual reason'],
              rows: [
                ['Find the server', 'A spelling mistake, or a name that exists only inside the company network'],
                [
                  'Connect to port',
                  'A firewall or the hosting blocks the port. Render blocks port 25 always, and 465 and 587 on the free plan.',
                ],
                ['Encrypt the connection', 'STARTTLS and SSL/TLS are mixed up, or the certificate is not trusted'],
                [
                  'Sign in',
                  'Wrong password, an account that needs an app password, or password sign-in is switched off',
                ],
                ['Accept the sender', 'The account may not send from this address'],
                ['Accept the recipient', 'The server does not send to addresses outside the company'],
              ],
            },
          },
          {
            p: 'When a test fails you see the reason, what to do, and the **answer of the server** word for word. **Copy the report for IT** copies all of it, without the password.',
          },
          {
            p: '**Last messages** lists the notifications with their result. A message that was not sent shows why; repair the settings and click **Send again**.',
          },
          {
            tip: 'A mail problem never stops the work: approvals go on, and the message waits in the list as *Not sent*.',
          },
          {
            warn: 'The e-mail settings are not part of a backup, because of the password. After a move to a new server, enter them again.',
          },
        ],
      },
      {
        id: 'backup',
        title: 'Backup and restore',
        summary: 'Copy all application data and bring it back when needed.',
        icon: 'database',
        roles: ['admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Create a backup',
                text: 'Go to **System administration → Backup & Restore**, add a note and click **Create backup**. It contains processes, models, activities, tasks, roles, risks, documents, users and access, approvals, reference data, settings and the audit trail.',
              },
              { title: 'Download it', text: 'Click **Download** to keep the .zip file in a secured company location.' },
              {
                title: 'Restore',
                text: 'Click **Restore** on a backup, compare the numbers, type **RESTORE** and confirm. A safety copy of the current data is taken first. The window shows every step and the percentage: keep the page open until it is finished. Everyone is signed out afterwards.',
              },
              {
                title: 'Move between environments',
                text: 'Use **Upload a backup file** to bring a backup from another Process Hub environment of the same version, then restore it.',
              },
            ],
          },
          {
            tip: 'If the connection is lost during a backup or a restore, the server finishes the work by itself. Reload the page after a minute and look at the list: a restored backup shows the time under its name.',
          },
          {
            warn: 'A restore replaces all current data. Backups can only be restored into the same application version that made them.',
          },
          {
            tip: 'Create a backup before each department’s go-live, before bulk Excel imports and before changing settings. Server operators can also run `python manage.py hub_backup file.zip` and `hub_restore file.zip --yes`.',
          },
        ],
      },
      {
        id: 'audit',
        title: 'Audit trail',
        summary: 'Who changed what, and when.',
        icon: 'history',
        roles: ['admin'],
        blocks: [
          {
            p: '**System administration → Audit Trail** lists every create, update, delete, submission, decision, access change and import. Search by text, filter by action, sort by any column and page through. Entries cannot be edited.',
          },
        ],
      },
    ],
  },
  // ======================================================================= 7
  // ======================================================================= BPMN 2.0 reference
  {
    id: 'bpmn',
    title: 'BPMN 2.0 reference',
    sections: [
      {
        id: 'bpmn-basics',
        title: 'BPMN 2.0 at a glance',
        summary: 'The four families of shapes and how to read them.',
        icon: 'shapes',
        roles: ALL,
        blocks: [
          {
            p: '**BPMN 2.0** (Business Process Model and Notation, OMG specification 2.0.2) is the standard notation of every model in the Process Hub. A diagram uses four families of shapes: **flow objects** (events, activities, gateways) that make the process, **connecting objects** (sequence, message and association lines), **data and artifacts** (data objects, data stores, annotations) and **swimlanes** (pools and lanes) that say who does the work.',
          },
          {
            symbols: [
              {
                icon: 'start-event-none',
                title: 'Event — a circle',
                text: 'Something that happens: a start, something on the way, or an end.',
              },
              {
                icon: 'task',
                title: 'Activity — a rounded rectangle',
                text: 'Work that someone or a system performs.',
              },
              {
                icon: 'gateway-none',
                title: 'Gateway — a diamond',
                text: 'Where the flow splits into paths or joins them again.',
              },
              {
                flow: 'sequence',
                title: 'Sequence flow — a solid arrow',
                text: 'The order of the work inside one pool.',
              },
              {
                icon: 'participant',
                title: 'Pool and lanes',
                text: 'A participant (pool) and the roles inside it (lanes).',
              },
              { icon: 'data-object', title: 'Data object', text: 'Information the process creates or uses.' },
            ],
          },
          {
            table: {
              caption: 'How to read an event at a glance',
              head: ['Look', 'Meaning'],
              rows: [
                ['Thin single border', 'Start event — where the process begins'],
                [
                  'Double border',
                  'Intermediate event — happens while the process runs (in the flow or on the edge of an activity)',
                ],
                ['Thick border', 'End event — where a path finishes'],
                ['Dashed border', 'Non-interrupting — the work in progress goes on and a new path starts beside it'],
                ['Hollow (outlined) icon', 'Catching — the process waits for the trigger'],
                ['Filled icon', 'Throwing — the process sends the trigger'],
              ],
            },
          },
          {
            go: [{ label: 'The notation in the Process Hub', to: '/guide#bpmn-notation' }],
          },
        ],
      },
      {
        id: 'bpmn-events',
        title: 'Events',
        summary: 'Every trigger and where BPMN allows it — start, intermediate, boundary, end.',
        icon: 'route',
        roles: ALL,
        blocks: [
          {
            p: 'An event is something that **happens**, rather than work that is done. Its border says **when** it happens (start, on the way, end) and the small icon inside says **what** happens (the trigger). Not every trigger is allowed everywhere: a dash in the table below is a combination the specification does not allow.',
          },
          { eventMatrix: true },
          {
            tip: 'Cancel events belong only to transactions (a sub-process drawn with a double border). Error and Cancel boundary events always interrupt the activity.',
          },
          {
            table: {
              caption: 'Boundary events — an event on the edge of an activity',
              head: ['Border', 'What happens when it fires', 'Example at Al-Ayuni'],
              rows: [
                [
                  'Solid (interrupting)',
                  'The activity stops and the flow leaves through the event’s path.',
                  'Error “Supplier blocked” on *Create the payment* → *Resolve the supplier hold*',
                ],
                [
                  'Dashed (non-interrupting)',
                  'The activity goes on; a second path starts in parallel.',
                  'Timer “2 working days” on *Approve the invoice* → *Remind the approver*',
                ],
                [
                  'Compensation',
                  'Fires after the activity has completed, to undo it.',
                  'Compensation on *Post the journal* → *Reverse the journal*',
                ],
              ],
            },
          },
          {
            p: 'A boundary event acts **only while its activity is running**. Use it for deadlines, exceptions and reminders instead of drawing extra gateways.',
          },
        ],
      },
      {
        id: 'bpmn-activities',
        title: 'Activities, task types and markers',
        summary: 'The kinds of work, the icon that says who or what performs it, and repetition markers.',
        icon: 'workflow',
        roles: ALL,
        blocks: [
          {
            symbols: [
              { icon: 'task', title: 'Task', text: 'One unit of work that is not broken down further in this model.' },
              {
                icon: 'subprocess-collapsed',
                title: 'Sub-process (collapsed, +)',
                text: 'A group of steps shown as one box; its detail sits inside. In the Process Hub: an activity (L4) that opens its own diagram of tasks (L5).',
              },
              {
                icon: 'call-activity',
                title: 'Call activity (thick border)',
                text: 'Calls a process that is modelled separately and reused.',
              },
              {
                icon: 'event-subprocess-expanded',
                title: 'Event sub-process (dotted border)',
                text: 'Starts only when its start event occurs, e.g. a cancellation request.',
              },
              {
                icon: 'transaction',
                title: 'Transaction (double border)',
                text: 'All or nothing: every step completes, or all are undone.',
              },
            ],
          },
          {
            p: '**Task types** — the icon in the top-left corner of a task says who or what performs it:',
          },
          {
            symbols: [
              { icon: 'user-task', title: 'User task', text: 'A person does it in a system (a worklist or a screen).' },
              {
                icon: 'service-task',
                title: 'Service task',
                text: 'A system, an integration or a scheduled process does it.',
              },
              { icon: 'script-task', title: 'Script task', text: 'The workflow engine runs a script.' },
              { icon: 'send-task', title: 'Send task', text: 'Sends a message to another participant.' },
              { icon: 'receive-task', title: 'Receive task', text: 'Waits until a message arrives.' },
              { icon: 'manual-task', title: 'Manual task', text: 'Done without any system, e.g. a wet signature.' },
              {
                icon: 'business-rule-task',
                title: 'Business rule task',
                text: 'Applies a rule or a decision table (DMN).',
              },
            ],
          },
          {
            p: '**Markers** — drawn at the bottom centre of an activity:',
          },
          {
            symbols: [
              { icon: 'loop-marker', title: 'Loop', text: 'Repeats while a condition holds.' },
              {
                icon: 'parallel-mi-marker',
                title: 'Multi-instance, parallel (|||)',
                text: 'Runs once per item, all at the same time.',
              },
              {
                icon: 'sequential-mi-marker',
                title: 'Multi-instance, sequential (≡)',
                text: 'Runs once per item, one after the other.',
              },
              { icon: 'compensation-marker', title: 'Compensation', text: 'The activity that undoes another one.' },
              { icon: 'ad-hoc-marker', title: 'Ad hoc (~)', text: 'The steps inside run in any order.' },
            ],
          },
          {
            tip: 'Name every activity **verb + object** — *Approve the invoice*, not *Invoice approval* or *Invoice*. The Process Hub checks this on the Quality tab.',
          },
        ],
      },
      {
        id: 'bpmn-gateways',
        title: 'Gateways',
        summary: 'Splitting and joining the flow — exclusive, parallel, inclusive, event-based, complex.',
        icon: 'git-branch',
        roles: ALL,
        blocks: [
          {
            symbols: [
              {
                icon: 'gateway-xor',
                title: 'Exclusive (XOR)',
                text: 'Split: exactly one path — the first whose condition is true; mark one path as the default. Join: lets each arriving path through without waiting.',
              },
              {
                icon: 'gateway-parallel',
                title: 'Parallel (AND)',
                text: 'Split: starts every path at once, no conditions. Join: waits until all paths have arrived.',
              },
              {
                icon: 'gateway-or',
                title: 'Inclusive (OR)',
                text: 'Split: starts one or more paths — every path whose condition is true. Join: waits for the paths that were started.',
              },
              {
                icon: 'gateway-eventbased',
                title: 'Event-based',
                text: 'Waits for whichever event happens first (a message, a timer …) and follows that path; the others are dropped. Only catching events or receive tasks may follow it.',
              },
              {
                icon: 'gateway-complex',
                title: 'Complex',
                text: 'Follows its own rule, e.g. go on when 2 of 3 approvals have arrived. Use it only when no other gateway fits.',
              },
            ],
          },
          {
            tip: 'Close a split with a join of the **same type**, and write the gateway as a **question** with **labelled paths** (*Invoice approved?* — *Approved* / *Rejected*).',
          },
        ],
      },
      {
        id: 'bpmn-flows-data',
        title: 'Flows, data and swimlanes',
        summary: 'How elements connect, how data is shown, and who does the work.',
        icon: 'list-tree',
        roles: ALL,
        blocks: [
          {
            symbols: [
              { flow: 'sequence', title: 'Sequence flow', text: 'The order of execution, always inside one pool.' },
              {
                flow: 'default',
                title: 'Default flow (slash at the start)',
                text: 'Taken when no other condition of the gateway or activity is true.',
              },
              {
                flow: 'conditional',
                title: 'Conditional flow (small diamond at the start)',
                text: 'Taken only when its condition is true.',
              },
              {
                flow: 'message',
                title: 'Message flow (dashed, open circle and arrow)',
                text: 'A message between two pools — never inside one pool.',
              },
              { flow: 'association', title: 'Association (dotted)', text: 'Links an annotation to an element.' },
              {
                flow: 'data',
                title: 'Data association (dotted with arrow)',
                text: 'Links data to the activity that reads or writes it.',
              },
            ],
          },
          {
            symbols: [
              {
                icon: 'data-object',
                title: 'Data object',
                text: 'Information created or used by this process instance, e.g. the supplier invoice.',
              },
              { icon: 'data-input', title: 'Data input', text: 'Information the process receives (hollow arrow).' },
              { icon: 'data-output', title: 'Data output', text: 'Information the process delivers (filled arrow).' },
              {
                icon: 'data-store',
                title: 'Data store',
                text: 'Information kept outside the process, e.g. Oracle Fusion or SharePoint.',
              },
              { icon: 'text-annotation', title: 'Text annotation', text: 'A note for the reader.' },
              {
                icon: 'group',
                title: 'Group',
                text: 'Frames related elements, e.g. one phase; no effect on the flow.',
              },
            ],
          },
          {
            symbols: [
              {
                icon: 'participant',
                title: 'Pool',
                text: 'A participant: Al-Ayuni, a supplier, a client, an authority, an external system. A collapsed (empty) pool is a partner whose inside is not modelled.',
              },
              {
                icon: 'lane-divide-two',
                title: 'Lane',
                text: 'A role inside the pool — a job function, never a named person. In the Process Hub each lane is linked to its sub job family.',
              },
            ],
          },
          {
            warn: 'A sequence flow never leaves its pool. Between pools use a **message flow**; between lanes of the same pool use a **sequence flow**.',
          },
        ],
      },
      {
        id: 'bpmn-mistakes',
        title: 'Common modelling mistakes',
        summary: 'Eight mistakes to avoid, and how the Process Hub helps.',
        icon: 'shield-check',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['#', 'Mistake', 'Do this instead', 'In the Process Hub'],
              rows: [
                [
                  '1',
                  'A parallel split closed by an exclusive join (or the reverse) — the flow waits forever or work runs twice',
                  'Join with the same gateway type as the split',
                  'The model builder pairs *Join before this step* with the split type',
                ],
                [
                  '2',
                  'A sequence flow between two pools',
                  'Use a message flow',
                  'Partners are separate pools reached by message flows',
                ],
                [
                  '3',
                  'A message flow between lanes of the same pool',
                  'Use a sequence flow',
                  'Lanes are roles inside the Al-Ayuni pool',
                ],
                [
                  '4',
                  'A gateway without a question, unlabelled paths, or no default path',
                  'Ask a question; label every path; mark a default',
                  '*Decision question* and *Paths* (e.g. *Yes → 04; No → 02*)',
                ],
                [
                  '5',
                  'Activities named with a noun (*Invoice*)',
                  'Verb + object (*Approve the invoice*)',
                  'Quality check *Activity names are verb + object*',
                ],
                [
                  '6',
                  'Paths with no start or end event',
                  'One explicit start; every path ends in an end event',
                  'The generator always draws them',
                ],
                [
                  '7',
                  'Data linked with sequence flows',
                  'Link data with data associations',
                  '*Show inputs / outputs as data objects*',
                ],
                [
                  '8',
                  'More than about 30 elements on one level',
                  'Group steps into sub-processes',
                  'Quality check: 5 to 15 L4 activities per process',
                ],
              ],
            },
          },
        ],
      },
      {
        id: 'bpmn-example',
        title: 'Example: supplier invoice approval',
        summary: 'A complete BPMN 2.0 model that uses the elements above.',
        icon: 'file-plus',
        roles: ALL,
        blocks: [
          {
            p: 'The supplier is a separate (collapsed) pool, so the invoice arrives through a **message flow** at a **message start event**. A **service task** captures the data from the **data object** *Supplier invoice*; the accountant matches it in a **user task**. The **exclusive gateway** asks whether the amount is above the **Delegation of Authority** limit: *No* is the **default flow**; *Yes* goes to the Finance Manager’s lane. A **non-interrupting timer** on *Approve the invoice* alerts the Finance Director after 2 working days while the approval goes on. A second exclusive gateway **joins** both paths before a service task posts the invoice to the **data store** *Oracle Fusion*.',
          },
          {
            bpmnExample: {
              xml: INVOICE_APPROVAL_XML,
              height: 480,
              caption: 'Zoom with the buttons or the mouse wheel; drag to move around.',
            },
          },
          {
            go: [{ label: 'Generate a model like this with the Model builder', to: '/guide#model-builder' }],
          },
        ],
      },
    ],
  },
  // ======================================================================= API
  {
    id: 'api',
    title: 'API for other systems',
    sections: [
      {
        id: 'api-overview',
        title: 'API overview and quick start',
        summary: 'Read and update the Process Hub from Power BI, Oracle, SharePoint or your own scripts.',
        icon: 'plug',
        roles: ALL,
        blocks: [
          {
            p: 'The Process Hub has a **REST API** (JSON over HTTPS) with everything the screens use: the Business Process Index, the process profiles, the BPMN models and their versions, the L4 activities and L5 tasks, approvals, reference data and settings. Other systems call it with an **API access account** and a **secure token**; the account’s access grants decide what the token can read and change, exactly like a person’s.',
          },
          {
            table: {
              head: ['Item', 'Value'],
              rows: [
                ['Base address', '`https://<your Process Hub address>/api/v1/`'],
                ['Format', 'JSON in and out (`Content-Type: application/json`); dates in ISO 8601, UTC'],
                ['Authentication', '`Authorization: Bearer xct_…` on every call'],
                ['Interactive docs', '`/api/v1/docs/` — try each endpoint in the browser (sign in first)'],
                [
                  'OpenAPI 3 file',
                  '`/api/v1/schema/` (YAML) or `/api/v1/schema/?format=json` — import it into Postman, Power BI or a code generator',
                ],
                [
                  'Version',
                  'The address carries the API version (`v1`); new fields can be added, existing ones are not removed within v1',
                ],
              ],
            },
          },
          {
            steps: [
              {
                title: 'Get an API account',
                text: 'An administrator creates it on **Access & adoption → API Access** (see *API Access*) with the access the system needs — **Viewer** on the whole library is enough for reporting.',
              },
              {
                title: 'Get a token',
                text: 'Copy the token shown when the account is created, or let the system ask for one with its username and password: `POST /api/v1/auth/token/`.',
              },
              {
                title: 'Check the token',
                text: '`GET /api/v1/auth/token/info/` returns the account, the token’s expiry and its access grants.',
              },
              {
                title: 'Read the index',
                text: '`GET /api/v1/processes/nodes/index/` returns every L3 process the account can see, with its function › sub-function, owner, domains, entities, priority, model status and activity / task counts.',
              },
            ],
          },
          {
            code: {
              title: 'curl — get a token, then read the index',
              text: `curl -X POST {origin}/api/v1/auth/token/ \\
  -H "Content-Type: application/json" \\
  -d '{"username": "api.powerbi", "password": "<password>", "name": "Power BI refresh"}'
# → {"token": "xct_…", "token_type": "Bearer", "expires_at": "…"}

curl -H "Authorization: Bearer xct_…" {origin}/api/v1/processes/nodes/index/`,
            },
          },
          {
            code: {
              title: 'PowerShell',
              text: `$h = @{ Authorization = "Bearer xct_…" }
$index = Invoke-RestMethod -Uri "{origin}/api/v1/processes/nodes/index/" -Headers $h
$index | Select-Object code, name, owner, @{ n = "stage"; e = { $_.stage.name } } | Format-Table`,
            },
          },
          {
            code: {
              title: 'Python',
              text: `import requests

BASE = "{origin}/api/v1"
s = requests.Session()
s.headers["Authorization"] = "Bearer xct_…"

for p in s.get(f"{BASE}/processes/nodes/index/", timeout=30).json():
    print(p["code"], p["name"], p["stage"]["name"])

# one process with its profile, then its L4 activities
proc = s.get(f"{BASE}/processes/nodes/ACM-FIN-13-066/").json()
acts = s.get(f"{BASE}/processes/activities/", params={"process__code": "ACM-FIN-13-066", "in_current_model": "true"}).json()`,
            },
          },
          {
            code: {
              title: 'Power BI (Power Query M)',
              text: `let
    Source = Json.Document(Web.Contents("{origin}/api/v1/processes/nodes/index/",
        [Headers = [Authorization = "Bearer xct_…"]])),
    Table = Table.FromRecords(Source)
in
    Table`,
            },
          },
          {
            tip: 'Keep the token in the calling system’s secret store (Power BI credentials, Azure Key Vault, a CI secret) — never in a shared file or an e-mail.',
          },
        ],
      },
      {
        id: 'api-auth',
        title: 'Tokens and security',
        summary: 'How tokens are issued, checked, rotated and revoked.',
        icon: 'key',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Call', 'What it does'],
              rows: [
                [
                  '`POST /api/v1/auth/token/`',
                  'Username + password of an API account → a new token (valid 90 days). Body: `username`, `password`, optional `name`.',
                ],
                [
                  '`GET /api/v1/auth/token/info/`',
                  'The account (username, name, purpose), the token (name, status, expiry, last use) and the access grants.',
                ],
                [
                  '`POST /api/v1/auth/token/revoke/`',
                  'Revokes the token used for the call — the calling system signs itself out.',
                ],
                [
                  'Access & adoption → API Access',
                  'Administrators create accounts, generate tokens (30, 90, 180, 365 days or no expiry), revoke tokens, disable or delete accounts.',
                ],
              ],
            },
          },
          {
            list: [
              'A token looks like `xct_<prefix>_<secret>` with a 256-bit secret. It is shown **once**; the Process Hub keeps only its SHA-256 digest.',
              'Send it as `Authorization: Bearer <token>` (or `Token <token>`). HTTPS only.',
              'A token reads and changes only what its account’s grants allow; API accounts can never sign in to the browser or become administrators.',
              'Rotate: generate a new token, switch the calling system, then revoke the old one. Disabling an account revokes all its tokens.',
              'Every call is counted under **Adoption & usage → API calls**; every change is in the **Audit Trail** under the API account’s name.',
            ],
          },
          {
            table: {
              caption: 'Answers when something is wrong — always {"error": {"code", "message", "details"}}',
              head: ['Status', 'Meaning', 'What to do'],
              rows: [
                ['400', 'Invalid input (details per field)', 'Correct the fields listed in `details`'],
                ['401', 'No token, or an invalid, expired or revoked token', 'Get a new token'],
                ['403', 'The account has no access to this item or action', 'Ask an administrator for the grant'],
                ['404', 'Not found (or not visible to the account)', 'Check the code or id'],
                ['409', 'A business rule stopped the change (e.g. the version is in review)', 'Read `error.message`'],
                ['429', 'Too many calls', 'Wait and retry; spread large reads over time'],
              ],
            },
          },
        ],
      },
      {
        id: 'api-conventions',
        title: 'Lists, filters and changes',
        summary: 'Paging, filtering, searching and updating through the API.',
        icon: 'list-tree',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Need', 'How'],
              rows: [
                ['Everything in one call', 'Lists return all rows by default (the library is small).'],
                [
                  'Pages',
                  'Add `?page=1` (and `page_size`, up to 500): the answer becomes `{count, next, previous, results}`.',
                ],
                [
                  'Filter',
                  'Field filters, e.g. `/processes/nodes/?level=3&parent__code=ACM`, `/processes/versions/?process__code=ACM-FIN-13-066&kind=To-Be&status=Approved`, `/processes/activities/?process__code=ACM-FIN-13-066&in_current_model=true`.',
                ],
                ['Search', '`?search=invoice` on lists, or `/processes/search/?q=invoice` across the library.'],
                [
                  'One process',
                  '`/processes/nodes/{code}/` — processes are addressed by their Process ID, e.g. `ACM-FIN-13-066`.',
                ],
                [
                  'Change part of a record',
                  '`PATCH` with only the fields to change, e.g. `{"sla": "≤ 2 working days"}` on an activity.',
                ],
                [
                  'Check before saving',
                  'Imports and the model generator accept `?check_only=1`: they validate and report without saving.',
                ],
                [
                  'BPMN file',
                  '`/processes/versions/{id}/export/` returns the BPMN 2.0 XML; `?metadata=1` embeds the activity and task details.',
                ],
              ],
            },
          },
          {
            code: {
              title: 'Example — update the SLA of an activity (modeler access needed)',
              text: `curl -X PATCH {origin}/api/v1/processes/activities/412/ \\
  -H "Authorization: Bearer xct_…" -H "Content-Type: application/json" \\
  -d '{"sla": "≤ 2 working days"}'`,
            },
          },
          {
            warn: 'Activity names, roles and the order of the flow come from the BPMN model. Change them in the model (or with `generate-model`), then submit the draft for approval — the API follows the same approval rules as the screens.',
          },
        ],
      },
      {
        id: 'api-reference',
        title: 'API reference — all endpoints',
        summary: 'Every endpoint of this installation, grouped, with who can call it.',
        icon: 'book',
        roles: ALL,
        blocks: [
          {
            p: 'The list below is read live from this installation, so it always matches the version you run. Click an endpoint for its parameters, JSON body, answers and a ready `curl` line; **Try it** opens the interactive docs, where you can call it with your session or a token (**Authorize**).',
          },
          { apiReference: true },
        ],
      },
    ],
  },
  {
    id: 'help',
    title: 'Help',
    sections: [
      {
        id: 'faq',
        title: 'Questions and answers',
        summary: 'Common questions from business teams.',
        icon: 'help-circle',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Question', 'Answer'],
              rows: [
                [
                  'I cannot see a process.',
                  'It is outside your access. Ask your administrator for a role on its sub-function or function.',
                ],
                [
                  'The Edit buttons are missing.',
                  'You have Viewer or Approver access there, or the version is not a Draft.',
                ],
                ['Submit is blocked.', 'Open **Quality** — fix the required checks listed in red.'],
                [
                  'I cannot approve a request.',
                  'You submitted it, you already decided an earlier step, or your role is not on that level.',
                ],
                [
                  'An activity is missing.',
                  'Activities come from the model. Add the task in the BPMN model and click **Save model**.',
                ],
                ['My system or domain is not in the list.', 'Ask an administrator to add it under Reference data.'],
                [
                  'The Excel import fails.',
                  'Read the list of problems (sheet and row), fix them and import again — nothing was saved.',
                ],
              ],
            },
          },
        ],
      },
      {
        id: 'glossary',
        title: 'Glossary',
        summary: 'Terms used in the Process Hub.',
        icon: 'book',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Term', 'Meaning'],
              rows: [
                ['As-Is', 'How the process works today.'],
                ['To-Be', 'How the process should work — the target design.'],
                ['BPMN', 'Business Process Model and Notation 2.0, the standard diagram language used for models.'],
                ['Lane / role', 'A row in the model for one job role or external party.'],
                [
                  'L5 diagram',
                  'The own diagram of an activity: its tasks as boxes in the swimlanes of the roles that perform them.',
                ],
                [
                  'Project stage',
                  'The stage the platform itself is in (Development … Live), shown in the header. It is not the status of a process.',
                ],
                ['Control point', 'The place in the flow where something is verified.'],
                ['Decision point', 'A question in the flow with defined exits.'],
                ['KPI', 'Key performance indicator with its target value.'],
                ['SLA', 'Service level agreement — the terms for a single service.'],
                [
                  'Process SME',
                  'The group coordinator responsible for documentation, reviews and maintenance of the process.',
                ],
                ['Process Owner', 'The functional head / group leader accountable for the process.'],
                [
                  'Process profile',
                  'The attributes of an L3 process — required and recommended fields, scores and governance.',
                ],
                [
                  'Prioritization score',
                  'The weighted score of the ten criteria (1–5), as a percentage; it ranks the processes.',
                ],
                [
                  'Applicable domain',
                  'Construction, Construction Support, Project Management, Project Management Support, Corporate Support, Corporate Management & Governance.',
                ],
                ['Entity', 'HLD HQ, ISB Infrastructure BU, EQP Equipment BU, PRD Production BU.'],
                ['Scope', 'The whole library, or one function or sub-function, on which a role is given.'],
                [
                  'Change class',
                  'Editorial, minor, major or structural: decides which approval workflows can be used.',
                ],
                ['Approval workflow', 'The named list of steps a submitted model passes before it is approved.'],
              ],
            },
          },
        ],
      },
    ],
  },
];
