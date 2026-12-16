# Changelog

## v3.9.1 — 2026-12-16 (Render Blueprint ready to publish)

### Changed
- `render.yaml`: the web service is **`ayn-xcore-bpmn-platform`** (https://ayn-xcore-bpmn-platform.onrender.com)
  and the database **`ayn-xcore-bpmn-db`** (Postgres 16, Frankfurt, private network only); plans `starter` /
  `basic-256mb`; `buildFilter` so documentation and test changes do not redeploy; JSON-schema hint for editors;
  comments for every setting, custom domains and production values.
- README: Render section updated (names, address, steps, production settings).

### Verified
- `render-build.sh` and `render-start.sh` run on a clean copy with Python 3.12 and `config.settings.prod`
  against an empty Postgres: migrations, administrator, demo data, Business Process Index, health check, host
  validation, sign-in with secure cookies, overview, SOP (Word) and API docs.

## v3.9.0 — 2026-12-16 (Diagram export in colour or classic; SOP generator)

### Added
- **Export in colour or classic.** The Export menu of the model has an *Images* switch — **Colour** (by element
  type, as on screen; the default) or **Classic** (black and white) — for SVG and PNG; whatever the view on
  screen. Classic files end in `_classic`. The colours travel inside the SVG as a stylesheet, so any viewer shows
  them.
- **Generate SOP** (button in the header of every L3 process, for everyone who can see it): a Standard Operating
  Procedure as a Word document (`SOP-<code>_<name>.docx`) — document control; purpose; scope; definitions
  (abbreviations found in the process); references (policies, previous / next processes, documents); roles and
  responsibilities (owner, SME, each swimlane with its activities); process overview with the BPMN diagram on a
  landscape page (colour, classic or none) and the flow of activities; the procedure (each activity with
  performer, type, system, input, output, SLA, control, decision, and its L5 tasks as numbered steps with
  performer, system / screen, checks, evidence and escalation); controls and risks; KPIs and SLAs; records;
  revision history; approval signatures. Header with the Al-Ayuni logo, footer with SOP number, status and page.
- API: `POST /api/v1/processes/nodes/{code}/sop/` `{diagram_png?, include_tasks?}` → .docx; a read action (viewers
  may call it); the diagram image is checked to be a valid PNG.
- Dependency: `python-docx` 1.1.2.
- User guide: *Generating the SOP of a process*; export colours; *What is new* v3.9.

## v3.8.0 — 2026-12-15 (Copy a process)

### Added
- **Copy process** (button in the header of every L3 process, for modelers): a full copy as a new process to adapt.
  - Always copied: the process profile (all Process Details and scores), the roles / swimlanes with their sub job
    family, the working To-Be model, every L4 activity with all its details and every L5 task.
  - Optional (ticked by default): the As-Is model, KPIs & SLAs, risks & controls, documents, previous / next
    processes.
  - Choose the target sub-function (any you can model in); the next free Process ID is proposed; the name is
    required.
  - The copy's models are v1.0 drafts for its own approval; ids in the BPMN carry the new Process ID and the pool
    the new name; activity task ids, risk ids and the links of risks / documents to activities are rewritten.
    The copied model carries every detail and task (two-way sync from v3.7). Nothing of the source changes.
- API: `POST /api/v1/processes/nodes/{code}/copy/` with `{code, name, parent, parts: {as_is, measures, risks,
  documents, links}}`; described in the API reference.
- User guide: *Copying a process*; *What is new* v3.8.

## v3.7.0 — 2026-12-15 (Two-way sync between the BPMN model and the activities / tasks)

### Changed
- **Activities and tasks → model.** The working To-Be draft model always carries every activity's details and
  L5 tasks (BPMN `documentation` + `xcore:activity` / `xcore:task` extension elements). It is rewritten after every
  change: activity details (Activities tab, Details panel on the Model tab, API, Excel import), L5 tasks (add,
  edit, reorder, delete), a role renamed in the roles list (the swimlane is renamed in the model), the model
  builder (wizard / Excel) and a new draft. The diagram also draws the details it can: the **gateway question**
  after an activity follows its decision point, and a **data object** used only by that activity follows its
  input / output.
- **Model → activities and tasks.** Saving the model writes to the activities every detail the diagram changed —
  names, roles, types and order as before, plus documentation, X-Core details, the gateway question, data objects
  and the L5 tasks. A new activity takes every detail the model has for it.
- **Safe concurrent editing.** The editor sends the model it started from (`base_xml` on
  `PUT /versions/{id}/model/`); only what differs from it is taken from the diagram, so details and tasks edited
  meanwhile on the Activities tab are never undone. The open diagram reloads with the server's copy whenever it
  has no unsaved changes, and never throws unsaved changes away.
- Approved and in-review versions are never changed; their details are carried into the next draft.
- User guide: new section *The model and the activities stay in sync*; *What is new* v3.7.

### Tests
- `tests/test_model_sync.py`: the model carries every detail and task; activity, gateway and task edits reach the
  model; model edits reach activities and tasks; a stale editor does not undo edits; the builder and a role
  rename reach the model.

## v3.6.1 — 2026-12-15 (Agreed KPIs for the Accounts payable processes)

### Changed
- The Accounts payable pack carries only the agreed KPIs (one per process, target monthly); the earlier proposed
  KPIs are removed. SLAs are unchanged.

  | Process | KPI | Target |
  |---|---|---|
  | ACM-FIN-13-059 Create advance payment invoices for suppliers | Working days from create to accounting | ≤ 3 working days |
  | ACM-FIN-13-066 Create the AP invoices for suppliers | Working days from create to accounting | ≤ 5 working days |
  | ACM-FIN-13-069 Netting between vendor and customer balances | Days from agreement letter to settlement | ≤ 5 days |
  | ACM-FIN-13-086 Retention release approval and accounting | Working days from notification to accounting | ≤ 7 working days |
  | ACM-FIN-13-094 Subcontractor accrual entries | IPAs accrued in the period they are received (%) | ≥ 98 % |
  | ACM-FIN-13-095 Create the advance payment invoice for subcontractors | Working days from notification to accounting | ≤ 5 working days |
  | ACM-FIN-13-097 Create the invoice for subcontractors | Working days from notification to accounting | ≤ 5 working days |

  ACM-FIN-13-098 (credit memos) has no KPI, so its profile shows *KPIs* as a required field to fill.
- `load_process_index --refresh-packs` also replaces the KPIs / SLAs of pack processes never submitted.
- KPI table: the unit is not repeated when the target already ends with it (">= 98%", not ">= 98% %").

## v3.6.0 — 2026-12-15 (Compact process details, no waves, no domain filter, new overview)

### Changed
- **Process Details**: the *L4 activities & L5 tasks* card and the two *As-Is / To-Be* blocks are now **one compact
  bar** (counts, As-Is and To-Be state chips with the open draft or review, buttons to Activities & Tasks and Model);
  the *Start detailing* card is a one-line bar too.
- **Overview** rebuilt around the current way of working: rings for profiles complete, detailing started and
  approved To-Be; the **process journey** (in the index → profile complete → detailing (L4 / L5) → in review →
  approved To-Be); **coverage by function** as a table with bars (processes, profile complete, detailing, approved
  As-Is, approved To-Be); profile completeness, activity and process automation, approvals; **recent changes**.
  API `/overview/`: new `journey`, `functions[].detailed`; `waves` and `domains` removed.
- **Process Index**: the *Domain* filter and the domain part of the column are removed (the column shows the
  entities).

### Removed
- **Prioritization waves** everywhere: the score (0–100 %) stays and ranks the processes; no Wave 1 / 2 / 3 in the
  API (`priority.wave` removed), the profile, the Index (filter, *Wave 1* tile, column, CSV), the Overview chart,
  the Excel register and the user guide.

## v3.5.0 — 2026-12-14 (BPMN 2.0 reference, resizable tree, details in full screen)

### Added
- User guide chapter **BPMN 2.0 reference** (OMG BPMN 2.0.2), written for Al-Ayuni and drawn with the modeler's
  own BPMN symbols: the four families of shapes and how to read an event; the **event matrix** (11 triggers ×
  start / event sub-process / catching / boundary interrupting and non-interrupting / throwing / end, with the
  combinations the specification does not allow); boundary events; activities, the seven task types and the five
  markers; the five gateways with the split / join rules; sequence, default, conditional, message and data flows;
  data objects, inputs / outputs, data stores, annotations and groups; pools and lanes; the **eight common
  modelling mistakes** with how X-Core helps; and a complete **example** (supplier invoice approval against the
  DOA, with message flow, lanes, default flow, join, non-interrupting timer, escalation, data object and data
  store) shown in the viewer with zoom.
- **Resizable repository tree**: drag the border between the tree and the page (260–720 px), keyboard ← / →
  (Shift for bigger steps), double-click to reset; the width is remembered in the browser.

### Changed
- **Model full screen** now covers the diagram **and its Details panel**: click any element in full screen to see
  and edit its details on the same screen (the panel opens automatically; dialogs and drop-downs open inside full
  screen).
- User guide: *What is new* (v3.5), the tree, the model details panel and the notation section link to the new
  reference.

## v3.4.0 — 2026-12-14 (Accounts payable models to standard, API finalised)

### Changed — BPMN models
- **Model generator layout**: tasks 140 × 80 (names on two lines, clear of the type icon); lanes 160 px with the
  main row at a fixed height; an exception end event reached from a decision is drawn **straight under its
  gateway** on a lower track (no long return lines, no crossings); the second path label sits on the free side;
  gateway and event labels are sized to how BPMN tools wrap them (90 px); an event with a message flow below has
  its label above; the pool grows so its name fits on one line.
- **Message end events to partners**: an end event of type *Message end event* with a *Message partner* sends a
  message flow to that pool; new **End message goes to** (wizard, Excel template, API `end_partner`) for the main
  end event; read back from the model (round trip).
- **The 8 Accounts payable processes** (ACM-FIN-13-059 … 098) fine-tuned to the modelling standard, every quality
  check passing:
  - approval steps added where an invoice is *submitted for approval* (059, 066, 086, 095, 097) — Supervisor,
    DOA control, *Invoice approved?* with *Rejected* back to the invoice step;
  - exception ends are **message end events** to the supplier / subcontractor (invoice returned, release rejected,
    valid guarantee requested, IPC returned);
  - the netting process informs the party with a message end event, after a new *Reconcile the netted balances*;
  - the accrual process verifies the scheduled accrual in the GL; the scheduled process is a service task in the
    accountant's lane (no "System" lane — roles are people);
  - first steps after a message start are user tasks (*Register …*), no duplicate receive tasks;
  - short decision questions; process names as verb + object (069, 086, 094).
- `load_process_index --refresh-packs` rebuilds pack processes that were never submitted, to take a newer pack.

### Added — API
- `GET /api/v1/auth/token/info/` (account, token, grants) and `POST /api/v1/auth/token/revoke/` (revoke the token
  in use).
- Every endpoint has a plain summary, a group and **who can call it** (OpenAPI `x-who`); nine groups; the schema
  description covers authentication, access, paging and errors. Swagger UI keeps the token (*Authorize*) and can
  filter.
- `parent__code` filter on `/processes/nodes/`.
- User guide chapter **API for other systems**: overview and quick start (curl, PowerShell, Python, Power BI),
  tokens and security, lists / filters / changes, and the **live API reference** of all endpoints read from the
  installation's schema (search, parameters, JSON body, answers, curl line).

## v3.3.1 — 2026-12-14 (Cleaner process header)

### Removed
- The prioritization badge (e.g. *Wave 2 · 68.2%*) in the title section of a process. The score and wave are still
  entered and shown in the *Prioritization* section of the process profile and in the Process Index.

## v3.3.0 — 2026-12-14 (Cleaner controls, multi-select drop-downs, plain wording)

### Changed
- **Controls theme**: one simple, professional look for every screen — outlined fields (8 px radius, 38 px high,
  clear focus ring), calm sentence-case labels, quieter ghost buttons, segmented controls and tabs with hover states;
  works in all four themes.
- **Multi-select drop-downs** (new `MultiSelect` component): *Previous process*, *Next process*, *Executing systems*,
  *Applicable domains* and *Applicable entities* in the process form are compact drop-downs with check boxes, search
  (long lists), grouping by sub-function, *Select all* / *Clear*; the closed field shows the first picks and "+n".
  The bulk grant of *Users & access* uses the same control for functions and sub-functions.
- **Plain wording**: the template name is no longer shown anywhere — the app says *process profile*, *required* and
  *recommended*. The Excel register is now **Process register (Excel)**; its main sheet is **Processes** (row 3
  *Required / Recommended*). Files with the old sheet name still import.
- User guide, README and architecture notes updated; *What is new* has a v3.3 row.

### Removed
- The *Responsibility (RACI) & segregation of duties* panel on the process page and its `/nodes/{code}/raci/` API.
  The segregation-of-duties quality check stays.

## v3.2.0 — 2026-12-14 (Users & access profiles, Adoption & usage, API access)

### Added
- **Users & access**: ready-made access profiles — *Global viewer*, *Global modeler*, *Global approver* (every
  function), *Process excellence lead* (model + approve every function), *Function lead* (model + approve the
  functions you tick); **Add on several functions** (Viewer, Modeler, Approver or Modeler + Approver on many
  functions / sub-functions at once); *Clear all*; user list filter **Access to** (whole library or a function with
  its sub-functions).
- **Adoption & usage** page (Administration): adoption rate, active users, sign-ins, page views, changes, API calls;
  daily trend; most used pages; active users by role; what people changed; content adoption funnel; activity by
  function; most active and inactive users; 7 / 30 / 90 / 180 days; CSV. The app reports each page opened
  (`POST /api/v1/usage/track/`); `GET /api/v1/usage/analytics/?days=` for administrators.
- **API access** page (Administration): API accounts with username, password and access; generated secure tokens
  `xct_<prefix>_<secret>` (256-bit, shown once, SHA-256 digest stored) with expiry (30 days – 1 year or none),
  last use, rotation, revocation; disabling an account revokes its tokens. `Authorization: Bearer <token>`;
  `POST /api/v1/auth/token/` exchanges username and password for a 90-day token; OpenAPI bearer scheme.
- User guide: *What is new*, *Users and access* (profiles), *Adoption and usage*, *API access*.

### Changed
- Access by scope: functions plus the sub-functions that have grants (*Show every sub-function* for all); the
  wording follows the hierarchy L1 function → L2 sub-function (no domain).
- API accounts never sign in to the browser and are not listed among users; sign-ins and API calls are counted.

## v3.1.1 — 2026-12-14 (compact missing fields, optional first task)

### Changed
- Empty Mandatory fields fold into one line — *N Mandatory fields still empty · Show / Hide* — on the Process
  Details, in the edit form and in the Start detailing dialog (the choice is remembered).
- Start detailing: the first L5 task is optional; the activity can be created without tasks and tasks added later.

## v3.1.0 — 2026-12-14 (Process Details, on-demand L4 / L5 detailing)

### Added
- **Start detailing (L4 & L5)** — in the Process Details card, in the process header and as a list icon next to
  the process in the tree (processes not detailed yet show *to detail*). A short dialog asks for the first role
  (proposed from the sub-job family), the first activity and the first task, previews trigger → activity →
  outcome and shows the Final L3 gate; X-Core then creates the To-Be v1.0 draft with an initial BPMN model (start
  event, the activity in its swimlane, end event) and the first L5 task, and opens the new
  **Activities (L4) & Tasks (L5)** and **Model** tabs. API: `POST /processes/nodes/{code}/start-detailing/`.
- Process Details card: where the detailing stands (activities, tasks, versions) with links to both tabs.
- **Responsibility (RACI) & segregation of duties** panel at the bottom of the Activities (L4) & Tasks (L5) tab.
- User guide section *Starting the detailing (L4 & L5)*.

### Changed
- Process tabs: **Process Details** (was Profile), **Activities (L4) & Tasks (L5)** and **Model** (once the
  detailing has started), **Quality**, **Versions**.
- Roles / swimlanes live inside the Activities (L4) & Tasks (L5) tab — the separate *Roles & swimlanes* tab is gone.
- New processes (screen, API or Excel import) no longer get a starter model automatically; the setting
  *Start new processes with a To-Be 1.0 draft* is removed.
- Tree API: `detailed` per L3 process; node `counts.detailed`.

### Removed
- Process tabs *Controls* (risks & documents), *Access* and *Journey*; the *Process journey* section of the
  Overview. The quality checks *Every high risk has a control* and *Controls are linked to risks* are removed
  with them (risk and document data already stored is kept and backed up).


## v3.0.0 — 2026-12-14 (Final L3 template, Business Process Index, Accounts payable processes)

### Added
- **Final L3 template** as the L3 process profile — the 40 columns of the *Final L3* sheet with their
  Mandatory / Recommended flags, definitions, formats and examples, in eight blocks: Identity, Boundaries,
  Ownership, Performance, Applicability, Systems, Prioritization, Governance. New attributes: Scope & Exclusion,
  Outcome (end) - Output, Applicable Entities (HLD, ISB, EQP, PRD), Applicable Domain(s), Applicable in Projects,
  Offshore / Onshore, Policies and Regulations, Automation Level, Frequency, Volume.
- **Prioritization** from the *Scoring Criteria* sheet: ten criteria scored 1–5 with their weights and level
  names, the weighted **Prioritization Score** (Σ score × weight ÷ 5 × total weight) and **Wave 1 / 2 / 3**
  (≥ 75 %, 40–75 %, < 40 %); score editor with guidance and the frequency suggestion; score board on the
  profile; wave badge in the header; Index filter by wave and *highest priority first*; Overview chart.
- **Governance columns** State, Version, Status and Last Status Date, calculated from the model versions.
- **Business Process Index** from the *Reference* sheet: 20 numbered L1 functions and 99 L2 sub-functions with
  the job family / sub-job family that executes each, 6 applicable domains and 4 entities;
  `python manage.py load_process_index` (runs on every start, adds only what is missing; `--update` refreshes
  names). New processes get the next free Process ID and the job family of their sub-function.
- **Accounts payable process pack** (Finance › Accounting Management): ACM-FIN-13-059, -066, -069, -086, -094,
  -095, -097 and the credit-memo process (code TBD, loaded as ACM-FIN-13-098) — Final L3 data, KPIs and SLA,
  risks with controls, roles *Accountant, AP and AR* / *Supervisor, AP and AR* (sub-job family Accounting) and a
  *System (scheduled process)* lane, 38 L4 activities with their L5 tasks, and BPMN 2.0 To-Be models with
  swimlanes, message start from the supplier / subcontractor, decision gateways and rejection end events.
- **Final L3 register (Excel)** in the layout of the template (rows 1–5: names, definitions, Mandatory /
  Recommended, format, example; data from row 6, columns B–AO) with a live score formula, Reference and
  Scoring Criteria sheets and dropdowns; importing a row with a new Process ID **creates** the process.
- `GET /processes/nodes/l3-template/` — attributes, blocks, criteria, waves and choices for forms and help.
- Gate banner: L4 detailing waits until every Mandatory field is filled and an owner is named.
- User guide: *The index: functions and sub-functions*, *Creating a new process (Final L3)*, *Prioritization
  score and waves*, *Final L3 register (Excel)*; glossary entries.

### Changed
- Hierarchy is **L1 function → L2 sub-function → L3 process** — the L0 domain level is removed everywhere
  (tree, breadcrumbs, access scopes, approval chains, settings, Index, Overview, Excel).
- Access scopes: the whole library, a function or a sub-function. Approval chains: sub-function, function,
  global (structural changes default to sub-function → function → global).
- Process ID rule: `SubFunction-Function-NN-NNN` (e.g. ACM-FIN-13-066); function and sub-function codes 2–6
  letters.
- KPIs need a target; the data source is recommended. SLA is recommended (setting *Require SLA* off by default).
- Quality: *Process Owner and SME named and different*, *all ten criteria scored*; previous / next process is
  advice. RACI shows the Process Owner (A) and the Process SME (C).
- Reference data: *Executing systems* (adds Oracle Fusion, Oracle Unifier, Tekwin, Candy) and *Applicable
  domains*; the HCM job architecture follows the Reference sheet.
- Demo: procurement processes renumbered PRO-SCM-15-028 / -030; demo users `modeler.accounting` (ACM) and
  `approver.finance` (FIN).

### Removed
- Process attributes that are not in the Final L3 template: business objective, inputs, outputs (→ outcome),
  customers, suppliers, department, steward, system owner, owner job, process type, category, criticality,
  automation feasibility, modelling standard, average cycle time, residual bottlenecks, review cycle,
  business units (→ entities), applicable domains text (→ domains).
- Reference lists criticality, process categories, departments, automation feasibility, business objectives.

### Upgrade
- `migrate` (processes 0006–0008, core 0006, governance 0004) converts the data: L1 functions become roots,
  the former domain becomes the Applicable Domain, business units → entity codes, outputs → outcome,
  regulatory requirements → policies, annual volume → volume; NN-NNN Process IDs are renumbered
  SubFunction-Function-NN-NNN (audit trail and approvals follow); grants on a domain are removed; pending
  domain steps move to the global level; saved settings drop the domain level and the old process-code rule.
- Then `load_process_index` (run by the start scripts) adds the index and the Accounts payable pack.


## v2.7.0 — 2026-12-11 (full BPMN 2.0 notation in the model builder)

### Added
- **Model builder — full BPMN 2.0 notation** (wizard, Excel template and `generate-model` API):
  - activity types: user, system (service), manual, script, business-rule, send and receive tasks, call activity,
    collapsed sub-process; **markers**: loop, multi-instance parallel / sequential;
  - **events**: start event type (none, message, timer, signal, conditional), intermediate events as steps (timer
    wait, message / signal received or sent, conditional, escalation, compensation, milestone), **boundary events**
    on activities (timer, error, escalation, message, signal, conditional, compensation; interrupting or not; where
    they lead), end events (message, error, escalation, signal, terminate, compensation) as the process end or as a
    step that ends a path;
  - **gateways**: exclusive, inclusive, parallel, event-based and complex splits with labelled paths, and joins
    (*Join before this step*); *Then go to* for paths that skip rows or stop;
  - **data objects** for inputs / outputs with data associations; **text annotations**; **external partner pools**
    with **message flows** (send / receive steps, message start).
- Generated layout routes paths around the steps they skip, places boundary events on the activity border,
  annotations above the pool and partner pools below it.
- **Round trip**: `model-spec` reads the saved model back into steps (events, gateways and joins, boundary events,
  markers, partners, notes, start / end types), so the wizard and the Excel template open with the model as drawn.
- Excel template: Process sheet (start / end event type, data objects, partners, start message from) and new
  Activities columns (Gateway type, Paths, Then go to, Join before, Marker, Boundary event / label / goes to /
  interrupting, Message partner, Note) with dropdowns.
- **BPMN 2.0 notation** reference (*Model → BPMN 2.0 notation*, also in the wizard): every element drawn, plus what
  each means; user guide section *BPMN 2.0 notation*; model builder section updated.
- Activities & tasks: the type dropdown offers script, business-rule, send and receive tasks and call activities.

### Changed
- Activity numbering waits at a join until every branch leading to it is numbered (parallel branches 03, 04 → 05).
- A collapsed (empty) sub-process counts as an L4 activity.

## v2.6.2 — 2026-12-11 (UI stability)

### Fixed
- **Dialogs over the model**: every dialog is now drawn at page level (React portal; inside the full-screen element
  when one is open). Before, a dialog opened from the model's Details panel or the builder was trapped in its panel —
  only part of the page was dimmed and the BPMN palette / context pad showed on top of it. Dialogs sit above
  everything (z-index 1000) and the page behind no longer scrolls.
- **Fit to screen** button moved to the bottom-left of the canvas; the bpmn.io mark (licence) keeps the bottom-right.
- bpmn-js palette, context pad, popup menus and overlays stay inside the canvas layer.
- Process tabs wrap onto a second line on laptop screens instead of hiding the last tabs off-screen.
- On narrow pages the floating Details panel of the model appears only once an element is selected, so the diagram
  stays visible.
- Stat tiles fit on one row on laptop screens; the *Details* heading of the activity form is a plain heading.

## v2.6.1 — 2026-12-11

### Changed
- Header: the **Al-Ayuni logo** comes first, followed by the **Process Hub** title (links to the overview).
- Left menu: the **X-Core** logo and name sit at the top of the menu (logo only when the menu is collapsed);
  colours follow the theme.

## v2.6.0 — 2026-12-11 (model builder: generate the BPMN model from lists or Excel)

### Added
- **Model builder** on *Activities & tasks* (purple card) and *Model → Model builder*:
  - **Build step by step** wizard: start & finish → roles (sub job family / external) → activities in order with role,
    type and decisions (question + where each answer goes) → L5 tasks (performer, system screen, control / may wait)
    → details → review with problems, notes and a preview of the model → **Generate the model**.
  - **Excel template** per process (`GET /processes/nodes/{code}/builder-template/`): How to fill · Process · Roles ·
    Activities · Tasks, pre-filled with the process, dropdowns for roles, types, sub job families and yes/no. Upload
    with **Check only** (problems by sheet / row / column + preview) or **Import & generate**
    (`POST /processes/nodes/{code}/builder-import/`).
  - Generation (`POST /processes/nodes/{code}/generate-model/`, `preview` flag; `GET …/model-spec/`): pool, one
    swimlane per role, start → activities → end with orthogonal flows, an exclusive gateway with labelled paths per
    decision (targets by number, `end`, or activity name); saved to the To-Be draft (started from the approved
    version when needed); roles mapped, activity details and L5 tasks written; existing activity ids kept.
- **BPMN import fills the lists** from what any BPMN tool draws: data objects in / out → input / output, text
  annotations → description, a named gateway right after an activity → decision question and exits; lanes named like
  a sub job family are mapped to it and suppliers / clients / consultants are marked external. The import dialog says
  what it fills and reports the counts afterwards.
- User guide: new section *Model builder — generate the BPMN model without BPMN skills*; import and building sections
  updated.

## v2.5.0 — 2026-12-11 (process builder: roles, activities, tasks ⇄ model)

### Added
- **Two ways to build a process that always stay in step.**
  - *From lists* (**Activities & tasks**): roles column (swimlanes) and an activity list in flow order. Add an
    activity at the end or insert it after another, rename it in place, pick its role and type from dropdowns, move it
    up or down, remove it; add L5 tasks inline with a performer dropdown. Each change is made in the BPMN model of the
    working draft at once — new swimlanes, boxes in the right lane, arrows re-connected (bpmn-js, `modelOps.ts`).
  - *On the diagram* (**Model**): draw and *Save model*; the activity list and the roles follow.
- Activity form: new *In the model* section — **name, type and role (swimlane)** can be changed there, also from the
  model's Details panel (applied to the open diagram).
- Task form and task rows: **Performer (role)** is a dropdown of the process's swimlanes.
- Roles & swimlanes tab: adding or renaming a role adds / renames the swimlane in the model; the sub job family is
  kept; activity and task counts per role; roles no longer in the model are listed separately.
- Working-version banner on the builder and roles tabs, with **Start a new draft** when only an approved model exists.
- User guide: new section *Building a process: roles, activities and tasks* (both ways, a “How do I …” table and a
  worked example); roles, model, activity and task sections updated.

### Changed
- Activities, tasks and roles follow the **working To-Be** — the open draft while there is one (previously only until
  the first approval). Discarding a draft goes back to the approved model.
- Activity numbers follow the **flow** (from the start event along the arrows), not the order in the file.
- `PUT /processes/versions/{id}/model/` accepts `lane_renames` so a renamed swimlane keeps its mapping, activities and
  task performers. Lanes have `in_model`; the lane API returns `task_count`.
- Tab order: Profile · Roles & swimlanes · Activities & tasks · Model · …; modelers open the Model tab on their draft.
- bpmn-js pads no longer show above dialogs.

## v2.4.1 — 2026-12-05

### Changed
- Side menu: **Help** (User guide) is now the last section, after Administration.
- Model details panel, refreshed look for activities and tasks:
  - coloured header icon by element type; automation and traceability chips; **Edit** in the header row;
  - compliance meter (rules met out of total, red when a rule must be fixed, amber for advice);
  - three tabs — **Overview**, **Tasks**, **Standard** — instead of one long scroll;
  - Overview: role / system / SLA tiles, description with *Steps*, *Role* and *Duration* shown as labelled rows,
    input → output, and coloured callouts for control point, decision and hand-off;
  - Tasks: numbered timeline cards with performer, system, control / may-wait tags, rules, evidence and escalation;
  - the model documentation is no longer repeated for activities.

## v2.4.0 — 2026-12-05 (model details, backup & restore)

### Added
- **Details panel beside the BPMN model.** Click any element to see its metadata:
  - activity — sequence, automation, role, system, description, input, output, SLA, control/decision points,
    hand-off, its tasks (performer, system, rules, evidence, escalation) and the modelling rules it meets or misses;
    modelers edit the activity and add tasks in place;
  - gateway — decision question and labelled paths; start/end events; lanes (role and activities); flows;
  - empty canvas — model summary and badge legend.
- **Badges on the canvas** for every activity: number of tasks, control point (C), decision point (?) and missing
  details (!).
- **BPMN export with metadata** (*Export → BPMN with activity & task details*): documentation plus
  `xcore:process`, `xcore:activity` and `xcore:task` extension elements (namespace
  `https://schemas.al-ayuni.com/xcore/bpmn/1.0`). Standard BPMN tools still open the file. Saving or importing such
  a file fills empty activity details and adds tasks to activities that have none; existing details are kept.
- **Backup & restore** (*Administration → Backup & restore*, administrators only):
  - one-click backup of all application data (processes, models, activities, tasks, users and access, approvals,
    reference data, settings, audit trail) as a checksummed .zip, kept in the database and downloadable;
  - upload a backup from another environment of the same version;
  - restore with a before/after comparison and typed RESTORE confirmation; a safety copy is taken automatically,
    sequences are reset and everyone is signed out; every action is in the audit trail;
  - API `/api/v1/system/backups/` and commands `xcore_backup` / `xcore_restore`.
- User guide sections *Activity and task details inside the model* and *Backup and restore*.

## v2.3.1 — 2026-12-05

### Changed
- Process page tabs: **Profile** is now the first tab and opens by default; **Journey** moved to the end, after
  Access. The user guide follows the new order.


## v2.3.0 — 2026-12-05 (user guide)

### Added
- **User guide** in the application (`/guide`, menu *Help → User guide* and the *Guide* button in the top bar):
  seven chapters and 27 sections — getting started, roles and access, finding information, adding and documenting
  processes (structure, new process with every profile field, journey, profile, KPIs and SLAs, roles and RACI, BPMN
  modelling, activities, tasks, controls, quality checks, Excel), versions and approvals (change classes, approving),
  administration (users and access, reference data, settings, audit trail), questions and answers, glossary.
- Filter the guide by role (Viewer, Modeler, Approver, Administrator) or by your own access, search it, jump with the
  contents panel, and print it or save it as PDF.
- **Contextual help** — a *Guide* button on every page header, next to the process tabs (opens the section for the
  current tab) and *How to fill this* in the process editor (opens in a new tab so the form is kept).


## v2.2.0 — 2026-12-05 (user experience)

### Added
- **Process journey** — each process opens on a guided workflow: define the process → name the roles → model the
  flow → describe each activity → detail the tasks → add controls → check and submit, with the state of every step,
  what is still needed and a button to the right place.
- **Roles (lanes) maintenance** — add, rename, map to a sub job family or mark as external, and remove roles; a rename
  carries over to activities and task performers (`/processes/lanes/` is now full CRUD).
- **Business objectives** reference list with Al-Ayuni's five objectives (Improve Construction Efficiency, Develop
  Project Management Capabilities, Focus Support Functions on the Core Business, Build an Agile and Scalable Operating
  Model, Sustainable Economic Results); selected from a list on every process and in the Excel template.
