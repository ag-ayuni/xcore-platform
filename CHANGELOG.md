# Changelog

## v3.32.0 — 2026-12-31 (journey of users, roles and governance)

- New **Guided Journey: Users, roles and governance** (17 steps, about 4 minutes). The administrator adds a modeler, two approvers and a viewer
  with their scopes and checks the approval workflow. The modeler signs in, adds the process with its details, activities, tasks and model, and
  submits it. The first approver rejects it with a reason, the modeler corrects it, both approvers approve. The viewer reads the approved
  version, and the audit trail shows every step.
- **All journeys show the application as it is today.** The first journey is drawn again with header, menu, forms, dialogs, tables, approval
  steps, activity frames and notifications of the application. They are the same parts (`components/Frame.tsx`, `governance/accessParts.tsx`,
  `governance/ApprovalChain.tsx`, `library/SectionNav.tsx`, `library/ClassCards.tsx`, `library/WizardSteps.tsx`), so later changes show there too.
- After a journey the next one is offered. The user guide leads to the new journey from *Roles* and *Users and access*.
- Initials of names with signs between the words are right (*Modeler · Accounting* is MA). A step that was not asked after a rejection says so.
- `js-yaml` (used only by the lint tool) updated because of a new security advisory (GHSA-2xrw-5p2q-h55j); `npm audit` reports none again.
- No migration and no change of the API.

## v3.31.0 — 2026-12-31 (sorting and column widths in every list)

- **Every list in columns sorts by its heads**: Overview, Process Index, KPI library and its figures, data quality (functions, processes,
  findings, context match), versions, KPIs & SLAs of a process, users, access by scope, reference data, backups, e-mail log, usage and import
  problems. First click, second click the other way, third click the original order. All rows are sorted, before paging; empty values stand last;
  numbers inside names count by size (step 2 before step 10).
- **The borders between the columns can be moved**, in these lists and also in the code formats and the roles of the Model builder. In a list
  that fits the page the widest column to the right gives the room. Double-click fits the content, *Reset widths* goes back, Shift + arrow keys
  work on a head. The widths are kept in the browser for each list; the order until the tab is closed.
- **Sort by** for lists shown as cards: sub-functions and processes in the Process Repository, and Approvals. On the Process Index it offers
  every column, and the CSV follows the order.
- The Audit Trail is sorted by the server: `GET /api/v1/governance/audit/?ordering=` with `at`, `actor_label`, `action`, `entity_type`,
  `process_code`, `summary`, and `-` for the other way.
- Not sortable, because their order has a meaning: activities and tasks of a process, roles in the Model builder.
- User guide: new section *Working with lists*. No migration.

## v3.30.0 — 2026-12-30 (filters of the index, coverage in pages, guide)

- **Overview:** *Coverage by function* shows ten functions to a page, with a choice of 10, 20, 50 or 100 rows. The section *Recent process
  changes* is removed, and with it `recent` in the answer of `GET /api/v1/overview/`. The changes stay in *Change history* and the *Audit Trail*.
- **Process Index:** the filters stand in one card: search and order on top, eight filters in columns of equal width, and below them the number
  of processes and what is chosen, each to be removed with one click. The card can be folded, which the browser remembers.
- *Profile* (complete, fields still empty) is a filter of its own and counts like the figure *Profiles complete*; before, *Profile complete* and
  *Retired* stood under *Models*. *Stage* offers the stages that occur, and *Retired*.
- **Enterprise KPI Library:** search, filters, year and period stand on one line on a wide screen.
- **User guide:** compared with the application. New text for the Overview, the Process Index with its filters and the approval lists; corrected
  names of buttons and of the entity HLD (HQ). A test fails when the guide has no entry for the version, or leads to a page that does not exist.
- No migration.

## v3.29.1 — 2026-12-30 (figures of the Overview)

- **Fixed:** *Profiles complete*, *Detailing started* and *Approved To-Be* on the Overview, and the quality ring on Approvals, were shown
  as a loading sign for ever. The data was there: since v3.26.0 the loading sign used the same style name (`ring`) as the percentage
  ring. The percentage ring has its own name now (`pct-ring`), and a test keeps the two apart.
- The three figures also show the numbers behind the percentage, for example *10 of 1,212*. Less than half a percent reads *<1%*.
- The row with functions to tasks uses the whole width.
- No migration and no change of the API.

## v3.29.0 — 2026-12-30 (guided journeys)

- New page **Guided Journeys** (`/journeys`, menu section Help), for everyone: animated walks with a moving pointer, played step by step
  with play, pause, speed, a position slider, full screen, keyboard and a link to every step.
