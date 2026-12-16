/**
 * X-Core Process Hub — user guide content.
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
        title: 'Welcome to X-Core Process Hub',
        summary: 'What the Process Hub is and how Al-Ayuni uses it.',
        icon: 'sparkles',
        roles: ALL,
        blocks: [
          {
            p: 'X-Core Process Hub is Al-Ayuni’s **Business Process Index and Repository** — one place where every function, sub-function and process is described, modelled, detailed and approved. Each process keeps its approved **As-Is** model (how work is done today) and its approved **To-Be** model (how work should be done), with all versions and changes kept.',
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
            tip: 'L1 and L2 come from the process index reference: 20 functions and 99 sub-functions, each sub-function with the job family that executes it. Domains (Construction, Construction Support, Project Management, Project Management Support, Corporate Support, Corporate Management & Governance) are no longer a level — each L3 process names its **Applicable Domain(s)**. Business teams own L3 to L5.',
          },
        ],
      },
      {
        id: 'whats-new',
        title: 'What is new',
        summary: 'The latest changes in X-Core Process Hub.',
        icon: 'sparkles',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['Version', 'What changed'],
              rows: [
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
                  '**Two-way sync** between the model and the activities: every change on the diagram updates the activity details and L5 tasks, and every change on the Activities tab, the Details panel or the Model builder is written into the BPMN model (documentation, X-Core metadata, gateway question, data objects, swimlane names). Saving a diagram never undoes details edited meanwhile.',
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
                  '**Users & access** with ready-made profiles (global viewer / modeler / approver, process excellence lead, function lead) and grants on several functions at once; **Adoption & usage** analytics; **API access** with secure tokens.',
                ],
                [
                  'v3.1',
                  'Process tabs: **Process Details**, **Activities (L4) & Tasks (L5)**, **Model**, **Quality**, **Versions**. **Start detailing (L4 & L5)** creates the initial model, role, activity and (optional) task. Roles live inside Activities & Tasks. The list of empty required fields can be folded away.',
                ],
                [
                  'v3.0',
                  'The **process profile** (40 attributes, required / recommended, ten prioritization scores). Hierarchy **L1 function → L2 sub-function → L3 process** — domains are a process attribute. 20 functions and 99 sub-functions; the 8 Accounts payable processes; the process register in Excel.',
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
                text: 'Open the Process Hub link and sign in with the username and password your administrator gave you. After several wrong passwords the account is locked for a short time.',
              },
              {
                title: 'Read your access',
                text: 'Your name and access appear at the top right, for example **Modeler @ PRO** or **Global viewer**. You only see the parts of the repository your access covers, plus the levels above them for context.',
              },
              {
                title: 'Use the menu',
                text: 'The left menu has **Business processes** (Overview, Process Index, Process Repository), **Governance** (Approvals) and **Help** (this guide). Administrators also see **Administration**. The ☰ button hides the menu.',
              },
              {
                title: 'Pick a theme',
                text: 'Choose Classic light, Desert gold, Azure sky or Dark from **Theme** in the top bar. The choice is remembered on this browser.',
              },
            ],
          },
          { tip: 'Every page has a **? Guide** button that opens the matching part of this guide.' },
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
                text: 'Checks System settings and reference lists, confirms the 20 functions and 99 sub-functions loaded from the Reference sheet, and creates users with their access.',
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
        id: 'overview',
        title: 'Overview dashboard',
        summary: 'Your work and the key charts.',
        icon: 'layout',
        roles: ALL,
        blocks: [
          {
            list: [
              '**Work tiles** — requests waiting for your decision, your submissions in review, open drafts in your area and all pending approvals. Click a tile to open the list.',
              '**Level strip** — counts from functions (L1) down to tasks (L5).',
              '**Header** — three rings: profiles complete, detailing started and approved To-Be, as a share of the processes you can see.',
              '**Process journey** — how many processes have reached each step: in the index → profile complete → detailing (L4 / L5) → in review → approved To-Be.',
              '**Coverage by function** — for each L1 function: processes, profiles complete, detailing started, approved As-Is and approved To-Be, with bars.',
              '**Charts** — profile completeness, activity automation (L4), process automation level and approvals; **Recent process changes** lists the latest changes to processes, with a link to each.',
            ],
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
            p: 'The Process Index lists every L3 process you can see, with its function › sub-function, Process Owner and SME, applicable entities, **prioritization score**, approved As-Is and To-Be versions, activity and task counts, stage, check status and profile completeness.',
          },
          {
            steps: [
              {
                title: 'Filter',
                text: 'Choose a **Function** to see its sub-functions in **Sub-function**. Filter by **Entity**, model status or stage, or type in the search box. **Sort → Highest priority first** ranks the processes by their weighted score.',
              },
              { title: 'Open a process', text: 'Click a row to open the process in the repository.' },
              {
                title: 'Page through',
                text: 'Use the pager under the table and choose 10, 20, 50 or 100 rows per page.',
              },
              {
                title: 'Export',
                text: '**CSV** downloads the filtered list for Excel. **Process register (Excel)** downloads the full workbook (see *Process register (Excel)*).',
              },
            ],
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
              '**Drag the border** between the tree and the page to make the tree wider or narrower (long process names stay on one line); double-click the border to go back to the standard width. With the keyboard: focus the border and use ← and →. Your width is remembered in this browser.',
              'The ⟨ button hides the tree to give the process more room; **Show repository tree** brings it back.',
              'The header of a node shows its path, status, owner and the live As-Is and To-Be versions.',
            ],
          },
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
            p: 'The index starts loaded with **20 functions** (numbered 1–20, e.g. 13 Finance) and their **99 sub-functions**, each with the job family and sub-job family that execute it. New processes under a sub-function start with that job family.',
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
            tip: 'Server operators: `python manage.py load_process_index` adds any function, sub-function, reference list, job family or process pack that is missing (it runs on every start and never overwrites changes). Add `--update` to refresh the names from the Reference sheet.',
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
                text: 'The button is in the header of the process. Choose the **sub-function** of the new process (any sub-function you can model in), check the **Process ID** X-Core proposes (the next free number) and give the new process its **name** (verb + object).',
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
            p: 'Every process is scored on the ten criteria of the **Scoring Criteria** sheet (1 = lowest, 5 = highest; for Integration Simplicity, higher = easier). Open **Edit profile → Prioritization** and click a level for each criterion — the hint under each one explains what to look at.',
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
              '**Prioritization Score** = Σ(score × weight) ÷ (5 × total weight), shown as a percentage once all ten are scored.',
              'The colour of the score: green ≥ 75%, amber 40–75%, grey < 40%.',
              'Ties are broken by Business / Strategic Impact, then Financial Impact.',
              'The Process Index shows the score and can sort by the highest score (**Sort → Highest priority first**).',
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
              'Under **Performance**, use **+ KPI** and **+ SLA**. A KPI needs a name and its target; unit, data source and frequency are recommended.',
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
                text: 'Click **Start detailing (L4 & L5)** in the header or the card of the Process Details — or the list icon next to the process in the tree (processes not detailed yet show *to detail*).',
              },
              {
                title: 'Name the first role, activity and task',
                text: 'The first role is proposed from the sub-job family of the process. Give the first activity (verb + object) and, if you like, its first task — tasks are optional and can be added later. The dialog previews the start: trigger → activity → outcome.',
              },
              {
                title: 'Two new tabs open',
                text: 'X-Core creates the **To-Be v1.0** draft with an initial BPMN model — start event, the activity in its swimlane, end event — and the first task if you gave one. **Activities (L4) & Tasks (L5)** opens; **Model** shows the diagram.',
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
                  'X-Core',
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
                text: 'Click the arrow (or the *tasks* count) of an activity. In the row at the bottom type the task, pick its performer and the system screen, then **Add task**. **More fields…** opens the full task form.',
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
            tip: 'One role per activity. When the work passes to another role, start a new activity — that is what makes the swimlanes meaningful.',
          },
        ],
      },
      {
        id: 'model-builder',
        title: 'Model builder — generate the BPMN model without BPMN skills',
        summary:
          'Enter roles, activities, decisions and tasks (on screen or in Excel); X-Core draws the model and fills everything in.',
        icon: 'sparkles',
        roles: ['modeler', 'admin'],
        blocks: [
          {
            p: 'The **Model builder** is the fastest way to a correct model when you do not draw BPMN. You describe the process in plain words; X-Core draws one swimlane per role, the activities in order in their swimlanes, a gateway for each decision, the start and end events — and fills the roles, activities, details and L5 tasks of the process. Find it on **Activities (L4) & Tasks (L5)** (the purple card) and on **Model → Model builder**.',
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
                text: 'Open an activity and add its L5 tasks: description, performer (one of the roles) and system screen. Tick *Control* or *May wait* to give the evidence or the escalation.',
              },
              {
                title: 'Details (optional)',
                text: 'Description, system, input, output, SLA and control point of each activity.',
              },
              {
                title: 'Review & generate',
                text: 'Check the counts, the notes and the preview, then **Generate the model**. Nothing is saved before this click.',
              },
            ],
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
        summary: 'Every element X-Core draws and generates, and what each means.',
        icon: 'shapes',
        roles: ALL,
        blocks: [
          {
            p: 'X-Core models follow **BPMN 2.0** (OMG). Every element below can be drawn on the **Model** tab and generated by the **Model builder** (on screen or from the Excel template). Open **Model → BPMN 2.0 notation** to see them all drawn, with their meaning.',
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
                ['Data object', 'A document / record used or produced', 'Input / Output + *Show as data objects*'],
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
                text: 'Use the role’s pencil or bin. A new name renames the swimlane; its activities and tasks follow. A role is removed once no activity uses it.',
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
                text: 'Use **Import BPMN** to load a .bpmn or .xml file from ARIS, Signavio, Camunda, Bizagi or bpmn.io. A To-Be import fills the lists at once: tasks → activities, lanes → roles (mapped to the sub job family of the same name; suppliers and clients marked external), documentation or text annotations → descriptions, data objects in / out → input / output, a named gateway after an activity → decision and exits. Files exported from X-Core *with activity & task details* also bring every detail and the L5 tasks. A message tells you what was filled.',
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
              '**Export → BPMN with activity & task details** downloads the model with every detail embedded (BPMN documentation and X-Core extension elements). Other BPMN tools open it normally.',
              'Importing such a file fills empty activity details and adds the tasks of activities that have none; details already entered in X-Core are kept.',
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
                  'Documentation and X-Core details inside the model (e.g. an imported or edited file)',
                  'Diagram',
                  'The activity’s description, system, SLA, controls … and its L5 tasks',
                ],
                [
                  'Description, system, SLA, input / output, decision, control, hand-off',
                  'Activities tab · Details panel',
                  'Written into the model: documentation, X-Core metadata, the gateway question and the data object names',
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
                text: 'Type it in the row at the bottom, pick the **performer** from the roles of the process (the activity’s role is pre-selected) and the system screen, then **Add task**. **More fields…** opens the full form.',
              },
              {
                title: 'Change the performer',
                text: 'Pick another role in the task’s performer dropdown — saved at once.',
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
                ['Performer (role)', 'One role, chosen from the swimlanes of the process.'],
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
            p: 'Every process can produce its **Standard Operating Procedure (SOP)** as a Word document, ready to review, sign and publish in the document management system. It is written from what X-Core holds: the profile, the roles, the working model, every activity and task, the controls and the measures — so it is always as current as the process.',
          },
          {
            steps: [
              { title: 'Open the process', text: 'In the Process Repository, open the L3 process.' },
              {
                title: 'Click Generate SOP',
                text: 'The button is in the header of the process. Choose the **diagram**: *Colour* (default), *Classic* or *No diagram*, and whether to include the **step tables** of the L5 tasks.',
              },
              {
                title: 'Download',
                text: 'Click **Generate SOP (Word)**: the file *SOP-<Process ID>_<name>.docx* downloads.',
              },
            ],
          },
          {
            table: {
              caption: 'What the SOP contains',
              head: ['Section', 'Comes from'],
              rows: [
                [
                  'Document control',
                  'SOP number, process, function › sub-function, owner, SME, model version and status',
                ],
                [
                  '1. Purpose · 2. Scope',
                  'Description; scope & exclusions, trigger, outcome, entities, projects, location',
                ],
                ['3. Definitions', 'Abbreviations found in the process (AP, DOA, GRN, IPC, VAT …)'],
                ['4. References', 'Policies & regulations, previous / next processes, documents'],
                [
                  '5. Roles and responsibilities',
                  'Process owner, SME and each swimlane with the activities it performs',
                ],
                [
                  '6. Process overview',
                  'Trigger, outcome, frequency, systems, automation; the BPMN diagram on a landscape page; the flow of activities',
                ],
                [
                  '7. Procedure',
                  'Each activity: performer, type, system, input, output, SLA, control, decision — and its L5 tasks as numbered steps (performer, system / screen, checks, evidence, escalation)',
                ],
                ['8. Controls and risks', 'Control points, control tasks with their evidence, the risk register'],
                ['9. Performance measures', 'KPIs and SLAs with targets and data sources'],
                [
                  '10. Records · 11. Revision history · Approval',
                  'Evidence retained, model versions, signature block for preparer, SME and owner',
                ],
              ],
            },
          },
          {
            tip: 'The SOP follows the working model: while a draft is open it says *Draft — not yet approved* in the document control and footer. Generate it again after approval for the issued version.',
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
                  'Every required profile field · name of 3–7 words · Process Owner and SME named and different · all ten prioritization criteria scored · KPIs with a target (SLA and previous / next process are recommended)',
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
            tip: 'The Prioritization Score column keeps an Excel formula, so the percentage updates while you change the scores.',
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
              ],
            },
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
                title: 'Follow it',
                text: 'Track it under **Approvals → My submissions**. You can withdraw it while it is pending.',
              },
            ],
          },
          {
            table: {
              caption: 'Change classes (an administrator can change the approval chain of each)',
              head: ['Class', 'Example', 'Approved by (default chain)'],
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
                text: 'Open a request to see its steps, the comment, the activity changes against the live model and the quality checks.',
              },
              {
                title: 'Decide',
                text: 'Click **Approve** or **Reject**. A rejection needs a reason and returns the version to Draft.',
              },
              {
                title: 'Next step',
                text: 'After your approval the request moves to the next approver in the chain; the last approval makes the version live.',
              },
            ],
          },
          {
            list: [
              'You decide a step only when your Approver role sits on that level of the process — its sub-function or function — or on the whole library.',
              'A level without an approver is skipped.',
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
              caption: 'Ready-made access profiles (Users & access → New user / Edit → Access)',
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
                text: 'Go to **Administration → Users & access → New user**. Enter username (e.g. modeler.finance), display name, e-mail, job title, business unit and an initial password of at least 12 characters.',
              },
              {
                title: 'Give access',
                text: 'Click a **profile** — or **Add one line** (role × scope) — or **Add on several functions**: choose the role (Viewer, Modeler, Approver or Modeler + Approver), tick the functions (or, with *Show sub-functions too*, sub-functions) and add them in one go. *Result* summarises the access.',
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
            tip: 'Every function and sub-function has an **Access** tab showing who can model, approve and view it; processes inherit it. Accounts for other systems are created on **API access**, not here.',
          },
        ],
      },
      {
        id: 'analytics',
        title: 'Adoption and usage',
        summary: 'See who uses X-Core, what they open and change, and how far the content has come.',
        icon: 'bar-chart',
        roles: ['admin'],
        blocks: [
          {
            p: 'Go to **Administration → Adoption & usage** and choose the period: **7, 30, 90 or 180 days**. X-Core counts, per person and day, the pages opened, sign-ins and API calls, and reads the changes from the audit trail.',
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
        summary: 'Let other systems call X-Core with a secure token.',
        icon: 'plug',
        roles: ['admin'],
        blocks: [
          {
            steps: [
              {
                title: 'Create an API account',
                text: 'Go to **Administration → API access → New API account**. Enter a username (e.g. api.powerbi), the name of the calling system, the purpose and a password (12+ characters). Choose the role and scope — **Viewer on the whole library** is enough for reporting — and how long the token is valid (30 days to 1 year, or no expiry).',
              },
              {
                title: 'Copy the token',
                text: 'X-Core generates a secure token `xct_…` and shows it **once**, with a ready-to-use example. Only a SHA-256 digest is stored.',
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
        id: 'settings',
        title: 'System settings',
        summary: 'Organisation, approvals, modelling rules and code formats.',
        icon: 'settings',
        roles: ['admin'],
        blocks: [
          {
            table: {
              head: ['Tab', 'What you set'],
              rows: [
                ['Organization', 'Company and platform names, tagline, support e-mail.'],
                [
                  'Approvals',
                  'The approval chain, skipping levels without approvers, global approvers, one person per step, note on approval, overdue days, and the chain of each change class.',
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
                text: 'Go to **Administration → Backup & restore**, add a note and click **Create backup**. It contains processes, models, activities, tasks, roles, risks, documents, users and access, approvals, reference data, settings and the audit trail.',
              },
              { title: 'Download it', text: 'Click **Download** to keep the .zip file in a secured company location.' },
              {
                title: 'Restore',
                text: 'Click **Restore** on a backup, compare the numbers, type **RESTORE** and confirm. A safety copy of the current data is taken first; everyone is signed out afterwards.',
              },
              {
                title: 'Move between environments',
                text: 'Use **Upload a backup file** to bring a backup from another X-Core environment of the same version, then restore it.',
              },
            ],
          },
          {
            warn: 'A restore replaces all current data. Backups can only be restored into the same application version that made them.',
          },
          {
            tip: 'Create a backup before each department’s go-live, before bulk Excel imports and before changing settings. Server operators can also run `python manage.py xcore_backup file.zip` and `xcore_restore file.zip --yes`.',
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
            p: '**Administration → Audit trail** lists every create, update, delete, submission, decision, access change and import. Search by text, filter by action and page through. Entries cannot be edited.',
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
            p: '**BPMN 2.0** (Business Process Model and Notation, OMG specification 2.0.2) is the standard notation of every model in X-Core. A diagram uses four families of shapes: **flow objects** (events, activities, gateways) that make the process, **connecting objects** (sequence, message and association lines), **data and artifacts** (data objects, data stores, annotations) and **swimlanes** (pools and lanes) that say who does the work.',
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
            go: [{ label: 'The notation in X-Core', to: '/guide#bpmn-notation' }],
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
                text: 'A group of steps shown as one box; its detail sits inside.',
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
            tip: 'Name every activity **verb + object** — *Approve the invoice*, not *Invoice approval* or *Invoice*. X-Core checks this on the Quality tab.',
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
                text: 'A role inside the pool — a job function, never a named person. In X-Core each lane is linked to its sub job family.',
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
        summary: 'Eight mistakes to avoid, and how X-Core helps.',
        icon: 'shield-check',
        roles: ALL,
        blocks: [
          {
            table: {
              head: ['#', 'Mistake', 'Do this instead', 'In X-Core'],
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
        summary: 'Read and update X-Core from Power BI, Oracle, SharePoint or your own scripts.',
        icon: 'plug',
        roles: ALL,
        blocks: [
          {
            p: 'X-Core has a **REST API** (JSON over HTTPS) with everything the screens use: the Business Process Index, the process profiles, the BPMN models and their versions, the L4 activities and L5 tasks, approvals, reference data and settings. Other systems call it with an **API access account** and a **secure token**; the account’s access grants decide what the token can read and change, exactly like a person’s.',
          },
          {
            table: {
              head: ['Item', 'Value'],
              rows: [
                ['Base address', '`https://<your X-Core address>/api/v1/`'],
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
                text: 'An administrator creates it on **Administration → API access** (see *API access*) with the access the system needs — **Viewer** on the whole library is enough for reporting.',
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
                  'Administration → API access',
                  'Administrators create accounts, generate tokens (30, 90, 180, 365 days or no expiry), revoke tokens, disable or delete accounts.',
                ],
              ],
            },
          },
          {
            list: [
              'A token looks like `xct_<prefix>_<secret>` with a 256-bit secret. It is shown **once**; X-Core keeps only its SHA-256 digest.',
              'Send it as `Authorization: Bearer <token>` (or `Token <token>`). HTTPS only.',
              'A token reads and changes only what its account’s grants allow; API accounts can never sign in to the browser or become administrators.',
              'Rotate: generate a new token, switch the calling system, then revoke the old one. Disabling an account revokes all its tokens.',
              'Every call is counted under **Adoption & usage → API calls**; every change is in the **Audit trail** under the API account’s name.',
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
                ['Entity', 'HLD Holding, ISB Infrastructure BU, EQP Equipment BU, PRD Production BU.'],
                ['Scope', 'The whole library, or one function or sub-function, on which a role is given.'],
                ['Change class', 'Editorial, minor, major or structural — decides the approval chain.'],
              ],
            },
          },
        ],
      },
    ],
  },
];

/** Page → guide section, for the “? Guide” buttons. */
export const HELP_FOR: Record<string, string> = {
  overview: 'overview',
  index: 'index',
  library: 'repository',
  approvals: 'approvals',
  users: 'users',
  reference: 'reference',
  settings: 'settings',
  audit: 'audit',
  backup: 'backup',
};