- **Paging** on every list (process index, approvals, users, access matrix, reference data, activities) and
  server-side paging with an action filter on the audit trail.
- Process Index filters cascade: all domains → the functions of the chosen domain → the sub-functions of the chosen
  function; the stage filter can be opened from the overview.

### Changed
- **Overview** rebuilt as a dashboard: process journey pipeline, coverage by domain chart, readiness, activity
  automation, approvals, criticality, profile completeness and department charts. "Recent changes" removed.
- **Process page** regrouped into Journey · Profile · Roles · Model · Activities & tasks · Controls · Quality ·
  Versions · Access, with sub-views (Roles / RACI, Risks / Documents, Versions / History). The profile shows its five
  sections as tabs instead of one long page.
- **Process editor** is a sectioned form (Identity, Boundaries, Organisation, Performance & control, Systems & rating,
  Additional data) with Back / Next and a jump to the section that needs attention.
- **Form controls theme** — soft filled inputs, selects with a custom chevron, themed checkboxes, file inputs and
  section panels, applied everywhere.
- **Repository tree** — compact rows, animated expand / collapse, hover and selection effects, activity counts.
- **Audit trail** moved to Administration (`/manage/audit`).
- Wording on screens describes the work, not the standard document.


## v2.1.0 — 2026-12-05 (Corporate Process Modelling Standard v2.0)