- **From a new process to an approved version** (15 steps): place, identity, boundaries and owners, profile, priority, create, start
  detailing, activities (L4), tasks (L5), generate the model, both views of the model, quality, submit, two approval steps, approved
  version. The pictures replay ACM-FIN-13-094 of the library; the models draw themselves from its real BPMN.
- **The organization structure in every view** (up to 14 steps): levels, a branch, domains, direction, colours, every filter alone and
  combined, search and sharing. It works the real chart with the data the person can see, and leaves out what that data does not have.
  Paused, the chart can be used freely.
- Watching changes nothing in the library, in the address of the chart or in the saved view of the person.
- The Organization Structure has a button *Watch the journey*. People who ask for less motion see the finished picture of each step.
- No migration and no change of the API.

## v3.28.0 — 2026-12-30 (score, data quality percentages, models, confirmations)

### Prioritization score
- The percentage shows **from the first criterion on**: in the editor, in the profile after saving, beside the title of the profile, in the
  Process Index and in the Excel register. While criteria are missing it is marked *so far, 4 of 10 scored*; it is final with all ten.
- After saving scores the profile opens on *Prioritization*. Each criterion shows what it adds; the total line shows the weights: 100%.

### Data Quality Check
- New first page: the percentage of the library, of all functions and sub-functions, a **ranking chart** (best first, best 10, lowest 10,
  all) and a table with the percentage of each area. A function shows the same for its sub-functions.
- **Context match**: three new checks compare the process details with the TO-BE activities, the activities of the model with the process,
  and the tasks with their activity. A process has a tab with every part, its result and what it fits better.
- The Excel report has a sheet with the sub-functions of a function, and one with the details and tasks of a process.
- Measured: details placed with a process of another sub-function were found in 270 of 270 tries. Between neighbours of one sub-function,
  which use the same words, only 13 of 491.

### Generated models
- An activity box is as wide and high as its name needs. Before, long names ran out of the box in about 900 of 4,848 diagrams.
- All boxes of a model have the same height, names stay clear of the type sign, and the work stands in the middle of its lane.
- Models drawn earlier get the same room at the next start (`sync_models`): the boxes grow and everything beside them moves along, the
  content stays. Approved models and models in review are not touched.

### Messages and confirmations
- Removing a row with content in the model builder, in the access of a user or in a workflow asks first and tells the result.
- Deleting in the BPMN diagram asks first; adding and deleting give a notification. The keys of the editor (Delete, Ctrl + Z, …) work now
  when the diagram was clicked; they had no effect before. A selected element moves out from under the details panel.
- Removing the old sample KPI figures asks first. A test keeps every page to these rules.
- The narrow menu on small screens no longer shows cut section names.

### Technical
- `GET /api/v1/processes/nodes/data-quality/`. The answer of a check has `percent` (instead of `score`), `areas`, `size`, `match`,
  `groups` and `context`; `priority` has `so_far`. No migration.

## v3.27.1 — 2026-12-29 (menu)

- The **Audit Trail** is in the section *System administration*.
- New section **Data management** with the *Data Quality Check*. The section of the *Enterprise KPI Library* is named *Performance management*.
- Page headers and the user guide name the same sections. No migration.

## v3.27.0 — 2026-12-29 (job family filters, lean KPI library, new menu)

### Job family and sub-job family
- **Process Index**: filters *Job family* and *Sub-job family* (the second offers the parts of the first). The table shows both under the
  function, the search finds them, and **Clear filters** removes all filters at once.
- **Organization Structure**: the same as a group of the filter panel, with sub-job families to unfold, the number of processes beside each
  choice, chips, and in the page address. Every group of the panel can be folded. The details of a process name its job family.

### Enterprise KPI Library
- One table with KPI, what it applies to, target, actuals and status, per quarter, half-year or year. Filters: function, sub-function, year,
  name. The page of a KPI has the latest actual, target, chart, figures and definition.
- Removed: the comparison of KPIs, sample figures (those already added stay marked and can be removed), trend lines, groups, the filters by
  level and status, the monthly table (months are on the page of the KPI), and in the form code, tolerance, data source and *In use*. These
  fields are still in the database, the Excel file and the API, so nothing recorded is lost.

### Menu
- Sections: *Process architecture*, *Performance & quality*, *Governance*, *Access & adoption*, *System administration*, *Help*, with the
  *Audit Trail* under Governance. Sections can be folded. The page headers name the same sections.
- New entry **Data Quality Check** with a page to choose the function.

### Technical
- `POST /api/v1/kpis/sample/` is gone, `DELETE` stays. The organization answer has `job_family` and `sub_job_family` per process. No migration.

## v3.26.0 — 2026-12-28 (loading and progress)

### While a page loads
- Every page shows the **outline of what is coming** (figures, table, tree, form, chart, model) instead of a small “Loading…” line, so
  nothing jumps when the content arrives. A short wait shows nothing, a long one says so and offers to reload.
- A thin line under the header moves while data is fetched or saved. Changing the page of the audit trail or the period of *Adoption &
  usage* keeps the old content, dimmed, until the new one is there.
- The application opens with its own screen in the chosen theme; no white flash before a dark one.
- Figures that are not known yet are no longer shown as 0 (*Approvals*, *Backup & restore*).
- When loading fails, **Try again** loads it once more without leaving the page.

### Long actions
- **Backup and restore** show their steps, the rows done, the true percentage and the time so far. The restore window cannot be closed by
  accident, and the browser asks before the page is left. If the connection breaks, the server finishes by itself and the message says so.
- **Import of the process register**: the same, row by row, for *Check only* and *Import*. Uploading a backup shows how much has arrived.
- Generating models and SOPs, reading BPMN / Visio files, the Excel model builder, the KPI import and the mail test show what goes on.
- **Downloads and images** have a notification that stays until the file is here, with its progress. A second click does not start a second
  download.
- Models and charts show that they are being drawn. The button that was clicked turns, also for *Approve*, *Reject* and *Save*.

### Corrected
- The process register can be imported again as it was downloaded. Activities that are assisted or automated without a named system made
  the whole file fail, although nobody had changed them. Rows without a change are left alone now.
- A restore takes about a quarter less time.

### Technical
- `core/progress.py`: long work is a generator of steps; with the header `X-Progress: 1` the answer is NDJSON, one line per step and the
  result last. Without it the API answers as before. No migration.

## v3.25.0 — 2026-12-28 (activity frames, movable tree, new organization structure, speed)

### Model
- **Tasks (L5)** view in colour: a dashed frame around the tasks of each activity, also across swimlanes, with the number and name of the
  activity. Pointing at a task brings out its frame, a click on the name opens the activity in the details. One button switches the frames
  off. They are in the coloured images and in the SOP, not in the BPMN file.
- The *Export* menu stays inside the page in narrower windows, and its selected choice stays readable under the pointer.

### Process repository
- The border of the tree has a visible handle and moves freely, up to the width the page allows. Double-click fits the names, pushing it
  to the left hides the tree, arrow keys work, the size is remembered. In narrow windows the lower border of the tree moves.

### Organization structure
- **Filters in sight** beside the chart: location, business unit, function with its sub-functions, state of the To-Be model. One click each,
  with the number of processes every choice would show, and chips to remove them.
- New look of the cards; colours by **location** or by **model status**; overview with names, label under the pointer, small map.
- With every process open the chart fills the screen instead of one endless column, *Show everything* really shows everything, and the chart
  can no longer be dragged out of sight.

### Speed
- Lists of the whole library are worked out once per change and sent from memory; an unchanged list is not downloaded again (`ETag`).
- New server processes prepare themselves before they take requests.
- Scripts and stylesheets are sent compressed (Brotli / gzip) in every setup; pages and their data load ahead of the click; the tools of
  the process repository load after the page itself; requests that nobody waits for any more are cancelled.
- The chart draws a few hundred elements instead of 22,000 when all processes are shown.
- The fonts are part of the application: pages no longer wait for, or call, Google Fonts, and the content security policy allows no
  outside address any more. The two requests at the start of a page run at the same time.

### Technical
- Migration `core.0009` (index for the history of a process). The unused package `@xyflow/react` is gone.

## v3.24.0 — 2026-12-28 (models from the TO-BE activities, data quality check)

### Models from the TO-BE activities
- **Generate model** on every process with TO-BE activities: *As listed*, *Enhanced* or *Both versions to compare*, with a preview of the
  L4 and L5 view. It fills the diagram, the activities, the roles and the tasks at once; edit them anywhere afterwards.
- **Generate models** on a function or sub-function for all its processes without a model.
- The step-by-step builder can be filled from the TO-BE activities.
- **Supply Chain Management**: its 82 processes start with To-Be **v1.0** (as listed) and **v1.1** (enhanced: 515 activities and 827 tasks
  designed for each process, with decisions, control points and partners). Every listed step is covered; added steps say *Proposed*.
  A process that has a model already keeps it.
- Drafts are kept: a new draft makes the open one *Superseded*. *Keep & copy*, *Go on from here*; discarding a copy opens the earlier draft.
- The comparison of versions shows activities, swimlanes, gateways, L5 tasks and the note of both sides.
- Diagrams: lines no longer run through activities, labels or other lines, in both views; long path names and partner messages are placed
  better.