### Added
- **L3 profile** — the 27 attributes of the standard in five blocks (A Identity, B Boundaries, C Organisation,
  D Performance and control, E Systems and rating) plus the process steward: business objective, inputs, outputs,
  customers, suppliers, previous / next processes (links + notes), department, steward, SME, system owner,
  regulatory requirements, automation feasibility. Completeness per block on the process page.
- **KPIs & SLAs** per process (`ProcessMeasure`; a KPI needs a target and a data source) — `/processes/measures/`.
- **L4 activity attributes** — sequence, description, SLA, control point ("Control: …"), decision point ("…?") with
  exits, hand-off link to another L3; activity flow strip on the Activities tab.
- **L5 tasks** (`Task`) with the ten attributes — sequence NN.MM, description (imperative, ≤ 25 words), performer,
  system screen, transaction, form, validation rules, evidence, escalation, frequency — plus control-task and
  may-wait flags; add, edit, reorder — `/processes/tasks/`. Legacy activity steps are converted to tasks.
- **Standard checks** — L3 / L4 / L5 tests and top checks (required vs advice) on the Quality tab, the Process Index
  and at submission (blocking, configurable); **lifecycle stage** per process.
- **Change classes** on submission (editorial / minor / major / structural), each with its own approval chain.
- **Excel template** export / import (`/processes/workbook/`): L3 Register, L3 KPIs & SLAs, L4 Activities, L5 Tasks,
  Automation Score, L3 Checklist, Lists, Dictionary; drop-downs from reference data; all-or-nothing with dry run.