### Data quality check
- **Check data quality** on every function, sub-function and process: 20 checks, a score, the findings, and for each TO-BE activity
  whether it belongs to the process. Report in Excel. The check changes nothing.

### Changed and removed
- *Enterprise KPIs* is now the **Enterprise KPI Library**.
- The service catalogue is removed: buttons, setting, API and stored service entries.
- TO-BE lists whose steps stand on one line are read as separate steps.

### Technical
- Migration `processes.0014` (status *Superseded*; drops the table of the service entries).

## v3.23.0 — 2026-12-28 (Enterprise KPIs, filters and offshore in the organization structure)

### Enterprise KPIs
- New page with the KPIs of the company, functions, sub-functions and processes: target and actual **per month, quarter, half-year and
  year**, status, trend, filters and search.
- Figures are recorded as often as the KPI needs; longer periods show their average, total or latest figure. An unfinished period is
  compared with the target of the same months or quarters.
- **Compare KPIs**: up to six KPIs over a chosen run of periods as % of target, change since the start or actual figures, a table of all
  figures, and one period against another with better / worse.
- The KPIs on the process details are in the library from the start and stay in step with it, both ways.
- Excel: download the library with a row for every period, fill it in, check it, import it. An import never deletes.
- Rights follow the library: modelers of a scope keep its KPIs; company KPIs need access to the whole library. Audit trail, backup, API.
- No actuals are delivered. Administrators can add clearly marked sample figures to try the page, and remove them with one click.

### Organization structure
- Filters for **function** and **sub-function** (one or several) and for **onshore / offshore / not stated**. Tiles, search and image
  follow the filter, and the page address holds it.
- **Offshore stands out**: its own colour and the label OFFSHORE on processes; the number and the part of offshore processes on
  functions, sub-functions and business units; the split in the details panel; a legend under the chart.

### Technical
- New app `kpis`, database migrations `kpis.0001` and `kpis.0002` (the second links the existing KPIs of the processes).

## v3.22.1 — 2026-12-28 (the Process Data Bank exactly as given)

- Every cell of the workbook is taken as it is: names, codes, sub-job families, max level, order of entities and domains, and the text of
  the TO-BE activities. The notes on activities are gone.
- The function Project Delivery Management has the code **PDM** of the workbook (before: PDL), and its 43 processes are PIM-**PDM**-07-001
  and so on. An existing installation is changed on its first start, with models and history.
- **Names of any length**: a process with the name of the workbook passes the name checks, and the form no longer refuses to save names
  outside 3–7 words. For a name you change yourself the length stays an advice.
- The first start of this version applies the workbook again to the fields it holds. Everything can be edited afterwards.
- Database migration `processes.0013`.

## v3.22.0 — 2026-12-28 (Process Data Bank v1.5 as the default library, performance)

### The library
- **20 functions, 99 sub-functions and 1,212 processes** of the Process Data Bank v1.5 come with the application, each once, with job
  family, sub-job family, applicable entities and domains, applicable in projects, onshore / offshore, and two new profile fields:
  **Max Level** and **TO-BE Activities** (8,170 steps).
- Names, order and job families of functions and sub-functions follow the workbook.
- An existing installation is brought in line on its first start. Models, activities, tasks, KPIs, owners and processes of your own
  stay. After that nothing you change or delete is touched again.
- **Start detailing** builds the first To-Be draft from the TO-BE activities: one activity per step, or per heading with its steps as
  tasks.
- `python manage.py load_process_bank file.xlsx` checks and loads a newer edition.
- The code ACM-FIN-13-098 belongs to another process in the workbook. The credit memo process that had it is kept as *Retired* under
  ACM-FIN-13-115. Retired processes are no longer counted in the overview, the index and the tree.

### Performance and display
- Lists are sent compressed: the Process Index needs 53 KB instead of 1.7 MB.
- The repository tree draws only what is open, and starts at the selected process.
- **Organization Structure**: long lists of processes stand in several columns, so a whole sub-function fits the screen.
- Long process names: full width in the header, two lines in the tree.
- The length of a process name (3–7 words) is now advice and no longer stops a submission: 271 official names are shorter or longer.
- Database migration `processes.0012`.

## v3.21.0 — 2026-12-27 (organization structure)

- New page **Organization Structure**: business units → functions → sub-functions → processes as an interactive chart, drawn live
  from the library. Business units come from the *Applicable Entities* of each process.
- **Domain level on / off** between business unit and function, from the *Applicable Domain* field of each process.
- Click to open and close with animation, drag, zoom, keyboard, search with jump to the result, level tiles that open the whole
  chart down to a level, *Show only this part*, top to bottom or left to right, full screen, image (PNG).
- Details of the selected card: contents, share of processes with an approved To-Be model, owner, SME, link to the repository.
- Functions and sub-functions without a process have no business unit yet; they are left out and can be shown on request.
- API: `GET /api/v1/processes/nodes/organization/`.
- Fixed: opening the guide from a *Guide* button moved the whole window and hid the header.
- No database change.

## v3.20.1 — 2026-12-26 (show or hide the service catalogue)

- System settings has its own tab **Service catalogue** with one switch: on = shown, off = hidden for everyone. While it is on,
  choose the levels: functions, sub-functions, processes. The *Documents* tab is now called *SOP templates*.
- Hidden means everything: the buttons, the *Service catalogue entry* on Process Details, the user guide section, its terms and the API reference.
  The server refuses its calls too. What was entered is kept and comes back when it is switched on.
- No database change.

## v3.20.0 — 2026-12-26 (approval workflows, SOP templates, service catalogue, performance)

### Process governance
- **Approval workflows** instead of one fixed chain: administrators keep named workflows with ordered steps. A step is decided by
  the approver of the sub-function, function or whole library, by any approver of the process, or by **named people** (one of
  them, or all). Steps can have a name and a number of days.
- Each workflow says where it is offered: change classes, As-Is / To-Be, functions, sub-functions or processes. The closest scope
  wins, so a stricter rule of an area cannot be avoided.
- **The submitter chooses** the workflow and sees every step and who can decide it, before submitting (can be switched off).
- *Try it* shows for any process who would decide each step before a workflow is saved.
- Requests show the workflow, who is awaited, and how long the current step has waited.

### Fixed in governance
- A step without an approver now really blocks the submission when skipping is switched off; before, the request got stuck.
- A request can no longer be submitted when its steps need more different people than there are.

### Documents
- **SOP templates**: *Full SOP*, *Short procedure*, *Work instruction*.
- **Your own Word templates** with placeholders, checked at upload; a template to adapt is included.
- **Service catalogue** for a function or sub-function (Word, Excel) and a one-page **service sheet** for a process; a *Service
  catalogue entry* on the Process Details.
- System settings → **Documents** decides which templates, and at which levels the catalogue is shown.

### Performance (250 people; see docs/PERFORMANCE.md)
- Overview and Process Index with 1,000 processes: from 6 seconds to 0.15; from 8,000 database queries to about 27.
- Signing in and reading no longer write to the database with every call.
- One server configuration for Docker and Render (`backend/gunicorn.conf.py`): 3 processes × 4 threads by default.

### Security
- Python 3.15.3 and Django 6.1.4 are the latest stable versions; no known vulnerability in any package.
- Sign-in limits no longer lock out an office that shares one internet address; guessing is still limited per account.
- Settings refuse values of the wrong type; a changed setting holds at once in every server process.
- Limit of 30 generated documents per person and minute. Tests walk through the whole API: every endpoint needs a sign-in, and a
  viewer can change nothing.

### Upgrade
- Three database migrations, applied by the start scripts. The approval chains of System settings become workflows; pending
  requests continue. Backups made with 3.19 cannot be restored into 3.20: take a new one after the upgrade.
- API: the settings `approvals.chain` and `approvals.class_chains` are gone; use `/governance/workflows/`. The list of approvals
  without `?page=` holds the open requests and the latest 200 decisions.

## v3.19.0 — 2026-12-25 (model builder, import and export, SOP)

### Model builder
- Opening the builder and generating without a change gives the same model: start and end names, paths, end events and
  sub-process frames stay as drawn.
- Steps refer to each other by identity, not by number: moving, adding or removing a step keeps every path, boundary event and
  *Then go to* on the right step. A path to a removed step is flagged.
- A renamed role keeps its settings; roles can be moved up and down; a role in use cannot be removed.
- The decision paths shown on the activities (*Yes → 03; No → end*) are always read from the drawn gateways.
- Closing the builder with changes asks first. Models it cannot redraw exactly (frames around activities, several pools) say so.

### L4 and L5 views
- When a long diagram is cut into parts, two-line role names are no longer cut off, and a partner is named on every part.

### Import and export of BPMN
- Every file is read by the server first, with a **preview and notes** before anything is saved.
- Files without a diagram are laid out automatically. UTF-16 files, other namespace prefixes, line breaks in names and models
  with two pools are read correctly.
- A file that cannot be used says why: draw.io, XPDL, ARIS, HTML, a zip, a cut-off or empty file.
- Exporting and importing again keeps every activity, role, detail and task (tested on all 10 modelled processes).