- Reference lists: departments, automation feasibility, frequencies. System settings → *Modelling standard*.

### Changed
- "Main data complete" is now the L3 profile (required = the bold attributes of the standard); business units and
  criticality are optional.
- Process Index shows L4 / L5 counts, lifecycle stage and standard status; new CSV columns.


## v2.0.0 — 2026-12-05 (light edition)

### Added
- **Business Process Index** (`/index`, `GET /api/v1/processes/nodes/index/`): every L3 process in scope with its
  hierarchy, owner, criticality, category, approved As-Is / To-Be versions, open drafts, counts and main-data
  completeness; filters and CSV export.
- **Access grants** (`AccessGrant`): Modeler / Approver / Viewer on all domains, a domain, a function or a
  sub-function; any number per user; inherited down the tree, so new nodes are covered automatically.
  `Users & access` page with a grant editor and an *access by scope* matrix; `/api/v1/auth/grants/`;
  per-node **Access** tab (`/processes/nodes/{code}/access/`).
- **Multi-level approval chain** (`ApprovalStep`): steps per level from System settings, skip levels without
  an approver, distinct approver per step, global approvers, *Waiting for me* queue, step timeline.
- **Reference data** (`ReferenceItem`): systems, criticality, document types, process categories, control
  types, external parties — validated on save; job architecture lists now admin-maintained.