### SOP
- New layout after ISO 10013: cover with approvals, document control, revision history, contents with links, 12 numbered sections,
  task diagrams in an appendix, a control header on every page, *Page x of y*.
- Every step says **what comes next**, and every decision where each answer leads, read from the drawn model.
- New sections: responsibility and authority with *who decides*, exceptions and escalation, records with step and place, review.
- **DRAFT, not approved** on every page and in the file name until the model is approved; then effective and next review date.
- **Before you issue it**: the dialog lists what is still missing and where to fill it in. Open points say *To be completed*.
- Optional classification on every page. Descriptions no longer repeat the role, steps and duration of imported models.
- *Roles and responsibilities* is now *Responsibility and authority*; *Revision history* moved to the front.

### Notes
- No database migration and no new dependency. The start scripts refresh the decision paths of existing models once.

## v3.18.0 — 2026-12-25 (e-mail notifications)

### Added
- **System settings → E-mail** (administrators): how the application sends e-mail, with two methods.
  - *SMTP server*: host, port, STARTTLS / SSL/TLS / none, username, password; buttons fill in the usual values.
  - *Microsoft 365 app*: app registration (tenant ID, client ID, client secret) through Microsoft Graph over HTTPS. For
    Exchange Online, where password sign-in for SMTP is being switched off by default, and for hosting that blocks mail ports.
- **A real test on the same page**, also before saving: *Check the connection* and *Send test* list every step with its time.
  A failure shows the reason, what to do, and the server's own answer, with a button that copies the report for IT.
- **Notifications by role**: approvers when a model waits for their step or is withdrawn; the modeler when it is approved or
  rejected (with the reason); viewers and modelers of the area when a new model is approved. Each can be switched on or off.
- **Last messages** with their result and *Send again*; a list of active users without an e-mail address.
- User guide: *E-mail notifications*. API: `/api/v1/notifications/email/` (administrators).

### Security
- The password and the client secret are encrypted in the database, never sent to the browser, and not in backups, the audit
  trail or the test report. A stored password is dropped when the server or the account changes, so it cannot be sent elsewhere.
- Certificates are always checked, and a password is never sent over an unencrypted connection.

### Notes
- Notifications are **off** until an administrator switches them on. A mail problem never stops an approval.
- One new database migration (two new tables), applied automatically by the start scripts. Backups of v3.17 can still be restored.
- New dependency: `cryptography`.

## v3.17.0 — 2026-12-24 (notifications, confirmations and clear errors)

### Added
- **A notification after every action**, in one style: what happened and what comes next. Success leaves after a few seconds
  (pointing at it keeps it), problems stay until they are closed or the retry works. Also in full screen and on the sign-in page.
- **A question before actions with consequences**: approve, reject, withdraw; discard a draft; generate or import over a draft;
  remove an activity, role, task or KPI; remove access, deactivate a user; delete reference values and backups; discard settings;
  disable or delete an API account, revoke a token. The browser's own pop-ups are gone.
- **Errors in plain words**: no connection, session ended, no permission, item removed, file too large, too many attempts, a
  server problem with a reference that finds it in the log.
- User guide: *Messages and confirmations*.

### Changed
- When the session ends you go to the sign-in page with a message, and return to the same page after signing in.
- Downloads (process register, templates, BPMN with details, backups) say when they are ready, or why they failed; before,
  a failed download said nothing in the application.
- *Reject* without a reason explains what is missing instead of being greyed out.
- A page that cannot be shown displays a message with a *Reload* button instead of an empty screen.

### Fixed
- A drawing whose save failed was treated as saved, so the next refresh could replace it. It is now kept.

### For developers
- `lib/feedback.ts` (`notify`, `confirmAction`), `lib/files.ts` (`downloadFile`, `copyText`) and `components/Feedback.tsx`.
- `useAction` requires the success and failure messages, so a silent action does not compile; ESLint refuses `window.alert`,
  `window.confirm` and `window.prompt`.

## v3.16.0 — 2026-12-24 (Python 3.15, Django 6.1, security review)

### Upgraded
- Python 3.12 → **3.15.3**, Django 5.2.19 → **6.1.4**, Node 22 → **26 LTS**, nginx 1.27 → **1.30** (stable), gunicorn 23 → 27,
  psycopg 3.3.11, django-axes 9.1.1, python-docx 1.2, the test tools, and the affected frontend tools. No database changes.
- `pip-audit`: 8 known vulnerabilities → 0 (7 in Django, 1 in pytest). `npm audit`: 4 → 0 (all in build and test tools).

### Security fixes in the application
- **Sign-in lock-out and rate limits could be dodged** by sending a made-up `X-Real-IP` or `X-Forwarded-For`. Only the address
  written by our own proxies counts now, and sign-in attempts are also limited per account from any address.
- **Visitor address on Render**: `XCORE_PROXY_COUNT` is 3 (visitor, Cloudflare, Render), so the audit trail and the lock-out
  see the visitor and not Render's internal address.
- **Excel exports**: text typed by people (`=HYPERLINK(…)`) can no longer run as a formula.
- **Excel uploads**: files that unpack to an unreasonable size are refused before they are opened; Visio pages have a limit.
- **API docs**: Swagger UI is served by the application instead of a CDN, under the same Content-Security-Policy as every page.
- Token requests get the same nginx rate limit as the sign-in; user names are escaped in the log.

### Fixed
- Docker setup: nginx refused Visio drawings, SOP diagrams and backup files larger than 4 MB.
- Reordering tasks with invalid data gave a server error instead of a message.

### CI
- Audits cover the development tools and also run every Monday.

## v3.15.0 — 2026-12-23 (Visio import, export of L4 / L5, all models at both levels)

### Added
- **Visio import**: *Import BPMN / Visio* takes a Visio drawing (.vsdx, .vsdm) next to .bpmn / .xml. Flowcharts,
  cross-functional flowcharts (horizontal or vertical swimlanes), Visio's BPMN template and BPMN add-ins are read as
  BPMN 2.0; the arrangement is kept. Page picker, preview and a list of what could not be read. Nothing is saved before
  the import is confirmed. API: `POST /api/v1/processes/versions/convert-visio/`.
- **Export** offers *Activities (L4)* (default), *Tasks (L5)* or *Both*, for images and BPMN files, plus the open activity
  diagram.
- **SOP**: the diagram can show L4, L5 or both. Long flows are cut between the steps into readable pages that repeat the
  swimlane names.
- The approved and in-review To-Be models of PRO-SCM-15-028 and PRO-SCM-15-030 now carry their recorded L5 tasks, so all
  10 processes have models at L4 and L5. `manage.py sync_models` (run at every start) does this for any approved model
  without its recorded tasks: activities, roles and flow stay as approved, and the change is in the audit trail.

### Fixed
- Importing a model with intermediate events saved it, but the dialog then showed an error and stayed open.
- The SOP could fail when its diagram was larger than 5 MB: diagrams are now sent as files.
- Very long diagrams are scaled to what browsers can draw, instead of giving an empty PNG.
- Dialogs show the real message of an unexpected error.

## v3.14.0 — 2026-12-23 (two views of the BPMN model)

### Added
- **Activities (L4) | Tasks (L5)** switch above the model, in the Model builder preview and in the Excel import preview.
  The Tasks view hides every activity and shows its own tasks in its place: one continuous flow, each task in the
  swimlane of its performer and with its number. Click a task to see and edit its details. The choice is remembered per
  browser.
- `POST /api/v1/processes/versions/task-view/` returns that view of a model as BPMN 2.0 XML, with the names of the
  activities kept because they have no tasks yet. Nothing is saved: the view is derived from the model each time.
- The SOP can show the diagram in either view. Exports of the Tasks view end in `_L5-tasks`.

### Changed
- The Tasks view opens at a readable size from the start event; *Fit to screen* shows the whole flow.

### Removed
- The *L5 list* (tasks as text under each activity) and its endpoint `versions/task-lists/`, replaced by the Tasks view.

## v3.13.0 — 2026-12-23 (Business Process Hub, project stage)

### Added
- **Project stage** in the header of every page: Development (default), Testing, User acceptance testing,
  Pre-production, Pilot, Hypercare, Live, Maintenance. Set in System settings → Organization (`organization.stage`).
- New **Business Process Hub** logo (`hub-mark.svg`): a hub joined to an event, a task and a gateway. Used on the
  sign-in page, in the menu and as the browser icon.

### Changed
- The former name is gone from the application: screens, sign-in, user guide, API docs, Excel templates, SOP, backup
  and export file names, and the BPMN files (namespace `https://schemas.al-ayuni.com/process-hub/bpmn/1.0`, prefix
  `hub`). Files exported by earlier versions still import.
- The platform name of System settings is used in the header, the menu, the footer and the browser tab.
- Demo administrator: `xcore.admin` is now `hub.admin` (same password and access).
- Commands: `hub_backup` and `hub_restore` (before: `xcore_backup`, `xcore_restore`). Render's Django admin address is
  `/manage-hub/`.
- User guide brought up to date: project stage, L5 diagrams and swimlanes, glossary.
- The header fits phones.