- **System settings** (`SystemSetting`): organization identity, approval chain and rules, modelling rules,
  code formats per level, system information.
- Process **category** field; *As-Is / To-Be at a glance* on main data; version badges on the node header.

### Changed
- Users are *members* or *administrators*; all other rights come from grants. Migrations convert v1 roles and
  Data Modeler branches automatically.
- Submitting requires complete main data (owner, criticality, start trigger, job family, business units,
  description) — configurable.
- Overview rebuilt around coverage per domain and *my work*. Look and feel refined (tables, chips, focus
  rings, toggles, responsive grids). Admin pages live under `/manage/…`.

### Removed
- Enterprise KPI library, alignment matrix and cascade, service catalog and impact analysis (apps, API,
  pages and tables).


## v1.4.1 — 2026-11-18

### Fixed
- `docker compose build` failed with *failed to resolve source metadata for docker.io/docker/dockerfile:1.7 … EOF*:
  the `# syntax=docker/dockerfile:1.7` lines were removed, so BuildKit no longer downloads an extra
  syntax image.

### Added
- `BASE_REGISTRY` in `.env`: pull the official base images (python, node, nginx, postgres) from a mirror such as
  `public.ecr.aws/docker/library/` when Docker Hub is unreachable.
- `XCORE_ADMIN_USERNAME` / `XCORE_ADMIN_PASSWORD` in `.env.example`: the administrator is created on start-up.
- README troubleshooting table for build and first-run problems.

### Changed
- The web image is now built on the official `nginx:1.27-alpine` image, hardened to run as the non-root
  `nginx` user on port 8080 (temp files and pid in `/tmp`), so every base image is a Docker official image
  available on the mirrors.

## v1.4.0 — 2026-11-18

### Added
- **Data Modeler role with branch access.** Administrators assign each Data Modeler one or more branches
  (function / sub-function). Data Modelers see only their branches (plus the read-only path above) across
  the library, overview, approvals, audit trail and impact analysis, and create or change content only
  there. Enforced on the server for every endpoint; the API returns `can_edit` per node for the UI.
- **Process Governance Approver** role label for the checker role; demo users `modeler.procurement` (PRO)
  and `modeler.construction` (CSP-01).
- **Users & access** page (administrators): create users, set roles, reset passwords, assign branches.
- **Full data-entry screens with validation** for the Business Process Library:
  - functions, sub-functions and L3 processes — every main-data field (identity, ownership, process
    profile, business units, applicable domains, HCM job family / sub job family, performance &
    governance), with the code conventions enforced (L3 `NN-NNN`);
  - KPIs (create / edit / delete) with the naming convention suggested by the server, tier rules,
    calculation type and measured-on activities; targets with period and threshold checks;
  - L4 activity enrichment, risks & controls (with delete), documents (edit / delete);
  - **Import BPMN** (.bpmn / .xml, checked in the browser and on the server) as a new draft or into the
    open draft.