### Unchanged on purpose
- Technical names a running installation depends on: the `XCORE_*` environment variables, cookie names, the database
  name, and the Render service and database names.

### Upgrade
- Migrations `accounts.0005`, `core.0008` and `processes.0010` rename the stored platform name, the demo administrator
  and the details inside saved models.

## v3.12.0 — 2026-12-23 (swimlanes of the L5 tasks)

### Added
- **Swimlanes in every L5 diagram**: a pool-style frame named after the activity with one lane per performer (BPMN
  `laneSet` of the sub-process), and each task box in the lane of the role that performs it.
- **Two-way sync of performers**: changing a performer moves the box; dragging a box to another lane or renaming a
  lane changes the performer. Drawings with decisions keep their layout: only the box concerned moves.
- **Model builder, Tasks step**: performer with "+ New role…", task type, order, and all task details (transaction,
  form, rules, frequency, control, waiting). The preview shows the L5 diagrams with their swimlanes.
- Excel builder template: column *Task type*. SOP: roles list the L5 tasks they perform for other activities.
- Details panel for an L5 swimlane: the role and the tasks it performs.

### Changed
- The roles of a process are its swimlanes and the performers of its L5 tasks. A role that only performs L5 tasks has
  no empty swimlane in the main diagram, and cannot be deleted while it performs tasks.
- An activity whose only task is performed by another role also gets an L5 diagram.
- Diagrams are fitted clear of the drawing palette and the path bar.
- In the wizard, renaming a role or moving an activity to another role takes its tasks along.

### Upgrade
- No migration. `sync_models` (run by `render-start.sh`) adds the swimlanes to existing drafts.

## v3.11.0 — 2026-12-23 (L5 tasks as BPMN diagrams)

### Added
- **L5 diagrams**: an L4 activity with two or more L5 tasks is drawn as a collapsed sub-process ([+]) with its own
  BPMN diagram: start event, one box per task in sequence, end event. Activities with one task or none stay plain
  task boxes. The 8 Accounts payable models have 45 L5 diagrams.
- **Two-way sync** down to L5: renaming, adding, deleting or re-typing a box updates the task, and every task edit
  redraws the diagram. Tasks keep their record and details (`Task.element_id` ties a task to its box). Decisions
  drawn inside an activity are kept.
- **Task type** (`Task.bpmn_type`): user, system, manual …; empty = like the activity. In the task form and the API.
- Details panel for an L5 box; the open L5 diagram stays open after a save; Export gives the diagram on screen.
- `POST /processes/versions/task-lists/`: a model with its L5 tasks listed as text (a view, nothing is saved).

### Changed
- The task lists of v3.10 are no longer stored in the model. They are the optional, read-only **L5 list** view.
  `sync_models` (run by `render-start.sh`) converts existing drafts and gives the swimlanes their normal height back.
- An activity drawn as a sub-process keeps its own type in `xcore:activity taskType`; colours follow it.
- Moving an activity to another role moves the tasks that role performed with it.
- Sub-processes that group L4 activities (e.g. PRO-SCM-15-030) work as before.

### Upgrade
- Migration `processes.0009_l5_task_boxes` (two new fields on Task).

## v3.10.0 — 2026-12-23 (L5 tasks drawn in the BPMN model)

### Added
- **L5 tasks in the model**: every activity with tasks shows them in the diagram as a numbered list under the
  activity (a standard BPMN text annotation `L5-<activity id>`, linked by an association `L5A-<activity id>`), in the
  order of the Activities tab. Long lists show the first 6 tasks and "+ n more tasks".
- The lists are part of the two-way sync: adding, renaming, reordering or deleting a task updates the list in the
  working draft; an activity without tasks has no list; lists of removed activities are removed. A list moved in the
  modeler keeps its place. The lists are never read back as notes or documentation.
- Placement makes room: a list goes under everything drawn below its activity, clear of lines that run down through
  the lane (message flows, loops), and the swimlane, the pool and everything below grow when it needs space.
- **L5 tasks** switch above the diagram to hide or show the lists (remembered per browser); SVG / PNG exports made
  while they are hidden leave them out.
- `manage.py sync_models` brings every working draft in step with its activities and tasks; `render-start.sh` runs
  it on every start, so existing deployments get the lists without a manual step.
- User guide: "L5 tasks in the model" in *Activity and task details inside the model*, and a What's new entry.

### Changed
- Model generator: flows that leave or enter an activity from below (loops back, paths around steps) now use its
  right side, which leaves the space under the activity for its task list. The 8 Accounts payable models pass the
  layout check with the lists drawn.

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