- Until a process has an approved To-Be, its L4 activities and lanes follow the latest To-Be draft, so
  Data Modelers can enrich activities and define KPIs before submitting.
- The repository tree can be hidden (and shown again) for more modelling space; the choice is remembered.

### Changed
- The *Add domain* option was removed from the app; only administrators create domains.
- Field-level server validation messages appear under the matching inputs.

## v1.3.0 — 2026-11-17

### Changed
- **Render deployment now uses native runtimes, no Docker:** `render.yaml` defines a Render PostgreSQL
  database and a native Python web service. `render-build.sh` builds the React app with the preinstalled
  Node, installs the API and collects static files; `render-start.sh` migrates, creates the administrator,
  loads the demo library once and starts gunicorn.
- `XCORE_SPA_DIR` may be relative to `backend/` (e.g. `../frontend/dist`).

### Removed
- `Dockerfile.render` and the root `.dockerignore` (Docker Compose files remain for on-premises use only).

## v1.2.0 — 2026-11-17

### Added
- **Render deployment:** `render.yaml` Blueprint (PostgreSQL + one Docker web service) and
  `Dockerfile.render`, which bundles the React app into the Django image (single HTTPS origin).
- `DATABASE_URL` support, automatic `RENDER_EXTERNAL_HOSTNAME` in allowed hosts / CSRF origins.
- Django serves the SPA (deep links → `index.html`, WhiteNoise for hashed assets) when `XCORE_SPA_DIR` is set.
- `SecurityHeadersMiddleware` (CSP, Permissions-Policy) for deployments without nginx.
- `HealthCheckMiddleware`: health probe answered before host validation and HTTPS redirects.
- `ensure_admin` command: creates the administrator from `XCORE_ADMIN_USERNAME` / `XCORE_ADMIN_PASSWORD`
  (works on hosts without a shell).
- Client IP for lock-outs read from `X-Forwarded-For` behind the Render edge (`XCORE_PROXY_COUNT`).

### Changed
- Production secret key minimum is 40 characters (Render generates 44).

## v1.1.0 — 2026-11-17

### Fixed
- **KPI hierarchy & cascade:** hovering a KPI no longer makes the network flicker or shake. Nodes no longer
  move or scale on hover/focus (focus is shown with colour, a glow ring and dimming only), hover changes are
  debounced so moving across neighbouring KPIs is smooth, and edges only animate on the focused path.

### Changed
- **Header:** larger, gradient *Process Hub* module title with a gentle colour flow; clearer, larger X-Core
  mark and Al-Ayuni logo (logo cropped of transparent padding, shown on a white tile), both with a subtle
  light-sweep animation (disabled for users who prefer reduced motion).
- Version shown at the bottom of the side menu.

### Removed
- **Service Catalog** page and menu entry (the catalog API and generator remain in the backend).
- **API docs** button in the header (Swagger UI is still available at `/api/v1/docs/` for signed-in users).

## v1.0.0 — 2026-11-17

- Initial Process Hub: Business Process Library, Enterprise KPI Library, KPI Alignment Matrix, KPI
  hierarchy & cascade, Process Governance (approvals, impact analysis, audit trail), Docker and CI.
- Redesigned home, repository tree with add-child actions, BPMN zoom / compare / new version / export,
  risk heat map, quality gauge, KPI focus mode, governance workspace.
